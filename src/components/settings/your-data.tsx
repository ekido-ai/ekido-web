"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { dataExportUrl, platform, PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";

/** Refusals whose own sentence says what to do first. Nothing has been deleted when one of these comes back. */
const SAYS_WHAT_TO_DO = new Set(["OWNER_OF_SHARED_TEAM", "JOB_RUNNING", "JOB_CHECK_UNAVAILABLE"]);

/** Ticket C17: a copy of everything we hold about the signed-in person, and deleting the account for good. */
export function YourData({ email, onDeleted }: { email: string; onDeleted: (receipt?: string) => void }) {
  const t = useTranslations("settings.data");
  const te = useTranslations("errors");
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const same = email !== "" && typed.trim().toLowerCase() === email.toLowerCase();

  function close() {
    setAsking(false);
    setTyped("");
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!same || busy) return;
    setBusy(true);
    setError(null);
    try {
      const done = await platform.deleteAccount();
      onDeleted(typeof done.receipt === "string" && done.receipt.trim() ? done.receipt : undefined);
    } catch (e) {
      setError(e instanceof PlatformError && SAYS_WHAT_TO_DO.has(e.code) ? e.message : explainError(e, te));
      setBusy(false);
    }
  }

  return (
    <Panel title={t("title")} subtitle={t("lead")}>
      <div className="space-y-6">
        <div className="space-y-3">
          <p className="text-sm text-ink-2">{t("copyLead")}</p>
          <a href={dataExportUrl()} className={buttonStyles("secondary", "md")}>
            <Download className="size-4" aria-hidden /> {t("copy")}
          </a>
        </div>
        <div className="space-y-3 border-t border-line pt-5">
          <h3 className="text-sm font-semibold text-ink">{t("deleteTitle")}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>{t("goesNow")}</li>
            <li>{t("goesLater")}</li>
            <li>{t("stays")}</li>
          </ul>
          {asking ? (
            <form onSubmit={submit} className="space-y-3">
              <Field label={t("typeEmail", { email })} type="email" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
              {error && <p role="alert" className="text-sm text-critical">{error}</p>}
              <div className="flex flex-wrap gap-3">
                <Button type="submit" variant="dangerSolid" disabled={!same || busy}>{busy ? t("deleting") : t("deleteForGood")}</Button>
                <Button onClick={close} disabled={busy}>{t("keep")}</Button>
              </div>
            </form>
          ) : (
            <Button variant="danger" onClick={() => setAsking(true)}>{t("delete")}</Button>
          )}
        </div>
      </div>
    </Panel>
  );
}
