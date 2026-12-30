/**
 * Is the app working? Four numbers, read-only:
 *   - day-1 and day-7 return rate (from app_open events)
 *   - share of running leagues where 3+ members picked in the last 7 days
 *   - share of finished leagues that started a rematch
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/retention.mjs [--days=30]
 *
 * Reads every analytics batch and league bet in the window, so run it occasionally, not on a timer.
 */
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

initializeApp({ credential: applicationDefault() });
const db = getFirestore();
const DAY = 86_400_000;
const now = Date.now();
const days = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7)) || 30;
const pct = (n, of) => (of ? `${Math.round((100 * n) / of)}% (${n} of ${of})` : "no data yet");

const batches = await db.collection("analyticsBatches").where("at", ">=", Timestamp.fromMillis(now - days * DAY)).get();
const opens = new Map();
for (const b of batches.docs) {
  for (const e of b.get("events") ?? []) {
    if (e.name !== "app_open") continue;
    const uid = b.get("uid");
    opens.set(uid, [...(opens.get(uid) ?? []), e.clientAt]);
  }
}
// Cohorts are people who signed up inside the window; a day counts as hours 24-48 (or 168-192) after sign-up.
const users = await db.collection("users").where("createdAt", ">=", Timestamp.fromMillis(now - days * DAY)).select("createdAt", "dev").get();
const back = (n) => {
  const cohort = users.docs.filter((u) => !u.get("dev") && u.get("createdAt").toMillis() + (n + 1) * DAY <= now);
  const returned = cohort.filter((u) => {
    const from = u.get("createdAt").toMillis() + n * DAY;
    return (opens.get(u.id) ?? []).some((t) => t >= from && t < from + DAY);
  });
  return pct(returned.length, cohort.length);
};
console.log(`Came back on day 1: ${back(1)}`);
console.log(`Came back on day 7: ${back(7)}`);

const leagues = (await db.collection("leagues").select("status", "startsAt", "createdAt", "endsAt", "endedAt", "memberIds", "rematchId", "cancelled", "dev", "mode").get()).docs.filter((l) => !l.get("dev") && !l.get("cancelled"));
const running = leagues.filter((l) => l.get("status") === "active" && (l.get("memberIds") ?? []).length >= 2 && (l.get("startsAt") ?? l.get("createdAt")) <= now);
let lively = 0;
for (const l of running) {
  const since = now - 7 * DAY;
  // Pick'em and survivor leagues keep their picks in `picks`; the rest place league bets.
  const [bets, picks] = await Promise.all([l.ref.collection("leagueBets").select("uid", "createdAt", "placedAt").get(), l.ref.collection("picks").get()]);
  const at = (d) => {
    const v = d.get("placedAt") ?? d.get("createdAt") ?? d.get("updatedAt");
    return typeof v === "number" ? v : (v?.toMillis?.() ?? 0);
  };
  if (new Set([...bets.docs, ...picks.docs].filter((d) => at(d) >= since).map((d) => d.get("uid"))).size >= 3) lively++;
}
console.log(`Leagues with 3+ people picking this week: ${pct(lively, running.length)}`);
const finished = leagues.filter((l) => l.get("status") === "ended" && l.get("mode") !== "bracket" && (l.get("endedAt") ?? l.get("endsAt")) >= now - days * DAY);
console.log(`Finished leagues that started a rematch: ${pct(finished.filter((l) => l.get("rematchId")).length, finished.length)}`);
