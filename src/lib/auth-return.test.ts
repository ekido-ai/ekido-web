import { describe, expect, it } from "vitest";
import { rememberReturn, safeReturnPath, takeReturn } from "./auth-return";

function fake() {
  const data = new Map<string, string>();
  return { setItem: (k: string, v: string) => void data.set(k, v), getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => void data.delete(k), data };
}

describe("safeReturnPath", () => {
  it("allows /train, with or without a recipe", () => {
    expect(safeReturnPath("/train")).toBe("/train");
    expect(safeReturnPath("/train?recipe=review-sentiment")).toBe("/train?recipe=review-sentiment");
  });
  it("allows /assistant and /models, exactly", () => {
    expect(safeReturnPath("/assistant")).toBe("/assistant");
    expect(safeReturnPath("/models")).toBe("/models");
    for (const bad of ["/models?x=1", "/models/..", "/assistant/", "//models", "/assistantx"]) expect(safeReturnPath(bad)).toBeNull();
  });
  it("refuses everything else, including other sites and look-alikes", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/settings", "/train/../admin", "/train?recipe=a&x=1", "/train?recipe=", "javascript:alert(1)", "/trainer", 5, null, undefined]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });
});

describe("remember and take", () => {
  it("gives the path back once", () => {
    const s = fake();
    rememberReturn("/train?recipe=faq-bot-hinglish", 1000, s);
    expect(takeReturn(2000, s)).toBe("/train?recipe=faq-bot-hinglish");
    expect(takeReturn(2000, s)).toBeNull();
  });
  it("forgets a path after ten minutes, and removes it anyway", () => {
    const s = fake();
    rememberReturn("/train", 0, s);
    expect(takeReturn(10 * 60 * 1000 + 1, s)).toBeNull();
    expect(s.data.size).toBe(0);
  });
  it("ignores an unsafe path and a damaged entry", () => {
    const s = fake();
    rememberReturn("https://evil.example", 0, s);
    expect(s.data.size).toBe(0);
    s.setItem("ekido.signin-return", "{not json");
    expect(takeReturn(1, s)).toBeNull();
    s.setItem("ekido.signin-return", JSON.stringify({ path: "/admin", at: 1 }));
    expect(takeReturn(2, s)).toBeNull();
  });
  it("does not trust a time in the future", () => {
    const s = fake();
    rememberReturn("/train", 10_000_000, s);
    expect(takeReturn(1000, s)).toBeNull();
  });
});
