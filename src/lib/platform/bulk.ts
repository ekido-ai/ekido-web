import { PlatformError } from "@/lib/platform/api";
import { apiBase } from "@/lib/platform/train";
import type { ChainProof } from "@/lib/platform/proof";

/*
 * Bulk runs on the Platform API (ekido-ai/ekido-internal#214). The contract is docs/api/bulk-runs-v1.md in ekido-devices.
 * The preview's text is written by a device: show it as text, never as HTML.
 */

export type BulkModel = { model_id: string; name: string; input_column: string; price_paise_per_1000_rows: number; max_rows: number };
export type BulkStatus = "quoted" | "queued" | "running" | "done" | "failed" | "cancelled";
export type BulkRun = {
  run_id: string;
  status: BulkStatus;
  model_id: string;
  model_name: string;
  file_name: string;
  rows_total: number;
  rows_done: number;
  /** Answered once, waiting for a different device to repeat them. Older Platform versions don't send it. */
  rows_to_check?: number;
  seconds_left: number | null;
  price: { rows_paise: number; gst_paise: number; total_paise: number; charged: boolean };
  preview: { row: number; input: string; answer: string }[];
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export const MAX_UPLOAD_BYTES = 2_000_000;
export const isActive = (run: BulkRun) => run.status === "queued" || run.status === "running";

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
    throw new PlatformError(response.status, code, detail);
  }
  return data as T;
}

const id = encodeURIComponent;
const base = (orgId: string) => `/orgs/${id(orgId)}/bulk-runs`;

export const bulk = {
  models: (orgId: string) => call<{ models: BulkModel[] }>("GET", `${base(orgId)}/models`),
  runs: (orgId: string) => call<{ runs: BulkRun[] }>("GET", base(orgId)),
  run: (orgId: string, runId: string) => call<BulkRun>("GET", `${base(orgId)}/${id(runId)}`),
  proof: (orgId: string, runId: string) => call<ChainProof>("GET", `${base(orgId)}/${id(runId)}/proof`),
  upload: (orgId: string, body: { model_id: string; file_name: string; csv: string }) => call<BulkRun>("POST", base(orgId), body),
  start: (orgId: string, runId: string) => call<BulkRun>("POST", `${base(orgId)}/${id(runId)}/start`),
  cancel: (orgId: string, runId: string) => call<BulkRun>("POST", `${base(orgId)}/${id(runId)}/cancel`),
};

export const sampleUrl = (orgId: string, modelId: string) => `${apiBase()}${base(orgId)}/sample.csv?model_id=${id(modelId)}`;
export const resultsUrl = (orgId: string, runId: string) => `${apiBase()}${base(orgId)}/${id(runId)}/results.csv`;
