import { MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ZoomIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Burst from "@/components/fx/Burst";
import LightBeams from "@/components/fx/LightBeams";
import PressableScale from "@/components/fx/PressableScale";
import Shimmer from "@/components/fx/Shimmer";
import { PRIZE_BOX_THEME } from "@/components/PrizeBoxArt";
import { GlassModalSurface } from "@/components/ui/LiquidGlass";
import { BOX_DISPLAY } from "@/constants/prizeTypes";
import { useColors } from "@/hooks/useColors";
import { useReduceTransparency } from "@/hooks/useReduceTransparency";
import type { BoxTier } from "@/lib/api";
import { haptic, SPRING } from "@/lib/motion";
import { OVERLAY, useOverlayTurn } from "@/lib/overlayTurns";

export interface CreditsEarnedOptions {
  /** Where these credits came from: a rewarded "+500" video or a collected prize box. */
  source?: "ad" | "box";
  /** Prize box tier (used for Liquid Glass tier theming & label when source === "box"). */
  tier?: BoxTier;
  /** Base credits rolled on the wheel before any streak or 2X video bonus. */
  baseCredits?: number;
  /** Extra credits added from a returning streak bonus. */
  streakBonus?: number;
  /** Active returning streak day count. */
  streakDays?: number;
  /** True when the credits include a 2X video double bonus. */
  doubled?: boolean;
  /** Extra credits granted by watching the 2X double video. */
  doubledBonus?: number;
}

type Payload = {
  amount: number;
  source: "ad" | "box";
  tier?: BoxTier;
  baseCredits?: number;
  streakBonus: number;
  streakDays: number;
  doubled: boolean;
  doubledBonus: number;
};

let fire: ((payload: Payload) => void) | null = null;

/** Shows the Liquid Glass "credits collected" popup after a +500 video or a prize box collection. */
export function showCreditsEarned(amount: number, opts?: CreditsEarnedOptions) {
  fire?.({
    amount,
    source: opts?.source ?? "ad",
    tier: opts?.tier,
    baseCredits: opts?.baseCredits,
    streakBonus: opts?.streakBonus ?? 0,
    streakDays: opts?.streakDays ?? 0,
    doubled: !!opts?.doubled,
    doubledBonus: opts?.doubledBonus ?? 0,
  });
}

/** Mounted once for a signed-in player (GlobalHosts). */
export default function CreditsEarnedPopup() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const myTurn = useOverlayTurn("creditsEarned", payload !== null, OVERLAY.creditsEarned);
  useEffect(() => {
    fire = (p) => setPayload(p);
    return () => {
      fire = null;
    };
  }, []);
  if (payload === null || !myTurn) return null;
  return <CreditsEarned payload={payload} onClose={() => setPayload(null)} />;
}

