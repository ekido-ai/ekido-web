"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Eye, LogOut, UserRound, Wallet } from "lucide-react";
import { DEMO_ADDRESSES, SESSION_KEY, sessionStore, setSession, signOut, viewDemoAs, type Session } from "@/lib/wallet/session-store";
import { cx } from "@/components/ui/cx";
import { useKeepInView } from "@/components/ui/keep-in-view";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

let restored = false;

function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && Boolean((window as { ethereum?: unknown }).ethereum);
}

// Signed-out visitors and demo sessions never pull in viem; only a real signed session loads session.ts to verify it.
function maybeRestoreSession() {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(SESSION_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  try {
    const saved = JSON.parse(raw) as Session;
    if (saved?.demo && saved.expiresAt > Date.now() && DEMO_ADDRESSES[saved.demo] && saved.address === DEMO_ADDRESSES[saved.demo]) {
      setSession(saved);
      return;
    }
  } catch {
    // Fall through so session.ts clears a corrupt entry.
  }
  void import("@/lib/wallet/session").then((m) => m.restoreSession());
}

export function useSession() {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, sessionStore.getServer);
}

// Each demo's label and note are in messages (shell.wallet.demos.<role>).
const DEMOS: { role: keyof typeof DEMO_ADDRESSES; href: string }[] = [
  { role: "client", href: "/account" },
  { role: "provider", href: "/account" },
  { role: "owner", href: "/admin" },
];

/** Header control: "Connect wallet" opens a menu (a wallet, or a read-only demo account); signed in, the address and its menu. */
export function WalletButton({ dark = false }: { dark?: boolean }) {
  const t = useTranslations("shell.wallet");
  const session = useSession();
  const router = useRouter();
  const [hasWallet, setHasWallet] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // On phones the button can sit mid-row, so its popups are shifted back on screen (ekido-ai/ekido-core#124).
  const signInMenu = useKeepInView<HTMLDivElement>(open && !session);
  const accountMenu = useKeepInView<HTMLDivElement>(open && !!session);
  const errorBox = useKeepInView<HTMLParagraphElement>(!!error);

  useEffect(() => {
    if (!restored) {
      restored = true;
      maybeRestoreSession();
    }
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(id);
  }, [error]);

  const base = dark
    ? "border-white/20 text-white hover:border-white/40"
    : "border-line-strong bg-surface-2 text-ink hover:bg-surface-3";

  async function go() {
    setBusy(true);
    setError(null);
    setOpen(false);
    try {
      const [{ signIn }, { injectedProvider }] = await Promise.all([
        import("@/lib/wallet/session"),
        import("@/lib/wallet/escrow"),
      ]);
      await signIn(injectedProvider());
    } catch (e) {
      const { friendlyError } = await import("@/lib/wallet/escrow");
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  function demo(role: keyof typeof DEMO_ADDRESSES, href: string) {
    viewDemoAs(role);
    setOpen(false);
    router.push(href);
  }

  function toggle() {
    setHasWallet(hasInjectedWallet());
    setOpen((o) => !o);
  }

  return (
    <div ref={ref} className="relative">
      {session ? (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={cx("inline-flex h-9 items-center gap-2 rounded-md border px-2.5 text-sm font-medium", base)}>
          <span className={cx("size-2 rounded-full", session.demo ? "bg-warning" : "bg-good")} aria-hidden />
          {session.demo ? <span className="text-xs">{t("demoBadge", { role: session.demo })}</span> : <span className="font-mono text-xs">{short(session.address)}</span>}
        </button>
      ) : (
        <button type="button" onClick={toggle} disabled={busy} aria-expanded={open} aria-haspopup="menu" className={cx("inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium disabled:opacity-60", base)}>
          <Wallet className="size-4" aria-hidden />
          {/* Not "Sign in": the email sign-in link sits next to it, and after an email sign-in the header would still
              say "Sign in" (ekido-ai/ekido-core#119). */}
          {busy ? (
            t("checkWallet")
          ) : (
            // "Wallet" is as wide as the old "Sign in", so narrower headers don't wrap to a second line.
            <>
              <span className="hidden xl:inline">{t("connect")}</span>
              <span className="xl:hidden">{t("connectShort")}</span>
            </>
          )}
        </button>
      )}
      {open && !session && (
        <div ref={signInMenu} role="menu" className="absolute right-0 top-11 z-50 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line-strong bg-surface p-2 text-sm text-ink shadow-soft">
          <button role="menuitem" type="button" onClick={go} disabled={!hasWallet} className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-70">
            <Wallet className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="block font-medium">{t("signInWithWallet")}</span>
              <span className="block text-xs text-muted">
                {hasWallet ? t("signsMessage") : t("noWallet")}
              </span>
            </span>
          </button>
          <p className="px-2 pb-1 pt-3 text-xs text-muted">{t("orDemo")}</p>
          {DEMOS.map((d) => (
            <button key={d.role} role="menuitem" type="button" onClick={() => demo(d.role, d.href)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-surface-2">
              <Eye className="size-4 shrink-0" aria-hidden />
              <span className="whitespace-nowrap font-medium">{t(`demos.${d.role}.label`)}</span>
              <span className="ml-auto text-xs text-muted">{t(`demos.${d.role}.note`)}</span>
            </button>
          ))}
        </div>
      )}
      {open && session && (
        <div ref={accountMenu} role="menu" className="absolute right-0 top-11 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-line-strong bg-surface p-2 text-sm text-ink shadow-soft">
          <p className="px-2 pb-2 pt-1 text-xs text-muted">
            {session.demo
              ? t("demoNote")
              : t("signedInUntil", { time: new Date(session.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
          </p>
          <Link role="menuitem" href="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-surface-2">
            <UserRound className="size-4" aria-hidden /> {t("myAccount")}
          </Link>
          <button role="menuitem" type="button" onClick={() => { signOut(); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-surface-2">
            <LogOut className="size-4" aria-hidden /> {t("signOut")}
          </button>
        </div>
      )}
      {error && (
        <p ref={errorBox} role="alert" className="absolute right-0 top-11 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-critical bg-surface p-3 text-sm text-ink shadow-soft">
          {error}
        </p>
      )}
    </div>
  );
}
