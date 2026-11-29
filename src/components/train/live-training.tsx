"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LiveGpu } from "@/components/mission/live-gpu";
import { LossChart } from "@/components/mission/loss-chart";
import { RecoveryTimeline } from "@/components/mission/recovery-timeline";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { useDashboard, useSourceControl } from "@/lib/events/source-context";

/** The live training view of the network dashboard, pointed at this job: the device's GPU, the loss line and any hand-overs. */
export function LiveTraining({ jobId }: { jobId: string }) {
  const t = useTranslations("liveTraining");
  const { followJob } = useSourceControl();
  const { state, mode, live } = useDashboard();

  useEffect(() => {
    followJob(jobId);
  }, [followJob, jobId]);

  const ready = mode === "live" && state.progress.length > 0 && state.progress.every((p) => !("job_id" in p) || p.job_id === jobId);
  const stale = live.connection !== "live";

  return (
    <Panel
      title={t("title")}
      subtitle={t("lead")}
      actions={<Link href={`/dashboard?source=live&job=${jobId}`} className={buttonStyles("ghost", "sm")}>{t("full")}</Link>}
    >
      {!ready ? (
        <p className="text-sm text-ink-2">{t("waiting")}</p>
      ) : (
        <div className="space-y-4">
          <div className="grid items-stretch gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
            <LiveGpu state={state} stale={stale} />
            <div className="min-w-0"><LossChart state={state} /></div>
          </div>
          <RecoveryTimeline state={state} compact />
        </div>
      )}
    </Panel>
  );
}
