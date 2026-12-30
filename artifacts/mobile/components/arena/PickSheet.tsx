import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable, Switch } from "@/components/fx/Tap";
import KeyboardSheet from "@/components/KeyboardSheet";
import { Button, EmptyState } from "@/components/ui";
import { FREE_BET_STAKE } from "@/constants/prizeTypes";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { useColors } from "@/hooks/useColors";
import { useNow } from "@/hooks/useNow";
import * as api from "@/lib/api";
import { pointsAt, type Shot } from "@/lib/arena";
import { haptic } from "@/lib/motion";
import { quoteMarket } from "@/lib/markets";
import { formatOdds } from "@/lib/odds";
import { nyDayOf } from "@/lib/streakGrid";
import { useOddsFormat } from "@/lib/settings";

const STAKES = [10, 100, 500] as const;

export interface PickIntent {
  title: string;
  sub?: string;
  /** Clan war: who it attacks. */
  target?: { uid: string; name: string };
  /** Only odds from here up do the job (passing someone). Shorter prices are shown dimmed. */
  need?: number;
  /** Only this game, optionally with a side already chosen. */
  gameId?: string;
  side?: "home" | "away";
  /** Already chosen when it opens, as gameId|side; every game still shows. */
  preset?: string;
  /** Post the pick for the clan instead of placing it. */
  rally?: boolean;
}

/**
 * The quick way to make a scoring pick: a game, a side, a stake, one button. Everything here
 * places a normal bet (or today's free bet), so it shows in My Bets and can be cancelled there.
 */
