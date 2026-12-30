import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import ClanBadge from "@/components/arena/ClanBadge";
import KeyboardSheet from "@/components/KeyboardSheet";
import { Button } from "@/components/ui";
import { useMyStadiumWins, useStadiumTable } from "@/hooks/useArena";
import { useColors } from "@/hooks/useColors";
import { nyDayOf } from "@/lib/streakGrid";
import type { MapPin } from "@/lib/stadiums";

const wins = (n: number) => `${n} ${n === 1 ? "win" : "wins"}`;

/** One stadium: who holds it, how close your clan is, and the next game to win there. */
export default function StadiumSheet({ pin, clanId, onPick, onClose }: { pin: MapPin | null; clanId: string | null; onPick: (gameId: string) => void; onClose: () => void }) {
  const c = useColors();
  const { data: table } = useStadiumTable(pin?.key ?? null);
  const mine = useMyStadiumWins(pin?.key ?? null, clanId);
  if (!pin) return null;
  const h = pin.holder;
  const month = nyDayOf(Date.now()).slice(0, 7);
  const bar = h && h.month === month ? h.wins : 0;
  const ours = !!h && h.clanId === clanId;
  const need = bar - mine + 1;
  const rival = table?.find((t) => t.clanId !== clanId);
  const g = pin.games[0];
  return (
    <KeyboardSheet visible onClose={onClose} glowColor={h?.color ?? c.league}>
      <View style={{ gap: 14 }}>
        <View style={styles.row}>
          {h ? <ClanBadge icon={h.icon} color={h.color} size={56} /> : <ClanBadge icon="flag-variant" color={c.mutedForeground} size={56} />}
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: c.foreground }]} numberOfLines={2}>{pin.name}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{[pin.city, pin.region].filter(Boolean).join(", ")}</Text>
            <Text style={[styles.name, { color: h?.color ?? c.foreground }]}>{h ? `Held by ${ours ? "your clan" : h.name}` : "Nobody holds this yet"}</Text>
          </View>
        </View>
        {clanId ? (
          <Text style={[styles.name, { color: c.foreground }]}>
            {ours
              ? rival
                ? `${wins(mine)} here this month. ${rival.name} has ${rival.wins}.`
                : `${wins(mine)} here this month. Nobody's close.`
              : `${Math.max(1, need)} more ${need > 1 ? "wins take" : "win takes"} it. You have ${mine} this month.`}
          </Text>
        ) : (
          <Text style={[styles.sub, { color: c.mutedForeground }]}>Join a clan and your winning picks here count toward taking it.</Text>
        )}
        {table?.length ? (
          <View style={[styles.table, { borderColor: c.border }]}>
            {table.map((t, i) => (
              <View key={t.clanId} style={styles.line}>
                <Text style={[styles.rank, { color: c.mutedForeground }]}>{i + 1}</Text>
                <ClanBadge icon={t.icon} color={t.color} size={28} />
                <Text style={[styles.name, { color: c.foreground, flex: 1 }]} numberOfLines={1}>{t.clanId === clanId ? "Your clan" : t.name}</Text>
                <Text style={[styles.name, { color: c.foreground }]}>{t.wins}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {g ? (
          <>
            <View style={styles.row}>
              <MaterialCommunityIcons name="calendar-clock" size={18} color={c.mutedForeground} />
              <Text style={[styles.sub, { color: c.mutedForeground, flex: 1 }]}>
                {g.awayTeam.name} at {g.homeTeam.name}, {new Date(g.startsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
              </Text>
            </View>
            <Button label={ours ? "Defend It" : "Win Here"} icon="flag-variant" variant="league" onPress={() => onPick(g.id)} />
          </>
        ) : (
          <Text style={[styles.sub, { color: c.mutedForeground }]}>{pin.live ? "A game is on here now." : "No game to pick here right now."}</Text>
        )}
        <Text style={[styles.sub, { color: c.subtleForeground }]}>Every clanmate's winning scoring pick here is a win. Counts restart on the 1st; the holder stays until someone passes them.</Text>
      </View>
    </KeyboardSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 20, fontFamily: "Inter_900Black" },
  name: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  table: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  rank: { width: 16, fontSize: 14, fontFamily: "Inter_700Bold" },
});
