// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { takeReturn } from "@/lib/auth-return";
import { platform } from "@/lib/platform/api";
import { AssistantChat } from "./assistant-chat";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("AssistantChat account hint handling", () => {
  it("does not call /v1/me on load when there is no account hint", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    renderEn(<AssistantChat />);
    await screen.findByText("Sign in to talk to the assistant");
    expect(screen.getByRole("button", { name: "Already signed in?" })).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("opens the chat when the hint is present and /v1/me succeeds with a team", async () => {
    localStorage.setItem("ekido.account", "1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ user_id: "u1", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Acme", role: "owner" }] }),
        { status: 200 },
      ),
    );

    renderEn(<AssistantChat />);
    await screen.findByPlaceholderText("Describe the job");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(new URL(String(fetchSpy.mock.calls[0][0])).pathname).toBe("/v1/me");
  });

  it("asks to make a team when the hint is present and /v1/me succeeds with no team", async () => {
    localStorage.setItem("ekido.account", "1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ user_id: "u1", email: "a@example.com", name: null, orgs: [] }), { status: 200 }),
    );

    renderEn(<AssistantChat />);
    await screen.findByText("Make a team first");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("comes back here after sign-in, once a link was asked for", async () => {
    vi.spyOn(platform, "startEmailSignIn").mockResolvedValue({ sent: true });
    renderEn(<AssistantChat />);
    await screen.findByText("Sign in to talk to the assistant");
    expect(takeReturn()).toBeNull(); // only looking at the page changes nothing
    const email = screen.getByRole("textbox");
    fireEvent.change(email, { target: { value: "asha@example.com" } });
    fireEvent.submit(email.closest("form")!);
    expect(takeReturn()).toBe("/assistant");
  });

  it("shows the sign-in panel and drops the hint when the session has expired (401)", async () => {
    localStorage.setItem("ekido.account", "1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "SIGN_IN_REQUIRED", detail: "Sign in first." }), { status: 401 }),
    );

    renderEn(<AssistantChat />);
    await screen.findByText("Sign in to talk to the assistant");
    await waitFor(() => expect(localStorage.getItem("ekido.account")).toBeNull());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Already signed in?" })).toBeNull();
  });

  it("lets a signed-in user with a missing hint check their session and open the chat", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ user_id: "u1", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Acme", role: "owner" }] }),
        { status: 200 },
      ),
    );

    renderEn(<AssistantChat />);
    const check = await screen.findByRole("button", { name: "Already signed in?" });
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(check);
    await screen.findByPlaceholderText("Describe the job");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ekido.account")).toBe("1");
  });

  it("hides the session check button after a no-hint user gets 401", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "SIGN_IN_REQUIRED", detail: "Sign in first." }), { status: 401 }),
    );

    renderEn(<AssistantChat />);
    fireEvent.click(await screen.findByRole("button", { name: "Already signed in?" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Already signed in?" })).toBeNull());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Sign in to talk to the assistant")).toBeTruthy();
  });
});
