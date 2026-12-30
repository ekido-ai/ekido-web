"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { buttonStyles } from "@/components/ui/button-styles";
import { platform } from "@/lib/platform/api";
import { invoiceUrl } from "@/lib/platform/train";

/**
 * The GST invoice of a job that was paid for good. Not offered while the money is only held: asking for an invoice gives it a number,
 * and a job that is refunded afterwards must not have one.
 */
export function InvoiceLink({ orderId }: { orderId: string }) {
  const t = useTranslations("job");
  const [orgId, setOrgId] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    platform.me().then(
      (me) => alive && setOrgId(me.orgs[0]?.org_id ?? null),
      () => undefined, // No link then. The payment line above still says what was paid.
    );
    return () => {
      alive = false;
    };
  }, []);
  if (!orgId) return null;
  return <a href={invoiceUrl(orgId, orderId)} className={buttonStyles("secondary", "sm")}>{t("invoice")}</a>;
}
