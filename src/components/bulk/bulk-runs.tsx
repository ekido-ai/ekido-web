"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { ChainProofLine } from "@/components/platform/chain-proof";
import { DropZone } from "@/components/platform/drop-zone";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, LoadingState, SkeletonLines } from "@/components/ui/states";
import { StatusPill, type Tone } from "@/components/ui/status";
import { rememberReturn } from "@/lib/auth-return";
import { hasAccountHint } from "@/lib/platform/account-hint";
import { platform, PlatformError } from "@/lib/platform/api";
import { bulk, isActive, MAX_UPLOAD_BYTES, resultsUrl, sampleUrl, type BulkModel, type BulkRun, type BulkStatus } from "@/lib/platform/bulk";
import { explainError } from "@/lib/platform/explain-error";
import { rupees } from "@/lib/platform/train";

export const POLL_MS = 3000;
/** Rows can stand still while devices are busy. After this long the page says so, so it doesn't look broken. */
export const PAUSED_AFTER_MS = 10_000;

const TONE: Record<BulkStatus, Tone> = { quoted: "neutral", queued: "active", running: "active", done: "good", failed: "critical", cancelled: "idle" };
const OWN_CODES = ["SAMPLE_DATA_ONLY", "TOO_LARGE", "ROWS_INVALID", "DEVICES_UNAVAILABLE", "RATE_LIMITED", "NOT_READY"];

type Load =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "no-team" }
  | { kind: "not-offered" }
  | { kind: "error"; detail: string }
  | { kind: "ready"; orgId: string; models: BulkModel[] };

