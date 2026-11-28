import { describe, expect, it } from "vitest";
import { STALE_AFTER_MS, staleness } from "./stale";

const NOW = Date.parse("2026-11-28T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("staleness", () => {
  it("is not stale before any event has arrived", () => {
    expect(staleness(null, NOW)).toEqual({ stale: false });
  });
  it("is not stale for a job that reported a moment ago", () => {
    expect(staleness(ago(5_000), NOW).stale).toBe(false);
    expect(staleness(ago(STALE_AFTER_MS - 1), NOW).stale).toBe(false);
  });
  it("is stale at the limit and after it", () => {
    expect(staleness(ago(STALE_AFTER_MS), NOW).stale).toBe(true);
  });
  it("reports the age in days and hours for the 14 November test jobs the server still holds", () => {
    const s = staleness("2026-11-14T12:49:23Z", NOW);
    expect(s.stale).toBe(true);
    if (s.stale) {
      expect(s.days).toBe(13);
      expect(s.hours).toBe(13 * 24 + 23);
      expect(s.at.toISOString()).toBe("2026-11-14T12:49:23.000Z");
    }
  });
  it("ignores a time it cannot read instead of calling the job stale", () => {
    expect(staleness("not a time", NOW).stale).toBe(false);
  });
  it("never reports a negative age when the server clock is ahead of the browser's", () => {
    expect(staleness(ago(-60_000), NOW).stale).toBe(false);
  });
});
