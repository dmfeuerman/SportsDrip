import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { db, requireAuth } from "../lib/economy";
import { arenaPlayerRef, arenaWeekRef, botScores, ensureArenaEntry, weekKey } from "../lib/arena";
import { clanRef } from "../lib/clans";
import { startWar } from "../scheduled/arena";

/**
 * Puts the caller in this week's Global League (a no-op once they're in) and returns where
 * they stand overall. Also marks their clan active and gives it a war if it has none.
 */
export const arenaCheckIn = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const now = Date.now();
  const week = weekKey(now);
  await ensureArenaEntry(uid, week);
  const [me, wk, user] = await Promise.all([arenaPlayerRef(week, uid).get(), arenaWeekRef(week).get(), db.collection("users").doc(uid).get()]);
  const points = (me.get("points") as number | undefined) ?? 0;
  const players = arenaWeekRef(week).collection("players");
  const [above, total] = await Promise.all([players.where("points", ">", points).count().get(), players.count().get()]);

  const clanId = user.get("clan.id") as string | undefined;
  if (clanId) {
    await (async () => {
      const clan = await clanRef(clanId).get();
      if (!clan.exists) return;
      if (((clan.get("lastActiveAt") as number | undefined) ?? 0) < now - 6 * 3_600_000) await clan.ref.update({ lastActiveAt: now });
      // The Monday pairing has been and gone without this clan (it was idle): play the CPU team.
      if (clan.get("warWeek") !== week && wk.get("warsOpened")) await startWar(week, [clanId], now, botScores(wk.get("bots")), now);
    })().catch((err) => logger.warn("clan check-in", { clanId, error: String(err) }));
  }
  return { ok: true as const, week, rank: above.data().count + 1, players: total.data().count };
});
