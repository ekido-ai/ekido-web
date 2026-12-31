"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { cx } from "@/components/ui/cx";
import { Panel } from "@/components/ui/panel";
import { ErrorState, SkeletonLines } from "@/components/ui/states";
import { DropZone } from "@/components/platform/drop-zone";
import { SignInForm } from "@/components/auth/sign-in-form";
import { Field } from "@/components/auth/field";
import { rememberReturn } from "@/lib/auth-return";
import { useExampleError } from "./use-example-error";
import { QuoteCard } from "@/components/platform/quote-card";
import { hasAccountHint } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { parseCsv, rowsForRecipe, train, type BaseModel, type Dataset, type Quote, type Recipe } from "@/lib/platform/train";
import { examples, fewExamplesLimits, type ExampleSetSummary } from "@/lib/platform/examples";
import { checkTime } from "@/lib/platform/check-time";
import { checkRows, PROBLEMS_SHOWN, type Problem } from "@/lib/platform/check-rows";
import { loadPiiStripper, stripRows, type PiiKind, type Removal } from "@/lib/pii/strip";


/*
 * Tickets C9 and A14's customer side: pick a recipe, bring examples, see the price and the quality bar, pay, and the
 * training starts. Payment is Razorpay Checkout in test mode; the job starts only once Razorpay's webhook has marked
 * the order paid (the Platform checks), never on the browser's word.
 */

type Step = "recipe" | "file" | "quote" | "paying" | "starting";
type RazorpayCtor = new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (e: unknown) => void) => void };
type Rows = { train: Record<string, string>[]; test: Record<string, string>[] };
type LabeledRemoval = Removal & { split: "train" | "test" };
type StripOutcome = { rows: Rows; removals: LabeledRemoval[]; counts: Record<PiiKind, number> };

const PII_KINDS: PiiKind[] = ["NAME", "PHONE", "EMAIL", "AADHAAR", "PAN", "GSTIN", "UPI_ID", "ADDRESS"];
const PII_PREVIEW_LIMIT = 200;

function loadCheckout(messages: { failed: string; offline: string }): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error(messages.failed)));
    s.onerror = () => reject(new Error(messages.offline));
    document.body.appendChild(s);
  });
}

