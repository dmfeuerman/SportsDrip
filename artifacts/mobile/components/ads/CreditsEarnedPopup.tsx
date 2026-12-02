import { MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeIn, ZoomIn, useReducedMotion, useSharedValue, useAnimatedStyle, withDelay, withSpring, withTiming, Easing } from "react-native-reanimated";
import Burst from "@/components/fx/Burst";
import { Button } from "@/components/ui";
import { GlassModalSurface } from "@/components/ui/LiquidGlass";
import { useColors } from "@/hooks/useColors";
import { useOverlayTurn, OVERLAY } from "@/lib/overlayTurns";
import { haptic, SPRING } from "@/lib/motion";

export interface CreditsEarnedOptions {
  /** True when the credits came from watching a video to double a prize box reward. */
  doubled?: boolean;
}

type Payload = { amount: number; doubled: boolean };

let fire: ((payload: Payload) => void) | null = null;
/** Shows the "credits added" popup after a watched video is confirmed. */
export function showCreditsEarned(amount: number, opts?: CreditsEarnedOptions) {
  fire?.({ amount, doubled: !!opts?.doubled });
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
  return <CreditsEarned amount={payload.amount} doubled={payload.doubled} onClose={() => setPayload(null)} />;
}

function CreditsEarned({ amount, doubled, onClose }: { amount: number; doubled: boolean; onClose: () => void }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? amount : 0);
  const pop = useSharedValue(reduced ? 1 : 0);
  const spin = useSharedValue(0);
  const colors = useMemo(
    () => (doubled ? ["#A855F7", "#FACC15", "#38BDF8", "#FFFFFF"] : [c.primary, c.accent, "#FFC23D", "#FFFFFF"]),
    [doubled, c.primary, c.accent]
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

  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: 0.5 + pop.value * 0.5 }], opacity: Math.min(1, pop.value * 1.5) }));
  const coinStyle = useAnimatedStyle(() => ({ transform: [{ rotateY: `${spin.value * 360}deg` }] }));

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.scrim}>
        {Platform.OS !== "web" ? (
          <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(4, 6, 12, 0.64)" }]} />
        <Burst colors={colors} count={doubled ? 64 : 44} power={doubled ? 1.3 : 1.1} duration={1600} originY={0.42} />
        <Animated.View style={[styles.cardWrap, cardStyle]}>
          <GlassModalSurface
            id={doubled ? "credits_doubled" : "credits_earned"}
            glowColor={doubled ? "#A855F7" : c.primary}
            rimColor={doubled ? "#FACC15" : undefined}
            style={[styles.card, doubled ? styles.doubledCard : null]}
          >
            {doubled ? (
              <LinearGradient
                colors={["rgba(168, 85, 247, 0.26)", "rgba(59, 130, 246, 0.10)", "rgba(250, 204, 21, 0.14)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}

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
              <Animated.View style={[styles.coin, { backgroundColor: c.primary }, coinStyle]}>
                <MaterialCommunityIcons name="lightning-bolt" size={34} color={c.primaryForeground} />
              </Animated.View>
            )}

            <Animated.Text
              entering={FadeInDown.delay(150).duration(320)}
              style={[styles.kicker, { color: doubled ? "#FDE047" : c.primary }]}
            >
              {doubled ? "VIDEO BONUS · 2X DOUBLED" : "CREDITS ADDED"}
            </Animated.Text>
            <Text style={[styles.amount, { color: doubled ? "#FFFFFF" : c.foreground }]} accessibilityLiveRegion="polite">
              +{shown.toLocaleString("en-US")}
            </Text>
            {doubled ? (
              <View style={styles.doubledSubPill}>
                <MaterialCommunityIcons name="play-circle" size={14} color="#E9D5FF" />
                <Text style={styles.doubledSubText}>Extra credits for watching video</Text>
              </View>
            ) : null}
            <Animated.View entering={FadeIn.delay(700).duration(300)} style={{ alignSelf: "stretch", marginTop: doubled ? 6 : 0 }}>
              <Button label={doubled ? "Awesome!" : "Nice"} onPress={onClose} />
            </Animated.View>
          </GlassModalSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  cardWrap: { width: "100%", maxWidth: 340 },
  card: { padding: 24, alignItems: "center", gap: 10 },
  doubledCard: { borderColor: "rgba(192, 132, 252, 0.72)", borderWidth: 1.5 },
  coin: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  twinStage: { width: 120, height: 84, alignItems: "center", justifyContent: "center", marginBottom: 4 },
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
    fontSize: 12,
    fontFamily: "Inter_900Black",
    letterSpacing: 0.6,
  },
  kicker: { fontSize: 11, fontFamily: "Inter_900Black", letterSpacing: 1.8 },
  amount: { fontSize: 46, fontFamily: "Inter_900Black", letterSpacing: -1.5, fontVariant: ["tabular-nums"], marginBottom: 4 },
  doubledSubPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(168, 85, 247, 0.24)",
    borderWidth: 1,
    borderColor: "rgba(192, 132, 252, 0.55)",
    marginBottom: 4,
  },
  doubledSubText: {
    color: "#E9D5FF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
});
