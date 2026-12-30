// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { ACCOUNT_HINT_KEY } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { bulk, type BulkRun, type BulkStatus } from "@/lib/platform/bulk";
import { BulkRuns } from "./bulk-runs";

const ME: Me = { user_id: "u-1", email: "asha@example.com", name: "Asha", orgs: [{ org_id: "org-1", name: "Team", role: "owner" }] };
const MODEL = { model_id: "m-1", name: "Product descriptions (sample)", input_column: "attributes", price_paise_per_1000_rows: 500, max_rows: 5000 };

function makeRun(status: BulkStatus, over: Partial<BulkRun> = {}): BulkRun {
  return {
    run_id: "r-1",
    status,
    model_id: "m-1",
    model_name: MODEL.name,
    file_name: "listings.csv",
    rows_total: 5000,
    rows_done: status === "done" ? 5000 : 0,
    seconds_left: null,
    price: { rows_paise: 2500, gst_paise: 450, total_paise: 2950, charged: false },
    preview: [],
    error: null,
    created_at: "2026-12-30T10:00:00Z",
    started_at: null,
    finished_at: null,
    ...over,
  };
}

/** A signed-in team whose list holds `runs`. */
function serve(runs: BulkRun[]) {
  vi.spyOn(platform, "me").mockResolvedValue(ME);
  vi.spyOn(bulk, "models").mockResolvedValue({ models: [MODEL] });
  vi.spyOn(bulk, "runs").mockResolvedValue({ runs });
}

async function openRun(run: BulkRun) {
  serve([run]);
  vi.spyOn(bulk, "run").mockResolvedValue(run);
  renderEn(<BulkRuns />);
  fireEvent.click(await screen.findByRole("button", { name: /listings\.csv/ }));
}

beforeEach(() => localStorage.setItem(ACCOUNT_HINT_KEY, "1"));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("BulkRuns", () => {
  it("asks a signed-out visitor to sign in without calling the API", async () => {
    localStorage.clear();
    const me = vi.spyOn(platform, "me");
    renderEn(<BulkRuns />);
    expect(await screen.findByText("Sign in to run a file")).toBeTruthy();
    expect(me).not.toHaveBeenCalled();
  });

  it("says so when the server has no bulk runs", async () => {
    serve([]);
    vi.spyOn(bulk, "models").mockRejectedValue(new PlatformError(404, "HTTP_404", "Not Found"));
    renderEn(<BulkRuns />);
    expect(await screen.findByText("Bulk runs aren't available yet")).toBeTruthy();
  });

  it("says when only a second device can finish the run", async () => {
    await openRun(makeRun("running", { rows_done: 4152, rows_to_check: 848 }));
    expect(await screen.findByText(/Every row is answered. 848 of them wait for a second device/)).toBeTruthy();
    cleanup();
    await openRun(makeRun("running", { rows_done: 4000, rows_to_check: 848 }));
    expect(await screen.findByText("4,000 of 5,000 rows answered")).toBeTruthy();
    expect(screen.queryByText(/wait for a second device/)).toBeNull();
  });

  it("says sample data only before the upload, shows the price, then starts", async () => {
    serve([]);
    const upload = vi.spyOn(bulk, "upload").mockResolvedValue(makeRun("quoted"));
    const start = vi.spyOn(bulk, "start").mockResolvedValue(makeRun("queued"));
    vi.spyOn(bulk, "run").mockResolvedValue(makeRun("queued"));
    const { container } = renderEn(<BulkRuns />);
    expect(await screen.findByText(/only our sample data works/)).toBeTruthy();
    expect(screen.getByText(/uploaded as soon as you choose it/)).toBeTruthy();
    const file = new File(["attributes\nx\n"], "listings.csv", { type: "text/csv" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findByText("₹29.50")).toBeTruthy();
    expect(upload).toHaveBeenCalledWith("org-1", { model_id: "m-1", file_name: "listings.csv", csv: "attributes\nx\n" });
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(await screen.findByText(/Waiting for a device/)).toBeTruthy();
  });

  it("shows the API's refusal of a file that isn't our sample", async () => {
    serve([]);
    vi.spyOn(bulk, "upload").mockRejectedValue(new PlatformError(403, "SAMPLE_DATA_ONLY", "no"));
    const { container } = renderEn(<BulkRuns />);
    await screen.findByText("New run");
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["a\nb\n"], "mine.csv")] } });
    expect(await screen.findByText(/Only rows from our sample file/)).toBeTruthy();
  });

  it("follows a run that is going and never invents a time", async () => {
    const running = makeRun("running", { rows_done: 100, preview: [{ row: 1, input: "in", answer: "<img src=x>" }] });
    serve([running]);
    vi.spyOn(bulk, "run").mockResolvedValue(running);
    const { container } = renderEn(<BulkRuns />);
    expect(await screen.findByText("Time left: working it out")).toBeTruthy();
    expect(await screen.findByText("<img src=x>")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("link", { name: "Download results" })).toBeNull();
  });

  it("keeps the last progress and says so when a check fails", async () => {
    serve([makeRun("running", { rows_done: 100 })]);
    vi.spyOn(bulk, "run").mockRejectedValue(new PlatformError(0, "OFFLINE", "x"));
    renderEn(<BulkRuns />);
    expect(await screen.findByText(/Couldn't get the latest progress/)).toBeTruthy();
    expect(screen.getByText("100 of 5,000 rows answered")).toBeTruthy();
  });

  it("asks to sign in again when the session ends during a run", async () => {
    serve([makeRun("running")]);
    vi.spyOn(bulk, "run").mockRejectedValue(new PlatformError(401, "SIGN_IN_REQUIRED", "x"));
    renderEn(<BulkRuns />);
    expect(await screen.findByText("Sign in to run a file")).toBeTruthy();
  });

  it("offers the download only when done", async () => {
    await openRun(makeRun("done"));
    const link = await screen.findByRole("link", { name: "Download results" });
    expect(link.getAttribute("href")).toContain("/orgs/org-1/bulk-runs/r-1/results.csv");
  });

  it("shows why a run failed", async () => {
    await openRun(makeRun("failed", { error: "Too few devices were free." }));
    expect(await screen.findByText("Too few devices were free.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("cancels a run that is waiting", async () => {
    serve([makeRun("queued")]);
    vi.spyOn(bulk, "run").mockResolvedValue(makeRun("queued"));
    const cancel = vi.spyOn(bulk, "cancel").mockResolvedValue(makeRun("cancelled"));
    renderEn(<BulkRuns />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith("org-1", "r-1"));
    expect(await screen.findByText("This run was cancelled.")).toBeTruthy();
  });
});
