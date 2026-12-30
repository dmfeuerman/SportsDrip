import { onCall, HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { z } from "zod";
import { applyCredits, db, FieldValue, requireAuth } from "../lib/economy";
import { requirePricedMarket } from "../lib/pricing";
import { checkPlayLimits } from "../lib/playLimits";
import { nyDay, recordStreakAction, undoStreakAction, type StreakLog, type StreakState } from "../lib/streak";
import { arenaPlacement, arenaRelease } from "../lib/arena";
import { recentEmptyDays } from "../lib/streakDays";
import { fetchGames, type Sport } from "../lib/sportsProvider";
import { writeChangedGamesWithTransitions } from "../scheduled/syncGames";
import { handleGameTransition, settleBetsForGame, settleLeagueBetsForGame } from "../scheduled/settleBets";
import { settleSlipParlaysForGame } from "./slipParlays";
import { settleChallengesForGame } from "../lib/challengeSettlement";

const MIN_STAKE = 10;
const MAX_STAKE = 1_000_000;

const PlaceBetInput = z
  .object({
    gameId: z.string().min(1),
    side: z.enum(["home", "away"]).optional(),
    market: z.enum(["ml", "spread", "total"]).optional(),
    selection: z.enum(["home", "away", "over", "under"]).optional(),
    stake: z.number().int().min(MIN_STAKE).max(MAX_STAKE),
    /** Client-generated UUID. Same key = same bet, however many times it's sent. */
    idempotencyKey: z.string().min(8).max(64),
    /** Decimal odds the user was shown. Optional so older clients keep working. */
    expectedOdds: z.number().positive().max(100).optional(),
    /** Spread or total line the user was shown. Rejects if it moved > 0.5. */
    expectedLine: z.number().finite().optional(),
    /** Optional head-to-head challenge against a friend. */
    opponentUid: z.string().min(1).optional(),
    /** Clan war: who this pick attacks (a member of the other clan, or a CPU player). */
    target: z.string().min(1).max(128).optional(),
  })
  .refine((v) => !!(v.selection || v.side), {
    message: "Pick a side or selection.",
  });

/**
 * Places a bet. Everything that used to be decided on the device is decided
 * here (S2):
 *
 *  - the stake is debited inside a transaction that cannot go negative (B9)
 *  - the odds and line are read from the server's cached game document, not
 *    sent by the client, so a patched bundle can't claim 50x
 *  - supports moneyline ("ml"), point spread ("spread", 1.91x), and game total
 *    ("total", 1.91x), with a 0.5-point line freeze guard
 *  - the game must exist, not be disrupted, and still be `upcoming`
 *  - `idempotencyKey` makes a double-tap or a network retry a no-op (B10)
 *  - updates the user's America/New_York daily pick streak
 */
export const placeBet = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = PlaceBetInput.parse(req.data);

  const betId = `${uid}_${input.idempotencyKey}`;
  const betRef = db.collection("bets").doc(betId);
  const gameRef = db.collection("games").doc(input.gameId);
  const userRef = db.collection("users").doc(uid);

  const emptyDays = await recentEmptyDays();
  return db.runTransaction(async (tx) => {
    const [existing, gameSnap, userSnap] = await Promise.all([
      tx.get(betRef),
      tx.get(gameRef),
      tx.get(userRef),
    ]);

    if (existing.exists) {
      return { ok: true, betId, duplicate: true, balance: null };
    }

    if (!gameSnap.exists) throw new HttpsError("not-found", "That game is no longer available.");

    const status = gameSnap.get("status") as string;
    if (status !== "upcoming") {
      throw new HttpsError("failed-precondition", "Betting is closed for this game.");
    }

    const now = Date.now();
    const limitUpdate = checkPlayLimits(userSnap, now);
    const startsAt = (gameSnap.get("startsAt") as number | undefined) ?? 0;
    if (startsAt && startsAt < now) {
      throw new HttpsError("failed-precondition", "This game has already started.");
    }

    const priced = requirePricedMarket(gameSnap, input);

    if (input.opponentUid) {
      const friendship = await tx.get(
        db
          .collection("friendships")
          .doc(uid < input.opponentUid ? `${uid}_${input.opponentUid}` : `${input.opponentUid}_${uid}`)
      );
      if (!friendship.exists) {
        throw new HttpsError("permission-denied", "You can only challenge friends.");
      }
    }

    const slot = await arenaPlacement(tx, userSnap, { uid, betId, game: gameSnap, startsAt, odds: priced.odds, target: input.target, now });

    const balance = await applyCredits(tx, uid, {
      delta: -input.stake,
      type: "bet_stake",
      idempotencyKey: `bet_stake_${input.idempotencyKey}`,
      ref: betId,
      note: `${priced.label} vs ${priced.opponentAbbr}`,
    });

    const prevStreak = userSnap.get("streak") as Partial<StreakState> | undefined;
    const { streak, streakLog } = recordStreakAction(prevStreak, userSnap.get("streakLog") as StreakLog | undefined, now, { emptyDays });

    tx.set(betRef, {
      ...slot?.bet,
      id: betId,
      uid,
      gameId: input.gameId,
      sport: gameSnap.get("sport"),
      market: priced.market,
      selection: priced.selection,
      side: priced.side,
      line: priced.line,
      label: priced.label,
      teamName: priced.teamName,
      teamAbbr: priced.teamAbbr,
      teamColor: priced.teamColor,
      opponentAbbr: priced.opponentAbbr,
      stake: input.stake,
      odds: priced.odds,
      potentialPayout: Math.round(input.stake * priced.odds),
      status: "pending",
      startsAt: startsAt || null,
      opponentUid: input.opponentUid ?? null,
      placedAt: FieldValue.serverTimestamp(),
      settledAt: null,
    });

    tx.update(userRef, {
      "stats.betsPlaced": FieldValue.increment(1),
      "stats.creditsStaked": FieldValue.increment(input.stake),
      streak,
      streakLog,
      ...limitUpdate,
      ...slot?.user,
    });
    slot?.write();

    return { ok: true, betId, duplicate: false, balance, streak: streak.count, arena: !!slot };
  });
});

