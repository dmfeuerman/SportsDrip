import { MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { memo, useEffect, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Reanimated, {
  cancelAnimation,
  Easing as REasing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import PressableScale from "@/components/fx/PressableScale";
import { Pressable } from "@/components/fx/Tap";
import TeamCrest from "@/components/TeamCrest";
import { TourTarget } from "@/components/tour/TourTarget";
import { Button } from "@/components/ui";
import { LiquidGlass } from "@/components/ui/LiquidGlass";
import { useParlay } from "@/context/ParlayContext";
import { useColors, type Colors } from "@/hooks/useColors";
import { quoteMarket, type Market, type Selection } from "@/lib/markets";
import { haptic as buzz } from "@/lib/motion";
import { fairProbabilities, formatOdds, formatPercent, kickoffLabel, NO_LINE, untilKickoff } from "@/lib/odds";
import { useOddsFormat } from "@/lib/settings";
import { tourEvent } from "@/lib/tour/store";
import { isPriced, type Game, type Side, type TeamSide } from "@/types/game";

export interface MyPosition {
  side: Side;
  label?: string;
  stake: number;
  potentialPayout: number;
}

export interface LeagueActionMember {
  uid: string;
  displayName: string;
  avatarColor: string;
}

interface Props {
  game: Game;
  onBet: (game: Game, side: Side, market?: Market, selection?: Selection) => void;
  /** Opens the detail sheet with full lines, totals, form, stats and chat. */
  onOpenDetail?: (game: Game, side?: Side) => void;
  /** The user's existing bet on this game, if any. */
  position?: MyPosition | null;
  /** League members on this game ("League is on this" chip). */
  leagueMembers?: LeagueActionMember[];
  /** Betting closes once a game is live or final — the server rejects it too. */
  locked?: boolean;
  /** Tapping the "League is on this" chip (opens the tail sheet). */
  onLeaguePress?: (game: Game) => void;
  /** Kept for caller compatibility; Challenge Friend is handled inside the bet slip. */
  onChallenge?: (game: Game, side: Side) => void;
  /** Opens live betting (Flash Picks in Game Center) for an in-progress game. */
  onLiveBet?: (game: Game) => void;
  /** The LiveFlashCard is rendered with this card, so skip the inline Live Flash Pick CTA. */
  hideLiveCta?: boolean;
  /** Tutorial handle: "first" / "second" mark this card's targets for guided tours. */
  tourKey?: string;
}

/** A tour target when the card has a tutorial handle; a plain View otherwise (same layout). */
function MaybeTarget({ id, style, children }: { id?: string; style?: object; children: React.ReactNode }) {
  return id ? <TourTarget id={id} style={style}>{children}</TourTarget> : <View style={style}>{children}</View>;
}

type Pick = { side: Side; market: Market; selection: Selection; label: string };

function GameCard({
  game,
  onBet,
  onOpenDetail,
  position,
  leagueMembers,
  locked,
  onLeaguePress,
  onLiveBet,
  tourKey,
  hideLiveCta,
}: Props) {
  const tid = (part: string) => (tourKey ? `game.${tourKey}.${part}` : undefined);
  const c = useColors();
  const fmt = useOddsFormat();
  const isLocked = locked ?? (game.status !== "upcoming" || !!game.disrupted);
  const priced = isPriced(game);
  const p = priced ? fairProbabilities(game.homeTeam.odds, game.awayTeam.odds) : null;
  const sportColor = c.sport(game.sport);

  const [pick, setPick] = useState<Pick | null>(null);
  const parlay = useParlay();
  useEffect(() => {
    if (isLocked) setPick(null);
  }, [isLocked]);
  const building = parlay.legs.length > 0;
  useEffect(() => {
    if (!building) setPick(null);
  }, [building]);

  function handleSidePress(side: Side) {
    if (isLocked) {
      onOpenDetail?.(game);
      return;
    }
    if (building) {
      if (!priced) {
        onOpenDetail?.(game);
        return;
      }
      buzz.tick();
      const abbr = side === "home" ? game.homeTeam.abbreviation : game.awayTeam.abbreviation;
      const next =
        pick && pick.selection === side
          ? null
          : { side, market: "ml" as Market, selection: side as Selection, label: `${abbr} to win` };
      setPick(next);
      if (next) tourEvent("pick:selected");
      return;
    }
    // During guided tutorials (when onOpenDetail is paused), tapping a team goes straight to the bet slip.
    if (!onOpenDetail) {
      if (!priced) return;
      buzz.medium();
      onBet(game, side, "ml", side);
      return;
    }
    buzz.light();
    onOpenDetail(game, side);
  }

  function addToParlay() {
    if (!pick) return;
    const q = quoteMarket(game, pick.market, pick.selection);
    if (!q.odds) return;
    buzz.tick();
    parlay.add({
      gameId: game.id,
      market: pick.market,
      selection: pick.selection,
      label: q.label || pick.label,
      odds: q.odds,
      sport: game.sport,
      matchup: `${game.awayTeam.abbreviation} @ ${game.homeTeam.abbreviation}`,
      startsAt: game.startsAt,
    });
    setPick(null);
    tourEvent("parlay:add");
  }

  const msLeft = game.startsAt - Date.now();
  const underHour = game.status === "upcoming" && !game.disrupted && msLeft > 0 && msLeft <= 60 * 60_000;
  const hasScore = game.awayScore !== null && game.homeScore !== null;

  const ctaLabel = building
    ? "Tap a Team for Parlay"
    : game.disrupted
      ? game.disrupted === "canceled"
        ? "Game Cancelled"
        : "Game Postponed"
      : game.status === "final"
        ? "View Recap"
        : game.status === "live" || isLocked
          ? "Follow Live"
          : !priced
            ? "View Matchup"
            : "Make Your Pick";

  return (
    <PressableScale
      scaleTo={0.985}
      style={styles.outer}
      onPress={
        onOpenDetail
          ? () => {
              buzz.light();
              onOpenDetail(game);
            }
          : undefined
      }
      disabled={!onOpenDetail}
      accessibilityRole={onOpenDetail && Platform.OS !== "web" ? "button" : undefined}
      accessibilityLabel={`${game.awayTeam.name} at ${game.homeTeam.name}, ${kickoffLabel(game.startsAt)}`}
    >
      <LiquidGlass
        lite
        variant="hero"
        borderColor={
          position
            ? c.alpha(c.primary, 0.52)
            : game.status === "live" && !game.disrupted
              ? c.alpha(c.live, 0.48)
              : c.isDark
                ? c.alpha(c.primary, 0.3)
                : c.alpha(c.primary, 0.22)
        }
        borderWidth={1.25}
        contentStyle={styles.card}
      >
        {/* Subtle dual-team optical refraction matching Game of the Night */}
        <LinearGradient
          pointerEvents="none"
          colors={[
            c.alpha(game.awayTeam.color, c.isDark ? 0.22 : 0.14),
            c.alpha(c.elevated, 0),
            c.alpha(game.homeTeam.color, c.isDark ? 0.22 : 0.14),
          ]}
          start={{ x: 0, y: 0.45 }}
          end={{ x: 1, y: 0.55 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Header Row: Sport icon + league on left | Time / Status pill on right */}
        <View style={styles.head}>
          <MaterialCommunityIcons name={game.sportIcon as never} size={15} color={sportColor} />
          <Text style={[styles.kicker, { color: sportColor }]} numberOfLines={1}>
            {game.sport}
          </Text>

          {priced && game.oddsSource === "model" && game.status === "upcoming" && !game.disrupted ? (
            <View
              accessible
              accessibilityLabel="House Money model line. No sportsbook line yet."
              style={[styles.modelPill, { backgroundColor: c.alpha(c.accent, 0.14) }]}
            >
              <MaterialCommunityIcons name="chart-bell-curve-cumulative" size={11} color={c.accent} />
              <Text style={[styles.modelPillText, { color: c.accent }]}>Model Line</Text>
            </View>
          ) : null}

          {game.disrupted ? (
            <View style={[styles.whenPill, { backgroundColor: c.alpha(c.warning, 0.16), borderColor: c.alpha(c.warning, 0.42) }]}>
              <Text style={[styles.when, { color: c.warning }]}>
                {game.disrupted === "canceled" ? "Cancelled" : "Postponed"}
              </Text>
            </View>
          ) : game.status === "live" ? (
            <LivePill game={game} c={c} />
          ) : game.status === "final" ? (
            <View
              style={[
                styles.whenPill,
                {
                  backgroundColor: c.isDark ? c.alpha("#FFFFFF", 0.08) : c.alpha(c.foreground, 0.06),
                  borderColor: c.isDark ? c.alpha("#FFFFFF", 0.12) : c.alpha(c.foreground, 0.08),
                },
              ]}
            >
              <Text style={[styles.when, { color: c.mutedForeground }]}>Final</Text>
            </View>
          ) : (
            <View
              style={[
                styles.whenPill,
                {
                  backgroundColor: c.isDark ? c.alpha("#FFFFFF", 0.08) : c.alpha(c.foreground, 0.06),
                  borderColor: underHour
                    ? c.alpha(c.live, 0.5)
                    : c.isDark
                      ? c.alpha("#FFFFFF", 0.12)
                      : c.alpha(c.foreground, 0.08),
                },
              ]}
            >
              <Text style={[styles.when, { color: underHour ? c.live : c.mutedForeground }]}>
                {kickoffLabel(game.startsAt)} · {untilKickoff(game.startsAt)}
              </Text>
            </View>
          )}
        </View>

        {/* Symmetrical Matchup Row matching Game of the Night */}
        <MaybeTarget id={tid("odds")} style={styles.row}>
          <SideCol
            team={game.awayTeam}
            sport={game.sport}
            odds={priced ? formatOdds(game.awayTeam.odds, fmt) : null}
            pct={p ? formatPercent(p.away) : null}
            selected={pick?.selection === "away"}
            backed={position?.side === "away"}
            interactive
            tourId={tid("odds.away")}
            onPress={() => handleSidePress("away")}
            c={c}
          />

          <View style={styles.center}>
            {hasScore && (game.status === "live" || game.status === "final") ? (
              <Text style={[styles.score, { color: c.foreground }]}>
                {game.awayScore}–{game.homeScore}
              </Text>
            ) : (
              <Text style={[styles.at, { color: c.mutedForeground }]}>{game.neutralSite ? "VS" : "@"}</Text>
            )}
            {!priced && game.status === "upcoming" && !game.disrupted ? (
              <Text style={[styles.noLine, { color: c.subtleForeground }]}>{NO_LINE}</Text>
            ) : null}
          </View>

          <SideCol
            team={game.homeTeam}
            sport={game.sport}
            odds={priced ? formatOdds(game.homeTeam.odds, fmt) : null}
            pct={p ? formatPercent(p.home) : null}
            selected={pick?.selection === "home"}
            backed={position?.side === "home"}
            interactive
            tourId={tid("odds.home")}
            onPress={() => handleSidePress("home")}
            c={c}
          />
        </MaybeTarget>

        {/* League-mates pill (exact same style as Game of the Night) */}
        {leagueMembers && leagueMembers.length > 0 ? (
          <Pressable
            onPress={onLeaguePress ? () => onLeaguePress(game) : undefined}
            disabled={!onLeaguePress}
            accessibilityRole={onLeaguePress ? "button" : undefined}
            accessibilityLabel="See who in your league is on this game"
          >
            <LiquidGlass
              lite
              variant="pill"
              tintColor={c.alpha(c.league, c.isDark ? 0.26 : 0.16)}
              borderColor={c.alpha(c.league, c.isDark ? 0.52 : 0.32)}
              contentStyle={styles.crowd}
            >
              <MaterialCommunityIcons name="account-group" size={14} color={c.league} />
              <Text style={[styles.crowdText, { color: c.foreground }]} numberOfLines={1}>
                {leagueMembers.length === 1
                  ? `${leagueMembers[0]!.displayName} is on this`
                  : `${leagueMembers.length} league-mates on this`}
              </Text>
            </LiquidGlass>
          </Pressable>
        ) : null}

        {/* Bottom Action Bar: Parlay confirm / Live CTA / Position / Make Your Pick › */}
        {pick && !isLocked && building ? (
          <View style={[styles.parlayBox, { borderColor: c.alpha(c.primary, 0.4), backgroundColor: c.primarySoft }]}>
            <Text style={[styles.parlayText, { color: c.foreground }]} numberOfLines={1}>
              Your Pick: <Text style={{ color: c.primary }}>{pick.label}</Text>
            </Text>
            <View style={styles.parlayRow}>
              <MaybeTarget id={tid("parlay")} style={{ flex: 1.3 }}>
                <Button
                  label={parlay.has(game.id, pick.market, pick.selection) ? "On Parlay" : "Add to Parlay"}
                  icon="link-variant"
                  size="sm"
                  accessibilityHint="Adds this pick to your parlay slip"
                  onPress={addToParlay}
                />
              </MaybeTarget>
              <Button
                label="Cancel Parlay"
                icon="close"
                size="sm"
                variant="secondary"
                style={{ flex: 1 }}
                accessibilityHint="Removes every pick from your parlay slip"
                onPress={() => {
                  buzz.warning();
                  parlay.clear();
                  setPick(null);
                }}
              />
            </View>
          </View>
        ) : game.status === "live" && !game.disrupted && onLiveBet && !hideLiveCta ? (
          <>
          {position ? <PositionStrip game={game} position={position} c={c} /> : null}
          <PressableScale
            scaleTo={0.97}
            onPress={() => {
              buzz.medium();
              onLiveBet(game);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Live Flash Pick for ${game.awayTeam.abbreviation} at ${game.homeTeam.abbreviation}`}
          >
            <LiquidGlass
              lite
              variant="pill"
              tintColor={c.alpha(c.live, c.isDark ? 0.24 : 0.16)}
              borderColor={c.alpha(c.live, 0.58)}
              borderWidth={1.25}
              contentStyle={styles.cta}
            >
              <MaterialCommunityIcons name="flash" size={16} color={c.live} />
              <Text style={[styles.ctaText, { color: c.foreground }]}>Flash Pick · Who scores next?</Text>
              <MaterialCommunityIcons name="chevron-right" size={18} color={c.live} />
            </LiquidGlass>
          </PressableScale>
          </>
        ) : position ? (
          <PositionStrip game={game} position={position} c={c} />
        ) : (
          <LiquidGlass
            lite
            variant="pill"
            tintColor={c.isDark ? c.alpha(c.primary, 0.18) : c.primary}
            borderColor={c.isDark ? c.alpha(c.primary, 0.58) : c.primary}
            borderWidth={1.25}
            contentStyle={styles.cta}
          >
            <Text style={[styles.ctaText, { color: c.isDark ? c.foreground : c.primaryForeground }]}>{ctaLabel}</Text>
            {!building && !game.disrupted ? (
              <MaterialCommunityIcons name="chevron-right" size={18} color={c.isDark ? c.primary : c.primaryForeground} />
            ) : null}
          </LiquidGlass>
        )}
      </LiquidGlass>
    </PressableScale>
  );
}

export default memo(GameCard);

function SideCol({
  team,
  sport,
  odds,
  pct,
  selected,
  backed,
  interactive,
  tourId,
  onPress,
  c,
}: {
  team: TeamSide;
  sport: string;
  odds: string | null;
  pct: string | null;
  selected: boolean;
  backed: boolean;
  interactive: boolean;
  tourId?: string;
  onPress: () => void;
  c: Colors;
}) {
  const inner = (
    <View
      style={[
        styles.side,
        selected && {
          backgroundColor: c.alpha(c.primary, c.isDark ? 0.2 : 0.12),
          borderColor: c.primary,
          borderWidth: 1.25,
        },
        backed && !selected && {
          backgroundColor: c.alpha(c.primary, c.isDark ? 0.12 : 0.08),
          borderColor: c.alpha(c.primary, 0.4),
          borderWidth: 1,
        },
      ]}
    >
      <TeamCrest
        abbr={team.abbreviation}
        name={team.name}
        color={team.color}
        altColor={team.altColor}
        size={40}
        sport={sport}
      />
      <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {team.rank ? `${team.rank} ` : ""}
        {team.name}
      </Text>
      {odds ? (
        <Text style={[styles.odds, { color: c.primary }]}>
          {odds}
          <Text style={{ color: c.mutedForeground }}> · {pct}</Text>
        </Text>
      ) : null}
      {team.record ? <Text style={[styles.record, { color: c.mutedForeground }]}>{team.record}</Text> : null}
    </View>
  );

  if (interactive) {
    return (
      <MaybeTarget id={tourId} style={styles.sideWrap}>
        <PressableScale
          scaleTo={0.95}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={odds ? `${team.name}, ${odds}, ${pct} to win` : team.name}
        >
          {inner}
        </PressableScale>
      </MaybeTarget>
    );
  }

  return (
    <MaybeTarget id={tourId} style={styles.sideWrap}>
      {inner}
    </MaybeTarget>
  );
}

function LivePill({ game, c }: { game: Game; c: Colors }) {
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (reduced) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(0.25, { duration: 700, easing: REasing.inOut(REasing.quad) }),
        withTiming(1, { duration: 700, easing: REasing.inOut(REasing.quad) })
      ),
      -1
    );
    return () => cancelAnimation(pulse);
  }, [pulse, reduced]);
  const dotStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const detail = game.clock ?? game.situation ?? "IN PLAY";

  return (
    <View style={[styles.whenPill, styles.livePill, { backgroundColor: c.alpha(c.live, 0.2), borderColor: c.alpha(c.live, 0.55) }]}>
      <Reanimated.View style={[styles.liveDot, { backgroundColor: c.live }, dotStyle]} />
      <Text style={[styles.when, { color: c.live }]} numberOfLines={1}>
        LIVE · {detail}
      </Text>
    </View>
  );
}

function PositionStrip({ game, position, c }: { game: Game; position: MyPosition; c: Colors }) {
  const backed = position.side === "home" ? game.homeTeam : game.awayTeam;
  const mine = position.side === "home" ? game.homeScore : game.awayScore;
  const theirs = position.side === "home" ? game.awayScore : game.homeScore;

  const state =
    mine === null || theirs === null
      ? null
      : mine === theirs
        ? { label: "Level", color: c.push }
        : mine > theirs
          ? { label: game.status === "final" ? "Won" : "Ahead", color: c.positive }
          : { label: game.status === "final" ? "Lost" : "Behind", color: c.negative };

  return (
    <View style={[styles.position, { backgroundColor: c.primarySoft, borderColor: c.alpha(c.primary, 0.35) }]}>
      <MaterialCommunityIcons name="ticket-confirmation-outline" size={15} color={c.primary} />
      <Text style={[styles.positionText, { color: c.foreground }]} numberOfLines={1}>
        {position.stake.toLocaleString()} on {position.label ?? backed.abbreviation} →{" "}
        <Text style={{ color: c.primary, fontFamily: "Inter_700Bold" }}>{position.potentialPayout.toLocaleString()}</Text>
      </Text>
      {state ? <Text style={[styles.positionState, { color: state.color }]}>{state.label}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { marginBottom: 10 },
  card: { padding: 14, gap: 10 },

  head: { flexDirection: "row", alignItems: "center", gap: 6 },
  kicker: { flex: 1, fontSize: 12, letterSpacing: 1.4, fontFamily: "Inter_900Black" },
  whenPill: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  when: { fontSize: 12, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  livePill: { flexDirection: "row", alignItems: "center", gap: 5 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },

  row: { flexDirection: "row", alignItems: "center" },
  sideWrap: { flex: 1, minWidth: 0 },
  side: { alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 4, borderRadius: 16 },
  name: { fontSize: 14, fontFamily: "Inter_700Bold", textAlign: "center" },
  odds: { fontSize: 13, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  record: { fontSize: 12, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  modelPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
  modelPillText: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.2 },

  center: { alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 6 },
  at: { fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 1 },
  score: { fontSize: 18, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"], letterSpacing: -0.4 },
  noLine: { fontSize: 12, fontFamily: "Inter_700Bold" },

  crowd: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7 },
  crowdText: { flex: 1, fontSize: 13, fontFamily: "Inter_700Bold" },

  cta: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 12 },
  ctaText: { fontSize: 16, fontFamily: "Inter_700Bold" },

  parlayBox: { gap: 8, borderWidth: 1, borderRadius: 14, padding: 10 },
  parlayText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  parlayRow: { flexDirection: "row", gap: 8 },

  position: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  positionText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", fontVariant: ["tabular-nums"] },
  positionState: { fontSize: 12, fontFamily: "Inter_700Bold" },
});
