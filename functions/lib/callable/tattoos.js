"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.purchaseTattoo = void 0;
const https_1 = require("firebase-functions/v2/https");
const zod_1 = require("zod");
const economy_1 = require("../lib/economy");
const avatarRules_1 = require("../lib/avatarRules");
/**
 * Buys a tattoo design. Same guarantees as purchaseBackground, in one
 * transaction: the price comes from the shared rules (never the client), the
 * ownership doc id is the design id (no double purchase), debit and grant
 * commit together, and the idempotency key absorbs retries. An owned design
 * can then be worn on any spot in any ink (saveAppearance checks ownership).
 */
exports.purchaseTattoo = (0, https_1.onCall)({ region: "us-central1" }, async (req) => {
    const uid = (0, economy_1.requireAuth)(req.auth);
    const parsed = zod_1.z
        .object({ design: zod_1.z.string().refine((d) => avatarRules_1.TATTOO_DESIGN_IDS.includes(d), "Unknown tattoo."), idempotencyKey: zod_1.z.string().min(8).max(64) })
        .safeParse(req.data);
    if (!parsed.success)
        throw new https_1.HttpsError("invalid-argument", parsed.error.issues[0]?.message ?? "Invalid request.");
    const { design, idempotencyKey } = parsed.data;
    const listing = avatarRules_1.TATTOO_PRICES[design];
    if (!listing || !(listing.price > 0))
        throw new https_1.HttpsError("internal", "Tattoo is misconfigured.");
    const userRef = economy_1.db.collection("users").doc(uid);
    const ownRef = userRef.collection("tattoos").doc(design);
    return economy_1.db.runTransaction(async (tx) => {
        const [owned, user] = await Promise.all([tx.get(ownRef), tx.get(userRef)]);
        if (owned.exists)
            throw new https_1.HttpsError("already-exists", "You already own this tattoo.");
        if (!user.exists)
            throw new https_1.HttpsError("failed-precondition", "Create your profile first.");
        const balance = await (0, economy_1.applyCredits)(tx, uid, {
            delta: -listing.price,
            type: "purchase",
            idempotencyKey: `tat_${idempotencyKey}`,
            ref: `tattoo:${design}`,
            note: `Tattoo: ${design}`,
        });
        if (balance === null)
            return { ok: true, balance: null, design };
        tx.set(ownRef, { design, source: "purchase", pricePaid: listing.price, acquiredAt: economy_1.FieldValue.serverTimestamp() });
        return { ok: true, balance, design };
    });
});
//# sourceMappingURL=tattoos.js.map