export default function PickSheet({ intent, shots, inClan, onClose, onPlaced }: { intent: PickIntent | null; shots: Shot[]; inClan: boolean; onClose: () => void; onPlaced?: (s: Shot) => void }) {
  const c = useColors();
  const { profile, bets, balance, placeBet, placeFreeBet } = useApp();
  const { show } = useToast();
  const fmt = useOddsFormat();
  const now = useNow(30_000);
  const [pick, setPick] = useState<string | null>(null);
  const [stake, setStake] = useState<number | "free">(100);
  const [tell, setTell] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = nyDayOf(now);
  const freeOpen = !bets.some((b) => b.freeBet && b.freeDay === today && b.status !== "cancelled");

  const list = useMemo(() => (intent?.gameId ? shots.filter((s) => s.game.id === intent.gameId) : shots), [shots, intent?.gameId]);
  const games = useMemo(() => {
    const m = new Map<string, Shot[]>();
    for (const s of list) m.set(s.game.id, [...(m.get(s.game.id) ?? []), s]);
    // The suggested game leads, wherever it falls in the day.
    const lead = intent?.preset?.split("|")[0];
    return [...m.values()].sort((a, b) => Number(b[0]!.game.id === lead) - Number(a[0]!.game.id === lead)).slice(0, 12);
  }, [list, intent?.preset]);
  const idOf = (s: Shot) => `${s.game.id}|${s.side}`;
  const chosen = list.find((s) => idOf(s) === pick) ?? null;

  useEffect(() => {
    if (!intent) return;
    setPick(intent.preset ?? (intent.gameId && intent.side ? `${intent.gameId}|${intent.side}` : null));
    setStake(freeOpen ? "free" : 100);
    setTell(false);
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent]);

  const go = async () => {
    if (!chosen || !intent || !profile) return;
    const { game, side } = chosen;
    const q = quoteMarket(game, "ml", side);
    if (!q.odds) return;
    const rally = () => api.sendClanMessage({ id: `r_${api.newIdempotencyKey()}`.slice(0, 60), pick: { gameId: game.id, selection: side } });
    if (intent.rally) {
      setBusy(true);
      try {
        await rally();
        haptic.success();
        onClose();
      } catch (e) {
        show({ kind: "warning", title: "Rally not sent", body: api.friendlyError(e) });
      } finally {
        setBusy(false);
      }
      return;
    }
    const free = stake === "free";
    const amount = free ? 0 : stake;
    const preview = {
      gameId: game.id, sport: game.sport, side, market: "ml" as const, selection: side, line: null, label: q.label, startsAt: game.startsAt, voidReason: null,
      teamName: q.teamName, teamAbbr: q.teamAbbr, teamColor: q.teamColor, opponentAbbr: q.opponentAbbr, odds: q.odds,
      potentialPayout: free ? Math.round(FREE_BET_STAKE * q.odds) - FREE_BET_STAKE : Math.round(amount * q.odds), opponentUid: null,
    };
    const target = intent.target?.uid;
    const ok = free
      ? await placeFreeBet({ gameId: game.id, side, market: "ml", selection: side, day: today, target, preview })
      : await placeBet({ gameId: game.id, side, market: "ml", selection: side, stake: amount, idempotencyKey: api.newIdempotencyKey(), expectedOdds: q.odds, target, preview });
    if (!ok) {
      haptic.error();
      show({ kind: "warning", title: "Pick not placed", body: free ? "Today's free bet is already used." : "Not enough credits." });
      return;
    }
    haptic.success();
    onPlaced?.(chosen);
    onClose();
    show({
      kind: "live",
      icon: intent.target ? "sword" : "check-circle",
      title: intent.target ? `Attack on ${intent.target.name}` : "Scoring pick in",
      body: `${q.label} to win: ${inClan ? `${chosen.stars} ${chosen.stars === 1 ? "star" : "stars"} and ` : ""}${pointsAt(q.odds)} points if it lands.`,
    });
    if (tell && inClan) void rally().catch(() => {});
  };

  return (
    <KeyboardSheet visible={!!intent} onClose={onClose} glowColor={c.league}>
      {intent ? (
        <View style={{ gap: 12, flexShrink: 1 }}>
          <View>
            <Text style={[styles.title, { color: c.foreground }]}>{intent.title}</Text>
            {intent.sub ? <Text style={[styles.sub, { color: c.mutedForeground }]}>{intent.sub}</Text> : null}
          </View>
          {games.length ? (
            <ScrollView style={{ flexShrink: 1, maxHeight: 340 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
              {games.map((sides) => {
                const g = sides[0]!.game;
                return (
                  <View key={g.id} style={{ gap: 6 }}>
                    <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>
                      {g.sport} · {new Date(g.startsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                      {g.venue ? ` · ${g.venue}` : ""}
                    </Text>
                    <View style={styles.row}>
                      {sides.map((s) => {
                        const team = s.side === "home" ? g.homeTeam : g.awayTeam;
                        const on = pick === idOf(s);
                        const short = !!intent.need && s.odds < intent.need;
                        return (
                          <Pressable
                            key={s.side}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: on }}
                            accessibilityLabel={`${team.name}, ${formatOdds(s.odds, fmt)}, ${inClan ? `${s.stars} stars, ` : ""}${pointsAt(s.odds)} points${short ? ", not enough on its own" : ""}`}
                            onPress={() => setPick(idOf(s))}
                            style={[styles.side, { backgroundColor: on ? c.alpha(team.color, 0.28) : c.secondary, borderColor: on ? team.color : c.border, opacity: short ? 0.5 : 1 }]}
                          >
                            <View style={styles.between}>
                              <Text style={[styles.team, { color: c.foreground }]}>{team.abbreviation}</Text>
                              <Text style={[styles.team, { color: c.foreground }]}>{formatOdds(s.odds, fmt)}</Text>
                            </View>
                            <View style={styles.between}>
                              {inClan ? <Stars n={s.stars} size={15} /> : <View />}
                              <Text style={[styles.sub, { color: c.mutedForeground }]}>+{pointsAt(s.odds)}</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <EmptyState icon="calendar-clock" title="Nothing to Pick Right Now" body={intent.gameId ? "This game has started, or you already have a scoring pick on it." : "Your scoring picks are used, or no games are open. New ones open as games are added."} />
          )}
          {games.length && !intent.rally ? (
            <View style={styles.row}>
              {([...(freeOpen ? ["free" as const] : []), ...STAKES] as const).map((v) => {
                const on = stake === v;
                const off = v !== "free" && v > balance;
                return (
                  <Pressable
                    key={v}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: off }}
                    accessibilityLabel={v === "free" ? "Use today's free bet" : `Stake ${v} credits`}
                    disabled={off}
                    onPress={() => setStake(v)}
                    style={[styles.stake, { backgroundColor: on ? c.alpha(c.primary, 0.22) : c.secondary, borderColor: on ? c.primary : c.border, opacity: off ? 0.4 : 1 }]}
                  >
                    <Text style={[styles.stakeText, { color: c.foreground }]}>{v === "free" ? "Free Bet" : v}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {games.length && inClan && !intent.rally ? (
            <View style={styles.between}>
              <Text style={[styles.sub, { color: c.mutedForeground, flex: 1 }]}>Rally the clan: post it for others to back</Text>
              <Switch accessibilityLabel="Rally the clan" value={tell} onValueChange={setTell} trackColor={{ false: c.border, true: c.league }} />
            </View>
          ) : null}
          {games.length ? (
            <Button
              label={!chosen ? "Pick a Winner" : intent.rally ? "Post Rally" : intent.target ? `Attack ${intent.target.name}` : `Lock In ${chosen.side === "home" ? chosen.game.homeTeam.abbreviation : chosen.game.awayTeam.abbreviation}`}
              icon={intent.rally ? "bullhorn" : intent.target ? "sword" : "check"}
              variant="league"
              loading={busy}
              disabled={!chosen || busy}
              onPress={() => void go()}
            />
          ) : null}
        </View>
      ) : null}
    </KeyboardSheet>
  );
}

export function Stars({ n, of = n, size = 14, color = "#F5B82E", empty }: { n: number; of?: number; size?: number; color?: string; /** Unfilled stars, for dark scenes. */ empty?: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row" }} accessible accessibilityLabel={`${n} ${n === 1 ? "star" : "stars"}`}>
      {Array.from({ length: of }, (_, i) => (
        <MaterialCommunityIcons key={i} name={i < n ? "star" : "star-outline"} size={size} color={i < n ? color : (empty ?? c.alpha(c.foreground, 0.35))} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontFamily: "Inter_900Black" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  row: { flexDirection: "row", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  side: { flex: 1, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
  team: { fontSize: 16, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  stake: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  stakeText: { fontSize: 14, fontFamily: "Inter_700Bold" },
});
