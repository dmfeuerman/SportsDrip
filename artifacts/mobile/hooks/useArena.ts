import { collection, doc, documentId, getDocs, limit, onSnapshot, orderBy, query, where, type QueryConstraint } from "firebase/firestore";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useApp } from "@/context/AppContext";
import { useGames } from "@/hooks/useGames";
import { useNow } from "@/hooks/useNow";
import * as api from "@/lib/api";
import { arenaWeekOf, groupTable, openShots, suggestAttack, warView, type ArenaPlayer, type BotScores, type BotStars, type Clan, type ClanMessage, type ClanWar } from "@/lib/arena";
import { DEMO } from "@/lib/demo";
import { demoArenaPlayers, demoBots, demoClan, demoClanChat, demoClans, demoHeld, demoWar } from "@/lib/demoArena";
import { getDb } from "@/lib/firebase";
import { buildPins, type Holder } from "@/lib/stadiums";
import { nyDayOf } from "@/lib/streakGrid";

// ── check-in ─────────────────────────────────────────────────────────────

interface Standing {
  uid: string;
  week: string;
  rank: number;
  players: number;
  at: number;
}
let standing: Standing | null = DEMO ? { uid: "me", week: arenaWeekOf(Date.now()), rank: 41, players: 312, at: Date.now() } : null;
let inFlight = false;
const subs = new Set<() => void>();
const FRESH_MS = 10 * 60_000;

/**
 * Enters the player in this week's Global League and returns their worldwide rank. Shared:
 * one call per ten minutes however many cards ask.
 */
export function useArenaStanding(): Standing | null {
  const { profile } = useApp();
  const uid = profile?.uid;
  const now = useNow(60_000);
  const week = arenaWeekOf(now);
  useEffect(() => {
    if (DEMO || !uid || inFlight) return;
    if (standing?.uid === uid && standing.week === week && now - standing.at < FRESH_MS) return;
    inFlight = true;
    api
      .arenaCheckIn({})
      .then((r) => {
        standing = { uid, week: r.week, rank: r.rank, players: r.players, at: Date.now() };
        subs.forEach((f) => f());
      })
      .catch(() => {})
      .finally(() => {
        inFlight = false;
      });
  }, [uid, week, now]);
  const s = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => standing,
    () => standing
  );
  return s && s.uid === uid && s.week === week ? s : null;
}

// ── live docs ────────────────────────────────────────────────────────────

/** A live document, or a demo fixture. `undefined` while loading, null when there isn't one. */
function useLive<T>(path: string | null, demo: T | null): T | null | undefined {
  const [state, setState] = useState<{ path: string; data: T | null } | null>(null);
  useEffect(() => {
    const db = getDb();
    if (DEMO || !db || !path) return;
    return onSnapshot(
      doc(db, path),
      (s) => setState({ path, data: s.exists() ? ({ ...s.data(), id: s.id } as T) : null }),
      () => setState({ path, data: null })
    );
  }, [path]);
  if (DEMO) return path ? demo : null;
  if (!path) return null;
  return state?.path === path ? state.data : undefined;
}

const NO_BOTS: BotScores = {};
const NO_STARS: BotStars = {};
/** The CPU players' week: points, and war stars by day. */
export function useBots(): { bots: BotScores; botStars: BotStars } {
  const week = arenaWeekOf(useNow(60_000));
  const d = useLive<{ bots?: BotScores; botStars?: BotStars }>(`arenaWeeks/${week}`, { bots: demoBots });
  return { bots: d?.bots ?? NO_BOTS, botStars: d?.botStars ?? NO_STARS };
}

/** My week, my group's table and my place in it. */
export function useMyGroup() {
  const { profile } = useApp();
  const uid = profile?.uid;
  const now = useNow(60_000);
  const week = arenaWeekOf(now);
  useArenaStanding(); // makes sure there is an entry to show
  const me = useLive<ArenaPlayer>(uid ? `arenaWeeks/${week}/players/${uid}` : null, demoArenaPlayers[1]!);
  const { bots } = useBots();
  const [players, setPlayers] = useState<ArenaPlayer[] | null>(DEMO ? demoArenaPlayers : null);
  const groupId = me?.groupId;
  useEffect(() => {
    const db = getDb();
    if (DEMO || !db || !groupId) return;
    return onSnapshot(
      query(collection(db, "arenaWeeks", week, "players"), where("groupId", "==", groupId), limit(40)),
      (s) => setPlayers(s.docs.map((d) => d.data() as ArenaPlayer)),
      () => {}
    );
  }, [week, groupId]);
  const table = useMemo(() => (players ? groupTable(players, bots) : null), [players, bots]);
  const at = table && uid ? table.ranked.findIndex((r) => r.uid === uid) : -1;
  return { week, now, me: me ?? null, players, bots, table, rank: at >= 0 ? at + 1 : null };
}

