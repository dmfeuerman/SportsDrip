import { db, FieldValue } from "./economy";
import { decide } from "./settlement";
import { stadiumWin, venueOf, type Venue } from "./stadiums";
import { nyDay } from "./streak";
import { weekKey, weekWindow } from "./weekly";

/**
 * The Global League: one weekly race everybody is in from their first pick.
 *
 *   arenaWeeks/{week}                 fill pointers per tier, the CPU players' scores, closedAt
 *   arenaWeeks/{week}/players/{uid}   one player's week: points, record, group, clan
 *
 * Scoring is about picking well, not about bankroll: the first ARENA_PICKS_PER_DAY straight
 * picks a player has on each day's games count, one per game, whatever the stake (the free
 * bet counts too). A winner scores its odds x 100, a loser scores nothing. Every pick is
 * worth roughly the same on average, so neither long shots nor heavy favourites is a trick,
 * and backing both sides of a game does nothing: only the first pick on it counts.
 */

export const ARENA_PICKS_PER_DAY = 5;
export const GROUP_SIZE = 30;
export const ARENA_TIERS = ["bronze", "silver", "gold", "platinum", "diamond"] as const;
export type ArenaTier = (typeof ARENA_TIERS)[number];
export const arenaTierOf = (t: unknown): ArenaTier => ((ARENA_TIERS as readonly string[]).includes(t as string) ? (t as ArenaTier) : "bronze");
/** Longest price that scores in full. */
const MAX_SCORING_ODDS = 10;

export const pointsFor = (outcome: "won" | "lost" | "push", odds: number): number => (outcome === "won" ? Math.round(Math.min(odds, MAX_SCORING_ODDS) * 100) : 0);

export const arenaWeekRef = (week: string) => db.collection("arenaWeeks").doc(week);
export const arenaPlayerRef = (week: string, uid: string) => arenaWeekRef(week).collection("players").doc(uid);

// ---------------------------------------------------------------------------
// CPU players. Labelled as such in the app. They follow one fixed rule each, on real games
// with real results, so there is always someone to beat, even for the first player here.
// ---------------------------------------------------------------------------

export const BOTS = [
  { id: "chalk", name: "Chalk Bot" },
  { id: "dog", name: "Underdog Bot" },
  { id: "home", name: "Home Bot" },
] as const;
export type BotId = (typeof BOTS)[number]["id"];
/** Fewer than a player gets, so someone who shows up daily has the edge. */
export const BOT_PICKS_PER_DAY = 2;
export type BotScores = Partial<Record<BotId, number>>;
export const botScores = (v: unknown): Record<BotId, number> => {
  const s = (v ?? {}) as BotScores;
  return { chalk: s.chalk ?? 0, dog: s.dog ?? 0, home: s.home ?? 0 };
};

/** War stars for a winning pick: longer odds hit harder. */
export const starsFor = (odds: number): 1 | 2 | 3 => (odds >= 2.5 ? 3 : odds >= 1.7 ? 2 : 1);

/** The CPU players' war stars by ET day, from the first game of the day only. `at` is its kickoff. */
export type BotStars = Record<string, { at: number } & BotScores>;

/** Scores the CPU players on a finished game: the first two games of each day to finish. */
export async function scoreBots(gameId: string): Promise<boolean> {
  const game = await db.collection("games").doc(gameId).get();
  const home = game.get("homeScore") as number | null | undefined;
  const away = game.get("awayScore") as number | null | undefined;
  const homeOdds = game.get("homeTeam.odds") as number | null | undefined;
  const awayOdds = game.get("awayTeam.odds") as number | null | undefined;
  const startsAt = game.get("startsAt") as number | undefined;
  if (game.get("status") !== "final" || typeof home !== "number" || typeof away !== "number" || !homeOdds || !awayOdds || !startsAt) return false;
  const week = weekKey(startsAt);
  const day = nyDay(startsAt);
  const picks: Record<BotId, "home" | "away"> = {
    chalk: homeOdds <= awayOdds ? "home" : "away",
    dog: homeOdds <= awayOdds ? "away" : "home",
    home: "home",
  };
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(arenaWeekRef(week));
    if (snap.get("closedAt")) return false;
    const played = (snap.get("botGames") as Record<string, string[]> | undefined) ?? {};
    const today = played[day] ?? [];
    if (today.includes(gameId) || today.length >= BOT_PICKS_PER_DAY) return false;
    const scores = botScores(snap.get("bots"));
    const stars: { at: number } & BotScores = { at: startsAt };
    for (const b of BOTS) {
      const side = picks[b.id];
      const odds = side === "home" ? homeOdds : awayOdds;
      const outcome = decide({ market: "ml", selection: side, side, line: null }, home, away);
      scores[b.id] += pointsFor(outcome, odds);
      stars[b.id] = outcome === "won" ? starsFor(odds) : 0;
    }
    tx.set(arenaWeekRef(week), { week, bots: scores, botGames: { ...played, [day]: [...today, gameId] }, ...(today.length ? {} : { botStars: { ...((snap.get("botStars") as BotStars | undefined) ?? {}), [day]: stars } }), ...(snap.exists ? {} : { closedAt: null }) }, { merge: true });
    return true;
  });
}

