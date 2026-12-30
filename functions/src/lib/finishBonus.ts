import { applyCredits, db } from "./economy";
import type { LeagueResultDoc } from "./leagueLifecycle";
import { writeNotification } from "./notify";
import { simpleNotification } from "./notifyModel";
import { weekKey } from "./weekly";

/** Credits for 1st, 2nd and 3rd in a league people actually played. */
export const FINISH_BONUS = [3_000, 1_500, 750] as const;
/** Players with at least this many results count as having played. */
export const FINISH_MIN_PICKS = 3;
export const FINISH_MIN_PLAYERS = 3;

/**
 * House bonus for finishing well, on top of any pot. Needs three players with three
 * results each, and pays each player at most once a week (the ledger key is the week), so
 * a string of empty leagues can't farm it.
 */
export async function payFinishBonus(leagueId: string, now: number): Promise<number> {
  const league = await db.collection("leagues").doc(leagueId).get();
  const results = (league.get("results") as LeagueResultDoc[] | undefined) ?? [];
  const members = (league.get("members") as Record<string, { betsWon?: number; betsLost?: number; betsPush?: number }> | undefined) ?? {};
  const played = new Set(
    Object.entries(members)
      .filter(([, m]) => (m.betsWon ?? 0) + (m.betsLost ?? 0) + (m.betsPush ?? 0) >= FINISH_MIN_PICKS)
      .map(([uid]) => uid)
  );
  if (league.get("status") !== "ended" || played.size < FINISH_MIN_PLAYERS) return 0;
  const name = (league.get("name") as string | undefined) ?? "your league";
  let paid = 0;
  for (const r of results) {
    const bonus = FINISH_BONUS[r.rank - 1];
    if (!bonus || !played.has(r.memberId)) continue;
    const did = await db.runTransaction(async (tx) => {
      const balance = await applyCredits(tx, r.memberId, {
        delta: bonus,
        type: "league_finish",
        idempotencyKey: `league_finish_${weekKey(now)}`,
        ref: leagueId,
        note: `#${r.rank} in ${name}`,
      });
      if (balance === null) return false;
      writeNotification(
        tx,
        r.memberId,
        simpleNotification({
          id: `finish_${leagueId}`,
          type: "league_payout",
          title: `#${r.rank} finish bonus`,
          body: `+${bonus.toLocaleString("en-US")} credits from the house for ${name}.`,
          now,
          delta: bonus,
          balanceAfter: balance,
          leagueId,
          leagueName: name,
        })
      );
      return true;
    });
    if (did) paid++;
  }
  return paid;
}
