import { getRequestConfig } from "next-intl/server";

/*
 * Every piece of visible text lives in messages/<locale>.json (ticket C21). English is the only language served for
 * now: hi.json is still a copy of en.json until each string has a reviewed Hindi translation, and there is no
 * language switcher yet.
 *
 * The locale is deliberately not read from a cookie here. The app uses Next.js cache components, and reading a
 * cookie in the root layout makes every page request-time and fails static prerendering. When the switcher arrives,
 * read the `ekido-locale` cookie inside a Suspense boundary (or move the locale into the URL).
 */
export const LOCALES = ["en", "hi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/** Dates read the same on the server and in every browser. Without it they follow the server's clock, which runs on UTC. */
export const TIME_ZONE = "Asia/Kolkata";

function mergeMessages(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const fallback = base[key];
    out[key] =
      value && typeof value === "object" && !Array.isArray(value) && fallback && typeof fallback === "object" && !Array.isArray(fallback)
        ? mergeMessages(fallback as Record<string, unknown>, value as Record<string, unknown>)
        : value;
  }
  return out;
}

export default getRequestConfig(async () => {
  const locale: Locale = DEFAULT_LOCALE;
  const fallback = (await import(`../../messages/${DEFAULT_LOCALE}.json`)).default;
  if (locale === DEFAULT_LOCALE) return { locale, timeZone: TIME_ZONE, messages: fallback };
  const chosen = (await import(`../../messages/${locale}.json`)).default;
  // Missing keys (such as untranslated legal pages) fall back to English.
  return { locale, timeZone: TIME_ZONE, messages: mergeMessages(fallback, chosen) };
});
