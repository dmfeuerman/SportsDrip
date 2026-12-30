import type { IconName } from "@/components/ui";
import { quoteMarket } from "@/lib/markets";
import { livePosition } from "@/lib/odds";
import { nyDayOf, weekDays } from "@/lib/streakGrid";
import type { Game, Side } from "@/types/game";

/** Global League and clan wars, client side. Rules mirror functions/src/lib/arena.ts and lib/clans.ts. */

export const ARENA_PICKS_PER_DAY = 5;
export type ArenaTier = "bronze" | "silver" | "gold" | "platinum" | "diamond";
/** `scene` is the tier's arena (constants/backgrounds.ts); `color` is also its avatar frame. */
export const TIER: Record<ArenaTier, { label: string; color: string; next: string | null; scene: string }> = {
  bronze: { label: "Bronze", color: "#CD7F32", next: "Silver", scene: "locker_room" },
  silver: { label: "Silver", color: "#B8C4D6", next: "Gold", scene: "hardwood_court" },
  gold: { label: "Gold", color: "#F5B82E", next: "Platinum", scene: "night_stadium" },
  platinum: { label: "Platinum", color: "#5FD3C4", next: "Diamond", scene: "neon_city" },
  diamond: { label: "Diamond", color: "#7DB9FF", next: null, scene: "galaxy" },
};
export const tierOf = (t: unknown): ArenaTier => (typeof t === "string" && t in TIER ? (t as ArenaTier) : "bronze");

export type BotId = "chalk" | "dog" | "home";
export type BotScores = Partial<Record<BotId, number>>;
export const BOTS: Array<{ id: BotId; name: string; rule: string; icon: IconName }> = [
  { id: "chalk", name: "Chalk Bot", rule: "Always takes the favorite", icon: "robot" },
  { id: "dog", name: "Underdog Bot", rule: "Always takes the underdog", icon: "robot-angry" },
  { id: "home", name: "Home Bot", rule: "Always takes the home team", icon: "robot-happy" },
];
export const botOf = (uid: string) => BOTS.find((b) => `cpu_${b.id}` === uid);

export interface ArenaPlayer {
  uid: string;
  name: string;
  tier: ArenaTier;
  groupId: string;
  clan: { id: string; tag: string } | null;
  points: number;
  wins: number;
  losses: number;
  picks: number;
  bestRun: number;
  sports: Record<string, number>;
  /** Scoring picks on games that have kicked off, by bet. */
  live?: Record<string, LivePick>;
}
export interface LivePick {
  g: string;
  m: "ml" | "spread" | "total";
  s: "home" | "away" | "over" | "under";
  side: Side | null;
  l: number | null;
  o: number;
}
export interface ArenaLast {
  week: string;
  rank: number;
  of: number;
  points: number;
  result: "promoted" | "relegated" | "stayed";
  prize: number;
}

