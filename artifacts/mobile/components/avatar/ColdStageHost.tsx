import React, { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import AvatarDisplay from "@/components/AvatarDisplay";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/hooks/useCatalog";
import type { AvatarConfig } from "@/types/avatar";

/**
 * The BRRRRR card's character, started the moment a new player creates their
 * character and kept alive (off screen, invisible) through the rest of sign-up
 * — favourite teams, invites — so that when the card opens on Home the
 * character is already drawn and shivering. The card only reserves the space;
 * this stage is mounted at the root (above the tour overlay) and moved onto it.
 * Same size the whole time: resizing a live GL view is what stalls expo-gl.
 */

type State = { on: boolean; avatar: Partial<AvatarConfig> | null; at: { x: number; y: number } | null; ready: boolean };
let state: State = { on: false, avatar: null, at: null, ready: false };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};

/** Start building the card's character now (from onboarding, on create). */
export function startColdStage(avatar: Partial<AvatarConfig> | null | undefined) {
  if (state.on) return;
  set({ on: true, avatar: avatar ?? null, at: null, ready: false });
}
/** Show it at this window position (the card's reserved box), or hide it again with null. */
export function placeColdStage(at: { x: number; y: number } | null) {
  set({ at });
}
/** The card closed: tear the stage down. */
export function stopColdStage() {
  if (state.on) set({ on: false, at: null, ready: false });
}
export function useColdStage() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => state,
    () => state
  );
}

/** Size of the character box on the card. The card centres a box of exactly this size. */
export function coldStageSize(windowWidth: number) {
  // sceneWrap padding 16×2, card max 440, card padding 18×2 + border 1.5×2, box border 1×2.
  return { width: Math.max(200, Math.min(windowWidth - 32, 440) - 41), height: 228 };
}

export default function ColdStageHost() {
  const s = useColdStage();
  const { width: W } = useWindowDimensions();
  const { profile } = useApp();
  const { byId } = useCatalog();
  const size = useMemo(() => coldStageSize(W), [W]);
  const move = useMemo(() => ({ id: "shiver_loop", n: 1 }), []);
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const shown = s.on && !!s.at && s.ready;
  // Fades in with the card (TourHost's 160ms reveal).
  const fade = useSharedValue(0);
  useEffect(() => {
    fade.value = shown ? withTiming(1, { duration: 160 }) : 0;
  }, [shown, fade]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  if (!s.on) return null;
  return (
    <View
      ref={rootRef}
      collapsable={false}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={() => rootRef.current?.measureInWindow((x, y) => (origin.current = { x: x || 0, y: y || 0 }))}
    >
      <Animated.View
        style={[{
          position: "absolute",
          width: size.width,
          height: size.height,
          // Parked off to the side while it builds; moved (never resized) onto the card.
          left: s.at ? s.at.x - origin.current.x : -size.width - 50,
          top: s.at ? s.at.y - origin.current.y : 0,
        }, fadeStyle]}
      >
        <AvatarDisplay
          avatar={profile?.avatar ?? s.avatar}
          equipped={{}}
          catalog={byId}
          size="lg"
          interactive={false}
          move={move}
          onReady={() => set({ ready: true })}
        />
      </Animated.View>
    </View>
  );
}