// ── boards ───────────────────────────────────────────────────────────────

export type BoardKind = "points" | "streak" | `sport:${string}`;
const boardCache = new Map<string, { at: number; rows: ArenaPlayer[] }>();
const BOARD_TTL = 2 * 60_000;

async function readBoard(key: string, week: string, parts: QueryConstraint[], force: boolean): Promise<ArenaPlayer[]> {
  const hit = boardCache.get(key);
  if (hit && !force && Date.now() - hit.at < BOARD_TTL) return hit.rows;
  const db = getDb();
  if (!db) return [];
  const snap = await getDocs(query(collection(db, "arenaWeeks", week, "players"), ...parts));
  const rows = snap.docs.map((d) => d.data() as ArenaPlayer);
  boardCache.set(key, { at: Date.now(), rows });
  return rows;
}

/** Loads `read` for `key`, keeping only the answer that belongs to the current key. */
function useLoaded<T>(key: string, read: (force: boolean) => Promise<T>, demo: T) {
  const [state, setState] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    async (force = false) => {
      if (DEMO) return;
      setFailed(false);
      try {
        const data = await read(force);
        setState({ key, data });
      } catch {
        setFailed(true);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
  useEffect(() => void load(), [load]);
  return { data: DEMO ? demo : state?.key === key ? state.data : null, failed, reload: () => void load(true) };
}

/** Top 50 worldwide this week. Read once and kept two minutes: these move slowly and everyone looks. */
export function useWorldBoard(kind: BoardKind) {
  const week = arenaWeekOf(useNow(60_000));
  const field = kind === "points" ? "points" : kind === "streak" ? "bestRun" : `sports.${kind.slice(6)}`;
  const key = `${week}|${kind}`;
  return useLoaded(key, (force) => readBoard(key, week, [where(field, ">", 0), orderBy(field, "desc"), limit(50)], force), demoArenaPlayers.filter((p) => p.points > 0));
}

/** Friends who are in the Global League this week, plus me. */
export function useFriendsBoard(friendUids: string[]) {
  const { profile } = useApp();
  const week = arenaWeekOf(useNow(60_000));
  const ids = [...new Set([profile?.uid, ...friendUids].filter((u): u is string => !!u))].sort().slice(0, 90);
  const key = `${week}|friends|${ids.join(",")}`;
  return useLoaded(
    key,
    async (force) => {
      const chunks = Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => ids.slice(i * 30, i * 30 + 30));
      const rows = (await Promise.all(chunks.map((c, i) => readBoard(`${key}|${i}`, week, [where(documentId(), "in", c), limit(30)], force)))).flat();
      return rows.sort((a, b) => b.points - a.points);
    },
    demoArenaPlayers.slice(0, 3)
  );
}

// ── clans ────────────────────────────────────────────────────────────────

export const useClan = (id: string | null | undefined) => useLive<Clan>(id ? `clans/${id}` : null, demoClans.find((x) => x.id === id) ?? demoClan);
export const useClanWar = (id: string | null | undefined) => useLive<ClanWar>(id ? `clanWars/${id}` : null, demoWar);
/** The join code; members only. */
export const useClanCode = (id: string | null | undefined) => useLive<{ code: string }>(id ? `clans/${id}/private/invite` : null, { code: "NGTW7KQ" })?.code ?? null;

/** Clans by trophies, or the open ones with room, most recently active first. */
export function useClanList(kind: "top" | "open") {
  return useLoaded<Clan[]>(
    kind,
    async () => {
      const db = getDb();
      if (!db) return [];
      const col = collection(db, "clans");
      const s = await getDocs(kind === "top" ? query(col, orderBy("trophies", "desc"), limit(50)) : query(col, where("joinable", "==", true), orderBy("lastActiveAt", "desc"), limit(30)));
      return s.docs.map((d) => ({ ...(d.data() as Clan), id: d.id }));
    },
    kind === "top" ? [demoClan, ...demoClans] : demoClans
  );
}

/** Newest first. Null while loading. */
export function useClanChat(id: string): ClanMessage[] | null {
  const [state, setState] = useState<{ id: string; rows: ClanMessage[] } | null>(null);
  useEffect(() => {
    const db = getDb();
    if (DEMO || !db) return;
    return onSnapshot(
      query(collection(db, "clans", id, "messages"), orderBy("at", "desc"), limit(60)),
      (s) => setState({ id, rows: s.docs.map((d) => ({ ...(d.data() as ClanMessage), id: d.id })) }),
      () => setState({ id, rows: [] })
    );
  }, [id]);
  if (DEMO) return demoClanChat;
  return state?.id === id ? state.rows : null;
}

/**
 * My clan's war, live, with my own just-placed attacks on the map before the server has them,
 * and the best attack to make next.
 */
export function useBattle(clan: Clan | null | undefined) {
  const { profile, bets } = useApp();
  const now = useNow(30_000);
  const war = useClanWar(clan?.warId);
  const { bots, botStars } = useBots();
  const { games } = useGames(["upcoming", "live"]);
  const day = nyDayOf(now);
  const uid = profile?.uid;
  const picks = profile?.arenaPicks;
  return useMemo(() => {
    if (!war || !clan) return { war, view: null, shots: [], next: null, now };
    const side = war.sides[clan.id];
    let shown = war;
    if (side && uid) {
      const flying = { ...side.flying };
      const used = { ...side.used };
      for (const b of bets) {
        if (b.arenaTarget === undefined || b.status !== "pending" || !b.startsAt || flying[b.id]) continue;
        const d = nyDayOf(b.startsAt);
        flying[b.id] = { uid, t: b.arenaTarget, s: 0, day: d, at: b.startsAt };
        // Not in the player's own used list yet either: the server hasn't answered.
        if (!picks?.[d]?.includes(b.gameId)) used[d] = { ...used[d], [uid]: (used[d]?.[uid] ?? 0) + 1 };
      }
      shown = { ...war, sides: { ...war.sides, [clan.id]: { ...side, flying, used } } };
    }
    const view = warView(shown, clan.id, bots, botStars, day);
    const shots = openShots(games, picks, now, war.endsAt).filter((s) => !bets.some((b) => b.gameId === s.game.id && b.arenaTarget !== undefined && b.status === "pending"));
    return { war, view, shots, next: view ? suggestAttack(view, shots) : null, now };
  }, [war, clan, uid, bets, bots, botStars, games, picks, day, now]);
}

/** Every stadium holder, and the pins to draw. One document however many stadiums there are. */
export function useStadiums() {
  const now = useNow(60_000);
  const { games } = useGames(["upcoming", "live"]);
  const d = useLive<{ held?: Record<string, Holder> }>("maps/stadiums", { held: demoHeld });
  const held = d?.held ?? NO_HELD;
  const pins = useMemo(() => buildPins(held, games, now), [held, games, now]);
  return { pins, held, loading: d === undefined };
}
const NO_HELD: Record<string, Holder> = {};

/** The top clans at one stadium this month. */
export function useStadiumTable(key: string | null) {
  const month = nyDayOf(useNow(60_000)).slice(0, 7);
  return useLoaded<Array<{ clanId: string; name: string; tag: string; icon: string; color: string; wins: number }>>(
    `${key}|${month}`,
    async () => {
      const db = getDb();
      if (!db || !key) return [];
      const s = await getDocs(query(collection(db, "stadiums", key, "holders"), where("month", "==", month), orderBy("wins", "desc"), limit(5)));
      return s.docs.map((x) => x.data() as never);
    },
    Object.values(demoHeld).filter((h) => h.venue.key === key).map((h) => ({ clanId: h.clanId, name: h.name, tag: h.tag, icon: h.icon, color: h.color, wins: h.wins }))
  );
}

/** My clan's wins at one stadium this month (it may not be in the top five). */
export function useMyStadiumWins(key: string | null, clanId: string | null | undefined): number {
  const month = nyDayOf(useNow(60_000)).slice(0, 7);
  const d = useLive<{ wins?: number }>(key && clanId ? `stadiums/${key}/holders/${month}_${clanId}` : null, { wins: demoHeld[key ?? ""]?.clanId === clanId ? demoHeld[key ?? ""]!.wins : 1 });
  return d?.wins ?? 0;
}
