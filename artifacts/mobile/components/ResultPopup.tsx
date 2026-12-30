import { MaterialCommunityIcons } from "@expo/vector-icons";
import { maybeAskForReview } from "@/lib/reviewPrompt";
import { BlurView } from "expo-blur";
import { EXPERIMENTS, useExperiment } from "@/lib/experiments";
import { liveActivitySupported } from "@/modules/live-activity";
import { celebrate } from "@/lib/celebrate";
import { router } from "expo-router";
import React, { useEffect, useId, useRef, useState } from "react";
import { AccessibilityInfo, Modal, Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from "react-native-svg";
import { Pressable } from "@/components/fx/Tap";
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import AvatarDisplay from "@/components/AvatarDisplay";
import TeamCrest from "@/components/TeamCrest";
import { untilKickoff } from "@/lib/odds";
import Burst from "@/components/fx/Burst";
import ResultRecap from "@/components/ResultRecap";
import { ActionChip, Amount, Button, Pill } from "@/components/ui";
import { GlassModalSurface } from "@/components/ui/LiquidGlass";
import { useAds } from "@/context/AdsContext";
import { useApp } from "@/context/AppContext";
import { useLeague } from "@/context/LeagueContext";
import { useCatalog } from "@/hooks/useCatalog";
import { useNotifications, type AppNotification } from "@/context/NotificationContext";
import { useColors } from "@/hooks/useColors";
import { bootElapsed } from "@/lib/bootGate";
import { trace } from "@/lib/devtrace";
import { OVERLAY, useOverlayTurn } from "@/lib/overlayTurns";
import { haptic, REWARD_RARITY } from "@/lib/motion";
import { useShake } from "@/hooks/useMotion";
import { useGames } from "@/hooks/useGames";
import { shareViewOrText } from "@/lib/shareCard";
import { useModalClose } from "@/lib/modalClose";

/**
 * Win / loss popups ("Luminous Spotlight + Stamped Perforated Sportsbook Ticket").
 *
 * One at a time, from the server-written notification queue. Nothing here decides
 * an outcome: the popup only exists because a settlement committed.
 */
export default function ResultPopupHost() {
  const { popup, waiting, dismissPopup, dismissAllPopups, recap, dismissRecap } = useNotifications();
  const { breakpoint } = useAds();
  // Brief settle delay after the launch loading screen hides so the modal doesn't
  // fight the first frame, clamped so won bets always appear well within 30s of load.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (armed) return;
    const delay = Math.max(0, Math.min(1_500, 24_000 - bootElapsed()));
    if (delay === 0) {
      setArmed(true);
      return;
    }
    const t = setTimeout(() => setArmed(true), delay);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    if (armed && popup) trace("popup", `showing ${popup.type} (${waiting} more waiting)`);
  }, [armed, popup?.id, waiting]);
  // Every result (and the recap) goes through one at a time, then hands over to level-ups etc.
  const myTurn = useOverlayTurn("results", armed && (recap.length > 0 || !!popup), OVERLAY.results);
  // Between two results, a beat so the next Modal doesn't present while the last is still closing.
  const [gapFor, setGapFor] = useState<string | null>(null);
  const shownId = recap.length ? "recap" : popup?.id ?? null;
  const [lastShown, setLastShown] = useState<string | null>(null);
  useEffect(() => {
    if (!shownId || shownId === lastShown) return;
    if (lastShown === null) {
      setLastShown(shownId);
      return;
    }
    setGapFor(shownId);
    const t = setTimeout(() => {
      setGapFor(null);
      setLastShown(shownId);
    }, 400);
    return () => clearTimeout(t);
  }, [shownId, lastShown]);
  if (!armed || !myTurn || (gapFor && gapFor === shownId)) return null;
  // Bets that settled while the app was closed: one recap first, then anything newer one by one.
  if (recap.length) {
    return (
      <ResultRecap
        items={recap}
        onDismiss={() => {
          dismissRecap();
          if (!popup) breakpoint("results_seen");
        }}
      />
    );
  }
  if (!popup) return null;
  return (
    <ResultPopup
      key={popup.id}
      n={popup}
      waiting={waiting}
      onDismiss={() => {
        dismissPopup();
        // Only once the last result is gone — never between two of them.
        if (waiting === 0) breakpoint("results_seen");
      }}
      onDismissAll={() => {
        dismissAllPopups();
        breakpoint("results_seen");
      }}
    />
  );
}

