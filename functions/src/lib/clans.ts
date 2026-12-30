import { db } from "./economy";
import { BOTS, WAR_LINEUP, warBases, type BotId, type BotStars, type ClanWarSide } from "./arena";
import { weekWindow } from "./weekly";

/**
 * Clans: up to 25 players who win or lose together.
 *
 *   clans/{id}                    public card: name, badge, trophies, members, current war
 *   clans/{id}/private/invite     join code (members only)
 *   clans/{id}/messages/{id}      clan chat, server-written (members only)
 *   clanCodes/{code}              code -> clan (server only)
 *   clanWars/{id}                 one week, clan against clan, public
 *
 * Every scoring pick is an attack on one of the other side's bases. A win takes 1 to 3 stars
 * depending on its odds, and each base counts the best result against it that day. Bases
 * rebuild daily and stars add up over the week. Both sides have the same number of bases, so a
 * small clan isn't beaten on size. Level on stars: the best few members' points decide it.
 */
export const CLAN_MAX = 25;
export const CPU_LINEUP = 3;
export const CPU_ID = "cpu";
export const CPU_CLAN = { name: "The House Bots", tag: "CPU", icon: "robot", color: "#8A94A6" };

export const TROPHIES = { win: 30, loss: -20, draw: 5, cpuWin: 10 } as const;
/** Credits per member who made at least WAR_MIN_PICKS scoring picks in the war. */
export const WAR_CREDITS = { win: 1_000, other: 250, cpuWin: 400 } as const;
export const WAR_MIN_PICKS = 3;

export const CLAN_ICONS = [
  "shield-star", "sword-cross", "crown", "fire", "lightning-bolt", "owl", "panda", "shark",
  "bird", "snake", "skull", "ghost", "rocket-launch", "anchor", "diamond-stone", "football-helmet",
] as const;
export const CLAN_COLORS = ["#E2564A", "#F28C28", "#F5B82E", "#34C77B", "#2FB5C7", "#3B82F6", "#8B5CF6", "#E0559B"] as const;

export type ClanRole = "leader" | "coleader" | "member";
export interface ClanMember {
  uid: string;
  name: string;
  role: ClanRole;
  joinedAt: number;
}

export const clanRef = (id: string) => db.collection("clans").doc(id);
export const inviteRef = (id: string) => clanRef(id).collection("private").doc("invite");
export const codeRef = (code: string) => db.collection("clanCodes").doc(code);
export const warRef = (id: string) => db.collection("clanWars").doc(id);
export const membersOf = (clan: FirebaseFirestore.DocumentSnapshot): Record<string, ClanMember> => (clan.get("members") as Record<string, ClanMember> | undefined) ?? {};

export interface ClanWar {
  id: string;
  week: string;
  status: "active" | "ended";
  startsAt: number;
  endsAt: number;
  clanIds: string[];
  cpu: boolean;
  /** The CPU players' week totals when the war began, so only what they earn during it counts. */
  cpuBase: Record<BotId, number> | null;
  sides: Record<string, ClanWarSide>;
  result?: { winner: string | null; totals: Record<string, WarTotal> };
}

const topSum = (points: number[], n: number) => [...points].sort((a, b) => b - a).slice(0, n).reduce((s, p) => s + p, 0);

export interface WarTotal {
  stars: number;
  points: number;
}

