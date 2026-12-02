import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { call, clock, db, key, rejects, seedUser } from "./helpers";
import { createLeague } from "../src/callable/leagues";
import { joinBeforeStart as joinLeague } from "./helpers";
import { sendTaunt } from "../src/callable/taunts";

beforeEach(() => {
  db.reset();
  clock.set(Date.UTC(2026, 9, 5, 16));
});

test("dance moves: owned move, any league member or whole league, one retry-safe row", async () => {
  seedUser("ann", 1000, "Ann");
  seedUser("ben", 1000, "Ben");
  seedUser("cat", 1000, "Cat");
  const { leagueId, code } = await call<{ leagueId: string; code: string }>(createLeague, "ann", {
    idempotencyKey: key(),
    name: "Taunts",
    startingLeagueTokens: 10_000,
    duration: "1 Month",
    sports: ["NBA"],
    buyIn: 0,
    prizePreset: "winner-all",
    bankLoanEnabled: false,
    bankInterestRate: 10,
    bankInterestIntervalHours: 24,
  });
  await call(joinLeague, "ben", { code });
  await call(joinLeague, "cat", { code });
  await db.doc(`leagues/${leagueId}/matchups/2026-10-05`).set({ pairs: [{ aUid: "ann", bUid: "ben" }, { aUid: "cat", bUid: null }] });

  const base = { scope: "league", leagueId, matchupId: "2026-10-05" };
  await rejects(call(sendTaunt, "ann", { ...base, receiverUid: "ben", moveId: "moonwalk" }), /don't own/);
  await call(sendTaunt, "ann", { ...base, receiverUid: "ben", moveId: "cheer" });
  const msgs = db.list(`leagues/${leagueId}/messages/`).filter((m) => m.data.kind === "taunt");
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0]!.data.moveId, "cheer");
  await rejects(call(sendTaunt, "ann", { ...base, receiverUid: "ben", moveId: "fist_pump" }), /already sent/);
  await call(sendTaunt, "ann", { scope: "league", leagueId, moveId: "cheer", clientId: "whole_league_1" });
  await call(sendTaunt, "ben", { ...base, receiverUid: "cat", moveId: "cheer", clientId: "to_cat_123" });
  assert.equal(db.list(`leagues/${leagueId}/messages/`).filter((m) => m.data.kind === "taunt").length, 3);
});