function useCountUp(target: number, ms = 650) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const start = Date.now();
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setV(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function ResultPopup({
  n,
  waiting,
  onDismiss: dismissNow,
  onDismissAll: dismissAllNow,
}: {
  n: AppNotification;
  waiting: number;
  onDismiss: () => void;
  onDismissAll: () => void;
}) {
  // Hide the Modal, let iOS finish dismissing it, then unmount / navigate (lib/modalClose.ts).
  const { visible, close, onModalDismiss } = useModalClose();
  const onDismiss = (then?: () => void) =>
    close(() => {
      dismissNow();
      then?.();
      // A good moment for the store review prompt (gated, rare).
      if (won) void maybeAskForReview();
    });
  const onDismissAll = (then?: () => void) =>
    close(() => {
      dismissAllNow();
      then?.();
    });
  const c = useColors();
  const insets = useSafeAreaInsets();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const cardRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const won = n.type === "bet_won" || n.type === "challenge_won" || n.type === "league_payout";
  const lost = n.type === "bet_lost" || n.type === "challenge_lost";
  // A head-to-head: the pot came from (or went to) a friend.
  const friend = n.type.startsWith("challenge_") ? n.data?.friendName ?? "your friend" : null;
  const bet = n.bet;
  const profit = bet ? bet.payout - bet.stake : n.delta;
  const big = won && bet ? bet.payout >= bet.stake * 3 || profit >= 1000 : n.type === "league_payout";
  const shown = useCountUp(Math.abs(won && bet ? profit : n.delta));
  const fired = useRef(false);
  const { style: shakeStyle, shake } = useShake();
  const { profile } = useApp();
  // Widget promo after a win (widget_promo_v1, read D30 by intent-to-treat), iOS dev builds only.
  const widgetArm = useExperiment(EXPERIMENTS.widgetPromo, profile?.uid);
  const widgetPromo = widgetArm === "treatment" && liveActivitySupported();
  const { byId } = useCatalog();
  // Keep the session going: this team's next game, else the next game on the board.
  const { games } = useGames();
  const nextUp = (() => {
    if (!bet) return null;
    const t = Date.now();
    const open = games.filter((g) => g.status === "upcoming" && g.startsAt > t && g.id !== bet.gameId).sort((a, b) => a.startsAt - b.startsAt);
    const same = open.find((g) => (!bet.sport || g.sport === bet.sport) && (g.homeTeam.abbreviation === bet.teamAbbr || g.awayTeam.abbreviation === bet.teamAbbr));
    const g = same ?? open[0];
    return g ? { game: g, sameTeam: !!same } : null;
  })();
  // Mount the 3D stage once the modal is up, not in the same frame as it.
  const [stageOn, setStageOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setStageOn(true), 350);
    return () => clearTimeout(t);
  }, []);

  // Stamp slam animation over the perforated divider.
  const stamp = useSharedValue(0);
  useEffect(() => {
    if (!bet) return;
    stamp.value = withDelay(240, withSpring(1, { damping: 12, stiffness: 220, mass: 0.75 }));
  }, [bet, stamp]);
  const stampStyle = useAnimatedStyle(() => ({
    opacity: stamp.value > 0.02 ? 1 : 0,
    transform: [{ scale: 1.9 - 0.9 * stamp.value }, { rotate: "-11deg" }],
  }));

  const accent = won ? c.positive : lost ? "#EF5B5B" : c.accent;
  const soft = won ? c.positiveSoft : lost ? "rgba(239, 91, 91, 0.16)" : c.alpha(c.accent, 0.14);
  const currency = n.wallet === "league" ? "league" : "credits";

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    if (won) haptic.celebrate(big);
    else if (lost) haptic.thud();
    else haptic.success();
    AccessibilityInfo.announceForAccessibility(`${n.title}. ${n.body}`);
  }, [won, lost, big, n.title, n.body]);

  // A jolt for a loss, a rattle for a big win, once the card has landed.
  useEffect(() => {
    if (!lost && !big) return;
    const t = setTimeout(() => shake(big ? 1.6 : 1), 380);
    return () => clearTimeout(t);
  }, [lost, big, shake]);

  const fx = celebrate("bet_win", { big });

  // Scoreboard readout for bet results (shows picked team first vs opponent).
  const hasFinalScore = bet && bet.finalHomeScore !== null && bet.finalAwayScore !== null;
  const myScore = hasFinalScore ? (bet.side === "away" ? bet.finalAwayScore : bet.finalHomeScore) : null;
  const oppScore = hasFinalScore ? (bet.side === "away" ? bet.finalHomeScore : bet.finalAwayScore) : null;
  const stampLabel = won ? (big ? "BIG WIN" : "CASHED") : lost ? "MISSED" : "PUSH";
  const pickSummary = bet ? `${bet.label ?? `${bet.teamName} to win`} · ${bet.odds.toFixed(2)}x` : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => onDismiss()} onDismiss={onModalDismiss} statusBarTranslucent>
      {/* No exiting layout animation: one inside a closing Modal can leave a ghost layer that blocks touches. */}
      <Animated.View
        entering={FadeIn.duration(160)}
        style={[
          styles.scrim,
          {
            paddingTop: Math.max(20, insets.top + 12),
            paddingBottom: Math.max(20, insets.bottom + 12),
          },
        ]}
      >
        {Platform.OS !== "web" ? (
          <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(4, 6, 12, 0.68)" }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onDismiss()} accessibilityLabel="Dismiss" />
        {/* Confetti for a win — gold for a big one. */}
        {won && fx.burst ? (
          <Burst
            colors={big ? REWARD_RARITY.epic.confetti : [c.positive, "#FFFFFF", c.accent, c.positive]}
            count={fx.burst.count}
            power={fx.burst.power}
            duration={fx.burst.duration}
            originY={0.42}
          />
        ) : null}

        <Animated.View style={[styles.shell, shakeStyle]}>
          <View ref={cardRef} collapsable={false} style={{ width: "100%", alignItems: "center" }}>
            <Animated.View
              entering={ZoomIn.springify().damping(14).stiffness(160)}
              accessibilityViewIsModal
              style={{ width: "100%", maxWidth: 368 }}
            >
              <GlassModalSurface
                id={`result_${n.id}`}
                glowColor={accent}
                rimColor={c.alpha(accent, big ? 0.85 : 0.45)}
                style={[
                  styles.card,
                  {
                    borderColor: c.isDark ? "rgba(255, 255, 255, 0.18)" : c.alpha(accent, 0.35),
                  },
                ]}
              >
                {/* Open Luminous Spotlight Stage (no boxy rectangle) */}
                {won || lost ? (
                  <View style={styles.spotlightStage}>
                    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill} pointerEvents="none">
                      <Defs>
                        <RadialGradient id={`rp_glow_${uid}`} cx="50%" cy="46%" rx="54%" ry="56%">
                          <Stop offset="0%" stopColor={accent} stopOpacity={lost ? "0.42" : "0.38"} />
                          <Stop offset="55%" stopColor={accent} stopOpacity={lost ? "0.14" : "0.12"} />
                          <Stop offset="100%" stopColor={accent} stopOpacity="0" />
                        </RadialGradient>
                      </Defs>
                      <Rect width="100" height="100" fill={`url(#rp_glow_${uid})`} />
                      <Ellipse cx="50" cy="92" rx="30" ry="5" fill="#000000" opacity="0.35" />
                    </Svg>

                    {stageOn && won ? (
                      <AvatarDisplay
                        avatar={profile?.avatar}
                        equipped={profile?.equipped}
                        catalog={byId}
                        size="lg"
                        interactive={false}
                        focus="dance"
                        move={{ id: "cheer", n: 1 }}
                      />
                    ) : stageOn ? (
                      <ReactionStill won={won}>
                        <AvatarDisplay avatar={profile?.avatar} equipped={profile?.equipped} catalog={byId} size="hero" interactive={false} />
                      </ReactionStill>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.nonBetIconWrap}>
                    <View style={[styles.iconRing, { backgroundColor: soft, borderColor: c.alpha(accent, 0.5) }]}>
                      <MaterialCommunityIcons name={n.type === "league_ended" ? "flag-checkered" : "bell-ring-outline"} size={34} color={accent} />
                    </View>
                  </View>
                )}

                {/* Context Pills (only when League or H2H Friend applies) */}
                {n.leagueName || friend ? (
                  <View style={styles.pills}>
                    {n.leagueName ? <Pill label={n.leagueName} tone="league" icon="shield-star" /> : null}
                    {friend ? <Pill label={`vs ${friend}`} tone="accent" icon="sword-cross" /> : null}
                  </View>
                ) : null}

                {/* Bold Headline */}
                <View style={styles.headBlock}>
                  <Text style={[styles.title, { color: c.foreground }]} accessibilityRole="header">
                    {n.title}
                  </Text>
                  {!bet ? <Text style={[styles.score, { color: c.mutedForeground }]}>{n.body}</Text> : null}
                </View>

                {/* Bet Ticket Section: Scoreboard Pill + Pick + Perforated Tear Line with Tilted Stamp + Unified 3-Col Receipt */}
                {bet ? (
                  <>
                    {/* Mini Scoreboard Pill */}
                    <View
                      style={[
                        styles.scoreboardPill,
                        {
                          backgroundColor: c.isDark ? "rgba(255, 255, 255, 0.07)" : c.secondary,
                          borderColor: c.isDark ? "rgba(255, 255, 255, 0.14)" : c.border,
                        },
                      ]}
                    >
                      <TeamCrest abbr={bet.teamAbbr} name={bet.teamName} color={bet.teamColor} size={22} sport={bet.sport ?? undefined} />
                      <Text style={[styles.scoreboardText, { color: c.foreground }]} numberOfLines={1}>
                        {bet.teamAbbr}
                        {hasFinalScore ? (
                          <Text style={{ color: c.mutedForeground }}>
                            {"  "}
                            <Text style={{ color: c.foreground, fontFamily: "Inter_900Black" }}>{myScore}</Text>
                            {" — "}
                            <Text style={{ color: c.foreground, fontFamily: "Inter_900Black" }}>{oppScore}</Text>
                            {"  "}
                          </Text>
                        ) : (
                          <Text style={{ color: c.mutedForeground }}> vs </Text>
                        )}
                        <Text style={{ color: c.mutedForeground }}>{bet.opponentAbbr}</Text>
                        {hasFinalScore ? <Text style={{ color: c.mutedForeground }}> · FINAL</Text> : null}
                      </Text>
                    </View>

                    {/* Pick & Odds Line */}
                    <Text style={[styles.pickLine, { color: c.foreground }]} numberOfLines={1}>
                      {pickSummary}
                    </Text>

                    {/* Perforated Ticket Tear Line with Side Notches + Tilted Stamp */}
                    <View style={styles.tearSection}>
                      <View style={[styles.notch, styles.notchLeft, { borderColor: c.isDark ? "rgba(255,255,255,0.16)" : c.border }]} />
                      <View style={[styles.tearLine, { borderColor: c.isDark ? "rgba(255,255,255,0.20)" : c.border }]} />
                      <View style={[styles.notch, styles.notchRight, { borderColor: c.isDark ? "rgba(255,255,255,0.16)" : c.border }]} />

                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.stampBadge,
                          {
                            borderColor: accent,
                            backgroundColor: won ? "rgba(16, 185, 129, 0.16)" : lost ? "rgba(239, 91, 91, 0.15)" : "rgba(245, 197, 66, 0.14)",
                          },
                          stampStyle,
                        ]}
                      >
                        <Text style={[styles.stampText, { color: accent }]}>{stampLabel}</Text>
                      </Animated.View>
                    </View>

                    {/* Unified 3-Column Glass Receipt (Stake · Lost/Profit · Balance) */}
                    <View
                      style={[
                        styles.receiptBox,
                        {
                          backgroundColor: c.isDark ? "rgba(255, 255, 255, 0.06)" : c.secondary,
                          borderColor: c.isDark ? "rgba(255, 255, 255, 0.13)" : c.border,
                        },
                      ]}
                    >
                      <View style={styles.receiptCol}>
                        <Text style={[styles.receiptLabel, { color: c.mutedForeground }]}>{friend ? "Pot" : "Stake"}</Text>
                        <Text style={[styles.receiptVal, { color: c.foreground }]} numberOfLines={1}>
                          {(friend ? bet.payout : bet.stake).toLocaleString()}
                        </Text>
                      </View>

                      <View style={[styles.receiptDot, { backgroundColor: c.isDark ? "rgba(255,255,255,0.22)" : c.border }]} />

                      <View style={styles.receiptCol}>
                        <Text style={[styles.receiptLabel, { color: c.mutedForeground }]}>
                          {won ? "Profit" : lost ? "Lost" : "Returned"}
                        </Text>
                        <Text
                          style={[
                            styles.receiptVal,
                            { color: won ? c.positive : lost ? "#EF5B5B" : c.foreground },
                          ]}
                          numberOfLines={1}
                        >
                          {won ? `+${shown.toLocaleString()}` : lost ? `−${shown.toLocaleString()}` : shown.toLocaleString()}
                        </Text>
                      </View>

                      {n.balanceAfter !== null ? (
                        <>
                          <View style={[styles.receiptDot, { backgroundColor: c.isDark ? "rgba(255,255,255,0.22)" : c.border }]} />
                          <View style={[styles.receiptCol, { flex: 1.35 }]}>
                            <Text style={[styles.receiptLabel, { color: c.mutedForeground }]}>Balance</Text>
                            <Amount value={n.balanceAfter} currency={currency} size="sm" />
                          </View>
                        </>
                      ) : null}
                    </View>
                  </>
                ) : (
                  /* Non-bet notifications (league payouts, updates) */
                  <>
                    <View style={[styles.hero, { backgroundColor: soft }]}>
                      <Text style={[styles.heroLabel, { color: accent }]}>{won ? "PRIZE" : "AMOUNT"}</Text>
                      <Amount
                        value={won ? shown : lost ? -shown : shown}
                        currency={currency}
                        size="xl"
                        signed
                        tone={won ? "positive" : lost ? "negative" : "neutral"}
                      />
                    </View>
                    {n.balanceAfter !== null ? (
                      <View style={[styles.balance, { borderTopColor: c.border }]}>
                        <Text style={[styles.receiptLabel, { color: c.mutedForeground }]}>
                          {currency === "league" ? `${n.leagueName ?? "League"} balance` : "New balance"}
                        </Text>
                        <Amount value={n.balanceAfter} currency={currency} />
                      </View>
                    ) : null}
                  </>
                )}

                {/* What this did to your place in the league */}
                {n.data?.moment ? (
                  <View style={[styles.nextPill, { backgroundColor: c.alpha(c.league, 0.14), borderColor: c.alpha(c.league, 0.45) }]}>
                    <MaterialCommunityIcons name="podium" size={16} color={c.league} />
                    <Text style={[styles.nextPillText, { color: c.foreground, flex: 1 }]} numberOfLines={3}>
                      {n.data.moment}
                    </Text>
                  </View>
                ) : null}

                {/* Subtle Next Game Glass Pill */}
                {nextUp ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Next: ${nextUp.game.awayTeam.abbreviation} at ${nextUp.game.homeTeam.abbreviation}, ${untilKickoff(nextUp.game.startsAt)}`}
                    onPress={() => onDismissAll(() => router.navigate({ pathname: "/(tabs)", params: { game: nextUp.game.id } }))}
                    style={({ pressed }) => [
                      styles.nextPill,
                      {
                        backgroundColor: c.isDark ? "rgba(255, 255, 255, 0.06)" : c.secondary,
                        borderColor: c.isDark ? "rgba(255, 255, 255, 0.14)" : c.border,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={nextUp.sameTeam ? "calendar-refresh-outline" : "calendar-clock-outline"}
                      size={16}
                      color={c.mutedForeground}
                    />
                    <Text style={[styles.nextPillText, { color: c.mutedForeground }]} numberOfLines={1}>
                      Next:{" "}
                      <Text style={{ color: c.foreground, fontFamily: "Inter_700Bold" }}>
                        {nextUp.game.awayTeam.abbreviation} @ {nextUp.game.homeTeam.abbreviation}
                      </Text>{" "}
                      ({untilKickoff(nextUp.game.startsAt).replace(/^in\s+/i, "")})
                    </Text>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={c.mutedForeground} />
                  </Pressable>
                ) : null}

                {/* Split Footer Actions */}
                <View style={styles.actions}>
                  {won ? (
                    <Button
                      label="Share"
                      icon="share-variant"
                      variant="secondary"
                      style={{ flex: 0.9 }}
                      onPress={() => {
                        void shareViewOrText({
                          viewRef: cardRef,
                          kind: "result_popup",
                          id: n.id,
                          message: `${n.title} — ${n.body} on House Money`,
                        });
                      }}
                    />
                  ) : null}
                  {bet && !won ? (
                    <Button
                      label={friend ? "Challenges" : "My Bets"}
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() =>
                        onDismiss(() => {
                          if (friend) router.push({ pathname: "/challenges", params: { tab: "history" } });
                          else router.push(n.leagueId ? { pathname: "/league/[id]", params: { id: n.leagueId, tab: "bets" } } : "/bets");
                        })
                      }
                    />
                  ) : null}
                  <Button label={won ? "Collect" : "Got It"} style={{ flex: 1 }} onPress={() => onDismiss()} haptic={false} shimmer={won} />
                </View>

                {bet && (won || lost) ? <SocialFollowUp n={n} won={won} friend={friend} onDismiss={onDismiss} /> : null}

                {won && widgetPromo ? (
                  <Text style={[styles.widgetPromo, { color: c.mutedForeground }]}>
                    Tip: add the House Money widget to your Home Screen to see your week at a glance.
                  </Text>
                ) : null}

                {waiting > 0 ? (
                  <View style={styles.more}>
                    <Text style={[styles.moreText, { color: c.mutedForeground }]}>
                      {waiting} more result{waiting > 1 ? "s" : ""}
                    </Text>
                    <ActionChip label="Skip All" chevron={false} onPress={() => onDismissAll()} />
                  </View>
                ) : null}
              </GlassModalSurface>
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

/**
 * The peak goes to the group: rub a win in league chat, run a lost H2H back,
 * or share the bad beat. One tap each, never a nag.
 */
function SocialFollowUp({ n, won, friend, onDismiss }: { n: AppNotification; won: boolean; friend: string | null; onDismiss: (then?: () => void) => void }) {
  const { sendMessage } = useLeague();
  const [posted, setPosted] = useState(false);
  const bet = n.bet!;
  const friendUid = n.data?.friendUid;
  const chips: React.ReactNode[] = [];
  if (n.leagueId && !posted) {
    chips.push(
      <ActionChip
        key="post"
        label={won ? "Rub it in" : "Post bad beat"}
        icon={won ? "bullhorn-outline" : "emoticon-cry-outline"}
        chevron={false}
        onPress={() => {
          sendMessage(
            n.leagueId!,
            won
              ? `💰 Cashed ${bet.teamName} at ${bet.odds.toFixed(2)}x (+${(bet.payout - bet.stake).toLocaleString()}). Next.`
              : `💀 Bad beat: ${bet.teamName} ${bet.finalHomeScore ?? ""}${bet.finalHomeScore !== null ? "–" : ""}${bet.finalAwayScore ?? ""}. I'll be back.`
          );
          haptic.success();
          setPosted(true);
        }}
      />
    );
  }
  if (!won && friend && friendUid) {
    chips.push(
      <ActionChip
        key="back"
        label={`Challenge ${friend} back`}
        icon="sword-cross"
        chevron={false}
        onPress={() => onDismiss(() => router.navigate({ pathname: "/(tabs)/games", params: { challenge: friendUid, challengeName: friend } }))}
      />
    );
  }
  if (!chips.length) return null;
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 10 }}>{chips}</View>;
}

