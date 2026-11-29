"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Mic, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonStyles } from "@/components/ui/button-styles";
import { fetchEstimate, SAMPLE_ROWS, type Estimate } from "@/lib/platform/estimate";
import { findRecipe, RECIPE_IDS, type FinderResult } from "@/lib/platform/finder";
import { rupees, train, type Recipe } from "@/lib/platform/train";

/*
 * The homepage box (Eval 1 feedback: a shopkeeper should meet the assistant first, not a sign-in). A person says the job in
 * their own words, in English, Hindi or Hinglish; the finder (finder.ts, local, no model) names the job, shows what to bring,
 * the quality bar, the refund rule and a rough price, and "Start with this" opens /train with that task chosen. Nothing is typed
 * into an account: sign-in comes last, at upload. The text never leaves the browser; only a recipe id and row counts are sent,
 * to ask for the rough price. When the AI assistant passes its evaluation it can answer in this same box.
 */

// Titles for the moment the recipe list has not loaded (or the server is unreachable): the box still works.
const FALLBACK: Record<string, string> = {
  "ticket-sorter-hinglish": "Sort support tickets (Hinglish)",
  "invoice-fields": "Read invoices",
  "product-descriptions": "Write product descriptions",
  "faq-bot-hinglish": "Answer customer questions (Hinglish)",
  "review-sentiment": "Review sentiment",
};