function CreditsEarned({ payload, onClose }: { payload: Payload; onClose: () => void }) {
  const { amount, source, tier, baseCredits, streakBonus, streakDays, doubled, doubledBonus } = payload;
  const c = useColors();
  const reduced = useReducedMotion();
  const reduceTransparency = useReduceTransparency();
  const isBox = source === "box";
  const boxTheme = isBox && tier ? PRIZE_BOX_THEME[tier] : null;
  const boxLabel = isBox && tier ? BOX_DISPLAY[tier].label : null;

  const [shown, setShown] = useState(reduced ? amount : 0);
  const pop = useSharedValue(reduced ? 1 : 0);
  const spin = useSharedValue(0);

  const glowColor = doubled ? "#A855F7" : boxTheme ? boxTheme.glow : c.primary;
  const accentColor = doubled ? "#FDE047" : boxTheme ? boxTheme.accent : c.primary;
  const rimColor = doubled ? "#FACC15" : boxTheme ? boxTheme.rim : c.alpha(c.primary, 0.85);
  const ctaBg = doubled ? "#FACC15" : boxTheme ? boxTheme.buttonBg : c.primary;
  const ctaText = doubled ? "#1E1033" : boxTheme ? boxTheme.buttonText : c.primaryForeground;

  const colors = useMemo(
    () =>
      doubled
        ? ["#A855F7", "#FACC15", "#38BDF8", "#FFFFFF"]
        : boxTheme
          ? [boxTheme.accent, boxTheme.glow, "#FDE047", "#FFFFFF"]
          : [c.primary, c.accent, "#FFC23D", "#FFFFFF"],
    [doubled, boxTheme, c.primary, c.accent]
  );

  useEffect(() => {
    haptic.celebrate(true);
    if (reduced) return;
    pop.value = withSpring(1, SPRING.bouncy);
    spin.value = withDelay(200, withTiming(4, { duration: 1100, easing: Easing.out(Easing.cubic) }));
    const start = Date.now();
    const t = setInterval(() => {
      const p = Math.min(1, (Date.now() - start - 250) / 900);
      if (p <= 0) return;
      setShown(Math.round(amount * p));
      if (p >= 1) clearInterval(t);
    }, 30);
    return () => clearInterval(t);
  }, [amount, reduced, pop, spin]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.5 + pop.value * 0.5 }],
    opacity: Math.min(1, pop.value * 1.5),
  }));
  // 2D scaleX spin avoids iOS 3D rotateY Z-clipping behind BlurView/GlassModalSurface layers.
  const coinStyle = useAnimatedStyle(() => {
    const cVal = Math.cos(spin.value * Math.PI * 2);
    const scaleX = Math.abs(cVal) < 0.04 ? (cVal < 0 ? -0.04 : 0.04) : cVal;
    return { transform: [{ scaleX }] };
  });

  const badgeText = isBox
    ? doubled
      ? `${(boxLabel ?? "PRIZE BOX").toUpperCase()} · 2X DOUBLED`
      : `${(boxLabel ?? "PRIZE BOX").toUpperCase()} COLLECTED`
    : doubled
      ? "VIDEO BONUS · 2X DOUBLED"
      : "BONUS VIDEO REWARD";

  const kickerText = isBox
    ? doubled
      ? "2X COINS COLLECTED"
      : "COINS COLLECTED"
    : doubled
      ? "VIDEO BONUS · 2X DOUBLED"
      : "CREDITS ADDED";

  const showBreakdown = isBox && (streakBonus > 0 || (doubled && doubledBonus > 0));
  const resolvedBase = baseCredits ?? Math.max(0, amount - streakBonus - (doubled ? doubledBonus : 0));

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.scrim}>
        {!reduceTransparency && Platform.OS !== "web" ? (
          <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: reduceTransparency ? "rgba(6, 10, 18, 0.80)" : "rgba(4, 6, 12, 0.58)" },
          ]}
        />
        <Burst colors={colors} count={doubled ? 64 : isBox ? 52 : 44} power={doubled ? 1.3 : 1.15} duration={1600} originY={0.42} />

        <Animated.View style={[styles.cardWrap, cardStyle]}>
          <GlassModalSurface
            id={isBox ? (doubled ? "box_doubled" : `box_${tier ?? "collected"}`) : doubled ? "credits_doubled" : "credits_earned"}
            glowColor={glowColor}
            rimColor={rimColor}
            style={[
              styles.card,
              { backgroundColor: reduceTransparency ? "#121722" : "rgba(18, 22, 32, 0.84)" },
              doubled ? styles.doubledCard : boxTheme ? { borderColor: boxTheme.pillBorder } : { borderColor: c.alpha(c.primary, 0.38) },
            ]}
          >
            <LightBeams color={glowColor} size={420} opacity={doubled ? 0.30 : 0.22} />

            {doubled ? (
              <LinearGradient
                colors={["rgba(168, 85, 247, 0.24)", "rgba(59, 130, 246, 0.10)", "rgba(250, 204, 21, 0.14)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}

            {/* Top Liquid Glass Context Badge */}
            <Animated.View
              entering={FadeInDown.delay(80).duration(280)}
              style={[
                styles.topPill,
                doubled
                  ? styles.topPillDoubled
                  : boxTheme
                    ? { backgroundColor: boxTheme.pillBg, borderColor: boxTheme.pillBorder }
                    : { backgroundColor: c.alpha(c.primary, 0.16), borderColor: c.alpha(c.primary, 0.42) },
              ]}
            >
              <MaterialCommunityIcons
                name={isBox ? "gift-open-outline" : "play-circle"}
                size={13}
                color={doubled ? "#FDE047" : boxTheme ? boxTheme.pillText : c.primary}
              />
              <Text
                style={[
                  styles.topPillText,
                  { color: doubled ? "#FDE047" : boxTheme ? boxTheme.pillText : c.primary },
                ]}
              >
                {badgeText}
              </Text>
            </Animated.View>

            {/* Spinning Liquid Glass Coin Stage */}
            {doubled ? (
              <View style={styles.twinStage}>
                <Animated.View style={[styles.twinCoinBack, coinStyle]}>
                  <MaterialCommunityIcons name="lightning-bolt" size={28} color="#1E1033" />
                </Animated.View>
                <Animated.View style={[styles.twinCoinFront, coinStyle]}>
                  <MaterialCommunityIcons name="lightning-bolt" size={32} color="#FFFFFF" />
                </Animated.View>
                <Animated.View entering={ZoomIn.delay(180).springify()} style={styles.badge2x}>
                  <Text style={styles.badge2xText}>2X</Text>
                </Animated.View>
              </View>
            ) : (
              <View style={styles.coinStage}>
                <View
                  pointerEvents="none"
                  style={[
                    styles.coinHalo,
                    { backgroundColor: glowColor, shadowColor: glowColor },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.coinOuter,
                    {
                      borderColor: rimColor,
                      shadowColor: glowColor,
                    },
                    coinStyle,
                  ]}
                >
                  <LinearGradient
                    colors={
                      boxTheme
                        ? [boxTheme.accent, boxTheme.buttonBg, boxTheme.glow]
                        : [c.primary, c.accent]
                    }
                    start={{ x: 0.1, y: 0 }}
                    end={{ x: 0.9, y: 1 }}
                    style={styles.coinInner}
                  >
                    <MaterialCommunityIcons
                      name="lightning-bolt"
                      size={36}
                      color={boxTheme ? boxTheme.buttonText : c.primaryForeground}
                    />
                  </LinearGradient>
                </Animated.View>
              </View>
            )}

            {/* Inner Frosted Glass Amount Well */}
            <View
              style={[
                styles.amountWell,
                {
                  backgroundColor: doubled ? "rgba(168, 85, 247, 0.14)" : "rgba(255, 255, 255, 0.06)",
                  borderColor: doubled
                    ? "rgba(192, 132, 252, 0.55)"
                    : boxTheme
                      ? boxTheme.pillBorder
                      : c.alpha(c.primary, 0.30),
                },
              ]}
            >
              <Animated.Text
                entering={FadeInDown.delay(140).duration(300)}
                style={[styles.kicker, { color: accentColor }]}
              >
                {kickerText}
              </Animated.Text>

              <View style={styles.amountRow}>
                <MaterialCommunityIcons name="lightning-bolt" size={30} color={accentColor} />
                <Text style={styles.amount} accessibilityLiveRegion="polite">
                  +{shown.toLocaleString("en-US")}
                </Text>
              </View>

              {showBreakdown ? (
                <View style={styles.breakdownRow}>
                  <Text style={styles.breakdownBase}>{resolvedBase.toLocaleString()} box</Text>
                  {streakBonus > 0 ? (
                    <>
                      <Text style={styles.breakdownPlus}>+</Text>
                      <View style={styles.streakPill}>
                        <MaterialCommunityIcons name="fire" size={13} color="#FF8A3D" />
                        <Text style={styles.streakPillText}>
                          +{streakBonus.toLocaleString()} streak{streakDays > 0 ? ` (${streakDays}d)` : ""}
                        </Text>
                      </View>
                    </>
                  ) : null}
                  {doubled && doubledBonus > 0 ? (
                    <>
                      <Text style={styles.breakdownPlus}>+</Text>
                      <View style={styles.doubledSubPill}>
                        <MaterialCommunityIcons name="play-circle" size={13} color="#E9D5FF" />
                        <Text style={styles.doubledSubText}>+{doubledBonus.toLocaleString()} 2X video</Text>
                      </View>
                    </>
                  ) : null}
                </View>
              ) : doubled ? (
                <View style={styles.doubledSubPill}>
                  <MaterialCommunityIcons name="play-circle" size={14} color="#E9D5FF" />
                  <Text style={styles.doubledSubText}>Extra credits for watching video</Text>
                </View>
              ) : null}

              <Text style={styles.balanceNote}>Added to your balance</Text>
            </View>

            {/* Shimmering Liquid Glass CTA */}
            <Animated.View entering={FadeIn.delay(650).duration(300)} style={styles.ctaWrap}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={doubled ? "Awesome" : "Nice"}
                scaleTo={0.96}
                onPress={() => {
                  haptic.tick();
                  onClose();
                }}
                style={[styles.ctaBtn, { backgroundColor: ctaBg }]}
              >
                <Shimmer intensity={0.40} every={1800} />
                <Text style={[styles.ctaBtnText, { color: ctaText }]}>{doubled ? "Awesome!" : "Nice"}</Text>
              </PressableScale>
            </Animated.View>
          </GlassModalSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  cardWrap: { width: "100%", maxWidth: 348 },
  card: { padding: 22, alignItems: "center", gap: 14 },
  doubledCard: { borderColor: "rgba(192, 132, 252, 0.72)", borderWidth: 1.5 },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  topPillDoubled: {
    backgroundColor: "rgba(168, 85, 247, 0.24)",
    borderColor: "rgba(250, 204, 21, 0.55)",
  },
  topPillText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.1,
  },
  coinStage: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  coinHalo: {
    position: "absolute",
    width: 82,
    height: 82,
    borderRadius: 41,
    opacity: 0.28,
    shadowOpacity: 0.7,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
  },
  coinOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    padding: 3,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
  },
  coinInner: {
    flex: 1,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  twinStage: { width: 124, height: 86, alignItems: "center", justifyContent: "center", zIndex: 2 },
  twinCoinBack: {
    position: "absolute",
    left: 16,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#FACC15",
    borderWidth: 2,
    borderColor: "#FEF08A",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#FACC15",
    shadowOpacity: 0.55,
    shadowRadius: 14,
  },
  twinCoinFront: {
    position: "absolute",
    right: 16,
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#A855F7",
    borderWidth: 2,
    borderColor: "#E9D5FF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#A855F7",
    shadowOpacity: 0.65,
    shadowRadius: 16,
  },
  badge2x: {
    position: "absolute",
    bottom: 0,
    backgroundColor: "#FACC15",
    borderWidth: 2,
    borderColor: "#1E1033",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  badge2xText: {
    color: "#1E1033",
    fontSize: 13,
    fontFamily: "Inter_900Black",
    letterSpacing: 0.6,
  },
  amountWell: {
    alignSelf: "stretch",
    alignItems: "center",
    gap: 6,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
  },
  kicker: { fontSize: 12, fontFamily: "Inter_900Black", letterSpacing: 1.6 },
  amountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  amount: {
    color: "#FFFFFF",
    fontSize: 44,
    fontFamily: "Inter_900Black",
    letterSpacing: -1.5,
    fontVariant: ["tabular-nums"],
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  breakdownBase: {
    color: "rgba(226, 232, 240, 0.78)",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  breakdownPlus: {
    color: "rgba(226, 232, 240, 0.72)",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  streakPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255, 122, 26, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(255, 138, 61, 0.50)",
  },
  streakPillText: {
    color: "#FFB26B",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  doubledSubPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(168, 85, 247, 0.24)",
    borderWidth: 1,
    borderColor: "rgba(192, 132, 252, 0.60)",
  },
  doubledSubText: {
    color: "#E9D5FF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  balanceNote: {
    color: "rgba(226, 232, 240, 0.68)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  ctaWrap: {
    alignSelf: "stretch",
    marginTop: 2,
  },
  ctaBtn: {
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  ctaBtnText: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
});
