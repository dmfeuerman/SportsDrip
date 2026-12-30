import { MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import ClanBadge from "@/components/arena/ClanBadge";
import Climb from "@/components/arena/Climb";
import PickSheet, { type PickIntent } from "@/components/arena/PickSheet";
import RollingNumber from "@/components/fx/RollingNumber";
import { Pressable } from "@/components/fx/Tap";
import MemberAvatar from "@/components/MemberAvatar";
import PlayerProfileSheet from "@/components/PlayerProfileSheet";
import { Button, Card, EmptyState, LoadingState, Pill, ScreenHeader, SegmentedControl, useBottomPad } from "@/components/ui";
import { ObsidianBackdrop } from "@/components/ui/LiquidGlass";
import { useApp } from "@/context/AppContext";
import { useArenaStanding, useClanList, useFriendsBoard, useMyGroup, useWorldBoard, type BoardKind } from "@/hooks/useArena";
import { useCatalog } from "@/hooks/useCatalog";
import { useColors } from "@/hooks/useColors";
import { useFriends } from "@/hooks/useFriends";
import { useGames } from "@/hooks/useGames";
import { usePublicProfiles } from "@/hooks/usePublicProfiles";
import type { PublicUser } from "@/lib/api";
import { ARENA_PICKS_PER_DAY, arenaWeekEnd, botOf, groupTable, livePoints, openShots, promotionSpots, relegationSpots, scoringPicksLeft, TIER, tierOf, timeLeft, type ArenaPlayer, type GroupRow } from "@/lib/arena";
import { useBlockedUids } from "@/lib/blocks";

type Tab = "group" | "world" | "friends" | "clans";
type OpenPlayer = (uid: string, name: string) => void;
const SPORTS = ["NFL", "NBA", "MLB", "NHL", "NCAAF", "NCAAB", "Soccer"];
const pickNow = () => router.navigate("/(tabs)/games");

/** The Global League: your group's race, and the worldwide, friend and clan boards. */
export default function GlobalScreen() {
  const c = useColors();
  const bottom = useBottomPad(false);
  const [tab, setTab] = useState<Tab>("group");
  const [open, setOpen] = useState<{ uid: string; name: string } | null>(null);
  const show: OpenPlayer = (uid, name) => setOpen({ uid, name });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ObsidianBackdrop />
      <ScreenHeader title="Global League" subtitle="A new race every Monday" back>
        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "group", label: "My Group" },
            { value: "world", label: "World" },
            { value: "friends", label: "Friends" },
            { value: "clans", label: "Clans" },
          ]}
        />
      </ScreenHeader>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
        {tab === "group" ? <GroupTab onOpen={show} /> : tab === "world" ? <WorldTab onOpen={show} /> : tab === "friends" ? <FriendsTab onOpen={show} /> : <ClansTab />}
      </ScrollView>
      <PlayerProfileSheet uid={open?.uid ?? null} onClose={() => setOpen(null)} seed={open ? { displayName: open.name } : undefined} />
    </View>
  );
}

