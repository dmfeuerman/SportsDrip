import type { BoxTier } from "@/lib/api";

/**
 * DISPLAY ONLY.
 *
 * The old `PRIZE_BOXES` in this file was the authoritative reward table and the
 * client drew from it with `Math.random()` (AUDIT S3). The real table now lives
 * in `functions/src/lib/economy.ts`, server-side, where the user can't read or
 * influence it.
 *
 * What remains here is the wheel's face: labels, colours and the wait copy. If
 * these drift from the server table the wheel may land on a wedge whose number
 * doesn't match the payout, so keep the `credits` values in sync — but nothing
 * about the payout depends on this file being correct.
 */

export interface WheelSegment {
  credits: number;
  color: string;
}

export interface BoxDisplay {
  tier: BoxTier;
  label: string;
  waitHours: number;
  color: string;
  glowColor: string;
  emoji: string;
  segments: WheelSegment[];
}

export const BOX_DISPLAY: Record<BoxTier, BoxDisplay> = {
  bronze: {
    tier: "bronze",
    label: "Bronze Box",
    waitHours: 1,
    color: "#CD7F32",
    glowColor: "#FF9A3C",
    emoji: "📦",
    segments: [
      { credits: 100, color: "#8B4513" },
      { credits: 200, color: "#A0522D" },
      { credits: 250, color: "#CD7F32" },
      { credits: 100, color: "#8B4513" },
      { credits: 350, color: "#D2691E" },
      { credits: 200, color: "#A0522D" },
      { credits: 500, color: "#FF8C00" },
      { credits: 100, color: "#8B4513" },
    ],
  },
  silver: {
    tier: "silver",
    label: "Silver Box",
    waitHours: 4,
    color: "#9E9E9E",
    glowColor: "#E0E0E0",
    emoji: "🎁",
    segments: [
      { credits: 350, color: "#607D8B" },
      { credits: 500, color: "#78909C" },
      { credits: 650, color: "#90A4AE" },
      { credits: 350, color: "#607D8B" },
      { credits: 900, color: "#B0BEC5" },
      { credits: 500, color: "#78909C" },
      { credits: 1250, color: "#CFD8DC" },
      { credits: 350, color: "#607D8B" },
    ],
  },
  gold: {
    tier: "gold",
    label: "Gold Box",
    waitHours: 12,
    color: "#FFD700",
    glowColor: "#FFEC6E",
    emoji: "🏆",
    segments: [
      { credits: 1000, color: "#B8860B" },
      { credits: 1500, color: "#DAA520" },
      { credits: 2000, color: "#C9A227" },
      { credits: 1000, color: "#B8860B" },
      { credits: 3000, color: "#FFC107" },
      { credits: 1500, color: "#DAA520" },
      { credits: 5000, color: "#E0B400" },
      { credits: 1000, color: "#B8860B" },
    ],
  },
};

export const BOX_TIERS: BoxTier[] = ["bronze", "silver", "gold"];

/**
 * Published odds, mirroring functions/src/lib/economy.ts PRIZE_BOXES weights
 * (the server is authoritative). Shown on the Prizes screen.
 */
export const BOX_ODDS: Record<BoxTier, Array<{ credits: number; pct: number }>> = (() => {
  const w: Record<BoxTier, Array<[number, number]>> = {
    bronze: [[100, 9], [200, 4], [250, 2], [350, 1], [500, 1]],
    silver: [[350, 9], [500, 4], [650, 2], [900, 1], [1250, 1]],
    gold: [[1000, 9], [1500, 4], [2000, 2], [3000, 1], [5000, 1]],
  };
  const out = {} as Record<BoxTier, Array<{ credits: number; pct: number }>>;
  for (const t of Object.keys(w) as BoxTier[]) {
    const total = w[t].reduce((s, [, x]) => s + x, 0);
    out[t] = w[t].map(([credits, x]) => ({ credits, pct: (x / total) * 100 }));
  }
  return out;
})();

/** Mirrors functions/src/callable/prizes.ts PITY_AFTER. */
export const BOX_PITY_AFTER = 15;

/** The daily free bet, before the streak bonus. Mirrors functions/src/callable/dailyPick.ts FREE_BET_STAKE. */
export const FREE_BET_STAKE = 2_500;
