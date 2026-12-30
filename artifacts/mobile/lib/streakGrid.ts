/**
 * Weekly W/L grid for the Daily Pick, shared to league chat as text.
 * 🟩 won · 🟥 lost · 🟨 push · ⬜ no pick / pending. Monday-start week in ET,
 * matching the H2H week.
 */

export type DailyResult = "won" | "lost" | "push" | null;

const DAY = 86_400_000;

export function nyDayOf(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** The 7 ET days (YYYY-MM-DD) of the Monday-start week containing `now`. */
export function weekDays(now: number): string[] {
  const today = nyDayOf(now);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const utc = Date.UTC(y, m - 1, d);
  const dow = (new Date(utc).getUTCDay() + 6) % 7; // Mon = 0
  return Array.from({ length: 7 }, (_, i) => new Date(utc + (i - dow) * DAY).toISOString().slice(0, 10));
}

export function weekGrid(results: Record<string, DailyResult | undefined>, now: number): string {
  return weekDays(now)
    .map((day) => {
      const r = results[day];
      return r === "won" ? "🟩" : r === "lost" ? "🟥" : r === "push" ? "🟨" : "⬜";
    })
    .join("");
}

export function weekRecord(results: Record<string, DailyResult | undefined>, now: number): { w: number; l: number } {
  let w = 0;
  let l = 0;
  for (const d of weekDays(now)) {
    if (results[d] === "won") w++;
    else if (results[d] === "lost") l++;
  }
  return { w, l };
}

/** Freezes banked; players who have never had the field start with one (functions/src/lib/streak.ts). */
export function freezesOf(s: { freezes?: number } | null | undefined): number {
  const n = s?.freezes;
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(2, Math.floor(n))) : 1;
}

/** Whether the streak still stands at `now`: picked today or yesterday, or the missed days are covered by freezes. */
export function streakAliveAt(s: { count?: number; lastDay?: string; freezes?: number } | null | undefined, now: number): boolean {
  if (!s?.lastDay || !(s.count && s.count > 0)) return false;
  const days = Math.round((Date.parse(`${nyDayOf(now)}T00:00:00Z`) - Date.parse(`${s.lastDay}T00:00:00Z`)) / DAY);
  return days >= 0 && days - 1 <= freezesOf(s);
}