function GroupTab({ onOpen }: { onOpen: OpenPlayer }) {
  const c = useColors();
  const { profile } = useApp();
  const { week, now, me, players, bots, table, rank } = useMyGroup();
  const { games } = useGames(["upcoming", "live"]);
  const [full, setFull] = useState(false);
  const [intent, setIntent] = useState<PickIntent | null>(null);
  const uid = profile?.uid;
  const picks = profile?.arenaPicks;
  const shots = useMemo(() => openShots(games, picks, now), [games, picks, now]);

  // Where everyone would be if every live game ended on its current score.
  const live = useMemo(() => {
    if (!players || !uid) return null;
    const byId = new Map(games.map((g) => [g.id, g]));
    const gain = new Map(players.map((p) => [p.uid, livePoints(p, byId)]));
    const mineLive = Object.values(players.find((p) => p.uid === uid)?.live ?? {}).some((b) => byId.get(b.g)?.status === "live");
    if (!mineLive && ![...gain.values()].some((v) => v > 0)) return null;
    const then = groupTable(players.map((p) => ({ ...p, points: p.points + (gain.get(p.uid) ?? 0), picks: p.picks + Object.keys(p.live ?? {}).length })), bots).ranked;
    return { rank: then.findIndex((r) => r.uid === uid) + 1, gain: gain.get(uid) ?? 0 };
  }, [players, games, bots, uid]);

  const faces = usePublicProfiles(full || !rank ? portraitIds(table?.ranked ?? []) : []);

  if (!me || !table || !uid) return <LoadingState label="Finding your group…" />;
  const tier = TIER[tierOf(me.tier)];
  const left = scoringPicksLeft(picks, now);
  const up = promotionSpots(table.ranked.length);
  const down = me.tier === "bronze" ? 0 : relegationSpots(table.ranked.length);
  const others = table.waiting.filter((w) => w.uid !== uid).length;
  const above = rank && rank > 1 ? table.ranked[rank - 2]! : null;
  return (
    <>
      <View style={styles.row}>
        <View style={[styles.tier, { backgroundColor: c.alpha(tier.color, 0.18), borderColor: tier.color }]}>
          <MaterialCommunityIcons name="shield-crown" size={26} color={tier.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.h, { color: c.foreground }]}>{tier.label} League</Text>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>{timeLeft(arenaWeekEnd(week) - now)} · {left} scoring {left === 1 ? "pick" : "picks"} left today</Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <RollingNumber value={me.points} style={[styles.big, { color: c.foreground }]} flash={false} />
          <Text style={[styles.sub, { color: c.mutedForeground }]}>points</Text>
        </View>
      </View>

      <Chase above={above} rank={rank} points={me.points} left={left} next={tier.next} inZone={!!rank && rank <= up} onGo={setIntent} />

      {live ? (
        <View style={[styles.liveBar, { backgroundColor: c.alpha(c.positive, 0.12) }]}>
          <View style={[styles.dot, { backgroundColor: c.negative }]} />
          <Text style={[styles.sub, { color: c.foreground, flex: 1 }]}>
            {live.gain ? `+${live.gain} live. ` : ""}You'd be #{live.rank} if every score held.
          </Text>
        </View>
      ) : null}

      {rank && !full ? (
        <Climb week={week} tier={tierOf(me.tier)} rows={table.ranked} uid={uid} up={up} projected={live?.rank ?? null} onOpen={onOpen} />
      ) : (
        <Card style={{ gap: 0, paddingVertical: 6 }}>
          {table.ranked.map((r, i) => (
            <React.Fragment key={r.uid}>
              <Row row={r} rank={i + 1} value={r.points} me={r.uid === uid} face={faces[r.uid]} onOpen={onOpen} />
              {i === up - 1 ? <Line label={tier.next ? `Top ${up} ${up === 1 ? "goes" : "go"} up to ${tier.next}` : "The best finishers win credits"} color={c.positive} icon="arrow-up" /> : null}
              {down && i === table.ranked.length - down - 1 ? <Line label={`Bottom ${down} go down`} color={c.negative} icon="arrow-down" /> : null}
            </React.Fragment>
          ))}
        </Card>
      )}
      {rank ? <Button label={full ? "Back to the Climb" : `See All ${table.ranked.length}`} variant="ghost" onPress={() => setFull((v) => !v)} /> : <Text style={[styles.sub, styles.center, { color: c.mutedForeground }]}>You join the climb when your first pick settles.</Text>}
      {others ? <Text style={[styles.sub, styles.center, { color: c.mutedForeground }]}>{others} more {others === 1 ? "player" : "players"} here without a settled pick yet.</Text> : null}
      <Text style={[styles.sub, styles.center, { color: c.subtleForeground }]}>
        A winner scores its odds × 100. Losing costs nothing and stake size doesn't matter. Your first {ARENA_PICKS_PER_DAY} straight picks on each day's games count, one per game. CPU players aren't people: each follows one rule on two real games a day.
      </Text>
      <PickSheet intent={intent} shots={shots} inClan={!!profile?.clan} onClose={() => setIntent(null)} />
    </>
  );
}

/** What it takes to pass the player just ahead, and the one button that goes and does it. */
function Chase({ above, rank, points, left, next, inZone, onGo }: { above: GroupRow | null; rank: number | null; points: number; left: number; next: string | null; inZone: boolean; onGo: (i: PickIntent) => void }) {
  const c = useColors();
  const gap = above ? above.points - points : 0;
  // Level with a CPU player already puts you ahead; a person has to be beaten.
  const need = above ? Math.max(1.01, (gap + (above.bot ? 0 : 1)) / 100) : 0;
  const one = need <= 6;
  const title = !rank ? "Make your first pick" : !above ? "You're in the lead" : gap > 0 ? `${above.name} is ${gap.toLocaleString()} ahead` : `Level with ${above.name}`;
  const sub = !rank
    ? "Win and you're on the board."
    : !above
      ? next && inZone ? `Hold on and you go up to ${next}.` : "Keep adding to it."
      : need <= 1.2 ? "Any winner passes them." : one ? `One winner at ${need.toFixed(2)}x or longer passes them.` : `About ${Math.ceil(gap / 200)} winners at 2.00x passes them.`;
  return (
    <Card tone="league" style={{ gap: 10 }}>
      <View>
        <Text style={[styles.h, { color: c.foreground }]}>{title}</Text>
        <Text style={[styles.sub, { color: c.mutedForeground }]}>{sub}</Text>
      </View>
      <Button
        label={!left ? "Today's Picks Are In" : above && gap > 0 ? `Chase ${above.name}` : "Make a Pick"}
        icon="crosshairs-gps"
        variant="league"
        disabled={!left}
        onPress={() => onGo({ title: above && gap > 0 ? `Pass ${above.name}` : "Scoring Pick", sub: above && gap > 0 ? sub : "Longer odds score more.", need: above && one && need > 1.2 ? need : undefined })}
      />
    </Card>
  );
}

