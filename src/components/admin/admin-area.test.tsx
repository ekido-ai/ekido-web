// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { AdminArea } from "./admin-area";

const teams = [
  { org_id: "org1", name: "Ekido", members: 4, active_keys: 1, created_at: "2026-12-29T09:00:00" },
  { org_id: "org2", name: "Acme", members: 1, active_keys: 0, created_at: "2026-12-29T09:00:00" },
];
const me = { user_id: "u1", email: "a@example.com", name: null, orgs: [] };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let on: Record<string, boolean>;
let calls: { method: string; path: string; body: unknown }[];
let broken: string | null;

beforeEach(() => {
  on = { org1: false, org2: false };
  calls = [];
  broken = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (`${method} ${path}` === broken) return reply({ error: "NOT_FOUND", detail: "No such team." }, 404);
    if (path === "/v1/me") return reply(me);
    if (path === "/v1/admin/orgs") return reply(teams);
    if (path === "/v1/admin/jobs") return reply([]);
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

async function openTeams() {
  renderEn(<AdminArea />);
  fireEvent.click(await screen.findByRole("tab", { name: "Teams" }));
}

describe("The assistant's switch on the Teams tab", () => {
  it("turns the assistant on for one team only, and off again", async () => {
    await openTeams();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on the assistant for Ekido" }));
    await screen.findByText("The assistant is on for Ekido.");
    expect(calls.filter((c) => c.method === "PUT")).toEqual([{ method: "PUT", path: "/v1/admin/assistant/teams/org1", body: { enabled: true } }]);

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
