import { config } from "@/lib/config";
import { PlatformError } from "@/lib/platform/api";

/*
 * Plans and Razorpay subscriptions (ekido-platform: v1_plans.py).
 * The site shows /plans only when `GET /v1/config` reports `plans_visible: true`;
 * admins can always open it and see a banner saying it is hidden from customers.
 */

export type PlanId = "free" | "starter" | "business";
export type PaidPlanId = "starter" | "business";
export type PlanTier = "small" | "medium" | "large";

export type PlanItem = {
  id: PlanId;
  name: string;
  monthly_price_paise: number;
  monthly_total_paise: number;
  jobs_included: number;
  jobs_scope: "lifetime" | "period";
  requests_included: number;
  requests_scope: "month" | "period";
  tiers: PlanTier[];
  seats: number;
  priority: boolean;
};

export type JobTierPrice = {
  tier: PlanTier;
  taxable_paise: number;
  gst_paise: number;
  total_paise: number;
  prices_provisional: boolean;
};

export type PlansCatalogue = {
  currency: string;
  prices_provisional: boolean;
  plans_visible: boolean;
  plans: PlanItem[];
  job_tiers: JobTierPrice[];
};

export type SiteConfig = { plans_visible: boolean };

export type TeamPlanStatus = {
  plan: PlanId;
  subscription_status: "ACTIVE" | "PENDING" | "PAST_DUE" | "HALTED" | "CANCELLED" | null;
  period_end: string | null;
  cancel_at_period_end: boolean;
  prices_provisional: boolean;
};

export type SubscribeReply = {
  subscription_id: string;
  plan: PaidPlanId;
  status: string;
  checkout_url: string | null;
};

const base = () => `${config.coordinatorUrl.replace(/\/$/, "")}/v1`;

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, credentials: RequestCredentials = "include"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base() + path, {
      method,
      credentials,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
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

export const plansApi = {
  config: () => call<SiteConfig>("GET", "/config", undefined, "omit"),
  catalogue: () => call<PlansCatalogue>("GET", "/plans", undefined, "omit"),
  status: (orgId: string) => call<TeamPlanStatus>("GET", `/orgs/${id(orgId)}/plan`),
  subscribe: (orgId: string, plan: PaidPlanId) => call<SubscribeReply>("POST", `/orgs/${id(orgId)}/plan/subscribe`, { plan }),
  change: (orgId: string, plan: PaidPlanId) => call<TeamPlanStatus>("POST", `/orgs/${id(orgId)}/plan/change`, { plan }),
  cancel: (orgId: string) => call<TeamPlanStatus>("POST", `/orgs/${id(orgId)}/plan/cancel`),
};

/** Whole paise as rupees, omitting ".00" on whole rupee amounts (e.g. 99900 -> "₹999", 117882 -> "₹1,178.82"). */
export function formatInr(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}

/** Allow only https checkout links returned by the payment provider. */
export function safeCheckoutUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

let cachedVisible: Promise<boolean> | null = null;

/** Resets the cached visibility result (used after admin changes or in tests). */
export function resetPlansVisibleCache() {
  cachedVisible = null;
}

/** Reads `plans_visible` once per page session, defaulting to false if unreachable. */
export function fetchPlansVisible(): Promise<boolean> {
  if (!cachedVisible) {
    cachedVisible = plansApi
      .config()
      .then((cfg) => Boolean(cfg?.plans_visible))
      .catch(() => false);
  }
  return cachedVisible;
}