function Line({ label, color, icon }: { label: string; color: string; icon: "arrow-up" | "arrow-down" }) {
  const c = useColors();
  return (
    <View style={[styles.line, { backgroundColor: c.alpha(color, 0.12) }]}>
      <MaterialCommunityIcons name={icon} size={14} color={color} />
      <Text style={[styles.lineText, { color }]}>{label}</Text>
    </View>
  );
}

/** Portraits are read for the first rows only: a full world board would be a read per player. */
const PORTRAITS = 15;
const portraitIds = (rows: { uid: string }[]) => rows.filter((r) => !botOf(r.uid)).slice(0, PORTRAITS).map((r) => r.uid);

function Row({ row, rank, value, sub, me, face, onOpen }: { row: GroupRow; rank: number; value: number; sub?: string; face?: PublicUser; me: boolean; onOpen: OpenPlayer }) {
  const c = useColors();
  const bot = botOf(row.uid);
  const { byId } = useCatalog();
  return (
    <Pressable
      accessibilityRole={bot ? "text" : "button"}
      accessibilityLabel={`${rank}. ${me ? "You" : row.name}, ${value}${bot ? ", CPU player" : ""}`}
      disabled={!!bot}
      onPress={() => onOpen(row.uid, row.name)}
      style={[styles.player, me ? { backgroundColor: c.alpha(c.league, 0.16) } : null]}
    >
      <Text style={[styles.rank, { color: rank <= 3 ? c.primary : c.mutedForeground }]}>{rank}</Text>
      {bot ? (
        <View style={styles.bot}><MaterialCommunityIcons name={bot.icon} size={24} color={c.mutedForeground} /></View>
      ) : (
        <MemberAvatar profile={face} name={row.name} color={c.league} catalog={byId} size={38} />
      )}
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, { color: c.foreground, flexShrink: 1 }]} numberOfLines={1}>{me ? "You" : row.name}</Text>
          {bot ? <Pill label="CPU" /> : row.clan ? <Text style={[styles.tag, { color: c.league }]}>{row.clan.tag}</Text> : null}
        </View>
        <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>{sub ?? (bot ? bot.rule : `${row.wins}–${row.losses} this week`)}</Text>
      </View>
      <Text style={[styles.points, { color: c.foreground }]}>{value.toLocaleString()}</Text>
    </Pressable>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return <EmptyState icon="wifi-off" title="Couldn't Load This" body="Check your connection." action="Try Again" onAction={onRetry} />;
}

function Board({ rows, failed, reload, value, sub, onOpen, empty }: { rows: ArenaPlayer[] | null; failed: boolean; reload: () => void; value: (p: ArenaPlayer) => number; sub?: string; onOpen: OpenPlayer; empty: string }) {
  const { profile } = useApp();
  const blocked = useBlockedUids();
  const faces = usePublicProfiles(portraitIds(rows ?? []));
  if (failed) return <Failed onRetry={reload} />;
  if (!rows) return <LoadingState />;
  if (!rows.length) return <EmptyState icon="podium" title="Nobody Yet" body={empty} action="Make a Pick" onAction={pickNow} />;
  return (
    <Card style={{ gap: 0, paddingVertical: 6 }}>
      {rows.map((r, i) => (blocked.has(r.uid) ? null : <Row key={r.uid} row={r} rank={i + 1} value={value(r)} sub={sub} me={r.uid === profile?.uid} face={faces[r.uid]} onOpen={onOpen} />))}
    </Card>
  );
}

