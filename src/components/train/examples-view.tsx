"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { StatusPill, type Tone } from "@/components/ui/status";
import { rememberReturn } from "@/lib/auth-return";
import { hasAccountHint } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Role } from "@/lib/platform/api";
import { useExampleError } from "./use-example-error";
import { rupees, train, type Recipe } from "@/lib/platform/train";
import {
  countMarkedBad,
  examples,
  isMarkedBad,
  resolveRefundView,
  sampleEntries,
  shouldSuggestRewrite,
  type ExampleSet,
  type ExampleSetState,
} from "@/lib/platform/examples";

export const POLL_MS = 3000;

const TONE: Record<ExampleSetState, Tone> = {
  GENERATING: "active",
  REVIEW: "warning",
  APPROVED: "active",
  TRAINING: "good",
  REJECTED: "warning",
  FAILED: "critical",
};

/** Keeps display metadata sent by GET /distillations/{id} when a mutation returns only the shorter view. */
function mergeSet(prev: ExampleSet | null, next: ExampleSet): ExampleSet {
  if (!prev) return next;
  return {
    ...next,
    created_at: next.created_at ?? prev.created_at,
    recipe_id: next.recipe_id ?? prev.recipe_id,
    columns: next.columns ?? prev.columns,
  };
}

type Load =
  | { kind: "hidden" }
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "no-team" }
  | { kind: "not-found" }
  | { kind: "error"; detail: string }
  | { kind: "ready"; orgId: string; role: Role };

