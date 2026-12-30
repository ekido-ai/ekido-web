// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { TeamSettings } from "./team-settings";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const RECEIPT = "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345-6789";
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let deletes: number;
let refusal: Response | null;
let deleteBody: Record<string, unknown>;

beforeEach(() => {
  deletes = 0;
  refusal = null;
  deleteBody = { status: "SCHEDULED", due_by: "2027-01-29T00:00:00Z" };
  replace.mockClear();
  localStorage.setItem("ekido.account", "1");
  sessionStorage.clear();
  window.history.replaceState(null, "", "/settings");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    if (init?.method === "DELETE") {
      deletes++;
      return refusal ?? reply(deleteBody, 202);
    }
    return reply({ user_id: "u1", email: "Asha@example.com", name: null, orgs: [] });
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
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

  it("keeps the plain deleted screen when the server sends no receipt", async () => {
    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    type("asha@example.com");
    fireEvent.click(forGood());
    await screen.findByText("Your account is deleted");
    expect(screen.queryByText("Save your deletion receipt")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    expect(screen.queryByRole("button", { name: "I've saved it, leave this page" })).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows a receipt once, copies it, stores it nowhere, and waits for the leave button", async () => {
    deleteBody = { status: "SCHEDULED", due_by: "2027-01-29T00:00:00Z", receipt: RECEIPT };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    type("asha@example.com");
    fireEvent.click(forGood());

    await screen.findByText("Save your deletion receipt");
    expect(screen.getByText(RECEIPT)).toBeTruthy();
    expect(screen.getByText(/only time this code will be shown/i)).toBeTruthy();
    expect(screen.getByText(/can't send it again/i)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Check deletion status" }) as HTMLAnchorElement;
    expect(new URL(link.href).pathname).toBe("/deletion-status");

    // Never stored in browser storage or address bar.
    expect(window.location.href).not.toContain(RECEIPT);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // No automatic redirect before the button is pressed.
    expect(replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(RECEIPT);
    await screen.findByRole("button", { name: "Copied" });
    expect(replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "I've saved it, leave this page" }));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("tells the person to select and copy manually if clipboard access fails", async () => {
    deleteBody = { status: "SCHEDULED", due_by: "2027-01-29T00:00:00Z", receipt: RECEIPT };
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    renderEn(<TeamSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    type("asha@example.com");
    fireEvent.click(forGood());

    await screen.findByText("Save your deletion receipt");
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByText("Couldn't copy automatically. Select the code and copy it.");
    expect(replace).not.toHaveBeenCalled();
  });
});