/** Monday (ET) of the week `now` is in. */
export const arenaWeekOf = (now: number): string => weekDays(now)[0]!;
/** When the week ends: midnight ET going into Monday. */
export const arenaWeekEnd = (week: string): number => Date.parse(`${week}T05:00:00Z`) + 7 * 86_400_000;
export function timeLeft(ms: number): string {
  if (ms <= 0) return "Finishing up";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h left`;
  return h > 0 ? `${h}h left` : `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

/** Scoring picks still open on games played that ET day. */
export const scoringPicksLeft = (picks: Record<string, string[]> | undefined, at: number): number =>
  Math.max(0, ARENA_PICKS_PER_DAY - (picks?.[nyDayOf(at)]?.length ?? 0));

export const promotionSpots = (rows: number): number => Math.max(1, Math.min(5, Math.floor(rows / 3)));
export const relegationSpots = (rows: number): number => (rows >= 10 ? Math.min(5, Math.floor(rows / 5)) : 0);

export type GroupRow = Pick<ArenaPlayer, "uid" | "name" | "points" | "wins" | "losses" | "picks" | "clan"> & { bot?: boolean };
/** Same order as the server's. Players with no settled scoring pick yet are listed apart. */
export function groupTable(players: ArenaPlayer[], bots: BotScores): { ranked: GroupRow[]; waiting: GroupRow[] } {
  const rows: GroupRow[] = [
    ...players.filter((p) => p.picks > 0),
    ...BOTS.map((b) => ({ uid: `cpu_${b.id}`, name: b.name, points: bots[b.id] ?? 0, wins: 0, losses: 0, picks: 0, clan: null, bot: true })),
  ];
  const ranked = rows.sort((a, b) => b.points - a.points || Number(!!a.bot) - Number(!!b.bot) || b.wins - a.wins || (a.uid < b.uid ? -1 : 1));
  return { ranked, waiting: players.filter((p) => p.picks === 0) };
}

/** Points a player would add if every live game ended on its current score. */
export function livePoints(p: Pick<ArenaPlayer, "live">, games: Map<string, Game>): number {
  return Object.values(p.live ?? {}).reduce((sum, b) => {
    const g = games.get(b.g);
    return g?.status === "live" && livePosition(g, { side: b.side, market: b.m, selection: b.s, line: b.l }) === "ahead" ? sum + pointsAt(b.o) : sum;
  }, 0);
}
export const pointsAt = (odds: number): number => Math.round(Math.min(odds, 10) * 100);

// ── picks from a war or chase ────────────────────────────────────────────

/** War stars for a winning pick. */
export const starsFor = (odds: number): 1 | 2 | 3 => (odds >= 2.5 ? 3 : odds >= 1.7 ? 2 : 1);

export interface Shot {
  game: Game;
  side: Side;
  odds: number;
  stars: 1 | 2 | 3;
}
/** Every moneyline side that would still score, soonest game first. */
export function openShots(games: Game[], picks: Record<string, string[]> | undefined, now: number, until = Infinity): Shot[] {
  const out: Shot[] = [];
  for (const game of [...games].sort((a, b) => a.startsAt - b.startsAt)) {
    if (game.status !== "upcoming" || game.disrupted || game.startsAt <= now + 60_000 || game.startsAt >= until) continue;
    if (picks?.[nyDayOf(game.startsAt)]?.includes(game.id) || scoringPicksLeft(picks, game.startsAt) < 1) continue;
    for (const side of ["away", "home"] as const) {
      const odds = quoteMarket(game, "ml", side).odds;
      if (odds) out.push({ game, side, odds, stars: starsFor(odds) });
    }
  }
  return out;
}

/** Stars this shot adds on average: what it gains over the base's current best, times its implied chance. */
const worth = (s: Shot, taken: number) => Math.max(0, s.stars - taken) / s.odds;

// ── clans ────────────────────────────────────────────────────────────────

export const CLAN_MAX = 25;
export const CLAN_ICONS = [
  "shield-star", "sword-cross", "crown", "fire", "lightning-bolt", "owl", "panda", "shark",
  "bird", "snake", "skull", "ghost", "rocket-launch", "anchor", "diamond-stone", "football-helmet",
] as const satisfies readonly IconName[];
export const CLAN_COLORS = ["#E2564A", "#F28C28", "#F5B82E", "#34C77B", "#2FB5C7", "#3B82F6", "#8B5CF6", "#E0559B"] as const;
export type ClanRole = "leader" | "coleader" | "member";
export const ROLE_LABEL: Record<ClanRole, string> = { leader: "Leader", coleader: "Co-leader", member: "Member" };

export interface ClanMember {
  uid: string;
  name: string;
  role: ClanRole;
  joinedAt: number;
}
export interface Clan {
  id: string;
  name: string;
  tag: string;
  icon: string;
  color: string;
  about: string;
  open: boolean;
  joinable: boolean;
  leaderUid: string;
  memberIds: string[];
  members: Record<string, ClanMember>;
  trophies: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak?: number;
  bestStars?: number;
  house?: { scene: string; banner: string };
  warId: string | null;
  lastWar: { title: string; score: string; won: boolean; draw: boolean; delta: number } | null;
}
export interface WarSide {
  clanId: string;
  name: string;
  tag: string;
  icon: string;
  color: string;
  count: number;
  scores: Record<string, { uid: string; name: string; points: number; wins: number; picks: number }>;
  roster: Array<{ uid: string; name: string }>;
  used: Record<string, Record<string, number>>;
  flying: Record<string, Flying>;
  stars: Record<string, Record<string, { s: number; uid: string; name: string }>>;
  log: Hit[];
}
/** An attack on its way: who, at whom, for how many stars. Never which pick. */
export interface Flying {
  uid: string;
  t: string | null;
  s: number;
  day: string;
  at: number;
}
export interface Hit {
  id: string;
  uid: string;
  name: string;
  /** Target uid and name. */
  t: string;
  tn: string;
  /** Stars the pick was worth, and how many of them were new. */
  s: number;
  gain: number;
  p: number;
  at: number;
}
export interface ClanWar {
  id: string;
  week: string;
  status: "active" | "ended";
  startsAt: number;
  endsAt: number;
  clanIds: string[];
  cpu: boolean;
  cpuBase: BotScores | null;
  sides: Record<string, WarSide>;
}
export const REACTIONS = [
  { id: "fire", icon: "fire", label: "Fire" },
  { id: "clap", icon: "hand-clap", label: "Clap" },
  { id: "laugh", icon: "emoticon-lol-outline", label: "Laugh" },
] as const;
/** "back" is set when someone places the rallied pick. */
export type ReactionId = (typeof REACTIONS)[number]["id"] | "back";
/** A pick posted for clanmates to back. */
export interface Rally {
  gameId: string;
  selection: Side;
  label: string;
  teamAbbr: string;
  teamColor: string;
  opponentAbbr: string;
  odds: number;
  startsAt: number;
  sport: string;
}
export interface ClanMessage {
  id: string;
  uid: string;
  name: string;
  kind: "text" | "system" | "win" | "capture" | "rally";
  text: string;
  at: number;
  /** One reaction per player. */
  reactors?: Record<string, ReactionId>;
  rally?: Rally;
  /** Sent from this phone, not confirmed yet. */
  sending?: boolean;
}

export type BotStars = Record<string, { at: number } & BotScores>;
const CPU_SIDE = { name: "The House Bots", tag: "CPU", icon: "robot", color: "#8A94A6" };

export interface Fighter {
  uid: string;
  name: string;
  points: number;
  /** Scoring picks left on `day`. Null for CPU players. */
  left: number | null;
  /** In the front line: can be attacked. */
  base: boolean;
  /** Stars taken from this base on `day`, and by whom. */
  lost: number;
  by: string | null;
  /** Attacks on their way to this base on `day`. */
  incoming: number;
}
export interface WarHalf {
  id: string;
  side: Pick<WarSide, "name" | "tag" | "icon" | "color">;
  stars: number;
  points: number;
  fighters: Fighter[];
  log: Hit[];
}
export interface WarView {
  day: string;
  mine: WarHalf;
  theirs: WarHalf;
  /** Positive: we're ahead. Points decide it when stars are level. */
  lead: { stars: number; points: number };
}

const top = (points: number[], n: number) => [...points].sort((a, b) => b - a).slice(0, n).reduce((s, p) => s + p, 0);

/** Both sides of a war as one clan sees it, on ET game day `day`. Mirrors warTotals in functions/src/lib/clans.ts. */
export function warView(war: ClanWar, clanId: string, bots: BotScores, botStars: BotStars, day: string): WarView | null {
  const me = war.sides[clanId];
  if (!me) return null;
  const foe = Object.values(war.sides).find((s) => s.clanId !== clanId);
  const counts = Object.values(war.sides).map((s) => s.count);
  const front = Math.max(1, Math.min(5, ...counts));
  const lineup = Math.max(1, Math.min(war.cpu ? 3 : 5, ...counts));

  const starsOf = (s: WarSide, bases: Set<string>) =>
    Object.values(s.stars ?? {}).reduce((sum, d) => sum + Object.entries(d).reduce((n, [t, h]) => n + (bases.has(t) ? h.s : 0), 0), 0);
  const fighters = (s: WarSide, attackers: WarSide | null, baseCount: number): Fighter[] =>
    s.roster.map((r, i) => {
      const hit = attackers?.stars?.[day]?.[r.uid];
      return {
        uid: r.uid,
        name: r.name,
        points: s.scores?.[r.uid]?.points ?? 0,
        left: Math.max(0, ARENA_PICKS_PER_DAY - (s.used?.[day]?.[r.uid] ?? 0)),
        base: i < baseCount,
        lost: hit?.s ?? 0,
        by: hit?.name ?? null,
        incoming: Object.values(attackers?.flying ?? {}).filter((f) => f.t === r.uid && f.day === day).length,
      };
    });

  const mine: WarHalf = {
    id: clanId,
    side: me,
    stars: 0,
    points: top(Object.values(me.scores ?? {}).map((p) => p.points), lineup),
    // Bots don't aim at anyone: nobody on our side is a base in a CPU war.
    fighters: fighters(me, foe ?? null, foe ? front : 0),
    log: me.log ?? [],
  };
  let theirs: WarHalf;
  if (foe) {
    const f = fighters(foe, me, front);
    theirs = { id: foe.clanId, side: foe, stars: starsOf(foe, new Set(mine.fighters.filter((x) => x.base).map((x) => x.uid))), points: top(Object.values(foe.scores ?? {}).map((p) => p.points), lineup), fighters: f, log: foe.log ?? [] };
  } else {
    const pts = (b: BotId) => Math.max(0, (bots[b] ?? 0) - (war.cpuBase?.[b] ?? 0));
    theirs = {
      id: "cpu",
      side: CPU_SIDE,
      stars: Object.values(botStars).reduce((sum, d) => sum + (d.at >= war.startsAt ? BOTS.reduce((n, b) => n + (d[b.id] ?? 0), 0) : 0), 0),
      points: top(BOTS.map((b) => pts(b.id)), lineup),
      log: [],
      fighters: BOTS.map((b) => {
        const uid = `cpu_${b.id}`;
        const hit = me.stars?.[day]?.[uid];
        return { uid, name: b.name, points: pts(b.id), left: null, base: true, lost: hit?.s ?? 0, by: hit?.name ?? null, incoming: Object.values(me.flying ?? {}).filter((x) => x.t === uid && x.day === day).length };
      }),
    };
  }
  mine.stars = starsOf(me, new Set(theirs.fighters.filter((x) => x.base).map((x) => x.uid)));
  return { day, mine, theirs, lead: { stars: mine.stars - theirs.stars, points: mine.points - theirs.points } };
}

export function leadText(v: WarView): string {
  const { stars, points } = v.lead;
  if (stars) return `${stars > 0 ? "Ahead" : "Behind"} by ${Math.abs(stars)} ${Math.abs(stars) === 1 ? "star" : "stars"}`;
  if (points) return `Level on stars, ${points > 0 ? "ahead" : "behind"} on points`;
  return "All level";
}

export interface Suggestion {
  target: Fighter;
  shot: Shot;
}
/**
 * The most useful attack right now: the base with the most left to take that nobody is already
 * on, with the pick that gains most on average. Null when there's nothing worth firing at.
 */
export function suggestAttack(v: WarView, shots: Shot[]): Suggestion | null {
  const day = shots[0] ? nyDayOf(shots[0].game.startsAt) : null;
  const today = shots.filter((s) => nyDayOf(s.game.startsAt) === day);
  const bases = v.theirs.fighters.filter((f) => f.base);
  // Stars shown are for v.day; on a later day every base is fresh.
  const taken = (f: Fighter) => (day === v.day ? f.lost : 0);
  let best: (Suggestion & { score: number }) | null = null;
  for (const target of bases) {
    for (const shot of today) {
      const score = worth(shot, taken(target)) / (1 + (day === v.day ? target.incoming : 0));
      if (score > 0 && (!best || score > best.score + 1e-9)) best = { target, shot, score };
    }
  }
  return best ? { target: best.target, shot: best.shot } : null;
}

// ── clubhouse (mirrors HOUSE_SCENES / HOUSE_BANNERS in functions/src/lib/clans.ts) ──

export const HOUSE_SCENES: Array<{ id: string; wins: number }> = [
  { id: "liquid_glass", wins: 0 }, { id: "locker_room", wins: 1 }, { id: "hardwood_court", wins: 2 }, { id: "night_stadium", wins: 4 }, { id: "sunset_field", wins: 6 },
  { id: "neon_city", wins: 9 }, { id: "champions_hall", wins: 13 }, { id: "gold_vault", wins: 20 }, { id: "galaxy", wins: 30 },
];
export const HOUSE_BANNERS: Array<{ id: string; name: string; wins: number }> = [
  { id: "plain", name: "Plain", wins: 0 }, { id: "stripe", name: "Stripe", wins: 1 }, { id: "chevron", name: "Chevron", wins: 3 },
  { id: "split", name: "Split", wins: 5 }, { id: "star", name: "Star", wins: 8 }, { id: "crown", name: "Crown", wins: 12 },
];
/** Trophies on the clubhouse shelf, earned from the clan's record. */
export const HOUSE_TROPHIES: Array<{ id: string; name: string; how: string; icon: IconName; has: (c: Clan, stadiums: number) => boolean }> = [
  { id: "first", name: "First Blood", how: "Win a war", icon: "sword-cross", has: (c) => c.wins >= 1 },
  { id: "claim", name: "Homestead", how: "Hold a stadium", icon: "stadium-variant", has: (_c, n) => n >= 1 },
  { id: "streak", name: "Hot Streak", how: "Win 3 wars in a row", icon: "fire", has: (c) => (c.bestStreak ?? 0) >= 3 },
  { id: "land", name: "Landlords", how: "Hold 5 stadiums at once", icon: "map-marker-star", has: (_c, n) => n >= 5 },
  { id: "stars", name: "Star Haul", how: "Take 50 stars in one war", icon: "star-circle", has: (c) => (c.bestStars ?? 0) >= 50 },
  { id: "ten", name: "Veterans", how: "Win 10 wars", icon: "medal", has: (c) => c.wins >= 10 },
];
