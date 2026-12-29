/*
 * A rough time for the quality check that follows training. Two checkers answer every test example one at a time on a CPU, so the time
 * grows with the number of test examples, and far more for tasks whose answers are long. Measured on our servers on 28-29 Nov 2026:
 * 100 one-word answers in 6.5 minutes (about 4 s an example), 60 product descriptions in 47 minutes (about 47 s an example).
 * Update these two numbers when the checkers move to faster machines.
 */
const SECONDS_PER_EXAMPLE = { short: 4, long: 47 };

export function checkTime(task: string, testRows: number): { minutes: number; longAnswers: boolean } {
  const longAnswers = task !== "classification";
  const seconds = testRows * SECONDS_PER_EXAMPLE[longAnswers ? "long" : "short"];
  return { minutes: Math.max(2, Math.ceil(seconds / 60)), longAnswers };
}

/** Recipes whose answers are one word: their check takes minutes. Every other recipe writes text, and its check can take far longer. */
const SHORT_ANSWERS = new Set(["ticket-sorter-hinglish", "review-sentiment"]);
export const usualCheck = (recipeId: string | null): "short" | "long" => (recipeId && SHORT_ANSWERS.has(recipeId) ? "short" : "long");
