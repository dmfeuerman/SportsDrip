"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkMyPendingBets = exports.cancelBet = exports.placeBet = void 0;
const https_1 = require("firebase-functions/v2/https");
const firebase_functions_1 = require("firebase-functions");
const zod_1 = require("zod");
const economy_1 = require("../lib/economy");
const pricing_1 = require("../lib/pricing");
const playLimits_1 = require("../lib/playLimits");
const streak_1 = require("../lib/streak");
const streakDays_1 = require("../lib/streakDays");
const sportsProvider_1 = require("../lib/sportsProvider");
const syncGames_1 = require("../scheduled/syncGames");
const settleBets_1 = require("../scheduled/settleBets");
const slipParlays_1 = require("./slipParlays");
const challengeSettlement_1 = require("../lib/challengeSettlement");
const MIN_STAKE = 10;
const MAX_STAKE = 1_000_000;
const PlaceBetInput = zod_1.z
    .object({
    gameId: zod_1.z.string().min(1),
    side: zod_1.z.enum(["home", "away"]).optional(),
    market: zod_1.z.enum(["ml", "spread", "total"]).optional(),
    selection: zod_1.z.enum(["home", "away", "over", "under"]).optional(),
    stake: zod_1.z.number().int().min(MIN_STAKE).max(MAX_STAKE),
    /** Client-generated UUID. Same key = same bet, however many times it's sent. */
    idempotencyKey: zod_1.z.string().min(8).max(64),
    /** Decimal odds the user was shown. Optional so older clients keep working. */
    expectedOdds: zod_1.z.number().positive().max(100).optional(),
    /** Spread or total line the user was shown. Rejects if it moved > 0.5. */
    expectedLine: zod_1.z.number().finite().optional(),
    /** Optional head-to-head challenge against a friend. */
    opponentUid: zod_1.z.string().min(1).optional(),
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
exports.placeBet = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const input = PlaceBetInput.parse(req.data);
    const betId = `${uid}_${input.idempotencyKey}`;
    const betRef = economy_1.db.collection("bets").doc(betId);
    const gameRef = economy_1.db.collection("games").doc(input.gameId);
    const userRef = economy_1.db.collection("users").doc(uid);
    const emptyDays = await (0, streakDays_1.recentEmptyDays)();
    return economy_1.db.runTransaction(async (tx) => {
        const [existing, gameSnap, userSnap] = await Promise.all([
            tx.get(betRef),
            tx.get(gameRef),
            tx.get(userRef),
        ]);
        if (existing.exists) {
            return { ok: true, betId, duplicate: true, balance: null };
        }
        if (!gameSnap.exists)
            throw new https_1.HttpsError("not-found", "That game is no longer available.");
        const status = gameSnap.get("status");
        if (status !== "upcoming") {
            throw new https_1.HttpsError("failed-precondition", "Betting is closed for this game.");
        }
        const now = Date.now();
        const limitUpdate = (0, playLimits_1.checkPlayLimits)(userSnap, now);
        const startsAt = gameSnap.get("startsAt") ?? 0;
        if (startsAt && startsAt < now) {
            throw new https_1.HttpsError("failed-precondition", "This game has already started.");
        }
        const priced = (0, pricing_1.requirePricedMarket)(gameSnap, input);
        if (input.opponentUid) {
            const friendship = await tx.get(economy_1.db
                .collection("friendships")
                .doc(uid < input.opponentUid ? `${uid}_${input.opponentUid}` : `${input.opponentUid}_${uid}`));
            if (!friendship.exists) {
                throw new https_1.HttpsError("permission-denied", "You can only challenge friends.");
            }
        }
        const balance = await (0, economy_1.applyCredits)(tx, uid, {
            delta: -input.stake,
            type: "bet_stake",
            idempotencyKey: `bet_stake_${input.idempotencyKey}`,
            ref: betId,
            note: `${priced.label} vs ${priced.opponentAbbr}`,
        });
        const prevStreak = userSnap.get("streak");
        const streak = (0, streak_1.advanceStreak)(prevStreak, now, { emptyDays });
        tx.set(betRef, {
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
            placedAt: economy_1.FieldValue.serverTimestamp(),
            settledAt: null,
        });
        tx.update(userRef, {
            "stats.betsPlaced": economy_1.FieldValue.increment(1),
            "stats.creditsStaked": economy_1.FieldValue.increment(input.stake),
            streak,
            ...limitUpdate,
        });
        return { ok: true, betId, duplicate: false, balance, streak: streak.count };
    });
});
/**
 * Cancels a still-unsettled bet on a game that hasn't started, refunding the
 * stake. There was no cancel path at all before (§4).
 */
