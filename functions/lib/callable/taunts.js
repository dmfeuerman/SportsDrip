"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendTaunt = void 0;
exports.tauntDocId = tauntDocId;
const https_1 = require("firebase-functions/v2/https");
const zod_1 = require("zod");
const economy_1 = require("../lib/economy");
const moves_1 = require("../lib/moves");
const streak_1 = require("../lib/streak");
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
const ClientId = zod_1.z.string().regex(/^[A-Za-z0-9_-]{6,40}$/).optional();
const Input = zod_1.z.discriminatedUnion("scope", [
    zod_1.z.object({
        scope: zod_1.z.literal("league"),
        leagueId: zod_1.z.string().min(1).max(64),
        matchupId: zod_1.z.string().min(1).max(64).optional(),
        receiverUid: zod_1.z.string().min(1).max(128).optional(),
        moveId: zod_1.z.string().regex(moves_1.MOVE_ID_RE),
        clientId: ClientId,
    }),
    zod_1.z.object({
        scope: zod_1.z.literal("dm"),
        receiverUid: zod_1.z.string().min(1).max(128),
        matchupId: zod_1.z.string().min(1).max(64),
        moveId: zod_1.z.string().regex(moves_1.MOVE_ID_RE),
        clientId: ClientId,
    }),
]);
function tauntDocId(matchupId, uid, now, clientId) {
    if (clientId)
        return `taunt_${uid}_${clientId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);
    return `taunt_${matchupId ?? "league"}_${uid}_${(0, streak_1.nyDay)(now)}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120);
}
exports.sendTaunt = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const input = Input.parse(req.data);
    if (input.receiverUid === uid)
        throw new https_1.HttpsError("invalid-argument", "Pick someone else.");
    const now = Date.now();
    const userRef = economy_1.db.collection("users").doc(uid);
    const receiverRef = input.receiverUid ? economy_1.db.collection("users").doc(input.receiverUid) : null;
    const id = tauntDocId(input.matchupId, uid, now, input.clientId);
    const msgRef = input.scope === "league"
        ? economy_1.db.collection("leagues").doc(input.leagueId).collection("messages").doc(id)
        : economy_1.db
            .collection("directMessages")
            .doc(uid < input.receiverUid ? `dm_${uid}_${input.receiverUid}` : `dm_${input.receiverUid}_${uid}`)
            .collection("messages")
            .doc(id);
    return economy_1.db.runTransaction(async (tx) => {
        const reads = await Promise.all([
            tx.get(userRef),
            receiverRef ? tx.get(receiverRef) : null,
            tx.get(userRef.collection("moves").doc(input.moveId)),
            tx.get(msgRef),
            tx.get(economy_1.db.collection("moves").doc(input.moveId)),
            input.scope === "league"
                ? tx.get(economy_1.db.collection("leagues").doc(input.leagueId))
                : tx.get(economy_1.db.collection("friendships").doc((0, economy_1.pairId)(uid, input.receiverUid))),
        ]);
        const [me, receiver, owned, existing, move, scopeDoc] = reads;
        // Same clientId: this taunt already went through (a retry). Legacy ids: the old daily cap.
        if (existing.exists) {
            if (input.clientId)
                return { ok: true, id };
            throw new https_1.HttpsError("resource-exhausted", "You already sent that dance move today.");
        }
        if (!me.exists || (receiver && !receiver.exists))
            throw new https_1.HttpsError("not-found", "Player not found.");
        if (!(0, moves_1.isFreeMove)(input.moveId) && !owned.exists)
            throw new https_1.HttpsError("permission-denied", "You don't own that move.");
        if (input.scope === "league") {
            const memberIds = scopeDoc.get("memberIds") ?? [];
            if (!scopeDoc.exists || !memberIds.includes(uid) || (input.receiverUid && !memberIds.includes(input.receiverUid))) {
                throw new https_1.HttpsError("permission-denied", "You're not both in this league.");
            }
        }
        else if (!scopeDoc.exists) {
            throw new https_1.HttpsError("permission-denied", "You can only send dance moves to friends.");
        }
        const myName = me.get("displayName") ?? "Player";
        const moveName = move.get("name") ?? input.moveId.replace(/_/g, " ");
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
        }
        else {
            tx.set(msgRef, {
                id,
                threadId: msgRef.parent.parent.id,
                senderUid: uid,
                senderName: myName,
                recipientUid: input.receiverUid,
                recipientName: receiver?.get("displayName") ?? "Player",
                kind: "taunt",
                text,
                moveId: input.moveId,
                matchupId: input.matchupId,
                ...avatar,
                at: now,
                replyTo: null,
                createdAt: economy_1.FieldValue.serverTimestamp(),
            });
        }
        return { ok: true, id };
    });
});
//# sourceMappingURL=taunts.js.map