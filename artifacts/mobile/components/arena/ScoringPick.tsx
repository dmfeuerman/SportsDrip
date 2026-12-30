import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { scoringPicksLeft } from "@/lib/arena";
import { nyDayOf } from "@/lib/streakGrid";

/** On the bet slip: what this pick is worth to your Global League group and clan, if it still counts. */
export default function ScoringPick({ gameId, startsAt, odds }: { gameId: string; startsAt: number; odds: number | null | undefined }) {
  const c = useColors();
  const { profile } = useApp();
  if (!profile || !odds) return null;
  const used = profile.arenaPicks?.[nyDayOf(startsAt)]?.includes(gameId) ?? false;
  const counts = !used && scoringPicksLeft(profile.arenaPicks, startsAt) > 0;
  const text = counts
    ? `Win and it's +${Math.round(Math.min(odds, 10) * 100)} Global League points${profile.clan ? `, for you and ${profile.clan.name}` : ""}`
    : used
      ? "You already have a scoring pick on this game"
      : "Your scoring picks for that day are used, so this one is just for credits";
  return (
    <View style={styles.row}>
      <MaterialCommunityIcons name="earth" size={15} color={counts ? c.league : c.subtleForeground} />
      <Text style={[styles.text, { color: counts ? c.foreground : c.mutedForeground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  text: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
});