export function TrainFlow() {
  const t = useTranslations("train");
  const explain = useExampleError();
  const exampleText = useTranslations("examples");
  const router = useRouter();
  const choiceId = useId();
  const [me, setMe] = useState<Me | null | "signed-out">(null);
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [selectedModel, setSelectedModel] = useState<BaseModel>("qwen2.5-0.5b-instruct");
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [useFewExamples, setUseFewExamples] = useState(false);
  const [waitingSets, setWaitingSets] = useState<ExampleSetSummary[]>([]);
  const [pair, setPair] = useState<Partial<Record<keyof Rows, File>> | null>(null);
  const [rows, setRows] = useState<Rows | null>(null);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const paymentRequest = useRef<symbol | null>(null);
  const readSeqRef = useRef(0);
  const checkedSessionRef = useRef(false);
  const [stripping, setStripping] = useState(false);
  const [stripResult, setStripResult] = useState<StripOutcome | null>(null);
  const [stripError, setStripError] = useState(false);
  const [stripProblems, setStripProblems] = useState<Problem[]>([]);
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [askSignIn, setAskSignIn] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [paid, setPaid] = useState(false);
  const [step, setStep] = useState<Step>("recipe");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Skip /v1/me on load when this browser has no account note, so signed-out visitors get no 401 (ekido-ai/ekido-internal#93).
    // A missing note is rechecked when the visitor continues past upload, so a signed-in user is never locked out.
    const hadHint = hasAccountHint();
    const account = hadHint ? platform.me() : Promise.resolve("signed-out" as const);
    account
      .then((value) => {
        if (!alive) return;
        if (hadHint) checkedSessionRef.current = true;
        setMe(value);
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof PlatformError && e.status === 401) {
          checkedSessionRef.current = true;
          setMe("signed-out");
        } else {
          setMe(null);
        }
      });
    train
      .recipes()
      .then((list) => {
        if (!alive) return;
        setRecipes(list);
        // The homepage box sends /train?recipe=<id>: start at the examples for that task.
        const wanted = new URLSearchParams(window.location.search).get("recipe");
        const found = wanted ? list.find((r) => r.recipe_id === wanted) : undefined;
        if (found) {
          setRecipe(found);
          setStep("file");
        }
      })
      .catch((e) => {
        if (alive) setError((e as Error).message);
      });
    return () => {
      alive = false;
      paymentRequest.current = null;
    };
  }, []);

  const org = me && me !== "signed-out" ? me.orgs[0] : undefined;

  const orgId = org?.org_id;
  useEffect(() => {
    if (!orgId || !recipes?.some((r) => r.few_examples === true)) return;
    let active = true;
    examples.list(orgId).then((sets) => {
      if (active) setWaitingSets(sets.filter((s) => recipes.some((r) => r.recipe_id === s.recipe_id && r.few_examples === true)));
    }).catch(() => {
      // A missing notice should not block a new upload.
    });
    return () => { active = false; };
  }, [orgId, recipes]);

  const offersLarge = recipe?.base_models?.includes("qwen2.5-1.5b-instruct");
  const offersSmall = !offersLarge || recipe?.base_models?.includes("qwen2.5-0.5b-instruct");
  const model = !offersLarge ? "qwen2.5-0.5b-instruct" : offersSmall ? selectedModel : "qwen2.5-1.5b-instruct";
  const limits = fewExamplesLimits(recipe?.few_examples_limits);
  const fewActive = recipe?.few_examples === true && useFewExamples;

  const resetFile = useCallback(() => {
    readSeqRef.current += 1;
    setRows(null);
    setReading(null);
    setFile(null);
    setProblems([]);
    setStripping(false);
    setStripResult(null);
    setStripError(false);
    setStripProblems([]);
    setKeepOriginal(false);
  }, []);

  const runStrip = useCallback(async (parsed: Rows, targetRecipe: Recipe, existingSeq?: number) => {
    const seq = existingSeq ?? ++readSeqRef.current;
    setStripping(true);
    setStripError(false);
    setStripResult(null);
    setStripProblems([]);
    try {
      await loadPiiStripper();
      if (readSeqRef.current !== seq) return;
      // Never change the answer column when the recipe restricts answers to a fixed list of labels.
      const skipAnswer = targetRecipe.labels.length > 0;
      const answerCol = targetRecipe.columns.answer;
      const stripSplit = (list: Record<string, string>[], split: "train" | "test") => {
        const input = skipAnswer
          ? list.map((row) => Object.fromEntries(Object.entries(row).filter(([col]) => col !== answerCol)))
          : list;
        const result = stripRows(input);
        const cleaned = skipAnswer
          ? result.rows.map((row, i) => ({ ...row, [answerCol]: list[i][answerCol] }))
          : result.rows;
        return {
          rows: cleaned,
          removals: result.removals.map((r) => ({ ...r, split })),
          counts: result.counts,
        };
      };
      const trainOut = stripSplit(parsed.train, "train");
      const testOut = stripSplit(parsed.test, "test");
      const counts = Object.fromEntries(
        PII_KINDS.map((k) => [k, trainOut.counts[k] + testOut.counts[k]]),
      ) as Record<PiiKind, number>;
      const cleaned: Rows = { train: trainOut.rows, test: testOut.rows };
      setStripResult({
        rows: cleaned,
        removals: [...trainOut.removals, ...testOut.removals],
        counts,
      });
      setStripProblems(checkRows(cleaned, targetRecipe));
    } catch {
      if (readSeqRef.current !== seq) return;
      setStripError(true);
    } finally {
      if (readSeqRef.current === seq) setStripping(false);
    }
  }, []);

  const readFile = useCallback(
    async (file: File, side?: keyof Rows) => {
      if (!recipe) return;
      setError(null);
      resetFile();
      const files = side ? { ...pair, [side]: file } : null;
      setPair(files);
      if (files && (!files.train || !files.test)) return;
      const seq = readSeqRef.current;
      setReading(file.name);
      let parsed: Rows | null = null;
      try {
        // The drop zone has already refused a wrong type, an empty file and anything over the limit.
        if (files?.train && files.test) {
          const [training, testing] = await Promise.all([files.train.text(), files.test.text()]);
          parsed = {
            train: rowsForRecipe(parseCsv(training), recipe, "train").train,
            test: rowsForRecipe(parseCsv(testing), recipe, "test").test,
          };
        } else {
          parsed = rowsForRecipe(parseCsv(await file.text()), recipe, fewActive ? limits.min_test_rows : undefined);
        }
        if (readSeqRef.current !== seq) return;
        const found = checkRows(parsed, recipe);
        if (found.length > 0) {
          setProblems(found);
          return;
        }
        setRows(parsed);
        setFile(files?.train && files.test
          ? { name: [files.train.name, files.test.name].join(" + "), size: files.train.size + files.test.size }
          : { name: file.name, size: file.size });
      } catch (e) {
        if (readSeqRef.current === seq) setError(fewActive
          ? t("fewCsvError", recipe.columns)
          : (e as Error).message);
      } finally {
        if (readSeqRef.current === seq) setReading(null);
      }
      if (parsed && readSeqRef.current === seq) {
        await runStrip(parsed, recipe, seq);
      }
    },
    [recipe, resetFile, runStrip, pair, fewActive, limits.min_test_rows, t],
  );

  /** The small demo file for the kirana-shop task (20 training and 20 test examples), read as if the person had chosen it. */
  async function loadDemo() {
    setError(null);
    const seq = readSeqRef.current;
    try {
      const response = await fetch("/demo/kirana-20-20.csv");
      if (!response.ok) throw new Error("not found");
      const csv = await response.text();
      if (seq !== readSeqRef.current) return;
      await readFile(new File([csv], "kirana-demo.csv", { type: "text/csv" }));
    } catch {
      if (seq === readSeqRef.current) setError(t("demoFailed"));
    }
  }

  const tooFewForFew = Boolean(fewActive && rows && rows.train.length < limits.min_train_rows);
  const tooManyForFew = Boolean(fewActive && rows && rows.train.length > limits.max_train_rows);
  const tooFewTestForFew = Boolean(fewActive && rows && rows.test.length < limits.min_test_rows);

  const uploadRows = !rows || tooFewForFew || tooManyForFew || tooFewTestForFew
    ? null
    : keepOriginal
      ? rows
      : stripping || stripError || !stripResult || stripProblems.length > 0
        ? null
        : stripResult.rows;

  const quoteErrorMessage = (e: unknown): string => {
    if (e instanceof PlatformError && e.code === "TOO_FEW_SEEDS") return t("tooFewSeeds", { min: limits.min_train_rows });
    if (e instanceof PlatformError && e.code === "TOO_MANY_SEEDS") return t("tooManySeeds", { max: limits.max_train_rows });
    if (e instanceof PlatformError && e.code === "FEW_EXAMPLES_UNAVAILABLE") return t("fewExamplesUnavailable");
    return fewActive && e instanceof PlatformError ? explain(e) : (e as Error).message;
  };

  async function requestPrice(team: string, datasetId: string) {
    if (!recipe) throw new Error(t("priceMismatch"));
    const price = await train.quote(team, {
      recipe_id: recipe.recipe_id, dataset_id: datasetId, base_model: model, ...(fewActive && { distill: true }),
    });
    if (price.proposal && price.proposal.base_model !== model) throw new Error(t("priceMismatch"));
    const missingCosts = typeof price.compute_paise !== "number" || typeof price.distillation_paise !== "number";
    if ((price.distill === true) !== fewActive || (fewActive && missingCosts)) {
      throw new Error(t("priceMismatch"));
    }
    return price;
  }

  async function uploadAndQuote(targetOrg = org) {
    if (!targetOrg || !recipe || !uploadRows) return;
    setBusy(true);
    setError(null);
    try {
      const ds = await train.upload(targetOrg.org_id, { recipe_id: recipe.recipe_id, ...uploadRows });
      setDataset(ds);
      setQuote(await requestPrice(targetOrg.org_id, ds.dataset_id));
      setPaid(false);
      setStep("quote");
    } catch (e) {
      setError(quoteErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function continueToQuote() {
    if (me !== "signed-out") {
      await uploadAndQuote();
      return;
    }
    if (!checkedSessionRef.current) {
      setBusy(true);
      setError(null);
      try {
        const resolved = await platform.me();
        checkedSessionRef.current = true;
        setMe(resolved);
        const resolvedOrg = resolved.orgs[0];
        if (!resolvedOrg) return;
        await uploadAndQuote(resolvedOrg);
        return;
      } catch (e) {
        if (e instanceof PlatformError && e.status === 401) {
          checkedSessionRef.current = true;
          if (recipe) rememberReturn(`/train?recipe=${recipe.recipe_id}`);
          setAskSignIn(true);
        } else {
          setError((e as Error).message);
        }
        return;
      } finally {
        setBusy(false);
      }
    }
    if (recipe) rememberReturn(`/train?recipe=${recipe.recipe_id}`);
    setAskSignIn(true);
  }

  /** A quote runs out; the examples are already uploaded, so a new price needs only the dataset. */
  async function newQuote() {
    if (!org || !dataset) return;
    setBusy(true);
    setError(null);
    // The expired quote stays on screen (with its button off while busy) until the new one arrives, so a failure
    // leaves "Get a new price" there to try again.
    try {
      setQuote(await requestPrice(org.org_id, dataset.dataset_id));
      setPaid(false);
    } catch (e) {
      setError(quoteErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function waitForPaidAndStart(orderId: string, quoteId: string, isDistill: boolean, current: () => boolean) {
    if (!current()) return;
    setStep("starting");
    // Starting a job probes a device first, which can outlast one request. So after asking once, keep reading the order:
    // it shows the job id when the start finishes. Two minutes for the payment to arrive, six in all.
    let asked = false;
    for (let i = 0; i < (asked ? 180 : 60); i++) {
      if (!current()) return;
      const status = await train.orderStatus(orderId).catch(() => null);
      if (!current()) return;
      if (!isDistill && status?.job_id) return router.push(`/jobs/${status.job_id}`);
      if (status?.error === "QUOTE_EXPIRED" || status?.status === "REFUNDED") {
        setPaid(false);
        setError(t(status.error === "QUOTE_EXPIRED" ? "paidTooLate" : "orderRefunded"));
        setStep("quote");
        return;
      }
      if (!asked && (status?.status === "HELD" || status?.status === "SETTLED")) {
        setPaid(true);
        asked = true;
        if (isDistill) {
          try {
            const started = await examples.start(org!.org_id, orderId);
            if (!current()) return;
            return router.push(`/train/examples/${started.distillation_id}`);
          } catch (e) {
            if (!current()) return;
            if (e instanceof PlatformError && (e.code === "ALREADY_STARTED" || e.code === "OFFLINE")) {
              const list = await examples.list(org!.org_id).catch(() => []);
              if (!current()) return;
              const found = list.find((item) => item.order_id === orderId);
              if (found) return router.push(`/train/examples/${found.distillation_id}`);
              if (e.code === "OFFLINE") asked = false;
              else throw e;
            } else {
              throw e;
            }
          }
        } else {
          try {
            const job = await train.start(org!.org_id, quoteId);
            if (!current()) return;
            return router.push(`/jobs/${job.job_id}`);
          } catch (e) {
            if (!current()) return;
            if (!(e instanceof PlatformError && e.code === "OFFLINE")) throw e;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!current()) return;
    setError(t(asked ? "startSlow" : "paymentSlow"));
    setStep("quote");
  }

  async function pay() {
    if (!quote) return;
    const request = Symbol();
    paymentRequest.current = request;
    const current = () => paymentRequest.current === request;
    setBusy(true);
    setError(null);
    try {
      const order = await train.order(quote.quote_id);
      if (!current()) return;
      if (order.status === "HELD" || order.status === "SETTLED") {
        setPaid(true);
        await waitForPaidAndStart(order.order_id, quote.quote_id, fewActive, current);
        return;
      }
      // A refunded order is replaced with a new CREATED order. Start never authorizes a new payment.
      if (paid || order.status === "REFUNDED") {
        setPaid(false);
        setError(t("orderRefunded"));
        return;
      }
      const Razorpay = await loadCheckout({ failed: t("checkoutFailed"), offline: t("checkoutOffline") });
      if (!current()) return;
      setStep("paying");
      const checkout = new Razorpay({
        key: order.key_id,
        order_id: order.gateway_order_id,
        amount: order.amount_paise,
        currency: order.currency,
        name: "Ekido",
        description: recipe?.title ?? t("title"),
        theme: { color: "#FE5000" },
        handler: () => void waitForPaidAndStart(order.order_id, quote.quote_id, fewActive, current).catch((e) => {
          if (!current()) return;
          setError(quoteErrorMessage(e));
          setStep("quote");
        }),
        modal: { ondismiss: () => current() && setStep((s) => (s === "paying" ? "quote" : s)) },
      });
      checkout.on("payment.failed", () => {
        if (!current()) return;
        setError(t("paymentFailed"));
        setStep("quote");
      });
      checkout.open();
    } catch (e) {
      if (!current()) return;
      setError(quoteErrorMessage(e));
      setStep("quote");
    } finally {
      if (current()) setBusy(false);
    }
  }

  if (me === null && !error) return <Panel><SkeletonLines lines={4} /></Panel>;
  // Signed out is allowed up to the upload: a person can choose the task, read the format first. Signing in comes
  // last, in this page (askSignIn below). A signed-in person with no team yet names one here, in one field.
  if (me && me !== "signed-out" && !org)
    return (
      <Panel title={t("teamAtUploadTitle")} subtitle={t("teamAtUploadLead")}>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const name = teamName.trim();
            if (!name || busy) return;
            setBusy(true);
            setError(null);
            platform
              .createOrg(name)
              .then(() => platform.me())
              .then(setMe)
              .catch(() => setError(t("teamFailed")))
              .finally(() => setBusy(false));
          }}
        >
          <Field label={t("teamName")} placeholder={t("teamPlaceholder")} value={teamName} maxLength={80} onChange={(e) => setTeamName(e.target.value)} className="min-w-64 flex-1" />
          <button type="submit" className={buttonStyles("primary", "md")} disabled={busy || !teamName.trim()}>{t("teamCreate")}</button>
        </form>
        {error && <div className="mt-3"><ErrorState title={t("errorTitle")} detail={error} /></div>}
      </Panel>
    );

  const reviewSets = waitingSets.filter((s) => s.state === "REVIEW");
  const generatingSets = waitingSets.filter((s) => s.state === "GENERATING" || s.state === "APPROVED");
  const recipeTitleFor = (recipeId: string) => recipes?.find((r) => r.recipe_id === recipeId)?.title ?? recipeId;

  return (
    <div className="space-y-6">
      {reviewSets.length > 0 && (
        <Panel title={t("waitingSetsTitle", { count: reviewSets.length })} subtitle={t("waitingSetsLead")}>
          <ul className="space-y-2">
            {reviewSets.map((s) => (
              <li key={s.distillation_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning bg-surface-2 px-4 py-3 text-sm">
                <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
                  {t("waitingSetItem", { recipe: recipeTitleFor(s.recipe_id), n: s.generated_rows })}
                </span>
                <Link href={`/train/examples/${encodeURIComponent(s.distillation_id)}`} className={buttonStyles("primary", "sm")}>
                  {t("reviewSet")}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {generatingSets.length > 0 && (
        <Panel title={t("generatingSetTitle")} subtitle={t("generatingSetLead")}>
          <ul className="space-y-2">
            {generatingSets.map((s) => (
              <li key={s.distillation_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm">
                <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
                  {recipeTitleFor(s.recipe_id)} · {exampleText(`status.${s.state}`)}
                </span>
                <Link href={`/train/examples/${encodeURIComponent(s.distillation_id)}`} className={buttonStyles("secondary", "sm")}>
                  {t("openSet")}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <ol className="flex flex-wrap gap-2 text-sm" aria-label={t("stepsLabel")}>
        {(["recipe", "file", "quote"] as const).map((s, i) => (
          <li key={s} className={cx("rounded-full px-3 py-1", step === s || (s === "quote" && (step === "paying" || step === "starting")) ? "bg-ink text-surface" : "bg-surface-2 text-ink-2")}>
            {i + 1}. {t(`step.${s}`)}
          </li>
        ))}
      </ol>
      {error && <ErrorState title={t("errorTitle")} detail={error} />}

      {step === "recipe" && (
        <Panel title={t("recipeTitle")} subtitle={t("recipeLead")}>
          {!recipes ? (
            <SkeletonLines lines={4} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {recipes.map((r) => (
                <button
                  key={r.recipe_id}
                  type="button"
                  onClick={() => {
                    setRecipe(r);
                    setSelectedModel("qwen2.5-0.5b-instruct");
                    setPair(null);
                    setUseFewExamples(false);
                    setError(null);
                    setAskSignIn(false);
                    resetFile();
                    setStep("file");
                  }}
                  className="rounded-xl border border-line bg-surface p-4 text-left hover:border-ink"
                >
                  <span className="block font-semibold text-ink">{r.title}</span>
                  <span className="mt-1 block text-sm text-ink-2">{t("columns", { input: r.columns.input, answer: r.columns.answer })}</span>
                  <span className="mt-1 block text-sm text-ink-2">{r.quality_terms}</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      )}

      {step === "file" && recipe && (
        <Panel title={t("fileTitle", { recipe: recipe.title })} subtitle={fewActive ? t("fewFileLead", { ...recipe.columns, min: limits.min_test_rows }) : t("fileLead", { input: recipe.columns.input, answer: recipe.columns.answer })}>
          <div className="space-y-4">
            <p className="rounded-lg border border-warning bg-surface-2 p-3 text-sm text-ink">{t("privacyNote")}</p>
            {offersLarge && (
              <fieldset disabled={busy} className="space-y-2 rounded-xl border border-line p-4">
                <legend className="px-1 text-sm font-semibold">{t("modelChoice")}</legend>
                {(["qwen2.5-0.5b-instruct", "qwen2.5-1.5b-instruct"] as const).map((id) => (
                  <label key={id} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="base_model" value={id} checked={model === id}
                      disabled={!offersSmall && id === "qwen2.5-0.5b-instruct"} onChange={() => setSelectedModel(id)} />
                    {id === "qwen2.5-0.5b-instruct" ? t("smallModel") : t("largeModel")}
                  </label>
                ))}
              </fieldset>
            )}
            {recipe.few_examples === true && (
              <fieldset className="space-y-2 rounded-xl border border-line bg-surface-2 p-4">
                <legend className="px-1 text-sm font-semibold text-ink">{t("fewExamplesLegend")}</legend>
                <div className="space-y-2">
                  <div className="flex items-start gap-2.5">
                    <input
                      id={`${choiceId}-enough`}
                      type="radio"
                      name={`${choiceId}-examples`}
                      checked={!useFewExamples}
                      disabled={busy}
                      onChange={() => {
                        resetFile();
                        setPair(null);
                        setUseFewExamples(false);
                        setError(null);
                      }}
                      aria-describedby={`${choiceId}-enough-hint`}
                      className="mt-1"
                    />
                    <div className="min-w-0">
                      <label htmlFor={`${choiceId}-enough`} className="block text-sm font-medium text-ink">
                        {t("enoughExamples")}
                      </label>
                      <p id={`${choiceId}-enough-hint`} className="text-sm text-ink-2">
                        {t("enoughExamplesHint")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <input
                      id={`${choiceId}-few`}
                      type="radio"
                      name={`${choiceId}-examples`}
                      checked={useFewExamples}
                      disabled={busy}
                      onChange={() => {
                        resetFile();
                        setPair(null);
                        setUseFewExamples(true);
                        setError(null);
                      }}
                      aria-describedby={`${choiceId}-few-hint`}
                      className="mt-1"
                    />
                    <div className="min-w-0">
                      <label htmlFor={`${choiceId}-few`} className="block text-sm font-medium text-ink">
                        {t("onlyFewExamples")}
                      </label>
                      <p id={`${choiceId}-few-hint`} className="text-sm text-ink-2">
                        {t("onlyFewExamplesHint", { min: limits.min_train_rows, max: limits.max_train_rows, minTest: limits.min_test_rows })}
                      </p>
                    </div>
                  </div>
                </div>
              </fieldset>
            )}
            {recipe.labels.length > 0 && <p className="text-sm text-ink-2">{t("labels", { labels: recipe.labels.join(", ") })}</p>}
            {fewActive && (
              <label className="flex items-center gap-2 text-sm font-medium text-ink">
                <input type="checkbox" checked={pair !== null} disabled={busy} onChange={(event) => {
                  resetFile();
                  setError(null);
                  setPair(event.target.checked ? {} : null);
                }} />
                {t("separateFiles")}
              </label>
            )}
            {fewActive && pair ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {(["train", "test"] as const).map((side) => (
                  <fieldset key={side} className="min-w-0">
                    <legend className="mb-2 text-sm font-semibold text-ink">{t(side === "train" ? "splitTrain" : "splitTest")}</legend>
                    <DropZone accept={[".csv"]} maxBytes={20 * 1024 * 1024} chosen={pair[side]}
                      disabled={busy || reading !== null} onFile={(f) => void readFile(f, side)} />
                  </fieldset>
                ))}
              </div>
            ) : (
              <DropZone accept={[".csv"]} maxBytes={20 * 1024 * 1024} onFile={(f) => void readFile(f)} reading={reading} chosen={file} disabled={busy} />
            )}
            {!fewActive && recipe.recipe_id === "ticket-sorter-hinglish" && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface-2 p-3">
                <button type="button" className={buttonStyles("secondary", "md")} disabled={busy || reading !== null} onClick={() => void loadDemo()}>
                  {t("demoButton")}
                </button>
                <p className="text-sm text-ink-2">{t("demoNote")}</p>
              </div>
            )}
            {problems.length > 0 && (
              <div role="alert" className="rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                <p className="font-semibold">{t("problemsTitle", { count: problems.length })}</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {problems.slice(0, PROBLEMS_SHOWN).map((p, i) => (
                    <li key={i}>{t(p.key, { ...p.values, ...(p.values.split ? { split: t(p.values.split === "test" ? "splitTest" : "splitTrain") } : {}) })}</li>
                  ))}
                </ul>
                {problems.length > PROBLEMS_SHOWN && <p className="mt-1 text-ink-2">{t("problemsMore", { n: problems.length - PROBLEMS_SHOWN })}</p>}
                <p className="mt-2 text-ink-2">{t("problemsFix")}</p>
              </div>
            )}
            {rows && file && (
              <div className="space-y-3">
                <p className="text-sm text-ink">{t("rowsRead", { file: file.name, train: rows.train.length, test: rows.test.length })}</p>
                {tooFewForFew && (
                  <p role="alert" className="rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                    {t("tooFewForFew", { count: rows.train.length, min: limits.min_train_rows })}
                  </p>
                )}
                {tooManyForFew && (
                  <p role="alert" className="rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                    {t("tooManyForFew", { count: rows.train.length, max: limits.max_train_rows })}
                  </p>
                )}
                {tooFewTestForFew && (
                  <p role="alert" className="rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                    {t("tooFewTestForFew", { count: rows.test.length, minTest: limits.min_test_rows })}
                  </p>
                )}
                {stripping && <p role="status" className="text-sm text-ink-2">{t("piiChecking")}</p>}
                {!stripping && stripError && !keepOriginal && (
                  <div role="alert" className="space-y-2 rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                    <p>{t("piiLoadFailed")}</p>
                    <Button size="sm" disabled={busy} onClick={() => void runStrip(rows, recipe)}>{t("piiRetry")}</Button>
                  </div>
                )}
                {!stripping && stripResult && !keepOriginal && (
                  <div className="space-y-2">
                    {stripResult.removals.length === 0 ? (
                      <p role="status" className="text-sm text-ink">{t("piiNoneFound")}</p>
                    ) : (
                      <>
                        <p role="status" className="text-sm text-ink">
                          {t("piiRemovedSummary", {
                            items: PII_KINDS.filter((k) => stripResult.counts[k] > 0)
                              .map((k) => t(`piiCount.${k}`, { count: stripResult.counts[k] }))
                              .join(", "),
                          })}
                        </p>
                        <details className="rounded-lg border border-line bg-surface-2 p-3 text-sm">
                          <summary className="cursor-pointer font-semibold text-ink">
                            {t("piiPreviewSummary", { count: stripResult.removals.length })}
                          </summary>
                          <div className="mt-2 max-h-64 overflow-auto rounded border border-line bg-surface">
                            <table className="w-full text-left text-sm">
                              <thead className="sticky top-0 bg-surface-2 text-ink-2">
                                <tr>
                                  <th className="p-2">{t("piiColSplit")}</th>
                                  <th className="p-2">{t("piiColRow")}</th>
                                  <th className="p-2">{t("piiColColumn")}</th>
                                  <th className="p-2">{t("piiColKind")}</th>
                                  <th className="p-2">{t("piiColRemoved")}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-line">
                                {stripResult.removals.slice(0, PII_PREVIEW_LIMIT).map((r, i) => (
                                  <tr key={i}>
                                    <td className="p-2">{t(r.split === "test" ? "splitTest" : "splitTrain")}</td>
                                    <td className="p-2">{r.row + 1}</td>
                                    <td className="p-2">{r.column}</td>
                                    <td className="p-2">{t(`piiKindLabel.${r.type}`)}</td>
                                    <td className="p-2 font-mono">{r.original}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {stripResult.removals.length > PII_PREVIEW_LIMIT && (
                            <p className="mt-2 text-ink-2">{t("piiMore", { shown: PII_PREVIEW_LIMIT, total: stripResult.removals.length })}</p>
                          )}
                        </details>
                      </>
                    )}
                    <p className="text-sm text-ink-2">{t("piiSafetyNet")}</p>
                    {stripProblems.length > 0 && (
                      <div role="alert" className="rounded-lg border border-danger bg-surface-2 p-3 text-sm text-ink">
                        <p className="font-semibold">{t("piiProblemsTitle", { count: stripProblems.length })}</p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {stripProblems.slice(0, PROBLEMS_SHOWN).map((p, i) => (
                            <li key={i}>{t(p.key, { ...p.values, ...(p.values.split ? { split: t(p.values.split === "test" ? "splitTest" : "splitTrain") } : {}) })}</li>
                          ))}
                        </ul>
                        {stripProblems.length > PROBLEMS_SHOWN && <p className="mt-1 text-ink-2">{t("problemsMore", { n: stripProblems.length - PROBLEMS_SHOWN })}</p>}
                        <p className="mt-2 text-ink-2">{t("piiProblemsNote")}</p>
                      </div>
                    )}
                  </div>
                )}
                <div className={cx("space-y-2 rounded-lg border bg-surface-2 p-3 text-sm", keepOriginal ? "border-warning" : "border-line")}>
                  <label className="flex items-start gap-2 text-ink">
                    <input
                      type="checkbox"
                      checked={keepOriginal}
                      disabled={busy}
                      onChange={(e) => setKeepOriginal(e.target.checked)}
                      className="mt-1"
                    />
                    <span>{t("piiKeepLabel")}</span>
                  </label>
                  {keepOriginal && <p role="status" className="font-medium text-ink">{t("piiKeepWarning")}</p>}
                </div>
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-2 text-ink-2"><tr><th className="px-3 py-1.5">{recipe.columns.input}</th><th className="px-3 py-1.5">{recipe.columns.answer}</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {(keepOriginal || !stripResult ? rows : stripResult.rows).train.slice(0, 5).map((r, i) => (
                        <tr key={i}><td className="px-3 py-1.5 text-ink">{r[recipe.columns.input].slice(0, 120)}</td><td className="px-3 py-1.5 text-ink-2">{r[recipe.columns.answer].slice(0, 60)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Button disabled={busy} onClick={() => setStep("recipe")}>{t("back")}</Button>
              <button type="button" className={buttonStyles("primary", "md")} disabled={!uploadRows || busy} onClick={() => void continueToQuote()}>
                {busy ? t("uploading") : t("getQuote")}
              </button>
            </div>
            {askSignIn && me === "signed-out" && (
              <div className="space-y-3 rounded-xl border border-line bg-surface-2 p-4">
                <p className="font-semibold text-ink">{t("signInAtUpload")}</p>
                <p className="text-sm text-ink-2">{t("signInAtUploadLead")}</p>
                <SignInForm />
              </div>
            )}
          </div>
        </Panel>
      )}

      {(step === "quote" || step === "paying" || step === "starting") && dataset && (
        <Panel title={t("quoteTitle")} subtitle={t("quoteLead", { train: dataset.train_rows, test: dataset.test_rows })}>
          {offersLarge && <p className="mb-3 font-semibold">{model === "qwen2.5-1.5b-instruct" ? t("largeModel") : t("smallModel")}</p>}
          <QuoteCard
            quote={quote}
            paid={paid}
            payState={step === "quote" ? "idle" : step}
            busy={busy}
            startingLabel={quote?.distill ? t("writingStarting") : undefined}
            onPay={() => void pay()}
            onNewQuote={() => void newQuote()}
          />
          {recipe && quote && <CheckTimeNote task={recipe.task} testRows={dataset.test_rows} />}
        </Panel>
      )}
    </div>
  );
}

/** The quote's time is for training; the quality check comes after it and can take longer. */
function CheckTimeNote({ task, testRows }: { task: string; testRows: number }) {
  const t = useTranslations("train");
  const { minutes, longAnswers } = checkTime(task, testRows);
  return <p className="mt-3 text-sm text-ink-2">{t(longAnswers ? "checkTimeLong" : "checkTimeShort", { n: minutes })}</p>;
}
