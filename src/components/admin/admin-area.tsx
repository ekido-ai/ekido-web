"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Cpu, IndianRupee, KeyRound, Laptop, Layers, LayoutDashboard, LockKeyhole, Network, Power, ScrollText, Smartphone, UserRound, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { cell, Fact, RefreshButton, ResultLine, short, Table, useAdmin, useChange, when } from "@/components/admin/admin-ui";
import { BulkRuns, Overview, People, Phones, Switches } from "@/components/admin/controls";
import { LockScreen, Passkeys } from "@/components/admin/lock-screen";
import { NetworkHealth } from "@/components/admin/network-health";
import { Teams } from "@/components/admin/teams";
import { platform, PlatformError } from "@/lib/platform/api";
import { admin, lock, onAdminLocked, rupees, type AdminAction, type AdminJob, type AdminJobDetail, type AdminLock, type AdminOrder, type AdminProvider, type AdminSettlement } from "@/lib/platform/admin";

/*
 * Ticket C26: the owner's admin area. Teams, jobs (with cancel), payments (with refund), providers and the audit log, all
 * through the Platform's /v1/admin API. Only an email in ADMIN_EMAILS sees the door: the API answers everyone else with 404,
 * so this page shows them the same "not found" and nothing else. A passkey opens the door, and every change asks for it again. Provider identities appear only here.
 */

type Gate = { kind: "loading" } | { kind: "signed-out" } | { kind: "not-admin" } | { kind: "error"; message: string } | { kind: "door"; lock: AdminLock };

const SECTIONS = [
  { name: "overview", Icon: LayoutDashboard },
  { name: "jobs", Icon: Cpu },
  { name: "payments", Icon: IndianRupee },
  { name: "bulk", Icon: Layers },
  { name: "teams", Icon: Users },
  { name: "people", Icon: UserRound },
  { name: "phones", Icon: Smartphone },
  { name: "providers", Icon: Laptop },
  { name: "switches", Icon: Power },
  { name: "network", Icon: Network },
  { name: "security", Icon: KeyRound },
  { name: "audit", Icon: ScrollText },
] as const;
export type Section = (typeof SECTIONS)[number]["name"];

const IDLE_MS = 10 * 60_000; // a little before the server's own 15 minutes

export function AdminArea() {
  const t = useTranslations("admin");
  const auth = useTranslations("auth");
  const [gate, setGate] = useState<Gate>({ kind: "loading" });
  const [section, setSection] = useState<Section>("overview");

  const gateRequest = useRef(0);
  const fetchGate = useCallback(() => {
    const request = ++gateRequest.current;
    // Ask the admin API only once /v1/me says someone is signed in: a signed-out visitor shouldn't get a second 401
    // in the console (ekido-ai/ekido-internal#93).
    platform
      .me()
      .then(() => lock.state())
      .then((found) => {
        if (request === gateRequest.current) setGate({ kind: "door", lock: found });
      })
      .catch((e) => {
        if (request !== gateRequest.current) return;
        if (e instanceof PlatformError && e.status === 401) setGate({ kind: "signed-out" });
        else if (e instanceof PlatformError && e.status === 404) setGate({ kind: "not-admin" });
        else setGate({ kind: "error", message: (e as Error).message });
      });
  }, []);
  useEffect(fetchGate, [fetchGate]);

  /** Everything inside is taken off the page at once, so a late answer has nowhere to show. */
  const hide = useCallback(() => {
    gateRequest.current++;
    setGate((g) => (g.kind === "door" ? { kind: "door", lock: { ...g.lock, state: g.lock.state === "new" ? "new" : "shut", passkeys: [] } } : g));
  }, []);
  const shut = useCallback(() => {
    hide();
    lock.shut().catch(() => {}); // it also shuts by itself on the server
  }, [hide]);
  useEffect(() => onAdminLocked(hide), [hide]);

  const isOpen = gate.kind === "door" && gate.lock.state === "open";
  useEffect(() => {
    if (!isOpen) return;
    let timer = setTimeout(shut, IDLE_MS);
    const busy = () => {
      clearTimeout(timer);
      timer = setTimeout(shut, IDLE_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, busy, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, busy));
    };
  }, [isOpen, shut]);

  if (gate.kind === "loading") return <Panel><SkeletonLines lines={5} /></Panel>;
  if (gate.kind === "error")
    return <ErrorState title={t("loadFailed")} detail={gate.message} onRetry={() => { setGate({ kind: "loading" }); fetchGate(); }} />;
  if (gate.kind === "signed-out")
    return (
      <Panel title={t("signInTitle")} subtitle={t("signInLead")}>
        <Link href="/login" className={buttonStyles("primary", "md")}>{auth("headerSignIn")}</Link>
      </Panel>
    );
  if (gate.kind === "not-admin") return <EmptyState title={t("notFoundTitle")}>{t("notFoundLead")}</EmptyState>;
  if (gate.lock.state !== "open") return <LockScreen lock={gate.lock} onOpen={fetchGate} />;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[13rem_1fr]">
      <div className="space-y-4 lg:sticky lg:top-24">
        <div role="tablist" aria-label={t("tabsLabel")} className="flex gap-1 overflow-x-auto lg:flex-col">
          {SECTIONS.map(({ name, Icon }) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`admin-tab-${name}`}
              aria-selected={section === name}
              aria-controls={`admin-panel-${name}`}
              onClick={() => setSection(name)}
              className={cx("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium", section === name ? "bg-ink text-surface" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
            >
              <Icon className="size-4 shrink-0" aria-hidden /> {t(`tab.${name}`)}
            </button>
          ))}
        </div>
        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-xs text-ink-2 [overflow-wrap:anywhere]">{t("signedInAs", { email: gate.lock.email })}</p>
          <Button size="sm" onClick={shut}><LockKeyhole className="size-4" aria-hidden /> {t("lock.now")}</Button>
        </div>
      </div>
      <div role="tabpanel" id={`admin-panel-${section}`} aria-labelledby={`admin-tab-${section}`} className="min-w-0">
        {section === "overview" && <Overview onOpen={setSection} />}
        {section === "jobs" && <Jobs />}
        {section === "payments" && <Payments />}
        {section === "bulk" && <BulkRuns />}
        {section === "teams" && <Teams />}
        {section === "people" && <People />}
        {section === "phones" && <Phones />}
        {section === "providers" && <Providers />}
        {section === "switches" && <Switches />}
        {section === "network" && <NetworkHealth />}
        {section === "security" && <Passkeys passkeys={gate.lock.passkeys} onChanged={fetchGate} />}
        {section === "audit" && <Audit />}
      </div>
    </div>
  );
}