type Recognition = { lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };
type RecognitionCtor = new () => Recognition;
/** What the browser says went wrong, as the message that tells the person what to do about it. */
const VOICE_ERRORS: Record<string, string> = { "not-allowed": "voiceBlocked", "service-not-allowed": "voiceBlocked", network: "voiceNetwork", "no-speech": "voiceSilent", "audio-capture": "voiceNoMic" };
const speechCtor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export function HomeFinder() {
  const t = useTranslations("finder");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [canSpeak, setCanSpeak] = useState(false);
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    // After mount, so the first render matches the server's.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanSpeak(speechCtor() !== null);
  }, []);

  /*
   * The recipe list is fetched the first time the visitor asks, never when the page loads: a marketing page makes no API call for a
   * visitor who has done nothing (ekido-ai/ekido-internal#93). Until it arrives the finder works from its own list and fallback titles.
   */
  const loading = useRef(false);
  function loadRecipes() {
    if (recipes || loading.current) return;
    loading.current = true;
    train.recipes().then(setRecipes).catch(() => {}).finally(() => (loading.current = false));
  }

  const known = useMemo(() => (recipes ? recipes.map((r) => r.recipe_id) : RECIPE_IDS), [recipes]);
  const result: FinderResult | null = useMemo(() => (asked === null ? null : findRecipe(asked, known)), [asked, known]);
  const recipeId = chosen ?? (result?.kind === "match" ? result.recipeId : null);
  const recipe = recipeId ? recipes?.find((r) => r.recipe_id === recipeId) ?? null : null;
  const title = (id: string) => recipes?.find((r) => r.recipe_id === id)?.title ?? FALLBACK[id] ?? id;

  useEffect(() => {
    if (!recipeId) return;
    const controller = new AbortController();
    // The price for the sample-sized job; a failure just means no estimate is shown.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEstimate(null);
    void fetchEstimate(recipeId, SAMPLE_ROWS, controller.signal).then((value) => !controller.signal.aborted && setEstimate(value));
    return () => controller.abort();
  }, [recipeId]);

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    loadRecipes();
    setChosen(null);
    setAsked(text);
  }

  function pick(sentence: string) {
    loadRecipes();
    setText(sentence);
    setChosen(null);
    setAsked(sentence);
  }

  function toggleVoice() {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) return;
    try {
      const r = new Ctor();
      r.lang = navigator.language.toLowerCase().startsWith("hi") ? "hi-IN" : "en-IN";
      r.interimResults = false;
      r.onresult = (e) => {
        const heard = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim();
        if (heard) pick(heard);
      };
      r.onerror = (e) => setVoiceError(VOICE_ERRORS[e?.error ?? ""] ?? "voiceFailed");
      r.onend = () => setListening(false);
      recognition.current = r;
      setVoiceError(null);
      setListening(true);
      r.start();
    } catch {
      setListening(false);
      setVoiceError("voiceFailed");
    }
  }

  const start = recipeId ? `/train?recipe=${encodeURIComponent(recipeId)}` : "/train";

  return (
    <section className="mt-8 max-w-xl rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5">
      <form onSubmit={submit} className="space-y-3">
        <label htmlFor="home-finder-text" className="block text-sm font-semibold text-ink">{t("label")}</label>
        <textarea
          id="home-finder-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) submit(e);
          }}
          rows={2}
          maxLength={400}
          placeholder={t("placeholder")}
          className="w-full resize-none rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-base text-ink placeholder:text-muted focus:border-ink focus:outline-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={buttonStyles("primary", "md")}>
            <Search className="size-4" aria-hidden /> {t("find")}
          </button>
          {canSpeak && (
            <button type="button" onClick={toggleVoice} aria-pressed={listening} className={buttonStyles("secondary", "md")}>
              <Mic className="size-4" aria-hidden /> {listening ? t("voiceStop") : t("voiceStart")}
            </button>
          )}
        </div>
        {voiceError && <p className="text-sm text-ink-2" role="status">{t(voiceError)}</p>}
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2" aria-label={t("examplesLabel")}>
        {(t.raw("chips") as { label: string; text: string }[]).map((chip) => (
          <button key={chip.label} type="button" onClick={() => pick(chip.text)} className="rounded-full border border-line px-3 py-1 text-sm text-ink-2 hover:border-ink hover:text-ink">
            {chip.label}
          </button>
        ))}
      </div>

      {result && (
        <div className="mt-4 space-y-3 rounded-xl border border-line bg-surface-2 p-4" role="status" aria-live="polite">
          {result.kind === "empty" && <p className="text-sm text-ink-2">{t("tooShort")}</p>}

          {result.kind === "not_yet" && (
            <>
              <p className="text-sm text-ink">{t("notYet")}</p>
              {result.closest && (
                <p className="text-sm text-ink-2">
                  {t("notYetClosest")}{" "}
                  <button type="button" className="font-semibold text-ink underline underline-offset-4" onClick={() => setChosen(result.closest)}>{title(result.closest)}</button>
                </p>
              )}
            </>
          )}

          {result.kind === "unsure" && !chosen && (
            <>
              <p className="text-sm font-semibold text-ink">{t("unsure")}</p>
              <div className="flex flex-wrap gap-2">
                {result.options.map((id) => (
                  <button key={id} type="button" onClick={() => setChosen(id)} className={buttonStyles("secondary", "sm")}>{title(id)}</button>
                ))}
              </div>
            </>
          )}

          {recipeId && (
            <>
              <p className="text-sm text-ink-2">{t("found")}</p>
              <p className="text-lg font-semibold text-ink">{title(recipeId)}</p>
              {recipe && (
                <ul className="space-y-1 text-sm text-ink-2">
                  <li>{t("bring", { input: recipe.columns.input, answer: recipe.columns.answer })}</li>
                  <li>{t("bar", { terms: recipe.quality_terms })}</li>
                  <li>{t("refund")}</li>
                </ul>
              )}
              <p className="text-sm text-ink">
                {estimate ? t("estimate", { total: rupees(estimate.total_paise), train: estimate.train_rows, test: estimate.test_rows }) : t("estimateLater")}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={start} className={buttonStyles("primary", "md")}>{t("start")}</Link>
              </div>
              <p className="text-xs text-muted">{t("signInLast")}</p>
            </>
          )}
        </div>
      )}

      <ol className="mt-4 grid gap-2 text-xs text-ink-2 sm:grid-cols-3">
        {(["say", "price", "upload"] as const).map((key, i) => (
          <li key={key} className="flex items-start gap-2">
            <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-surface">{i + 1}</span>
            <span>{t(`steps.${key}`)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted">{t("howNote")}</p>
    </section>
  );
}