export function ExamplesView({ setId }: { setId: string }) {
  const t = useTranslations("examples");
  const format = useFormatter();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [item, setItem] = useState<ExampleSet | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [localRemoved, setLocalRemoved] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const version = useRef(0);

  const explain = useExampleError();

  const loadAll = useCallback(async () => {
    const mine = ++version.current;
    setBusy(null);
    setProblem(null);
    setLoad({ kind: "loading" });
    try {
      const recipeList = await train.recipes();
      if (mine !== version.current) return;
      if (!recipeList.some((r) => r.few_examples === true)) {
        setLoad({ kind: "hidden" });
        return;
      }
      if (!hasAccountHint()) {
        setLoad({ kind: "signed-out" });
        return;
      }
      const org = (await platform.me()).orgs[0];
      if (mine !== version.current) return;
      if (!org) {
        setLoad({ kind: "no-team" });
        return;
      }
      const found = await examples.get(org.org_id, setId);
      if (mine !== version.current) return;
      if (!recipeList.some((r) => r.recipe_id === found.recipe_id && r.few_examples === true)) {
        setLoad({ kind: "hidden" });
        return;
      }
      setItem(found);
      setRecipes(recipeList);
      setLocalRemoved(new Set());
      setLoad({ kind: "ready", orgId: org.org_id, role: org.role });
    } catch (error) {
      if (mine !== version.current) return;
      if (error instanceof PlatformError && error.status === 401) setLoad({ kind: "signed-out" });
      else if (error instanceof PlatformError && error.status === 404) setLoad({ kind: "not-found" });
      else setLoad({ kind: "error", detail: explain(error) });
    }
  }, [setId, explain]);

  useEffect(() => {
    let stopped = false;
    void Promise.resolve().then(() => {
      if (!stopped) void loadAll();
    });
    return () => {
      stopped = true;
      version.current++;
    };
  }, [loadAll]);

  const orgId = load.kind === "ready" ? load.orgId : null;
  const polling = item?.state === "GENERATING" || item?.state === "APPROVED" ||
    item?.refund?.status === "pending" || item?.refund?.status === "retry";

  useEffect(() => {
    if (!orgId || !polling || busy) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const seen = version.current;
      try {
        const latest = await examples.get(orgId, setId);
        if (stopped) return;
        if (seen === version.current) {
          setItem(latest);
          if (latest.state === "REVIEW") setLocalRemoved(new Set());
        }
        setStale(false);
      } catch (error) {
        if (stopped) return;
        if (error instanceof PlatformError && error.status === 401) {
          setLoad({ kind: "signed-out" });
          return;
        }
        setStale(true);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      setStale(false);
    };
  }, [orgId, setId, polling, busy]);

  const canManage = load.kind === "ready" && (load.role === "owner" || load.role === "admin");

  const toggleBad = (index: number) => {
    setProblem(null);
    setLocalRemoved((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const syncFromServer = async (targetOrgId: string, mine: number): Promise<boolean> => {
    try {
      const latest = await examples.get(targetOrgId, setId);
      if (mine !== version.current) return false;
      setItem(latest);
      if (latest.state !== "REVIEW") {
        setLocalRemoved(new Set());
      } else if (latest.sample) {
        const serverRemoved = new Set(latest.sample.filter((r) => r.removed).map((r) => r.index));
        setLocalRemoved((prev) => new Set([...prev].filter((i) => !serverRemoved.has(i))));
      }
      return true;
    } catch (error) {
      if (mine === version.current && error instanceof PlatformError && error.status === 401) {
        setLoad({ kind: "signed-out" });
      }
      return false;
    }
  };

  const putBack = async (index: number) => {
    if (!orgId) return;
    version.current += 1;
    const mine = version.current;
    setBusy(`restore-${index}`);
    setProblem(null);
    try {
      const updated = await examples.restore(orgId, setId, [index]);
      if (mine !== version.current) return;
      setItem((prev) => mergeSet(prev, updated));
      setLocalRemoved((prev) => {
        if (!prev.has(index)) return prev;
        const next = new Set(prev);
        next.delete(index);
        return next;
      });
    } catch (error) {
      if (mine !== version.current) return;
      setProblem(explain(error));
      await syncFromServer(orgId, mine);
    } finally {
      if (mine === version.current) setBusy(null);
    }
  };

  const approve = async () => {
    if (!orgId || !item) return;
    version.current += 1;
    const mine = version.current;
    setBusy("approve");
    setProblem(null);
    try {
      if (item.state === "REVIEW" && item.sample) {
        const toRemove = item.sample
          .filter((row) => !row.removed && localRemoved.has(row.index))
          .map((row) => row.index);
        if (toRemove.length > 0) {
          const updated = await examples.remove(orgId, setId, toRemove);
          if (mine !== version.current) return;
          setItem((prev) => mergeSet(prev, updated));
          setLocalRemoved(new Set());
        }
      }
      const result = await examples.approve(orgId, setId);
      if (mine !== version.current) return;
      setItem((prev) => mergeSet(prev, result));
      const jobId = result.job_id ?? result.training_job_id;
      if (jobId) {
        router.push(`/jobs/${encodeURIComponent(jobId)}`);
      }
    } catch (error) {
      if (mine !== version.current) return;
      setProblem(explain(error));
      await syncFromServer(orgId, mine);
    } finally {
      if (mine === version.current) setBusy(null);
    }
  };

  const rewrite = async () => {
    if (!orgId) return;
    version.current += 1;
    const mine = version.current;
    setBusy("rewrite");
    setProblem(null);
    try {
      const updated = await examples.regenerate(orgId, setId);
      if (mine !== version.current) return;
      setItem((prev) => mergeSet(prev, updated));
      setLocalRemoved(new Set());
    } catch (error) {
      if (mine !== version.current) return;
      setProblem(explain(error));
      await syncFromServer(orgId, mine);
    } finally {
      if (mine === version.current) setBusy(null);
    }
  };

  const reject = async () => {
    if (!orgId) return;
    version.current += 1;
    const mine = version.current;
    setBusy("reject");
    setProblem(null);
    try {
      const updated = await examples.reject(orgId, setId);
      if (mine !== version.current) return;
      setItem((prev) => mergeSet(prev, updated));
      setLocalRemoved(new Set());
      const synced = await syncFromServer(orgId, mine);
      if (!synced && mine === version.current) {
        setProblem(t("refundStatusUnavailable"));
      }
    } catch (error) {
      if (mine !== version.current) return;
      setProblem(explain(error));
      await syncFromServer(orgId, mine);
    } finally {
      if (mine === version.current) setBusy(null);
    }
  };

  if (load.kind === "hidden") {
    return <Link href="/train" className={buttonStyles("secondary", "md")}>{t("backToTrain")}</Link>;
  }
  if (load.kind === "loading") {
    return (
      <Panel><SkeletonLines lines={4} /></Panel>
    );
  }
  if (load.kind === "signed-out") {
    return (
      <Panel title={t("signInTitle")} subtitle={t("signInLead")}>
        <Link href="/login" onClick={() => rememberReturn(`/train/examples/${setId}`)} className={buttonStyles("primary", "md")}>
          {t("signIn")}
        </Link>
      </Panel>
    );
  }
  if (load.kind === "no-team") {
    return (
      <EmptyState
        title={t("noTeamTitle")}
        action={
          <Link href="/settings" className={buttonStyles("primary", "md")}>
            {t("createTeam")}
          </Link>
        }
      >
        {t("noTeamLead")}
      </EmptyState>
    );
  }
  if (load.kind === "not-found") {
    return (
      <EmptyState
        title={t("notFoundTitle")}
        action={
          <Link href="/train" className={buttonStyles("secondary", "md")}>
            {t("backToTrain")}
          </Link>
        }
      >
        {t("notFoundLead")}
      </EmptyState>
    );
  }
  if (load.kind === "error" || !item) {
    return (
      <ErrorState
        title={t("errorTitle")}
        detail={load.kind === "error" ? load.detail : undefined}
        onRetry={() => void loadAll()}
      />
    );
  }

  const sample = item.sample ?? [];
  const badCount = countMarkedBad(sample, localRemoved);
  const suggestRewrite = shouldSuggestRewrite(sample, localRemoved, item.suggest_regenerate);
  const refundView = resolveRefundView(item.state, item.refund);
  const recipeTitle = item.recipe_id
    ? (recipes.find((r) => r.recipe_id === item.recipe_id)?.title ?? item.recipe_id)
    : null;
  const parsedDate = item.created_at ? Date.parse(item.created_at) : NaN;
  const createdDate = Number.isFinite(parsedDate)
    ? format.dateTime(new Date(parsedDate), { day: "numeric", month: "short", year: "numeric" })
    : null;
  const subtitleParts = [
    recipeTitle,
    createdDate,
    item.generated_rows > 0 ? t("generatedCount", { n: item.generated_rows }) : null,
  ].filter((part): part is string => Boolean(part));
  const subtitle = subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined;

  const refundSentence = (() => {
    switch (refundView.kind) {
      case "refunded":
        return t("refund.refunded", { amount: rupees(refundView.amountPaise) });
      case "pending":
        return refundView.amountPaise !== null
          ? t("refund.pending", { amount: rupees(refundView.amountPaise) })
          : t("refund.pendingNoAmount");
      case "retry-button":
        return canManage
          ? refundView.amountPaise !== null
            ? t("refund.retryManage", { amount: rupees(refundView.amountPaise) })
            : t("refund.retryManageNoAmount")
          : refundView.amountPaise !== null
            ? t("refund.retryMember", { amount: rupees(refundView.amountPaise) })
            : t("refund.retryMemberNoAmount");
      case "retry-auto":
        return refundView.amountPaise !== null
          ? t("refund.retryAuto", { amount: rupees(refundView.amountPaise) })
          : t("refund.retryAutoNoAmount");
      case "none":
        return null;
    }
  })();

  return (
    <div className="space-y-5">
      {problem && <ErrorState title={t("problemTitle")} detail={problem} />}

      <Panel
        title={t("title")}
        subtitle={subtitle}
        actions={<StatusPill tone={TONE[item.state]}>{t(`status.${item.state}`)}</StatusPill>}
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-2" role="status">
            {t(`explain.${item.state}`, { count: sample.length })}
          </p>

          {polling && stale && (
            <p role="status" className="text-sm text-warning">
              {t("stale")}
            </p>
          )}

          {item.state === "FAILED" && item.reason && (
            <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink [overflow-wrap:anywhere]">
              <span className="font-semibold">{t("reasonLabel")}: </span>
              {item.reason.includes("too long") ? t("failureTimeout")
                : item.reason.includes("no device") ? t("failureDevice")
                : item.reason.includes("could not start") ? t("errors.GENERATION_REFUSED")
                : t("failureChecks")}
            </p>
          )}

          {refundSentence && (
            <p role="status" className="text-sm leading-relaxed text-ink">
              {refundSentence}
            </p>
          )}

          {item.state === "REVIEW" && (
            <>
              {!canManage && (
                <p role="status" className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
                  {t("memberReadOnly")}
                </p>
              )}

              <p role="status" className="text-sm font-medium text-ink">
                {t("markedCount", { bad: badCount, total: sample.length })}
              </p>

              {suggestRewrite && (
                <div role="status" className="space-y-2 rounded-lg border border-warning bg-surface-2 p-4 text-sm text-ink">
                  <p className="font-semibold">{t("suggestRewriteTitle")}</p>
                  <p className="text-ink-2">
                    {item.regenerations_left > 0 ? t("suggestRewriteBody") : t("suggestRewriteUsedBody")}
                  </p>
                </div>
              )}

              <ol aria-label={t("listLabel")} className="space-y-3">
                {sample.map((row, position) => {
                  const bad = isMarkedBad(row, localRemoved);
                  const entries = sampleEntries(row, item.columns);
                  const rowNum = position + 1;
                  return (
                    <li
                      key={row.index}
                      className={cx(
                        "rounded-xl border p-4 text-sm",
                        bad ? "border-warning bg-surface-2/80" : "border-line bg-surface",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{t("rowLabel", { n: rowNum })}</span>
                          {bad && (
                            <span className="rounded-full border border-warning bg-surface px-2 py-0.5 text-xs font-medium text-ink">
                              {row.removed ? t("savedRemovedNote") : t("badBadge")}
                            </span>
                          )}
                        </div>
                        {canManage && row.removed ? (
                          <Button
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => void putBack(row.index)}
                          >
                            {busy === `restore-${row.index}` ? t("puttingBack") : t("putBack")}
                            <span className="sr-only"> ({t("rowLabel", { n: rowNum })})</span>
                          </Button>
                        ) : canManage ? (
                          <Button
                            size="sm"
                            aria-pressed={bad}
                            disabled={busy !== null}
                            onClick={() => toggleBad(row.index)}
                          >
                            {bad ? t("undoBad") : t("markBad")}
                            <span className="sr-only"> ({t("rowLabel", { n: rowNum })})</span>
                          </Button>
                        ) : null}
                      </div>
                      <dl className="mt-3 space-y-2">
                        {entries.map((entry) => (
                          <div key={entry.key} className="min-w-0">
                            <dt className="text-xs font-medium text-muted">{entry.key}</dt>
                            <dd className="mt-0.5 whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
                              {entry.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  );
                })}
              </ol>

              {canManage && (
                <div className="space-y-3 border-t border-line pt-4">
                  <div className="flex flex-wrap gap-3">
                    <Button variant="primary" disabled={busy !== null} onClick={() => void approve()}>
                      {busy === "approve" ? t("approving") : t("approveButton")}
                    </Button>
                    {suggestRewrite && item.regenerations_left > 0 && (
                      <Button disabled={busy !== null} onClick={() => void rewrite()}>
                        {busy === "rewrite" ? t("rewriting") : t("rewriteButton")}
                      </Button>
                    )}
                    <ConfirmButton
                      confirmLabel={t("rejectConfirm")}
                      windowMs={10_000}
                      disabled={busy !== null}
                      onConfirm={() => void reject()}
                    >
                      {busy === "reject" ? t("rejecting") : t("rejectButton")}
                    </ConfirmButton>
                  </div>
                  <p className="text-sm text-ink-2">{t("rejectNote")}</p>
                  {item.regenerations_left === 0 && (
                    <p className="text-sm text-ink-2">{t("rewritesLeftNone")}</p>
                  )}
                </div>
              )}
            </>
          )}

          {item.state === "APPROVED" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                {canManage && (
                  <Button variant="primary" disabled={busy !== null} onClick={() => void approve()}>
                    {busy === "approve" ? t("approving") : t("retryStartTraining")}
                  </Button>
                )}
                {item.training_job_id && (
                  <Link href={`/jobs/${encodeURIComponent(item.training_job_id)}`} className={buttonStyles("secondary", "md")}>
                    {t("openJob")}
                  </Link>
                )}
                {canManage && (
                  <ConfirmButton
                    confirmLabel={t("rejectConfirm")}
                    windowMs={10_000}
                    disabled={busy !== null}
                    onConfirm={() => void reject()}
                  >
                    {busy === "reject" ? t("rejecting") : t("rejectButton")}
                  </ConfirmButton>
                )}
              </div>
              {canManage && <p className="text-sm text-ink-2">{t("rejectNote")}</p>}
            </div>
          )}

          {item.state === "TRAINING" && (
            <div className="flex flex-wrap gap-3">
              {item.training_job_id && (
                <Link href={`/jobs/${encodeURIComponent(item.training_job_id)}`} className={buttonStyles("primary", "md")}>
                  {t("openJob")}
                </Link>
              )}
              <Link href="/train" className={buttonStyles("secondary", "md")}>
                {t("backToTrain")}
              </Link>
            </div>
          )}

          {(item.state === "REJECTED" || item.state === "FAILED") && (
            <div className="flex flex-wrap gap-3">
              {item.state === "REJECTED" && canManage && refundView.kind === "retry-button" && (
                <Button disabled={busy !== null} onClick={() => void reject()}>
                  {busy === "reject" ? t("rejecting") : t("retryRefund")}
                </Button>
              )}
              <Link href="/train" className={buttonStyles("primary", "md")}>
                {t("backToTrain")}
              </Link>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
