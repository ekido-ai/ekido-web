"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Laptop, RefreshCw, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, ConfirmButton } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { EmptyState, ErrorState, SkeletonLines } from "@/components/ui/states";
import { StatusPill, type Tone } from "@/components/ui/status";
import { rememberReturn } from "@/lib/auth-return";
import { BASE_SEPOLIA } from "@/lib/chain/read";
import { hasAccountHint } from "@/lib/platform/account-hint";
import { PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";
import { earned, myDevices, type DeviceState, type MyDevice, type MyDevices as Mine } from "@/lib/platform/my-devices";

const TONE: Record<DeviceState, Tone> = { online: "good", offline: "idle", blocked: "critical", unknown: "neutral" };

type Load = { kind: "loading" } | { kind: "signed-out" } | { kind: "error"; detail: string } | { kind: "ready"; mine: Mine };

/** Every phone and computer a person earns with, and one total. */
export function MyDevices() {
  const t = useTranslations("myDevices");
  const te = useTranslations("errors");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!hasAccountHint()) return setLoad({ kind: "signed-out" });
    try {
      setLoad({ kind: "ready", mine: await myDevices.list() });
    } catch (error) {
      setLoad(error instanceof PlatformError && error.status === 401 ? { kind: "signed-out" } : { kind: "error", detail: explainError(error, te) });
    }
  }, [te]);
  useEffect(() => {
    void Promise.resolve().then(fetchAll);
  }, [fetchAll]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      await fetchAll();
    } catch (error) {
      setLoad({ kind: "error", detail: explainError(error, te) });
    }
    setBusy(false);
  };

  if (load.kind === "loading") return <Panel><SkeletonLines lines={5} /></Panel>;
  if (load.kind === "error") return <ErrorState title={t("loadFailed")} detail={load.detail} onRetry={() => void act(async () => {})} />;
  if (load.kind === "signed-out")
    return (
      <Panel title={t("signInTitle")} subtitle={t("signInLead")}>
        <Link href="/login" onClick={() => rememberReturn("/my-devices")} className={buttonStyles("primary", "md")}>{t("signIn")}</Link>
      </Panel>
    );

  const { mine } = load;
  if (mine.devices.length === 0)
    return (
      <EmptyState title={t("emptyTitle")}>
        <p>{t("emptyLead")}</p>
        <Link href="/provide" className={buttonStyles("primary", "md")}>{t("startEarning")}</Link>
      </EmptyState>
    );
  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <dl className="flex flex-wrap gap-x-12 gap-y-4">
            <Sum label={t("today")} value={earned(mine.today_milli_paise)} />
            <Sum label={t("total")} value={earned(mine.total_milli_paise)} />
          </dl>
          <Button size="sm" disabled={busy} onClick={() => void act(async () => {})}>
            <RefreshCw className="size-4" aria-hidden /> {t("refresh")}
          </Button>
        </div>
        <p className="mt-4 text-sm text-ink-2">{t("testMoney")}</p>
        {!mine.complete && <p role="status" className="mt-2 text-sm text-warning">{t("incomplete")}</p>}
      </Panel>
      <ul className="space-y-4">
        {mine.devices.map((device) => (
          <li key={device.id}><Device device={device} busy={busy} onRemove={() => void act(() => myDevices.remove(device.id))} /></li>
        ))}
      </ul>
    </div>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-ink">{value}</dd>
    </div>
  );
}

function Device({ device, busy, onRemove }: { device: MyDevice; busy: boolean; onRemove: () => void }) {
  const t = useTranslations("myDevices");
  const Icon = device.platform === "android" ? Smartphone : Laptop;
  const proven = device.proofs.filter((p) => p.tx_hash);
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 gap-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink"><Icon className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="font-semibold text-ink [overflow-wrap:anywhere]">{device.name ?? t(device.kind === "pieces" ? "aDevice" : "aComputer")}</h2>
            <p className="mt-0.5 text-sm text-ink-2">{t(`does.${device.kind}`)}</p>
          </div>
        </div>
        <StatusPill tone={TONE[device.state]}>{t(`state.${device.state}`)}</StatusPill>
      </div>
      {device.total_milli_paise !== null && (
        <p className="mt-4 text-sm text-ink-2">
          {t.rich(`line.${device.kind}`, {
            today: earned(device.today_milli_paise ?? 0),
            total: earned(device.total_milli_paise),
            count: device.done ?? 0,
            b: (c) => <strong className="tabular-nums text-ink">{c}</strong>,
          })}
        </p>
      )}
      {proven.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {proven.map((p) => (
            <li key={p.job_id}>
              <a href={`${BASE_SEPOLIA.explorer}/tx/${encodeURIComponent(p.tx_hash!)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-ink underline underline-offset-4">
                {t("proof", { amount: earned(p.earned_paise * 1000) })} <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4"><ConfirmButton size="sm" disabled={busy} confirmLabel={t("removeConfirm")} onConfirm={onRemove}>{t("remove")}</ConfirmButton></div>
    </Panel>
  );
}
