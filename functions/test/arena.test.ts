import "./setup";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { balance, call, clock, db, finishGame, key, notifications, rejects, seedGame, seedUser } from "./helpers";
import { arenaCheckIn } from "../src/callable/arena";
import { cancelBet, placeBet } from "../src/callable/bets";
import { placeFreeBet } from "../src/callable/dailyPick";
import { createClan, joinClan, leaveClan, manageClan, sendClanMessage } from "../src/callable/clans";
import { ARENA_PICKS_PER_DAY, GROUP_SIZE, pointsFor, promotionSpots, rankGroup, publishLivePicks, scoreBots, weekKey } from "../src/lib/arena";
import { pairClans, warTotals, warWinner, type ClanWar } from "../src/lib/clans";
import { runArena } from "../src/scheduled/arena";
import { settleBetsForGame } from "../src/scheduled/settleBets";

// Wednesday, noon ET.
const START = Date.UTC(2026, 9, 7, 16);
const WEEK = "2026-10-05";
const NEXT_MONDAY = Date.UTC(2026, 9, 12, 12);

beforeEach(() => {
  db.reset();
  clock.set(START);
  for (const u of ["ann", "ben", "cat", "dan"]) seedUser(u, 100_000, u[0]!.toUpperCase() + u.slice(1));
});

const bet = (uid: string, gameId: string, side: "home" | "away" = "away") => call<{ betId: string; arena: boolean }>(placeBet, uid, { gameId, side, stake: 10, idempotencyKey: key() });
const row = (uid: string, week = WEEK) => db.read(`arenaWeeks/${week}/players/${uid}`);
/** Settles as the game sync does: CPU players first, then bets. */
const finish = async (id: string, h: number, a: number) => {
  finishGame(id, h, a);
  await scoreBots(id);
  await settleBetsForGame(id);
};
const clanInput = (over: Record<string, unknown> = {}) => ({ name: "Night Owls", tag: "OWL", icon: "owl", color: "#8B5CF6", open: true, ...over });
const make = (uid = "ann", over: Record<string, unknown> = {}) => call<{ clanId: string; code: string }>(createClan, uid, clanInput(over));
const war = (clanId: string) => db.read(`clanWars/${db.read(`clans/${clanId}`)!.warId}`) as unknown as ClanWar;

test("points: odds x 100 for a win, nothing for a loss, capped on long shots", () => {
  assert.deepEqual([pointsFor("won", 2.1), pointsFor("lost", 2.1), pointsFor("push", 2.1), pointsFor("won", 40)], [210, 0, 0, 1000]);
});

test("a first pick is enough: it enters the player, scores, and says so", async () => {
  seedGame("g1");
  const r = await bet("ann", "g1");
  assert.equal(r.arena, true);
  await finish("g1", 90, 101);
  const me = row("ann")!;
  assert.deepEqual([me.points, me.wins, me.picks, me.bestRun, me.groupId], [210, 1, 1, 1, "bronze_1"]);
  assert.deepEqual(me.sports, { NBA: 210 });
  assert.match(String(notifications("ann").find((n) => n.type === "bet_won")!.body), /\+210 Global League points/);
  // The CPU players were on it too: the underdog won.
  assert.deepEqual(db.read(`arenaWeeks/${WEEK}`)!.bots, { chalk: 0, dog: 210, home: 0 });
});

test("the free bet scores like any other pick", async () => {
  seedGame("g1");
  await call(placeFreeBet, "ann", { gameId: "g1", side: "home", idempotencyKey: key() });
  await finish("g1", 101, 90);
  assert.equal(row("ann")!.points, 180);
});

test("one scoring pick per game, five per day, and a cancel gives the slot back", async () => {
  for (let i = 0; i < 7; i++) seedGame(`g${i}`);
  const first = await bet("ann", "g0", "home");
  assert.equal((await bet("ann", "g0", "away")).arena, false, "the other side of the same game doesn't count");
  for (let i = 1; i < ARENA_PICKS_PER_DAY; i++) assert.equal((await bet("ann", `g${i}`)).arena, true);
  assert.equal((await bet("ann", "g5")).arena, false, "over the daily five");
  await call(cancelBet, "ann", { betId: first.betId });
  assert.equal((await bet("ann", "g6")).arena, true);
});

test("CPU players take two games a day and never the same one twice", async () => {
  for (const g of ["a", "b", "c"]) seedGame(g);
  for (const g of ["a", "b", "c"]) finishGame(g, 101, 90);
  assert.deepEqual([await scoreBots("a"), await scoreBots("a"), await scoreBots("b"), await scoreBots("c")], [true, false, true, false]);
  assert.deepEqual(db.read(`arenaWeeks/${WEEK}`)!.bots, { chalk: 360, dog: 0, home: 360 });
});

