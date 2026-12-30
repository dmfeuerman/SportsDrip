import { MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import ClanBadge from "@/components/arena/ClanBadge";
import { Card } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { useBattle, useClan, useMyGroup } from "@/hooks/useArena";
import { useColors } from "@/hooks/useColors";
import { arenaWeekEnd, leadText, scoringPicksLeft, TIER, tierOf, timeLeft } from "@/lib/arena";
import { haptic } from "@/lib/motion";

/** Where you stand in the Global League and your clan's war. Neither needs a friend on the app. */
export default function CompeteCards() {
  return (
    <View style={{ gap: 10 }}>
      <GlobalLeagueCard />
      <ClanCard />
    </View>
  );
}

function GlobalLeagueCard() {
  const c = useColors();
  const { profile } = useApp();
  const { week, now, me, table, rank } = useMyGroup();
  const tier = TIER[tierOf(me?.tier ?? profile?.arena?.tier)];
  const left = scoringPicksLeft(profile?.arenaPicks, now);
  const above = rank && rank > 1 ? table?.ranked[rank - 2] : null;
  const gap = above ? above.points - (me?.points ?? 0) : 0;
  const line = !rank ? "Your next pick puts you on the board" : above ? (gap > 0 ? `${gap.toLocaleString()} points behind ${above.name}` : `Level with ${above.name}`) : "You're leading your group";
  return (
    <Card
      onPress={() => {
        haptic.tick();
        router.push("/global" as never);
      }}
      accessibilityLabel={`Global League, ${tier.label} group. ${rank ? `You're number ${rank}.` : ""} ${line}`}
      style={styles.card}
    >
      <View style={[styles.icon, { backgroundColor: c.alpha(tier.color, 0.18), borderColor: c.alpha(tier.color, 0.7) }]}>
        <MaterialCommunityIcons name="earth" size={24} color={tier.color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, { color: c.foreground }]} numberOfLines={1}>Global League · {tier.label}</Text>
        <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={2}>{line}</Text>
        <Text style={[styles.sub, { color: c.subtleForeground }]} numberOfLines={1}>
          {left} {left === 1 ? "pick" : "picks"} to score today · {timeLeft(arenaWeekEnd(week) - now)}
        </Text>
      </View>
      {rank ? <Text style={[styles.big, { color: rank === 1 ? c.primary : c.foreground }]}>#{rank}</Text> : <MaterialCommunityIcons name="chevron-right" size={20} color={c.mutedForeground} />}
    </Card>
  );
}

function ClanCard() {
  const c = useColors();
  const { profile } = useApp();
  const clan = useClan(profile?.clan?.id);
  const { view: v, next } = useBattle(clan);
  const go = (tab?: string) => {
    haptic.tick();
    router.push({ pathname: "/clan", params: tab ? { tab } : {} } as never);
  };
  if (!profile?.clan) {
    return (
      <Card onPress={() => go()} accessibilityLabel="Join a clan" style={styles.card}>
        <ClanBadge icon="stadium-variant" color={c.league} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.title, { color: c.foreground }]}>Join a Clan</Text>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>Win at a stadium and your emblem flies over it. Take the map as a team.</Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={20} color={c.mutedForeground} />
      </Card>
    );
  }
  return (
    <Card onPress={() => go(v ? "battle" : "map")} accessibilityLabel={`${profile.clan.name}. ${v ? `${v.mine.stars} stars to ${v.theirs.stars} against ${v.theirs.side.name}` : ""}`} style={styles.card}>
      <ClanBadge icon={clan?.icon ?? profile.clan.icon} color={clan?.color ?? profile.clan.color} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, { color: c.foreground }]} numberOfLines={1}>{v ? `vs ${v.theirs.side.name}` : (clan?.name ?? profile.clan.name)}</Text>
        <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>{v ? leadText(v) : "Next war starts Monday"}</Text>
        {next ? <Text style={[styles.sub, { color: c.league, fontFamily: "Inter_700Bold" }]} numberOfLines={1}>{next.shot.stars} {next.shot.stars === 1 ? "star" : "stars"} open on {next.target.name}</Text> : null}
      </View>
      {v ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <MaterialCommunityIcons name="star" size={16} color="#F5B82E" />
          <Text style={[styles.score, { color: c.foreground }]}>{v.mine.stars}–{v.theirs.stars}</Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 13, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  big: { fontSize: 26, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  score: { fontSize: 16, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
});
