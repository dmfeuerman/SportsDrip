import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { haptic } from "@/lib/motion";

const COINS = 12;
const FLIGHT_MS = 900;

/**
 * "You got paid" feedback: coins pop out of the middle of the screen and fly up
 * to the top-right (where the balance lives), with a "+amount" pill and haptics.
 * Never blocks touches. Plays on mount and whenever `trigger` changes.
 */
export default function CoinBurst({ amount, trigger }: { amount: number; trigger: number | string }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  const pill = useSharedValue(0);

  const coins = useMemo(
    () =>
      Array.from({ length: COINS }, (_, i) => ({
        // Start spread around the centre, end at the top-right corner.
        sx: (Math.random() - 0.5) * 140,
        sy: (Math.random() - 0.5) * 80,
        delay: i * 45,
        size: 18 + Math.random() * 10,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trigger]
  );

  useEffect(() => {
    if (!(amount > 0)) return;
    haptic.success();
    t.value = 0;
    pill.value = 0;
    t.value = withTiming(1, { duration: reduced ? 1 : FLIGHT_MS + COINS * 45, easing: Easing.linear });
    pill.value = withSequence(
      withTiming(1, { duration: 220, easing: Easing.out(Easing.back(1.6)) }),
      withDelay(reduced ? 600 : 900, withTiming(0, { duration: 260 }))
    );
    if (reduced) return;
    // Light ticks as the coins land on the balance.
    const timers = [0, 1, 2, 3, 4].map((k) => setTimeout(() => haptic.tick(), FLIGHT_MS * 0.7 + k * 110));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pill.value,
    transform: [{ translateY: (1 - pill.value) * 16 - (1 - pill.value) * 0 }, { scale: 0.8 + pill.value * 0.2 }],
  }));

  if (!(amount > 0)) return null;
  const cx = width / 2;
  const cy = height * 0.46;
  const tx = width - 70;
  const ty = 64;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {reduced
        ? null
        : coins.map((c, i) => (
            <Coin key={`${trigger}_${i}`} t={t} total={FLIGHT_MS + COINS * 45} delay={c.delay} from={{ x: cx + c.sx, y: cy + c.sy }} to={{ x: tx, y: ty }} size={c.size} />
          ))}
      <Animated.View style={[styles.pillWrap, { top: cy - 24 }, pillStyle]}>
        <View style={styles.pill}>
          <MaterialCommunityIcons name="circle-multiple" size={18} color="#3A2600" />
          <Text style={styles.pillText}>+{amount.toLocaleString()} credits</Text>
        </View>
      </Animated.View>
    </View>
  );
}

function Coin({
  t,
  total,
  delay,
  from,
  to,
  size,
}: {
  t: SharedValue<number>;
  total: number;
  delay: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  size: number;
}) {
  const style = useAnimatedStyle(() => {
    const ms = t.value * total - delay;
    const p = Math.max(0, Math.min(1, ms / FLIGHT_MS));
    // Pop out for the first 25%, then arc to the corner.
    const pop = Math.min(1, p / 0.25);
    const fly = Math.max(0, (p - 0.25) / 0.75);
    const e = fly * fly * (3 - 2 * fly);
    const x = from.x + (to.x - from.x) * e;
    const y = from.y + (to.y - from.y) * e - Math.sin(e * Math.PI) * 60;
    const scale = (0.4 + pop * 0.6) * (1 - e * 0.55);
    return {
      opacity: p <= 0 || p >= 1 ? 0 : 1,
      transform: [{ translateX: x - size / 2 }, { translateY: y - size / 2 }, { scale }, { rotate: `${e * 540}deg` }],
    };
  });
  return (
    <Animated.View style={[styles.coin, { width: size, height: size, borderRadius: size / 2 }, style]}>
      <Text style={[styles.coinGlyph, { fontSize: size * 0.55 }]}>$</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  coin: {
    position: "absolute",
    left: 0,
    top: 0,
    backgroundColor: "#F5B82E",
    borderWidth: 2,
    borderColor: "#FFE58F",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#F5B82E",
    shadowOpacity: 0.6,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  coinGlyph: { color: "#7A4B00", fontFamily: "Inter_900Black", includeFontPadding: false },
  pillWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F5B82E",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  pillText: { color: "#3A2600", fontSize: 16, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
});