/** Live totals for a war. `bots` and `botStars` come from the week. Mirrored in artifacts/mobile/lib/arena.ts. */
export function warTotals(war: Pick<ClanWar, "sides" | "cpu" | "cpuBase" | "startsAt">, bots: Record<BotId, number>, botStars: BotStars = {}): { lineup: number; totals: Record<string, WarTotal> } {
  const sides = Object.values(war.sides);
  const lineup = Math.max(1, Math.min(war.cpu ? CPU_LINEUP : WAR_LINEUP, ...sides.map((s) => s.count)));
  const totals: Record<string, WarTotal> = {};
  for (const s of sides) {
    const bases = new Set(warBases(war, s.clanId).map((b) => b.uid));
    const stars = Object.values(s.stars ?? {}).reduce((sum, day) => sum + Object.entries(day).reduce((n, [t, hit]) => n + (bases.has(t) ? hit.s : 0), 0), 0);
    totals[s.clanId] = { stars, points: topSum(Object.values(s.scores ?? {}).map((p) => p.points), lineup) };
  }
  if (war.cpu) {
    totals[CPU_ID] = {
      stars: Object.values(botStars).reduce((sum, d) => sum + (d.at >= war.startsAt ? BOTS.reduce((n, b) => n + (d[b.id] ?? 0), 0) : 0), 0),
      points: topSum(BOTS.map((b) => Math.max(0, bots[b.id] - (war.cpuBase?.[b.id] ?? 0))), lineup),
    };
  }
  return { lineup, totals };
}

/** The clan id (or CPU_ID) with more stars, then more points; null for a draw. */
export function warWinner(totals: Record<string, WarTotal>): string | null {
  const [a, b] = Object.entries(totals).sort(([, x], [, y]) => y.stars - x.stars || y.points - x.points);
  return !a || !b || (a[1].stars === b[1].stars && a[1].points === b[1].points) ? null : a[0];
}

export function warSide(clan: FirebaseFirestore.DocumentSnapshot): ClanWarSide {
  return {
    clanId: clan.id,
    name: clan.get("name") as string,
    tag: clan.get("tag") as string,
    icon: clan.get("icon") as string,
    color: clan.get("color") as string,
    trophies: (clan.get("trophies") as number | undefined) ?? 0,
    count: Object.keys(membersOf(clan)).length,
    scores: {},
    roster: Object.values(membersOf(clan)).sort((a, b) => a.joinedAt - b.joinedAt).map((m) => ({ uid: m.uid, name: m.name })),
    used: {},
    flying: {},
    stars: {},
    log: [],
  };
}

export function newWar(id: string, week: string, startsAt: number, sides: ClanWarSide[], bots: Record<BotId, number>): ClanWar {
  const cpu = sides.length === 1;
  return {
    id,
    week,
    status: "active",
    startsAt,
    endsAt: weekWindow(week).to,
    clanIds: sides.map((s) => s.clanId),
    cpu,
    cpuBase: cpu ? bots : null,
    sides: Object.fromEntries(sides.map((s) => [s.clanId, s])),
  };
}

export interface WarCandidate {
  id: string;
  count: number;
  trophies: number;
  lastOpponent?: string | null;
}

/** Pairs clans of similar size, then similar trophies, avoiding last week's opponent when someone else is free. */
export function pairClans(clans: WarCandidate[]): Array<[string, string | null]> {
  const band = (n: number) => (n <= 2 ? 0 : n <= 5 ? 1 : 2);
  const queue = [...clans].sort((a, b) => band(a.count) - band(b.count) || a.trophies - b.trophies || (a.id < b.id ? -1 : 1));
  const out: Array<[string, string | null]> = [];
  while (queue.length) {
    const a = queue.shift()!;
    if (!queue.length) {
      out.push([a.id, null]);
      break;
    }
    const fresh = queue.slice(0, 3).findIndex((b) => b.id !== a.lastOpponent && b.lastOpponent !== a.id);
    const [b] = queue.splice(fresh >= 0 ? fresh : 0, 1);
    out.push([a.id, b!.id]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The clubhouse: a shared scene that grows with war wins. Mirrored in artifacts/mobile/lib/arena.ts.
// ---------------------------------------------------------------------------

/** Scene id (constants/backgrounds.ts) -> war wins needed. */
export const HOUSE_SCENES: Record<string, number> = {
  liquid_glass: 0, locker_room: 1, hardwood_court: 2, night_stadium: 4, sunset_field: 6, neon_city: 9, champions_hall: 13, gold_vault: 20, galaxy: 30,
};
export const HOUSE_BANNERS: Record<string, number> = { plain: 0, stripe: 1, chevron: 3, split: 5, star: 8, crown: 12 };
