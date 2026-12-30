import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { balance, call, clock, db, finishGame, key, notifications, rejects, seedGame, seedUser } from "./helpers";
import { cancelBet, placeBet } from "../src/callable/bets";
import { createLeague, joinLeague, placeLeagueBet, rematchLeague } from "../src/callable/leagues";
import { normalizePhone } from "../src/callable/profile";
import { makeFlashPick } from "../src/callable/flash";
import { STARTING_BALANCE } from "../src/lib/economy";
import { payFinishBonus } from "../src/lib/finishBonus";
import { publicFields } from "../src/lib/publicProfile";
import { nyDay } from "../src/lib/streak";
import { revealSealedPicks } from "../src/lib/sealedPicks";
import { jobsAlwaysOn } from "../src/lib/onlineSchedule";
import { settleLeagueBetsForGame } from "../src/scheduled/settleBets";

const START = Date.UTC(2026, 9, 1, 16);
const DAY = 86_400_000;

beforeEach(() => {
  db.reset();
  clock.set(START);
  for (const u of ["ann", "ben", "cat"]) seedUser(u, 100_000, u[0]!.toUpperCase() + u.slice(1));
});

const make = (over: Record<string, unknown> = {}) =>
  call<{ leagueId: string; code: string }>(createLeague, "ann", {
    idempotencyKey: key(),
    name: "Weekend",
    startingLeagueTokens: 10_000,
    duration: "3 Days",
    sports: ["NBA"],
    buyIn: 0,
    prizePreset: "winner-all",
    bankLoanEnabled: false,
    bankInterestRate: 10,
    bankInterestIntervalHours: 24,
    ...over,
  });
const doc = (id: string) => db.read(`leagues/${id}`)!;
const bet = (uid: string, leagueId: string, over: Record<string, unknown> = {}) =>
  call<{ betId: string }>(placeLeagueBet, uid, { leagueId, gameId: "g1", side: "away", stake: 500, idempotencyKey: key(), ...over });

test("launch switch is off unless JOBS_ALWAYS_ON=1", () => {
  delete process.env.JOBS_ALWAYS_ON;
  assert.equal(jobsAlwaysOn(), false);
  process.env.JOBS_ALWAYS_ON = "1";
  assert.equal(jobsAlwaysOn(), true);
  delete process.env.JOBS_ALWAYS_ON;
});

test("phone numbers are stored one way and bad ones refused", () => {
  assert.equal(normalizePhone("(415) 555-2671"), "+14155552671");
  assert.equal(normalizePhone("1 415 555 2671"), "+14155552671");
  assert.equal(normalizePhone("555-2671"), null);
});

test("a public profile never carries the balance, limits or breaks", () => {
  const p = publicFields({ displayName: "Ann", balance: 5, limits: { daily: 1 }, breakUntil: 9, streakLog: {}, level: 2 });
  assert.deepEqual(p, { displayName: "Ann", level: 2 });
});

test("paid Flash Picks are refused while the switch is off", async () => {
  delete process.env.FLASH_PAID_ENABLED;
  seedGame("g1", { status: "live", startsAt: clock.get() - 600_000, homeScore: 0, awayScore: 0 });
  // Today's free ones are used up.
  db.seed("users/ann", { ...db.read("users/ann")!, flashToday: { day: nyDay(clock.get()), count: 3, freeCount: 3 } });
  await rejects(call(makeFlashPick, "ann", { gameId: "g1", side: "home", stake: 100, idempotencyKey: key() }), /free|tomorrow/i);
  assert.equal(balance("ann"), 100_000);
});

test("new players start with 10,000", () => assert.equal(STARTING_BALANCE, 10_000));

test("placing and cancelling a bet leaves no streak behind", async () => {
  seedGame("g1");
  const r = await call<{ betId: string }>(placeBet, "ann", { gameId: "g1", side: "home", stake: 100, idempotencyKey: key() });
  assert.equal((db.read("users/ann")!.streak as { count: number }).count, 1);
  await call(cancelBet, "ann", { betId: r.betId });
  assert.equal((db.read("users/ann")!.streak as { count: number }).count, 0);
  assert.equal(balance("ann"), 100_000);
});

test("quick league: starts with player two, takes friends for a day, then locks", async () => {
  const { leagueId, code } = await make();
  await call(joinLeague, "ben", { code });
  const l = doc(leagueId);
  assert.ok((l.startsAt as number) <= clock.get());
  assert.equal((l.endsAt as number) - (l.startsAt as number), 3 * DAY);
  clock.advanceHours(20);
  await call(joinLeague, "cat", { code });
  assert.equal((doc(leagueId).memberIds as string[]).length, 3);
  seedUser("dan", 100_000, "Dan");
  clock.advanceHours(6);
  await rejects(call(joinLeague, "dan", { code }), /started|closed|locked/i);
});

