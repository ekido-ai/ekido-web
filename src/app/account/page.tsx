"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Download, ExternalLink, KeyRound, ShieldCheck, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { StatusIcon, StatusPill } from "@/components/ui/status";
import { ErrorState } from "@/components/ui/states";
import { WalletButton, useSession } from "@/components/wallet/wallet-button";
import { BASE_SEPOLIA, STATES, readLedger, readWallet, withdrawFromEscrow, type Ledger } from "@/lib/chain/read";
import { journalCsv, owed, short, usdc, wallet as walletAccount } from "@/lib/chain/ledger";
import { compareListings, isProvider, type CoordinatorProvider } from "@/lib/chain/registry";
import { injectedProvider, friendlyError } from "@/lib/wallet/escrow";
import { viewAs } from "@/lib/wallet/session";
import { config } from "@/lib/config";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { Celebrate } from "@/components/motion/celebrate";
import { privateListsReadable } from "@/lib/platform/signed-in";

const scan = (kind: "address" | "tx", v: string) => `${BASE_SEPOLIA.explorer}/${kind}/${v}`;
const b = (c: React.ReactNode) => <strong className="text-ink">{c}</strong>;
const eth = (wei: bigint) => (Number(wei) / 1e18).toFixed(6).replace(/0+$/, "").replace(/\.$/, "") || "0";

export default function AccountPage() {
  const t = useTranslations("demo.account");
  const session = useSession();
  if (!session) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 py-6">
        <PageHeader title={t("title")} kicker={t("kicker")}>{t("lead")}</PageHeader>
        <Panel>
          <div className="flex flex-col items-start gap-4">
            <WalletButton />
            <DemoButtons />
            <ul className="space-y-2 text-sm text-ink-2">
              <li className="flex gap-2"><KeyRound className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden /> {t("noPassword")}</li>
              <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden /> {t("costsNothing")}</li>
              <li className="flex gap-2"><Wallet className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden /> {t("testWallet")}</li>
            </ul>
          </div>
        </Panel>
      </div>
    );
  }
  return <SignedIn address={session.address} expiresAt={session.expiresAt} demo={session.demo} />;
}

function DemoButtons() {
  const t = useTranslations("demo.account");
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-ink-2">{t("lookAround")}</span>
      {(["client", "provider"] as const).map((role) => (
        <Button key={role} size="sm" onClick={() => viewAs(role)}>{role === "client" ? t("viewAsClient") : t("viewAsProvider")}</Button>
      ))}
    </div>
  );
}

