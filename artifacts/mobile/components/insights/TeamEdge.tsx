import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn } from "react-native-reanimated";
import { Pressable } from "@/components/fx/Tap";
import { FormStrip, formLine, h2hTally, injuryTone, teamOf } from "@/components/insights";
import TeamCrest from "@/components/TeamCrest";
import { Button, CloseButton } from "@/components/ui";
import { GlassModalSurface, LiquidGlass } from "@/components/ui/LiquidGlass";
import { useColors } from "@/hooks/useColors";
import { useGameInsights } from "@/hooks/useGameInsights";
import { haptic } from "@/lib/motion";
import { fairProbabilities, formatPercent } from "@/lib/odds";
import { isPriced, type Game, type Side } from "@/types/game";

/**
 * Compact "More Details" trigger inside the bet slip that opens the team info popup box.
 */
export default function TeamEdge({
  game,
  side,
  onOpen,
}: {
  game: Game;
  side: Side;
  onOpen?: () => void;
}) {
  const c = useColors();
  const t = teamOf(game, side);
  const glassBg = c.isDark ? "rgba(255, 255, 255, 0.06)" : c.alpha(c.secondary, 0.72);
  const glassBorder = c.isDark ? "rgba(255, 255, 255, 0.14)" : c.border;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`More details for ${t.name}`}
      onPress={() => {
        haptic.tick();
        onOpen?.();
      }}
      style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1 }]}
    >
      <LiquidGlass
        variant="pill"
        interactive
        tintColor={glassBg}
        borderColor={glassBorder}
        contentStyle={styles.trigger}
      >
        <MaterialCommunityIcons name="information-outline" size={16} color={c.primary} />
        <Text style={[styles.triggerTitle, { color: c.foreground }]}>More Details</Text>
        <Text style={[styles.triggerSub, { color: c.mutedForeground }]} numberOfLines={1}>
          {t.abbreviation} stats, form & injuries
        </Text>
        <MaterialCommunityIcons name="chevron-right" size={17} color={c.mutedForeground} />
      </LiquidGlass>
    </Pressable>
  );
}

/**
 * Centered Liquid Glass overlay popup showing full team info, form, H2H, leaders and injuries.
 * Rendered inside BetModal's Modal layer so iOS never stacks two native Modals.
 */