// ---------------------------------------------------------------------------
// Placing: does this pick count?
// ---------------------------------------------------------------------------

/** The clan a pick on a game at `startsAt` counts for: only games that kick off after they joined. Reads only. */
async function clanFor(tx: FirebaseFirestore.Transaction, user: FirebaseFirestore.DocumentSnapshot, uid: string, startsAt: number) {
  const clanId = user.get("clan.id") as string | undefined;
  if (!clanId) return null;
  const clan = await tx.get(db.collection("clans").doc(clanId));
  const joinedAt = clan.get(`members.${uid}.joinedAt`) as number | undefined;
  return joinedAt && startsAt >= joinedAt ? clan : null;
}

/** That clan's live war for the week, if the game kicks off after the war began. Reads only. */
async function warFor(tx: FirebaseFirestore.Transaction, clan: FirebaseFirestore.DocumentSnapshot | null, week: string, startsAt: number) {
  const warId = clan?.get("warId") as string | undefined;
  if (!clan || !warId || clan.get("warWeek") !== week) return null;
  const war = await tx.get(db.collection("clanWars").doc(warId));
  if (!war.exists || war.get("status") !== "active" || startsAt < (war.get("startsAt") as number)) return null;
  return { clanId: clan.id, clan, war };
}

/**
 * Decides at placement whether a pick scores, and shows it on the clan war map as an attack
 * on its way. Call before the transaction's first write. `bet` goes on the bet document and
 * `user` on the user document. Null when the day's scoring picks are used or this game
 * already has one. `target` is who it's aimed at; it's checked when the pick settles.
 */
export async function arenaPlacement(
  tx: FirebaseFirestore.Transaction,
  user: FirebaseFirestore.DocumentSnapshot,
  p: { uid: string; betId: string; game: FirebaseFirestore.DocumentSnapshot; startsAt: number; odds: number; target?: string; now: number }
): Promise<{ bet: Record<string, unknown>; user: { arenaPicks: Record<string, string[]> }; write: () => void } | null> {
  if (!p.startsAt) return null;
  const gameId = p.game.id;
  const day = nyDay(p.startsAt);
  const all = (user.get("arenaPicks") as Record<string, string[]> | undefined) ?? {};
  const used = all[day] ?? [];
  if (used.includes(gameId) || used.length >= ARENA_PICKS_PER_DAY) return null;
  const from = nyDay(p.now - 86_400_000);
  const kept = Object.fromEntries(Object.entries(all).filter(([d]) => d >= from));
  const week = weekKey(p.startsAt);
  const w = await warFor(tx, await clanFor(tx, user, p.uid, p.startsAt), week, p.startsAt);
  const venue = venueOf(p.game);
  return {
    bet: { arenaWeek: week, ...(p.target ? { arenaTarget: p.target } : {}), ...(venue ? { venue } : {}) },
    user: { arenaPicks: { ...kept, [day]: [...used, gameId] } },
    write: () => {
      if (!w) return;
      const at = `sides.${w.clanId}`;
      tx.update(w.war.ref, {
        [`${at}.used.${day}.${p.uid}`]: FieldValue.increment(1),
        // The league sees who is attacking whom and for how much, never the pick itself.
        [`${at}.flying.${p.betId}`]: { uid: p.uid, t: p.target ?? null, s: starsFor(p.odds), day, at: p.startsAt },
      });
    },
  };
}

