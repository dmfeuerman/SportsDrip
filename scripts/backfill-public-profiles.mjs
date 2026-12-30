/**
 * Writes publicProfiles/{uid} for every existing account. Run it after deploying the
 * functions and BEFORE deploying firestore.rules: the new rules stop players reading each
 * other's users/{uid} document, so anyone without a copy shows up blank.
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/backfill-public-profiles.mjs
 *
 * Safe to re-run. Costs one read and one write per account.
 */
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

initializeApp({ credential: applicationDefault() });
const db = getFirestore();
// Must match FIELDS in functions/src/lib/publicProfile.ts.
const FIELDS = [
  "username", "displayName", "avatar", "equipped", "moves", "stats", "favoriteTeams",
  "level", "background", "ladder", "achievementCount", "punishment", "clan", "arena",
];

const users = await db.collection("users").select(...FIELDS, "dev").get();
const writer = db.bulkWriter();
for (const u of users.docs) {
  const data = u.data();
  void writer.set(db.collection("publicProfiles").doc(u.id), {
    uid: u.id,
    ...(data.dev ? { dev: true } : {}),
    ...Object.fromEntries(FIELDS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]])),
  });
}
await writer.close();
console.log(`${users.size} public profiles written.`);
