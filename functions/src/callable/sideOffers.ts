import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { CHALLENGE_MAX_STAKE, CHALLENGE_MIN_STAKE } from "../lib/challengeMath";
import { CHALLENGES } from "../lib/challengeSettlement";
import { applyCreditsMany, db, FieldValue, requireAuth } from "../lib/economy";
import { writeNotification } from "../lib/notify";
import { simpleNotification } from "../lib/notifyModel";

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

const OFFERS = () => db.collection("sideOffers");

const PostInput = z.object({
  leagueId: z.string().min(1),
  gameId: z.string().min(1),
  side: z.enum(["home", "away"]),
  stake: z.number().int().min(CHALLENGE_MIN_STAKE).max(CHALLENGE_MAX_STAKE),
  idempotencyKey: z.string().min(8).max(64),
});

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpsError("invalid-argument", `Offers are ${CHALLENGE_MIN_STAKE.toLocaleString("en-US")}–${CHALLENGE_MAX_STAKE.toLocaleString("en-US")} credits.`);
  return r.data;
}

function kickedOff(game: FirebaseFirestore.DocumentSnapshot, now: number): boolean {
  const startsAt = (game.get("startsAt") as number | undefined) ?? 0;
  return !game.exists || game.get("status") !== "upcoming" || !startsAt || startsAt <= now;
}

type Team = { name: string; abbreviation: string; color: string };
const fmt = (n: number) => n.toLocaleString("en-US");

export const postSideOffer = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = parse(PostInput, req.data);
  const id = `${uid}_${input.idempotencyKey}`;
  const ref = OFFERS().doc(id);
  const leagueRef = db.collection("leagues").doc(input.leagueId);

  return db.runTransaction(async (tx) => {
    const [existing, league, game] = await Promise.all([tx.get(ref), tx.get(leagueRef), tx.get(db.collection("games").doc(input.gameId))]);
    if (existing.exists) return { ok: true, offerId: id, duplicate: true };
    const members = (league.get("members") as Record<string, { displayName?: string }> | undefined) ?? {};
    if (!league.exists || !members[uid]) throw new HttpsError("permission-denied", "You're not in this league.");
    if (kickedOff(game, Date.now())) throw new HttpsError("failed-precondition", "This game has already started.");

    const home = game.get("homeTeam") as Team;
    const away = game.get("awayTeam") as Team;
    const pick = input.side === "home" ? home : away;
    const other = input.side === "home" ? away : home;
    const name = members[uid]!.displayName || "A player";
    const now = Date.now();

    try {
      await applyCreditsMany(tx, [
        { uid, delta: -input.stake, type: "challenge_escrow", idempotencyKey: `soesc_${id}`, ref: id, note: `League challenge · ${pick.abbreviation} vs ${other.abbreviation}` },
      ]);
    } catch (err) {
      if (err instanceof HttpsError && err.code === "failed-precondition") {
        throw new HttpsError("failed-precondition", `You need ${fmt(input.stake)} credits to send this challenge.`);
      }
      throw err;
    }

    tx.set(ref, {
      id,
      leagueId: input.leagueId,
      gameId: input.gameId,
      startsAt: game.get("startsAt") as number,
      home: { name: home.name, abbreviation: home.abbreviation, color: home.color },
      away: { name: away.name, abbreviation: away.abbreviation, color: away.color },
      side: input.side,
      stake: input.stake,
      creatorUid: uid,
      creatorName: name,
      audience: (league.get("memberIds") as string[] | undefined) ?? [uid],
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
      createdAt: FieldValue.serverTimestamp(),
      reactions: {},
      reactors: {},
    });
    return { ok: true, offerId: id, duplicate: false };
  });
});

