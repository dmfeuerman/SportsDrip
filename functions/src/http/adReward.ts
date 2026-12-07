import { logger } from "firebase-functions";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { AD_REWARD, applyCredits, db, FieldValue, requireAuth } from "../lib/economy";
import { SsvError, verifySsv, type SsvParams } from "../lib/admobSsv";

export type GrantResult =
  | "granted"
  | "duplicate"
  | "capped"
  | "too_soon"
  | "no_user"
  | "stale"
  | "unknown_reward";

export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const NONCE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * customData is "credits" or "credits:<nonce>". The nonce is minted by the app
 * per video and is shared by the SSV callback and the app's own claim, so
 * whichever lands first credits and the other is a no-op.
 */
export function parseCustomData(raw: string): { ok: boolean; nonce: string | null } {
  if (raw === AD_REWARD.customData) return { ok: true, nonce: null };
  const prefix = `${AD_REWARD.customData}:`;
  if (!raw.startsWith(prefix)) return { ok: false, nonce: null };
  const nonce = raw.slice(prefix.length);
  return NONCE.test(nonce) ? { ok: true, nonce } : { ok: false, nonce: null };
}

/**
 * Credits one rewarded view inside a transaction. Replay-safe: the ledger row
 * is keyed by `key`. The per-day count lives at users/{uid}/private/ads
 * (owner-readable), which is also how the app learns the reward landed.
 */
async function grant(
  uid: string,
  key: string,
  opts: { now: number; ref?: string; minGapMs?: number }
): Promise<GrantResult> {
  const userRef = db.collection("users").doc(uid);
  const adsRef = userRef.collection("private").doc("ads");
  const ledgerRef = userRef.collection("ledger").doc(key);
  const day = utcDay(opts.now);

  return db.runTransaction(async (tx): Promise<GrantResult> => {
    const [user, ads, prior] = await Promise.all([tx.get(userRef), tx.get(adsRef), tx.get(ledgerRef)]);
    if (!user.exists) return "no_user";
    if (prior.exists) return "duplicate";

    const sameDay = ads.exists && ads.get("day") === day;
    const count = sameDay ? ((ads.get("count") as number | undefined) ?? 0) : 0;
    if (count >= AD_REWARD.dailyLimit) return "capped";
    const lastAt = (ads.get("lastAt") as number | undefined) ?? 0;
    if (opts.minGapMs && opts.now - lastAt < opts.minGapMs) return "too_soon";

    const balance = await applyCredits(tx, uid, {
      delta: AD_REWARD.credits,
      type: "ad_reward",
      idempotencyKey: key,
      ref: opts.ref,
      note: "bonus video",
    });
    if (balance === null) return "duplicate";

    tx.set(adsRef, { day, count: count + 1, lastAt: opts.now, lastKey: key, updatedAt: FieldValue.serverTimestamp() });
    return "granted";
  });
}

/** SSV path: a request signed by Google. */
export async function grantAdReward(p: SsvParams, now = Date.now()): Promise<GrantResult> {
  const txId = p.transactionId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128);
  if (!p.userId || !txId) return "no_user";
  const custom = parseCustomData(p.customData);
  if (!custom.ok) return "unknown_reward";
  if (!p.timestamp || now - p.timestamp > AD_REWARD.maxCallbackAgeMs) return "stale";
  return grant(p.userId, custom.nonce ? `ad_${custom.nonce}` : `ad_${txId}`, { now, ref: p.adUnit || undefined });
}

/**
 * App path: called when the SDK reports EARNED_REWARD. SSV only fires for
 * ad units with a callback URL set in the AdMob console — never for Google's
 * test units — so without this, dev builds and unconfigured units never pay.
 * Bounded by the same daily cap plus a minimum gap between views. Set
 * ADMOB_CLIENT_CLAIMS=0 to make SSV the only path.
 */
export const claimAdReward = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  if (process.env.ADMOB_CLIENT_CLAIMS === "0") return { result: "pending" as const };
  const nonce = String((req.data as { nonce?: unknown } | null)?.nonce ?? "");
  if (!NONCE.test(nonce)) throw new HttpsError("invalid-argument", "Bad reward id.");
  const result = await grant(uid, `ad_${nonce}`, { now: Date.now(), ref: "client", minGapMs: AD_REWARD.minGapMs });
  return { result };
});

/**
 * AdMob SSV callback. Set this function's URL as the rewarded ad unit's
 * "Server-side verification" callback in the AdMob console.
 *
 * Status codes matter: AdMob retries anything that isn't a 200, so a verified
 * request always gets 200 (even when capped or duplicated), and only a
 * transient failure (key fetch, Firestore) returns 5xx.
 */
