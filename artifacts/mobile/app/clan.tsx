import { MaterialCommunityIcons } from "@expo/vector-icons";
import { deleteField, doc, updateDoc } from "firebase/firestore";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Battle from "@/components/arena/Battle";
import ClanBadge from "@/components/arena/ClanBadge";
import Clubhouse from "@/components/arena/Clubhouse";
import PickSheet, { Stars, type PickIntent } from "@/components/arena/PickSheet";
import StadiumMap from "@/components/arena/StadiumMap";
import StadiumSheet from "@/components/arena/StadiumSheet";
import ClanFormSheet from "@/components/arena/ClanFormSheet";
import { Pressable } from "@/components/fx/Tap";
import PlayerProfileSheet from "@/components/PlayerProfileSheet";
import ReportDialog, { type ReportTarget } from "@/components/ReportDialog";
import { Button, Card, ChoiceDialog, EmptyState, LoadingState, Pill, ScreenHeader, SectionHeader, SegmentedControl, useBottomPad } from "@/components/ui";
import { ObsidianBackdrop } from "@/components/ui/LiquidGlass";
import { APP_NAME } from "@/constants/brand";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { useBattle, useClan, useClanChat, useClanCode, useClanList, useStadiums } from "@/hooks/useArena";
import { useColors } from "@/hooks/useColors";
import { useFriends } from "@/hooks/useFriends";
import * as api from "@/lib/api";
import { CLAN_MAX, leadText, pointsAt, REACTIONS, ROLE_LABEL, starsFor, timeLeft, type Clan, type ClanMember, type ClanMessage, type Fighter, type ReactionId } from "@/lib/arena";
import { useBlockedUids } from "@/lib/blocks";
import { DEMO } from "@/lib/demo";
import { getDb } from "@/lib/firebase";
import { haptic } from "@/lib/motion";
import type { Holder, MapPin } from "@/lib/stadiums";

/** Your clan, someone else's (`id`), or finding one when you're in none. */
export default function ClanScreen() {
  const { profile } = useApp();
  const params = useLocalSearchParams<{ id?: string; code?: string }>();
  const mine = profile?.clan?.id ?? null;
  if (params.id && params.id !== mine) return <OtherClan id={params.id} inClan={!!mine} />;
  if (mine) return <MyClan id={mine} />;
  return <FindClan code={params.code} />;
}

