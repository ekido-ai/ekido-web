"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { SignInForm } from "@/components/auth/sign-in-form";
import { inputClass } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { Panel } from "@/components/ui/panel";
import { SkeletonLines } from "@/components/ui/states";
import { rememberReturn } from "@/lib/auth-return";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { askAssistant, type AssistantReply } from "@/lib/platform/assistant";
import { explainError } from "@/lib/platform/explain-error";

type Turn = { from: "you" | "ekido"; text: string; proposal?: AssistantReply["proposal"] };

/** A plain chat with the assistant: describe the job, get the recipe that fits and a link to start it. */
export function AssistantChat() {
  const t = useTranslations("assistantChat");
  const te = useTranslations("errors");
  const [me, setMe] = useState<Me | null | "signed-out">(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [conversation, setConversation] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    platform.me().then(setMe).catch((e) => {
      if (e instanceof PlatformError && e.status === 401) {
        rememberReturn("/assistant");
        setMe("signed-out");
      } else setError(explainError(e, te));
    });
  }, [te]);

  if (me === null) return <Panel>{error ? <p className="text-sm text-critical">{error}</p> : <SkeletonLines lines={3} />}</Panel>;
  if (me === "signed-out") return <Panel title={t("signIn")}><SignInForm /></Panel>;
  const org = me.orgs[0];
  if (!org) return <Panel title={t("needTeam")}><Link href="/train" className={buttonStyles("primary", "md")}>{t("goTrain")}</Link></Panel>;

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setText("");
    setTurns((all) => [...all, { from: "you", text: message }]);
    try {
      const answer = await askAssistant(org!.org_id, message, conversation);
      setConversation(answer.conversation_id);
      setTurns((all) => [...all, { from: "ekido", text: answer.reply, proposal: answer.proposal }]);
    } catch (e) {
      setError(explainError(e, te));
      setText(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <div className="space-y-3" aria-live="polite">
        {turns.length === 0 && <p className="text-sm text-ink-2">{t("example")}</p>}
        {turns.map((turn, i) => (
          <div key={i} className={turn.from === "you" ? "ml-8 rounded-xl bg-accent-soft p-3 text-ink" : "mr-8 rounded-xl border border-line bg-surface-2 p-3 text-ink"}>
            <p className="whitespace-pre-wrap text-[15px]">{turn.text}</p>
            {turn.proposal && (
              <Link href={`/train?recipe=${encodeURIComponent(turn.proposal.recipe_id)}`} className={`${buttonStyles("primary", "md")} mt-3 inline-flex`}>
                {t("start")}
              </Link>
            )}
          </div>
        ))}
        {busy && <p className="text-sm text-ink-2">{t("thinking")}</p>}
        {error && <p className="text-sm text-critical" role="alert">{error}</p>}
      </div>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("placeholder")} maxLength={4000} aria-label={t("placeholder")} />
        <Button type="submit" disabled={busy || !text.trim()}>{t("send")}</Button>
      </form>
    </Panel>
  );
}