function budget(job: AdminJob) {
  if (!job.budget_usdc) return "–";
  const amount = Number(job.budget_usdc);
  if (job.payment_rail === "fiat") return rupees(Math.round(amount * 100));
  return job.payment_rail === "usdc" ? `${amount} USDC` : String(amount);
}

function Jobs() {
  const t = useTranslations("admin.jobs");
  const { data, error, busy, refresh } = useAdmin(admin.jobs);
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <JobDetail jobId={open} onBack={() => { setOpen(null); refresh(); }} />;
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={4} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("job"), t("state"), t("budget"), t("created")]}>
          {data.map((j: AdminJob) => (
            <tr key={j.job_id}>
              <td className={cell}>
                <button type="button" className="font-mono text-ink underline underline-offset-4" onClick={() => setOpen(j.job_id)}>{short(j.job_id)}</button>
              </td>
              <td className={cell}>{j.state.toLowerCase()}</td>
              <td className={cx(cell, "tabular")}>{budget(j)}</td>
              <td className={cell}>{when(j.created_at)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

const CANCELLABLE = new Set(["OPEN", "ASSIGNED", "RUNNING", "RECOVERING"]);

function JobDetail({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const t = useTranslations("admin.jobs");
  const load = useCallback(() => admin.job(jobId), [jobId]);
  const { data, error, busy, refresh } = useAdmin<AdminJobDetail>(load);
  const { result, busy: changing, run } = useChange();
  const cancel = () =>
    run(async () => {
      const job = await admin.cancelJob(jobId);
      refresh();
      return t("cancelled", { state: job.state.toLowerCase() });
    });

  return (
    <Panel
      title={<span className="font-mono">{short(jobId)}</span>}
      subtitle={data ? t("detailLead", { state: data.job.state.toLowerCase() }) : undefined}
      actions={
        <>
          <Button size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden /> {t("back")}</Button>
          <RefreshButton busy={busy} onClick={refresh} />
        </>
      }
    >
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={4} />}
      {data && (
        <div className="space-y-6">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <Fact label={t("job")} value={jobId} mono />
            <Fact label={t("state")} value={data.job.state.toLowerCase()} />
            <Fact label={t("budget")} value={budget(data.job)} />
            <Fact label={t("attempt")} value={String(data.job.attempt ?? "–")} />
            <Fact label={t("deadline")} value={when(data.job.deadline)} />
            <Fact label={t("onchain")} value={data.job.onchain_id != null ? String(data.job.onchain_id) : "–"} />
          </dl>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("checkpoints", { count: data.checkpoints.length })}</h3>
            {data.checkpoints.length === 0 ? (
              <p className="text-sm text-ink-2">{t("noCheckpoints")}</p>
            ) : (
              <Table head={[t("step"), t("state"), t("size"), t("signer")]}>
                {data.checkpoints.map((c) => (
                  <tr key={c.checkpoint_id}>
                    <td className={cx(cell, "tabular")}>{c.logical_step}</td>
                    <td className={cell}>{c.state.toLowerCase()}</td>
                    <td className={cx(cell, "tabular")}>{c.size_bytes != null ? `${(c.size_bytes / 1048576).toFixed(1)} MiB` : "–"}</td>
                    <td className={cx(cell, "font-mono text-xs")}>{c.signer ? short(c.signer) : "–"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
          {CANCELLABLE.has(data.job.state) && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <ConfirmButton disabled={changing} onConfirm={cancel} confirmLabel={t("cancelConfirm")}>{t("cancel")}</ConfirmButton>
              <span className="text-sm text-ink-2">{t("cancelLead")}</span>
            </div>
          )}
          <ResultLine result={result} />
        </div>
      )}
    </Panel>
  );
}

function Payments() {
  const t = useTranslations("admin.payments");
  const orders = useAdmin(admin.orders);
  const settlements = useAdmin(admin.settlements);
  const { result, busy: changing, run } = useChange();
  const refund = (order: AdminOrder) =>
    run(async () => {
      const done = await admin.refund(order.order_id);
      orders.refresh();
      return t("refunded", { amount: rupees(done.amount_paise) });
    });

  return (
    <div className="space-y-6">
      <Panel title={t("ordersTitle")} subtitle={t("ordersLead")} actions={<RefreshButton busy={orders.busy} onClick={orders.refresh} />}>
        <ResultLine result={result} className="mb-4" />
        {orders.error && <ErrorState title={t("loadFailed")} detail={orders.error} onRetry={orders.refresh} />}
        {!orders.error && !orders.data && <SkeletonLines lines={3} />}
        {orders.data && orders.data.length === 0 && <EmptyState title={t("noOrders")} />}
        {orders.data && orders.data.length > 0 && (
          <Table head={[t("team"), t("amount"), t("status"), t("job"), t("created"), ""]}>
            {orders.data.map((o) => (
              <tr key={o.order_id}>
                <td className={cell}>{o.team ?? short(o.org_id)}</td>
                <td className={cx(cell, "tabular")}>{rupees(o.amount_paise)}</td>
                <td className={cell}>{o.status.toLowerCase()}</td>
                <td className={cx(cell, "font-mono text-xs")}>{o.job_id ? short(o.job_id) : "–"}</td>
                <td className={cell}>{when(o.created_at)}</td>
                <td className={cx(cell, "text-right")}>
                  {o.status === "HELD" && (
                    <ConfirmButton size="sm" disabled={changing} onConfirm={() => refund(o)} confirmLabel={t("refundConfirm", { amount: rupees(o.amount_paise) })}>
                      {t("refund")}
                    </ConfirmButton>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Panel title={t("settlementsTitle")} subtitle={t("settlementsLead")} actions={<RefreshButton busy={settlements.busy} onClick={settlements.refresh} />}>
        {settlements.error && <ErrorState title={t("loadFailed")} detail={settlements.error} onRetry={settlements.refresh} />}
        {!settlements.error && !settlements.data && <SkeletonLines lines={3} />}
        {settlements.data && settlements.data.length === 0 && <EmptyState title={t("noSettlements")} />}
        {settlements.data && settlements.data.length > 0 && (
          <Table head={[t("job"), t("status"), t("verdict"), t("created")]}>
            {settlements.data.map((s: AdminSettlement) => (
              <tr key={s.job_id}>
                <td className={cx(cell, "font-mono text-xs")}>{short(s.job_id)}</td>
                <td className={cell}>{s.status.toLowerCase()}</td>
                <td className={cell}>{s.verdict ?? "–"}</td>
                <td className={cell}>{when(s.created_at)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}

function Providers() {
  const t = useTranslations("admin.providers");
  const { data, error, busy, refresh } = useAdmin(admin.providers);
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={3} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("name"), t("status"), t("gpu"), t("price"), t("wallet")]}>
          {data.map((p: AdminProvider) => (
            <tr key={p.provider_id}>
              <td className={cell}>{p.name}</td>
              <td className={cell}>{p.status}</td>
              <td className={cell}>{p.gpu_model ? `${p.gpu_model}${p.gpu_vram_mib ? ` · ${Math.round(p.gpu_vram_mib / 1024)} GB` : ""}` : "–"}</td>
              <td className={cx(cell, "tabular")}>{p.price_per_step ?? "–"}</td>
              <td className={cx(cell, "font-mono text-xs")}>{short(p.wallet_address)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

function Audit() {
  const t = useTranslations("admin.audit");
  const { data, error, busy, refresh } = useAdmin(admin.audit);
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={refresh} />}>
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={3} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("when"), t("who"), t("action"), t("target"), t("outcome")]}>
          {data.map((a: AdminAction) => (
            <tr key={a.id}>
              <td className={cell}>{when(a.at)}</td>
              <td className={cell}>{a.email}</td>
              <td className={cell}>{a.action}</td>
              <td className={cx(cell, "font-mono text-xs")}>{short(a.target)}</td>
              <td className={cell}>{a.outcome}</td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}