export function TeamEdgePopup({
  game,
  side,
  onClose,
}: {
  game: Game;
  side: Side;
  onClose: () => void;
}) {
  const c = useColors();
  const { data, loading, error } = useGameInsights(game.id, game.status);

  const other: Side = side === "home" ? "away" : "home";
  const t = teamOf(game, side);
  const o = teamOf(game, other);

  const results = data?.recent[side].length ? data.recent[side].map((g) => g.result) : (t.form ?? []);
  const oppResults = data?.recent[other].length ? data.recent[other].map((g) => g.result) : (o.form ?? []);
  const h2h = data?.headToHead.games ?? [];
  const tally = h2hTally(game, h2h);
  const leaders = data?.leaders[side] ?? [];
  const injuries = data?.injuries[side] ?? [];
  const market = isPriced(game) ? fairProbabilities(game.homeTeam.odds, game.awayTeam.odds)[side] : null;
  const model = data?.predictor ? data.predictor[side] : null;

  const glassBorder = c.isDark ? "rgba(255, 255, 255, 0.14)" : c.border;

  return (
    <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={styles.overlay}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: c.isDark ? "rgba(4, 6, 12, 0.7)" : c.overlay }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close team details"
      />
      <Animated.View entering={ZoomIn.springify().damping(20).stiffness(240)} style={styles.popupWrap}>
        <GlassModalSurface id={`team_edge_${game.id}_${side}`} glowColor={t.color} style={styles.popupSurface}>
          {/* Header: Team Crest + Name + Close */}
          <View style={styles.popupHead}>
            <TeamCrest abbr={t.abbreviation} name={t.name} color={t.color} altColor={t.altColor} size={38} sport={game.sport} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={[styles.popupTitle, { color: c.foreground }]} numberOfLines={1}>
                {t.name}
              </Text>
              <Text style={[styles.popupSub, { color: c.mutedForeground }]} numberOfLines={1}>
                {game.sport} · vs {o.name}
              </Text>
            </View>
            {loading && !data ? <ActivityIndicator size="small" color={c.mutedForeground} /> : null}
            <CloseButton onPress={onClose} label="Close" />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.popupBody}>
            {/* 3-Column Glanceable Stats */}
            <LiquidGlass variant="tile" radius={16} borderColor={glassBorder} contentStyle={styles.facts}>
              <Fact label="Record" hint={t.splitRecord ?? undefined}>
                <Text style={[styles.value, { color: c.foreground }]}>{t.record ?? "—"}</Text>
              </Fact>
              <Fact label="Last 5" hint={results.length ? formLine(results) : undefined}>
                {results.length ? <FormStrip results={results} size={14} /> : <Text style={[styles.value, { color: c.foreground }]}>—</Text>}
              </Fact>
              <Fact label={`vs ${o.abbreviation}`} hint={h2h.length ? `last ${h2h.length}` : undefined}>
                <Text style={[styles.value, { color: c.foreground }]}>
                  {h2h.length ? `${tally[side]}-${tally[other]}${tally.draws ? `-${tally.draws}` : ""}` : "—"}
                </Text>
              </Fact>
            </LiquidGlass>

            {/* Deeper Breakdown */}
            <View style={styles.more}>
              {market !== null || model !== null ? (
                <Line icon="scale-balance" c={c}>
                  {market !== null
                    ? `Margin removed, the market gives ${t.abbreviation} ${formatPercent(market)}${model !== null ? `; ESPN's model says ${formatPercent(model)}` : ""}.`
                    : `No line yet; ESPN's model gives ${t.abbreviation} ${formatPercent(model ?? 0)}.`}
                </Line>
              ) : null}
              {t.pointsFor != null && t.pointsAgainst != null ? (
                <Line icon="scoreboard-outline" c={c}>
                  Scores {t.pointsFor.toFixed(1)} and allows {t.pointsAgainst.toFixed(1)} a game
                  {o.pointsFor != null && o.pointsAgainst != null ? ` (${o.abbreviation}: ${o.pointsFor.toFixed(1)} / ${o.pointsAgainst.toFixed(1)})` : ""}.
                </Line>
              ) : null}
              {leaders.slice(0, 3).map((l, i) => (
                <Line key={i} icon={i === 0 ? "star-outline" : "account-outline"} c={c}>
                  <Text style={{ color: c.foreground, fontFamily: "Inter_700Bold" }}>{l.athlete}</Text> · {l.category} {l.value}
                </Line>
              ))}
              {injuries.length ? (
                <View style={styles.injuries}>
                  <MaterialCommunityIcons name="medical-bag" size={14} color={c.mutedForeground} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1, gap: 4 }}>
                    {injuries.slice(0, 4).map((i, k) => (
                      <Text key={k} style={[styles.lineText, { color: c.mutedForeground }]} numberOfLines={2}>
                        <Text style={{ color: injuryTone(c, i.status), fontFamily: "Inter_700Bold" }}>{i.status}</Text> {i.athlete}
                        {i.detail ? ` (${i.detail})` : ""}
                      </Text>
                    ))}
                  </View>
                </View>
              ) : data ? (
                <Line icon="medical-bag" c={c}>
                  No injuries reported for {t.abbreviation}.
                </Line>
              ) : null}
              {oppResults.length ? (
                <View style={styles.opp}>
                  <Text style={[styles.lineText, { color: c.mutedForeground }]}>{o.abbreviation} last 5</Text>
                  <FormStrip results={oppResults} size={14} />
                  <Text style={[styles.lineText, { color: c.mutedForeground }]}>{formLine(oppResults)}</Text>
                </View>
              ) : null}
              {!data && error ? (
                <Line icon="wifi-off" c={c}>
                  Deeper stats aren't loading right now — the basics above are from the board.
                </Line>
              ) : null}
            </View>
          </ScrollView>

          <View style={[styles.popupFooter, { borderTopColor: glassBorder }]}>
            <Button
              label="Back to Bet Slip"
              icon="arrow-left"
              size="sm"
              onPress={() => {
                haptic.tick();
                onClose();
              }}
            />
          </View>
        </GlassModalSurface>
      </Animated.View>
    </Animated.View>
  );
}

function Fact({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: c.subtleForeground }]} numberOfLines={1}>
        {label.toUpperCase()}
      </Text>
      {children}
      {hint ? (
        <Text style={[styles.factHint, { color: c.mutedForeground }]} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

function Line({ icon, children, c }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"]; children: React.ReactNode; c: ReturnType<typeof useColors> }) {
  return (
    <View style={styles.line}>
      <MaterialCommunityIcons name={icon} size={14} color={c.mutedForeground} style={{ marginTop: 2 }} />
      <Text style={[styles.lineText, { color: c.mutedForeground, flex: 1 }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  triggerTitle: { fontSize: 13, fontFamily: "Inter_700Bold" },
  triggerSub: { flex: 1, fontSize: 12, fontFamily: "Inter_500Medium" },

  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  popupWrap: { width: "100%", maxWidth: 392, maxHeight: "82%" },
  popupSurface: { width: "100%", maxHeight: "100%", overflow: "hidden" },
  popupHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
  },
  popupTitle: { fontSize: 16, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  popupSub: { fontSize: 13, fontFamily: "Inter_500Medium" },
  popupBody: { paddingHorizontal: 16, paddingBottom: 14, gap: 12 },
  popupFooter: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, borderTopWidth: 1 },

  facts: { flexDirection: "row", gap: 8, padding: 12 },
  fact: { flex: 1, gap: 3 },
  factLabel: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.6 },
  factHint: { fontSize: 12, fontFamily: "Inter_500Medium" },
  value: { fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  more: { gap: 9 },
  line: { flexDirection: "row", gap: 8 },
  lineText: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  injuries: { flexDirection: "row", gap: 8 },
  opp: { flexDirection: "row", alignItems: "center", gap: 8 },
});
