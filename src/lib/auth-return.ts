/*
 * Where to go after email sign-in. A person who starts on /train and is asked to sign in at upload should come back to
 * /train with the same task, not land on Settings; the same for /assistant and /models. The sign-in link may open in another
 * tab, so this is kept in localStorage (not sessionStorage), for ten minutes, and only these three pages are ever followed.
 */
const KEY = "ekido.signin-return";
const KEEP_MS = 10 * 60 * 1000;

export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^\/(assistant|models|train(\?recipe=[a-z0-9-]{1,64})?)$/.test(value) ? value : null;
}

export function rememberReturn(path: string, now = Date.now(), storage: Pick<Storage, "setItem"> = window.localStorage): void {
  const safe = safeReturnPath(path);
  if (!safe) return;
  try {
    storage.setItem(KEY, JSON.stringify({ path: safe, at: now }));
  } catch {
    /* storage blocked: the person lands on Settings as before */
  }
}

/** The remembered path, once: it is removed whether or not it is still fresh. */
export function takeReturn(now = Date.now(), storage: Pick<Storage, "getItem" | "removeItem"> = window.localStorage): string | null {
  try {
    const raw = storage.getItem(KEY);
    storage.removeItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof parsed.at !== "number" || now - parsed.at > KEEP_MS || parsed.at > now + 60_000) return null;
    return safeReturnPath(parsed.path);
  } catch {
    return null;
  }
}
