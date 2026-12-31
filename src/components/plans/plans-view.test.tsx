// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { PlansView } from "./plans-view";
import { PlansLink } from "./plans-link";
import { resetPlansVisibleCache } from "@/lib/platform/plans";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const catalogue = {
  currency: "INR",
  prices_provisional: true,
  plans_visible: false,
  plans: [
    { id: "free", name: "Free", monthly_price_paise: 0, monthly_total_paise: 0, jobs_included: 1, jobs_scope: "lifetime", requests_included: 1000, requests_scope: "month", tiers: ["small"], seats: 1, priority: false },
    { id: "starter", name: "Starter", monthly_price_paise: 99900, monthly_total_paise: 117882, jobs_included: 3, jobs_scope: "period", requests_included: 50000, requests_scope: "period", tiers: ["small", "medium"], seats: 3, priority: false },
    { id: "business", name: "Business", monthly_price_paise: 499900, monthly_total_paise: 589882, jobs_included: 15, jobs_scope: "period", requests_included: 500000, requests_scope: "period", tiers: ["small", "medium", "large"], seats: 10, priority: true },
  ],
  job_tiers: [
    { tier: "small", taxable_paise: 29900, gst_paise: 5382, total_paise: 35282, prices_provisional: true },
    { tier: "medium", taxable_paise: 79900, gst_paise: 14382, total_paise: 94282, prices_provisional: true },
    { tier: "large", taxable_paise: 199900, gst_paise: 35982, total_paise: 235882, prices_provisional: true },
  ],
};

let visible: boolean;
let signedIn: boolean;
let isAdmin: boolean;
let teamPlan: Record<string, unknown>;
let calls: { method: string; path: string; body?: unknown }[];

beforeEach(() => {
  resetPlansVisibleCache();
  visible = false;
  signedIn = false;
  isAdmin = false;
  teamPlan = { plan: "free", subscription_status: null, period_end: null, cancel_at_period_end: false, prices_provisional: true };
  calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (path === "/v1/config") return reply({ plans_visible: visible });
    if (path === "/v1/plans") return reply({ ...catalogue, plans_visible: visible });
    if (path === "/v1/me") {
      if (!signedIn) return reply({ error: "SIGN_IN_REQUIRED", detail: "Sign in." }, 401);
      return reply({ user_id: "u1", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Ekido", role: "owner" }] });
    }
    if (path === "/v1/admin/lock") {
      if (!isAdmin) return reply({ error: "NOT_FOUND", detail: "Not found." }, 404);
      return reply({ state: "shut", email: "a@example.com", passkeys: [] });
    }
    if (path === "/v1/orgs/org1/plan") return reply(teamPlan);
    if (path === "/v1/orgs/org1/plan/subscribe") {
      return reply({ subscription_id: "sub_1", plan: body.plan, status: "PENDING", checkout_url: "https://rzp.io/sub_1" }, 201);
    }
    if (path === "/v1/orgs/org1/plan/change") {
      teamPlan = { ...teamPlan, plan: body.plan, subscription_status: "ACTIVE" };
      return reply(teamPlan);
    }
    if (path === "/v1/orgs/org1/plan/cancel") {
      teamPlan = { ...teamPlan, cancel_at_period_end: true };
      return reply(teamPlan);
    }
    return reply({ error: "NOT_FOUND" }, 404);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PlansView and conditional link", () => {
  it("hides links and returns not found for signed-out and non-admin visitors when switch is off", async () => {
    renderEn(<PlansLink />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole("link", { name: "Plans" })).toBeNull();
    cleanup();

    renderEn(<PlansView />);
    await screen.findByText("Page not found");
    expect(screen.queryByText("Starter")).toBeNull();
    cleanup();

    signedIn = true;
    isAdmin = false;
    renderEn(<PlansView />);
    await screen.findByText("Page not found");
    expect(screen.queryByText("Starter")).toBeNull();
  });

  it("lets admins preview /plans while hidden with a clear banner and test-prices label", async () => {
    signedIn = true;
    isAdmin = true;
    renderEn(<PlansView />);
    await screen.findByText("Hidden from customers.");
    expect(screen.getByText("Test prices")).toBeTruthy();
    expect(screen.getByText("₹999")).toBeTruthy();
    expect(screen.getByText("₹4,999")).toBeTruthy();
    expect(screen.getByText("₹1,178.82 with 18% GST · test price")).toBeTruthy();
  });

  it("shows links and lets a team owner subscribe, upgrade and cancel when visible", async () => {
    visible = true;
    signedIn = true;
    renderEn(<PlansLink />);
    await screen.findByRole("link", { name: "Plans" });
    cleanup();

    renderEn(<PlansView />);
    await screen.findByRole("button", { name: "Choose Starter" });
    expect(screen.queryByText("Hidden from customers.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Choose Starter" }));
    await screen.findByText("Subscription started for Starter. Complete the test checkout link to activate it.");
    expect(screen.getByRole("link", { name: "Open test checkout" }).getAttribute("href")).toBe("https://rzp.io/sub_1");

    cleanup();
    teamPlan = { plan: "starter", subscription_status: "ACTIVE", period_end: "2027-01-31T00:00:00Z", cancel_at_period_end: false, prices_provisional: true };
    renderEn(<PlansView />);
    fireEvent.click(await screen.findByRole("button", { name: "Upgrade to Business" }));
    await screen.findByText("Plan changed to Business.");
    expect(calls.some((c) => c.path === "/v1/orgs/org1/plan/change" && c.method === "POST")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Press again to cancel" }));
    await screen.findByText("Auto-renewal is off. You keep your plan until the paid period ends.");
    expect(calls.some((c) => c.path === "/v1/orgs/org1/plan/cancel" && c.method === "POST")).toBe(true);
  });
});
