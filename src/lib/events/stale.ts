/*
 * "Live" must mean something is happening now. The Coordinator keeps every job it has ever run, and a live page opens the
 * newest one, so on a server that is idle the page replayed a job from days ago under a green "Live" badge. A job that is
 * really running reports something every few seconds, so a job whose last event is old is the last job on this server, not a
 * running one, whatever state it ended in (a stuck VALIDATING job counts too).
 */

/** How old the last event may be before the job is shown as "the last job" instead of live. Six hours. */
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

export type Staleness = { stale: false } | { stale: true; ageMs: number; days: number; hours: number; at: Date };

/**
 * Whether the newest event of the job on screen is too old to call the job live.
 * `lastEventAt` is the reducer's `now` (an ISO time or null when nothing has arrived); `nowMs` is the clock, passed in so this is testable.
 * No events yet is not stale: the page is still connecting.
 */
export function staleness(lastEventAt: string | null, nowMs: number): Staleness {
  if (!lastEventAt) return { stale: false };
  const at = Date.parse(lastEventAt);
  if (!Number.isFinite(at)) return { stale: false };
  const ageMs = Math.max(0, nowMs - at);
  if (ageMs < STALE_AFTER_MS) return { stale: false };
  return { stale: true, ageMs, days: Math.floor(ageMs / 86_400_000), hours: Math.floor(ageMs / 3_600_000), at: new Date(at) };
}
