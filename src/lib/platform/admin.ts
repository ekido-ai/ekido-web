import { config } from "@/lib/config";
import { PlatformError } from "@/lib/platform/api";
import { answerWithPasskey, createPasskey } from "@/lib/platform/passkey";

/*
 * The owner's admin API (ekido-platform /v1/admin, ticket C26). Only an email listed in ADMIN_EMAILS gets in; anyone
 * else gets 404, so `NOT_FOUND` from these calls means "not an admin" as much as "no such thing". Jobs, providers and
 * settlements come from the Coordinator through the Platform, so the operator token never reaches the browser.
 *
 * The area is locked: a passkey opens it for a short time, and every change asks for the passkey again. `change` below gets a
 * question that names the exact request, has the passkey sign it, and sends the signature along.
 */

export type AdminTeam = { org_id: string; name: string; members: number; active_keys: number; paused: boolean; created_at: string | null };
export type AdminAssistantTeam = { org_id: string; team: string; enabled: boolean };
export type AdminJob = { job_id: string; state: string; budget_usdc?: string; payment_rail?: "fiat" | "usdc"; total_steps?: number | null; created_at?: string; attempt?: number };
export type AdminJobDetail = {
  job: AdminJob & { spec_hash?: string; policy_hash?: string; deadline?: string; onchain_id?: string | number | null };
  checkpoints: { checkpoint_id: string; logical_step: number; state: string; size_bytes: number | null; signer: string | null }[];
};
export type AdminProvider = {
  provider_id: string;
  name: string;
  wallet_address: string;
  kind?: string;
  status: string;
  gpu_model?: string | null;
  gpu_vram_mib?: number | null;
  price_per_step?: string;
};
export type AdminSettlement = { job_id: string; status: string; created_at: string | null; verdict: string | null; submit_tx: string | null; finalize_tx: string | null };
export type AdminOrder = { order_id: string; org_id: string; team: string | null; amount_paise: number; currency: string; status: string; job_id: string | null; created_at: string | null };
export type AdminAction = { id: string; at: string; email: string; action: string; target: string; outcome: string; detail: Record<string, unknown> };

export type AdminTeamDetail = {
  org_id: string;
  name: string;
  paused: boolean;
  members: { user_id: string; email: string | null; role: string; status: string }[];
  api_keys: { key_id: string; name: string; mode: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at?: string | null }[];
};
export type AdminPerson = { user_id: string; email: string; teams: string[]; sessions: number; last_sign_in: string | null; joined_at: string | null };
export type AdminSwitch = { name: "orders" | "bulk_runs" | "sign_ups" | "model_answers"; paused: boolean; since: string | null };
export type AdminPlansVisibility = { visible: boolean; updated_at: string | null };
export type AdminPhone = {
  device_id: string;
  platform: string;
  app_version: string;
  hardware: string;
  blocked: boolean;
  seconds_since_seen: number;
  rows_accepted: number;
  copies_rejected: number;
};
export type AdminBulkRun = {
  run_id: string;
  org_id: string;
  team: string | null;
  status: string;
  rows_total: number;
  rows_done: number;
  amount_paise: number;
  has_proof: boolean;
  created_at: string;
};
export type AdminOverview = {
  people: number;
  teams: number;
  teams_paused: number;
  orders: Record<string, { count: number; amount_paise: number }>;
  bulk_runs_active: number;
  paused: AdminSwitch["name"][];
  refused_today: number;
};
export type AdminPasskey = { id: string; name: string; created_at: string; last_used_at: string | null };
export type AdminLock = { state: "open" | "shut" | "new"; email: string; passkeys: AdminPasskey[] };
type Question = { challenge_id: string; options: Record<string, unknown> };

const base = () => `${config.coordinatorUrl.replace(/\/$/, "")}/v1/admin`;