test("survivor doesn't fit in a quick league", async () => {
  await rejects(make({ mode: "survivor" }), /./);
});

test("sealed pick: nothing leaks before kickoff, everything opens at it, and it settles", async () => {
  const { leagueId, code } = await make();
  await call(joinLeague, "ben", { code });
  seedGame("g1");
  const { betId } = await bet("ben", leagueId, { hidden: true });
  const at = `leagues/${leagueId}`;
  const seen = JSON.stringify([db.read(`${at}/leagueBets/${betId}`), db.read(`${at}/messages/bet_${betId}`), db.read(`${at}/gameSides/g1`) ?? null]);
  assert.doesNotMatch(seen, /NYK|Knicks|"away"|2\.1\b|1050/);
  assert.equal(db.read(`${at}/sealedPicks/${betId}`)!.uid, "ben");
  await rejects(bet("ann", leagueId, { tailOf: betId }), /sealed|kickoff/i);

  assert.equal(await revealSealedPicks("g1"), 1);
  assert.equal(await revealSealedPicks("g1"), 0, "only once");
  assert.equal(db.read(`${at}/leagueBets/${betId}`)!.teamAbbr, "NYK");
  assert.equal(db.read(`${at}/sealedPicks/${betId}`), undefined);
  assert.match(db.read(`${at}/messages/reveal_g1`)!.text as string, /Ben on/);

  finishGame("g1", 90, 101);
  await settleLeagueBetsForGame("g1");
  assert.equal(db.read(`${at}/leagueBets/${betId}`)!.status, "won");
});

test("a sealed pick still settles if kickoff was missed", async () => {
  const { leagueId, code } = await make();
  await call(joinLeague, "ben", { code });
  seedGame("g1");
  const { betId } = await bet("ben", leagueId, { hidden: true });
  finishGame("g1", 90, 101);
  await settleLeagueBetsForGame("g1");
  assert.equal(db.read(`leagues/${leagueId}/leagueBets/${betId}`)!.status, "won");
  const n = notifications("ben").find((x) => x.type === "league_bet_won" || /won/i.test(String(x.type)))!;
  assert.match(String((n.data as { moment?: string } | undefined)?.moment ?? n.body), /passed Ann|1st/);
});

test("rematch: same rules, one league however many people tap it, others still have to join", async () => {
  const { leagueId, code } = await make();
  await call(joinLeague, "ben", { code });
  await rejects(call(rematchLeague, "ann", { leagueId }), /./);
  db.seed(`leagues/${leagueId}`, { ...doc(leagueId), status: "ended", endedAt: clock.get() });
  const a = await call<{ leagueId: string; duplicate: boolean; member: boolean }>(rematchLeague, "ann", { leagueId });
  const b = await call<{ leagueId: string; duplicate: boolean; member: boolean; code: string }>(rematchLeague, "ben", { leagueId });
  assert.equal(a.leagueId, b.leagueId);
  assert.deepEqual([a.duplicate, a.member, b.duplicate, b.member], [false, true, true, false]);
  assert.equal(doc(a.leagueId).duration, "3 Days");
  assert.equal(doc(leagueId).rematchId, a.leagueId);
  await call(joinLeague, "ben", { code: b.code });
  await rejects(call(rematchLeague, "cat", { leagueId }), /./);
});

test("finish bonus: needs three people who played, and pays once", async () => {
  const members = (n: number) => Object.fromEntries(["ann", "ben", "cat"].map((u, i) => [u, { uid: u, displayName: u, betsWon: i < n ? 3 : 0, betsLost: 0, betsPush: 0 }]));
  const results = ["ann", "ben", "cat"].map((memberId, i) => ({ memberId, rank: i + 1 }));
  db.seed("leagues/x", { name: "X", status: "ended", members: members(2), results });
  assert.equal(await payFinishBonus("x", clock.get()), 0);
  db.seed("leagues/x", { name: "X", status: "ended", members: members(3), results });
  assert.equal(await payFinishBonus("x", clock.get()), 3);
  assert.equal(await payFinishBonus("x", clock.get()), 0);
  assert.deepEqual(["ann", "ben", "cat"].map((u) => balance(u)), [103_000, 101_500, 100_750]);
});
