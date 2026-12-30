"use client";

import { useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Field } from "@/components/auth/field";
import { buttonStyles } from "@/components/ui/button-styles";
import { ErrorState } from "@/components/ui/states";
import { StatusIcon, type Tone } from "@/components/ui/status";
import { useTypedBeforeHydration } from "@/components/ui/typed-before-hydration";
import { platform, PlatformError, type DeletionReceiptStatus, type DeletionStatus } from "@/lib/platform/api";

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "result"; data: DeletionStatus }
  | { kind: "empty" }
  | { kind: "not-found" }
  | { kind: "rate-limited"; retryAfter: number | null }
  | { kind: "offline" }
  | { kind: "error" };

const TONES: Record<DeletionReceiptStatus, Tone> = {
  scheduled: "idle",
  done: "good",
  needs_attention: "warning",
};

/** Public check for a one-time deletion receipt code. The code goes only in the POST body. */
export function DeletionStatusForm() {
  const t = useTranslations("deletionStatus");
  const format = useFormatter();
  const [receipt, setReceipt] = useState("");
  const fieldRef = useRef<HTMLInputElement>(null);
  useTypedBeforeHydration(fieldRef, setReceipt);
  const [state, setState] = useState<State>({ kind: "idle" });

  function formatDate(iso: string | null): string | null {
    if (!iso) return null;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return null;
    return format.dateTime(parsed, { day: "numeric", month: "short", year: "numeric" });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (state.kind === "checking") return;
    const value = receipt.trim();
    if (!value) {
      setState({ kind: "empty" });
      return;
    }
    setState({ kind: "checking" });
    try {
      const data = await platform.deletionStatus(value);
      if (data?.status === "scheduled" || data?.status === "done" || data?.status === "needs_attention") {
        setState({ kind: "result", data });
      } else {
        setState({ kind: "error" });
      }
    } catch (error) {
      if (error instanceof PlatformError) {
        if (error.status === 404) setState({ kind: "not-found" });
        else if (error.status === 429) setState({ kind: "rate-limited", retryAfter: error.retryAfter });
        else if (error.code === "OFFLINE" || error.status === 0) setState({ kind: "offline" });
        else setState({ kind: "error" });
      } else {
        setState({ kind: "error" });
      }
    }
  }

  const requested = state.kind === "result" ? formatDate(state.data.requested_at) : null;
  const completed = state.kind === "result" ? formatDate(state.data.completed_at) : null;
  const rateLimitDetail =
    state.kind === "rate-limited" && state.retryAfter !== null
      ? t("rateLimitedMinutes", { minutes: Math.max(1, Math.ceil(state.retryAfter / 60)) })
      : t("rateLimitedDetail");

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          ref={fieldRef}
          label={t("fieldLabel")}
          hint={t("fieldHint")}
          type="text"
          name="receipt"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={128}
          value={receipt}
          onChange={(e) => setReceipt(e.target.value)}
        />
        <button type="submit" className={buttonStyles("primary", "md")} disabled={state.kind === "checking"}>
          {state.kind === "checking" ? t("checking") : t("check")}
        </button>
      </form>

      <div role="status" aria-live="polite">
        {state.kind === "result" && (
          <div className="flex items-start gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
            <StatusIcon tone={TONES[state.data.status]} className="mt-0.5" />
            <div className="min-w-0 space-y-1">
              <p className="font-semibold text-ink">{t(`statuses.${state.data.status}.title`)}</p>
              <p>{t(`statuses.${state.data.status}.body`)}</p>
              {requested && <p className="text-ink">{t("requestedOn", { date: requested })}</p>}
              {completed && <p className="text-ink">{t("completedOn", { date: completed })}</p>}
            </div>
          </div>
        )}
      </div>

      {state.kind === "empty" && <ErrorState title={t("empty")} />}
      {state.kind === "not-found" && <ErrorState title={t("notFoundTitle")} detail={t("notFoundDetail")} />}
      {state.kind === "rate-limited" && <ErrorState title={t("rateLimitedTitle")} detail={rateLimitDetail} />}
      {state.kind === "offline" && <ErrorState title={t("offlineTitle")} detail={t("offlineDetail")} />}
      {state.kind === "error" && <ErrorState title={t("errorTitle")} detail={t("errorDetail")} />}
    </div>
  );
}
