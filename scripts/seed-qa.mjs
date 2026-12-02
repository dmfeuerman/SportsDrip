/**
 * QA seed: loginable test accounts + your account in every kind of league,
 * with friends, a pending request, a stranger, DMs, league chat, loans and
 * dance moves. Leagues and accounts go through the real deployed callables
 * (createProfile, createLeague, joinLeague, …) so the data is exactly what the
 * app makes. Everything is tagged `dev: true`.
 *
 * Usage (from the repo root):
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/seed-qa.mjs
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/seed-qa.mjs --reset
 *
 * Options:
 *   --me=<email>   your account (default dylan.m.feuerman@gmail.com; Google/Apple sign-ins are found too)
 *   --uid=<uid>    your account by Firebase UID instead of email
 *   --cash         also top your account up to 1,000,000 credits (buy-in leagues need credits)
 *   --reset        delete the QA accounts and every dev:true league/chat/friendship, then exit
 *
 * QA logins: qa1@sportdrip.test … qa6@sportdrip.test, password SportDripQA!1
 * Re-running is safe: existing accounts are reused and a fresh set of leagues is made.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const ME_EMAIL = args.me ?? "dylan.m.feuerman@gmail.com";
const PASSWORD = "SportDripQA!1";
const env = Object.fromEntries(
  readFileSync(new URL("../artifacts/mobile/.env", import.meta.url), "utf8")
    .split("\n").filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")])
);
const API_KEY = env.EXPO_PUBLIC_FIREBASE_API_KEY;
const PROJECT = env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
const FN = `https://us-central1-${PROJECT}.cloudfunctions.net`;

initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();

const QA = [
  { n: 1, name: "QA Ann", user: "qa_ann" },
  { n: 2, name: "QA Ben", user: "qa_ben" },
  { n: 3, name: "QA Cat", user: "qa_cat" },
  { n: 4, name: "QA Dev", user: "qa_dev" }, // sends you a friend request
  { n: 5, name: "QA Eve", user: "qa_eve" }, // stranger: league-mate, not a friend (test Add friend)
  { n: 6, name: "QA Fay", user: "qa_fay" }, // in no leagues with you
].map((q) => ({ ...q, email: `qa${q.n}@sportdrip.test` }));

const log = (...a) => console.log(...a);
const pairId = (a, b) => [a, b].sort().join("_");
const key = () => randomUUID().replace(/-/g, "").slice(0, 24);

// ── auth + callables ──────────────────────────────────────────────────────
const tokens = new Map();
async function idToken(uid) {
  const hit = tokens.get(uid);
  if (hit && hit.exp > Date.now()) return hit.token;
  const custom = await auth.createCustomToken(uid);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`token for ${uid}: ${JSON.stringify(j.error ?? j)}`);
  tokens.set(uid, { token: j.idToken, exp: Date.now() + 50 * 60_000 });
  return j.idToken;
}
async function call(uid, name, data) {
  const r = await fetch(`${FN}/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${await idToken(uid)}` },
    body: JSON.stringify({ data }),
  });
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(`${name}: ${j.error.status ?? ""} ${j.error.message ?? ""}`.trim());
  return j.result;
}
async function soft(label, fn) {
  try { const r = await fn(); log(`  ✓ ${label}`); return r; }
  catch (e) { log(`  ✗ ${label} — ${e.message}`); return null; }
}

// ── find your account (email sign-in, or Google/Apple where the email lives on the provider) ──
async function findMe() {
  if (args.uid) return auth.getUser(args.uid);
  try { return await auth.getUserByEmail(ME_EMAIL); } catch { /* try providers */ }
  const want = ME_EMAIL.toLowerCase();
  let page;
  do {
    page = await auth.listUsers(1000, page?.pageToken);
    const hit = page.users.find((u) => u.providerData.some((p) => (p.email ?? "").toLowerCase() === want));
    if (hit) return hit;
  } while (page.pageToken);
  throw new Error(`No account for ${ME_EMAIL}. Signed in with Apple "Hide my email"? Find your UID in Firebase Console → Authentication and run with --uid=<UID>.`);
}

