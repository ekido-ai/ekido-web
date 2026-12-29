import { describe, expect, it } from "vitest";
import { PlatformError } from "./api";
import { explainError } from "./explain-error";

// A translator that shows the key and any value, so the test reads what would be said.
const t = (key: string, values?: Record<string, string | number>) => (values ? `${key}:${JSON.stringify(values)}` : key);

describe("explainError", () => {
  it("names the cause and the next step for the codes we know", () => {
    expect(explainError(new PlatformError(0, "OFFLINE", "x"), t)).toContain("offline");
    expect(explainError(new PlatformError(403, "ASSISTANT_NOT_ENABLED", "x"), t)).toContain("assistantOff");
    expect(explainError(new PlatformError(401, "SIGN_IN_REQUIRED", "x"), t)).toContain("signIn");
  });
  it("tells a rate limit how long to wait", () => {
    expect(explainError(new PlatformError(429, "RATE_LIMITED", "x", 12), t)).toContain('"seconds":12');
  });
  it("falls back on the status for a code it does not know", () => {
    expect(explainError(new PlatformError(404, "X", "x"), t)).toBe("missing");
    expect(explainError(new PlatformError(403, "X", "x"), t)).toBe("noAccess");
    expect(explainError(new PlatformError(502, "X", "x"), t)).toBe("serverBusy");
  });
  it("never shows a raw error from something that is not ours", () => {
    expect(explainError(new TypeError("Failed to fetch"), t)).toBe("unknown");
  });
});
