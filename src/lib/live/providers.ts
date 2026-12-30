/** How long a server that said "private" is left alone before asking again. */
export const PRIVATE_RECHECK_MS = 5 * 60_000;

/** Seconds from a Retry-After header, or a safe default when it is missing or unreadable. */
export function retryAfterMs(value: string | null | undefined, fallbackMs = 30_000): number {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 600) * 1000 : fallbackMs;
}
