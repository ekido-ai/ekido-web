import { config } from "@/lib/config";

/*
 * A rough price for a recipe before anyone signs in (ekido-platform: GET /v1/recipes/{id}/estimate). It is a guide, not a
 * quote: nothing is stored or reserved, and the real price is fixed after the examples are uploaded. Any failure (the route
 * is not on this server yet, the limit was hit, the network) returns null and the page simply shows no estimate.
 */
export type Estimate = { total_paise: number; training_paise: number; gst_paise: number; eta_minutes: number; train_rows: number; test_rows: number };

/** The size of the sample files, so the estimate is for the same job a person can try with one click. */
export const SAMPLE_ROWS = { train: 500, test: 100 };

export async function fetchEstimate(recipeId: string, rows = SAMPLE_ROWS, signal?: AbortSignal): Promise<Estimate | null> {
  try {
    const base = `${config.coordinatorUrl.replace(/\/$/, "")}/v1`;
    const response = await fetch(`${base}/recipes/${encodeURIComponent(recipeId)}/estimate?train_rows=${rows.train}&test_rows=${rows.test}`, {
      signal: signal ?? AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<Estimate>;
    return typeof body.total_paise === "number" ? (body as Estimate) : null;
  } catch {
    return null;
  }
}
