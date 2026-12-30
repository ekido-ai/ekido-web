// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { TeamSettings } from "./team-settings";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let deletes: number;
let refusal: Response | null;

beforeEach(() => {
  deletes = 0;
  refusal = null;
  localStorage.setItem("ekido.account", "1");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method === "DELETE") {
      deletes++;
      return refusal ?? reply({ status: "SCHEDULED", due_by: "2027-01-29T00:00:00Z" }, 202);
    }
    return reply({ user_id: "u1", email: "Asha@example.com", name: null, orgs: [] });
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const type = (value: string) => fireEvent.change(screen.getByLabelText(/Type Asha@example.com to confirm/), { target: { value } });
const forGood = () => screen.getByRole("button", { name: "Delete for good" }) as HTMLButtonElement;

describe("Your data", () => {
  it("offers a copy of the person's own data", async () => {
    renderEn(<TeamSettings />);
    const link = await screen.findByRole("link", { name: "Download my data" });
    expect(new URL((link as HTMLAnchorElement).href).pathname).toBe("/v1/me/data-export");
  });

  it("deletes only after the person's own email is typed", async () => {
    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    expect(forGood().disabled).toBe(true);
    type("someone@example.com");
    fireEvent.submit(forGood().closest("form")!);
    expect(deletes).toBe(0);
    type(" asha@example.com ");
    fireEvent.click(forGood());
    await screen.findByText("Your account is deleted");
    expect(deletes).toBe(1);
    expect(localStorage.getItem("ekido.account")).toBeNull();
  });

  it("changes nothing when the person keeps the account", async () => {
    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    type("asha@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect(forGood().disabled).toBe(true);
    expect(deletes).toBe(0);
  });

  it("says what to do first when the server refuses", async () => {
    refusal = reply({ error: "OWNER_OF_SHARED_TEAM", detail: "Make someone else an owner first." }, 409);
    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    type("asha@example.com");
    fireEvent.click(forGood());
    await screen.findByText("Make someone else an owner first.");
    expect(screen.queryByText("Your account is deleted")).toBeNull();
    expect(localStorage.getItem("ekido.account")).toBe("1");
  });
});