function WorldTab({ onOpen }: { onOpen: OpenPlayer }) {
  const c = useColors();
  const [kind, setKind] = useState<BoardKind>("points");
  const board = useWorldBoard(kind);
  const mine = useArenaStanding();
  const sport = kind.startsWith("sport:") ? kind.slice(6) : null;
  const chips: Array<{ v: BoardKind; label: string }> = [{ v: "points", label: "All Sports" }, { v: "streak", label: "Win Streak" }, ...SPORTS.map((s) => ({ v: `sport:${s}` as BoardKind, label: s }))];
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {chips.map((x) => {
          const on = x.v === kind;
          return (
            <Pressable
              key={x.v}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              hitSlop={4}
              onPress={() => setKind(x.v)}
              style={[styles.chip, { backgroundColor: on ? c.alpha(c.league, 0.22) : c.secondary, borderColor: on ? c.league : c.border }]}
            >
              <Text style={[styles.chipText, { color: on ? c.foreground : c.mutedForeground }]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {mine && kind === "points" ? (
        <Text style={[styles.sub, { color: c.mutedForeground }]}>You're #{mine.rank.toLocaleString()} of {mine.players.toLocaleString()} this week.</Text>
      ) : null}
      <Board
        rows={board.data}
        failed={board.failed}
        reload={board.reload}
        value={(p) => (kind === "streak" ? p.bestRun : sport ? (p.sports[sport] ?? 0) : p.points)}
        sub={kind === "streak" ? "Best run of wins this week" : undefined}
        onOpen={onOpen}
        empty={`${sport ? `The first ${sport} winner` : "The first winner"} this week takes the top spot.`}
      />
    </>
  );
}

function FriendsTab({ onOpen }: { onOpen: OpenPlayer }) {
  const { profile } = useApp();
  const { friends } = useFriends(profile?.uid ?? null);
  const ids = useMemo(() => friends.map((f) => f.uid), [friends]);
  const board = useFriendsBoard(ids);
  if (!friends.length) {
    return (
      <EmptyState
        icon="account-multiple-plus"
        title="No Friends Here Yet"
        body="Add someone and you'll race each other every week. Your group and a clan don't need any."
        action="Find Friends"
        onAction={() => router.navigate({ pathname: "/(tabs)/leagues", params: { seg: "friends" } })}
      />
    );
  }
  return <Board rows={board.data} failed={board.failed} reload={board.reload} value={(p) => p.points} onOpen={onOpen} empty="None of your friends have joined in this week." />;
}

function ClansTab() {
  const c = useColors();
  const { profile } = useApp();
  const { data: clans, failed, reload } = useClanList("top");
  if (failed) return <Failed onRetry={reload} />;
  if (!clans) return <LoadingState />;
  if (!clans.length) return <EmptyState icon="shield-star" title="No Clans Yet" body="Start the first one. You'll have a war right away." action="Start a Clan" onAction={() => router.push("/clan" as never)} />;
  return (
    <Card style={{ gap: 0, paddingVertical: 6 }}>
      {clans.map((k, i) => (
        <Pressable
          key={k.id}
          accessibilityRole="button"
          accessibilityLabel={`${i + 1}. ${k.name}, ${k.trophies} trophies`}
          onPress={() => router.push({ pathname: "/clan", params: { id: k.id } } as never)}
          style={[styles.player, k.id === profile?.clan?.id ? { backgroundColor: c.alpha(c.league, 0.16) } : null]}
        >
          <Text style={[styles.rank, { color: i < 3 ? c.primary : c.mutedForeground }]}>{i + 1}</Text>
          <ClanBadge icon={k.icon} color={k.color} size={34} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>{k.name}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{k.memberIds.length} {k.memberIds.length === 1 ? "player" : "players"} · {k.wins}–{k.losses}</Text>
          </View>
          <MaterialCommunityIcons name="trophy" size={16} color={c.primary} />
          <Text style={[styles.points, { color: c.foreground }]}>{k.trophies.toLocaleString()}</Text>
        </Pressable>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  center: { textAlign: "center" },
  liveBar: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 12, minHeight: 40 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tier: { width: 52, height: 52, borderRadius: 16, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  h: { fontSize: 18, fontFamily: "Inter_900Black" },
  big: { fontSize: 26, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  player: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12 },
  rank: { width: 26, fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"], textAlign: "center" },
  bot: { width: 38, alignItems: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontSize: 16, fontFamily: "Inter_700Bold" },
  tag: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.6 },
  points: { fontSize: 16, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 5, marginVertical: 4, borderRadius: 8 },
  lineText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  chip: { minHeight: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 14, fontFamily: "Inter_700Bold" },
});
