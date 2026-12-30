import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming, ZoomIn } from "react-native-reanimated";
import AvatarBackdrop from "@/components/avatar/AvatarBackdrop";
import Burst from "@/components/fx/Burst";
import LightBeams from "@/components/fx/LightBeams";
import { Pressable } from "@/components/fx/Tap";
import { Button } from "@/components/ui";
import { APP_NAME } from "@/constants/brand";
import { useApp } from "@/context/AppContext";
import { useSeen } from "@/hooks/useSeen";
import { arenaWeekOf, TIER, tierOf, type ArenaLast } from "@/lib/arena";
import { celebrate } from "@/lib/celebrate";
import { haptic, SPRING } from "@/lib/motion";
import { OVERLAY, useOverlayTurn } from "@/lib/overlayTurns";
import { shareViewOrText } from "@/lib/shareCard";

/** Monday's result, once: where you finished, the tier you're in now, and the chest if you earned one. */
export default function ArenaResultHost() {
  const { profile } = useApp();
  const uid = profile?.uid;
  const last = profile?.arena?.last;
  const [seen, setSeen] = useSeen<string>(uid ? `arenaResult.${uid}` : null);
  // Only last week's: someone back after a month doesn't get an old ceremony.
  const recent = !!last && last.week === arenaWeekOf(Date.now() - 7 * 86_400_000);
  const due = recent && seen !== undefined && seen !== last.week;
  const turn = useOverlayTurn("arenaResult", due, OVERLAY.ladder);
  if (!due || !turn || !last) return null;
  return <Ceremony last={last} tier={profile?.arena?.tier} name={profile?.displayName ?? ""} onClose={() => setSeen(last.week)} />;
}

function Ceremony({ last, tier: raw, name, onClose }: { last: ArenaLast; tier: unknown; name: string; onClose: () => void }) {
  const tier = TIER[tierOf(raw)];
  const reduced = useReducedMotion();
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const up = last.result === "promoted";
  const down = last.result === "relegated";
  const fx = celebrate("promotion");
  const [opened, setOpened] = useState(!last.prize);
  const slam = useSharedValue(reduced ? 1 : 0);
  const shake = useSharedValue(0);
  useEffect(() => {
    if (up) haptic.celebrate(true);
    else haptic.medium();
    if (!reduced) slam.value = withDelay(150, withSpring(1, SPRING.bouncy));
  }, [up, reduced, slam]);
  const badge = useAnimatedStyle(() => ({ opacity: Math.min(1, slam.value * 1.5), transform: [{ scale: 0.4 + slam.value * 0.6 }] }));
  const chest = useAnimatedStyle(() => ({ transform: [{ rotate: `${shake.value}deg` }] }));
  const open = () => {
    haptic.success();
    if (reduced) return setOpened(true);
    shake.value = withSequence(withTiming(-9, { duration: 60 }), withTiming(9, { duration: 90 }), withTiming(-7, { duration: 80 }), withTiming(0, { duration: 60 }));
    setTimeout(() => setOpened(true), 280);
  };
  const title = up ? `Welcome to ${tier.label}` : down ? `Back to ${tier.label}` : `You finished #${last.rank}`;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.scrim}>
        {up && !reduced ? (
          <View style={styles.beams} pointerEvents="none">
            <LightBeams color={tier.color} size={520} beams={16} opacity={0.45} />
          </View>
        ) : null}
        <View ref={card} collapsable={false} style={[styles.card, { borderColor: tier.color }]}>
          <View style={StyleSheet.absoluteFill}>
            <AvatarBackdrop id={tier.scene} />
          </View>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(6,12,22,0.62)" }]} />
          <Animated.View style={[styles.badge, { borderColor: tier.color }, badge]}>
            <MaterialCommunityIcons name="shield-crown" size={78} color={tier.color} />
          </Animated.View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>#{last.rank} of {last.of} in your group, with {last.points.toLocaleString()} points</Text>
          {down ? <Text style={styles.sub}>A top finish this week takes you straight back up.</Text> : null}
          {last.prize && opened ? (
            <Animated.View entering={reduced ? undefined : ZoomIn.duration(260)} style={styles.prize}>
              <MaterialCommunityIcons name="treasure-chest" size={26} color="#FFD54A" />
              <Text style={styles.prizeText}>+{last.prize.toLocaleString()} credits</Text>
            </Animated.View>
          ) : null}
          <Text style={styles.brand}>{APP_NAME} · Global League</Text>
        </View>
        {up && fx.burst ? <Burst colors={[tier.color, "#FFFFFF", "#FFD54A"]} trigger={opened ? 1 : 0} count={fx.burst.count} power={fx.burst.power} duration={fx.burst.duration} originY={0.35} /> : null}
        {last.prize && !opened ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Open your reward chest" onPress={open} style={{ alignItems: "center", gap: 6 }}>
            <Animated.View style={chest}>
              <MaterialCommunityIcons name="treasure-chest" size={84} color="#FFD54A" />
            </Animated.View>
            <Text style={styles.sub}>Tap to open</Text>
          </Pressable>
        ) : (
          <Animated.View entering={reduced ? undefined : FadeInDown.duration(260)} style={{ alignSelf: "stretch", gap: 10 }}>
            <Button label="Start This Week" variant="league" onPress={onClose} />
            <Button
              label="Share"
              icon="share-variant"
              variant="secondary"
              onPress={() =>
                void shareViewOrText({
                  viewRef: card,
                  kind: "arena_result",
                  id: last.week,
                  message: up ? `${name} moved up to ${tier.label} in the ${APP_NAME} Global League.` : `${name} finished #${last.rank} of ${last.of} in the ${APP_NAME} Global League.`,
                })
              }
            />
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, padding: 24, backgroundColor: "rgba(3,8,16,0.93)" },
  beams: { position: "absolute", alignSelf: "center", top: "12%" },
  card: { alignSelf: "stretch", borderRadius: 26, borderWidth: 2.5, overflow: "hidden", alignItems: "center", gap: 8, paddingVertical: 28, paddingHorizontal: 20 },
  badge: { width: 124, height: 124, borderRadius: 40, borderWidth: 3, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(6,12,22,0.7)", marginBottom: 6 },
  title: { color: "#FFFFFF", fontSize: 28, lineHeight: 34, fontFamily: "Inter_900Black", textAlign: "center" },
  sub: { color: "rgba(255,255,255,0.85)", fontSize: 14, lineHeight: 20, fontFamily: "Inter_500Medium", textAlign: "center" },
  prize: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  prizeText: { color: "#FFD54A", fontSize: 22, fontFamily: "Inter_900Black" },
  brand: { color: "rgba(255,255,255,0.6)", fontSize: 12, fontFamily: "Inter_700Bold", marginTop: 8 },
});
