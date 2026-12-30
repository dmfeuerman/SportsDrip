import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInUp, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import AvatarBackdrop from "@/components/avatar/AvatarBackdrop";
import AvatarDisplay from "@/components/AvatarDisplay";
import ClanBadge from "@/components/arena/ClanBadge";
import { Stars } from "@/components/arena/PickSheet";
import Burst from "@/components/fx/Burst";
import RollingNumber from "@/components/fx/RollingNumber";
import { Pressable } from "@/components/fx/Tap";
import MemberAvatar from "@/components/MemberAvatar";
import { Button } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/hooks/useCatalog";
import { useColors } from "@/hooks/useColors";
import { usePublicProfiles } from "@/hooks/usePublicProfiles";
import { useSeen } from "@/hooks/useSeen";
import { ARENA_PICKS_PER_DAY, botOf, leadText, type Fighter, type Hit, type WarHalf, type WarView } from "@/lib/arena";
import { haptic, SPRING } from "@/lib/motion";
import { OVERLAY, useOverlayTurn } from "@/lib/overlayTurns";

type Replay = Hit & { ours: boolean };
const STEP_MS = 1300;
const MAX_REPLAY = 6;

/**
 * This week's war, face to face: their front line above, ours below. Tap a base to attack it.
 * Hits you haven't seen play out first, with the score starting from where you left it.
 */
