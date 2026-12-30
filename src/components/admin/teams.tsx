"use client";

import { useCallback, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { cell, RefreshButton, ResultLine, Table, useAdmin, useChange, when } from "@/components/admin/admin-ui";
import { admin, type AdminTeam } from "@/lib/platform/admin";

/* Teams: who has the assistant, who is in a team, its keys, and pausing it. */

export function Teams() {
  const t = useTranslations("admin.teams");
  const { data, error, busy, refresh } = useAdmin(admin.teams);
  const assistant = useAdmin(admin.assistantTeams);
  const { result, busy: changing, run } = useChange();
  const [open, setOpen] = useState<string | null>(null);

  const switchAssistant = (team: AdminTeam, enabled: boolean) =>
    run(async () => {
      try {
        const done = await admin.switchAssistant(team.org_id, enabled);
        return t(done.enabled ? "assistantNowOn" : "assistantNowOff", { team: team.name });
      } finally {
        assistant.refresh();
      }
    });

  if (open) return <Team orgId={open} onBack={() => { setOpen(null); refresh(); }} />;
  return (
    <Panel title={t("title")} subtitle={t("lead")} actions={<RefreshButton busy={busy} onClick={() => { refresh(); assistant.refresh(); }} />}>
      <ResultLine result={result} className="mb-4" />
      {assistant.error && <p role="alert" className="mb-4 text-sm text-critical">{t("assistantFailed")}</p>}
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={3} />}
      {data && data.length === 0 && <EmptyState title={t("empty")} />}
      {data && data.length > 0 && (
        <Table head={[t("name"), t("members"), t("keys"), t("created"), t("assistant")]}>
          {data.map((team) => (
            <tr key={team.org_id}>
              <td className={cell}>
                <button type="button" className="text-left text-ink underline underline-offset-4" onClick={() => setOpen(team.org_id)}>{team.name}</button>
                {team.paused && <span className="block text-xs font-semibold text-critical">{t("paused")}</span>}
              </td>
              <td className={cx(cell, "tabular")}>{team.members}</td>
              <td className={cx(cell, "tabular")}>{team.active_keys}</td>
              <td className={cell}>{when(team.created_at)}</td>
              <td className={cell}>
                <AssistantSwitch
                  team={team.name}
                  enabled={assistant.data?.find((a) => a.org_id === team.org_id)?.enabled}
                  disabled={changing || assistant.busy}
                  onSwitch={(enabled) => void switchAssistant(team, enabled)}
                />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

/** Shows nothing to press until the server has said whether it's on, so a press can't undo a state nobody saw. */
function AssistantSwitch({ team, enabled, disabled, onSwitch }: { team: string; enabled: boolean | undefined; disabled: boolean; onSwitch: (enabled: boolean) => void }) {
  const t = useTranslations("admin.teams");
  if (enabled === undefined) return <>–</>;
  return (
    <span className="flex items-center gap-3">
      <span>{enabled ? t("on") : t("off")}</span>
      <Button size="sm" disabled={disabled} aria-label={t(enabled ? "turnOffFor" : "turnOnFor", { team })} onClick={() => onSwitch(!enabled)}>
        {enabled ? t("turnOff") : t("turnOn")}
      </Button>
    </span>
  );
}

function Team({ orgId, onBack }: { orgId: string; onBack: () => void }) {
  const t = useTranslations("admin.teams");
  const load = useCallback(() => admin.team(orgId), [orgId]);
  const { data, error, busy, refresh } = useAdmin(load);
  const { result, busy: changing, run } = useChange();
  const pause = (paused: boolean) =>
    run(async () => {
      await admin.pauseTeam(orgId, paused);
      refresh();
      return t(paused ? "nowPaused" : "nowRunning");
    });
  const revoke = (keyId: string, name: string) =>
    run(async () => {
      await admin.revokeKey(orgId, keyId);
      refresh();
      return t("keyRevoked", { name });
    });
  return (
    <Panel
      title={data?.name ?? t("title")}
      subtitle={data?.paused ? t("pausedLead") : undefined}
      actions={<><Button size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden /> {t("back")}</Button><RefreshButton busy={busy} onClick={refresh} /></>}
    >
      <ResultLine result={result} className="mb-4" />
      {error && <ErrorState title={t("loadFailed")} detail={error} onRetry={refresh} />}
      {!error && !data && <SkeletonLines lines={4} />}
      {data && (
        <div className="space-y-8">
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("membersTitle")}</h3>
            <Table head={[t("email"), t("role"), t("status")]}>
              {data.members.map((m) => (
                <tr key={m.user_id}><td className={cell}>{m.email ?? "–"}</td><td className={cell}>{m.role}</td><td className={cell}>{m.status}</td></tr>
              ))}
            </Table>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("keysTitle")}</h3>
            {data.api_keys.length === 0 && <p className="text-sm text-ink-2">{t("noKeys")}</p>}
            {data.api_keys.length > 0 && (
              <Table head={[t("name"), t("key"), t("lastUsed"), ""]}>
                {data.api_keys.map((k) => (
                  <tr key={k.key_id}>
                    <td className={cell}>{k.name}</td>
                    <td className={cx(cell, "font-mono text-xs")}>{k.prefix}…</td>
                    <td className={cell}>{when(k.last_used_at)}</td>
                    <td className={cx(cell, "text-right")}>
                      <ConfirmButton size="sm" disabled={changing} onConfirm={() => revoke(k.key_id, k.name)} confirmLabel={t("revokeConfirm")}>{t("revoke")}</ConfirmButton>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </section>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            {data.paused ? (
              <Button disabled={changing} onClick={() => pause(false)}>{t("resume")}</Button>
            ) : (
              <ConfirmButton disabled={changing} onConfirm={() => pause(true)} confirmLabel={t("pauseConfirm")}>{t("pause")}</ConfirmButton>
            )}
            <span className="text-sm text-ink-2">{t("pauseLead")}</span>
          </div>
        </div>
      )}
    </Panel>
  );
}