/** Hands a cancelled pick's slot back and takes its attack off the map. Call before the transaction's first write. */
export async function arenaRelease(
  tx: FirebaseFirestore.Transaction,
  user: FirebaseFirestore.DocumentSnapshot,
  bet: FirebaseFirestore.DocumentSnapshot
): Promise<{ user: Record<string, unknown>; write: () => void }> {
  const week = bet.get("arenaWeek") as string | undefined;
  if (!week) return { user: {}, write: () => {} };
  const uid = bet.get("uid") as string;
  const startsAt = bet.get("startsAt") as number;
  const day = nyDay(startsAt);
  const all = (user.get("arenaPicks") as Record<string, string[]> | undefined) ?? {};
  const w = await warFor(tx, await clanFor(tx, user, uid, startsAt), week, startsAt);
  const flying = w?.war.get(`sides.${w.clanId}.flying.${bet.id}`);
  return {
    user: { arenaPicks: { ...all, [day]: (all[day] ?? []).filter((g) => g !== bet.get("gameId")) } },
    write: () => {
      if (!w || !flying) return;
      tx.update(w.war.ref, {
        [`sides.${w.clanId}.flying.${bet.id}`]: FieldValue.delete(),
        [`sides.${w.clanId}.used.${day}.${uid}`]: FieldValue.increment(-1),
      });
    },
  };
}

/**
 * At kickoff a pick stops being a secret worth copying: it goes on its owner's Global
 * League row, so everyone in the group can see where they'd stand if the scores held.
 */
export async function publishLivePicks(gameId: string): Promise<number> {
  const open = await db.collection("bets").where("gameId", "==", gameId).where("status", "==", "pending").limit(500).get();
  const scoring = open.docs.filter((d) => d.get("arenaWeek"));
  for (const d of scoring) await ensureArenaEntry(d.get("uid") as string, d.get("arenaWeek") as string);
  for (let i = 0; i < scoring.length; i += 400) {
    const batch = db.batch();
    for (const d of scoring.slice(i, i + 400)) {
      batch.update(arenaPlayerRef(d.get("arenaWeek") as string, d.get("uid") as string), {
        [`live.${d.id}`]: { g: gameId, m: d.get("market"), s: d.get("selection"), side: d.get("side") ?? null, l: d.get("line") ?? null, o: d.get("odds") },
      });
    }
    await batch.commit();
  }
  return scoring.length;
}

// ---------------------------------------------------------------------------
// The week's entry
// ---------------------------------------------------------------------------

/**
 * Puts a player in the week, in a group of up to GROUP_SIZE from their own tier. Groups
 * fill in the order people turn up, so the race exists immediately.
 */
export async function ensureArenaEntry(uid: string, week: string): Promise<boolean> {
  const ref = arenaPlayerRef(week, uid);
  if ((await ref.get()).exists) return false;
  return db.runTransaction(async (tx) => {
    const [entry, wk, user] = await Promise.all([tx.get(ref), tx.get(arenaWeekRef(week)), tx.get(db.collection("users").doc(uid))]);
    if (entry.exists || !user.exists || wk.get("closedAt")) return false;
    const tier = arenaTierOf(user.get("arena.tier"));
    const open = (wk.get("open") as Partial<Record<ArenaTier, { n: number; count: number }>> | undefined) ?? {};
    let slot = open[tier] ?? { n: 1, count: 0 };
    if (slot.count >= GROUP_SIZE) slot = { n: slot.n + 1, count: 0 };
    const clan = user.get("clan") as { id: string; tag: string } | null | undefined;
    tx.set(arenaWeekRef(week), { week, open: { ...open, [tier]: { n: slot.n, count: slot.count + 1 } }, ...(wk.exists ? {} : { closedAt: null, bots: botScores(null) }) }, { merge: true });
    tx.set(ref, {
      uid,
      week,
      name: (user.get("displayName") as string | undefined) ?? "Player",
      tier,
      groupId: `${tier}_${slot.n}`,
      clan: clan ? { id: clan.id, tag: clan.tag } : null,
      points: 0,
      wins: 0,
      losses: 0,
      picks: 0,
      run: 0,
      bestRun: 0,
      sports: {},
      joinedAt: Date.now(),
    });
    return true;
  });
}

