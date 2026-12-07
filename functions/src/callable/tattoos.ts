import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { applyCredits, db, FieldValue, requireAuth } from "../lib/economy";
import { TATTOO_DESIGN_IDS, TATTOO_PRICES } from "../lib/avatarRules";

/**
 * Buys a tattoo design. Same guarantees as purchaseBackground, in one
 * transaction: the price comes from the shared rules (never the client), the
 * ownership doc id is the design id (no double purchase), debit and grant
 * commit together, and the idempotency key absorbs retries. An owned design
 * can then be worn on any spot in any ink (saveAppearance checks ownership).
 */
export const purchaseTattoo = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const parsed = z
    .object({ design: z.string().refine((d) => TATTOO_DESIGN_IDS.includes(d), "Unknown tattoo."), idempotencyKey: z.string().min(8).max(64) })
    .safeParse(req.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", parsed.error.issues[0]?.message ?? "Invalid request.");
  const { design, idempotencyKey } = parsed.data;
  const listing = TATTOO_PRICES[design];
  if (!listing || !(listing.price > 0)) throw new HttpsError("internal", "Tattoo is misconfigured.");

  const userRef = db.collection("users").doc(uid);
  const ownRef = userRef.collection("tattoos").doc(design);

  return db.runTransaction(async (tx) => {
    const [owned, user] = await Promise.all([tx.get(ownRef), tx.get(userRef)]);
    if (owned.exists) throw new HttpsError("already-exists", "You already own this tattoo.");
    if (!user.exists) throw new HttpsError("failed-precondition", "Create your profile first.");

    const balance = await applyCredits(tx, uid, {
      delta: -listing.price,
      type: "purchase",
      idempotencyKey: `tat_${idempotencyKey}`,
      ref: `tattoo:${design}`,
      note: `Tattoo: ${design}`,
    });
    if (balance === null) return { ok: true as const, balance: null, design };

    tx.set(ownRef, { design, source: "purchase", pricePaid: listing.price, acquiredAt: FieldValue.serverTimestamp() });
    return { ok: true as const, balance, design };
  });
});
