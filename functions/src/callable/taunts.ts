import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { db, FieldValue, pairId, requireAuth } from "../lib/economy";
import { isFreeMove, MOVE_ID_RE } from "../lib/moves";
import { nyDay } from "../lib/streak";

/**
 * Dance moves: a chat row of kind "taunt" (kept for existing rows) that plays
 * one of the sender's dance moves. Server-posted so the sender must own the
 * move (free moves count).
 * As many as you like: the app names each one (`clientId`), so the row it
 * shows straight away has the same id as the one written here, and a retry
 * of the same taunt is a no-op. (Builds without `clientId` keep the old
 * one-per-matchup-per-day id.)
 * League dance moves go to the whole league chat, optionally aimed at a
 * member; DM dance moves go to a friend.
 */
const ClientId = z.string().regex(/^[A-Za-z0-9_-]{6,40}$/).optional();

const Input = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("league"),
    leagueId: z.string().min(1).max(64),
    matchupId: z.string().min(1).max(64).optional(),
    receiverUid: z.string().min(1).max(128).optional(),
    moveId: z.string().regex(MOVE_ID_RE),
    clientId: ClientId,
  }),
  z.object({
    scope: z.literal("dm"),
    receiverUid: z.string().min(1).max(128),
    matchupId: z.string().min(1).max(64),
    moveId: z.string().regex(MOVE_ID_RE),
    clientId: ClientId,
  }),
]);

export function tauntDocId(matchupId: string | undefined, uid: string, now: number, clientId?: string): string {
  if (clientId) return `taunt_${uid}_${clientId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);
  return `taunt_${matchupId ?? "league"}_${uid}_${nyDay(now)}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);
}

export const sendTaunt = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = Input.parse(req.data);
  if (input.receiverUid === uid) throw new HttpsError("invalid-argument", "Pick someone else.");
  const now = Date.now();
  const userRef = db.collection("users").doc(uid);
  const receiverRef = input.receiverUid ? db.collection("users").doc(input.receiverUid) : null;
  const id = tauntDocId(input.matchupId, uid, now, input.clientId);

  const msgRef =
    input.scope === "league"
      ? db.collection("leagues").doc(input.leagueId).collection("messages").doc(id)
      : db
          .collection("directMessages")
          .doc(uid < input.receiverUid ? `dm_${uid}_${input.receiverUid}` : `dm_${input.receiverUid}_${uid}`)
          .collection("messages")
          .doc(id);

  return db.runTransaction(async (tx) => {
    const reads = await Promise.all([
      tx.get(userRef),
      receiverRef ? tx.get(receiverRef) : null,
      tx.get(userRef.collection("moves").doc(input.moveId)),
      tx.get(msgRef),
      tx.get(db.collection("moves").doc(input.moveId)),
      input.scope === "league"
        ? tx.get(db.collection("leagues").doc(input.leagueId))
        : tx.get(db.collection("friendships").doc(pairId(uid, input.receiverUid))),
    ]);
    const [me, receiver, owned, existing, move, scopeDoc] = reads;
    // Same clientId: this taunt already went through (a retry). Legacy ids: the old daily cap.
    if (existing.exists) {
      if (input.clientId) return { ok: true, id };
      throw new HttpsError("resource-exhausted", "You already sent that dance move today.");
    }
    if (!me.exists || (receiver && !receiver.exists)) throw new HttpsError("not-found", "Player not found.");
    if (!isFreeMove(input.moveId) && !owned.exists) throw new HttpsError("permission-denied", "You don't own that move.");

    if (input.scope === "league") {
      const memberIds = (scopeDoc.get("memberIds") as string[] | undefined) ?? [];
      if (!scopeDoc.exists || !memberIds.includes(uid) || (input.receiverUid && !memberIds.includes(input.receiverUid))) {
        throw new HttpsError("permission-denied", "You're not both in this league.");
      }
    } else if (!scopeDoc.exists) {
      throw new HttpsError("permission-denied", "You can only send dance moves to friends.");
    }

    const myName = (me.get("displayName") as string) ?? "Player";
    const moveName = (move.get("name") as string | undefined) ?? input.moveId.replace(/_/g, " ");
    const text = `${myName} hit the ${moveName} 💃`;
    const avatar = { avatar: me.get("avatar") ?? null, equipped: me.get("equipped") ?? {} };
    if (input.scope === "league") {
      tx.set(msgRef, {
        uid,
        name: myName,
        kind: "taunt",
        text,
        moveId: input.moveId,
        matchupId: input.matchupId ?? null,
        receiverUid: input.receiverUid ?? null,
        ...avatar,
        at: now,
        reactions: {},
        reactors: {},
      });
    } else {
      tx.set(msgRef, {
        id,
        threadId: msgRef.parent.parent!.id,
        senderUid: uid,
        senderName: myName,
        recipientUid: input.receiverUid,
        recipientName: (receiver?.get("displayName") as string) ?? "Player",
        kind: "taunt",
        text,
        moveId: input.moveId,
        matchupId: input.matchupId,
        ...avatar,
        at: now,
        replyTo: null,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return { ok: true, id };
  });
});