/** Update fields that take a cancelled pick's streak credit back. */
export function undoFor(user: FirebaseFirestore.DocumentSnapshot, placedAt: unknown, emptyDays: ReadonlySet<string>): Record<string, unknown> {
  const at = typeof placedAt === "number" ? placedAt : ((placedAt as { toMillis?: () => number } | null)?.toMillis?.() ?? null);
  if (at === null) return {};
  const undone = undoStreakAction(user.get("streak") as Partial<StreakState> | undefined, user.get("streakLog") as StreakLog | undefined, nyDay(at), { emptyDays });
  return undone ? { streak: undone.streak, streakLog: undone.streakLog } : {};
}

/**
 * Cancels a still-unsettled bet on a game that hasn't started, refunding the
 * stake. There was no cancel path at all before (§4).
 */
export const cancelBet = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const betId = z.string().min(1).parse(req.data?.betId);

  const betRef = db.collection("bets").doc(betId);
  const emptyDays = await recentEmptyDays();

  return db.runTransaction(async (tx) => {
    const [bet, user] = await Promise.all([tx.get(betRef), tx.get(db.collection("users").doc(uid))]);
    if (!bet.exists) throw new HttpsError("not-found", "Bet not found.");
    if (bet.get("uid") !== uid) throw new HttpsError("permission-denied", "Not your bet.");
    if (bet.get("status") !== "pending") {
      throw new HttpsError("failed-precondition", "That bet is already settled.");
    }

    // Cancellable only before kickoff. The game's status lags the real start (the
    // sync runs every couple of minutes), so the scheduled start time decides too;
    // and a game we can't find is treated as started, never as cancellable.
    const game = await tx.get(db.collection("games").doc(bet.get("gameId") as string));
    const startsAt = game.exists ? ((game.get("startsAt") as number | undefined) ?? 0) : 0;
    if (!game.exists || game.get("status") !== "upcoming" || !startsAt || startsAt <= Date.now()) {
      throw new HttpsError("failed-precondition", "The game has started — this bet is locked in.");
    }

    const stake = bet.get("stake") as number;
    const arena = await arenaRelease(tx, user, bet);
    const balance = await applyCredits(tx, uid, {
      delta: stake,
      type: "bet_refund",
      idempotencyKey: `bet_cancel_${betId}`,
      ref: betId,
      note: "Cancelled before kickoff",
    });

    tx.update(betRef, { status: "cancelled", settledAt: FieldValue.serverTimestamp() });
    // A cancelled free bet gives the day's free bet back.
    const freeDay = bet.get("freeDay") as string | undefined;
    if (bet.get("freeBet") === true && freeDay) tx.delete(db.collection("users").doc(uid).collection("freeBets").doc(freeDay));
    tx.update(db.collection("users").doc(uid), {
      "stats.betsPlaced": FieldValue.increment(-1),
      "stats.creditsStaked": FieldValue.increment(-stake),
      ...undoFor(user, bet.get("placedAt"), emptyDays),
      ...arena.user,
    });
    arena.write();

    return { ok: true, balance };
  });
});