const lockedListeners = new Set<() => void>();
/** Tells the page when the server says the area is locked again, whichever call found out. */
export function onAdminLocked(listener: () => void) {
  lockedListeners.add(listener);
  return () => void lockedListeners.delete(listener);
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

async function call<T>(method: Method, path: string, body?: unknown, confirmation?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base() + path, {
      method,
      credentials: "include",
      signal: AbortSignal.timeout(20000),
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(confirmation ? { "x-ekido-confirm": confirmation } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new PlatformError(0, "OFFLINE", "Couldn't reach Ekido. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.error === "string" ? data.error : `HTTP_${response.status}`;
    const detail = typeof data?.detail === "string" ? data.detail : "Something went wrong. Try again.";
    if (code === "ADMIN_LOCKED") lockedListeners.forEach((tell) => tell());
    throw new PlatformError(response.status, code, detail);
  }
  return data as T;
}

const id = encodeURIComponent;

/** A change: the passkey signs exactly this method, path and body, once. */
async function change<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const content = body === undefined ? "" : JSON.stringify(body);
  const question = await call<Question>("POST", "/lock/confirm/options", { method, path: "/v1/admin" + path, body: content });
  const credential = await answerWithPasskey(question.options);
  return call<T>(method, path, body, JSON.stringify({ challenge_id: question.challenge_id, credential }));
}

export const lock = {
  state: () => call<AdminLock>("GET", "/lock"),
  async open() {
    const question = await call<Question>("POST", "/lock/open/options");
    const credential = await answerWithPasskey(question.options);
    await call("POST", "/lock/open", { challenge_id: question.challenge_id, credential });
  },
  shut: () => call("POST", "/lock/shut"),
  async setUp(setupCode: string, name: string) {
    const question = await call<Question>("POST", "/lock/setup/options", { setup_code: setupCode });
    const credential = await createPasskey(question.options);
    await call("POST", "/lock/setup", { challenge_id: question.challenge_id, credential, setup_code: setupCode, name });
  },
  async addAnother(name: string) {
    const question = await change<Question>("POST", "/lock/passkeys/options");
    const credential = await createPasskey(question.options);
    return call<AdminPasskey>("POST", "/lock/passkeys", { challenge_id: question.challenge_id, credential, name });
  },
  remove: (passkeyId: string) => change<{ removed: string }>("DELETE", `/lock/passkeys/${id(passkeyId)}`),
};

export const admin = {
  overview: () => call<AdminOverview>("GET", "/overview"),
  team: (orgId: string) => call<AdminTeamDetail>("GET", `/orgs/${id(orgId)}`),
  pauseTeam: (orgId: string, paused: boolean) => change<{ paused: boolean }>("PUT", `/orgs/${id(orgId)}/pause`, { paused }),
  revokeKey: (orgId: string, keyId: string) => change<{ revoked: boolean }>("DELETE", `/orgs/${id(orgId)}/api-keys/${id(keyId)}`),
  people: () => call<AdminPerson[]>("GET", "/people"),
  signOut: (userId: string) => change<{ sessions_ended: number }>("POST", `/people/${id(userId)}/sign-out`),
  switches: () => call<AdminSwitch[]>("GET", "/switches"),
  setSwitch: (name: AdminSwitch["name"], paused: boolean) => change<{ paused: boolean }>("PUT", `/switches/${name}`, { paused }),
  plansVisibility: () => call<AdminPlansVisibility>("GET", "/plans/visibility"),
  setPlansVisibility: (visible: boolean) => change<{ visible: boolean }>("PUT", "/plans/visibility", { visible }),
  phones: () => call<AdminPhone[]>("GET", "/phones"),
  invitePhone: () => change<{ invite: string; expires_in_hours: number }>("POST", "/phones/invites"),
  blockPhone: (deviceId: string) => change<{ blocked: boolean }>("POST", `/phones/${id(deviceId)}/block`),
  bulkRuns: () => call<AdminBulkRun[]>("GET", "/bulk-runs"),
  stopBulkRun: (runId: string) => change<{ status: string }>("POST", `/bulk-runs/${id(runId)}/stop`),
  teams: () => call<AdminTeam[]>("GET", "/orgs"),
  assistantTeams: () => call<AdminAssistantTeam[]>("GET", "/assistant/teams"),
  switchAssistant: (orgId: string, enabled: boolean) => change<{ org_id: string; enabled: boolean }>("PUT", `/assistant/teams/${id(orgId)}`, { enabled }),
  jobs: () => call<AdminJob[]>("GET", "/jobs"),
  job: (jobId: string) => call<AdminJobDetail>("GET", `/jobs/${id(jobId)}`),
  cancelJob: (jobId: string) => change<AdminJob>("POST", `/jobs/${id(jobId)}/cancel`),
  providers: () => call<AdminProvider[]>("GET", "/providers"),
  settlements: () => call<AdminSettlement[]>("GET", "/payments"),
  orders: () => call<AdminOrder[]>("GET", "/orders"),
  refund: (orderId: string) => change<{ order_id: string; status: string; amount_paise: number }>("POST", `/orders/${id(orderId)}/refund`),
  audit: () => call<AdminAction[]>("GET", "/audit"),
};

/** Whole paise as rupees, e.g. 125000 → "₹1,250.00". */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
