import { MaterialCommunityIcons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, Card } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { useColors } from "@/hooks/useColors";
import { useFriends } from "@/hooks/useFriends";
import { useNow } from "@/hooks/useNow";
import * as api from "@/lib/api";
import { haptic } from "@/lib/motion";
import { freezesOf, nyDayOf, streakAliveAt } from "@/lib/streakGrid";

const FIRE = "#FF7A1A";
/** Mirrors functions/src/lib/streakWager.ts. */
const WAGER_STAKES = [500, 1000, 2500] as const;
const WAGER_DAYS = 7;

/** Streaks you share with friends: both of you pick, every day. Hidden until you have one. */
export function FriendStreaks() {
  const c = useColors();
  const { profile } = useApp();
  const { friends } = useFriends(profile?.uid ?? null);
  const now = useNow(60_000);
  const today = nyDayOf(now);
  const pickedToday = profile?.streak?.lastDay === today;
  const shared = friends
    .filter((f) => (f.friendStreak?.count ?? 0) > 0)
    .sort((a, b) => b.friendStreak!.count - a.friendStreak!.count)
    .slice(0, 3);
  if (!shared.length) return null;
  return (
    <Card style={styles.card}>
      <Text style={[styles.title, { color: c.foreground }]}>Friend Streaks</Text>
      {shared.map((f) => {
        const safe = f.friendStreak!.lastDay === today;
        const status = safe ? "Safe for today" : pickedToday ? `Waiting on ${f.displayName}` : "Your pick keeps it alive";
        return (
          <View key={f.uid} style={styles.row}>
            <MaterialCommunityIcons name="fire" size={20} color={safe ? c.positive : FIRE} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: c.foreground }]} numberOfLines={1}>
                {f.friendStreak!.count} {f.friendStreak!.count === 1 ? "day" : "days"} with {f.displayName}
              </Text>
              <Text style={[styles.sub, { color: c.mutedForeground }]} numberOfLines={1}>{status}</Text>
            </View>
            {safe ? null : (
              <Button
                size="sm"
                variant="secondary"
                label={pickedToday ? "Nudge" : "Pick"}
                onPress={() => {
                  haptic.tick();
                  if (pickedToday) router.push({ pathname: "/messages", params: { uid: f.uid, name: f.displayName } } as never);
                  else router.navigate({ pathname: "/", params: { vault: "freeBet" } } as never);
                }}
              />
            )}
          </View>
        );
      })}
    </Card>
  );
}

/**
 * Streak wager: stake a small amount that you'll add seven days to your streak, and get it
 * back doubled if you do. The server grades it (callable/streakWager.ts); this asks it to
 * settle once the streak says it's decided.
 */
export function StreakWagerCard({ streakCount }: { streakCount: number }) {
  const c = useColors();
  const { profile, balance } = useApp();
  const { show } = useToast();
  const now = useNow(60_000);
  const [busy, setBusy] = useState<number | null>(null);
  const settling = useRef<string | null>(null);
  const wager = profile?.streakWager ?? null;
  const streak = profile?.streak;
  const alive = streakAliveAt(streak, now);
  const count = streak?.count ?? 0;
  const freezes = freezesOf(streak);
  const decided = !!wager && ((alive && count >= wager.target) || (!alive && wager.startDay !== nyDayOf(now)) || (alive && count < wager.startCount));

  useEffect(() => {
    if (!wager || !decided) return;
    // One try per wager per day: a repair in progress can leave it undecided on the server.
    const key = `${wager.startDay}:${nyDayOf(now)}:${count}`;
    if (settling.current === key) return;
    settling.current = key;
    api
      .streakWager({ action: "settle" })
      .then((r) => {
        if (r.state === "won") {
          haptic.success();
          show({ kind: "win", icon: "fire", title: "Streak wager won", body: `+${(r.credits ?? 0).toLocaleString()} credits for seven more days.` });
        } else if (r.state === "lost") {
          show({ kind: "info", icon: "fire-off", title: "Streak wager ended", body: "The streak broke before seven days. You can start another one anytime." });
        }
      })
      .catch(() => {
        settling.current = null;
      });
  }, [wager, decided, count, now, show]);

  if (streakCount < 1 && !wager) return null;

  const place = async (stake: number) => {
    setBusy(stake);
    try {
      await api.streakWager({ action: "place", stake });
      haptic.success();
      show({ kind: "live", icon: "fire", title: "Wager on", body: `Add ${WAGER_DAYS} days to your streak to get ${(stake * 2).toLocaleString()} back.` });
    } catch (e) {
      show({ kind: "warning", title: "Couldn't start that wager", body: api.friendlyError(e) });
    } finally {
      setBusy(null);
    }
  };

  const done = wager ? Math.max(0, Math.min(WAGER_DAYS, count - wager.startCount)) : 0;
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.title, { color: c.foreground, flex: 1 }]}>Streak Wager</Text>
        <MaterialCommunityIcons name="snowflake" size={14} color={c.accent} />
        <Text style={[styles.sub, { color: c.mutedForeground }]}>
          {freezes} {freezes === 1 ? "freeze" : "freezes"}
        </Text>
      </View>
      {wager ? (
        <>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            Day {done} of {WAGER_DAYS}. Finish and {(wager.stake * 2).toLocaleString()} credits come back.
          </Text>
          <View style={styles.pips}>
            {Array.from({ length: WAGER_DAYS }, (_, i) => (
              <View key={i} style={[styles.pip, { backgroundColor: i < done ? FIRE : c.alpha(c.foreground, 0.14) }]} />
            ))}
          </View>
        </>
      ) : (
        <>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            Back yourself to make a pick on {WAGER_DAYS} more days. Do it and your stake doubles; break the streak and it's gone.
          </Text>
          <View style={styles.row}>
            {WAGER_STAKES.map((s) => (
              <Button
                key={s}
                size="sm"
                variant="secondary"
                label={s.toLocaleString()}
                accessibilityHint={`Stakes ${s} credits on your streak`}
                style={{ flex: 1 }}
                loading={busy === s}
                disabled={busy !== null || balance < s}
                onPress={() => void place(s)}
              />
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  name: { fontSize: 14, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  pips: { flexDirection: "row", gap: 4 },
  pip: { flex: 1, height: 6, borderRadius: 3 },
});
