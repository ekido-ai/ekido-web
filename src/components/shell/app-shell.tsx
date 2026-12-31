"use client";

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { History, Radio, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useDashboard, usePlayerSnapshot, useSourceControl } from "@/lib/events/source-context";
import { formatClock } from "@/lib/events/describe";
import { config } from "@/lib/config";
import { TruthBadge } from "@/components/ui/truth-badge";
import { recordingTruth } from "@/lib/events/truth";
import { buttonStyles } from "@/components/ui/button-styles";
import { cx } from "@/components/ui/cx";
import { ThemeToggle } from "./theme-toggle";
import { ReplayBar } from "./replay-bar";
import { MomentToasts } from "./moment-toasts";
import { Shortcuts } from "./shortcuts";
import { CoordinatorOffline } from "./coordinator-offline";
import { AccountLink } from "@/components/shell/account-link";
import { MarketingMenu, MarketingNav } from "./marketing-nav";
import { NavGroups } from "./nav-groups";
import { ScrollAnimator } from "@/components/motion/scroll-animator";
import { SiteFooter } from "./site-footer";
import { LogoMark } from "@/components/gpu/logo-mark";
import { EasterEggs } from "@/components/gpu/easter-eggs";
import { StorageNotice } from "./storage-notice";
import { showsJob } from "@/lib/events/job-paths";
import { staleness } from "@/lib/events/stale";

// Loaded only on the screens that render them, so customer pages don't download chain or wallet code.
const ChainPulse = dynamic(() => import("@/components/chain/chain-pulse").then((m) => m.ChainPulse), {
  loading: () => <span aria-hidden className="hidden h-9 w-[5.25rem] rounded-md border border-line md:inline-flex lg:w-[11.5rem]" />,
});
const WalletButton = dynamic(() => import("@/components/wallet/wallet-button").then((m) => m.WalletButton), {
  loading: () => <span aria-hidden className="inline-flex h-9 w-[5.25rem] rounded-md border border-line-strong bg-surface-2 xl:w-[9.5rem]" />,
});



/**
 * Live | Recorded switch. Always visible, so nobody has to find a settings page to know
 * (or change) whether the screen shows a real job or a recording.
 */
function ModeSwitch() {
  const t = useTranslations("shell.app");
  const { mode, setMode } = useSourceControl();
  const { live } = useDashboard();
  const liveDot =
    live.connection === "live" ? "bg-good" : live.connection === "connecting" ? "bg-ink-2" : mode === "live" ? "bg-warning" : "bg-muted";
  const item = (active: boolean) =>
    cx(
      "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold transition-colors sm:px-2.5",
      active ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink",
    );
  return (
    <div role="radiogroup" aria-label={t("modeAria")} className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5">
      <button type="button" role="radio" aria-checked={mode === "live"} onClick={() => setMode("live")} className={item(mode === "live")}>
        <span className={cx("size-2 rounded-full", liveDot)} aria-hidden />
        {t("live")}
      </button>
      <button type="button" role="radio" aria-checked={mode === "replay"} onClick={() => setMode("replay")} className={item(mode === "replay")}>
        <History className="size-3.5" aria-hidden />
        {t("recorded")}
      </button>
    </div>
  );
}

const noSubscription = () => () => {};
let browserLoadedAt: number | null = null;
const browserClock = () => (browserLoadedAt ??= Date.now());
const serverClock = () => null;

/**
 * One line under the header that says, in words, what every number below is.
 * Offline is not a footnote: it gets the recovery card with working buttons.
 */
