"use client";

import { useSyncExternalStore } from "react";
import { History, RefreshCw, ServerOff, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDashboard, useSourceControl } from "@/lib/events/source-context";
import { config } from "@/lib/config";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";

/** The coordinator only accepts this dashboard from these ports (its CORS list). */
const ALLOWED_PORTS = ["3000", "3100"];

const noop = () => () => {};
function usePagePort(): string | null {
  return useSyncExternalStore(noop, () => window.location.port || "80", () => null);
}

/** The exact commands to bring the stack up, so recovery never means asking someone. */
export function CoordinatorHelp({ className }: { className?: string }) {
  const t = useTranslations("shell.offline");
  const port = usePagePort();
  const wrongPort = port !== null && !ALLOWED_PORTS.includes(port);
  return (
    <div className={cx("space-y-3 text-sm", className)}>
      {wrongPort && (
        <p className="flex items-start gap-2 rounded-lg border border-warning bg-surface-2 px-3 py-2 text-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            {t.rich("wrongPort", {
              port,
              b: (c) => <b>{c}</b>,
              code: (c) => <code className="font-mono">{c}</code>,
            })}
          </span>
        </p>
      )}
      <ol className="list-decimal space-y-3 pl-5 text-ink-2 marker:text-muted">
        <li>
          {t("helpStep1")}
          <pre className="mt-1.5 overflow-x-auto rounded-md bg-surface-2 px-3 py-2 font-mono text-xs text-ink">
            {"# Windows\n.cache\\cpu-venv\\Scripts\\python.exe experiments\\demo_stack.py --cpu --no-docker --total-steps 60000\n# macOS / Linux\n.cache/cpu-venv/bin/python experiments/demo_stack.py --cpu --no-docker --total-steps 60000"}
          </pre>
          <span className="mt-1 block text-xs text-muted">
            {t.rich("helpStep1Note", { code: (c) => <code className="font-mono">{c}</code> })}
          </span>
        </li>
        <li>
          {t.rich("helpStep2", {
            url: config.coordinatorUrl,
            code: (c) => <code className="font-mono text-ink">{c}</code>,
          })}
        </li>
        <li>{t("helpStep3")}</li>
      </ol>
    </div>
  );
}

/**
 * Shown when live mode can't reach the coordinator. Never a dead end: the recorded run is one
 * press away, retry is explicit, and the steps to start the stack are right there.
 */
export function CoordinatorOffline({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("shell.offline");
  const { live } = useDashboard();
  const { watchRecording, retryLive } = useSourceControl();
  const everConnected = live.lastMessageAt !== null;
  const title = t(everConnected ? "titleLost" : "titleDown");
  const since = live.lastMessageAt ? new Date(live.lastMessageAt).toLocaleTimeString() : null;

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" size={compact ? "md" : "lg"} onClick={() => watchRecording(2)}>
        <History className="size-4" aria-hidden /> {t("watchRecorded")}
      </Button>
      <Button size={compact ? "md" : "lg"} onClick={retryLive}>
        <RefreshCw className="size-4" aria-hidden /> {t("retryNow")}
      </Button>
    </div>
  );

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning bg-surface px-4 py-3" role="status">
        <p className="flex min-w-0 items-start gap-2.5 text-sm text-ink">
          <ServerOff className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            <b className="font-semibold">{title}.</b>{" "}
            {since ? t("staleSince", { since }) : ""}
            {t("retrying")}
          </span>
        </p>
        {actions}
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-3xl panel rounded-2xl border border-line p-6 sm:p-8" role="status" aria-live="polite">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2">
          <ServerOff className="size-5 text-warning" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
          <p className="mt-2 text-ink-2">
            {t.rich("lead", {
              url: config.coordinatorUrl,
              code: (c) => <code className="font-mono text-ink">{c}</code>,
            })}
          </p>
        </div>
      </div>
      <div className="mt-6">{actions}</div>
      <details className="group mt-6 rounded-xl border border-line bg-bg/40 px-4 py-3">
        <summary className="cursor-pointer list-none font-semibold text-ink">
          <span className="mr-2 inline-block transition-transform group-open:rotate-90" aria-hidden>
            ›
          </span>
          {t("howToStart")}
        </summary>
        <CoordinatorHelp className="mt-3" />
      </details>
      <p className="mt-4 break-words text-xs text-muted">
        {live.failures > 0 ? t("attempts", { count: live.failures }) : ""}
        {live.error ?? ""}
      </p>
    </section>
  );
}