export const admobReward = onRequest({ region: "us-central1", invoker: "public", maxInstances: 10 }, async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).send("method not allowed");
    return;
  }

  const url = req.originalUrl || req.url || "";
  const q = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
  if (!q) {
    // The AdMob console's "Verify URL" reachability check.
    res.status(200).send("ok");
    return;
  }

  let params: SsvParams;
  try {
    params = await verifySsv(q);
  } catch (err) {
    if (err instanceof SsvError) {
      logger.warn("admobReward: rejected", { reason: err.message });
      res.status(403).send("invalid");
      return;
    }
    logger.error("admobReward: verification unavailable", { err: String(err) });
    res.status(503).send("retry");
    return;
  }

  const allowed = (process.env.ADMOB_REWARDED_AD_UNITS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(params.adUnit)) {
    logger.warn("admobReward: unexpected ad unit", { adUnit: params.adUnit });
    res.status(200).send("ignored");
    return;
  }

  try {
    const result = await grantAdReward(params);
    logger.info("admobReward", { uid: params.userId, result, transactionId: params.transactionId });
    res.status(200).send(result);
  } catch (err) {
    logger.error("admobReward: grant failed", { uid: params.userId, err: String(err) });
    res.status(500).send("error");
  }
});

/**
 * Watch-to-double a prize box. Called by the app when the rewarded video
 * reports EARNED_REWARD for a "double this box" offer. That view is the
 * reward: it's keyed `ad_<nonce>` (so the SSV callback for the same view is a
 * duplicate and pays nothing extra), counts toward the daily video cap, and
 * pays the box's base roll again (not the streak bonus). Once per claimed box,
 * only before the box is reset.
 */
export type DoubleResult = GrantResult | "not_claimed" | "already_doubled";

export async function doubleBox(uid: string, tier: string, nonce: string, now = Date.now()): Promise<{ result: DoubleResult; credits: number }> {
  const userRef = db.collection("users").doc(uid);
  const adsRef = userRef.collection("private").doc("ads");
  const boxRef = userRef.collection("prizeBoxes").doc(tier);
  const key = `ad_${nonce}`;
  const day = utcDay(now);
  return db.runTransaction(async (tx) => {
    const [user, ads, box, prior] = await Promise.all([tx.get(userRef), tx.get(adsRef), tx.get(boxRef), tx.get(userRef.collection("ledger").doc(key))]);
    if (!user.exists) return { result: "no_user" as const, credits: 0 };
    if (!box.exists || box.get("state") !== "claimed") return { result: "not_claimed" as const, credits: 0 };
    if (box.get("doubled") === true) return { result: "already_doubled" as const, credits: 0 };
    const base = (box.get("baseCredits") as number | undefined) ?? (box.get("rewardCredits") as number | undefined) ?? 0;
    if (base <= 0) return { result: "not_claimed" as const, credits: 0 };

    // Box doubles are unlimited: no daily cap, no gap, and they don't use up the
    // daily bonus videos. Each box can still only be doubled once (above).
    const sameDay = ads.exists && ads.get("day") === day;
    const count = sameDay ? ((ads.get("count") as number | undefined) ?? 0) : 0;

    // The SSV callback for this same view usually lands first and has already
    // counted it as a bonus video (and paid the standard bonus). Top that up to
    // the double, and give the bonus video back.
    if (prior.exists) {
      const paid = Math.max(0, (prior.get("delta") as number | undefined) ?? 0);
      const topUp = Math.max(0, base - paid);
      if (topUp > 0) {
        const balance = await applyCredits(tx, uid, { delta: topUp, type: "prize_box_double", idempotencyKey: `double_${nonce}`, ref: tier, note: `${tier} box doubled (video)` });
        if (balance === null) return { result: "duplicate" as const, credits: 0 };
      }
      if (sameDay && ads.get("lastKey") === key && count > 0) {
        tx.set(adsRef, { count: count - 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      tx.update(boxRef, { doubled: true, doubledCredits: base, updatedAt: FieldValue.serverTimestamp() });
      return { result: "granted" as const, credits: base };
    }

    // Written under the view's key, so its SSV callback (if it lands later) is a no-op.
    const balance = await applyCredits(tx, uid, { delta: base, type: "prize_box_double", idempotencyKey: key, ref: tier, note: `${tier} box doubled (video)` });
    if (balance === null) return { result: "duplicate" as const, credits: 0 };
    tx.update(boxRef, { doubled: true, doubledCredits: base, updatedAt: FieldValue.serverTimestamp() });
    return { result: "granted" as const, credits: base };
  });
}

export const doublePrizeBox = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const d = (req.data ?? {}) as { tier?: unknown; nonce?: unknown };
  const tier = String(d.tier ?? "");
  const nonce = String(d.nonce ?? "");
  if (!["bronze", "silver", "gold"].includes(tier)) throw new HttpsError("invalid-argument", "Bad box.");
  if (!NONCE.test(nonce)) throw new HttpsError("invalid-argument", "Bad reward id.");
  return doubleBox(uid, tier, nonce);
});