function SourceBar() {
  const t = useTranslations("shell.app");
  const view = useDashboard();
  const snap = usePlayerSnapshot();
  const { setMode, watchRecording } = useSourceControl();
  const path = usePathname();
  const { mode, live } = view;
  const local = config.localChain || view.state.chain.some((t) => t.chain === "anvil");
  const synthetic = config.fallbackSynthetic || (mode === "live" && live.synthetic);
  const unreachable = mode === "live" && (live.connection === "offline" || live.connection === "reconnecting");
  // The clock is read in the browser only (the server snapshot is null, so nothing time-dependent is prerendered), and once: a job turns
  // "last job" after hours of silence, not between two renders.
  const loadedAt = useSyncExternalStore(noSubscription, browserClock, serverClock);
  const stale = loadedAt === null ? ({ stale: false } as const) : staleness(view.state.now, loadedAt);
  // Mission control shows the full recovery card itself when it has nothing to draw.
  const fullCardOnPage = path === "/dashboard" && view.state.log.length === 0;

  let main: React.ReactNode;
  if (unreachable) {
    main = fullCardOnPage ? null : <CoordinatorOffline compact />;
  } else if (mode === "replay") {
    main = (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 panel rounded-2xl border border-line px-4 py-2.5">
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
          <TruthBadge truth={recordingTruth(view.provenance) ?? "RECORDED"} />
          <span>{t.rich("recording", { b: (c) => <b className="font-semibold">{c}</b> })}</span>
          <span className="tabular text-ink-2">
            {t(snap.playing ? "playing" : "paused", { clock: formatClock(snap.positionMs) })}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => watchRecording(2)} className={buttonStyles("ghost", "sm")}>
            <RotateCcw className="size-3.5" aria-hidden /> {t("playFromStart")}
          </button>
          <button type="button" onClick={() => setMode("live")} className={buttonStyles("secondary", "sm")}>
            <Radio className="size-3.5" aria-hidden /> {t("switchToLive")}
          </button>
        </div>
      </div>
    );
  } else if (mode === "live" && live.connection === "live" && stale.stale) {
    // A live connection to a job that stopped long ago: say so, instead of a green "Live" badge over old test data.
    const age = stale.days >= 1 ? t("ageDays", { days: stale.days }) : t("ageHours", { hours: stale.hours });
    const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(stale.at);
    main = (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 panel rounded-2xl border border-line px-4 py-2.5" role="status">
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-line-strong px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-ink-2">
            <History className="size-3" aria-hidden />
            {t("lastJob")}
          </span>
          <span>{t.rich("lastJobFrom", { date, age, b: (c) => <b className="font-semibold">{c}</b> })}</span>
        </p>
        <button type="button" onClick={() => setMode("replay")} className={buttonStyles("secondary", "sm")}>
          <History className="size-3.5" aria-hidden /> {t("watchRecording")}
        </button>
      </div>
    );
  } else {
    const connected = live.connection === "live";
    main = (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 panel rounded-2xl border border-line px-4 py-2.5">
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
          <span
            className={cx(
              "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide",
              connected ? "border-good text-ink" : "border-line-strong text-ink-2",
            )}
          >
            <span className={cx("size-2 rounded-full", connected ? "bg-good" : "animate-pulse bg-ink-2 motion-reduce:animate-none")} aria-hidden />
            {t(connected ? "live" : "connecting")}
          </span>
          <span>
            {t.rich(connected ? "liveFrom" : "connectingTo", {
              url: config.coordinatorUrl,
              b: (c) => <b className="font-semibold">{c}</b>,
              code: (c) => <code className="font-mono">{c}</code>,
            })}
          </span>
        </p>
        <button type="button" onClick={() => setMode("replay")} className={buttonStyles("ghost", "sm")}>
          <History className="size-3.5" aria-hidden /> {t("watchRecording")}
        </button>
      </div>
    );
  }

  if (!main && !local && !synthetic) return null;
  return (
    <div className="mx-auto mt-4 w-full max-w-[1840px] space-y-2 px-4 sm:px-6">
      {main}
      {(synthetic || local) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-sm text-ink-2">
          {synthetic && (
            <span className="flex flex-wrap items-center gap-2">
              <TruthBadge truth="SYNTHETIC" />
              <span className="hidden sm:inline">{t("synthetic")}</span>
            </span>
          )}
          {local && (
            <span className="flex flex-wrap items-center gap-2">
              <TruthBadge truth="LOCAL_CHAIN" />
              <span className="hidden sm:inline">{t("localChain")}</span>
            </span>
          )}
          {mode === "live" && synthetic && local && (
            <span>{t("shortWindows")}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("shell.app");
  const path = usePathname();
  // The live/recorded controls and the coordinator banner belong to the screens that show a job.
  const dash = showsJob(path);
  // The home page is the product site: its own section links and one primary button, no chain status.
  const landing =
    path === "/" ||
    path === "/products" ||
    ["/products/", "/solutions", "/developers", "/pricing", "/trust", "/roadmap", "/provide", "/help", "/security", "/privacy", "/terms", "/acceptable-use", "/login", "/deletion-status"].some((p) => path.startsWith(p));
  // A customer's own screens (train a model, a job, settings) are a normal SaaS app: no chain status and no wallet button in the header.
  // They pay in rupees; the chain is a proof layer, shown on the pages that are about it.
  const customer = ["/train", "/models", "/my-devices", "/settings", "/prepare", "/plans"].some((p) => path.startsWith(p)) || (path.startsWith("/jobs/") && !path.startsWith("/jobs/new"));
  return (
    <div className="app-backdrop relative flex min-h-full flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-ink px-3 py-2 text-ink-inverse focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        {t("skip")}
      </a>
      <header className="header-ember sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1840px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:gap-x-5 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-ink" title={t("aboutBrand")}>
            <LogoMark />
            Ekido
          </Link>
          {landing ? <MarketingNav /> : <NavGroups path={path} />}
          <div className="ml-auto flex items-center gap-1 2xl:ml-0">
            {!landing && !customer && <ChainPulse />}
            {!customer && <WalletButton />}
            {/* On a phone the marketing pages put sign-in in the Menu, so the link shows there only from sm up. */}
            <AccountLink path={path} hideOnPhone={landing} />
            {landing && (
              <Link href="/dashboard" className="press inline-flex h-9 items-center rounded-full bg-action px-4 text-sm font-semibold text-action-ink hover:bg-action-hover sm:ml-1">
                {t("openApp")}
              </Link>
            )}
            {dash && <ModeSwitch />}
            {dash && (
            <Link
              href="/replay"
              aria-current={path.startsWith("/replay") ? "page" : undefined}
              title={t("dataSourceTitle")}
              aria-label={t("dataSourceAria")}
              className={cx(
                "hidden h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium sm:inline-flex",
                path.startsWith("/replay") ? "bg-surface-3 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
              )}
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              <span className="hidden xl:inline">{t("dataSource")}</span>
            </Link>
            )}
            <span className="hidden sm:contents">
              <Shortcuts />
            </span>
            <ThemeToggle />
            {landing && <MarketingMenu />}
          </div>
        </div>
      </header>
      {dash && <SourceBar />}
      <main id="main" key={path} className={cx("page-enter mx-auto w-full max-w-[1840px] flex-1 px-4 pt-5 sm:px-6", landing ? "pb-0" : "pb-16")}>
        {children}
      </main>
      <SiteFooter />
      <StorageNotice />
      <EasterEggs />
      <ScrollAnimator />
      {dash && <ReplayBar />}
      <MomentToasts />
    </div>
  );
}
