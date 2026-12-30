import { PlatformError } from "@/lib/platform/api";
import { apiBase } from "@/lib/platform/train";

/*
 * The phones and computers of one person (ekido-platform, v1_my_devices.py). A device is added by its own app, which signs for
 * the account; the site only shows and removes. Money is in thousandths of a paisa, because one short row earns a quarter of a paisa.
 */
export type DeviceState = "online" | "offline" | "blocked" | "unknown";
export type PayoutProof = { job_id: string; earned_paise: number; status: string; tx_hash: string | null };
export type MyDevice = {
  id: string;
  kind: "pieces" | "training";
  linked_at: string;
  name: string | null;
  platform: string | null;
  state: DeviceState;
  today_milli_paise: number | null;
  total_milli_paise: number | null;
  /** Rows answered for `pieces`, jobs trained for `training`. */
  done: number | null;
  proofs: PayoutProof[];
};
/** `complete` is false when a service didn't answer, so the totals miss a device. */
export type MyDevices = { devices: MyDevice[]; today_milli_paise: number; total_milli_paise: number; complete: boolean };

async function call(method: "GET" | "DELETE", path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(apiBase() + path, { method, credentials: "include", signal: AbortSignal.timeout(20000) });
  } catch {
    throw new PlatformError(0, "OFFLINE", "Couldn't reach Ekido. Check your connection and try again.");
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new PlatformError(response.status, data?.error ?? `HTTP_${response.status}`, data?.detail ?? "Something went wrong. Try again.");
  return data;
}

export const myDevices = {
  list: () => call("GET", "/me/devices") as Promise<MyDevices>,
  remove: (id: string) => call("DELETE", `/me/devices/${encodeURIComponent(id)}`),
};

/** Small sums need the paisa's fraction, or a phone's first rows would show as nothing. */
export function earned(milliPaise: number): string {
  const digits = milliPaise > 0 && milliPaise < 100_000 ? 4 : 2;
  return `₹${(milliPaise / 100_000).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}