function SignedIn({ address, expiresAt, demo }: { address: `0x${string}`; expiresAt: number; demo?: string }) {
  const t = useTranslations("demo.account");
  // Chain state names and statement memos are shared with the /chain ledger.
  const tc = useTranslations("demo.chain");
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [balances, setBalances] = useState<{ usdc: bigint; owed: bigint; eth: bigint } | null>(null);
  const [coord, setCoord] = useState<CoordinatorProvider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [wd, setWd] = useState<{ hash?: string; ok?: boolean; error?: string } | null>(null);
  const me = address.toLowerCase();

  // State is set only in the promise callbacks, so the first load from the effect below renders once per answer.
  const load = useCallback(
    () =>
      Promise.all([readLedger(), readWallet(address)])
        .then(
          ([l, b]) => {
            setError(null);
            setLedger(l);
            setBalances(b);
          },
          (e) => setError(e instanceof Error ? e.message.split("\n")[0] : t("readFallback")),
        )
        // The provider list is private (operator only) on a public server, so it isn't asked for (ekido-ai/ekido-internal#93).
        .then(() => privateListsReadable())
        .then((readable) => {
          if (!readable) return setCoord(null);
          fetch(`${config.coordinatorUrl}/providers`, { signal: AbortSignal.timeout(8000) })
            .then((r) => (r.ok ? r.json() : null))
            .then(setCoord)
            .catch(() => setCoord(null));
        }),
    [address, t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const mine = useMemo(() => {
    if (!ledger) return null;
    const jobs = ledger.jobs.filter((j) => j.split.client.toLowerCase() === me);
    const paidTo = ledger.jobs.filter((j) => j.split.payees.some((p) => p.toLowerCase() === me));
    const entries = ledger.book.entries.filter((e) => [e.debit, e.credit].some((a) => a === owed(me) || a === walletAccount(me)));
    const listing = compareListings(ledger.registry.filter((r) => r.wallet.toLowerCase() === me), coord).listings[0] ?? null;
    const coordRow = coord?.find((p) => p.wallet_address.toLowerCase() === me) ?? null;
    return { jobs, paidTo, entries, listing, coordRow };
  }, [ledger, coord, me]);

  async function withdraw() {
    setWithdrawing(true);
    setWd(null);
    try {
      const eth = injectedProvider();
      if (!eth) throw new Error(t("noWallet"));
      const r = await withdrawFromEscrow(eth, address);
      setWd(r);
      await load();
    } catch (e) {
      setWd({ error: friendlyError(e) });
    } finally {
      setWithdrawing(false);
    }
  }

  function statement() {
    if (!ledger || !mine) return;
    const csv = journalCsv(mine.entries.map((e) => ({ ...e, time: new Date(ledger.times.get(e.block.toString()) ?? 0).toISOString() })));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ekido-statement-${short(address)}-block-${ledger.block}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        aside={demo ? <StatusPill tone="warning">{t("demoPill", { role: demo })}</StatusPill> : <StatusPill tone="good">{t("signedInUntil", { time: new Date(expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</StatusPill>}
      >
        <a href={scan("address", address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-ink underline decoration-line-strong underline-offset-4">
          {address} <ExternalLink className="size-3.5" aria-hidden />
        </a>
        <span className="block text-sm">{t("readByBrowser")}</span>
      </PageHeader>

      {error && <ErrorState title={t("errorTitle")} detail={error} onRetry={() => { setError(null); void load(); }} />}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="relative panel rounded-2xl border border-line p-5">
          {wd?.ok && <Celebrate key={wd.hash} />}
          <div className="text-sm text-ink-2">{t("owed")}</div>
          <div className="mt-1 font-serif text-4xl text-trust trust-glow">{balances ? <AnimatedNumber value={Number(balances.owed) / 1e6} format={(n) => n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")} /> : "…"} <span className="text-base text-ink-2">USDC</span></div>
          <Button variant="primary" className="mt-4" disabled={!!demo || !balances || balances.owed === BigInt(0) || withdrawing || balances.eth === BigInt(0)} onClick={withdraw}>
            {withdrawing ? t("confirmInWallet") : t("withdraw")}
          </Button>
          {demo && <p className="mt-2 text-xs text-ink-2">{t("demoCantWithdraw")}</p>}
          {!demo && balances && balances.owed > BigInt(0) && balances.eth === BigInt(0) && <p className="mt-2 text-xs text-warning">{t("needGas")}</p>}
          {wd?.hash && (
            <p className="mt-2 text-sm text-ink">
              {wd.ok ? t("withdrawn") : t("withdrawFailed")}{" "}
              <a className="underline underline-offset-4" href={scan("tx", wd.hash)} target="_blank" rel="noreferrer">{t("viewTx")}</a>
            </p>
          )}
          {wd?.error && <p className="mt-2 text-sm text-critical">{wd.error}</p>}
        </div>
        <div className="panel rounded-2xl border border-line p-5">
          <div className="text-sm text-ink-2">{t("usdcTitle")}</div>
          <div className="mt-1 font-serif text-4xl text-ink">{balances ? <AnimatedNumber value={Number(balances.usdc) / 1e6} format={(n) => n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")} /> : "…"}</div>
          <p className="mt-4 text-xs text-muted">{t("usdcNote")}</p>
        </div>
        <div className="panel rounded-2xl border border-line p-5">
          <div className="text-sm text-ink-2">{t("ethTitle")}</div>
          <div className="mt-1 font-serif text-4xl text-ink tabular">{balances ? eth(balances.eth) : "…"}</div>
          <p className="mt-4 text-xs text-muted">{t("ethNote")}</p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t("provider.title")} subtitle={t("provider.subtitle")}>
          {!mine ? (
            <p className="text-ink-2">{t("reading")}</p>
          ) : isProvider({ coordRow: mine.coordRow, listing: mine.listing, paidJobs: mine.paidTo.length }) ? (
            <div className="space-y-3 text-sm">
              {mine.coordRow && (
                <p className="text-ink">
                  {t.rich("provider.listedAs", {
                    name: mine.coordRow.name,
                    price: mine.coordRow.price_per_step.replace(/0+$/, ""),
                    b: (c) => <strong>{c}</strong>,
                    num: (c) => <span className="tabular">{c}</span>,
                  })}
                </p>
              )}
              <p className="flex items-center gap-2 text-ink">
                <StatusIcon tone={mine.listing?.status === "matches" ? "good" : mine.listing ? "critical" : "warning"} />
                {mine.listing
                  ? mine.listing.status === "matches"
                    ? t("provider.matches")
                    : mine.listing.status === "differs"
                      ? t("provider.differs")
                      : t("provider.unlisted")
                  : t("provider.notOnChain")}
              </p>
              <p className="text-ink-2">{t("provider.paidIn", { n: mine.paidTo.length })}</p>
            </div>
          ) : (
            <p className="text-ink-2">
              {t.rich("provider.notProvider", {
                link: (c) => <Link href="/provide" className="text-ink underline underline-offset-4">{c}</Link>,
              })}
            </p>
          )}
        </Panel>

        <Panel title={t("client.title")} subtitle={t("client.subtitle")}>
          {!mine ? (
            <p className="text-ink-2">{t("reading")}</p>
          ) : mine.jobs.length === 0 ? (
            <p className="text-ink-2">{t("client.none")}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {mine.jobs.map((j) => {
                const paid = j.split.amounts.reduce((a, b) => a + b, BigInt(0));
                return (
                  <li key={j.jobId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-mono text-ink">{short(j.jobId)}</span>
                    <span className="text-ink-2">
                      {t("client.amounts", { locked: usdc(j.split.budget), paid: usdc(paid), back: usdc(j.split.refund) })}
                    </span>
                    <StatusPill tone={STATES[j.split.state] === "Settled" ? "good" : "active"}>{STATES[j.split.state] ? tc(`state.${STATES[j.split.state]}`) : String(j.split.state)}</StatusPill>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title={t("statement.title")}
        subtitle={t("statement.subtitle")}
        actions={<Button size="sm" onClick={statement} disabled={!mine?.entries.length}><Download className="size-4" aria-hidden /> {t("statement.download")}</Button>}
      >
        {!mine ? (
          <p className="text-ink-2">{t("reading")}</p>
        ) : mine.entries.length === 0 ? (
          <p className="text-ink-2">{t("statement.none")}</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {mine.entries.map((e) => {
              const incoming = e.debit === owed(me) || e.debit === walletAccount(me);
              return (
                <li key={`${e.tx}-${e.logIndex}-${e.debit}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-ink">{tc(`memo.${e.memoKey}`)}</span>
                  <span className="flex items-center gap-3">
                    <span className={incoming ? "font-semibold text-good tabular" : "font-semibold text-ink tabular"}>{incoming ? "+" : "−"}{usdc(e.amount)} USDC</span>
                    <a href={scan("tx", e.tx)} target="_blank" rel="noreferrer" className="font-mono text-xs text-ink-2 underline underline-offset-2">{short(e.tx)}</a>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title={t("signingIn.title")}>
        <ul className="grid gap-3 text-sm text-ink-2 md:grid-cols-3">
          <li>{t.rich("signingIn.proves", { b })}</li>
          <li>{t.rich("signingIn.cantSpend", { b })}</li>
          <li>
            {t.rich("signingIn.staysInTab", {
              b,
              link: (c) => <Link href="/privacy#cookies" className="underline underline-offset-4">{c}</Link>,
            })}
          </li>
        </ul>
      </Panel>
    </div>
  );
}