function Shell({ title, subtitle, right, children, below }: { title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode; below?: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ObsidianBackdrop />
      <ScreenHeader title={title} subtitle={subtitle} back right={right}>{below}</ScreenHeader>
      {children}
    </View>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "player" : "players"}`;

// ── finding one ──────────────────────────────────────────────────────────

function useJoin() {
  const { show } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const join = async (key: string, args: Parameters<typeof api.joinClan>[0]) => {
    setBusy(key);
    try {
      await api.joinClan(args);
      haptic.success();
    } catch (e) {
      show({ kind: "warning", title: "Couldn't join", body: api.friendlyError(e) });
    } finally {
      setBusy(null);
    }
  };
  return { busy, join };
}

function FindClan({ code: initial }: { code?: string }) {
  const c = useColors();
  const bottom = useBottomPad(false);
  const { data: clans, failed, reload } = useClanList("open");
  const { busy, join } = useJoin();
  const { pins } = useStadiums();
  const [stadium, setStadium] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const [code, setCode] = useState("");
  useEffect(() => {
    if (initial) setCode(initial.toUpperCase());
  }, [initial]);
  return (
    <Shell title="Clans" subtitle="Win as a team, every week">
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: bottom }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Card style={{ gap: 12 }}>
          <Text style={[styles.h, { color: c.foreground }]}>Take over the map together</Text>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            Win picks at a stadium and your clan's emblem flies over it. The same picks attack a rival clan in a weekly war for trophies and credits.
          </Text>
          <Button label="Find Me a Clan" icon="flash" variant="league" loading={busy === "quick"} disabled={!!busy} onPress={() => void join("quick", { quick: true })} />
          <Button label="Start My Own" icon="plus" variant="secondary" disabled={!!busy} onPress={() => setCreate(true)} />
        </Card>
        <StadiumMap pins={pins} clanId={null} selected={stadium} onSelect={(p) => setStadium(p.key)} height={280} />
        <View style={styles.row}>
          <TextInput
            accessibilityLabel="Clan code"
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            placeholder="Have a code?"
            placeholderTextColor={c.subtleForeground}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            style={[styles.input, { flex: 1, minWidth: 0, color: c.foreground, backgroundColor: c.secondary, borderColor: c.border }]}
          />
          <Button label="Join" loading={busy === "code"} disabled={code.length < 6 || !!busy} onPress={() => void join("code", { code })} />
        </View>
        <SectionHeader title="Open clans" />
        {failed ? (
          <EmptyState icon="wifi-off" title="Couldn't Load Clans" body="Check your connection." action="Try Again" onAction={reload} />
        ) : !clans ? (
          <LoadingState />
        ) : !clans.length ? (
          <Text style={[styles.sub, { color: c.mutedForeground }]}>No open clans right now. Start one: you'll have a war straight away, even on your own.</Text>
        ) : (
          clans.map((k) => (
            <Card key={k.id} style={styles.row}>
              <ClanBadge icon={k.icon} color={k.color} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>{k.name}</Text>
                <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={2}>
                  {plural(k.memberIds.length)} · {k.trophies.toLocaleString()} trophies{k.about ? ` · ${k.about}` : ""}
                </Text>
              </View>
              <Button size="sm" label="Join" variant="secondary" loading={busy === k.id} disabled={!!busy} onPress={() => void join(k.id, { clanId: k.id })} />
            </Card>
          ))
        )}
      </ScrollView>
      <ClanFormSheet visible={create} onClose={() => setCreate(false)} />
      <StadiumSheet
        pin={pins.find((p) => p.key === stadium) ?? null}
        clanId={null}
        onClose={() => setStadium(null)}
        onPick={(g) => {
          setStadium(null);
          router.navigate({ pathname: "/", params: { game: g } } as never);
        }}
      />
    </Shell>
  );
}

function OtherClan({ id, inClan }: { id: string; inClan: boolean }) {
  const c = useColors();
  const bottom = useBottomPad(false);
  const clan = useClan(id);
  const { busy, join } = useJoin();
  const [open, setOpen] = useState<ClanMember | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  if (clan === undefined) return <Shell title="Clan"><LoadingState /></Shell>;
  if (!clan) return <Shell title="Clan"><View style={{ padding: 16 }}><EmptyState icon="shield-off-outline" title="This Clan Is Gone" /></View></Shell>;
  return (
    <Shell
      title={clan.name}
      subtitle={clan.tag}
      right={<Button size="sm" label="Report" variant="ghost" onPress={() => setReport({ kind: "clan", uid: clan.leaderUid, name: clan.name, path: `clans/${clan.id}`, text: `${clan.name} [${clan.tag}] ${clan.about}` })} />}
    >
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
        <ClanStats clan={clan} />
        {inClan ? null : clan.joinable ? (
          <Button label="Join This Clan" variant="league" loading={busy === id} disabled={!!busy} onPress={() => void join(id, { clanId: id })} />
        ) : (
          <Text style={[styles.sub, styles.center, { color: c.mutedForeground }]}>{clan.open ? "This clan is full." : "Invite only. Ask a member for the code."}</Text>
        )}
        <MemberList clan={clan} onOpen={setOpen} />
      </ScrollView>
      <PlayerProfileSheet uid={open?.uid ?? null} onClose={() => setOpen(null)} seed={open ? { displayName: open.name } : undefined} />
      <ReportDialog target={report} onClose={() => setReport(null)} />
    </Shell>
  );
}

function ClanStats({ clan }: { clan: Clan }) {
  const c = useColors();
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.row}>
        <ClanBadge icon={clan.icon} color={clan.color} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.h, { color: c.foreground }]}>{clan.trophies.toLocaleString()} trophies</Text>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            {clan.wins}–{clan.losses}{clan.draws ? `–${clan.draws}` : ""} in wars · {clan.memberIds.length} of {CLAN_MAX} players
          </Text>
        </View>
        {clan.winStreak > 1 ? <Pill label={`${clan.winStreak} in a row`} icon="fire" tone="money" /> : null}
      </View>
      {clan.about ? <Text style={[styles.sub, { color: c.mutedForeground }]}>{clan.about}</Text> : null}
    </Card>
  );
}

const ROLE_ORDER = { leader: 0, coleader: 1, member: 2 } as const;
function MemberList({ clan, onOpen, onManage, me }: { clan: Clan; onOpen: (m: ClanMember) => void; onManage?: (m: ClanMember) => void; me?: ClanMember }) {
  const c = useColors();
  const members = Object.values(clan.members).sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt - b.joinedAt);
  const canManage = (m: ClanMember) => !!onManage && !!me && m.uid !== me.uid && (me.role === "leader" || (me.role === "coleader" && m.role === "member"));
  return (
    <Card style={{ gap: 0, paddingVertical: 6 }}>
      {members.map((m) => (
        <View key={m.uid} style={styles.member}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${m.name}, ${ROLE_LABEL[m.role]}`} onPress={() => onOpen(m)} style={{ flex: 1, minHeight: 44, justifyContent: "center" }}>
            <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>{m.uid === me?.uid ? "You" : m.name}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{ROLE_LABEL[m.role]}</Text>
          </Pressable>
          {canManage(m) ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Manage ${m.name}`} onPress={() => onManage!(m)} style={styles.dots}>
              <MaterialCommunityIcons name="dots-horizontal" size={22} color={c.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

// ── mine ─────────────────────────────────────────────────────────────────

type Tab = "map" | "battle" | "chat" | "house";

function MyClan({ id }: { id: string }) {
  const { profile } = useApp();
  const { show } = useToast();
  const params = useLocalSearchParams<{ tab?: string }>();
  const clan = useClan(id);
  const battle = useBattle(clan);
  const [tab, setTab] = useState<Tab>("map");
  const [intent, setIntent] = useState<PickIntent | null>(null);
  useEffect(() => {
    if (params.tab === "battle" || params.tab === "chat" || params.tab === "house" || params.tab === "map") setTab(params.tab);
  }, [params.tab]);
  if (clan === undefined) return <Shell title={profile?.clan?.name ?? "Clan"}><LoadingState /></Shell>;
  if (!clan) {
    return (
      <Shell title="Clan">
        <View style={{ padding: 16 }}>
          <EmptyState icon="shield-off-outline" title="This Clan Is Gone" action="Find Another" onAction={() => void api.leaveClan({}).catch(() => {})} />
        </View>
      </Shell>
    );
  }
  const attack = (f: Fighter) =>
    setIntent({ title: `Attack ${f.name}`, sub: f.lost >= 3 ? "All 3 stars taken today. A win still adds points." : `${3 - f.lost} ${f.lost === 2 ? "star" : "stars"} left to take today. Longer odds take more.`, target: { uid: f.uid, name: f.name } });
  const pickAt = (gameId: string, side?: "home" | "away", title = "Win This Stadium") =>
    setIntent({ title, sub: battle.view ? "It also hits whichever base has the most left to take." : undefined, gameId, side });
  const nudge = async (f: { uid: string; name: string }) => {
    try {
      const r = await api.manageClan({ action: "nudge", uid: f.uid });
      if (r.already) show({ kind: "info", title: `${f.name} has already been nudged today` });
      return true;
    } catch (e) {
      show({ kind: "warning", title: "Nudge not sent", body: api.friendlyError(e) });
      return false;
    }
  };
  const back = async (m: ClanMessage) => {
    if (m.rally) pickAt(m.rally.gameId, m.rally.selection, `Back ${m.name}`);
    rallying.current = m;
  };
  return (
    <Shell
      title={clan.name}
      subtitle={`${clan.trophies.toLocaleString()} trophies · ${plural(clan.memberIds.length)}`}
      right={<ClanBadge icon={clan.icon} color={clan.color} size={38} />}
      below={
        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "map", label: "Map" },
            { value: "battle", label: "Battle" },
            { value: "chat", label: "Chat" },
            { value: "house", label: "Clubhouse" },
          ]}
        />
      }
    >
      {tab === "map" ? (
        <MapTab clan={clan} battle={battle} onPick={pickAt} onBattle={() => setTab("battle")} onChat={() => setTab("chat")} />
      ) : tab === "battle" ? (
        <BattleTab clan={clan} battle={battle} onAttack={attack} onNudge={nudge} onChat={() => setTab("chat")} />
      ) : tab === "chat" ? (
        <ChatTab clan={clan} onRally={() => setIntent({ title: "Rally the Clan", sub: "Post a pick for clanmates to back.", rally: true })} onBack={(m) => void back(m)} />
      ) : (
        <HouseTab clan={clan} />
      )}
      {tab === "map" || tab === "battle" ? <NextMove battle={battle} onGo={setIntent} /> : null}
      <PickSheet
        intent={intent}
        shots={battle.shots}
        inClan
        onClose={() => setIntent(null)}
        onPlaced={(s) => {
          const m = rallying.current;
          rallying.current = null;
          if (m?.rally && m.rally.gameId === s.game.id && m.rally.selection === s.side) void react(clan.id, m, "back", profile?.uid);
        }}
      />
    </Shell>
  );
}
/** The rally being backed, so the backer shows up on it once the pick is in. */
const rallying: { current: ClanMessage | null } = { current: null };

type Battling = ReturnType<typeof useBattle>;

/** One main action, always in reach: the most useful pick right now. */
function NextMove({ battle, onGo }: { battle: Battling; onGo: (i: PickIntent) => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { next, view, shots } = battle;
  if (battle.war === undefined) return null;
  const team = next ? (next.shot.side === "home" ? next.shot.game.homeTeam : next.shot.game.awayTeam) : null;
  return (
    <View style={[styles.dock, { borderColor: c.border, backgroundColor: c.background, paddingBottom: Math.max(12, insets.bottom) }]}>
      {next && team ? (
        <>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>{team.abbreviation} on {next.target.name}</Text>
            <View style={styles.nameRow}>
              <Stars n={next.shot.stars} size={14} />
              <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>best open attack</Text>
            </View>
          </View>
          <Button
            label="Attack"
            icon="sword"
            variant="league"
            onPress={() => onGo({ title: `Attack ${next.target.name}`, sub: "Our suggestion is picked for you. Change it if you see something better.", target: { uid: next.target.uid, name: next.target.name }, gameId: undefined, side: undefined, preset: `${next.shot.game.id}|${next.shot.side}` })}
          />
        </>
      ) : (
        <Text style={[styles.sub, { color: c.mutedForeground, flex: 1, textAlign: "center" }]}>
          {!view ? "Next war starts Monday. Stadium wins count all the time." : shots.length ? "Every base is covered for now. Points still break ties." : "Your attacks are in. New games open more."}
        </Text>
      )}
    </View>
  );
}

function MapTab({ clan, battle, onPick, onBattle, onChat }: { clan: Clan; battle: Battling; onPick: (gameId: string) => void; onBattle: () => void; onChat: () => void }) {
  const c = useColors();
  const { pins, held } = useStadiums();
  const [open, setOpen] = useState<string | null>(null);
  const v = battle.view;
  const mine = Object.values(held).filter((h) => h.clanId === clan.id).length;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
      {v ? (
        <Card onPress={onBattle} accessibilityLabel={`War against ${v.theirs.side.name}, ${v.mine.stars} stars to ${v.theirs.stars}. Open the battle`} style={styles.row}>
          <ClanBadge icon={v.theirs.side.icon} color={v.theirs.side.color} size={38} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>vs {v.theirs.side.name}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>{leadText(v)}</Text>
          </View>
          <MaterialCommunityIcons name="star" size={18} color="#F5B82E" />
          <Text style={[styles.points, { color: c.foreground }]}>{v.mine.stars}–{v.theirs.stars}</Text>
        </Card>
      ) : null}
      <StadiumMap pins={pins} clanId={clan.id} selected={open} onSelect={(p) => setOpen(p.key)} />
      <View style={styles.legend}>
        <Legend color="#FFD54A" label={`${mine} yours`} />
        <Legend color="#F5B82E" label="Game coming up" dot />
        <Legend color="#FF4D63" label="Live now" dot />
      </View>
      <Grabs pins={pins} clanId={clan.id} onOpen={(p) => setOpen(p.key)} />
      <Landlords held={held} clanId={clan.id} />
      <RallyStrip clan={clan} onChat={onChat} />
      <StadiumSheet
        pin={pins.find((p) => p.key === open) ?? null}
        clanId={clan.id}
        onClose={() => setOpen(null)}
        onPick={(g) => {
          setOpen(null);
          // One sheet has to finish closing before iOS will open the next.
          setTimeout(() => onPick(g), 380);
        }}
      />
    </ScrollView>
  );
}

function Legend({ color, label, dot }: { color: string; label: string; dot?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.nameRow}>
      <View style={{ width: 12, height: 12, borderRadius: dot ? 6 : 4, backgroundColor: dot ? color : "transparent", borderWidth: 2, borderColor: color }} />
      <Text style={[styles.sub, { color: c.mutedForeground }]}>{label}</Text>
    </View>
  );
}

/** Stadiums with a game to come, easiest to take first, then the ones to defend. */
function Grabs({ pins, clanId, onOpen }: { pins: MapPin[]; clanId: string | null; onOpen: (p: MapPin) => void }) {
  const c = useColors();
  const cost = (p: MapPin) => (p.holder?.clanId === clanId ? 100 : (p.holder?.wins ?? 0));
  const list = pins.filter((p) => p.games.length).sort((a, b) => cost(a) - cost(b) || a.games[0]!.startsAt - b.games[0]!.startsAt).slice(0, 12);
  if (!list.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionHeader title="Up for grabs" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {list.map((p) => {
          const ours = !!clanId && p.holder?.clanId === clanId;
          return (
            <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.holder ? `held by ${ours ? "your clan" : p.holder.name}` : "unclaimed"}`} onPress={() => onOpen(p)} style={[styles.grab, { backgroundColor: c.card, borderColor: p.holder ? c.alpha(p.holder.color, 0.7) : c.border }]}>
              <ClanBadge icon={p.holder?.icon ?? "flag-variant"} color={p.holder?.color ?? c.mutedForeground} size={34} />
              <Text style={[styles.grabName, { color: c.foreground }]} numberOfLines={2}>{p.name}</Text>
              <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>{ours ? "Defend it" : p.holder ? `${p.holder.name} · ${p.holder.wins}` : "Unclaimed"}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Landlords({ held, clanId }: { held: Record<string, Holder>; clanId: string | null }) {
  const c = useColors();
  const rows = useMemo(() => {
    const m = new Map<string, { h: Holder; n: number }>();
    for (const h of Object.values(held)) m.set(h.clanId, { h, n: (m.get(h.clanId)?.n ?? 0) + 1 });
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [held]);
  if (!rows.length) return null;
  const most = rows[0]!.n;
  return (
    <View style={{ gap: 10 }}>
      <SectionHeader title="Most stadiums" />
      {rows.slice(0, 5).map(({ h, n }) => (
        <View key={h.clanId} style={styles.row} accessible accessibilityLabel={`${h.name}, ${n} stadiums`}>
          <ClanBadge icon={h.icon} color={h.color} size={32} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>{h.clanId === clanId ? "Your clan" : h.name}</Text>
            <View style={{ height: 6, borderRadius: 3, width: `${(n / most) * 100}%`, backgroundColor: h.color }} />
          </View>
          <Text style={[styles.points, { color: c.foreground }]}>{n}</Text>
        </View>
      ))}
    </View>
  );
}

function BattleTab({ clan, battle, onAttack, onNudge, onChat }: { clan: Clan; battle: Battling; onAttack: (f: Fighter) => void; onNudge: (f: Fighter) => Promise<boolean>; onChat: () => void }) {
  const c = useColors();
  const { war, view: v, now } = battle;
  const last = clan.lastWar;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
      {clan.warId && war === undefined ? (
        <LoadingState />
      ) : v && war ? (
        <>
          <Battle warId={war.id} view={v} scene={clan.house?.scene ?? "night_stadium"} left={timeLeft(war.endsAt - now)} onAttack={onAttack} onNudge={onNudge} />
          <Text style={[styles.sub, styles.center, { color: c.mutedForeground }]}>
            A win is worth {war.cpu ? "10 trophies, and 400" : "30 trophies, and 1,000"} credits to everyone with 3 or more settled scoring picks.
          </Text>
        </>
      ) : (
        <EmptyState icon="sword-cross" title="Next War Starts Monday" body="Clans are matched on Monday morning by size and trophies." />
      )}
      <RallyStrip clan={clan} onChat={onChat} />
      {clan.memberIds.length < 5 ? <InviteCard clan={clan} /> : null}
      {last ? (
        <Card tone={last.won ? "positive" : undefined} style={styles.row}>
          <MaterialCommunityIcons name={last.won ? "trophy" : "flag-checkered"} size={20} color={last.won ? c.positive : c.mutedForeground} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: c.foreground }]}>{last.title}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>Last war · {last.score}</Text>
          </View>
          {last.delta ? <Text style={[styles.name, { color: last.delta > 0 ? c.positive : c.negative }]}>{last.delta > 0 ? "+" : ""}{last.delta} trophies</Text> : null}
        </Card>
      ) : null}
    </ScrollView>
  );
}

