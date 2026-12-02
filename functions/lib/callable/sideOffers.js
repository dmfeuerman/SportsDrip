"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelSideOffer = exports.takeSideOffer = exports.postSideOffer = void 0;
exports.expireSideOffers = expireSideOffers;
const https_1 = require("firebase-functions/v2/https");
const zod_1 = require("zod");
const challengeMath_1 = require("../lib/challengeMath");
const challengeSettlement_1 = require("../lib/challengeSettlement");
const economy_1 = require("../lib/economy");
const notify_1 = require("../lib/notify");
const notifyModel_1 = require("../lib/notifyModel");
/**
 * "Who's taking the other side?" — a player posts their moneyline pick to a
 * league chat with an open offer: N credits each, winner takes the pot. Any
 * other member can take the other side until kickoff. Taking it turns the
 * offer into an accepted head-to-head challenge (challenges/{id}), so the
 * existing challenge settlement pays it out.
 *
 * sideOffers/{creatorUid_idempotencyKey}
 *   leagueId, gameId, startsAt, home, away, side, stake
 *   creatorUid, creatorName, audience (league memberIds when posted)
 *   status open -> taken | cancelled ; takerUid, takerName, challengeId
 *
 * Escrow: the poster's stake leaves their balance when the challenge is
 * posted; the taker's when they take it. Withdrawn or untaken-at-kickoff
 * offers refund the poster (expireSideOffers, run with challenge expiry).
 */