const KNOWN_SPORTS: ReadonlySet<Sport> = new Set(["NFL", "NBA", "MLB", "NHL", "NCAAF", "NCAAB", "Soccer"]);
const SPORT_REFRESH_COOLDOWN_MS = 60_000;

/**
 * Low-cost on-load settlement check for the signed-in user's pending bets.
 *
 * 1. Queries only this user's pending bets/leagueBets/slipParlays/challenges
 *    using existing Firestore indexes (early-exits with 0 game reads & 0 API
 *    calls if none have started yet).
 * 2. Batches a single db.getAll() on only those unique game docs.
 * 3. Refreshes only the 1–2 sports that have started non-final games, gated by
 *    a 60s per-sport cooldown in meta/sportsSync to prevent duplicate fetches.
 * 4. Settles any game that is final (or just transitioned to final) so the
 *    user's hit/loss notification popup arrives immediately.
 */
export const checkMyPendingBets = onCall({ region: "us-central1", timeoutSeconds: 60 }, async (req) => {
  const uid = requireAuth(req.auth);
  const now = Date.now();

  const [mainSnap, leagueSnap, slipSnap, chSnap] = await Promise.all([
    db.collection("bets").where("uid", "==", uid).where("status", "==", "pending").limit(50).get(),
    db.collectionGroup("leagueBets").where("uid", "==", uid).orderBy("placedAt", "desc").limit(25).get(),
    db.collection("slipParlays").where("uid", "==", uid).orderBy("placedAt", "desc").limit(20).get(),
    db.collection("challenges").where("participants", "array-contains", uid).orderBy("createdAtMs", "desc").limit(20).get(),
  ]);

  type Need = { main: boolean; league: boolean; slip: boolean; challenge: boolean; sport: Sport | null };
  const needs = new Map<string, Need>();
  const addNeed = (gameId: unknown, kind: keyof Omit<Need, "sport">, sportRaw?: unknown) => {
    if (typeof gameId !== "string" || !gameId) return;
    const cur = needs.get(gameId) ?? { main: false, league: false, slip: false, challenge: false, sport: null };
    cur[kind] = true;
    if (!cur.sport && typeof sportRaw === "string" && KNOWN_SPORTS.has(sportRaw as Sport)) {
      cur.sport = sportRaw as Sport;
    }
    needs.set(gameId, cur);
  };

  for (const d of mainSnap.docs) {
    const startsAt = (d.get("startsAt") as number | null | undefined) ?? 0;
    if (startsAt > now) continue;
    addNeed(d.get("gameId"), "main", d.get("sport"));
  }
  for (const d of leagueSnap.docs) {
    if (d.get("status") !== "pending") continue;
    const startsAt = (d.get("startsAt") as number | null | undefined) ?? 0;
    if (startsAt > now) continue;
    addNeed(d.get("gameId"), "league", d.get("sport"));
  }
  for (const d of slipSnap.docs) {
    if (d.get("status") !== "pending") continue;
    const legs = (d.get("legs") as Array<{ gameId?: string; status?: string; sport?: string }> | undefined) ?? [];
    for (const leg of legs) {
      if (leg.status && leg.status !== "pending") continue;
      addNeed(leg.gameId, "slip", leg.sport);
    }
  }
  for (const d of chSnap.docs) {
    if (d.get("status") !== "accepted") continue;
    const startsAt = (d.get("startsAt") as number | null | undefined) ?? 0;
    if (startsAt > now) continue;
    addNeed(d.get("gameId"), "challenge", d.get("sport"));
  }

  if (needs.size === 0) {
    return { ok: true, checked: 0, settled: 0, refreshedSports: [] as Sport[] };
  }

  const gameIds = [...needs.keys()];
  const gameSnaps = await db.getAll(...gameIds.map((id) => db.collection("games").doc(id)));

  const finalGameIds = new Set<string>();
  const staleGameIds = new Set<string>();
  const candidateSports = new Set<Sport>();

  gameSnaps.forEach((snap, i) => {
    const gid = gameIds[i]!;
    const need = needs.get(gid)!;
    if (!snap.exists) return;
    const status = snap.get("status") as string | undefined;
    const startsAt = (snap.get("startsAt") as number | null | undefined) ?? 0;
    const sport = (snap.get("sport") as Sport | undefined) ?? need.sport;
    if (status === "final") {
      finalGameIds.add(gid);
    } else if (!startsAt || startsAt <= now) {
      staleGameIds.add(gid);
      if (sport && KNOWN_SPORTS.has(sport)) candidateSports.add(sport);
    }
  });

  const transitioned = new Set<string>();
  const refreshedSports: Sport[] = [];

  if (candidateSports.size > 0) {
    const syncRef = db.collection("meta").doc("sportsSync");
    const syncSnap = await syncRef.get();
    const sportCheckedAt = (syncSnap.get("sportCheckedAt") as Record<string, number> | undefined) ?? {};
    const lastRunTs = syncSnap.get("lastRunAt") as { toMillis?: () => number } | undefined;
    const lastRunMs = lastRunTs?.toMillis ? lastRunTs.toMillis() : 0;

    const dueSports = new Set<Sport>();
    for (const sp of candidateSports) {
      const last = Math.max(sportCheckedAt[sp] ?? 0, lastRunMs);
      if (now - last >= SPORT_REFRESH_COOLDOWN_MS) dueSports.add(sp);
    }

    if (dueSports.size > 0) {
      // Stamp cooldown before fetching so concurrent app launches don't duplicate external API calls.
      const stamp: Record<string, number> = {};
      for (const sp of dueSports) stamp[sp] = now;
      await syncRef.set({ sportCheckedAt: stamp }, { merge: true }).catch(() => {});

      const { games: raw } = await fetchGames(dueSports);
      const relevant = raw.filter((g) => staleGameIds.has(g.id));
      refreshedSports.push(...dueSports);

      if (relevant.length > 0) {
        const { transitions } = await writeChangedGamesWithTransitions(relevant, false, now);
        for (const t of transitions) {
          await handleGameTransition(t.gameId, t.prev, t.next).catch((err) =>
            logger.warn("checkMyPendingBets transition failed", { gameId: t.gameId, err: String(err) })
          );
          if (t.next.status === "final") transitioned.add(t.gameId);
        }
      }
    }
  }

  let settled = transitioned.size;
  for (const gid of finalGameIds) {
    if (transitioned.has(gid)) continue;
    const need = needs.get(gid)!;
    if (need.main) settled += await settleBetsForGame(gid).catch(() => 0);
    if (need.league) settled += await settleLeagueBetsForGame(gid).catch(() => 0);
    if (need.slip) settled += await settleSlipParlaysForGame(gid).catch(() => 0);
    if (need.challenge) settled += await settleChallengesForGame(gid).catch(() => 0);
  }

  return { ok: true, checked: needs.size, settled, refreshedSports };
});
