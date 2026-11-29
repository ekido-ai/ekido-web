import { afterEach, describe, expect, it, vi } from "vitest";
import { askAssistant } from "./assistant";

const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

describe("askAssistant", () => {
  it("sends the team, the message and the conversation so far", async () => {
    answer(200, { reply: "ok" });
    await askAssistant("org_1", "sort tickets", "conv");
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url.endsWith("/v1/assistant/messages")).toBe(true);
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({ message: "sort tickets", org_id: "org_1", conversation_id: "conv" });
  });
  it("gives the service's own words when it refuses", async () => {
    answer(403, { error: "ASSISTANT_NOT_ENABLED", detail: "The assistant is not switched on for this team yet." });
    await expect(askAssistant("org_1", "hi")).rejects.toMatchObject({ code: "ASSISTANT_NOT_ENABLED", message: "The assistant is not switched on for this team yet." });
  });
});
