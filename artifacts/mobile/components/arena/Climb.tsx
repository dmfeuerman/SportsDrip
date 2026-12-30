import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import AvatarBackdrop from "@/components/avatar/AvatarBackdrop";
import { Pressable } from "@/components/fx/Tap";
import MemberAvatar from "@/components/MemberAvatar";
import { useCatalog } from "@/hooks/useCatalog";
import { usePublicProfiles } from "@/hooks/usePublicProfiles";
import { useSeen } from "@/hooks/useSeen";
import { botOf, TIER, type ArenaTier, type GroupRow } from "@/lib/arena";
import { haptic, SPRING } from "@/lib/motion";

const STEP = 92;
/** Side to side, so it reads as a path being climbed. Offsets from the middle. */
const SWAY = [0, 62, 88, 62, 0, -62, -88, -62] as const;
const sway = (rank: number) => SWAY[rank % SWAY.length]!;
const listNames = (n: string[]) => (n.length < 2 ? (n[0] ?? "") : n.length === 2 ? `${n[0]} and ${n[1]}` : `${n[0]}, ${n[1]} and ${n.length - 2} more`);

/**
 * Your group as a climb: you in the middle, the few players just above and below, and the
 * promotion gate where it really is. If your place changed since you last looked, you start
 * from the old one and move.
 */