/** Win: the character hops; loss: it sags and sways. Pure 2D, no GL. */
function ReactionStill({ won, children }: { won: boolean; children: React.ReactNode }) {
  const y = useSharedValue(0);
  const r = useSharedValue(0);
  const s = useSharedValue(0.92);
  useEffect(() => {
    s.value = withSpring(1, { damping: 10, stiffness: 160 });
    if (won) {
      y.value = withRepeat(withSequence(withTiming(-14, { duration: 220, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 260, easing: Easing.in(Easing.quad) })), 3);
    } else {
      y.value = withTiming(6, { duration: 500 });
      r.value = withRepeat(withSequence(withTiming(-3, { duration: 450 }), withTiming(3, { duration: 450 })), 2, true);
    }
  }, [won, y, r, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: `${r.value}deg` }, { scale: s.value }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  shell: { width: "100%", maxWidth: 368, alignItems: "center" },
  card: {
    width: "100%",
    paddingBottom: 18,
  },
  spotlightStage: {
    height: 188,
    width: "100%",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  nonBetIconWrap: {
    alignItems: "center",
    paddingTop: 22,
    paddingBottom: 6,
  },
  iconRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  pills: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
    justifyContent: "center",
    marginTop: 6,
    paddingHorizontal: 18,
  },
  headBlock: {
    alignItems: "center",
    paddingHorizontal: 20,
    marginTop: 6,
    gap: 4,
  },
  title: {
    fontSize: 24,
    lineHeight: 28,
    fontFamily: "Inter_900Black",
    textAlign: "center",
    letterSpacing: -0.6,
  },
  score: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  scoreboardPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginHorizontal: 20,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  scoreboardText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
    letterSpacing: 0.2,
  },
  pickLine: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    marginTop: 12,
    paddingHorizontal: 20,
    fontVariant: ["tabular-nums"],
  },
  tearSection: {
    height: 64,
    marginTop: 4,
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
  },
  tearLine: {
    position: "absolute",
    left: 16,
    right: 16,
    borderTopWidth: 1.5,
    borderStyle: "dashed",
  },
  notch: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(4, 6, 12, 0.85)",
    borderWidth: 1,
  },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  stampBadge: {
    paddingHorizontal: 22,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 2.5,
  },
  stampText: {
    fontSize: 24,
    fontFamily: "Inter_900Black",
    letterSpacing: 2.4,
  },
  receiptBox: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 18,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  receiptCol: {
    flex: 1,
    alignItems: "center",
    gap: 3,
  },
  receiptLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  receiptVal: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  receiptDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginHorizontal: 4,
  },
  hero: {
    marginHorizontal: 18,
    marginTop: 14,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    gap: 2,
  },
  heroLabel: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.2,
  },
  balance: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginHorizontal: 20,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  nextPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 18,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  nextPillText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    marginTop: 12,
  },
  widgetPromo: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
    marginTop: 8,
    paddingHorizontal: 18,
  },
  more: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
  },
  moreText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
});
