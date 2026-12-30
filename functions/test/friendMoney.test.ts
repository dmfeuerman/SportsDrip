import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { call, clock, db, key, rejects, seedUser } from "./helpers";
import { Timestamp } from "./fakeFirestore";
import { offerFriendLoan, repayFriendLoan, requestFriendLoan, respondFriendLoan, sendCredits } from "../src/callable/friendMoney";

const NOW = Date.UTC(2026, 9, 5, 16);
const bal = async (uid: string) => (await db.doc(`users/${uid}`).get()).get("balance") as number;

/** Level 5+ and joined 30 days ago: sending credits and loans are unlocked. */
async function veteran(uid: string, balance = 10_000) {
  seedUser(uid, balance, uid);
  await db.doc(`users/${uid}`).update({ xp: 50_000, createdAt: new Timestamp(Math.floor((NOW - 30 * 86_400_000) / 1000), 0) });
}

beforeEach(async () => {
  db.reset();
  clock.set(NOW);
  await veteran("ann");
  await veteran("ben");
  seedUser("newbie", 10_000);
  db.seed("friendships/ann_ben", { users: ["ann", "ben"] });
  db.seed("friendships/ann_newbie", { users: ["ann", "newbie"] });
});

test("sendCredits: friends only, moves the exact amount once, gated for new accounts", async () => {
  const k = key();
  await call(sendCredits, "ann", { toUid: "ben", amount: 1_000, idempotencyKey: k });
  assert.equal(await bal("ann"), 9_000);
  assert.equal(await bal("ben"), 11_000);
  await call(sendCredits, "ann", { toUid: "ben", amount: 1_000, idempotencyKey: k });
  assert.equal(await bal("ann"), 9_000, "retry is a no-op");
  await rejects(call(sendCredits, "ben", { toUid: "newbie", amount: 100, idempotencyKey: key() }), /friends/);
  await rejects(call(sendCredits, "newbie", { toUid: "ann", amount: 100, idempotencyKey: key() }), /level|7 days/);
  await rejects(call(sendCredits, "ann", { toUid: "ann", amount: 100, idempotencyKey: key() }), /yourself/);
});

test("friend loans are off unless the switch is on", async () => {
  delete process.env.FRIEND_LOANS_ENABLED;
  await rejects(call(requestFriendLoan, "ben", { toUid: "ann", amount: 2_000, interestPct: 10 }), /available/);
  process.env.FRIEND_LOANS_ENABLED = "1";
});

test("friend loans: request → accept moves principal, repay returns it to the lender", async () => {
  const req = await call<{ loanId?: string; id?: string }>(requestFriendLoan, "ben", { toUid: "ann", amount: 2_000, interestPct: 10 });
  const loanId = req.loanId ?? req.id!;
  assert.ok(loanId);
  await call(respondFriendLoan, "ann", { loanId, action: "accept" });
  assert.equal(await bal("ann"), 8_000);
  assert.equal(await bal("ben"), 12_000);
  const owed = (await db.doc(`friendLoans/${loanId}`).get()).get("owed") as number;
  assert.ok(owed >= 2_000);
  await rejects(call(repayFriendLoan, "ann", { loanId, amount: 100, idempotencyKey: key() }), /borrower/);
  await call(repayFriendLoan, "ben", { loanId, amount: owed, idempotencyKey: key() });
  assert.equal(await bal("ann"), 8_000 + owed);
  assert.equal(await bal("ben"), 12_000 - owed);
});

test("friend loans: offer can be declined, nothing moves", async () => {
  const res = await call<{ loanId?: string; id?: string }>(offerFriendLoan, "ann", { toUid: "ben", amount: 500, interestPct: 0 });
  await call(respondFriendLoan, "ben", { loanId: res.loanId ?? res.id!, action: "decline" });
  assert.equal(await bal("ann"), 10_000);
  assert.equal(await bal("ben"), 10_000);
});
