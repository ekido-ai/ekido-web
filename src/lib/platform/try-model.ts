import { PlatformError } from "@/lib/platform/api";
import { apiBase } from "@/lib/platform/train";

/*
 * Asking a finished model a question through the public API (ekido-inference: POST /v1/models/{id}/predict). The model was trained
 * on the recipe's own prompt (ekido-core recipes.py), so a plain sentence has to be put into that shape before it is sent.
 */
const PROMPTS: Record<string, { instruction: string; input: string; answer: string; example: string }> = {
  "ticket-sorter-hinglish": { instruction: "Sort this customer support ticket into exactly one category: complaint, order, question, refund or other.", input: "Ticket", answer: "Category", example: "Mera refund abhi tak nahi aaya" },
  "invoice-fields": { instruction: "Extract vendor, invoice_no, date, total and gstin from this invoice as JSON.", input: "Invoice", answer: "JSON", example: "Sharma Traders, Invoice INV-102, 12/11/2026, Total Rs 4,500, GSTIN 27ABCDE1234F1Z5" },
  "product-descriptions": { instruction: "Write a short, friendly product description from these details.", input: "Product", answer: "Description", example: "name: t-shirt; material: cotton; colour: navy; size: L; feature: ribbed collar" },
  "faq-bot-hinglish": { instruction: "Answer the customer's question for the clinic, in the language they used.", input: "Question", answer: "Answer", example: "Clinic kitne baje khulta hai?" },
  "review-sentiment": { instruction: "Is this review positive, negative or neutral? Answer with one word.", input: "Review", answer: "Sentiment", example: "Delivery late thi par product accha hai" },
};

export const exampleInput = (recipeId: string | null) => (recipeId && PROMPTS[recipeId]?.example) || "";

export function modelPrompt(recipeId: string | null, value: string): string {
  const p = recipeId ? PROMPTS[recipeId] : undefined;
  return p ? `${p.instruction}\n${p.input}: ${value.trim()}\n${p.answer}:` : value.trim();
}

export const predictUrl = (modelId: string) => `${apiBase()}/models/${encodeURIComponent(modelId)}/predict`;

export const curlFor = (modelId: string, recipeId: string | null, value: string) =>
  [
    `curl -X POST ${predictUrl(modelId)} \\`,
    `  -H "Authorization: Bearer $EKIDO_KEY" -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify({ inputs: [modelPrompt(recipeId, value || exampleInput(recipeId))] }).replace(/'/g, "'\\''")}'`,
  ].join("\n");

export async function predict(modelId: string, key: string, recipeId: string | null, value: string): Promise<{ output: string; latencyMs: number | null }> {
  let response: Response;
  try {
    response = await fetch(predictUrl(modelId), {
      method: "POST",
      credentials: "omit",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ inputs: [modelPrompt(recipeId, value)] }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new PlatformError(0, "OFFLINE", "Couldn't reach Ekido. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.error === "string" ? data.error : typeof data?.error?.code === "string" ? data.error.code : `HTTP_${response.status}`;
    throw new PlatformError(response.status, code, data?.detail ?? data?.error?.message ?? "Something went wrong. Try again.");
  }
  return { output: String(data?.outputs?.[0] ?? ""), latencyMs: typeof data?.usage?.latency_ms === "number" ? data.usage.latency_ms : null };
}
