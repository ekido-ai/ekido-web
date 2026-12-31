// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, lock, type AdminLock } from "@/lib/platform/admin";
import { useAdmin } from "./admin-ui";
import { renderHook, act, waitFor, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { answerWithPasskey, createPasskey, PasskeyCancelled } from "@/lib/platform/passkey";
import { AdminArea } from "./admin-area";

vi.mock("@/lib/platform/passkey", async (original) => ({
  ...(await original<typeof import("@/lib/platform/passkey")>()),
  passkeysWork: () => true,
  answerWithPasskey: vi.fn(async (options: { ask: string }) => ({ signed: options.ask })),
  createPasskey: vi.fn(async () => ({ made: true })),
}));

const teams = [
  { org_id: "org1", name: "Ekido", members: 4, active_keys: 1, paused: false, created_at: "2026-12-29T09:00:00" },
  { org_id: "org2", name: "Acme", members: 1, active_keys: 0, paused: false, created_at: "2026-12-29T09:00:00" },
];
const me = { user_id: "u1", email: "a@example.com", name: null, orgs: [] };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let on: Record<string, boolean>;
let plansVisible: boolean;
let calls: { method: string; path: string; body: unknown; confirm?: unknown }[];
let door: "open" | "shut" | "new";
let broken: string | null;

beforeEach(() => {
  on = { org1: false, org2: false };
  plansVisible = false;
  calls = [];
  broken = null;
  door = "open";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const confirm = new Headers(init?.headers).get("x-ekido-confirm");
    calls.push({ method, path, body, ...(confirm ? { confirm: JSON.parse(confirm) } : {}) });
    if (path === "/v1/admin/lock") return reply({ state: door, email: me.email, passkeys: door === "open" ? [{ id: "k1", name: "Laptop", created_at: "2026-12-30T02:00:00Z", last_used_at: null }] : [] });
    if (path.endsWith("/options")) return reply({ challenge_id: "c1", options: { ask: path.includes("confirm") ? `${body.method} ${body.path} ${body.body}` : path } });
    if (path === "/v1/admin/lock/shut") return reply({ state: "shut" });
    if (path === "/v1/admin/lock/open" || path === "/v1/admin/lock/setup") {
      door = "open";
      return reply({ state: "open" });
    }
    if (path === "/v1/admin/overview") return reply({ people: 3, teams: 2, teams_paused: 0, orders: { HELD: { count: 1, amount_paise: 11682 } }, bulk_runs_active: 0, paused: [], refused_today: 0 });
    if (path === "/v1/admin/switches") return reply([{ name: "orders", paused: false, since: null }]);
    if (path === "/v1/admin/plans/visibility") {
      if (method === "PUT") {
        plansVisible = Boolean(body.visible);
        return reply({ visible: plansVisible });
      }
      return reply({ visible: plansVisible, updated_at: null });
    }
    if (`${method} ${path}` === broken) return reply({ error: "NOT_FOUND", detail: "No such team." }, 404);
    if (path === "/v1/me") return reply(me);
    if (path === "/v1/admin/orgs") return reply(teams);
    if (path === "/v1/admin/jobs") return reply([job]);
    if (path === "/v1/admin/jobs/j1") return reply({ job, checkpoints: [] });
    if (path === "/v1/admin/orders") return reply([{ order_id: "o1", org_id: "org1", amount_paise: 500, status: "HELD" }]);
    if (path === "/v1/admin/payments") return reply([]);
    if (path === "/v1/admin/assistant/teams") return reply(teams.map((t) => ({ org_id: t.org_id, team: t.name, enabled: on[t.org_id] })));
    const org = path.replace("/v1/admin/assistant/teams/", "");
    on[org] = body.enabled;
    return reply({ org_id: org, enabled: body.enabled });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("drops a late open answer after Lock now", async () => {
  renderEn(<AdminArea />);
  fireEvent.click(await screen.findByRole("tab", { name: "Passkeys" }));
  const pending = Promise.withResolvers<AdminLock>();
  vi.spyOn(lock, "state").mockReturnValue(pending.promise);
  vi.spyOn(lock, "addAnother").mockResolvedValue({ id: "k2", name: "Phone", created_at: "", last_used_at: null });
  fireEvent.click(screen.getByRole("button", { name: "Add another passkey" }));
  await waitFor(() => expect(lock.state).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Lock now" }));
  await act(async () => pending.resolve({ state: "open", email: me.email, passkeys: [] }));
  expect(screen.queryByRole("tab", { name: "Teams" })).toBeNull();
});

it("keeps the newest admin result when an older request finishes last", async () => {
  const first = Promise.withResolvers<string>();
  const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue("Team B");
  const { result } = renderHook(() => useAdmin(load));
  await act(async () => result.current.refresh());
  await act(async () => first.resolve("Team A"));
  expect(result.current.data).toBe("Team B");
});

const job = { job_id: "j1", state: "OPEN", budget_usdc: "12.50" };

it.each([["Jobs", "Cancel job"], ["Payments", "Refund"]])("disables %s confirmation while a change is pending", async (tab, label) => {
  vi.mocked(answerWithPasskey).mockImplementationOnce(() => new Promise(() => {}));
  renderEn(<AdminArea />);
  fireEvent.click(await screen.findByRole("tab", { name: tab }));
  if (tab === "Jobs") fireEvent.click(await screen.findByText("j1"));
  const button = await screen.findByRole("button", { name: label });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button.hasAttribute("disabled")).toBe(true);
});

it.each([["fiat", "₹12.50"], ["usdc", "12.5 USDC"], [undefined, "12.5"]] as const)("formats %s budgets in jobs and details", async (payment_rail, expected) => {
  const row = { ...job, payment_rail };
  vi.spyOn(admin, "jobs").mockResolvedValue([row]);
  vi.spyOn(admin, "job").mockResolvedValue({ job: row, checkpoints: [] });
  renderEn(<AdminArea />);
  fireEvent.click(await screen.findByRole("tab", { name: "Jobs" }));
  const open = await screen.findByText("j1");
  expect(screen.getByText(expected)).toBeTruthy();
  fireEvent.click(open);
  await screen.findByRole("button", { name: "Cancel job" });
  expect(screen.getByText(expected)).toBeTruthy();
});

async function openTeams() {
  renderEn(<AdminArea />);
  fireEvent.click(await screen.findByRole("tab", { name: "Teams" }));
}

describe("The assistant's switch on the Teams tab", () => {
  it("turns the assistant on for one team only, and off again", async () => {
    await openTeams();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on the assistant for Ekido" }));
    await screen.findByText("The assistant is on for Ekido.");
    const asked = 'PUT /v1/admin/assistant/teams/org1 {"enabled":true}';
    expect(calls.filter((c) => c.method === "PUT")).toEqual([
      { method: "PUT", path: "/v1/admin/assistant/teams/org1", body: { enabled: true }, confirm: { challenge_id: "c1", credential: { signed: asked } } },
    ]);

    fireEvent.click(await screen.findByRole("button", { name: "Turn off the assistant for Ekido" }));
    await screen.findByText("The assistant is off for Ekido.");
    expect(on).toEqual({ org1: false, org2: false });
    expect(screen.getByRole("button", { name: "Turn on the assistant for Acme" })).toBeTruthy();
  });

  it("says so when the change is refused, and keeps showing the real state", async () => {
    broken = "PUT /v1/admin/assistant/teams/org1";
    await openTeams();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on the assistant for Ekido" }));
    await screen.findByText("No such team.");
    expect(await screen.findByRole("button", { name: "Turn on the assistant for Ekido" })).toBeTruthy();
  });

  it("offers no button while the state isn't known", async () => {
    broken = "GET /v1/admin/assistant/teams";
    await openTeams();
    await screen.findByText("Couldn't load who has the assistant. Refresh to try again.");
    expect(screen.getByText("Ekido")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Turn on/ })).toBeNull();
  });
});

describe("The admin area's lock", () => {
  const read = () => calls.filter((c) => c.path.startsWith("/v1/admin/") && !c.path.startsWith("/v1/admin/lock"));

  it("shows nothing and asks for nothing until the passkey opens it", async () => {
    door = "shut";
    renderEn(<AdminArea />);
    const open = await screen.findByRole("button", { name: "Open with passkey" });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(read()).toEqual([]);
    fireEvent.click(open);
    expect(await screen.findByText("₹116.82")).toBeTruthy();
    expect(answerWithPasskey).toHaveBeenCalledWith({ ask: "/v1/admin/lock/open/options" });
  });

  it("needs a setup code for the first passkey", async () => {
    door = "new";
    renderEn(<AdminArea />);
    fireEvent.change(await screen.findByLabelText("Setup code"), { target: { value: " ABCDE-FGHJK " } });
    fireEvent.click(screen.getByRole("button", { name: "Add passkey" }));
    await screen.findByRole("tab", { name: "Overview" });
    expect(createPasskey).toHaveBeenCalled();
    expect(calls.find((c) => c.path === "/v1/admin/lock/setup")?.body).toMatchObject({ setup_code: "ABCDE-FGHJK", credential: { made: true } });
  });

  it("takes a setup code when every passkey is lost", async () => {
    door = "shut";
    renderEn(<AdminArea />);
    fireEvent.click(await screen.findByRole("button", { name: "Lost your passkey? Use a setup code" }));
    fireEvent.change(screen.getByLabelText("Setup code"), { target: { value: "ABCDE-FGHJK" } });
    fireEvent.click(screen.getByRole("button", { name: "Add passkey" }));
    await screen.findByRole("tab", { name: "Overview" });
    expect(calls.some((c) => c.path === "/v1/admin/lock/setup")).toBe(true);
  });

  it("changes nothing when the passkey is cancelled", async () => {
    await openTeams();
    vi.mocked(answerWithPasskey).mockRejectedValueOnce(new PasskeyCancelled());
    fireEvent.click(await screen.findByRole("button", { name: "Turn on the assistant for Ekido" }));
    await screen.findByText("The passkey wasn't used, so nothing was done. Try again.");
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
  });

  it("takes everything off the page when it's locked, by hand or by the server", async () => {
    renderEn(<AdminArea />);
    fireEvent.click(await screen.findByRole("button", { name: "Lock now" }));
    await screen.findByRole("button", { name: "Open with passkey" });
    expect(screen.queryByText("₹116.82")).toBeNull();
    expect(calls.some((c) => c.path === "/v1/admin/lock/shut")).toBe(true);

    cleanup();
    renderEn(<AdminArea />);
    const people = await screen.findByRole("tab", { name: "People" });
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(reply({ error: "ADMIN_LOCKED", detail: "Open the admin area with your passkey." }, 403));
    fireEvent.click(people);
    await screen.findByRole("button", { name: "Open with passkey" });
  });
});

describe("Plans visibility switch on Emergency stop tab", () => {
  it("shows hidden by default and toggles with passkey confirmation", async () => {
    renderEn(<AdminArea />);
    fireEvent.click(await screen.findByRole("tab", { name: "Emergency stop" }));
    await screen.findByText("Hidden from customers");
    const showBtn = screen.getByRole("button", { name: "Show to customers" });
    fireEvent.click(showBtn);
    fireEvent.click(screen.getByRole("button", { name: "Press again to show" }));
    await screen.findByText("Plans are now visible to customers.");
    await screen.findByText("Visible to customers");
    const asked = 'PUT /v1/admin/plans/visibility {"visible":true}';
    expect(calls.filter((c) => c.path === "/v1/admin/plans/visibility" && c.method === "PUT")).toEqual([
      { method: "PUT", path: "/v1/admin/plans/visibility", body: { visible: true }, confirm: { challenge_id: "c1", credential: { signed: asked } } },
    ]);
  });
});
