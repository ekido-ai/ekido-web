"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, EyeOff, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { lock } from "@/lib/platform/admin";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { formatInr, plansApi, safeCheckoutUrl, type PaidPlanId, type PlanItem, type PlansCatalogue, type TeamPlanStatus } from "@/lib/platform/plans";

type Gate =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error"; message: string }
  | { kind: "ready"; catalogue: PlansCatalogue; isAdmin: boolean; me: Me | null };

export function PlansView() {
  const t = useTranslations("plans");
  const auth = useTranslations("auth");
  const [gate, setGate] = useState<Gate>({ kind: "loading" });
  const [orgId, setOrgId] = useState<string>("");
  const [status, setStatus] = useState<TeamPlanStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; checkoutUrl?: string | null } | null>(null);

  const loadGate = useCallback(() => {
    plansApi
      .catalogue()
      .then(async (catalogue) => {
        let me: Me | null = null;
        try {
          me = await platform.me();
        } catch (err) {
          if (!(err instanceof PlatformError && err.status === 401)) {
            me = null;
          }
        }
        let isAdmin = false;
        if (!catalogue.plans_visible) {
          if (!me) {
            setGate({ kind: "not-found" });
            return;
          }
          try {
            await lock.state();
            isAdmin = true;
          } catch {
            setGate({ kind: "not-found" });
            return;
          }
        }
        if (me?.orgs[0]) {
          setOrgId((current) => current || me!.orgs[0].org_id);
        }
        setGate({ kind: "ready", catalogue, isAdmin, me });
      })
      .catch((err) => {
        setGate({ kind: "error", message: (err as Error).message });
      });
  }, []);

  useEffect(loadGate, [loadGate]);

  const loadStatus = useCallback((targetOrg: string) => {
    if (!targetOrg) return;
    setStatusBusy(true);
    plansApi
      .status(targetOrg)
      .then((next) => setStatus(next))
      .catch((err) => {
        setNotice({ ok: false, text: (err as Error).message });
      })
      .finally(() => setStatusBusy(false));
  }, []);

  useEffect(() => {
    if (gate.kind !== "ready" || !orgId) return;
    let active = true;
    plansApi
      .status(orgId)
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch((err) => {
        if (active) setNotice({ ok: false, text: (err as Error).message });
      })
      .finally(() => {
        if (active) setStatusBusy(false);
      });
    return () => {
      active = false;
    };
  }, [gate.kind, orgId]);

  if (gate.kind === "loading") {
    return (
      <Panel>
        <SkeletonLines lines={6} />
      </Panel>
    );
  }
  if (gate.kind === "error") {
    return (
      <ErrorState
        title={t("loadFailed")}
        detail={gate.message}
        onRetry={() => {
          setGate({ kind: "loading" });
          loadGate();
        }}
      />
    );
  }
  if (gate.kind === "not-found") {
    return (
      <EmptyState title={t("notFoundTitle")}>
        <p>{t("notFoundLead")}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Link href="/pricing" className={buttonStyles("primary", "sm")}>{t("notFoundPricing")}</Link>
          <Link href="/" className={buttonStyles("secondary", "sm")}>{t("notFoundHome")}</Link>
        </div>
      </EmptyState>
    );
  }

  const { catalogue, isAdmin, me } = gate;
  const org = me?.orgs.find((o) => o.org_id === orgId) ?? me?.orgs[0] ?? null;
  const canManage = org !== null && (org.role === "owner" || org.role === "admin");
  const effectivePlan = status?.plan ?? "free";
  const hasActivePaid = status?.subscription_status === "ACTIVE";
  const hasPendingPaid = status?.subscription_status === "PENDING" || status?.subscription_status === "PAST_DUE";

  async function choosePlan(planId: PaidPlanId) {
    if (!org) return;
    setActing(planId);
    setNotice(null);
    try {
      if (hasActivePaid) {
        const next = await plansApi.change(org.org_id, planId);
        setStatus(next);
        setNotice({ ok: true, text: t("changedNotice", { plan: t(`planName.${planId}`) }) });
      } else {
        const reply = await plansApi.subscribe(org.org_id, planId);
        const safeUrl = safeCheckoutUrl(reply.checkout_url);
        setNotice({
          ok: true,
          text: t("startedNotice", { plan: t(`planName.${planId}`) }),
          checkoutUrl: safeUrl,
        });
        loadStatus(org.org_id);
      }
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setActing(null);
    }
  }

  async function cancelPlan() {
    if (!org) return;
    setActing("cancel");
    setNotice(null);
    try {
      const next = await plansApi.cancel(org.org_id);
      setStatus(next);
      setNotice({ ok: true, text: t("cancelledNotice") });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setActing(null);
    }
  }

  const formatDate = (iso: string | null) =>
    iso ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z").toLocaleDateString("en-IN", { dateStyle: "medium" }) : null;

  return (
    <div className="space-y-8">
      {!catalogue.plans_visible && isAdmin && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-line-strong bg-accent-soft px-5 py-3.5 text-sm text-ink">
          <EyeOff className="size-4 shrink-0 text-accent-text" aria-hidden />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{t("hiddenBannerTitle")}</span>
            <span className="ml-2 text-ink-2">{t("hiddenBannerLead")}</span>
          </div>
          <Link href="/admin" className="font-semibold text-accent-text underline underline-offset-4">
            {t("hiddenBannerLink")}
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="kicker">{t("kicker")}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{t("title")}</h1>
          <p className="mt-2 text-ink-2">{t("lead")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {catalogue.prices_provisional && (
            <span className="inline-flex items-center rounded-full border border-line-strong bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-text">
              {t("testPricesLabel")}
            </span>
          )}
          {org && (
            <Button size="sm" onClick={() => loadStatus(org.org_id)} disabled={statusBusy}>
              <RefreshCw className={cx("size-4", statusBusy && "animate-spin")} aria-hidden /> {t("refresh")}
            </Button>
          )}
        </div>
      </div>

      <p className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">
        {t("gstNote")}
        {catalogue.prices_provisional ? ` ${t("testPricesNote")}` : ""}
      </p>

      {me && me.orgs.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label htmlFor="plans-org" className="font-medium text-ink">{t("teamLabel")}</label>
          <select
            id="plans-org"
            value={org?.org_id ?? ""}
            onChange={(e) => {
              setNotice(null);
              setStatusBusy(true);
              setOrgId(e.target.value);
            }}
            className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-ink"
          >
            {me.orgs.map((item) => (
              <option key={item.org_id} value={item.org_id}>{item.name}</option>
            ))}
          </select>
        </div>
      )}

      {me && org && status && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface px-5 py-4 text-sm">
          <div className="space-y-1">
            <p className="text-ink">
              <span className="text-ink-2">{t("currentPlanLabel")} </span>
              <span className="font-semibold">{t(`planName.${effectivePlan}`)}</span>
              {status.subscription_status && status.subscription_status !== "ACTIVE" && (
                <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-ink-2">
                  {t(`subStatus.${status.subscription_status}`)}
                </span>
              )}
            </p>
            {status.period_end && (
              <p className="text-ink-2">
                {t(status.cancel_at_period_end ? "endsOn" : "renewsOn", { date: formatDate(status.period_end) ?? status.period_end })}
              </p>
            )}
            {!canManage && <p className="text-ink-2">{t("ownerOnlyNote")}</p>}
          </div>
          {canManage && hasActivePaid && !status.cancel_at_period_end && (
            <ConfirmButton size="sm" disabled={acting !== null} onConfirm={() => void cancelPlan()} confirmLabel={t("cancelConfirm")}>
              {t("cancelButton")}
            </ConfirmButton>
          )}
        </div>
      )}

      {!me && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-4 text-sm">
          <p className="text-ink-2">{t("signInLead")}</p>
          <Link href="/login?next=/plans" className={buttonStyles("primary", "sm")}>{auth("headerSignIn")}</Link>
        </div>
      )}

      {me && !org && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-4 text-sm">
          <p className="text-ink-2">{t("createTeamLead")}</p>
          <Link href="/settings" className={buttonStyles("primary", "sm")}>{t("createTeamCta")}</Link>
        </div>
      )}

      {notice && (
        <div
          role={notice.ok ? "status" : "alert"}
          className={cx(
            "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            notice.ok ? "border-line-strong bg-surface-2 text-ink" : "border-critical/40 bg-danger-soft text-danger-ink",
          )}
        >
          <span>{notice.text}</span>
          {notice.checkoutUrl && (
            <a href={notice.checkoutUrl} target="_blank" rel="noopener noreferrer" className={buttonStyles("primary", "sm")}>
              {t("openCheckout")} <ArrowUpRight className="size-4" aria-hidden />
            </a>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {catalogue.plans.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            isCurrent={Boolean(me && org && effectivePlan === plan.id)}
            featured={plan.id === "starter"}
            pricesProvisional={catalogue.prices_provisional}
            canManage={canManage}
            hasActivePaid={hasActivePaid}
            hasPendingPaid={hasPendingPaid}
            acting={acting !== null}
            signedIn={Boolean(me && org)}
            onChoose={(planId) => void choosePlan(planId)}
          />
        ))}
      </div>

      <Panel title={t("perJobTitle")} subtitle={t("perJobLead")}>
        <div className="-mx-6 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="border-b border-line text-ink-2">
              <tr>
                <th scope="col" className="px-6 py-2 font-medium">{t("tierCol")}</th>
                <th scope="col" className="px-6 py-2 font-medium">{t("beforeGstCol")}</th>
                <th scope="col" className="px-6 py-2 font-medium">{t("gstCol")}</th>
                <th scope="col" className="px-6 py-2 font-medium">{t("totalCol")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {catalogue.job_tiers.map((tier) => (
                <tr key={tier.tier}>
                  <td className="px-6 py-3 font-medium text-ink">{t(`tier.${tier.tier}`)}</td>
                  <td className="tabular px-6 py-3 text-ink-2">{formatInr(tier.taxable_paise)}</td>
                  <td className="tabular px-6 py-3 text-ink-2">{formatInr(tier.gst_paise)}</td>
                  <td className="tabular px-6 py-3 font-semibold text-ink">{formatInr(tier.total_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function PlanCard({
  plan,
  isCurrent,
  featured,
  pricesProvisional,
  canManage,
  hasActivePaid,
  hasPendingPaid,
  acting,
  signedIn,
  onChoose,
}: {
  plan: PlanItem;
  isCurrent: boolean;
  featured: boolean;
  pricesProvisional: boolean;
  canManage: boolean;
  hasActivePaid: boolean;
  hasPendingPaid: boolean;
  acting: boolean;
  signedIn: boolean;
  onChoose: (planId: PaidPlanId) => void;
}) {
  const t = useTranslations("plans");
  const isPaid = plan.id !== "free";
  const tiersText = plan.tiers.map((tier) => t(`tierShort.${tier}`)).join(", ");
  const points = [
    t(plan.jobs_scope === "lifetime" ? "include.jobsLifetime" : "include.jobsPeriod", { count: plan.jobs_included }),
    t(plan.requests_scope === "month" ? "include.requestsMonth" : "include.requestsPeriod", {
      count: plan.requests_included.toLocaleString("en-IN"),
    }),
    t("include.tiers", { tiers: tiersText }),
    t("include.seats", { count: plan.seats }),
    t(plan.priority ? "include.priorityYes" : "include.priorityNo"),
    t("include.payPerJob"),
  ];

  const actionLabel = () => {
    if (!isPaid) return t("includedFree");
    if (isCurrent) return t("currentBadge");
    if (hasActivePaid) {
      return plan.id === "business" ? t("upgradeTo", { plan: t(`planName.${plan.id}`) }) : t("switchTo", { plan: t(`planName.${plan.id}`) });
    }
    return t("choosePlan", { plan: t(`planName.${plan.id}`) });
  };

  return (
    <section
      aria-label={t(`planName.${plan.id}`)}
      className={cx("relative flex flex-col overflow-hidden rounded-3xl p-7", featured ? "theme-dark device" : "artifact")}
    >
      {featured && <span aria-hidden className="edge-strip absolute inset-x-0 top-0 h-1.5 bg-accent" />}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-ink">{t(`planName.${plan.id}`)}</h2>
          <p className="mt-1 text-sm text-muted">{t(`planTagline.${plan.id}`)}</p>
        </div>
        {isCurrent && (
          <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent-text">
            {t("currentBadge")}
          </span>
        )}
      </div>

      <div className="mt-5">
        <p className="flex flex-wrap items-baseline gap-1.5">
          <span className="figure font-serif text-4xl text-ink">{formatInr(plan.monthly_price_paise)}</span>
          {isPaid && <span className="text-sm text-muted">{t("perMonth")}</span>}
        </p>
        {isPaid ? (
          <p className="mt-1 text-sm text-muted">
            {t("withGst", { total: formatInr(plan.monthly_total_paise) })}
            {pricesProvisional ? ` · ${t("testPriceShort")}` : ""}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted">{t("freeForever")}</p>
        )}
      </div>

      <ul className="mb-8 mt-6 space-y-2.5 text-[15px] text-ink-2">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto">
        {isPaid && canManage && !isCurrent && !hasPendingPaid && (
          <button
            type="button"
            disabled={acting}
            onClick={() => onChoose(plan.id as PaidPlanId)}
            className={cx(
              "press inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold disabled:opacity-50",
              featured ? "bg-accent text-accent-ink" : "bg-action text-action-ink hover:bg-action-hover",
            )}
          >
            {actionLabel()}
          </button>
        )}
        {isPaid && canManage && !isCurrent && hasPendingPaid && (
          <p className="rounded-full border border-line px-4 py-2.5 text-center text-sm text-muted">{t("finishPending")}</p>
        )}
        {isPaid && !signedIn && (
          <Link
            href="/login?next=/plans"
            className={cx(
              "press inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold",
              featured ? "bg-accent text-accent-ink" : "border border-line text-ink hover:bg-surface-2",
            )}
          >
            {t("signInToChoose")}
          </Link>
        )}
        {(!isPaid || isCurrent || (signedIn && !canManage)) && (
          <p className="rounded-full border border-line px-4 py-2.5 text-center text-sm font-medium text-muted">
            {isCurrent ? t("currentBadge") : isPaid ? t("ownerOnlyShort") : t("includedFree")}
          </p>
        )}
      </div>
    </section>
  );
}
