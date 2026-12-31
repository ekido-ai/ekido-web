"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";
import { fetchPlansVisible } from "@/lib/platform/plans";

/** True only after the Platform confirms `plans_visible: true`; defaults to false. */
export function usePlansVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    void fetchPlansVisible().then((value) => {
      if (active) setVisible(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return visible;
}

export function PlansLink({ className, onClick }: { className?: string; onClick?: () => void }) {
  const t = useTranslations("plans");
  const visible = usePlansVisible();
  if (!visible) return null;
  return (
    <Link href="/plans" onClick={onClick} className={className}>
      {t("linkLabel")}
    </Link>
  );
}

export function PlansPricingCallout() {
  const t = useTranslations("plans");
  const visible = usePlansVisible();
  if (!visible) return null;
  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface-2 px-5 py-4">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{t("pricingCalloutTitle")}</p>
        <p className="text-sm text-ink-2">{t("pricingCalloutLead")}</p>
      </div>
      <Link
        href="/plans"
        className={cx("press inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-2 text-sm font-semibold text-action-ink hover:bg-action-hover")}
      >
        {t("pricingCalloutCta")} <ArrowUpRight className="nudge size-4" aria-hidden />
      </Link>
    </div>
  );
}
