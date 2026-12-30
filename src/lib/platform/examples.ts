import { PlatformError } from "@/lib/platform/api";
import { apiBase } from "@/lib/platform/train";

/*
 * Written examples on the Platform API (ekido-platform v1_distill.py; contract: distill-gen-v1.md in ekido-core).
 * Rows are text written by a machine: always render them as text, never as HTML.
 */

export type ExampleSetState = "GENERATING" | "REVIEW" | "APPROVED" | "TRAINING" | "REJECTED" | "FAILED";

export type ExampleRow = {
  index: number;
  removed: boolean;
} & Record<string, string | number | boolean>;

export type ExampleSet = {
  distillation_id: string;
  order_id: string;
  state: ExampleSetState;
  generated_rows: number;
  removed: number;
  regenerations_left: number;
  training_job_id: string | null;
  reason: string | null;
  suggest_regenerate?: boolean;
  sample?: ExampleRow[];
  job_id?: string;
};

export type ExampleSetSummary = Omit<ExampleSet, "sample" | "job_id"> & {
  recipe_id: string;
  created_at: string;
};

/** From ekido_core.distill_contract.MAX_SEED_ROWS (the API does not send this limit). */
export const MAX_SEED_ROWS = 100;
/** From ekido_platform.v1_datasets.MIN_TEST_ROWS (the API does not send this limit). */
export const MIN_TEST_ROWS = 20;
/** From ekido_platform.v1_distill.SUGGEST_REGENERATE_ABOVE. */
export const SUGGEST_REWRITE_ABOVE = 0.25;

export function sampleEntries(row: ExampleRow): { key: string; value: string }[] {
  return Object.entries(row)
    .filter(([key]) => key !== "index" && key !== "removed")
    .map(([key, value]) => ({ key, value: String(value ?? "") }));
}

export function isMarkedBad(row: ExampleRow, localRemoved: ReadonlySet<number>): boolean {
  return row.removed || localRemoved.has(row.index);
}

export function countMarkedBad(sample: ExampleRow[], localRemoved: ReadonlySet<number>): number {
  return sample.filter((row) => isMarkedBad(row, localRemoved)).length;
}

export function shouldSuggestRewrite(sample: ExampleRow[], localRemoved: ReadonlySet<number>, serverFlag?: boolean): boolean {
  if (sample.length === 0) return Boolean(serverFlag);
  return countMarkedBad(sample, localRemoved) / sample.length > SUGGEST_REWRITE_ABOVE;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiBase() + path, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new PlatformError(0, "OFFLINE", "Couldn't reach Ekido. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    const code = typeof data?.error === "string" ? data.error : `HTTP_${response.status}`;
    const detail = typeof data?.detail === "string" ? data.detail : "Something went wrong. Try again.";
    const retryAfter = typeof data?.retry_after === "number" && data.retry_after > 0 ? data.retry_after : null;
    throw new PlatformError(response.status, code, detail, retryAfter);
  }
  return data as T;
}

const id = encodeURIComponent;
const base = (orgId: string) => `/orgs/${id(orgId)}/distillations`;

export const examples = {
  start: (orgId: string, orderId: string) => call<ExampleSet>("POST", base(orgId), { order_id: orderId }),
  list: (orgId: string) => call<ExampleSetSummary[]>("GET", base(orgId)),
  get: (orgId: string, setId: string) => call<ExampleSet>("GET", `${base(orgId)}/${id(setId)}`),
  remove: (orgId: string, setId: string, indices: number[]) =>
    call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/remove`, { indices }),
  regenerate: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/regenerate`),
  approve: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/approve`),
  reject: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/reject`),
};
