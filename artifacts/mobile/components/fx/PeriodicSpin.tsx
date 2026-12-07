import React, { useEffect } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

function randomBetween(min: number, max: number) {
  return min + Math.floor(Math.random() * Math.max(1, max - min + 1));
}

/**
 * Periodically alternates between a 360° spin and a playful scale bounce (grow then shrink)
 * on a randomized interval so multiple icons drift naturally instead of moving in lockstep.
 * Respects Reduce Motion and pauses cleanly when `active` is false.
 */
export default function PeriodicSpin({
  active = true,
  delay = 1200,
  minEvery = 6000,
  maxEvery = 10_000,
  duration = 700,
  popScale = 1.14,
  bounceScale = 1.28,
  style,
  children,
}: {
  active?: boolean;
  /** Delay before the first animation, ms. */
  delay?: number;
  /** Minimum pause between subsequent animations, ms. */
  minEvery?: number;
  /** Maximum pause between subsequent animations, ms. */
  maxEvery?: number;
  /** Duration of one spin or bounce cycle, ms. */
  duration?: number;
  /** Peak scale during a spin. */
  popScale?: number;
  /** Peak scale during a bounce (grow then shrink). */
  bounceScale?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const rot = useSharedValue(0);
  const pop = useSharedValue(1);

  useEffect(() => {
    if (!active || reduced) {
      cancelAnimation(rot);
      cancelAnimation(pop);
      rot.value = 0;
      pop.value = 1;
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let nextIsSpin = Math.random() < 0.5;
    const half = Math.round(duration / 2);

    const playOnce = () => {
      if (nextIsSpin) {
        rot.value = withSequence(
          withTiming(360, { duration, easing: Easing.inOut(Easing.cubic) }),
          withTiming(0, { duration: 0 })
        );
        pop.value = withSequence(
          withTiming(popScale, { duration: half, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: duration - half, easing: Easing.in(Easing.quad) })
        );
      } else {
        const up = Math.round(duration * 0.32);
        const down = Math.round(duration * 0.28);
        const rebound = Math.round(duration * 0.2);
        const settle = duration - up - down - rebound;
        pop.value = withSequence(
          withTiming(bounceScale, { duration: up, easing: Easing.out(Easing.cubic) }),
          withTiming(0.92, { duration: down, easing: Easing.inOut(Easing.quad) }),
          withTiming(1.08, { duration: rebound, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: settle, easing: Easing.inOut(Easing.quad) })
        );
      }
      nextIsSpin = !nextIsSpin;
      timer = setTimeout(playOnce, duration + randomBetween(minEvery, maxEvery));
    };

    timer = setTimeout(playOnce, delay);

    return () => {
      if (timer) clearTimeout(timer);
      cancelAnimation(rot);
      cancelAnimation(pop);
    };
  }, [active, delay, minEvery, maxEvery, duration, popScale, bounceScale, reduced, rot, pop]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rot.value}deg` }, { scale: pop.value }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}
