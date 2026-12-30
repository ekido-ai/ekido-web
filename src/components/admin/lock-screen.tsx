"use client";

import { useState } from "react";
import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { cell, ResultLine, Table, useChange, when } from "@/components/admin/admin-ui";
import { lock, type AdminLock, type AdminPasskey } from "@/lib/platform/admin";
import { PasskeyCancelled, passkeysWork } from "@/lib/platform/passkey";

/*
 * The door of the admin area. Signed in is not enough: a passkey opens it, and the first passkey needs a setup code that only
 * the server can make. The rules live in the Platform (admin_lock.py); this only shows them.
 */

const field = "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink";

export function LockScreen({ lock: door, onOpen }: { lock: AdminLock; onOpen: () => void }) {
  const t = useTranslations("admin.lock");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // With every passkey lost, a new setup code from the server is the way in (RUNBOOK, "The admin area").
  const [lost, setLost] = useState(false);
  const isNew = door.state === "new" || lost;

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await (isNew ? lock.setUp(code.trim(), name.trim()) : lock.open());
      onOpen();
    } catch (e) {
      setError(e instanceof PasskeyCancelled ? t("cancelled") : (e as Error).message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={go} className="panel mx-auto max-w-md space-y-6 rounded-2xl border border-line p-8">
      <span className="grid size-12 place-items-center rounded-xl bg-ink text-surface">
        {isNew ? <KeyRound className="size-6" aria-hidden /> : <Fingerprint className="size-6" aria-hidden />}
      </span>
      <div>
        <h2 className="text-xl font-bold text-ink">{t(isNew ? "newTitle" : "shutTitle")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">{t(isNew ? "newLead" : "shutLead")}</p>
        <p className="mt-2 text-sm text-ink-2 [overflow-wrap:anywhere]">{door.email}</p>
      </div>
      {isNew && (
        <div className="space-y-4">
          <label className="block space-y-1.5 text-sm font-medium text-ink">
            {t("setupCode")}
            <input className={`${field} font-mono uppercase`} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} maxLength={40} required />
          </label>
          <label className="block space-y-1.5 text-sm font-medium text-ink">
            {t("passkeyName")}
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("passkeyNameHint")} maxLength={60} />
          </label>
        </div>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy || !passkeysWork()}>
        {t(busy ? "waiting" : isNew ? "add" : "open")}
      </Button>
      {door.state !== "new" && (
        <button type="button" className="text-sm font-medium text-ink underline underline-offset-4" onClick={() => { setLost(!lost); setError(null); }}>
          {t(lost ? "haveIt" : "lost")}
        </button>
      )}
      {!passkeysWork() && <p className="text-sm text-critical">{t("unsupported")}</p>}
      {error && <p role="alert" className="text-sm text-critical">{error}</p>}
    </form>
  );
}

export function Passkeys({ passkeys, onChanged }: { passkeys: AdminPasskey[]; onChanged: () => void }) {
  const t = useTranslations("admin.lock");
  const { result, busy, run } = useChange();
  const [name, setName] = useState("");
  const add = () =>
    run(async () => {
      const made = await lock.addAnother(name.trim());
      setName("");
      onChanged();
      return t("added", { name: made.name });
    });
  const remove = (key: AdminPasskey) =>
    run(async () => {
      await lock.remove(key.id);
      onChanged();
      return t("removed", { name: key.name });
    });
  return (
    <div className="space-y-6">
      <Panel title={t("passkeysTitle")} subtitle={t("passkeysLead")}>
        <ResultLine result={result} className="mb-4" />
        <Table head={[t("name"), t("addedOn"), t("lastUsed"), ""]}>
          {passkeys.map((key) => (
            <tr key={key.id}>
              <td className={cell}>{key.name}</td>
              <td className={cell}>{when(key.created_at)}</td>
              <td className={cell}>{when(key.last_used_at)}</td>
              <td className={`${cell} text-right`}>
                {passkeys.length > 1 && (
                  <ConfirmButton size="sm" disabled={busy} onConfirm={() => remove(key)} confirmLabel={t("removeConfirm", { name: key.name })}>{t("remove")}</ConfirmButton>
                )}
              </td>
            </tr>
          ))}
        </Table>
        {passkeys.length === 1 && <p className="mt-4 text-sm text-ink-2">{t("onlyOne")}</p>}
        <div className="mt-6 flex flex-wrap items-end gap-3 border-t border-line pt-6">
          <label className="block space-y-1.5 text-sm font-medium text-ink">
            {t("passkeyName")}
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("passkeyNameHint")} maxLength={60} />
          </label>
          <Button disabled={busy} onClick={add}>{t("addAnother")}</Button>
        </div>
      </Panel>
      <Panel title={t("rulesTitle")}>
        <ul className="space-y-3 text-sm text-ink-2">
          {(t.raw("rules") as string[]).map((rule) => (
            <li key={rule} className="flex gap-2.5"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> {rule}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
