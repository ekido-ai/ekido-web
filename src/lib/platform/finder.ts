/*
 * The homepage finder: it matches a person's own words to one of the recipes Ekido can train today. It is a plain, local
 * matcher (no model, no network), so it answers at once, works for anyone without signing in, and the text never leaves
 * the browser. It is not the AI assistant: that one needs a signed-in team and has not passed its evaluation (90% valid and
 * right), so it stays off for customers. When it does pass, it can sit behind the same box, and this stays as the fallback.
 *
 * The phrases come from the recipe cards the assistant is tested on (ekido-platform, assistant_cards.py): how real shop
 * owners ask, in English, Hindi (Devanagari) and Hinglish. A word is a stem: "refund" also matches "refunds".
 * When it is not sure it says so and asks which of the jobs fits, instead of guessing.
 */

export type FinderResult =
  | { kind: "empty" }
  | { kind: "match"; recipeId: string; score: number }
  | { kind: "unsure"; options: string[] }
  | { kind: "not_yet"; about: UnsupportedKind; closest: string | null };

export type UnsupportedKind = "translation" | "images_or_voice" | "coding" | "marketing_copy" | "general_chat";

type Weighted = readonly [stem: string, weight: number];

/** Stems per recipe, lower-case. Weight 3 names the job outright; 1 is a hint that only counts with others. */
const RECIPES: Record<string, readonly Weighted[]> = {
  "ticket-sorter-hinglish": [
    ["ticket", 3], ["complaint", 3], ["shikayat", 3], ["शिकायत", 3], ["टिकट", 3], ["support", 1], ["categor", 2], ["classif", 2],
    ["baant", 2], ["bant", 1], ["बाँट", 2], ["बांट", 2], ["छाँट", 2], ["sort", 2], ["route", 1], ["whatsapp", 1], ["message", 1],
    ["sandesh", 1], ["संदेश", 1], ["email", 1], ["refund", 1], ["order", 1], ["query", 1], ["queries", 1],
  ],
  "invoice-fields": [
    ["invoice", 3], ["gstin", 3], ["इनवॉइस", 3], ["बिल", 2], ["bill", 2], ["receipt", 2], ["gst", 2], ["extract", 2], ["nikal", 2],
    ["निकाल", 2], ["supplier", 1], ["vendor", 1], ["विक्रेता", 1], ["amount", 1], ["राशि", 1], ["total", 1], ["field", 1], ["accounts", 1],
    ["accountant", 1], ["purchase", 1],
  ],
  "product-descriptions": [
    ["description", 3], ["विवरण", 3], ["listing", 2], ["catalog", 2], ["product", 2], ["उत्पाद", 2], ["kurti", 1], ["specs", 1], ["spec", 1],
    ["fabric", 1], ["size", 1], ["store", 1], ["online", 1], ["ecommerce", 1], ["e-commerce", 1], ["likh", 1], ["write", 1], ["लिख", 1],
    ["attributes", 1],
  ],
  "faq-bot-hinglish": [
    ["faq", 3], ["chatbot", 3], ["chat bot", 3], ["bot", 2], ["sawal", 3], ["सवाल", 3], ["jawab", 2], ["जवाब", 2], ["answer", 1],
    ["question", 1], ["timing", 2], ["opening hours", 2], ["fees", 1], ["fee", 1], ["delivery", 1], ["return", 1], ["clinic", 1],
    ["coaching", 1], ["patient", 1], ["customers' questions", 2], ["common", 1],
  ],
  "review-sentiment": [
    ["review", 3], ["sentiment", 3], ["समीक्षा", 3], ["सकारात्मक", 3], ["नकारात्मक", 3], ["positive", 2], ["negative", 2], ["feedback", 2],
    ["unhappy", 2], ["happy", 1], ["mood", 2], ["achha", 1], ["acha", 1], ["bura", 2], ["good or bad", 3], ["rating", 1], ["comment", 1],
    ["google", 1], ["pasand", 1],
  ],
};

/** Jobs Ekido cannot train yet. Only matched when no recipe fits well. */
const UNSUPPORTED: Record<UnsupportedKind, readonly string[]> = {
  translation: ["translate", "translation", "anuvad", "अनुवाद"],
  images_or_voice: ["image", "photo", "picture", "video", "voice", "audio", "tasveer", "फोटो", "तस्वीर", "वीडियो"],
  coding: ["code", "coding", "program", "website", "app ", "software"],
  marketing_copy: ["advert", "instagram", "social media", "caption", "slogan", "poster", "विज्ञापन"],
  general_chat: ["chatgpt", "general chat", "talk to me", "joke", "weather", "news"],
};

/** The best recipe must reach this score, and lead the next one by at least MARGIN, or the finder asks instead of guessing. */
export const MIN_SCORE = 3;
export const MARGIN = 2;

export function normalise(text: string): string {
  return ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}'\- ]+/gu, " ").replace(/\s+/g, " ").trim()} `;
}

function scoreOf(haystack: string, words: readonly Weighted[]): number {
  let score = 0;
  for (const [stem, weight] of words) if (haystack.includes(stem)) score += weight;
  return score;
}

export function scores(text: string): Record<string, number> {
  const haystack = normalise(text);
  return Object.fromEntries(Object.entries(RECIPES).map(([id, words]) => [id, scoreOf(haystack, words)]));
}

export const RECIPE_IDS = Object.keys(RECIPES);

/** Finds the job for a person's words. `known` limits the answer to recipes the server actually offers. */
export function findRecipe(text: string, known: readonly string[] = RECIPE_IDS): FinderResult {
  const trimmed = text.trim();
  if (trimmed.length < 3) return { kind: "empty" };
  const all = scores(trimmed);
  const ranked = Object.entries(all).filter(([id]) => known.includes(id)).sort((a, b) => b[1] - a[1]);
  const [best, second] = [ranked[0], ranked[1]];
  const haystack = normalise(trimmed);

  const strong = best && best[1] >= MIN_SCORE && best[1] - (second?.[1] ?? 0) >= MARGIN;
  if (strong) return { kind: "match", recipeId: best[0], score: best[1] };

  // Nothing fits well. A request for something Ekido cannot do yet says so, with the nearest job when one is close.
  for (const [kind, words] of Object.entries(UNSUPPORTED) as [UnsupportedKind, readonly string[]][]) {
    if (words.some((w) => haystack.includes(w))) {
      return { kind: "not_yet", about: kind, closest: best && best[1] >= MIN_SCORE ? best[0] : null };
    }
  }
  // Two jobs close together, or hints only: ask, naming the likely ones first.
  const options = ranked.filter(([, s]) => s > 0).slice(0, 3).map(([id]) => id);
  return { kind: "unsure", options: options.length >= 2 ? options : ranked.slice(0, 3).map(([id]) => id) };
}