// ---------------------------------------------------------------------------
// Settling
// ---------------------------------------------------------------------------

export interface ClanWarSide {
  clanId: string;
  name: string;
  tag: string;
  icon: string;
  color: string;
  trophies: number;
  /** Most members it has had during the war. */
  count: number;
  /** Who the other side can attack, in order. The first `lineup` are bases, the rest are reserves. */
  roster: Array<{ uid: string; name: string }>;
  /** Scoring picks used, by ET game day then player. */
  used: Record<string, Record<string, number>>;
  /** Attacks on their way: picks placed and not settled, by bet. */
  flying: Record<string, { uid: string; t: string | null; s: number; day: string; at: number }>;
  /** Best result on each enemy base, by ET game day. Bases rebuild every day; the stars are kept. */
  stars: Record<string, Record<string, { s: number; uid: string; name: string }>>;
  /** Latest hits, newest last, for replaying what you missed. */
  log: Array<{ id: string; uid: string; name: string; t: string; tn: string; s: number; gain: number; p: number; at: number }>;
  scores: Record<string, { uid: string; name: string; points: number; wins: number; picks: number }>;
}

interface ArenaCredit {
  points: number;
  clan: string | null;
  write: () => void;
}

/**
 * Reads everything a scoring pick touches (call before the transaction's first write) and
 * returns the writes. Null when the pick doesn't score or its week is already closed.
 */
export async function arenaCredit(
  tx: FirebaseFirestore.Transaction,
  bet: FirebaseFirestore.DocumentSnapshot,
  outcome: "won" | "lost" | "push",
  now: number
): Promise<ArenaCredit | null> {
  const week = bet.get("arenaWeek") as string | undefined;
  if (!week) return null;
  const uid = bet.get("uid") as string;
  const ref = arenaPlayerRef(week, uid);
  const [entry, wk, user] = await Promise.all([tx.get(ref), tx.get(arenaWeekRef(week)), tx.get(db.collection("users").doc(uid))]);
  if (!entry.exists || wk.get("closedAt")) return null;
  const points = pointsFor(outcome, bet.get("odds") as number);
  const startsAt = (bet.get("startsAt") as number | undefined) ?? 0;

  const myClan = await clanFor(tx, user, uid, startsAt);
  const w = await warFor(tx, myClan, week, startsAt);
  const venue = bet.get("venue") as Venue | undefined;
  const atStadium = outcome === "won" && myClan && venue ? await stadiumWin(tx, venue, myClan, startsAt, now, bet.id) : null;
  const run = outcome === "won" ? ((entry.get("run") as number) ?? 0) + 1 : outcome === "lost" ? 0 : ((entry.get("run") as number) ?? 0);
  const sport = bet.get("sport") as string;
  const name = (user.get("displayName") as string | undefined) ?? "Player";
  return {
    points,
    clan: w ? (w.clan.get("name") as string) : null,
    write: () => {
      tx.update(ref, {
        name,
        points: FieldValue.increment(points),
        picks: FieldValue.increment(1),
        wins: FieldValue.increment(outcome === "won" ? 1 : 0),
        losses: FieldValue.increment(outcome === "lost" ? 1 : 0),
        run,
        bestRun: Math.max((entry.get("bestRun") as number) ?? 0, run),
        [`sports.${sport}`]: FieldValue.increment(points),
        [`live.${bet.id}`]: FieldValue.delete(),
      });
      atStadium?.();
      if (!w) return;
      const { clanId, clan, war } = w;
      const side = `sides.${clanId}`;
      const mine = war.get(`${side}.scores.${uid}`) as ClanWarSide["scores"][string] | undefined;
      const update: Record<string, unknown> = {
        [`${side}.scores.${uid}`]: { uid, name, points: (mine?.points ?? 0) + points, wins: (mine?.wins ?? 0) + (outcome === "won" ? 1 : 0), picks: (mine?.picks ?? 0) + 1 },
        [`${side}.flying.${bet.id}`]: FieldValue.delete(),
      };
      if (outcome === "won") {
        const day = nyDay(startsAt);
        const taken = (war.get(`${side}.stars.${day}`) as Record<string, { s: number }> | undefined) ?? {};
        const bases = warBases(war.data() as Parameters<typeof warBases>[0], clanId);
        const aimed = bases.find((b) => b.uid === bet.get("arenaTarget"));
        // Not aimed (placed from an ordinary slip), or aimed at someone who isn't a base: it lands where it helps most.
        const target = aimed ?? [...bases].sort((a, b) => (taken[a.uid]?.s ?? 0) - (taken[b.uid]?.s ?? 0))[0];
        if (target) {
          const s = starsFor(bet.get("odds") as number);
          const gain = Math.max(0, s - (taken[target.uid]?.s ?? 0));
          if (gain) update[`${side}.stars.${day}.${target.uid}`] = { s, uid, name };
          const log = (war.get(`${side}.log`) as ClanWarSide["log"] | undefined) ?? [];
          update[`${side}.log`] = [...log.slice(-(WAR_LOG - 1)), { id: bet.id, uid, name, t: target.uid, tn: target.name, s, gain, p: points, at: now }];
          tx.set(clan.ref.collection("messages").doc(`win_${bet.id}`), {
            uid: "",
            name: "",
            kind: "win",
            by: uid,
            stars: gain,
            text: `${name} hit ${bet.get("label") ?? bet.get("teamAbbr")} against ${target.name}: ${gain ? `+${gain} ${gain === 1 ? "star" : "stars"}` : "base already cleared"}, +${points}`,
            at: now,
          });
        }
      }
      tx.update(war.ref, update);
    },
  };
}

