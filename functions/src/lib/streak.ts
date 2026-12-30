/**
 * Daily pick streak tracking in server time (America/New_York).
 *
 * Counts consecutive calendar days with at least one placed bet and computes
 * the small prize-box streak bonus (kept small so store prices stay out of
 * reach of box openings alone).
 */

import type { BoxTier } from "./economy";

export interface StreakState {
  count: number;
  longest: number;
  lastDay: string;
  /** Banked freezes (0-2). Each covers one missed day; one is earned every 7 days of streak. */
  freezes?: number;
  /**
   * One missed day: two qualifying actions on `day` restore the
   * old streak (+1) instead of resetting it. `from` is the streak being repaired.
   */
  repairPending?: { day: string; needed: number; done: number; from: number } | null;
}

export const REPAIR_ACTIONS = 2;
export const MAX_FREEZES = 2;
/** Streak days per freeze earned. */
export const FREEZE_EVERY = 7;

export const STREAK_MILESTONES = [7, 30, 100] as const;

/** Formats epoch ms as YYYY-MM-DD in America/New_York. */
export function nyDay(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return 0;
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** YYYY-MM-DD days strictly between `a` and `b`. */
export function daysBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let n = dayNumber(a) + 1; n < dayNumber(b); n++) out.push(new Date(n * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/** Freezes banked. Players who have never had the field start with one. */
export function freezesOf(s: Partial<StreakState> | null | undefined): number {
  const n = s?.freezes;
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(MAX_FREEZES, Math.floor(n))) : 1;
}

/**
 * Advances a user's daily pick streak when a qualifying action happens at `now`.
 * Multiple actions on the same ET day keep `count` unchanged, except while a
 * repair is pending (the second action that day completes it).
 * `emptyDays`: days with no featured game (dailyPick/{day}.empty) — neutral, not missed.
 */
export function advanceStreak(
  current: Partial<StreakState> | null | undefined,
  now: number,
  opts: { emptyDays?: ReadonlySet<string> } = {}
): StreakState {
  const today = nyDay(now);
  const prevDay = current?.lastDay ?? "";
  const prevCount = Math.max(0, Math.floor(current?.count ?? 0));
  const prevLongest = Math.max(prevCount, Math.floor(current?.longest ?? 0));
  let freezes = freezesOf(current);
  const repair = current?.repairPending ?? null;

  if (prevDay === today && prevCount > 0) {
    if (repair && repair.day === today) {
      const done = repair.done + 1;
      if (done >= repair.needed) {
        const count = repair.from + 1;
        return { count, longest: Math.max(prevLongest, count), lastDay: today, freezes, repairPending: null };
      }
      return { count: prevCount, longest: prevLongest, lastDay: today, freezes, repairPending: { ...repair, done } };
    }
    return { count: prevCount, longest: prevLongest, lastDay: today, freezes, repairPending: null };
  }

  const empty = opts.emptyDays;
  const skipped = prevDay && empty ? daysBetween(prevDay, today).filter((d) => empty.has(d)).length : 0;
  const diff = prevDay ? dayNumber(today) - dayNumber(prevDay) - skipped : 999;
  let count: number;
  let repairPending: StreakState["repairPending"] = null;
  const missed = diff - 1;
  if (diff === 1 && prevCount > 0) count = prevCount + 1;
  else if (missed > 0 && prevCount > 0 && missed <= freezes) {
    // Banked freezes cover the gap: the streak carries on as if nothing was missed.
    freezes -= missed;
    count = prevCount + 1;
  }
  else if (diff === 2 && prevCount > 0) {
    // One missed day: start at 1, but a second action today restores the old streak.
    count = 1;
    repairPending = { day: today, needed: REPAIR_ACTIONS, done: 1, from: prevCount };
  } else count = 1;
  const longest = Math.max(prevLongest, count);
  if (count > 1 && count % FREEZE_EVERY === 0) freezes = Math.min(MAX_FREEZES, freezes + 1);
  return { count, longest, lastDay: today, freezes, repairPending };
}

/**
 * Qualifying actions per day, kept beside the streak so a cancelled pick can give its
 * credit back. `prev` is the streak just before the first action of `day`.
 */
export interface StreakLog {
  day: string;
  prev: Partial<StreakState> | null;
  /** NY day -> qualifying actions still standing (last LOG_DAYS days). */
  counts: Record<string, number>;
}
const LOG_DAYS = 8;

/** advanceStreak plus the log update. Write both: { streak, streakLog }. */
export function recordStreakAction(
  current: Partial<StreakState> | null | undefined,
  log: Partial<StreakLog> | null | undefined,
  now: number,
  opts: { emptyDays?: ReadonlySet<string> } = {}
): { streak: StreakState; streakLog: StreakLog } {
  const day = nyDay(now);
  const streak = advanceStreak(current, now, opts);
  const counts = Object.fromEntries(Object.entries(log?.counts ?? {}).filter(([d]) => dayNumber(day) - dayNumber(d) < LOG_DAYS));
  const first = log?.day !== day;
  counts[day] = (first ? 0 : (counts[day] ?? 0)) + 1;
  return { streak, streakLog: { day, prev: first ? (current ?? null) : (log?.prev ?? null), counts } };
}

/**
 * Takes one action on `day` back (its pick was cancelled), so placing and cancelling
 * can't keep a streak going. Null when there is nothing to undo (older than the log).
 */
export function undoStreakAction(
  current: Partial<StreakState> | null | undefined,
  log: Partial<StreakLog> | null | undefined,
  day: string,
  opts: { emptyDays?: ReadonlySet<string> } = {}
): { streak: StreakState; streakLog: StreakLog } | null {
  const had = log?.counts?.[day] ?? 0;
  if (!current || !log?.day || had <= 0) return null;
  const left = had - 1;
  const counts = { ...log.counts, [day]: left };
  const base = (s: Partial<StreakState> | null | undefined): StreakState => ({
    count: Math.max(0, Math.floor(s?.count ?? 0)),
    longest: Math.max(0, Math.floor(s?.longest ?? 0)),
    lastDay: s?.lastDay ?? "",
    freezes: freezesOf(s),
    repairPending: s?.repairPending ?? null,
  });
  if (log.day === day) {
    // Replay the day from where it started, without the cancelled action.
    let s: Partial<StreakState> | null = log.prev ?? null;
    for (let i = 0; i < left; i++) s = advanceStreak(s, Date.parse(`${day}T17:00:00Z`), opts);
    return { streak: base(s), streakLog: { day: left > 0 ? day : "", prev: left > 0 ? (log.prev ?? null) : null, counts } };
  }
  // An earlier day of a run that has moved on: that day no longer counts toward the length.
  const s = base(current);
  return { streak: left > 0 ? s : { ...s, count: Math.max(1, s.count - 1) }, streakLog: { day: log.day, prev: log.prev ?? null, counts } };
}

/**
 * Returns the active streak length at `now` (0 once more days were missed than
 * the player's freezes cover).
 */
export function activeStreakCount(
  current: Partial<StreakState> | null | undefined,
  now: number
): number {
  if (!current?.lastDay || !(current.count && current.count > 0)) return 0;
  const diff = dayNumber(nyDay(now)) - dayNumber(current.lastDay);
  return diff >= 0 && diff - 1 <= freezesOf(current) ? Math.floor(current.count) : 0;
}

/**
 * Small streak bonus added to a prize box claim.
 * Capped at 7 days (+70 bronze, +175 silver, +350 gold), in step with the box payouts.
 */
/** Free-bet stake bonus per active streak day, capped like the box bonus. */
export const FREE_BET_STREAK_PER_DAY = 100;
export function freeBetStreakBonus(streakDays: number): number {
  return streakDays < 1 ? 0 : Math.min(streakDays, 7) * FREE_BET_STREAK_PER_DAY;
}

export function streakBonusFor(tier: BoxTier, streakDays: number): number {
  if (streakDays < 1) return 0;
  const capped = Math.min(streakDays, 7);
  const perDay = tier === "gold" ? 50 : tier === "silver" ? 25 : 10;
  return capped * perDay;
}
