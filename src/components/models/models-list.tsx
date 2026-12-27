"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, Play } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, LoadingState, SkeletonLines } from "@/components/ui/states";
import { StatusPill } from "@/components/ui/status";
import { rememberReturn } from "@/lib/auth-return";
import { hasAccountHint } from "@/lib/platform/account-hint";
import { platform, PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";
import { downloadUrl, isUsableModel, train, type TeamModel } from "@/lib/platform/train";

type LoadState =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "no-team" }
  | { kind: "empty"; team: string }
  | { kind: "unavailable" }
  | { kind: "error"; detail: string }
  | { kind: "ready"; team: string; models: TeamModel[] };

function isApiUnavailable(error: unknown): boolean {
  return (
    error instanceof PlatformError &&
    (error.status === 0 || error.status === 502 || error.status === 503 || error.code === "OFFLINE" || error.code === "UNAVAILABLE")
  );
}

/** Keeps the API's real precision (up to 2 decimal percentage points, matching the API's 4-decimal rounding). */
function percentText(value: number): string {
  return String(Number((value * 100).toFixed(2)));
}

function shortId(value: string): string {
  return value.length > 14 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

export function ModelsList() {
  const t = useTranslations("myModels");
  const te = useTranslations("errors");
  const format = useFormatter();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    if (!hasAccountHint()) {
      setState({ kind: "signed-out" });
      return;
    }
    try {
      const me = await platform.me();
      if (requestId.current !== id) return;
      const org = me.orgs[0];
      if (!org) {
        setState({ kind: "no-team" });
        return;
      }
      const list = await train.models(org.org_id);
      if (requestId.current !== id) return;
      const models = list.filter(isUsableModel);
      setState(models.length === 0 ? { kind: "empty", team: org.name } : { kind: "ready", team: org.name, models });
    } catch (error) {
      if (requestId.current !== id) return;
      if (error instanceof PlatformError && error.status === 401) {
        setState({ kind: "signed-out" });
      } else if (isApiUnavailable(error)) {
        setState({ kind: "unavailable" });
      } else {
        setState({ kind: "error", detail: explainError(error, te) });
      }
    }
  }, [te]);

  useEffect(() => {
    let active = true;
    const ref = requestId;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      ref.current += 1;
    };
  }, [load]);

  const retry = () => {
    setState({ kind: "loading" });
    void load();
  };

  if (state.kind === "loading") {
    return (
      <Panel>
        <div className="space-y-4">
          <LoadingState waitingFor={t("waitingFor")} />
          <SkeletonLines lines={3} />
        </div>
      </Panel>
    );
  }

  if (state.kind === "signed-out") {
    return (
      <Panel title={t("signInTitle")} subtitle={t("signInLead")}>
        <Link href="/login" onClick={() => rememberReturn("/models")} className={buttonStyles("primary", "md")}>
          {t("signIn")}
        </Link>
      </Panel>
    );
  }

  if (state.kind === "no-team") {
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

  if (state.kind === "unavailable") {
    return <ErrorState title={t("unavailableTitle")} detail={t("unavailableLead")} onRetry={retry} />;
  }

  if (state.kind === "error") {
    return <ErrorState title={t("errorTitle")} detail={state.detail} onRetry={retry} />;
  }

  if (state.kind === "empty") {
    return (
      <EmptyState
        title={t("emptyTitle")}
        action={
          <Link href="/train" className={buttonStyles("primary", "md")}>
            {t("emptyAction")}
          </Link>
        }
      >
        {t("emptyLead")}
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
        <p className="min-w-0 [overflow-wrap:anywhere]">
          <span className="font-medium text-ink">{state.team}</span> · {t("count", { n: state.models.length })}
        </p>
        <Link href="/train" className={buttonStyles("secondary", "sm")}>
          {t("trainAnother")}
        </Link>
      </div>

      <ul className="space-y-4">
        {state.models.map((model) => {
          const name = model.recipe_title ?? t("untitledModel");
          const stageKey = model.stage === "passed" ? "passed" : "checking";
          const jobHref = `/jobs/${encodeURIComponent(model.job_id)}`;
          return (
            <li key={model.model_id}>
              <Panel
                title={name}
                subtitle={
                  <span className="text-xs text-muted">
                    {model.finished_at && (
                      <>
                        {t("finished", { date: format.dateTime(new Date(model.finished_at), { day: "numeric", month: "short", year: "numeric" }) })} ·{" "}
                      </>
                    )}
                    <span className="font-mono">{t("modelId", { id: shortId(model.model_id) })}</span>
                  </span>
                }
                actions={<StatusPill tone={stageKey === "passed" ? "good" : "active"}>{t(`stage.${stageKey}`)}</StatusPill>}
              >
                <div className="space-y-4">
                  {model.quality && (
                    <p className="text-sm text-ink-2 [overflow-wrap:anywhere]">
                      {model.quality.score === null
                        ? t("qualityPending", {
                            metric: model.quality.metric,
                            floor: percentText(model.quality.floor),
                          })
                        : model.quality.passed
                          ? t("qualityPassed", {
                              metric: model.quality.metric,
                              score: percentText(model.quality.score),
                              floor: percentText(model.quality.floor),
                            })
                          : t("qualityScoreOnly", {
                              metric: model.quality.metric,
                              score: percentText(model.quality.score),
                              floor: percentText(model.quality.floor),
                            })}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("actionsLabel", { name })}>
                    <a href={downloadUrl(model.model_id)} className={buttonStyles("primary", "sm")}>
                      <Download className="size-4" aria-hidden />
                      {t("download")}
                    </a>
                    <Link href={`${jobHref}#try-model`} className={buttonStyles("secondary", "sm")}>
                      <Play className="size-4" aria-hidden />
                      {t("tryIt")}
                    </Link>
                    <Link href={jobHref} className={buttonStyles("ghost", "sm")}>
                      <ExternalLink className="size-4" aria-hidden />
                      {t("openJob")}
                    </Link>
                  </div>
                </div>
              </Panel>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