const WAR_LOG = 16;
export const WAR_LINEUP = 5;

/**
 * Who `clanId` attacks. Against the CPU team, always its three players. Against a clan, the
 * first few on the other roster: five, or fewer when either side is smaller, so both sides
 * have the same number of bases to hit and to be hit on.
 */
export function warBases(war: { cpu: boolean; sides: Record<string, Pick<ClanWarSide, "clanId" | "roster" | "count">> }, clanId: string): Array<{ uid: string; name: string }> {
  if (war.cpu) return BOTS.map((b) => ({ uid: `cpu_${b.id}`, name: b.name }));
  const sides = Object.values(war.sides);
  const n = Math.max(1, Math.min(WAR_LINEUP, ...sides.map((s) => s.count)));
  return (sides.find((s) => s.clanId !== clanId)?.roster ?? []).slice(0, n);
}

// ---------------------------------------------------------------------------
// Ranking a group (pure)
// ---------------------------------------------------------------------------

export interface GroupRow {
  uid: string;
  points: number;
  wins: number;
  picks: number;
  bot?: boolean;
}
export type ArenaResult = "promoted" | "relegated" | "stayed";

/** How many places go up: a third of the table, five at most. */
export const promotionSpots = (rows: number): number => Math.max(1, Math.min(5, Math.floor(rows / 3)));
/** How many go down: a fifth of the table, once it has ten rows. */
export const relegationSpots = (rows: number): number => (rows >= 10 ? Math.min(5, Math.floor(rows / 5)) : 0);

/** Players who made no scoring pick sat the week out: they aren't ranked and don't move. */
export function rankGroup(tier: ArenaTier, players: GroupRow[], bots: Record<BotId, number>): Array<GroupRow & { rank: number; result: ArenaResult }> {
  const rows: GroupRow[] = [
    ...players.filter((p) => p.picks > 0),
    ...BOTS.map((b) => ({ uid: `cpu_${b.id}`, points: bots[b.id], wins: 0, picks: 0, bot: true })),
  ].sort((a, b) => b.points - a.points || Number(!!a.bot) - Number(!!b.bot) || b.wins - a.wins || (a.uid < b.uid ? -1 : 1));
  const up = promotionSpots(rows.length);
  const down = relegationSpots(rows.length);
  return rows.map((r, i) => ({
    ...r,
    rank: i + 1,
    result: i < up && r.points > 0 && tier !== "diamond" ? "promoted" : i >= rows.length - down && tier !== "bronze" ? "relegated" : "stayed",
  }));
}

export { weekKey, weekWindow };