export const takeSideOffer = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const offerId = parse(z.string().min(1), req.data?.offerId);
  const ref = OFFERS().doc(offerId);

  return db.runTransaction(async (tx) => {
    const offer = await tx.get(ref);
    if (!offer.exists) throw new HttpsError("not-found", "That offer is gone.");
    const creator = offer.get("creatorUid") as string;
    if (creator === uid) throw new HttpsError("failed-precondition", "You can't take your own offer.");
    const status = offer.get("status") as string;
    if (status === "taken") {
      if (offer.get("takerUid") === uid) return { ok: true, challengeId: offer.get("challengeId") as string, balance: null };
      throw new HttpsError("failed-precondition", `${offer.get("takerName") || "Someone"} already took the other side.`);
    }
    if (status !== "open") throw new HttpsError("failed-precondition", "This offer was withdrawn.");

    const leagueId = offer.get("leagueId") as string;
    const [league, game] = await Promise.all([
      tx.get(db.collection("leagues").doc(leagueId)),
      tx.get(db.collection("games").doc(offer.get("gameId") as string)),
    ]);
    const members = (league.get("members") as Record<string, { displayName?: string }> | undefined) ?? {};
    if (!members[uid]) throw new HttpsError("permission-denied", "Only league members can take this.");
    const now = Date.now();
    if (kickedOff(game, now)) throw new HttpsError("failed-precondition", "Too late — this game has started.");

    const stake = offer.get("stake") as number;
    const side = offer.get("side") as "home" | "away";
    const home = offer.get("home") as Team;
    const away = offer.get("away") as Team;
    const pick = side === "home" ? home : away;
    const other = side === "home" ? away : home;
    const creatorName = (offer.get("creatorName") as string) || "Your league-mate";
    const takerName = members[uid]!.displayName || "A player";
    const challengeId = `offer_${offerId}`;
    const label = `${away.abbreviation} @ ${home.abbreviation}`;

    let balances: Record<string, number | null>;
    try {
      balances = await applyCreditsMany(tx, [
        { uid, delta: -stake, type: "challenge_escrow", idempotencyKey: `chesc_${challengeId}_${uid}`, ref: challengeId, note: `Other side vs ${creatorName} · ${label}` },
      ]);
    } catch (err) {
      if (err instanceof HttpsError && err.code === "failed-precondition") {
        throw new HttpsError("failed-precondition", `You need ${fmt(stake)} credits to take this.`);
      }
      throw err;
    }

    tx.set(CHALLENGES().doc(challengeId), {
      id: challengeId,
      gameId: offer.get("gameId"),
      sport: (game.get("sport") as string | undefined) ?? null,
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
      createdAt: FieldValue.serverTimestamp(),
      createdAtMs: (offer.get("createdAtMs") as number) ?? now,
      respondedAtMs: now,
      closedAtMs: null,
      settledAtMs: null,
    });
    tx.update(ref, { status: "taken", takerUid: uid, takerName, challengeId, takenAtMs: now });
    writeNotification(
      tx,
      creator,
      simpleNotification({
        id: `offer_taken_${offerId}`,
        type: "challenge_accepted",
        title: `${takerName} took the other side`,
        body: `${pick.abbreviation} vs ${other.abbreviation} — ${fmt(stake * 2)} credits in the pot.`,
        now,
        data: { challengeId },
      })
    );
    return { ok: true, challengeId, balance: balances[uid] ?? null };
  });
});

export const cancelSideOffer = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const offerId = parse(z.string().min(1), req.data?.offerId);
  const ref = OFFERS().doc(offerId);
  return db.runTransaction(async (tx) => {
    const offer = await tx.get(ref);
    if (!offer.exists) throw new HttpsError("not-found", "That offer is gone.");
    if (offer.get("creatorUid") !== uid) throw new HttpsError("permission-denied", "Only you can withdraw your offer.");
    if (offer.get("status") === "taken") throw new HttpsError("failed-precondition", "Someone already took it — it's on.");
    if (offer.get("status") !== "open") return { ok: true };
    await refundOffer(tx, offer, "cancelled");
    return { ok: true };
  });
});

async function refundOffer(tx: FirebaseFirestore.Transaction, offer: FirebaseFirestore.DocumentSnapshot, status: "cancelled" | "expired") {
  const creator = offer.get("creatorUid") as string;
  const stake = offer.get("stake") as number;
  const home = offer.get("home") as Team;
  const away = offer.get("away") as Team;
  await applyCreditsMany(tx, [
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
export async function expireSideOffers(gameId: string | null, now = Date.now()): Promise<number> {
  let q = OFFERS().where("status", "==", "open");
  if (gameId) q = q.where("gameId", "==", gameId);
  const open = await q.limit(500).get();
  let done = 0;
  for (const d of open.docs) {
    if (!gameId && ((d.get("startsAt") as number | undefined) ?? 0) > now) continue;
    const did = await db
      .runTransaction(async (tx) => {
        const o = await tx.get(d.ref);
        if (o.get("status") !== "open") return false;
        await refundOffer(tx, o, "expired");
        return true;
      })
      .catch(() => false);
    if (did) done++;
  }
  return done;
}
