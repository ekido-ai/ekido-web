import { PlatformError } from "@/lib/platform/api";

/*
 * What a refused request means for the person, and what to do next. The API's own sentence is kept only when it is one we wrote for
 * people (a code we know below says so); anything else gets the plain cause and the next step. `t` is the "errors" translator.
 */
type T = (key: string, values?: Record<string, string | number>) => string;

const BY_CODE: Record<string, string> = {
  OFFLINE: "offline",
  SIGN_IN_REQUIRED: "signIn",
  ASSISTANT_NOT_ENABLED: "assistantOff",
  ASSISTANT_PAUSED: "assistantPaused",
  ASSISTANT_BUSY: "assistantBusy",
  ASSISTANT_UNAVAILABLE: "assistantDown",
  NOT_READY: "notReady",
  INVALID_KEY: "badKey",
  RATE_LIMITED: "slowDown",
};

export function explainError(error: unknown, t: T): string {
  if (!(error instanceof PlatformError)) return t("unknown");
  const key = BY_CODE[error.code];
  if (key) return t(key, { seconds: error.retryAfter ?? 5 });
  if (error.status === 401) return t("signIn");
  if (error.status === 403) return t("noAccess");
  if (error.status === 404) return t("missing");
  if (error.status === 429) return t("slowDown", { seconds: error.retryAfter ?? 5 });
  if (error.status >= 500 || error.status === 0) return t("serverBusy");
  return error.message ? `${t("refused")} ${error.message}` : t("refused");
}
