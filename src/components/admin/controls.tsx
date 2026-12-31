"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { StatusIcon } from "@/components/ui/status";
import { cell, RefreshButton, ResultLine, short, Table, useAdmin, useChange, when } from "@/components/admin/admin-ui";
import type { Section } from "@/components/admin/admin-area";
import { admin, rupees, type AdminPhone, type AdminSwitch } from "@/lib/platform/admin";
import { resetPlansVisibleCache } from "@/lib/platform/plans";

/* The owner's controls: what the service is doing, what can be paused, and who can be stopped. */

const HELD = "HELD";
const RUNNING_BULK = new Set(["quoted", "queued", "running"]);

export function Overview({ onOpen }: { onOpen: (section: Section) => void }) {
  const t = useTranslations("admin.overview");
  const parts = useTranslations("admin.switches.part");
  const { data, error, busy, refresh } = useAdmin(admin.overview);
  if (error) return <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />;
  if (!data) return <Panel><SkeletonLines lines={4} /></Panel>;
  const held = data.orders[HELD] ?? { count: 0, amount_paise: 0 };
  const tiles: { label: string; value: string; sub?: string; to: Section }[] = [
    { label: t("held"), value: rupees(held.amount_paise), sub: t("heldOrders", { count: held.count }), to: "payments" },
    { label: t("bulkRuns"), value: String(data.bulk_runs_active), sub: t("runningNow"), to: "bulk" },
    { label: t("teams"), value: String(data.teams), sub: t("teamsPaused", { count: data.teams_paused }), to: "teams" },
    { label: t("people"), value: String(data.people), to: "people" },
  ];
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-ink">{t("title")}</h2>
        <RefreshButton busy={busy} onClick={refresh} />
      </div>
      <div className="space-y-3">
        <Notice
          good={data.paused.length === 0}
          text={data.paused.length === 0 ? t("allRunning") : t("somePaused", { parts: data.paused.map((name) => parts(`${name}.name`)).join(", ") })}
          action={t("openSwitches")}
          onOpen={() => onOpen("switches")}
        />
        <Notice
          good={data.refused_today === 0}
          text={data.refused_today === 0 ? t("noneRefused") : t("someRefused", { count: data.refused_today })}
          action={t("openAudit")}
          onOpen={() => onOpen("audit")}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <button key={tile.label} type="button" onClick={() => onOpen(tile.to)} className="panel lift flex flex-col items-start rounded-2xl border border-line p-5 text-left">
            <span className="block text-sm text-ink-2">{tile.label}</span>
            <span className="tabular mt-1 block text-3xl font-bold tracking-tight text-ink">{tile.value}</span>
            {tile.sub && <span className="mt-1 block text-sm text-ink-2">{tile.sub}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function Notice({ good, text, action, onOpen }: { good: boolean; text: string; action: string; onOpen: () => void }) {
  return (
    <div className={cx("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm", good ? "border-line" : "border-line-strong bg-surface-2")}>
      <StatusIcon tone={good ? "good" : "warning"} />
      <span className="min-w-0 flex-1 text-ink">{text}</span>
      <button type="button" onClick={onOpen} className="font-semibold text-ink underline underline-offset-4">{action}</button>
    </div>
  );
}

export function Switches() {
  const t = useTranslations("admin.switches");
  const { data, error, busy, refresh } = useAdmin(admin.switches);
  const { result, busy: changing, run } = useChange();
  const set = (item: AdminSwitch, paused: boolean) =>
    run(async () => {
      await admin.setSwitch(item.name, paused);
      refresh();
      return t(paused ? "nowPaused" : "nowRunning", { part: t(`part.${item.name}.name`) });
    });
  return (
    <div className="space-y-6">
      <PlansVisibilitySwitch />
      <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
        <ResultLine result={result} className="mb-4" />
        {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
        {!error && !data && <SkeletonLines lines={4} />}
        <ul className="divide-y divide-line">
          {data?.map((item) => {
            const part = t(`part.${item.name}.name`);
            return (
              <li key={item.name} className="flex flex-wrap items-center gap-4 py-4 first:pt-0 last:pb-0">
                <StatusIcon tone={item.paused ? "warning" : "good"} />
                <span className="min-w-0 flex-1 basis-60">
                  <span className="block font-semibold text-ink">{part}</span>
                  <span className="block text-sm text-ink-2">{item.paused ? t("pausedSince", { when: when(item.since) }) : t(`part.${item.name}.lead`)}</span>
                </span>
                {item.paused ? (
                  <Button size="sm" disabled={changing} aria-label={t("resumePart", { part })} onClick={() => set(item, false)}>{t("resume")}</Button>
                ) : (
                  <ConfirmButton size="sm" disabled={changing} aria-label={t("pausePart", { part })} onConfirm={() => set(item, true)} confirmLabel={t("pauseConfirm")}>{t("pause")}</ConfirmButton>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

function PlansVisibilitySwitch() {
  const t = useTranslations("admin.plansVisibility");
  const { data, error, busy, refresh } = useAdmin(admin.plansVisibility);
  const { result, busy: changing, run } = useChange();
  const toggle = (visible: boolean) =>
    run(async () => {
      const done = await admin.setPlansVisibility(visible);
      resetPlansVisibleCache();
      refresh();
      return t(done.visible ? "nowVisible" : "nowHidden");
    });
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      <ResultLine result={result} className="mb-4" />
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={2} />}
      {data && (
        <div className="flex flex-wrap items-center gap-4">
          <StatusIcon tone={data.visible ? "good" : "warning"} />
          <span className="min-w-0 flex-1 basis-60">
            <span className="block font-semibold text-ink">{t(data.visible ? "stateVisible" : "stateHidden")}</span>
            <span className="block text-sm text-ink-2">
              {data.updated_at ? t("updatedAt", { when: when(data.updated_at) }) : t("defaultOff")}
            </span>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/plans" className="px-2 text-sm font-semibold text-ink underline underline-offset-4">
              {t("preview")}
            </Link>
            {data.visible ? (
              <ConfirmButton size="sm" disabled={changing} onConfirm={() => toggle(false)} confirmLabel={t("hideConfirm")}>
                {t("hide")}
              </ConfirmButton>
            ) : (
              <ConfirmButton size="sm" disabled={changing} onConfirm={() => toggle(true)} confirmLabel={t("showConfirm")}>
                {t("show")}
              </ConfirmButton>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

export function People() {
  const t = useTranslations("admin.people");
  const { data, error, busy, refresh } = useAdmin(admin.people);
  const { result, busy: changing, run } = useChange();
  const signOut = (userId: string, email: string) =>
    run(async () => {
      const done = await admin.signOut(userId);
      refresh();
      return t("signedOut", { email, count: done.sessions_ended });
    });
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      <ResultLine result={result} className="mb-4" />
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={4} />}
      {data && (
        <Table head={[t("email"), t("teams"), t("lastSignIn"), t("sessions"), ""]}>
          {data.map((p) => (
            <tr key={p.user_id}>
              <td className={cell}>{p.email}</td>
              <td className={cell}>{p.teams.join(", ") || "–"}</td>
              <td className={cell}>{when(p.last_sign_in)}</td>
              <td className={cx(cell, "tabular")}>{p.sessions}</td>
              <td className={cx(cell, "text-right")}>
                {p.sessions > 0 && (
                  <ConfirmButton size="sm" disabled={changing} onConfirm={() => signOut(p.user_id, p.email)} confirmLabel={t("signOutConfirm")}>{t("signOut")}</ConfirmButton>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function Phones() {
  const t = useTranslations("admin.phones");
  const { data, error, busy, refresh } = useAdmin(admin.phones);
  const { result, busy: changing, run } = useChange();
  const [invite, setInvite] = useState<{ code: string; hours: number } | null>(null);
  const seen = (p: AdminPhone) =>
    p.seconds_since_seen < 300 ? t("justNow") : p.seconds_since_seen < 7200 ? t("minutesAgo", { count: Math.round(p.seconds_since_seen / 60) }) : p.seconds_since_seen < 172800 ? t("hoursAgo", { count: Math.round(p.seconds_since_seen / 3600) }) : t("daysAgo", { count: Math.round(p.seconds_since_seen / 86400) });
  const newInvite = () =>
    run(async () => {
      const made = await admin.invitePhone();
      setInvite({ code: made.invite, hours: made.expires_in_hours });
      return t("inviteMade");
    });
  const block = (phone: AdminPhone) =>
    run(async () => {
      await admin.blockPhone(phone.device_id);
      refresh();
      return t("blockedNow", { phone: phone.hardware });
    });
  return (
    <Panel
      title={t("title")}
      subtitle={t("lead")}
      actions={<><Button size="sm" disabled={changing} onClick={newInvite}>{t("invite")}</Button><RefreshButton busy={busy} onClick={refresh} /></>}
    >
      <ResultLine result={result} className="mb-4" />
      {invite && (
        <div className="mb-6 rounded-xl border border-line-strong bg-surface-2 p-4">
          <p className="select-all font-mono text-lg text-ink [overflow-wrap:anywhere]">{invite.code}</p>
          <p className="mt-1 text-sm text-ink-2">{t("inviteOnce", { hours: invite.hours })}</p>
        </div>
      )}
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={3} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("phone"), t("app"), t("seen"), t("rows"), t("rejected"), ""]}>
          {data.map((p) => (
            <tr key={p.device_id}>
              <td className={cell}>{p.hardware}<span className="block font-mono text-xs text-muted">{short(p.device_id)}</span></td>
              <td className={cell}>{p.app_version}</td>
              <td className={cell}>{seen(p)}</td>
              <td className={cx(cell, "tabular")}>{p.rows_accepted.toLocaleString("en-IN")}</td>
              <td className={cx(cell, "tabular")}>{p.copies_rejected}</td>
              <td className={cx(cell, "text-right")}>
                {p.blocked ? t("blocked") : <ConfirmButton size="sm" disabled={changing} onConfirm={() => block(p)} confirmLabel={t("blockConfirm")}>{t("block")}</ConfirmButton>}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function BulkRuns() {
  const t = useTranslations("admin.bulk");
  const { data, error, busy, refresh } = useAdmin(admin.bulkRuns);
  const { result, busy: changing, run } = useChange();
  const stop = (runId: string) =>
    run(async () => {
      await admin.stopBulkRun(runId);
      refresh();
      return t("stopped");
    });
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      <ResultLine result={result} className="mb-4" />
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={3} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("run"), t("team"), t("status"), t("rows"), t("amount"), t("proof"), t("created"), ""]}>
          {data.map((r) => (
            <tr key={r.run_id}>
              <td className={cx(cell, "font-mono text-xs")}>{short(r.run_id)}</td>
              <td className={cell}>{r.team ?? short(r.org_id)}</td>
              <td className={cell}>{r.status}</td>
              <td className={cx(cell, "tabular")}>{t("rowsDone", { done: r.rows_done, total: r.rows_total })}</td>
              <td className={cx(cell, "tabular")}>{rupees(r.amount_paise)}</td>
              <td className={cell}>{r.has_proof ? t("yes") : "–"}</td>
              <td className={cell}>{when(r.created_at)}</td>
              <td className={cx(cell, "text-right")}>
                {RUNNING_BULK.has(r.status) && (
                  <ConfirmButton size="sm" disabled={changing} onConfirm={() => stop(r.run_id)} confirmLabel={t("stopConfirm")}>{t("stop")}</ConfirmButton>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}
