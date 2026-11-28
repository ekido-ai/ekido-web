import { describe, expect, it } from "vitest";
import { checkTime } from "./check-time";

describe("checkTime", () => {
  it("matches the measured short-answer and long-answer checks", () => {
    expect(checkTime("classification", 100)).toEqual({ minutes: 7, longAnswers: false });
    expect(checkTime("generation", 60)).toEqual({ minutes: 47, longAnswers: true });
  });
  it("treats every task that writes text as long", () => {
    for (const task of ["extraction", "generation", "qa"]) expect(checkTime(task, 20).longAnswers).toBe(true);
  });
  it("never promises less than two minutes", () => {
    expect(checkTime("classification", 20).minutes).toBe(2);
  });
});