const OFFERS = () => economy_1.db.collection("sideOffers");
const PostInput = zod_1.z.object({
    leagueId: zod_1.z.string().min(1),
    gameId: zod_1.z.string().min(1),
    side: zod_1.z.enum(["home", "away"]),
    stake: zod_1.z.number().int().min(challengeMath_1.CHALLENGE_MIN_STAKE).max(challengeMath_1.CHALLENGE_MAX_STAKE),
    idempotencyKey: zod_1.z.string().min(8).max(64),
});
function parse(schema, data) {
    const r = schema.safeParse(data);
    if (!r.success)
        throw new https_1.HttpsError("invalid-argument", `Offers are ${challengeMath_1.CHALLENGE_MIN_STAKE.toLocaleString("en-US")}–${challengeMath_1.CHALLENGE_MAX_STAKE.toLocaleString("en-US")} credits.`);
    return r.data;
}
function kickedOff(game, now) {
    const startsAt = game.get("startsAt") ?? 0;
    return !game.exists || game.get("status") !== "upcoming" || !startsAt || startsAt <= now;
}
const fmt = (n) => n.toLocaleString("en-US");
exports.postSideOffer = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const input = parse(PostInput, req.data);
    const id = `${uid}_${input.idempotencyKey}`;
    const ref = OFFERS().doc(id);
    const leagueRef = economy_1.db.collection("leagues").doc(input.leagueId);
    return economy_1.db.runTransaction(async (tx) => {
        const [existing, league, game] = await Promise.all([tx.get(ref), tx.get(leagueRef), tx.get(economy_1.db.collection("games").doc(input.gameId))]);
        if (existing.exists)
            return { ok: true, offerId: id, duplicate: true };
        const members = league.get("members") ?? {};
        if (!league.exists || !members[uid])
            throw new https_1.HttpsError("permission-denied", "You're not in this league.");
        if (kickedOff(game, Date.now()))
            throw new https_1.HttpsError("failed-precondition", "This game has already started.");
        const home = game.get("homeTeam");
        const away = game.get("awayTeam");
        const pick = input.side === "home" ? home : away;
        const other = input.side === "home" ? away : home;
        const name = members[uid].displayName || "A player";
        const now = Date.now();
        try {
            await (0, economy_1.applyCreditsMany)(tx, [
                { uid, delta: -input.stake, type: "challenge_escrow", idempotencyKey: `soesc_${id}`, ref: id, note: `League challenge · ${pick.abbreviation} vs ${other.abbreviation}` },
            ]);
        }
        catch (err) {
            if (err instanceof https_1.HttpsError && err.code === "failed-precondition") {
                throw new https_1.HttpsError("failed-precondition", `You need ${fmt(input.stake)} credits to send this challenge.`);
            }
            throw err;
        }
        tx.set(ref, {
            id,
            leagueId: input.leagueId,
            gameId: input.gameId,
            startsAt: game.get("startsAt"),
            home: { name: home.name, abbreviation: home.abbreviation, color: home.color },
            away: { name: away.name, abbreviation: away.abbreviation, color: away.color },
            side: input.side,
            stake: input.stake,
            creatorUid: uid,
            creatorName: name,
            audience: league.get("memberIds") ?? [uid],
            status: "open",
            takerUid: null,
            takerName: null,
            challengeId: null,
            createdAtMs: now,
        });
        tx.set(leagueRef.collection("messages").doc(`offer_${id}`), {
            uid,
            name,
            kind: "offer",
            offerId: id,
            gameId: input.gameId,
            text: `⚔️ ${name} has ${pick.name}. Who's taking the other side? ${fmt(input.stake)} credits each to take ${other.abbreviation}, winner takes ${fmt(input.stake * 2)}.`,
            at: now,
            createdAt: economy_1.FieldValue.serverTimestamp(),
            reactions: {},
            reactors: {},
        });
        return { ok: true, offerId: id, duplicate: false };
    });
});
exports.takeSideOffer = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const offerId = parse(zod_1.z.string().min(1), req.data?.offerId);
    const ref = OFFERS().doc(offerId);
    return economy_1.db.runTransaction(async (tx) => {
        const offer = await tx.get(ref);
        if (!offer.exists)
            throw new https_1.HttpsError("not-found", "That offer is gone.");
        const creator = offer.get("creatorUid");
        if (creator === uid)
            throw new https_1.HttpsError("failed-precondition", "You can't take your own offer.");
        const status = offer.get("status");
        if (status === "taken") {
            if (offer.get("takerUid") === uid)
                return { ok: true, challengeId: offer.get("challengeId"), balance: null };
            throw new https_1.HttpsError("failed-precondition", `${offer.get("takerName") || "Someone"} already took the other side.`);
        }
        if (status !== "open")
            throw new https_1.HttpsError("failed-precondition", "This offer was withdrawn.");
        const leagueId = offer.get("leagueId");
        const [league, game] = await Promise.all([
            tx.get(economy_1.db.collection("leagues").doc(leagueId)),
            tx.get(economy_1.db.collection("games").doc(offer.get("gameId"))),
        ]);
        const members = league.get("members") ?? {};
        if (!members[uid])
            throw new https_1.HttpsError("permission-denied", "Only league members can take this.");
        const now = Date.now();
        if (kickedOff(game, now))
            throw new https_1.HttpsError("failed-precondition", "Too late — this game has started.");
        const stake = offer.get("stake");
        const side = offer.get("side");
        const home = offer.get("home");
        const away = offer.get("away");
        const pick = side === "home" ? home : away;
        const other = side === "home" ? away : home;
        const creatorName = offer.get("creatorName") || "Your league-mate";
        const takerName = members[uid].displayName || "A player";
        const challengeId = `offer_${offerId}`;
        const label = `${away.abbreviation} @ ${home.abbreviation}`;
        let balances;
        try {
            balances = await (0, economy_1.applyCreditsMany)(tx, [
                { uid, delta: -stake, type: "challenge_escrow", idempotencyKey: `chesc_${challengeId}_${uid}`, ref: challengeId, note: `Other side vs ${creatorName} · ${label}` },
            ]);
        }
        catch (err) {
            if (err instanceof https_1.HttpsError && err.code === "failed-precondition") {
                throw new https_1.HttpsError("failed-precondition", `You need ${fmt(stake)} credits to take this.`);
            }
            throw err;
        }
        tx.set((0, challengeSettlement_1.CHALLENGES)().doc(challengeId), {
            id: challengeId,
            gameId: offer.get("gameId"),
            sport: game.get("sport") ?? null,
            startsAt: offer.get("startsAt"),
            home,
            away,
            mode: "pot",
            odds: 2,
            creatorUid: creator,
            opponentUid: uid,
            participants: [creator, uid],
            creatorName,
            opponentName: takerName,
            creatorSide: side,
            creatorStake: stake,
            opponentStake: stake,
            pot: stake * 2,
            message: null,
            leagueId,
            offerId,
            status: "accepted",
            outcome: null,
            winnerUid: null,
            finalHomeScore: null,
            finalAwayScore: null,
            createdAt: economy_1.FieldValue.serverTimestamp(),
            createdAtMs: offer.get("createdAtMs") ?? now,
            respondedAtMs: now,
            closedAtMs: null,
            settledAtMs: null,
        });
        tx.update(ref, { status: "taken", takerUid: uid, takerName, challengeId, takenAtMs: now });
        (0, notify_1.writeNotification)(tx, creator, (0, notifyModel_1.simpleNotification)({
            id: `offer_taken_${offerId}`,
            type: "challenge_accepted",
            title: `${takerName} took the other side`,
            body: `${pick.abbreviation} vs ${other.abbreviation} — ${fmt(stake * 2)} credits in the pot.`,
            now,
            data: { challengeId },
        }));
        return { ok: true, challengeId, balance: balances[uid] ?? null };
    });
});
exports.cancelSideOffer = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const offerId = parse(zod_1.z.string().min(1), req.data?.offerId);
    const ref = OFFERS().doc(offerId);
    return economy_1.db.runTransaction(async (tx) => {
        const offer = await tx.get(ref);
        if (!offer.exists)
            throw new https_1.HttpsError("not-found", "That offer is gone.");
        if (offer.get("creatorUid") !== uid)
            throw new https_1.HttpsError("permission-denied", "Only you can withdraw your offer.");
        if (offer.get("status") === "taken")
            throw new https_1.HttpsError("failed-precondition", "Someone already took it — it's on.");
        if (offer.get("status") !== "open")
            return { ok: true };
        await refundOffer(tx, offer, "cancelled");
        return { ok: true };
    });
});
async function refundOffer(tx, offer, status) {
    const creator = offer.get("creatorUid");
    const stake = offer.get("stake");
    const home = offer.get("home");
    const away = offer.get("away");
    await (0, economy_1.applyCreditsMany)(tx, [
        {
            uid: creator,
            delta: stake,
            type: "challenge_refund",
            idempotencyKey: `soref_${offer.id}`,
            ref: offer.id,
            note: `${status === "expired" ? "League challenge not taken" : "League challenge withdrawn"} · ${away.abbreviation} @ ${home.abbreviation}`,
        },
    ]);
    tx.update(offer.ref, { status, closedAtMs: Date.now() });
}
/** Kickoff: open league challenges nobody took are refunded. */
async function expireSideOffers(gameId, now = Date.now()) {
    let q = OFFERS().where("status", "==", "open");
    if (gameId)
        q = q.where("gameId", "==", gameId);
    const open = await q.limit(500).get();
    let done = 0;
    for (const d of open.docs) {
        if (!gameId && (d.get("startsAt") ?? 0) > now)
            continue;
        const did = await economy_1.db
            .runTransaction(async (tx) => {
            const o = await tx.get(d.ref);
            if (o.get("status") !== "open")
                return false;
            await refundOffer(tx, o, "expired");
            return true;
        })
            .catch(() => false);
        if (did)
            done++;
    }
    return done;
}
//# sourceMappingURL=sideOffers.js.map