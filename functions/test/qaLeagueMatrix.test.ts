import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { balance, call, clock, db, key, rejects, seedUser } from "./helpers";
import { createLeague, joinLeague } from "../src/callable/leagues";

// AI QA LG02/LG03: exhaustive supported picker combinations in isolated fake
// Firestore. Device checks and real security/transaction tests remain separate.
const NOW = Date.UTC(2026, 9, 1, 12);
const DAY = 86_400_000;
const durations = { "1 Month": 28, "6 Weeks": 42, "2 Months": 56, "3 Months": 91, "Full Season": null } as const;
const prizes = {
  "winner-all": { firstPct: 100, secondPct: 0, thirdPct: 0 },
  "top-2": { firstPct: 70, secondPct: 30, thirdPct: 0 },
  "top-3": { firstPct: 60, secondPct: 30, thirdPct: 10 },
} as const;
beforeEach(() => { db.reset(); clock.set(NOW); seedUser("ann", 100_000); seedUser("ben", 100_000); });
const base = () => ({ idempotencyKey: key(), name: "QA matrix", startingLeagueTokens: 10_000, duration: "1 Month", sports: ["NFL"], buyIn: 0, prizePreset: "winner-all", bankLoanEnabled: true, bankInterestRate: 10, bankInterestIntervalHours: 24 });

for (const tokens of [10_000, 50_000, 100_000, 250_000, 500_000]) {
  for (const buyIn of [0, 1_000, 2_500, 5_000, 10_000]) {
    for (const [preset, shares] of Object.entries(prizes)) {
      for (const [duration, days] of Object.entries(durations)) {
        test(`QA LG03 matrix: ${tokens} tokens / ${buyIn} buy-in / ${preset} / ${duration}`, async () => {
          const input = { ...base(), startingLeagueTokens: tokens, buyIn, prizePreset: preset, duration };
          const result = await call<{ leagueId: string; code: string }>(createLeague, "ann", input);
          await call(createLeague, "ann", input); // Same operation must not charge twice.
          await call(joinLeague, "ben", { code: result.code });
          await call(joinLeague, "ben", { code: result.code });
          const league = db.read(`leagues/${result.leagueId}`)!;
          const members = league.members as Record<string, { leagueTokens: number }>;
          assert.equal(balance("ann"), 100_000 - buyIn);
          assert.equal(balance("ben"), 100_000 - buyIn);
          assert.equal(league.pot, 2 * buyIn);
          assert.equal(balance("ann") + balance("ben") + Number(league.pot), 200_000);
          assert.deepEqual((league.memberIds as string[]).sort(), ["ann", "ben"]);
          assert.equal(members.ann!.leagueTokens, tokens);
          assert.equal(members.ben!.leagueTokens, tokens);
          assert.equal(league.startingLeagueTokens, tokens);
          assert.equal(league.duration, duration);
          assert.deepEqual(league.allowedSports, ["NFL"]);
          assert.deepEqual(league.prizeDistribution, { preset, ...shares });
          assert.equal(shares.firstPct + shares.secondPct + shares.thirdPct, 100);
          assert.equal(league.endsAt, days == null ? Date.UTC(2027, 1, 10, 23, 59) : NOW + days * DAY);
        });
      }
    }
  }
}

for (const rate of [0.5, 50]) for (const hours of [1, 168]) {
  test(`QA MONEY05 bank boundary: ${rate}% / ${hours}h`, async () => {
    const { leagueId } = await call<{ leagueId: string }>(createLeague, "ann", { ...base(), bankInterestRate: rate, bankInterestIntervalHours: hours });
    const league = db.read(`leagues/${leagueId}`)!;
    assert.equal(league.bankInterestRate, rate);
    assert.equal(league.bankInterestIntervalHours, hours);
  });
}

for (const mode of ["bankroll", "matchups"]) for (const cadence of ["weekly", "twice-weekly", "daily"]) {
  test(`QA LG02 cadence: ${mode} / ${cadence}`, async () => {
    const { leagueId } = await call<{ leagueId: string }>(createLeague, "ann", { ...base(), mode, matchupsEnabled: mode === "bankroll", matchupCadence: cadence });
    const league = db.read(`leagues/${leagueId}`)!;
    assert.equal(league.mode, mode);
    assert.equal(league.matchupsEnabled, true);
    assert.equal(league.matchupCadence, cadence);
  });
}

test("QA LG03/MONEY05 invalid picker boundaries cannot charge a wallet", async () => {
  for (const change of [
    { startingLeagueTokens: 9_999 }, { startingLeagueTokens: 500_001 },
    { buyIn: 1 }, { buyIn: 2_499 }, { duration: "2 Weeks" },
    { duration: "Full Season", sports: ["NFL", "NBA"] },
    { bankInterestRate: 0.49 }, { bankInterestRate: 50.01 },
    { bankInterestIntervalHours: 0 }, { bankInterestIntervalHours: 169 },
  ]) {
    await rejects(call(createLeague, "ann", { ...base(), ...change }), /Invalid|invalid|one sport|greater|less|custom/i);
    assert.equal(balance("ann"), 100_000);
    assert.equal(db.list("leagues/").length, 0);
  }
});
