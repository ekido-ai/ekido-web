// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { DeletionStatusForm } from "./deletion-status-form";

const RECEIPT = "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345-6789";
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let lastCall: { url: string; init?: RequestInit } | null = null;
let mockFetch: () => Promise<Response>;

beforeEach(() => {
  lastCall = null;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/deletion-status");
  mockFetch = async () => reply({ status: "scheduled", requested_at: "2026-12-01T10:00:00Z", completed_at: null });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    lastCall = { url: String(url), init };
    return mockFetch();
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

function submit(code = RECEIPT) {
  const input = screen.getByLabelText(/Receipt code/) as HTMLInputElement;
  fireEvent.change(input, { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Check status" }));
  return input;
}

describe("DeletionStatusForm", () => {
  it("disables autocomplete and sends the code only in the POST body without cookies or storage", async () => {
    renderEn(<DeletionStatusForm />);
    const input = submit(`  ${RECEIPT}  `);
    expect(input.getAttribute("autocomplete")).toBe("off");

    await screen.findByText("Deletion is in progress");
    expect(lastCall).not.toBeNull();
    expect(new URL(lastCall!.url).pathname).toBe("/v1/account-deletions/status");
    expect(new URL(lastCall!.url).search).toBe("");
    expect(lastCall!.url).not.toContain(RECEIPT);
    expect(lastCall!.init?.method).toBe("POST");
    expect(lastCall!.init?.credentials).toBe("omit");
    expect(JSON.parse(String(lastCall!.init?.body))).toEqual({ receipt: RECEIPT });

    expect(window.location.href).not.toContain(RECEIPT);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("shows the scheduled status with the request date in a live region", async () => {
    renderEn(<DeletionStatusForm />);
    submit();
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Deletion is in progress");
    expect(status.textContent).toContain("Requested on Dec 1, 2026.");
    expect(status.textContent).not.toContain("Finished on");
  });

  it("shows the done status with both dates", async () => {
    mockFetch = async () =>
      reply({ status: "done", requested_at: "2026-12-01T10:00:00Z", completed_at: "2026-12-10T10:00:00Z" });
    renderEn(<DeletionStatusForm />);
    submit();
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Deletion is finished");
    expect(status.textContent).toContain("Requested on Dec 1, 2026.");
    expect(status.textContent).toContain("Finished on Dec 10, 2026.");
  });

  it("shows needs_attention plainly without promising a day", async () => {
    mockFetch = async () =>
      reply({ status: "needs_attention", requested_at: "2026-11-01T10:00:00Z", completed_at: null });
    renderEn(<DeletionStatusForm />);
    submit();
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("This is taking longer than it should");
    expect(status.textContent).toContain("Requested on Nov 1, 2026.");
    expect(status.textContent).not.toMatch(/30 days|tomorrow|next week|by \d/i);
  });

  it("explains 404 as wrong or older than 90 days after deletion finished", async () => {
    mockFetch = async () => reply({ error: "NOT_FOUND", detail: "No matching deletion receipt was found." }, 404);
    renderEn(<DeletionStatusForm />);
    submit("WRONG-CODE");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We couldn't find that code");
    expect(alert.textContent).toContain("90 days");
    expect(alert.textContent).toContain("wrong");
  });

  it("explains 429 in plain words with and without retry_after", async () => {
    mockFetch = async () => reply({ error: "RATE_LIMITED", detail: "Too many checks.", retry_after: 600 }, 429);
    renderEn(<DeletionStatusForm />);
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Too many checks");
    expect(alert.textContent).toContain("10 minutes");

    mockFetch = async () => reply({ error: "RATE_LIMITED", detail: "Too many checks." }, 429);
    fireEvent.click(screen.getByRole("button", { name: "Check status" }));
    const next = await screen.findByRole("alert");
    expect(next.textContent).toContain("Please wait a few minutes and try again.");
  });

  it("explains offline errors in plain words", async () => {
    mockFetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    renderEn(<DeletionStatusForm />);
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Can't reach Ekido");
    expect(alert.textContent).toContain("internet connection");
  });

  it("asks for a code before making a request", () => {
    renderEn(<DeletionStatusForm />);
    submit("   ");
    expect(screen.getByRole("alert").textContent).toContain("Enter your receipt code first.");
    expect(lastCall).toBeNull();
  });
});