export function BulkRuns() {
  const t = useTranslations("bulkRuns");
  const te = useTranslations("errors");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [runs, setRuns] = useState<BulkRun[]>([]);
  const [current, setCurrent] = useState<BulkRun | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [paused, setPaused] = useState(false);
  /** Goes up on every click, so an older answer that arrives late is dropped. */
  const version = useRef(0);

  const explain = useCallback(
    (error: unknown) => (error instanceof PlatformError && OWN_CODES.includes(error.code) ? t(`errors.${error.code}`) : explainError(error, te)),
    [t, te],
  );

  const show = useCallback((run: BulkRun) => {
    setCurrent(run);
    setRuns((all) => (all.some((r) => r.run_id === run.run_id) ? all.map((r) => (r.run_id === run.run_id ? run : r)) : [run, ...all]));
  }, []);

  const loadAll = useCallback(async () => {
    if (!hasAccountHint()) return setLoad({ kind: "signed-out" });
    try {
      const org = (await platform.me()).orgs[0];
      if (!org) return setLoad({ kind: "no-team" });
      const [{ models }, { runs: found }] = await Promise.all([bulk.models(org.org_id), bulk.runs(org.org_id)]);
      setRuns(found);
      // Coming back to the page goes straight to the run that is still going.
      const going = found.find(isActive);
      if (going) setCurrent(going);
      setLoad({ kind: "ready", orgId: org.org_id, models });
    } catch (error) {
      if (error instanceof PlatformError && error.status === 401) setLoad({ kind: "signed-out" });
      // A Platform without bulk runs answers 404 to the whole route.
      else if (error instanceof PlatformError && error.status === 404) setLoad({ kind: "not-offered" });
      else setLoad({ kind: "error", detail: explain(error) });
    }
  }, [explain]);

  useEffect(() => {
    void Promise.resolve().then(loadAll);
  }, [loadAll]);

  const orgId = load.kind === "ready" ? load.orgId : null;
  const activeId = current && isActive(current) ? current.run_id : null;

  useEffect(() => {
    if (!orgId || !activeId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const seen = version.current;
      try {
        const run = await bulk.run(orgId, activeId);
        if (stopped) return;
        if (seen === version.current) show(run);
        setStale(false);
      } catch (error) {
        if (stopped) return;
        // A session that ran out won't come back by asking again.
        if (error instanceof PlatformError && error.status === 401) return setLoad({ kind: "signed-out" });
        setStale(true);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      setStale(false);
    };
  }, [orgId, activeId, show]);

  const rowsDone = current?.rows_done;
  const running = current?.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setPaused(true), PAUSED_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setPaused(false);
    };
  }, [running, rowsDone, activeId]);

  /** One click at a time: every button is off while this runs. */
  const act = async (name: string, work: () => Promise<BulkRun>) => {
    version.current += 1;
    const mine = version.current;
    setBusy(name);
    setProblem(null);
    try {
      const run = await work();
      if (mine === version.current) show(run);
    } catch (error) {
      if (mine === version.current) setProblem(explain(error));
    } finally {
      setBusy(null);
    }
  };

  if (load.kind === "loading") {
    return (
      <Panel>
        <div className="space-y-4">
          <LoadingState waitingFor={t("waitingFor")} />
          <SkeletonLines lines={3} />
        </div>
      </Panel>
    );
  }
  if (load.kind === "signed-out") {
    return (
      <Panel title={t("signInTitle")} subtitle={t("signInLead")}>
        <Link href="/login" onClick={() => rememberReturn("/bulk")} className={buttonStyles("primary", "md")}>
          {t("signIn")}
        </Link>
      </Panel>
    );
  }
  if (load.kind === "no-team") {
    return (
      <EmptyState title={t("noTeamTitle")} action={<Link href="/settings" className={buttonStyles("primary", "md")}>{t("createTeam")}</Link>}>
        {t("noTeamLead")}
      </EmptyState>
    );
  }
  if (load.kind === "not-offered") return <EmptyState title={t("notOfferedTitle")}>{t("notOfferedLead")}</EmptyState>;
  if (load.kind === "error") {
    return (
      <ErrorState
        title={t("errorTitle")}
        detail={load.detail}
        onRetry={() => {
          setLoad({ kind: "loading" });
          void loadAll();
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      {problem && <ErrorState title={t("problemTitle")} detail={problem} />}
      {current ? (
        <RunPanel
          orgId={load.orgId}
          run={current}
          busy={busy}
          stale={stale}
          paused={paused}
          onStart={() => act("start", () => bulk.start(load.orgId, current.run_id))}
          onCancel={() => act("cancel", () => bulk.cancel(load.orgId, current.run_id))}
          onNew={() => {
            version.current += 1;
            setProblem(null);
            setCurrent(null);
          }}
        />
      ) : (
        <NewRun orgId={load.orgId} models={load.models} busy={busy} onFile={(modelId, file) => act("upload", async () => bulk.upload(load.orgId, { model_id: modelId, file_name: file.name, csv: await file.text() }))} />
      )}
      {runs.length > 0 && (
        <Panel title={t("earlierTitle")} bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {runs.map((run) => (
              <li key={run.run_id}>
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-current={run.run_id === current?.run_id ? "true" : undefined}
                  onClick={() => act("open", () => bulk.run(load.orgId, run.run_id))}
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-6 py-3 text-left hover:bg-surface-2"
                >
                  <span className="min-w-0 text-sm text-ink [overflow-wrap:anywhere]">
                    {run.file_name} · {t("rows", { n: run.rows_total })}
                  </span>
                  <StatusPill tone={TONE[run.status]}>{t(`status.${run.status}`)}</StatusPill>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function NewRun({ orgId, models, busy, onFile }: { orgId: string; models: BulkModel[]; busy: string | null; onFile: (modelId: string, file: File) => void }) {
  const t = useTranslations("bulkRuns");
  const [chosen, setChosen] = useState(models[0]?.model_id ?? "");
  const model = models.find((m) => m.model_id === chosen);

  if (!model) {
    return (
      <EmptyState title={t("noModelTitle")} action={<Link href="/train" className={buttonStyles("primary", "md")}>{t("noModelAction")}</Link>}>
        {t("noModelLead")}
      </EmptyState>
    );
  }
  return (
    <Panel title={t("newTitle")} subtitle={t("sampleOnly")}>
      <div className="space-y-4">
        <label className="block space-y-1 text-sm font-medium text-ink">
          {t("model")}
          <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="block w-full rounded-lg border border-line-strong bg-surface px-3 py-2">
            {models.map((m) => (
              <option key={m.model_id} value={m.model_id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-ink-2">{t("priceRate", { price: rupees(model.price_paise_per_1000_rows), n: model.max_rows })}</p>
        <a href={sampleUrl(orgId, model.model_id)} className={buttonStyles("secondary", "sm")}>
          <Download className="size-4" aria-hidden />
          {t("sample")}
        </a>
        <DropZone hint={t("dropHint")} accept={[".csv"]} maxBytes={MAX_UPLOAD_BYTES} disabled={busy !== null} onFile={(file) => onFile(model.model_id, file)} />
        {busy === "upload" && <LoadingState waitingFor={t("pricing")} />}
      </div>
    </Panel>
  );
}

function RunPanel({
  orgId,
  run,
  busy,
  stale,
  paused,
  onStart,
  onCancel,
  onNew,
}: {
  orgId: string;
  run: BulkRun;
  busy: string | null;
  stale: boolean;
  paused: boolean;
  onStart: () => void;
  onCancel: () => void;
  onNew: () => void;
}) {
  const t = useTranslations("bulkRuns");
  const format = useFormatter();
  const left = run.seconds_left;
  // Nothing is left to answer: only a device that hasn't seen these rows can finish the run.
  const checking = run.status === "running" && !!run.rows_to_check && run.rows_done + run.rows_to_check >= run.rows_total;
  return (
    <Panel title={run.file_name} subtitle={run.model_name} actions={<StatusPill tone={TONE[run.status]}>{t(`status.${run.status}`)}</StatusPill>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2" role="status">
          {t(`explain.${run.status}`)}
        </p>

        {run.status === "quoted" ? (
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-ink-2">{t("rowsLabel")}</dt>
            <dd className="text-right text-ink">{format.number(run.rows_total)}</dd>
            <dt className="text-ink-2">{t("priceRows")}</dt>
            <dd className="text-right text-ink">{rupees(run.price.rows_paise)}</dd>
            <dt className="text-ink-2">{t("priceGst")}</dt>
            <dd className="text-right text-ink">{rupees(run.price.gst_paise)}</dd>
            <dt className="font-semibold text-ink">{t("priceTotal")}</dt>
            <dd className="text-right font-semibold text-ink">{rupees(run.price.total_paise)}</dd>
          </dl>
        ) : (
          <div className="space-y-1">
            <progress className="h-2 w-full accent-[var(--accent)]" max={run.rows_total} value={run.rows_done} aria-label={t("progressLabel")} />
            <p className="text-sm text-ink">{t("progress", { done: format.number(run.rows_done), total: format.number(run.rows_total) })}</p>
          </div>
        )}
        {run.status === "quoted" && !run.price.charged && <p className="text-sm text-ink-2">{t("testMode")}</p>}

        {checking && <p role="status" className="text-sm text-ink">{t("checking", { n: format.number(run.rows_to_check ?? 0) })}</p>}
        {run.status === "running" && !checking && (
          <p className="text-sm text-ink-2">{left === null ? t("timeUnknown") : left < 60 ? t("secondsLeft", { n: left }) : t("minutesLeft", { n: Math.ceil(left / 60) })}</p>
        )}
        {run.status === "running" && paused && !stale && !checking && <p className="text-sm text-warning">{t("paused")}</p>}
        {stale && <p className="text-sm text-warning">{t("stale")}</p>}
        {run.error && <p className="break-words text-sm text-critical">{run.error}</p>}

        <div className="flex flex-wrap gap-2">
          {run.status === "quoted" && (
            <Button size="sm" variant="primary" disabled={busy !== null} onClick={onStart}>
              {busy === "start" ? t("starting") : t("start")}
            </Button>
          )}
          {(run.status === "quoted" || isActive(run)) && (
            <Button size="sm" disabled={busy !== null} onClick={onCancel}>
              {busy === "cancel" ? t("cancelling") : t("cancel")}
            </Button>
          )}
          {run.status === "done" && (
            <a href={resultsUrl(orgId, run.run_id)} className={buttonStyles("primary", "sm")}>
              <Download className="size-4" aria-hidden />
              {t("download")}
            </a>
          )}
          <Button size="sm" disabled={busy !== null} onClick={onNew}>
            {t("another")}
          </Button>
        </div>

        {run.status === "done" && <ChainProofLine id={run.run_id} load={() => bulk.proof(orgId, run.run_id)} />}

        {run.preview.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink">{t("previewTitle", { n: run.preview.length })}</h3>
            <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto">
              {run.preview.map((row) => (
                <li key={row.row} className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm [overflow-wrap:anywhere]">
                  <p className="text-xs text-muted">{row.input}</p>
                  <p className="text-ink">{row.answer}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}
