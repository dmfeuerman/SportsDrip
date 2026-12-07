import { BlurView } from "expo-blur";
import { doc, onSnapshot } from "firebase/firestore";
import React, { useEffect, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut, withSpring, withTiming } from "react-native-reanimated";
import { Pressable } from "@/components/fx/Tap";
import { Button } from "@/components/ui";
import { GlassModalSurface } from "@/components/ui/LiquidGlass";
import TrophyArt, { achievementLook, trophyLook, type TrophyDesign } from "@/components/TrophyArt";
import { ACHIEVEMENTS, METALS, type TrophyMetal } from "@/constants/achievements";
import type { TrophyItem } from "@/constants/leagueTypes";
import { useColors } from "@/hooks/useColors";
import { DEMO } from "@/lib/demo";
import { getDb } from "@/lib/firebase";

export interface TrophyPiece {
  key: string;
  title: string;
  icon: string;
  metal: TrophyMetal;
  /** Which piece of hardware it is: every trophy and achievement has its own. */
  design: TrophyDesign;
  earned: boolean;
  sub: string;
  detail: string;
  awardedAt?: number;
  /** users/{uid}/trophies doc id, when earned. */
  trophyId?: string;
  /** Achievements: players who hold it / all players. */
  rarity?: number | null;
}

export type AchievementStats = { players: number; counts: Record<string, number> } | null;

/** Live share-of-players counts for achievements (meta/achievementStats). */
export function useAchievementStats(): AchievementStats {
  const [stats, setStats] = useState<AchievementStats>(null);
  useEffect(() => {
    if (DEMO) return;
    const db = getDb();
    if (!db) return;
    return onSnapshot(doc(db, "meta", "achievementStats"), (s) => setStats(s.exists() ? (s.data() as AchievementStats) : null), () => {});
  }, []);
  return stats;
}

export const achievementIdOf = (t: TrophyItem) => t.achievementId ?? t.id.replace(/^ach_/, "");

export function leaguePiece(t: TrophyItem, i: number): TrophyPiece {
  const kind = t.kind;
  const { metal, design } = trophyLook(t);
  const name = t.title || t.leagueName || "League Trophy";
  const what =
    kind === "champion" ? "League Champion" : kind === "h2h_champion" ? "Head-to-Head Champion" : kind === "lock_of_week" ? "Lock of the Week" : kind === "last_place" ? "Last Place" : "League Trophy";
  return {
    key: `${t.id ?? t.leagueId}_${i}`,
    trophyId: t.id,
    title: name,
    icon: kind === "last_place" ? "emoticon-sad-outline" : kind === "lock_of_week" ? "lock" : "trophy",
    metal,
    design,
    earned: true,
    sub: t.leagueName && t.leagueName !== name ? t.leagueName : what,
    detail: [what, t.leagueName, t.rank ? `Finished #${t.rank}` : null].filter(Boolean).join(" · "),
    awardedAt: t.awardedAt,
  };
}

/** Any earned trophy doc (achievement or league) as a detail piece. */
export function pieceFromTrophy(t: TrophyItem, i: number, stats: AchievementStats): TrophyPiece {
  if (t.kind !== "achievement") return leaguePiece(t, i);
  const id = achievementIdOf(t);
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return leaguePiece(t, i);
  return {
    key: a.id,
    title: a.title,
    icon: a.icon,
    metal: a.metal,
    design: achievementLook(a.id).design,
    earned: true,
    sub: new Date(t.awardedAt).toLocaleDateString(),
    detail: a.how,
    awardedAt: t.awardedAt,
    trophyId: t.id,
    rarity: stats && stats.players > 0 ? (stats.counts[a.id] ?? 0) / stats.players : null,
  };
}

/** Starts near full size and settles with a small, slow sway. */
const detailEnter = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.92 }] },
    animations: {
      opacity: withTiming(1, { duration: 180 }),
      transform: [{ scale: withSpring(1, { damping: 14, stiffness: 120, mass: 1 }) }],
    },
  };
};

/**
 * Spotlight trophy detail. Pass `featured` + `onTogglePin` to show the
 * Pin / Unpin button (your own trophies only).
 */
export default function TrophyDetailModal({
  piece,
  onClose,
  featured,
  onTogglePin,
}: {
  piece: TrophyPiece | null;
  onClose: () => void;
  featured?: string | null;
  onTogglePin?: (trophyId: string | null) => void;
}) {
  const c = useColors();
  return (
    <Modal visible={!!piece} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {piece ? (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(140)} style={styles.scrim}>
          {Platform.OS !== "web" ? <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} /> : null}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(4, 6, 12, 0.64)" }]} />
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
          <Animated.View entering={detailEnter} style={styles.detailWrap}>
            <GlassModalSurface id="trophy_detail" glowColor={piece.earned ? METALS[piece.metal].mid : c.primary} style={styles.detail}>
              <TrophyArt design={piece.design} metal={piece.metal} earned={piece.earned} icon={piece.icon} size={140} uid={`detail_${piece.key}`} />
              <Text style={[styles.detailTitle, { color: c.foreground }]}>{piece.title}</Text>
              <Text style={[styles.detailSub, { color: piece.earned ? METALS[piece.metal].mid : c.mutedForeground }]}>
                {piece.earned ? `${piece.metal.toUpperCase()} · EARNED` : "LOCKED"}
              </Text>
              {piece.rarity != null ? (
                <Text style={[styles.rarity, { color: c.accent }]}>
                  {piece.rarity < 0.005 ? "<0.5%" : `${Math.round(piece.rarity * 1000) / 10}%`} of players have this
                </Text>
              ) : null}
              <Text style={[styles.detailBody, { color: c.mutedForeground }]}>
                {piece.earned
                  ? `${piece.detail}${piece.awardedAt ? `\nAwarded ${new Date(piece.awardedAt).toLocaleDateString()}` : ""}`
                  : `How to earn: ${piece.detail}`}
              </Text>
              {onTogglePin && piece.earned && piece.trophyId ? (
                <Button
                  label={featured === piece.trophyId ? "Unpin From Profile" : "Pin to Profile"}
                  icon={featured === piece.trophyId ? "pin-off-outline" : "pin-outline"}
                  onPress={() => onTogglePin(featured === piece.trophyId ? null : piece.trophyId!)}
                  style={{ alignSelf: "stretch" }}
                />
              ) : null}
              <Button label="Close" variant="secondary" onPress={onClose} style={{ alignSelf: "stretch" }} />
            </GlassModalSurface>
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  detailWrap: { width: "100%", maxWidth: 360 },
  detail: { padding: 24, alignItems: "center", gap: 8 },
  detailTitle: { fontSize: 22, fontFamily: "Inter_900Black", textAlign: "center", marginTop: 6 },
  detailSub: { fontSize: 12, letterSpacing: 1.5, fontFamily: "Inter_700Bold" },
  rarity: { fontSize: 13, fontFamily: "Inter_700Bold" },
  detailBody: { fontSize: 13, fontFamily: "Inter_500Medium", textAlign: "center", lineHeight: 19, marginBottom: 10 },
});