exports.cancelBet = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const betId = zod_1.z.string().min(1).parse(req.data?.betId);
    const betRef = economy_1.db.collection("bets").doc(betId);
    return economy_1.db.runTransaction(async (tx) => {
        const bet = await tx.get(betRef);
        if (!bet.exists)
            throw new https_1.HttpsError("not-found", "Bet not found.");
        if (bet.get("uid") !== uid)
            throw new https_1.HttpsError("permission-denied", "Not your bet.");
        if (bet.get("status") !== "pending") {
            throw new https_1.HttpsError("failed-precondition", "That bet is already settled.");
        }
        // Cancellable only before kickoff. The game's status lags the real start (the
        // sync runs every couple of minutes), so the scheduled start time decides too;
        // and a game we can't find is treated as started, never as cancellable.
        const game = await tx.get(economy_1.db.collection("games").doc(bet.get("gameId")));
        const startsAt = game.exists ? (game.get("startsAt") ?? 0) : 0;
        if (!game.exists || game.get("status") !== "upcoming" || !startsAt || startsAt <= Date.now()) {
            throw new https_1.HttpsError("failed-precondition", "The game has started — this bet is locked in.");
        }
        const stake = bet.get("stake");
        const balance = await (0, economy_1.applyCredits)(tx, uid, {
            delta: stake,
            type: "bet_refund",
            idempotencyKey: `bet_cancel_${betId}`,
            ref: betId,
            note: "Cancelled before kickoff",
        });
        tx.update(betRef, { status: "cancelled", settledAt: economy_1.FieldValue.serverTimestamp() });
        // A cancelled free bet gives the day's free bet back.
        const freeDay = bet.get("freeDay");
        if (bet.get("freeBet") === true && freeDay)
            tx.delete(economy_1.db.collection("users").doc(uid).collection("freeBets").doc(freeDay));
        tx.update(economy_1.db.collection("users").doc(uid), {
            "stats.betsPlaced": economy_1.FieldValue.increment(-1),
            "stats.creditsStaked": economy_1.FieldValue.increment(-stake),
        });
        return { ok: true, balance };
    });
});
const KNOWN_SPORTS = new Set(["NFL", "NBA", "MLB", "NHL", "NCAAF", "NCAAB", "Soccer"]);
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
exports.checkMyPendingBets = (0, https_1.onCall)({ region: "us-central1", timeoutSeconds: 60 }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const now = Date.now();
    const [mainSnap, leagueSnap, slipSnap, chSnap] = await Promise.all([
        economy_1.db.collection("bets").where("uid", "==", uid).where("status", "==", "pending").limit(50).get(),
        economy_1.db.collectionGroup("leagueBets").where("uid", "==", uid).orderBy("placedAt", "desc").limit(25).get(),
        economy_1.db.collection("slipParlays").where("uid", "==", uid).orderBy("placedAt", "desc").limit(20).get(),
        economy_1.db.collection("challenges").where("participants", "array-contains", uid).orderBy("createdAtMs", "desc").limit(20).get(),
    ]);
    const needs = new Map();
    const addNeed = (gameId, kind, sportRaw) => {
        if (typeof gameId !== "string" || !gameId)
            return;
        const cur = needs.get(gameId) ?? { main: false, league: false, slip: false, challenge: false, sport: null };
        cur[kind] = true;
        if (!cur.sport && typeof sportRaw === "string" && KNOWN_SPORTS.has(sportRaw)) {
            cur.sport = sportRaw;
        }
        needs.set(gameId, cur);
    };
    for (const d of mainSnap.docs) {
        const startsAt = d.get("startsAt") ?? 0;
        if (startsAt > now)
            continue;
        addNeed(d.get("gameId"), "main", d.get("sport"));
    }
    for (const d of leagueSnap.docs) {
        if (d.get("status") !== "pending")
            continue;
        const startsAt = d.get("startsAt") ?? 0;
        if (startsAt > now)
            continue;
        addNeed(d.get("gameId"), "league", d.get("sport"));
    }
    for (const d of slipSnap.docs) {
        if (d.get("status") !== "pending")
            continue;
        const legs = d.get("legs") ?? [];
        for (const leg of legs) {
            if (leg.status && leg.status !== "pending")
                continue;
            addNeed(leg.gameId, "slip", leg.sport);
        }
    }
    for (const d of chSnap.docs) {
        if (d.get("status") !== "accepted")
            continue;
        const startsAt = d.get("startsAt") ?? 0;
        if (startsAt > now)
            continue;
        addNeed(d.get("gameId"), "challenge", d.get("sport"));
    }
    if (needs.size === 0) {
        return { ok: true, checked: 0, settled: 0, refreshedSports: [] };
    }
    const gameIds = [...needs.keys()];
    const gameSnaps = await economy_1.db.getAll(...gameIds.map((id) => economy_1.db.collection("games").doc(id)));
    const finalGameIds = new Set();
    const staleGameIds = new Set();
    const candidateSports = new Set();
    gameSnaps.forEach((snap, i) => {
        const gid = gameIds[i];
        const need = needs.get(gid);
        if (!snap.exists)
            return;
        const status = snap.get("status");
        const startsAt = snap.get("startsAt") ?? 0;
        const sport = snap.get("sport") ?? need.sport;
        if (status === "final") {
            finalGameIds.add(gid);
        }
        else if (!startsAt || startsAt <= now) {
            staleGameIds.add(gid);
            if (sport && KNOWN_SPORTS.has(sport))
                candidateSports.add(sport);
        }
    });
    const transitioned = new Set();
    const refreshedSports = [];
    if (candidateSports.size > 0) {
        const syncRef = economy_1.db.collection("meta").doc("sportsSync");
        const syncSnap = await syncRef.get();
        const sportCheckedAt = syncSnap.get("sportCheckedAt") ?? {};
        const lastRunTs = syncSnap.get("lastRunAt");
        const lastRunMs = lastRunTs?.toMillis ? lastRunTs.toMillis() : 0;
        const dueSports = new Set();
        for (const sp of candidateSports) {
            const last = Math.max(sportCheckedAt[sp] ?? 0, lastRunMs);
            if (now - last >= SPORT_REFRESH_COOLDOWN_MS)
                dueSports.add(sp);
        }
        if (dueSports.size > 0) {
            // Stamp cooldown before fetching so concurrent app launches don't duplicate external API calls.
            const stamp = {};
            for (const sp of dueSports)
                stamp[sp] = now;
            await syncRef.set({ sportCheckedAt: stamp }, { merge: true }).catch(() => { });
            const { games: raw } = await (0, sportsProvider_1.fetchGames)(dueSports);
            const relevant = raw.filter((g) => staleGameIds.has(g.id));
            refreshedSports.push(...dueSports);
            if (relevant.length > 0) {
                const { transitions } = await (0, syncGames_1.writeChangedGamesWithTransitions)(relevant, false, now);
                for (const t of transitions) {
                    await (0, settleBets_1.handleGameTransition)(t.gameId, t.prev, t.next).catch((err) => firebase_functions_1.logger.warn("checkMyPendingBets transition failed", { gameId: t.gameId, err: String(err) }));
                    if (t.next.status === "final")
                        transitioned.add(t.gameId);
                }
            }
        }
    }
    let settled = transitioned.size;
    for (const gid of finalGameIds) {
        if (transitioned.has(gid))
            continue;
        const need = needs.get(gid);
        if (need.main)
            settled += await (0, settleBets_1.settleBetsForGame)(gid).catch(() => 0);
        if (need.league)
            settled += await (0, settleBets_1.settleLeagueBetsForGame)(gid).catch(() => 0);
        if (need.slip)
            settled += await (0, slipParlays_1.settleSlipParlaysForGame)(gid).catch(() => 0);
        if (need.challenge)
            settled += await (0, challengeSettlement_1.settleChallengesForGame)(gid).catch(() => 0);
    }
    return { ok: true, checked: needs.size, settled, refreshedSports };
});
//# sourceMappingURL=bets.js.map