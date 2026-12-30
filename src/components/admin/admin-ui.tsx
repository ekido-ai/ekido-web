"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { PasskeyCancelled } from "@/lib/platform/passkey";

/* The pieces every admin section is made of. */

export const when = (iso: string | null | undefined) => (iso ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z").toLocaleString() : "–");
export const short = (s: string) => (s.length > 14 ? `${s.slice(0, 8)}…${s.slice(-4)}` : s);

/** Loads one admin list, with a refresh button and the shared loading and error states. */
export function useAdmin<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const latest = useRef<symbol | null>(null);
  const fetchData = useCallback(() => {
    const request = Symbol();
    latest.current = request;
    load()
      .then((d) => {
        if (request !== latest.current) return;
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (request === latest.current) setError((e as Error).message);
      })
      .finally(() => {
        if (request === latest.current) setBusy(false);
      });
  }, [load]);
  useEffect(() => {
    fetchData();
    return () => { latest.current = null; };
  }, [fetchData]);
  const refresh = useCallback(() => {
    if (!latest.current) return;
    setBusy(true);
    fetchData();
  }, [fetchData]);
  return { data, error, busy, refresh };
}

export function RefreshButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  const t = useTranslations("admin");
  return (
    <Button size="sm" onClick={onClick} disabled={busy}>
      <RefreshCw className={cx("size-4", busy && "animate-spin")} aria-hidden /> {t("refresh")}
    </Button>
  );
}

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="-mx-6 overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="border-b border-line text-ink-2">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-6 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export const cell = "px-6 py-2.5 align-top";


export function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5">
      <dt className="text-ink-2">{label}</dt>
      <dd className={cx("text-right text-ink [overflow-wrap:anywhere]", mono && "font-mono text-xs")}>{value}</dd>
    </div>
  );
}

export type Result = { ok: boolean; text: string } | null;

/** What a change said, shown above the list it changed. */
export function ResultLine({ result, className }: { result: Result; className?: string }) {
  return result && <p role="status" className={cx("text-sm", result.ok ? "text-ink" : "text-critical", className)}>{result.text}</p>;
}

/** Runs a change, which asks for the passkey, and says how it went. Pressing cancel on the passkey is not an error. */
export function useChange() {
  const t = useTranslations("admin.lock");
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async (change: () => Promise<string>) => {
    if (running.current) return;
    running.current = true;
    setResult(null);
    setBusy(true);
    try {
      setResult({ ok: true, text: await change() });
    } catch (e) {
      setResult({ ok: false, text: e instanceof PasskeyCancelled ? t("cancelled") : (e as Error).message });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { result, busy, run };
}