test("groups fill to the limit, then a new one opens", async () => {
  for (let i = 0; i <= GROUP_SIZE; i++) {
    seedUser(`p${i}`);
    await call(arenaCheckIn, `p${i}`, {});
  }
  assert.equal(row(`p${GROUP_SIZE - 1}`)!.groupId, "bronze_1");
  assert.equal(row(`p${GROUP_SIZE}`)!.groupId, "bronze_2");
  const again = await call<{ rank: number; players: number }>(arenaCheckIn, "p0", {});
  assert.deepEqual([again.rank, again.players], [1, GROUP_SIZE + 1]);
});

test("ranking: a lone player has to beat the bots to go up; idle players aren't ranked", () => {
  const me = { uid: "me", points: 300, wins: 2, picks: 3 };
  assert.equal(rankGroup("bronze", [me], { chalk: 400, dog: 0, home: 100 })[1]!.result, "stayed");
  assert.equal(rankGroup("bronze", [me], { chalk: 300, dog: 0, home: 100 })[0]!.uid, "me", "ties go to the player");
  assert.equal(rankGroup("bronze", [me, { uid: "idle", points: 0, wins: 0, picks: 0 }], { chalk: 0, dog: 0, home: 0 }).length, 4);
  assert.deepEqual([promotionSpots(4), promotionSpots(33)], [1, 5]);
  const big = rankGroup("gold", Array.from({ length: 12 }, (_, i) => ({ uid: `u${i}`, points: 1000 - i * 50, wins: 1, picks: 5 })), { chalk: 0, dog: 0, home: 0 });
  assert.equal(big[0]!.result, "promoted");
  assert.equal(big.at(-1)!.result, "relegated");
});

test("week close: moves tiers, pays once, waits for unsettled picks", async () => {
  for (let i = 0; i < 5; i++) seedGame(`g${i}`);
  for (let i = 0; i < 5; i++) await bet("ann", `g${i}`);
  for (let i = 0; i < 4; i++) await finish(`g${i}`, 90, 101);
  const before = balance("ann");
  clock.set(NEXT_MONDAY);
  assert.equal((await runArena(clock.get())).closed, 0, "g4 is still pending");
  await finish("g4", 90, 101);
  assert.equal((await runArena(clock.get())).closed, 1);
  assert.equal((await runArena(clock.get())).closed, 0);
  const arena = db.read("users/ann")!.arena as { tier: string; last: { rank: number; prize: number; points: number } };
  assert.equal(arena.tier, "silver");
  assert.deepEqual([arena.last.rank, arena.last.points, arena.last.prize], [1, 1050, 2000]);
  assert.equal(balance("ann"), before + 21 + 2000);
  await call(arenaCheckIn, "ann", {});
  assert.equal(row("ann", weekKey(clock.get()))!.groupId, "silver_1");
});

test("a new clan is in a war at once, against the CPU team, scored from zero", async () => {
  seedGame("early", { startsAt: clock.get() - 3_600_000 });
  await finish("early", 101, 90);
  const { clanId } = await make();
  const w = war(clanId);
  assert.equal(w.cpu, true);
  assert.deepEqual(w.cpuBase, { chalk: 180, dog: 0, home: 180 });
  assert.deepEqual(warTotals(w, w.cpuBase!, db.read(`arenaWeeks/${WEEK}`)!.botStars as never).totals.cpu, { stars: 0, points: 0 }, "what the bots did before the war doesn't count");
  seedGame("g1");
  await bet("ann", "g1");
  await finish("g1", 90, 101);
  assert.equal(war(clanId).sides[clanId]!.scores.ann!.points, 210);
  assert.match(String(notifications("ann").find((n) => n.type === "bet_won")!.body), /for Night Owls/);
  assert.ok(db.list(`clans/${clanId}/messages/`).some((m) => /Ann hit/.test(String(m.data.text))));
});

test("points from games that started before joining don't count for the clan", async () => {
  const { clanId } = await make();
  seedGame("g1");
  await bet("ben", "g1");
  clock.advanceHours(4);
  await call(joinClan, "ben", { clanId });
  await finish("g1", 90, 101);
  assert.equal(war(clanId).sides[clanId]!.scores.ben, undefined);
  assert.equal(row("ben")!.points, 210);
});

