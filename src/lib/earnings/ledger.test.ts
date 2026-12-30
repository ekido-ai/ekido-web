import { describe, expect, it } from "vitest";
import { MAX_PAGES, PAGE_SIZE, csvCell, loadLedger, parsePage, receiptCsv, receiptJson, stageOf, totals, type SettlementRow } from "./ledger";

const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";

function row(i: number, over: Partial<SettlementRow> = {}): Record<string, unknown> {
  return {
    job_id: `job-${String(i).padStart(4, "0")}`,
    status: "SETTLED",
    finalize_tx: "0xf1",
    verdict: { passed: true, payees: [A, B], amounts: [3_000_000, 1_000_000], refund: 6_000_000 },
    ...over,
  };
}

/** All timestamps tie, so list_settlements orders by descending job ID. */
function pagedServer(n: number) {
  const all = Array.from({ length: n }, (_, i) => row(n - i, {
    job_id: `job /&+#${String(n - i).padStart(4, "0")}`,
    created_at: "2026-01-01T00:00:00Z",
  }));
  const calls: string[] = [];
  const get = async (path: string) => {
    calls.push(path);
    const { searchParams } = new URL(path, "http://x");
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? 50)));
    const cursor = searchParams.get("before_job_id");
    const start = cursor === null ? 0 : all.findIndex((r) => r.job_id === cursor) + 1;
    if (cursor !== null && !start) return { status: 404, body: { detail: "settlement cursor not found" } };
    return { status: 200, body: all.slice(start, start + limit) };
  };
  return { get, calls, all };
}

describe("loadLedger", () => {
  it.each([0, 50, 51, 120])("reads all %i settlements in order", async (count) => {
    const server = pagedServer(count);
    const ledger = await loadLedger(server.get);
    const ids = server.all.map((r) => String(r.job_id));
    expect(ledger.rows.map((r) => r.job_id)).toEqual(ids);
    const pages = Math.floor(count / 50) + 1;
    expect(ledger.coverage).toMatchObject({ complete: true, pages, route: "/settlements" });
    expect(server.calls).toEqual(Array.from({ length: pages }, (_, i) =>
      "/settlements?limit=50" + (i ? `&before_job_id=${encodeURIComponent(ids[i * 50 - 1])}` : ""),
    ));
  });

  it("stops when the server repeats the first page", async () => {
    const first = pagedServer(50).all;
    const l = await loadLedger(async () => ({ status: 200, body: first }));
    expect(l.rows).toHaveLength(50);
    expect(l.coverage).toMatchObject({ complete: false, pages: 2, reasonKey: "noPaging" });
  });

  it("counts a repeated row only once even on a short page", async () => {
    const l = await loadLedger(async () => ({ status: 200, body: [row(1), row(1), row(2)] }));
    expect(l.rows.map((r) => r.job_id)).toEqual(["job-0001", "job-0002"]);
    expect(l.coverage).toMatchObject({ complete: false, pages: 1, reasonKey: "noPaging" });
  });

  it("stops at the page limit when every page is full and new", async () => {
    let calls = 0;
    const l = await loadLedger(async () => {
      if (++calls > MAX_PAGES) throw new Error("Exceeded the page limit");
      return { status: 200, body: Array.from({ length: PAGE_SIZE }, (_, i) => row(calls * PAGE_SIZE + i)) };
    });
    expect(l.rows).toHaveLength(PAGE_SIZE * MAX_PAGES);
    expect(l.coverage).toMatchObject({ complete: false, pages: MAX_PAGES, reasonKey: "maxPages" });
    expect(l.coverage.reason).toContain(`${MAX_PAGES} pages`);
  });

  it("keeps the first page when its last job disappears before page two", async () => {
    const server = pagedServer(51);
    const l = await loadLedger(async (path) => {
      if (server.calls.length === 1) server.all.splice(49, 1);
      return server.get(path);
    });
    expect(server.calls).toHaveLength(2);
    expect(l.rows).toHaveLength(50);
    expect(l.coverage).toMatchObject({
      complete: false, pages: 1, route: "/settlements", reasonKey: "pageFailed",
      reasonValues: { page: 2, status: 404, count: 50 },
    });
    expect(l.coverage.reason).toContain("404");
  });

  it("falls back to /jobs when there is no /settlements route", async () => {
    const get = async (path: string) => {
      if (path.startsWith("/settlements")) return { status: 404, body: null };
      if (path.startsWith("/jobs?")) return { status: 200, body: [{ job_id: "j1", state: "SETTLED" }, { job_id: "j2", state: "RUNNING" }] };
      if (path === "/jobs/j1/settlement") return { status: 200, body: row(1, { job_id: undefined as unknown as string }) };
      return { status: 200, body: { status: "NOT_STARTED" } };
    };
    const l = await loadLedger(get);
    expect(l.rows.map((r) => r.job_id)).toEqual(["j1"]);
    expect(l.coverage).toMatchObject({ complete: true, route: "/jobs" });
  });
});

describe("totals", () => {
  const rows = parsePage([
    row(1), // reported
    row(2, { status: "ATTESTED", finalize_tx: null }), // proposed
    row(3, { job_state: "DISPUTED" }), // disputed, even though status says SETTLED
    row(4, { status: "SETTLED", finalize_tx: null }), // no finalize tx: still only proposed
    row(5, { verdict: null }),
  ]).rows;

  it("keeps proposed, coordinator-reported and disputed amounts apart", () => {
    const t = totals(rows);
    expect(t.reported).toBe(4_000_000);
    expect(t.proposed).toBe(8_000_000);
    expect(t.disputed).toBe(4_000_000);
    expect(t.noVerdict).toBe(1);
    expect(t.payees.find((p) => p.address === A)).toMatchObject({ reported: 3_000_000, proposed: 6_000_000, disputed: 3_000_000 });
  });

  it("a dispute outranks a SETTLED status", () => {
    expect(stageOf(rows[2])).toBe("disputed");
    expect(stageOf(rows[3])).toBe("proposed");
  });
});

describe("receipts", () => {
  const r = parsePage([row(7)]).rows[0];

  it("JSON says it is coordinator data, not verified on chain", () => {
    const j = JSON.parse(receiptJson(r, "2026-11-07T00:00:00Z"));
    expect(j).toMatchObject({ source: "coordinator", verified_on_chain: false, credited_on_chain: null, withdrawn_on_chain: null });
    expect(j.verdict.amounts).toEqual(["3000000", "1000000"]);
    expect(j.limitations.join(" ")).toMatch(/supplied by the coordinator/);
  });

  it("CSV has one line per payee plus the refund, and the limits as comments", () => {
    const lines = receiptCsv(r, "t").trim().split("\n");
    expect(lines.filter((l) => l.startsWith("#")).length).toBeGreaterThan(0);
    const data = lines.filter((l) => !l.startsWith("#"));
    expect(data).toHaveLength(4); // header + 2 payees + refund
    expect(data[3]).toContain("refund");
  });

  it("defuses spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("a,b")).toBe(`"a,b"`);
    expect(csvCell(12)).toBe("12");
  });
});
