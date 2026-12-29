import type { Address, Hex } from "viem";

export const SESSION_KEY = "ekido.session";

export interface Session {
  address: Address;
  message: string;
  signature: Hex;
  expiresAt: number;
  /** A read-only "view as" for demos: no wallet, no signature, and nothing that moves money. */
  demo?: "client" | "provider" | "owner";
}

/** Real Base Sepolia addresses from the one settled job, public on Basescan, used for read-only demo views. */
export const DEMO_ADDRESSES = {
  client: "0x1c4d04718d0FE1FCb23052cCEE2Fe5d2d8FC337f",
  provider: "0xB68bD411876C45469ea19CDa2a7A0adfAF8C8C46",
  owner: "0x915f91f109980C5E810507feD50d5D364d15E074",
} as const satisfies Record<NonNullable<Session["demo"]>, Address>;

/* ── A tiny store, kept free of viem so the header and landing pages don't load it. ── */

let current: Session | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const sessionStore = {
  subscribe(f: () => void) {
    subs.add(f);
    return () => subs.delete(f);
  },
  get: () => current,
  getServer: () => null as Session | null,
};

export function setSession(s: Session | null) {
  current = s;
  emit();
}

export function saveSession(s: Session | null) {
  current = s;
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage blocked: the session lasts until the page reloads.
  }
  emit();
}

/** Starts a read-only demo view as one of the public demo addresses. Signs nothing. */
export function viewDemoAs(role: keyof typeof DEMO_ADDRESSES) {
  saveSession({ address: DEMO_ADDRESSES[role], message: "", signature: "0x", expiresAt: Date.now() + 2 * 3600_000, demo: role });
}

export function signOut() {
  saveSession(null);
}