/** The newest thing worth reacting to, without leaving the map. */
function RallyStrip({ clan, onChat }: { clan: Clan; onChat: () => void }) {
  const c = useColors();
  const { profile } = useApp();
  const rows = useClanChat(clan.id);
  const blocked = useBlockedUids();
  const m = rows?.find((r) => r.kind !== "system" && !(r.uid && blocked.has(r.uid)));
  if (!m) return null;
  return (
    <Card style={{ gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Open clan chat" onPress={onChat}>
        <Text style={[styles.sub, { color: c.league, fontFamily: "Inter_700Bold" }]}>{m.kind === "rally" ? `${m.name} is rallying` : m.uid ? m.name : "Clan news"}</Text>
        <Text style={[styles.msg, { color: c.foreground }]} numberOfLines={2}>{m.rally ? `${m.rally.label} to beat ${m.rally.opponentAbbr}` : m.text}</Text>
      </Pressable>
      <Reactions clanId={clan.id} m={m} me={profile?.uid} />
    </Card>
  );
}

/** Sets, changes or (tapped again) removes my reaction. Shown at once; the listener confirms it. */
async function react(clanId: string, m: ClanMessage, id: ReactionId, me: string | undefined): Promise<boolean> {
  const db = getDb();
  if (DEMO || !db || !me) return false;
  try {
    await updateDoc(doc(db, "clans", clanId, "messages", m.id), { [`reactors.${me}`]: m.reactors?.[me] === id && id !== "back" ? deleteField() : id });
    return true;
  } catch {
    return false;
  }
}

function Reactions({ clanId, m, me }: { clanId: string; m: ClanMessage; me: string | undefined }) {
  const c = useColors();
  const [mine, setMine] = useState<ReactionId | null | undefined>(undefined);
  const server = (me && m.reactors?.[me]) || null;
  useEffect(() => setMine(undefined), [server]);
  const now = mine === undefined ? server : mine;
  return (
    <View style={styles.nameRow}>
      {REACTIONS.map((r) => {
        const on = now === r.id;
        const n = Object.entries(m.reactors ?? {}).filter(([u, v]) => u !== me && v === r.id).length + (on ? 1 : 0);
        return (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            accessibilityLabel={`${r.label}${n ? `, ${n}` : ""}`}
            accessibilityState={{ selected: on }}
            hitSlop={6}
            onPress={() => {
              setMine(on ? null : r.id);
              void react(clanId, m, r.id, me).then((ok) => !ok && setMine(undefined));
            }}
            style={[styles.react, { backgroundColor: on ? c.alpha(c.league, 0.22) : c.secondary, borderColor: on ? c.league : c.border }]}
          >
            <MaterialCommunityIcons name={r.icon} size={16} color={on ? c.league : c.mutedForeground} />
            {n ? <Text style={[styles.sub, { color: c.foreground }]}>{n}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function InviteCard({ clan }: { clan: Clan }) {
  const c = useColors();
  const { profile } = useApp();
  const { friends } = useFriends(profile?.uid ?? null);
  const code = useClanCode(clan.id);
  const { show } = useToast();
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const free = friends.filter((f) => !clan.members[f.uid]).slice(0, 5);
  const invite = async (uid: string) => {
    setSent((s) => ({ ...s, [uid]: true }));
    try {
      await api.manageClan({ action: "invite", uid });
    } catch (e) {
      setSent((s) => ({ ...s, [uid]: false }));
      show({ kind: "warning", title: "Invite not sent", body: api.friendlyError(e) });
    }
  };
  return (
    <Card style={{ gap: 10 }}>
      <Text style={[styles.name, { color: c.foreground }]}>Bring People In</Text>
      <Text style={[styles.sub, { color: c.mutedForeground }]}>
        {clan.open ? "Your clan is open, so players can also find it on their own." : "Your clan is invite only. Share the code to let someone in."}
      </Text>
      {free.map((f) => (
        <View key={f.uid} style={styles.row}>
          <Text style={[styles.name, { color: c.foreground, flex: 1 }]} numberOfLines={1}>{f.displayName}</Text>
          <Button size="sm" variant="secondary" label={sent[f.uid] ? "Invited" : "Invite"} disabled={sent[f.uid]} onPress={() => void invite(f.uid)} />
        </View>
      ))}
      {code ? (
        <Button
          label={`Share Code ${code}`}
          icon="share-variant"
          variant="secondary"
          onPress={() => void Share.share({ message: `Join my clan ${clan.name} on ${APP_NAME}. In the app, open Clans and enter ${code}.` }).catch(() => {})}
        />
      ) : null}
    </Card>
  );
}

function ChatTab({ clan, onRally, onBack }: { clan: Clan; onRally: () => void; onBack: (m: ClanMessage) => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { profile } = useApp();
  const { show } = useToast();
  const server = useClanChat(clan.id);
  const blocked = useBlockedUids();
  const [text, setText] = useState("");
  const [mine, setMine] = useState<ClanMessage[]>([]);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const seq = useRef(0);
  const rows = useMemo(() => {
    const have = new Set((server ?? []).map((m) => m.id));
    return [...mine.filter((m) => !have.has(m.id)), ...(server ?? [])].filter((m) => !m.uid || !blocked.has(m.uid));
  }, [server, mine, blocked]);
  const send = async () => {
    const body = text.trim();
    if (!body || !profile) return;
    const id = `${Date.now()}_${++seq.current}`;
    const full = `${profile.uid}_${id}`;
    setText("");
    haptic.tick();
    setMine((m) => [{ id: full, uid: profile.uid, name: profile.displayName, kind: "text", text: body, at: Date.now(), sending: true }, ...m]);
    try {
      await api.sendClanMessage({ text: body, id });
    } catch (e) {
      setMine((m) => m.filter((x) => x.id !== full));
      setText((cur) => (cur.trim() ? `${body}\n${cur}` : body));
      show({ kind: "warning", title: "Message not sent", body: api.friendlyError(e) });
    }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <FlatList
        inverted
        data={rows}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: m }) => {
          if (m.kind === "system") return <Text style={[styles.sub, styles.center, { color: c.mutedForeground, paddingVertical: 4 }]}>{m.text}</Text>;
          if (m.kind === "win" || m.kind === "capture") {
            return (
              <View style={[styles.news, { backgroundColor: c.alpha(m.kind === "capture" ? clan.color : "#F5B82E", 0.14) }]}>
                <View style={styles.nameRow}>
                  <MaterialCommunityIcons name={m.kind === "capture" ? "flag-variant" : "star"} size={18} color={m.kind === "capture" ? clan.color : "#D99A12"} />
                  <Text style={[styles.sub, { color: c.foreground, flex: 1, fontFamily: "Inter_700Bold" }]}>{m.text}</Text>
                </View>
                <Reactions clanId={clan.id} m={m} me={profile?.uid} />
              </View>
            );
          }
          const me = m.uid === profile?.uid;
          if (m.kind === "rally" && m.rally) {
            const r = m.rally;
            const backers = Object.values(m.reactors ?? {}).filter((v) => v === "back").length;
            const open = r.startsAt > Date.now();
            return (
              <Pressable
                accessibilityRole="text"
                accessibilityHint={me ? undefined : "Hold to report"}
                onLongPress={me ? undefined : () => setReport({ kind: "clan_message", uid: m.uid, name: m.name, path: `clans/${clan.id}/messages/${m.id}`, text: `Rally: ${r.label}. ${m.text}` })}
                style={[styles.rally, { backgroundColor: c.card, borderColor: r.teamColor }]}
              >
                <Text style={[styles.sub, { color: c.league, fontFamily: "Inter_700Bold" }]}>{me ? "Your rally" : `${m.name} is rallying`}</Text>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.name, { color: c.foreground }]}>{r.label} to beat {r.opponentAbbr}</Text>
                    <View style={styles.nameRow}>
                      <Stars n={starsFor(r.odds)} size={14} />
                      <Text style={[styles.sub, { color: c.mutedForeground }]}>+{pointsAt(r.odds)}{backers ? ` · ${backers} backing` : ""}</Text>
                    </View>
                  </View>
                  {me ? null : <Button size="sm" label={!open ? "Started" : profile && m.reactors?.[profile.uid] === "back" ? "Backed" : "Back It"} variant="league" disabled={!open || (!!profile && m.reactors?.[profile.uid] === "back")} onPress={() => onBack(m)} />}
                </View>
              </Pressable>
            );
          }
          return (
            <Pressable
              accessibilityRole="text"
              accessibilityLabel={`${me ? "You" : m.name}: ${m.text}`}
              accessibilityHint={me ? undefined : "Hold to report"}
              onLongPress={me ? undefined : () => setReport({ kind: "clan_message", uid: m.uid, name: m.name, path: `clans/${clan.id}/messages/${m.id}`, text: m.text })}
              style={[styles.bubble, { alignSelf: me ? "flex-end" : "flex-start", backgroundColor: me ? c.alpha(c.league, 0.3) : c.secondary, opacity: m.sending ? 0.6 : 1 }]}
            >
              {me ? null : <Text style={[styles.sub, { color: c.league, fontFamily: "Inter_700Bold" }]}>{m.name}</Text>}
              <Text style={[styles.msg, { color: c.foreground }]}>{m.text}</Text>
            </Pressable>
          );
        }}
      />
      <View style={[styles.composer, { borderColor: c.border, paddingBottom: Math.max(12, insets.bottom) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Rally the clan behind a pick" onPress={onRally} style={[styles.megaphone, { backgroundColor: c.secondary, borderColor: c.border }]}>
          <MaterialCommunityIcons name="bullhorn" size={20} color={c.league} />
        </Pressable>
        <TextInput
          accessibilityLabel="Message your clan"
          value={text}
          onChangeText={setText}
          placeholder="Message your clan"
          placeholderTextColor={c.subtleForeground}
          multiline
          maxLength={400}
          style={[styles.input, { flex: 1, maxHeight: 120, paddingTop: 12, color: c.foreground, backgroundColor: c.secondary, borderColor: c.border }]}
        />
        <Button label="Send" disabled={!text.trim()} onPress={() => void send()} />
      </View>
      <ReportDialog target={report} onClose={() => setReport(null)} />
    </KeyboardAvoidingView>
  );
}

function HouseTab({ clan }: { clan: Clan }) {
  const { held } = useStadiums();
  const bottom = useBottomPad(false);
  const { profile } = useApp();
  const { show } = useToast();
  const me = clan.members[profile?.uid ?? ""];
  const [open, setOpen] = useState<ClanMember | null>(null);
  const [managing, setManaging] = useState<ClanMember | null>(null);
  const [edit, setEdit] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setManaging(null);
    setLeaving(false);
    try {
      await fn();
      haptic.success();
    } catch (e) {
      show({ kind: "warning", title: "That didn't work", body: api.friendlyError(e) });
    }
  };
  const t = managing;
  const alone = clan.memberIds.length === 1;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: bottom }} showsVerticalScrollIndicator={false}>
      <Clubhouse clan={clan} stadiums={Object.values(held).filter((h) => h.clanId === clan.id).length} canEdit={!!me && me.role !== "member"} />
      <ClanStats clan={clan} />
      <MemberList clan={clan} me={me} onOpen={setOpen} onManage={setManaging} />
      {clan.memberIds.length < CLAN_MAX ? <InviteCard clan={clan} /> : null}
      {me && me.role !== "member" ? <Button label="Clan Settings" icon="cog-outline" variant="secondary" onPress={() => setEdit(true)} /> : null}
      <Button label="Leave Clan" variant="ghost" onPress={() => setLeaving(true)} />
      <PlayerProfileSheet uid={open?.uid ?? null} onClose={() => setOpen(null)} seed={open ? { displayName: open.name } : undefined} />
      <ClanFormSheet visible={edit} clan={clan} onClose={() => setEdit(false)} />
      <ChoiceDialog
        visible={!!t}
        title={t?.name ?? ""}
        body={t ? ROLE_LABEL[t.role] : ""}
        onCancel={() => setManaging(null)}
        actions={
          t
            ? [
                ...(me?.role === "leader"
                  ? [
                      { label: t.role === "coleader" ? "Make Member" : "Make Co-leader", variant: "secondary" as const, onPress: () => void act(() => api.manageClan({ action: "role", uid: t.uid, role: t.role === "coleader" ? "member" : "coleader" })) },
                      { label: "Hand Over Leadership", variant: "secondary" as const, onPress: () => void act(() => api.manageClan({ action: "role", uid: t.uid, role: "leader" })) },
                    ]
                  : []),
                { label: "Remove for Good", variant: "destructive" as const, onPress: () => void act(() => api.manageClan({ action: "kick", uid: t.uid })) },
              ]
            : []
        }
      />
      <ChoiceDialog
        visible={leaving}
        title={`Leave ${clan.name}?`}
        body={alone ? "You're the only one here, so the clan will be deleted." : `${me?.role === "leader" ? "A co-leader, or your longest-serving member, takes over. " : ""}Your points stay with this war, but you won't be paid for it.`}
        onCancel={() => setLeaving(false)}
        actions={[{ label: "Leave", variant: "destructive", onPress: () => void act(() => api.leaveClan({})) }]}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  center: { textAlign: "center" },
  h: { fontSize: 18, fontFamily: "Inter_900Black" },
  name: { fontSize: 16, fontFamily: "Inter_700Bold" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  input: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16, fontFamily: "Inter_500Medium" },
  member: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingHorizontal: 10, paddingVertical: 4 },
  dots: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  rank: { width: 22, fontSize: 14, fontFamily: "Inter_700Bold", textAlign: "center" },
  points: { fontSize: 16, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  dock: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, minHeight: 68 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  grab: { width: 138, borderRadius: 16, borderWidth: 1.5, padding: 12, gap: 6 },
  grabName: { fontSize: 14, lineHeight: 18, minHeight: 36, fontFamily: "Inter_700Bold" },
  react: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1 },
  news: { borderRadius: 14, padding: 10, gap: 8 },
  rally: { borderRadius: 16, borderWidth: 1.5, padding: 12, gap: 6 },
  megaphone: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  msg: { fontSize: 16, lineHeight: 21, fontFamily: "Inter_500Medium" },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1 },
});
