import type { Recipe } from "@/lib/platform/train";

/*
 * The same checks the Platform runs on upload (row_problems in ekido-platform), run in the browser first, so a person
 * sees every problem with their file at once instead of one error after an upload. The Platform still checks again.
 */
export const MIN_TEST_ROWS = 20;
export const MAX_CELL_CHARS = 8000;
export const PROBLEMS_SHOWN = 8;

type Rows = { train: Record<string, string>[]; test: Record<string, string>[] };

export type Problem = { key: string; values: Record<string, string | number> };

/** Every reason these rows don't fit the recipe. Empty means the file is fine to upload. */
export function checkRows(rows: Rows, recipe: Recipe): Problem[] {
  const { input, answer } = recipe.columns;
  const labels = new Set(recipe.labels.map((l) => l.toLowerCase()));
  const problems: Problem[] = [];
  if (rows.train.length < 1) problems.push({ key: "problemNoTrain", values: {} });
  if (rows.test.length < MIN_TEST_ROWS) problems.push({ key: "needTest", values: { have: rows.test.length } });
  for (const [split, list] of [["train", rows.train], ["test", rows.test]] as const) {
    list.forEach((row, index) => {
      const n = index + 1;
      for (const column of [input, answer]) {
        const value = (row[column] ?? "").trim();
        if (!value) problems.push({ key: "problemEmpty", values: { split, n, column } });
        else if (value.length > MAX_CELL_CHARS) problems.push({ key: "problemLong", values: { split, n, column, max: MAX_CELL_CHARS } });
      }
      if (labels.size > 0) {
        const value = (row[answer] ?? "").trim().toLowerCase();
        if (value && !labels.has(value)) problems.push({ key: "problemLabel", values: { split, n, column: answer, labels: recipe.labels.join(", ") } });
      }
    });
  }
  const seen = new Set(rows.train.map((r) => (r[input] ?? "").trim().toLowerCase()));
  const leaked = rows.test.filter((r) => seen.has((r[input] ?? "").trim().toLowerCase())).length;
  if (leaked > 0) problems.push({ key: "problemLeak", values: { n: leaked } });
  return problems;
}
