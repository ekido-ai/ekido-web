import { describe, expect, it } from "vitest";
import { clock } from "./job-progress";

describe("clock", () => {
  it("shows minutes and seconds", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(252)).toBe("4:12");
    expect(clock(61.6)).toBe("1:02");
    expect(clock(-5)).toBe("0:00");
  });
});
