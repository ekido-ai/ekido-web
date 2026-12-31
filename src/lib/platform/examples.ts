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

export type ExampleRefundStatus = "refunded" | "pending" | "retry" | "none";

export type ExampleRefund = {
  status: ExampleRefundStatus;
  amount_paise: number;
};

export type ExampleColumns = {
  input: string;
  answer: string;
};

export type FewExamplesLimits = {
  min_train_rows: number;
  max_train_rows: number;
  min_test_rows: number;
};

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
  /** Absent from an older Platform. */
  recipe_id?: string;
  /** Absent from an older Platform. */
  created_at?: string;
  /** Absent from an older Platform. */
  columns?: ExampleColumns;
  /** Present on REJECTED and FAILED sets from newer Platforms. */
  refund?: ExampleRefund;
};

export type ExampleSetSummary = Omit<ExampleSet, "sample" | "job_id"> & {
  recipe_id: string;
  created_at: string;
};

/** From ekido_platform.v1_datasets.MIN_SEED_ROWS (fallback for older servers). */
export const MIN_SEED_ROWS = 30;
/** From ekido_core.distill_contract.MAX_SEED_ROWS (fallback for older servers). */
export const MAX_SEED_ROWS = 100;
/** From ekido_platform.v1_datasets.MIN_TEST_ROWS (fallback for older servers). */
export const MIN_TEST_ROWS = 20;
/** From ekido_platform.v1_distill.SUGGEST_REGENERATE_ABOVE. */
export const SUGGEST_REWRITE_ABOVE = 0.25;

function validLimit(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Uses the recipe's limits from the server when valid, otherwise falls back to the fixed defaults. */
export function fewExamplesLimits(limits?: Partial<FewExamplesLimits> | null): FewExamplesLimits {
  return {
    min_train_rows: Math.max(MIN_SEED_ROWS, validLimit(limits?.min_train_rows, MIN_SEED_ROWS)),
    max_train_rows: validLimit(limits?.max_train_rows, MAX_SEED_ROWS),
    min_test_rows: Math.max(MIN_TEST_ROWS, validLimit(limits?.min_test_rows, MIN_TEST_ROWS)),
  };
}

export type RefundView =
  | { kind: "none" }
  | { kind: "refunded"; amountPaise: number }
  | { kind: "pending"; amountPaise: number | null }
  | { kind: "retry-button"; amountPaise: number | null }
  | { kind: "retry-auto"; amountPaise: number | null };

/** Maps the server's refund field to what the page may say. Never reports "refunded" for anything else. */
export function resolveRefundView(state: ExampleSetState, refund?: ExampleRefund | null): RefundView {
  if ((state !== "REJECTED" && state !== "FAILED") || !refund) return { kind: "none" };
  const amountPaise =
    typeof refund.amount_paise === "number" && Number.isFinite(refund.amount_paise) && refund.amount_paise > 0
      ? refund.amount_paise
      : null;
  if (refund.status === "refunded" && amountPaise !== null) {
    return { kind: "refunded", amountPaise };
  }
  if (refund.status === "pending") {
    return { kind: "pending", amountPaise };
  }
  if (refund.status === "retry") {
    return { kind: state === "REJECTED" ? "retry-button" : "retry-auto", amountPaise };
  }
  return { kind: "none" };
}

export function sampleEntries(row: ExampleRow, columns?: ExampleColumns): { key: string; value: string }[] {
  if (columns && columns.input && columns.answer) {
    return [
      { key: columns.input, value: String(row[columns.input] ?? "") },
      { key: columns.answer, value: String(row[columns.answer] ?? "") },
    ];
  }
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
  restore: (orgId: string, setId: string, indices: number[]) =>
    call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/restore`, { indices }),
  regenerate: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/regenerate`),
  approve: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/approve`),
  reject: (orgId: string, setId: string) => call<ExampleSet>("POST", `${base(orgId)}/${id(setId)}/reject`),
};
