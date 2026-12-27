"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { inputClass } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { platform, PlatformError } from "@/lib/platform/api";
import { explainError } from "@/lib/platform/explain-error";
import { curlFor, exampleInput, predict } from "@/lib/platform/try-model";

/** A sentence this panel already wrote for the person: shown as it is, never replaced by a general one. */
class OwnWords extends Error {}

const ASK_AGAIN_MS = 15_000;
const ASK_AGAIN_TIMES = 40;  // 10 minutes

/*
 * Try the finished model on the page and take the same call away as a command. The page makes a test key that may only ask the model
 * (models.predict); it is shown once, kept in memory only and listed under Settings, where it can be revoked.
 */
export function TryModel({ jobId, recipeId }: { jobId: string; recipeId: string | null }) {
  const t = useTranslations("tryModel");
  const te = useTranslations("errors");
  const [hosting, setHosting] = useState<number | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [value, setValue] = useState(() => exampleInput(recipeId));
  const [answer, setAnswer] = useState<{ output: string; latencyMs: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useRef(true);  // false once the person leaves the page: nothing is asked again after that

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof OwnWords ? e.message : explainError(e, te));
    } finally {
      setBusy(false);
    }
  }

  /** A model that just passed is put on a server by itself within a few minutes: until then the answer is "no such model", so ask again. */
  async function askWhenServed(secret: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await predict(jobId, secret, recipeId, value);
        setHosting(null);
        return answer;
      } catch (e) {
        const notServed = e instanceof PlatformError && e.status === 404;
        if (!notServed || attempt >= ASK_AGAIN_TIMES) {
          setHosting(null);
          throw notServed ? new OwnWords(t("notServed")) : e;
        }
        setHosting(attempt + 1);
        await new Promise((r) => setTimeout(r, ASK_AGAIN_MS));
        if (!open.current) throw e;
      }
    }
  }

  const makeKey = () =>
    run(async () => {
      const org = (await platform.me()).orgs[0];
      if (!org) throw new OwnWords(t("needTeam"));
      const made = await platform.createKey(org.org_id, `try-${jobId.slice(0, 8)}`, "test", ["models.predict"]);
      setKey(made.secret);
    });

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold text-ink">{t("title")}</p>
        <p className="mt-1 text-sm text-ink-2">{t("lead")}</p>
      </div>
      {!key ? (
        <Button onClick={() => void makeKey()} disabled={busy}>{t("makeKey")}</Button>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-2">{t("keyOnce")}</p>
          <pre className="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs text-ink"><code>export EKIDO_KEY={key}</code></pre>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { setAnswer(null); setAnswer(await askWhenServed(key)); }); }}>
            <input className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} aria-label={t("input")} placeholder={t("input")} maxLength={2000} />
            <Button type="submit" disabled={busy || !value.trim()}>{busy ? t("asking") : t("ask")}</Button>
          </form>
          {hosting !== null && <p className="text-sm text-ink-2" role="status">{t("hosting", { n: hosting })}</p>}
          {answer && (
            <div className="rounded-xl border border-line bg-surface-2 p-3" aria-live="polite">
              <p className="whitespace-pre-wrap text-[15px] text-ink">{answer.output.trim()}</p>
              {answer.latencyMs !== null && <p className="mt-1 text-xs text-muted">{t("took", { seconds: (answer.latencyMs / 1000).toFixed(1) })}</p>}
            </div>
          )}
        </div>
      )}
      {error && <p className="text-sm text-critical" role="alert">{error}</p>}
      <div>
        <p className="text-sm font-semibold text-ink">{t("apiTitle")}</p>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-xs text-ink"><code>{curlFor(jobId, recipeId, value)}</code></pre>
      </div>
    </div>
  );
}