// ── reset ─────────────────────────────────────────────────────────────────
async function deleteWhereDev(col, recursive = false) {
  const snap = await db.collection(col).where("dev", "==", true).get();
  for (const d of snap.docs) recursive ? await db.recursiveDelete(d.ref) : await d.ref.delete();
  return snap.size;
}
async function reset() {
  log("Resetting QA data…");
  for (const q of QA) {
    try {
      const u = await auth.getUserByEmail(q.email);
      await db.recursiveDelete(db.collection("users").doc(u.uid));
      await auth.deleteUser(u.uid);
      log(`  deleted ${q.email}`);
    } catch { /* not there */ }
  }
  for (const q of QA) await db.collection("usernames").doc(q.user).delete().catch(() => {});
  for (const [col, rec] of [["leagues", true], ["leagueInvites", false], ["friendships", false], ["friendRequests", false]]) {
    log(`  ${col}: ${await deleteWhereDev(col, rec)} removed`);
  }
  const me = await findMe();
  const threads = await db.collection("directMessages").where("dev", "==", true).get();
  for (const t of threads.docs) await db.recursiveDelete(t.ref);
  log(`  dm threads: ${threads.size} removed`);
  log(`Done. ${ME_EMAIL} (${me.uid}) is untouched apart from leaving the deleted leagues.`);
}

// ── accounts ──────────────────────────────────────────────────────────────
async function ensureAccount(q) {
  let u;
  try { u = await auth.getUserByEmail(q.email); }
  catch { u = await auth.createUser({ email: q.email, password: PASSWORD, displayName: q.name, emailVerified: true }); }
  const ref = db.collection("users").doc(u.uid);
  if (!(await ref.get()).exists) {
    await call(u.uid, "createProfile", { username: q.user, displayName: q.name, age: 25, birthMonth: (q.n % 12) + 1, acceptedTerms: true });
  }
  // Old enough and high enough level that sending credits and friend loans are unlocked (7 days, level 5).
  await ref.set({ dev: true, balance: 1_000_000, xp: 50_000, createdAt: Timestamp.fromMillis(Date.now() - 30 * 86_400_000) }, { merge: true });
  log(`  ✓ ${q.email} → ${u.uid}`);
  return { ...q, uid: u.uid };
}

// ── leagues ───────────────────────────────────────────────────────────────
const BASE = {
  name: "QA", startingLeagueTokens: 100_000, duration: "1 Month", sports: ["NBA", "NFL"], buyIn: 0,
  prizePreset: "winner-all", bankLoanEnabled: true, bankInterestRate: 10, bankInterestIntervalHours: 24,
  mode: "bankroll", matchupsEnabled: false, matchupCadence: "weekly", stimulusEnabled: false, startNow: true,
};
function leagueMatrix(bracketTemplateId) {
  const L = [
    { who: "me", name: "QA Bankroll basic", o: {} },
    { who: "qa", name: "QA Buy-in 2.5k top-3", o: { buyIn: 2_500, prizePreset: "top-3", bankLoanEnabled: false, startingLeagueTokens: 500_000, duration: "3 Months", sports: ["NBA", "NFL", "NHL", "NCAAB"] } },
    { who: "qa", name: "QA Buy-in 10k top-2", o: { buyIn: 10_000, prizePreset: "top-2", startingLeagueTokens: 250_000, duration: "2 Months" } },
    { who: "qa", name: "QA Stimulus 6wk", o: { stimulusEnabled: true, duration: "6 Weeks", startingLeagueTokens: 10_000 } },
    { who: "qa", name: "QA Bank 50% hourly", o: { bankInterestRate: 50, bankInterestIntervalHours: 1, startingLeagueTokens: 50_000 } },
    { who: "qa", name: "QA Bankroll+matchups", o: { matchupsEnabled: true, matchupCadence: "weekly" } },
    { who: "me", name: "QA H2H weekly", o: { mode: "matchups", matchupCadence: "weekly" } },
    { who: "qa", name: "QA H2H twice-weekly", o: { mode: "matchups", matchupCadence: "twice-weekly" } },
    { who: "qa", name: "QA H2H daily", o: { mode: "matchups", matchupCadence: "daily" } },
    { who: "me", name: "QA Pick'em", o: { mode: "pickem" } },
    { who: "qa", name: "QA Survivor", o: { mode: "survivor" } },
    { who: "qa", name: "QA Full season NFL", o: { duration: "Full Season", sports: ["NFL"] } },
    { who: "qa", name: "QA Soccer MLB", o: { sports: ["Soccer", "MLB", "NCAAF"] } },
    { who: "qa", name: "QA Scheduled start", o: { startNow: false, startsAt: Date.now() + 2 * 86_400_000 }, scheduled: true },
    { who: "qa", name: "QA Solo (no joiners)", o: {}, solo: true },
    { who: "me", name: "QA Mine solo", o: {}, solo: true },
  ];
  if (bracketTemplateId) L.push({ who: "qa", name: "QA Bracket", o: { mode: "bracket", bracketTemplateId } });
  else log("  (no bracketTemplates docs: bracket league skipped)");
  return L;
}

