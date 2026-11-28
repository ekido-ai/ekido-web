import { describe, expect, it } from "vitest";
import { checkRows } from "./check-rows";
import type { Recipe } from "./train";

const recipe: Recipe = {
  recipe_id: "review-sentiment", title: "Review sentiment", task: "classification",
  columns: { input: "text", answer: "label" }, labels: ["positive", "negative", "neutral"],
  metric: "accuracy", floor: 0.8, quality_terms: "",
};
const row = (text: string, label: string) => ({ text, label });
const many = (n: number, prefix: string, label = "positive") => Array.from({ length: n }, (_, i) => row(`${prefix} ${i}`, label));

describe("checkRows", () => {
  it("accepts a file that fits the recipe", () => {
    expect(checkRows({ train: many(50, "train"), test: many(20, "test") }, recipe)).toEqual([]);
  });
  it("asks for at least 20 test rows", () => {
    expect(checkRows({ train: many(50, "train"), test: many(5, "test") }, recipe).map((p) => p.key)).toContain("needTest");
  });
  it("finds a label the recipe does not allow, with its row", () => {
    const train = [...many(49, "train"), row("odd one", "maybe")];
    const found = checkRows({ train, test: many(20, "test") }, recipe).find((p) => p.key === "problemLabel");
    expect(found?.values).toMatchObject({ split: "train", n: 50, column: "label" });
  });
  it("accepts labels in any letter case, as the Platform does", () => {
    expect(checkRows({ train: [row("a", "POSITIVE"), ...many(10, "t")], test: many(20, "test") }, recipe)).toEqual([]);
  });
  it("finds empty cells", () => {
    const found = checkRows({ train: [row("", "positive"), ...many(10, "t")], test: many(20, "test") }, recipe).map((p) => p.key);
    expect(found).toContain("problemEmpty");
  });
  it("finds test rows that also appear in train", () => {
    const shared = row("same sentence", "positive");
    const found = checkRows({ train: [shared, ...many(10, "t")], test: [shared, ...many(19, "test")] }, recipe).find((p) => p.key === "problemLeak");
    expect(found?.values.n).toBe(1);
  });
  it("finds too-long values", () => {
    const found = checkRows({ train: [row("x".repeat(8001), "positive"), ...many(10, "t")], test: many(20, "test") }, recipe).map((p) => p.key);
    expect(found).toContain("problemLong");
  });
  it("needs training rows", () => {
    expect(checkRows({ train: [], test: many(20, "test") }, recipe).map((p) => p.key)).toContain("problemNoTrain");
  });
});