test("joining: open by id or quick, closed only by code, one clan at a time", async () => {
  const { clanId, code } = await make("ann", { open: false });
  await rejects(call(joinClan, "ben", { clanId }), /invite only/);
  await rejects(call(joinClan, "ben", { quick: true }), /No open clans/);
  await call(joinClan, "ben", { code: code.toLowerCase() });
  assert.equal((db.read("users/ben")!.clan as { id: string }).id, clanId);
  assert.equal(war(clanId).sides[clanId]!.count, 2);
  const other = await make("cat", { name: "Early Birds", tag: "EB" });
  await rejects(call(joinClan, "ben", { clanId: other.clanId }), /already in a clan/);
  assert.equal((await call<{ clanId: string }>(joinClan, "dan", { quick: true })).clanId, other.clanId);
  assert.equal(JSON.stringify(db.read(`clans/${clanId}`)).includes(code), false, "the public card never shows the code");
});

test("names are unique and clean", async () => {
  await make();
  await rejects(make("ben", { name: "night owls" }), /taken/);
  await rejects(make("ben", { name: "The Rapists" }), /guidelines/);
  await rejects(make("ben", { name: "Fine Name", tag: "FAG" }), /guidelines/);
});

test("roles: members can't manage, co-leaders can't touch the leader, a removed player can't return", async () => {
  const { clanId, code } = await make();
  for (const u of ["ben", "cat"]) await call(joinClan, u, { clanId });
  await rejects(call(manageClan, "ben", { action: "kick", uid: "cat" }), /leader/);
  await call(manageClan, "ann", { action: "role", uid: "ben", role: "coleader" });
  await rejects(call(manageClan, "ben", { action: "kick", uid: "ann" }), /can't remove/);
  await call(manageClan, "ben", { action: "kick", uid: "cat" });
  assert.equal(db.read("users/cat")!.clan, null);
  await rejects(call(joinClan, "cat", { code }), /removed/);
  await call(leaveClan, "ann", {});
  assert.equal(db.read(`clans/${clanId}`)!.leaderUid, "ben");
  await call(leaveClan, "ben", {});
  assert.equal(db.read(`clans/${clanId}`), undefined);
  assert.equal(db.list(`clans/${clanId}/`).length, 0);
  await make("cat");
});

test("clan chat: members only, filtered, rate limited", async () => {
  const { clanId } = await make();
  const id = () => `m_${key()}`;
  await rejects(call(sendClanMessage, "ben", { text: "hi", id: id() }), /not in a clan/);
  await call(sendClanMessage, "ann", { text: "you slut", id: id() });
  await rejects(call(sendClanMessage, "ann", { text: "again", id: id() }), /Slow down/);
  const texts = db.list(`clans/${clanId}/messages/`).filter((d) => d.data.kind === "text").map((d) => d.data.text);
  assert.deepEqual(texts, ["you ****"]);
});

test("invites go to friends only", async () => {
  await make();
  await rejects(call(manageClan, "ann", { action: "invite", uid: "ben" }), /friends/);
  db.seed("friendships/ann_ben", { users: ["ann", "ben"] });
  await call(manageClan, "ann", { action: "invite", uid: "ben" });
  assert.equal(notifications("ben").filter((n) => n.type === "clan_invite").length, 1);
});

const side = (id: string, pts: number[], stars: Record<string, Record<string, number>> = {}) => ({
  clanId: id, name: id, tag: id, icon: "", color: "", trophies: 0, count: pts.length,
  scores: Object.fromEntries(pts.map((p, i) => [`${id}${i}`, { uid: `${id}${i}`, name: "", points: p, wins: 0, picks: 1 }])),
  roster: pts.map((_, i) => ({ uid: `${id}${i}`, name: "" })), used: {}, flying: {}, log: [],
  stars: Object.fromEntries(Object.entries(stars).map(([d, t]) => [d, Object.fromEntries(Object.entries(t).map(([u, n]) => [u, { s: n, uid: "", name: "" }]))])),
});

test("war scoring: same number of bases each way, stars first, points break a tie", () => {
  const zero = { chalk: 0, dog: 0, home: 0 };
  const w = (a: ReturnType<typeof side>, b: ReturnType<typeof side>) => warTotals({ cpu: false, cpuBase: null, startsAt: 0, sides: { a, b } }, zero);
  // b5 is a reserve: stars against it don't count.
  const one = w(side("a", [500, 400], { d1: { b0: 3, b5: 3 }, d2: { b0: 2 } }), side("b", [300, 300, 300, 300, 300, 300], { d1: { a1: 2 } }));
  assert.equal(one.lineup, 2);
  assert.deepEqual(one.totals, { a: { stars: 5, points: 900 }, b: { stars: 2, points: 600 } });
  assert.equal(warWinner(one.totals), "a");
  assert.equal(warWinner(w(side("a", [100]), side("b", [200])).totals), "b");
  assert.equal(warWinner(w(side("a", [100]), side("b", [100])).totals), null);
});

test("attacks: aimed picks land on their base, only the best hit counts, others land where they help", async () => {
  const { clanId } = await make();
  for (let i = 0; i < 4; i++) seedGame(`g${i}`);
  const aim = (g: string, sd: "home" | "away", target?: string) => call<{ betId: string }>(placeBet, "ann", { gameId: g, side: sd, stake: 10, target, idempotencyKey: key() });
  const first = await aim("g0", "away", "cpu_dog"); // 2.10x: 2 stars
  const s = () => war(clanId).sides[clanId]!;
  const day = Object.keys(s().used)[0]!;
  assert.deepEqual([s().used[day]!.ann, s().flying[first.betId]!.t, s().flying[first.betId]!.s], [1, "cpu_dog", 2]);
  assert.doesNotMatch(JSON.stringify(s().flying), /g0"|NYK|away/, "the map never shows the pick");
  await call(cancelBet, "ann", { betId: first.betId });
  assert.deepEqual([s().used[day]!.ann, Object.keys(s().flying).length], [0, 0]);

  await aim("g0", "away", "cpu_dog");
  await aim("g1", "home", "cpu_dog"); // 1.80x: also 2 stars, nothing to add
  await aim("g2", "away", "somebody_else"); // not a base: lands on an open one
  await aim("g3", "home"); // loses
  await finish("g0", 90, 101);
  await finish("g1", 101, 90);
  await finish("g2", 90, 101);
  await finish("g3", 90, 101);
  assert.equal(Object.keys(s().flying).length, 0);
  assert.deepEqual(Object.entries(s().stars[day]!).map(([t, h]) => [t, h.s]), [["cpu_dog", 2], ["cpu_chalk", 2]]);
  assert.deepEqual(s().log.map((l) => [l.t, l.s, l.gain]), [["cpu_dog", 2, 2], ["cpu_dog", 2, 0], ["cpu_chalk", 2, 2]]);
  assert.equal(warTotals(war(clanId), { chalk: 0, dog: 0, home: 0 }).totals[clanId]!.stars, 4);
});

test("live picks go on the group row at kickoff, not before, and come off when they settle", async () => {
  seedGame("g1");
  const { betId } = await bet("ann", "g1");
  assert.equal(row("ann"), undefined);
  await publishLivePicks("g1");
  assert.deepEqual((row("ann")!.live as Record<string, { g: string; s: string; o: number }>)[betId], { g: "g1", m: "ml", s: "away", side: "away", l: null, o: 2.1 });
  await finish("g1", 90, 101);
  assert.deepEqual(row("ann")!.live, {});
});

test("stadiums: most wins there this month holds it, and counts restart monthly", async () => {
  const a = await make();
  const b = await make("ben", { name: "Early Birds", tag: "EB" });
  await call(joinClan, "cat", { clanId: b.clanId });
  const venue = "Arrowhead Stadium";
  const held = () => (db.read("maps/stadiums")?.held as Record<string, { clanId: string; wins: number }> | undefined)?.["arrowhead-stadium"];
  const play = async (id: string, who: string[]) => {
    seedGame(id, { venue, city: "Kansas City" });
    for (const u of who) await bet(u, id);
    await finish(id, 90, 101);
  };
  await play("g1", ["ann"]);
  assert.deepEqual([held()!.clanId, held()!.wins], [a.clanId, 1]);
  await play("g2", ["ben"]);
  assert.equal(held()!.clanId, a.clanId, "level isn't enough");
  await play("g3", ["cat"]);
  assert.deepEqual([held()!.clanId, held()!.wins], [b.clanId, 2]);
  assert.ok(db.list(`clans/${b.clanId}/messages/`).some((m) => m.data.text === "We took Arrowhead Stadium from Night Owls"));
  assert.ok(db.list(`clans/${a.clanId}/messages/`).some((m) => /Early Birds took Arrowhead/.test(String(m.data.text))));
  clock.set(Date.UTC(2026, 10, 4, 17));
  await play("g4", ["ann"]);
  assert.deepEqual([held()!.clanId, held()!.wins], [a.clanId, 1], "a new month starts from zero");
  await call(leaveClan, "ann", {});
  assert.equal(held(), undefined);
});

test("nudges: one a day per player, not once their picks are in", async () => {
  const { clanId } = await make();
  for (const u of ["ben", "cat"]) await call(joinClan, u, { clanId });
  await call(manageClan, "ben", { action: "nudge", uid: "cat" });
  await call(manageClan, "ann", { action: "nudge", uid: "cat" });
  assert.equal(notifications("cat").filter((n) => n.type === "clan_nudge").length, 1);
  for (let i = 0; i < 5; i++) seedGame(`g${i}`);
  for (let i = 0; i < 5; i++) await bet("ann", `g${i}`);
  await call(manageClan, "ben", { action: "nudge", uid: "ann" });
  assert.equal(notifications("ann").filter((n) => n.type === "clan_nudge").length, 0);
});

test("rallies carry the server's own price, and only for games that haven't started", async () => {
  const { clanId } = await make();
  seedGame("g1");
  await call(sendClanMessage, "ann", { id: `r_${key()}`, pick: { gameId: "g1", selection: "away" } });
  const m = db.list(`clans/${clanId}/messages/`).find((d) => d.data.kind === "rally")!;
  assert.deepEqual([(m.data.rally as { odds: number }).odds, (m.data.rally as { teamAbbr: string }).teamAbbr], [2.1, "NYK"]);
  clock.advanceHours(4);
  await rejects(call(sendClanMessage, "ann", { id: `r_${key()}`, pick: { gameId: "g1", selection: "away" } }), /started/);
});

test("clubhouse: scenes and banners unlock with war wins", async () => {
  const { clanId } = await make();
  await rejects(call(manageClan, "ann", { action: "house", scene: "galaxy", banner: "plain" }), /Win more/);
  db.seed(`clans/${clanId}`, { ...db.read(`clans/${clanId}`)!, wins: 4 });
  await call(manageClan, "ann", { action: "house", scene: "night_stadium", banner: "chevron" });
  assert.deepEqual(db.read(`clans/${clanId}`)!.house, { scene: "night_stadium", banner: "chevron" });
});

test("pairing: similar size first, no immediate repeats, odd one out plays the CPU team", () => {
  const p = pairClans([
    { id: "a", count: 1, trophies: 0, lastOpponent: "b" },
    { id: "b", count: 1, trophies: 0, lastOpponent: "a" },
    { id: "c", count: 2, trophies: 10 },
    { id: "d", count: 9, trophies: 0 },
    { id: "e", count: 8, trophies: 20 },
  ]);
  assert.equal(p.flat().filter(Boolean).length, 5);
  assert.ok(!p.some(([x, y]) => (x === "a" && y === "b") || (x === "b" && y === "a")));
  assert.equal(p.filter(([, y]) => y === null).length, 1);
});

test("a full week: clans are paired, the winner takes trophies, only those who played are paid, once", async () => {
  const a = await make();
  const b = await make("ben", { name: "Early Birds", tag: "EB" });
  await call(joinClan, "cat", { clanId: a.clanId });
  clock.set(NEXT_MONDAY);
  assert.deepEqual(await runArena(clock.get()), { closed: 1, wars: 1 });
  assert.equal((await runArena(clock.get())).wars, 0);
  assert.deepEqual([...war(a.clanId).clanIds].sort(), [a.clanId, b.clanId].sort());

  for (let i = 0; i < 3; i++) seedGame(`g${i}`);
  for (let i = 0; i < 3; i++) await bet("ann", `g${i}`, "away");
  for (let i = 0; i < 3; i++) await bet("ben", `g${i}`, "home");
  await bet("cat", "g0", "away");
  for (let i = 0; i < 3; i++) await finish(`g${i}`, 90, 101);
  const at = ["ann", "ben", "cat"].map(balance);
  clock.set(NEXT_MONDAY + 7 * 86_400_000);
  await runArena(clock.get());
  await runArena(clock.get());
  assert.equal(db.read(`clans/${a.clanId}`)!.trophies, 30);
  assert.equal(db.read(`clans/${b.clanId}`)!.trophies, 0);
  assert.deepEqual(notifications("ann").filter((n) => n.type === "clan_war").map((n) => n.delta), [1000]);
  assert.deepEqual(notifications("ben").filter((n) => n.type === "clan_war").map((n) => n.delta), [250]);
  assert.equal(notifications("cat").filter((n) => n.type === "clan_war").length, 0);
  assert.equal(balance("ben") - at[1]!, 250);
});
