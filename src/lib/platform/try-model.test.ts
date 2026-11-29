import { afterEach, describe, expect, it, vi } from "vitest";
import { curlFor, modelPrompt, predict } from "./try-model";

afterEach(() => vi.unstubAllGlobals());

describe("asking a finished model", () => {
  it("puts the words into the shape the model was trained on", () => {
    expect(modelPrompt("review-sentiment", " good ")).toBe("Is this review positive, negative or neutral? Answer with one word.\nReview: good\nSentiment:");
    expect(modelPrompt("unknown-recipe", "hello")).toBe("hello");
  });
  it("keeps the key out of the command it shows", () => {
    const command = curlFor("m1", "review-sentiment", "it's good");
    expect(command).toContain("$EKIDO_KEY");
    expect(command).toContain("it'\\''s good");
  });
  it("sends the key and returns the first answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ outputs: [" positive"], usage: { latency_ms: 900 } }), { status: 200 })));
    await expect(predict("m1", "ek_test_x", "review-sentiment", "good")).resolves.toEqual({ output: " positive", latencyMs: 900 });
    const [, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ek_test_x");
    expect(init.credentials).toBe("omit");
  });
  it("says so when the model is not being served yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "No such model." } }), { status: 404 })));
    await expect(predict("m1", "k", null, "x")).rejects.toMatchObject({ status: 404 });
  });
});