export default function Climb({ week, tier, rows, uid, up, projected, onOpen }: { week: string; tier: ArenaTier; rows: GroupRow[]; uid: string; up: number; projected: number | null; onOpen: (uid: string, name: string) => void }) {
  const { byId } = useCatalog();
  const reduced = useReducedMotion();
  const t = TIER[tier];
  const me = rows.findIndex((r) => r.uid === uid);
  const rank = me + 1;
  const from = Math.max(0, Math.min(me - 3, rows.length - 6));
  const shown = rows.slice(from, Math.max(from + 6, me + 3));
  const people = shown.filter((r) => !r.bot);
  const profiles = usePublicProfiles(people.map((r) => r.uid));

  // The order as last seen on this phone: who I've gone past.
  const [seen, setSeen] = useSeen<string[]>(`climb.${week}.${uid}`);
  const played = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  const slide = useSharedValue(0);
  const order = useMemo(() => rows.map((r) => r.uid), [rows]);
  useEffect(() => {
    if (seen === undefined || me < 0) return;
    if (!played.current) {
      played.current = true;
      const was = seen?.indexOf(uid) ?? -1;
      if (seen && was >= 0) {
        const name = (id: string) => rows.find((r) => r.uid === id)?.name;
        const passed = seen.slice(0, was).filter((id) => order.indexOf(id) > me).map(name).filter((n): n is string => !!n);
        if (passed.length) setNote(`You passed ${listNames(passed)}`);
        const moved = was - me;
        if (moved > 0 && !reduced) {
          slide.value = Math.min(3, moved) * STEP;
          slide.value = withDelay(500, withSpring(0, SPRING.bouncy));
        }
        if (moved > 0) haptic.success();
      }
    }
    if (JSON.stringify(seen) !== JSON.stringify(order)) setSeen(order);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen === undefined, order, me]);
  const mine = useAnimatedStyle(() => ({ transform: [{ translateY: slide.value }] }));

  const gate = up - from; // drawn above this row index
  const hasGate = !!t.next && gate > 0 && gate < shown.length + 1;
  const topOf = (i: number) => 24 + i * STEP + (hasGate && i >= gate ? 34 : 0);
  const height = topOf(shown.length - 1) + STEP + 8;
  const [w, setW] = useState(0);
  const mid = w / 2;
  const path = shown.map((_, i) => `${i ? "L" : "M"}${mid + sway(from + i)} ${topOf(i) + 30}`).join(" ");

  return (
    <View style={[styles.box, { height, borderColor: t.color }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={StyleSheet.absoluteFill}>
        <AvatarBackdrop id={t.scene} />
      </View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(6,12,22,0.6)" }]} />
      {w ? (
        <Svg width={w} height={height} style={StyleSheet.absoluteFill}>
          <Path d={path} stroke="rgba(255,255,255,0.32)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 12" fill="none" />
        </Svg>
      ) : null}
      {hasGate ? (
        <View style={[styles.gate, { top: topOf(gate) - 34, borderColor: t.color }]}>
          <MaterialCommunityIcons name="chevron-double-up" size={16} color={t.color} />
          <Text style={[styles.gateText, { color: t.color }]}>{t.next} gate · top {up}</Text>
        </View>
      ) : null}
      {w
        ? shown.map((r, i) => {
            const isMe = r.uid === uid;
            const bot = botOf(r.uid);
            const size = isMe ? 58 : 46;
            const place = from + i + 1;
            const right = sway(from + i) > 0; // label goes on the roomier side
            return (
              <Animated.View key={r.uid} style={[styles.node, { top: topOf(i) }, isMe ? mine : null, isMe ? { zIndex: 2 } : null]}>
                <Pressable
                  accessibilityRole={bot ? "text" : "button"}
                  accessibilityLabel={`${place}. ${isMe ? "You" : r.name}, ${r.points} points${bot ? ", CPU player" : ""}`}
                  disabled={!!bot}
                  onPress={() => onOpen(r.uid, r.name)}
                  style={{ position: "absolute", left: mid + sway(from + i) - size / 2 }}
                >
                  {bot ? (
                    <View style={[styles.bot, { width: size, height: size }]}>
                      <MaterialCommunityIcons name={bot.icon} size={size * 0.6} color="#FFFFFF" />
                    </View>
                  ) : (
                    <MemberAvatar profile={profiles[r.uid]} name={r.name} color={t.color} catalog={byId} size={size} ring={isMe ? "#FFFFFF" : undefined} />
                  )}
                  <View style={[styles.place, { backgroundColor: isMe ? "#FFFFFF" : "rgba(8,16,28,0.92)" }]}>
                    <Text style={[styles.placeText, { color: isMe ? "#0B1420" : "#FFFFFF" }]}>{place}</Text>
                  </View>
                </Pressable>
                <View pointerEvents="none" style={[styles.label, right ? { right: w - (mid + sway(from + i) - size / 2) + 14, alignItems: "flex-end" } : { left: mid + sway(from + i) + size / 2 + 14 }]}>
                  <Text style={styles.name} numberOfLines={1}>{isMe ? "You" : r.name}{bot ? " · CPU" : ""}</Text>
                  <Text style={styles.points}>{r.points.toLocaleString()}</Text>
                  {isMe && projected && projected !== rank ? (
                    <Text style={[styles.live, { color: projected < rank ? "#7CE3B1" : "#FF9B8F" }]}>#{projected} if scores hold</Text>
                  ) : null}
                </View>
              </Animated.View>
            );
          })
        : null}
      {note ? (
        <Animated.View entering={FadeInDown.delay(700).duration(300)} style={[styles.note, { backgroundColor: "#7CE3B1" }]}>
          <Text style={styles.noteText}>{note}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 22, borderWidth: 2, overflow: "hidden" },
  node: { position: "absolute", left: 0, right: 0, height: STEP },
  bot: { borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.18)" },
  place: { position: "absolute", left: -8, top: -8, minWidth: 24, height: 24, paddingHorizontal: 5, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  placeText: { fontSize: 13, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  label: { position: "absolute", top: 6, maxWidth: 130 },
  name: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_700Bold" },
  points: { color: "rgba(255,255,255,0.8)", fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  live: { fontSize: 12, fontFamily: "Inter_700Bold" },
  gate: { position: "absolute", left: 14, right: 14, height: 28, borderRadius: 14, borderWidth: 1.5, borderStyle: "dashed", flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(6,12,22,0.78)" },
  gateText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  note: { position: "absolute", bottom: 12, alignSelf: "center", paddingHorizontal: 14, minHeight: 34, justifyContent: "center", borderRadius: 17, maxWidth: "88%" },
  noteText: { color: "#0B1420", fontSize: 14, fontFamily: "Inter_700Bold", textAlign: "center" },
});