async function joinBeforeStart(leagueId, code, uids) {
  const ref = db.collection("leagues").doc(leagueId);
  const startsAt = (await ref.get()).get("startsAt");
  await ref.update({ startsAt: Date.now() + 3_600_000 });
  try { for (const u of uids) await soft(`  join ${leagueId.slice(-6)} as ${u.slice(0, 6)}`, () => call(u, "joinLeague", { code })); }
  finally { await ref.update({ startsAt: startsAt ?? Date.now() }); }
}

// ── main ──────────────────────────────────────────────────────────────────
async function main() {
  if (args.reset) return reset();
  log(`Project ${PROJECT}`);
  const meUser = await findMe();
  const me = meUser.uid;
  const meName = (await db.collection("users").doc(me).get()).get("displayName") ?? "You";
  log(`You: ${ME_EMAIL} → ${me} (${meName})`);
  if (args.cash) { await db.collection("users").doc(me).set({ balance: 1_000_000 }, { merge: true }); log("  topped you up to 1,000,000"); }

  log("\nAccounts");
  const qa = [];
  for (const q of QA) qa.push(await ensureAccount(q));
  const [ann, ben, cat, dev, eve, fay] = qa;

  log("\nFriends");
  const batch = db.batch();
  for (const f of [ann, ben, cat]) batch.set(db.collection("friendships").doc(pairId(me, f.uid)), { users: [me, f.uid].sort(), dev: true, createdAt: FieldValue.serverTimestamp() }, { merge: true });
  batch.set(db.collection("friendships").doc(pairId(ann, ben)), { users: [ann.uid, ben.uid].sort(), dev: true, createdAt: FieldValue.serverTimestamp() }, { merge: true });
  batch.set(db.collection("friendRequests").doc(`${dev.uid}_${me}`), { from: dev.uid, to: me, status: "pending", dev: true, createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  log("  ✓ you ↔ Ann, Ben, Cat · Dev → you (pending) · Eve stranger · Fay no leagues");

  log("\nLeagues");
  const tpl = await db.collection("bracketTemplates").limit(1).get();
  const made = [];
  for (const [i, spec] of leagueMatrix(tpl.docs[0]?.id).entries()) {
    const creator = spec.who === "me" ? me : qa[i % 3].uid;
    const res = await soft(spec.name, () => call(creator, "createLeague", { ...BASE, ...spec.o, name: spec.name, idempotencyKey: key() }));
    if (!res) continue;
    await db.collection("leagues").doc(res.leagueId).set({ dev: true }, { merge: true });
    await db.collection("leagueInvites").doc(res.code).set({ dev: true }, { merge: true });
    made.push({ ...spec, leagueId: res.leagueId, code: res.code, creator });
    if (spec.solo) continue;
    const joiners = [me, ann.uid, ben.uid, eve.uid].filter((u) => u !== creator);
    if (spec.scheduled) { for (const u of joiners) await soft(`  join as ${u.slice(0, 6)}`, () => call(u, "joinLeague", { code: res.code })); }
    else await joinBeforeStart(res.leagueId, res.code, joiners);
  }

  log("\nActivity");
  const main = made.find((l) => l.name === "QA Bankroll basic");
  const h2h = made.find((l) => l.name === "QA H2H weekly");
  const now = Date.now();
  for (const l of [main, h2h].filter(Boolean)) {
    const lines = [[ann, "who's fading the late game?"], [eve, "first time here, be nice"], [ben, "bank loan incoming 😬"]];
    for (const [j, [u, text]] of lines.entries()) {
      await db.collection("leagues").doc(l.leagueId).collection("messages").doc(`qa_${now.toString(36)}_${j}`).set({
        uid: u.uid, name: u.name, kind: "text", text, at: now + j, replyTo: null, reactions: {}, reactors: {}, dev: true, createdAt: FieldValue.serverTimestamp(),
      });
    }
    log(`  ✓ chat in ${l.name}`);
  }
  for (const [j, f] of [ann, ben].entries()) {
    const threadId = me < f.uid ? `dm_${me}_${f.uid}` : `dm_${f.uid}_${me}`;
    await db.collection("directMessages").doc(threadId).set({ dev: true }, { merge: true });
    const id = `dm_qa_${now.toString(36)}_${j}`;
    await db.collection("directMessages").doc(threadId).collection("messages").doc(id).set({
      id, threadId, senderUid: f.uid, senderName: f.name, recipientUid: me, recipientName: meName,
      kind: "text", text: j ? "send me a dance move" : "you see that line?", at: now + j, replyTo: null, dev: true, createdAt: FieldValue.serverTimestamp(),
    });
  }
  log("  ✓ DMs from Ann and Ben");
  if (main) {
    await soft("Ann requests a peer loan", () => call(ann.uid, "requestPeerLoan", { leagueId: main.leagueId, amount: 5_000, rate: 10, message: "QA loan, fund me", idempotencyKey: key() }));
    await soft("Ben takes a bank loan", () => call(ben.uid, "takeBankLoan", { leagueId: main.leagueId, amount: 2_000, idempotencyKey: key() }));
    await soft("Ann sends a dance move to the league", () => call(ann.uid, "sendTaunt", { scope: "league", leagueId: main.leagueId, moveId: "cheer", clientId: `qa_${key().slice(0, 12)}` }));
  }
  await soft("Ben sends you a dance move (DM)", () => call(ben.uid, "sendTaunt", { scope: "dm", receiverUid: me, matchupId: "friend", moveId: "cheer", clientId: `qa_${key().slice(0, 12)}` }));

  log("\nClothes and league bets");
  const catalog = (await db.collection("catalog").limit(300).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const games = (await db.collection("games").where("status", "==", "upcoming").limit(20).get()).docs.map((d) => d.id);
  if (!games.length) log("  (no upcoming games in Firestore yet: league bets skipped. Run again once games sync.)");
  // One outfit per slot, rotated per person so everyone looks different.
  const SLOT_ORDER = ["top", "bottom", "shoes", "hat", "outerwear"];
  const outfits = SLOT_ORDER.map((slot) => catalog.filter((i) => i.slot === slot && i.id)).filter((l) => l.length);
  const looks = qa.map((q) => q.uid);
  for (const [n, uid] of looks.entries()) {
    const who = qa[n].name;
    const equipped = {};
    for (const [k, list] of outfits.entries()) {
      const item = list[(n + k) % list.length];
      await soft(`${who} buys ${item.name ?? item.id}`, () => call(uid, "purchaseItem", { itemId: item.id, idempotencyKey: key() }));
      await soft(`${who} wears ${item.name ?? item.id}`, () => call(uid, "equipItem", { slot: item.slot, itemId: item.id }));
      equipped[item.slot] = item.id;
    }
  }

  // League bets: every member of each league (not solo, not scheduled) places one bet on an upcoming game.
  if (games.length) {
    for (const l of made.filter((x) => !x.solo && !x.scheduled)) {
      const members = qa.map((q) => q.uid).filter((u) => u !== l.creator);
      for (const [n, uid] of members.entries()) {
        const gameId = games[(n + made.indexOf(l)) % games.length];
        await soft(`${l.name}: bet by ${qa.find((q) => q.uid === uid).name}`, () =>
          call(uid, "placeLeagueBet", { leagueId: l.leagueId, gameId, side: n % 2 ? "away" : "home", stake: 1000, idempotencyKey: key() })
        );
      }
    }
  }

  log("\nSummary");
  for (const l of made) log(`  ${l.code}  ${l.name}${l.creator === me ? "  (yours)" : ""}`);
  log(`\nQA logins: qa1…qa6@sportdrip.test / ${PASSWORD}`);
  log("Wipe it all: node scripts/seed-qa.mjs --reset");
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