export default function Battle({ warId, view, scene, left, onAttack, onNudge }: { warId: string; view: WarView; scene: string; left: string; onAttack: (f: Fighter) => void; onNudge: (f: Fighter) => Promise<boolean> }) {
  const c = useColors();
  const { profile } = useApp();
  const { byId } = useCatalog();
  const uid = profile?.uid;
  const [seen, setSeen] = useSeen<number>(`war.${warId}`);
  const [step, setStep] = useState<Replay | null>(null);
  const [mine, setMine] = useState<Hit | null>(null);

  const fresh = useMemo(() => {
    if (seen === undefined) return [];
    const all: Replay[] = [...view.mine.log.map((h) => ({ ...h, ours: true })), ...view.theirs.log.map((h) => ({ ...h, ours: false }))];
    // First visit to this war: nothing to catch up on.
    return all.filter((h) => h.at > (seen ?? (step ? 0 : Infinity))).sort((a, b) => a.at - b.at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, seen]);
  useEffect(() => {
    if (seen === null) setSeen(Date.now());
  }, [seen, setSeen]);

  // One hit at a time. A long absence skips to the last few.
  const skip = fresh.length > MAX_REPLAY ? fresh[fresh.length - MAX_REPLAY - 1]! : null;
  const next = skip ? null : fresh[0];
  useEffect(() => {
    if (skip) setSeen(skip.at);
  }, [skip, setSeen]);
  useEffect(() => {
    if (!next) {
      setStep(null);
      return;
    }
    setStep(next);
    haptic.light();
    const t = setTimeout(() => {
      if (next.ours && next.uid === uid && next.gain > 0) setMine(next);
      setSeen(next.at);
    }, STEP_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next?.id]);

  // The score counts up as hits play.
  const owed = (ours: boolean) => fresh.reduce((s, h) => s + (h.ours === ours ? h.gain : 0), 0);
  const us = Math.max(0, view.mine.stars - owed(true));
  const them = Math.max(0, view.theirs.stars - owed(false));

  const people = [...view.mine.fighters, ...view.theirs.fighters].filter((f) => !botOf(f.uid)).slice(0, 30);
  const profiles = usePublicProfiles(people.map((f) => f.uid));
  const cpu = view.theirs.id === "cpu";
  const front = view.theirs.fighters.filter((f) => f.base);
  const ours = [...view.mine.fighters].sort((a, b) => Number(b.base) - Number(a.base));
  const line = ours.slice(0, 5);
  const bench = ours.slice(5);
  const sum = us + them;
  const face = (f: Fighter, size: number, color: string) => {
    const bot = botOf(f.uid);
    return bot ? (
      <View style={{ width: size, height: size * 1.15, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" }}>
        <MaterialCommunityIcons name={bot.icon} size={size * 0.62} color="#FFFFFF" />
      </View>
    ) : (
      <MemberAvatar profile={profiles[f.uid]} name={f.name} color={color} catalog={byId} size={size} />
    );
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.field}>
        <View style={StyleSheet.absoluteFill}>
          <AvatarBackdrop id={scene} />
        </View>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(5,12,22,0.62)" }]} />

        <View style={styles.score}>
          <Half half={view.mine} stars={us} />
          <View style={{ alignItems: "center" }}>
            <Text style={styles.left}>{left}</Text>
            <Text style={styles.lead}>{leadText(view)}</Text>
          </View>
          <Half half={view.theirs} stars={them} right />
        </View>
        <View style={[styles.bar, { backgroundColor: view.theirs.side.color }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={{ width: `${sum ? (us / sum) * 100 : 50}%`, backgroundColor: view.mine.side.color }} />
        </View>

        <View style={styles.line}>
          {front.map((f) => (
            <Lunge key={f.uid} mode={step?.ours && step.t === f.uid ? "hit" : step && !step.ours && step.uid === f.uid ? "down" : null} style={styles.slot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Attack ${f.name}. ${f.lost} of 3 stars taken today${f.incoming ? `, ${f.incoming} on the way` : ""}`}
                onPress={() => onAttack(f)}
                style={styles.fighter}
              >
                <View>
                  {face(f, 50, view.theirs.side.color)}
                  {f.incoming ? (
                    <View style={styles.incoming}>
                      <MaterialCommunityIcons name="sword" size={12} color="#0B1420" />
                      <Text style={styles.incomingText}>{f.incoming}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.name} numberOfLines={1}>{f.name}</Text>
                <Stars n={f.lost} of={3} size={14} empty="rgba(255,255,255,0.5)" />
              </Pressable>
              {step?.ours && step.t === f.uid && step.gain ? <Burst colors={["#F5B82E", "#FFFFFF"]} trigger={step.id} count={14} power={0.5} duration={900} haptics={false} /> : null}
            </Lunge>
          ))}
        </View>

        <View style={styles.middle}>
          {step ? (
            <Animated.Text key={step.id} entering={FadeInUp.duration(220)} style={styles.call} accessibilityLiveRegion="polite">
              {step.uid === uid ? "You" : step.name} hit {step.t === uid ? "you" : step.tn}: {step.gain ? `+${step.gain} ${step.gain === 1 ? "star" : "stars"}` : "already cleared"}
            </Animated.Text>
          ) : (
            <Text style={styles.hint}>Tap an opponent to attack. Bases rebuild every day, your stars don't.</Text>
          )}
        </View>

        <View style={styles.line}>
          {line.map((f) => (
            <Lunge key={f.uid} mode={step?.ours && step.uid === f.uid ? "up" : step && !step.ours && step.t === f.uid ? "hit" : null} style={styles.slot}>
              <View style={styles.fighter} accessible accessibilityLabel={`${f.uid === uid ? "You" : f.name}, ${f.left} picks left today`}>
                {face(f, 50, view.mine.side.color)}
                <Text style={styles.name} numberOfLines={1}>{f.uid === uid ? "You" : f.name}</Text>
                <Ammo left={f.left ?? 0} />
                {!cpu && f.base ? <Stars n={f.lost} of={3} size={12} color="#FF7A6B" empty="rgba(255,255,255,0.4)" /> : null}
              </View>
            </Lunge>
          ))}
        </View>
      </View>

      <Roster fighters={[...line, ...bench]} me={uid} onNudge={onNudge} />
      <WinMoment hit={mine} onClose={() => setMine(null)} />
    </View>
  );
}

function Half({ half, stars, right }: { half: WarHalf; stars: number; right?: boolean }) {
  return (
    <View style={[styles.half, right ? { alignItems: "flex-end" } : null]} accessible accessibilityLabel={`${half.side.name}: ${stars} stars, ${half.points} points`}>
      <View style={[styles.halfTop, right ? { flexDirection: "row-reverse" } : null]}>
        <ClanBadge icon={half.side.icon} color={half.side.color} size={36} />
        <MaterialCommunityIcons name="star" size={20} color="#F5B82E" />
        <RollingNumber value={stars} style={styles.stars} flash={false} />
      </View>
      <Text style={styles.side} numberOfLines={1}>{half.side.name}</Text>
      <Text style={styles.points}>{half.points.toLocaleString()} pts</Text>
    </View>
  );
}

/** Scoring picks left today, as unused ammunition. */
function Ammo({ left }: { left: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 3 }}>
      {Array.from({ length: ARENA_PICKS_PER_DAY }, (_, i) => (
        <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i < left ? "#7CE3B1" : "rgba(255,255,255,0.22)" }} />
      ))}
    </View>
  );
}

/** Up / down: this one attacks, toward the other line. Hit: this one takes it. */
function Lunge({ mode, style, children }: { mode: "up" | "down" | "hit" | null; style: object; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  const x = useSharedValue(0);
  useEffect(() => {
    if (!mode || reduced) return;
    if (mode === "hit") x.value = withDelay(300, withSequence(withTiming(-7, { duration: 50 }), withTiming(7, { duration: 70 }), withTiming(-4, { duration: 60 }), withSpring(0, SPRING.snappy)));
    else y.value = withSequence(withTiming(mode === "up" ? -26 : 26, { duration: 260 }), withSpring(0, SPRING.bouncy));
  }, [mode, reduced, x, y]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Everyone on our side: what they've put up, and a nudge for anyone sitting on picks. */
function Roster({ fighters, me, onNudge }: { fighters: Fighter[]; me: string | undefined; onNudge: (f: Fighter) => Promise<boolean> }) {
  const c = useColors();
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const rows = [...fighters].sort((a, b) => b.points - a.points);
  return (
    <View style={[styles.roster, { backgroundColor: c.card, borderColor: c.border }]}>
      {rows.map((f) => (
        <View key={f.uid} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.rowName, { color: c.foreground }]} numberOfLines={1}>{f.uid === me ? "You" : f.name}</Text>
            <Text style={[styles.rowSub, { color: c.mutedForeground }]}>{f.left ? `${f.left} ${f.left === 1 ? "attack" : "attacks"} left today` : "All attacks used today"}</Text>
          </View>
          <Text style={[styles.rowName, { color: c.foreground, fontVariant: ["tabular-nums"] }]}>{f.points.toLocaleString()}</Text>
          {f.uid !== me && f.left ? (
            <Button
              size="sm"
              variant="secondary"
              label={sent[f.uid] ? "Nudged" : "Nudge"}
              disabled={sent[f.uid]}
              onPress={() => {
                setSent((s) => ({ ...s, [f.uid]: true }));
                void onNudge(f).then((ok) => !ok && setSent((s) => ({ ...s, [f.uid]: false })));
              }}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** Your own hit landing: your character, doing the first dance in your loadout. */
function WinMoment({ hit, onClose }: { hit: Hit | null; onClose: () => void }) {
  const c = useColors();
  const { profile, loadout } = useApp();
  const { byId } = useCatalog();
  const turn = useOverlayTurn("warHit", !!hit, OVERLAY.ladder);
  const n = useRef(0);
  const move = useMemo(() => (hit && loadout[0] ? { id: loadout[0], n: ++n.current } : null), [hit, loadout]);
  if (!hit || !turn) return null;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Burst colors={["#F5B82E", "#FFFFFF", c.league]} trigger={hit.id} count={44} originY={0.35} />
        <View style={{ height: 300, alignSelf: "stretch" }}>
          <AvatarDisplay avatar={profile?.avatar} equipped={profile?.equipped} catalog={byId} size="lg" interactive={false} move={move} loadingSpinner />
        </View>
        <Stars n={hit.gain} size={46} />
        <Text style={styles.big}>Direct hit on {hit.tn}</Text>
        <Text style={styles.momentSub}>+{hit.gain} {hit.gain === 1 ? "star" : "stars"} and {hit.p} points for the clan</Text>
        <Button label="Back to the War" variant="league" onPress={onClose} style={{ alignSelf: "stretch", marginTop: 8 }} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  field: { borderRadius: 22, overflow: "hidden", paddingVertical: 14, gap: 12 },
  score: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, gap: 8 },
  half: { flex: 1, gap: 2 },
  halfTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  stars: { color: "#FFFFFF", fontSize: 28, lineHeight: 34, fontFamily: "Inter_900Black", fontVariant: ["tabular-nums"] },
  side: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_700Bold" },
  points: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontFamily: "Inter_500Medium", fontVariant: ["tabular-nums"] },
  left: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontFamily: "Inter_700Bold" },
  lead: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_700Bold", textAlign: "center", maxWidth: 104 },
  bar: { height: 6, borderRadius: 3, overflow: "hidden", flexDirection: "row", marginHorizontal: 14 },
  line: { flexDirection: "row", justifyContent: "center", paddingHorizontal: 6 },
  slot: { flex: 1, maxWidth: 84 },
  fighter: { alignItems: "center", gap: 4, paddingVertical: 4 },
  name: { color: "#FFFFFF", fontSize: 12, fontFamily: "Inter_700Bold", maxWidth: 68, textAlign: "center" },
  incoming: { position: "absolute", right: -8, top: -6, flexDirection: "row", alignItems: "center", paddingHorizontal: 5, height: 20, borderRadius: 10, backgroundColor: "#FFD54A" },
  incomingText: { color: "#0B1420", fontSize: 12, fontFamily: "Inter_700Bold" },
  middle: { minHeight: 36, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  call: { color: "#FFD54A", fontSize: 16, fontFamily: "Inter_900Black", textAlign: "center" },
  hint: { color: "rgba(255,255,255,0.78)", fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium", textAlign: "center" },
  roster: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 54 },
  rowName: { fontSize: 16, fontFamily: "Inter_700Bold" },
  rowSub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24, backgroundColor: "rgba(4,10,20,0.92)" },
  big: { color: "#FFFFFF", fontSize: 24, fontFamily: "Inter_900Black", textAlign: "center" },
  momentSub: { color: "rgba(255,255,255,0.8)", fontSize: 16, fontFamily: "Inter_500Medium", textAlign: "center" },
});
