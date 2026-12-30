"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { ErrorState, SkeletonLines } from "@/components/ui/states";
import { ChainProofLine } from "@/components/platform/chain-proof";
import { JobProgress } from "@/components/platform/job-progress";
import { LiveTraining } from "@/components/train/live-training";
import { InvoiceLink } from "@/components/train/invoice-link";
import { TryModel } from "@/components/train/try-model";
import { PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";
import { apiBase, downloadUrl, rupees, train, type CustomerJob } from "@/lib/platform/train";

/*
 * Ticket C12: one job as its customer sees it. The Platform builds this view from an allow-list, so no device is ever
 * named, listed or counted here; "moved" says only how many times the work carried on elsewhere.
 */

const DONE = new Set(["passed", "refunded", "cancelled"]);

export function JobView({ jobId }: { jobId: string }) {
  const t = useTranslations("job");
  const te = useTranslations("errors");
  const [job, setJob] = useState<CustomerJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checksState, setChecksState] = useState({ jobId, count: 0 });
  const checks = checksState.jobId === jobId ? checksState.count : 0;

  useEffect(() => {
    // Live over a WebSocket (ticket #156); the old polling takes over whenever the socket is not delivering.
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
    const show = (j: CustomerJob) => {
      setJob(j);
      setError(null);
    };
    const tick = () =>
      train
        .job(jobId)
        .then((j) => {
          if (stop) return;
          show(j);
          if (!DONE.has(j.stage)) timer = setTimeout(tick, 5000);
        })
        .catch((e) => {
          if (stop) return;
          setError(e instanceof PlatformError && e.status === 404 ? t("notFound") : explainError(e, te));
          timer = setTimeout(tick, 10000);
        });
    const connect = () => {
      let last: CustomerJob | null = null;
      try {
        socket = new WebSocket(`${new URL(apiBase(), window.location.href).href.replace(/^http/, "ws")}/jobs/${encodeURIComponent(jobId)}/live`);
      } catch {
        void tick();
        return;
      }
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as { type: string; job?: CustomerJob };
          if (!stop && message.type === "job" && message.job) show((last = message.job));
        } catch {
          // Not our message: ignore it. The close handler still falls back to polling.
        }
      };
      socket.onclose = () => {
        // Finished: nothing more to watch. Anything else (refused, dropped, a proxy without WebSockets): poll.
        if (!stop && !(last && DONE.has(last.stage))) void tick();
      };
    };
    if (typeof WebSocket === "undefined") void tick();
    else connect();
    return () => {
      stop = true;
      socket?.close();
      if (timer) clearTimeout(timer);
    };
  }, [jobId, t, te]);

  // The live stream ends when training finishes. Hosting can take a few more minutes.
  const pending = job?.job_id === jobId && job.serving === "pending";
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let busy = false;
    const start = Date.now();
    const timer = setInterval(async () => {
      const elapsed = Date.now() - start;
      setChecksState({ jobId, count: Math.floor(elapsed / 15_000) });
      if (elapsed >= 600_000) clearInterval(timer);
      if (busy || elapsed > 600_000) return;
      busy = true;
      try {
        const latest = await train.job(jobId);
        if (!stopped) setJob(latest);
      } catch {
        // Keep the download and the last known status through a missed check.
      } finally {
        busy = false;
      }
    }, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [jobId, pending]);

  if (error && !job) return <ErrorState title={t("loadFailed")} detail={error} />;
  if (!job) return <Panel><SkeletonLines lines={5} /></Panel>;

  return (
    <div className="space-y-6">
      <Panel title={job.recipe_title ?? t("title")} subtitle={t(`stageLead.${job.stage}`)}>
        <div className="space-y-5">
          <JobProgress job={job} />
          {/* A refund's payment line is already in the timeline's last step. */}
          {job.payment && job.stage !== "refunded" && <p className="text-sm text-ink-2">{t(`payment.${job.payment.status}`, { amount: rupees(job.payment.amount_paise) })}</p>}
          {job.payment?.status === "SETTLED" && <InvoiceLink orderId={job.payment.order_id} />}
          {job.payment?.status === "SETTLED" && <ChainProofLine id={job.job_id} load={() => train.proof(job.job_id)} />}
        </div>
      </Panel>

      {job.stage !== "cancelled" && <LiveTraining jobId={job.job_id} />}

      {job.model_ready && (
        <Panel title={t("modelTitle")} subtitle={job.serving === "pending" || job.serving === "unavailable" ? undefined : t("modelLead")}>
          <div className="space-y-4">
            <a href={downloadUrl(job.job_id)} className={buttonStyles("primary", "md")}>{t("download")}</a>
            <div id="try-model" className="scroll-mt-24">
              <TryModel key={job.job_id} jobId={job.job_id} recipeId={job.recipe_id} serving={job.serving} keyMode={job.serving_key} checks={checks} />
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
