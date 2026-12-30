import { MaterialCommunityIcons } from "@expo/vector-icons";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { GameSidesDoc, LeagueRivalry } from "@/constants/leagueTypes";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { DEMO } from "@/lib/demo";
import { getDb } from "@/lib/firebase";

interface Rival {
  name: string;
  mine: number;
  theirs: number;
  /** Their open pick on this game, once it's visible. */
  pick: string | null;
}

/** Your record against the league-mate you've met most, before you commit to a pick. Someone already on this game comes first. */
export default function RivalryLine({ leagueId, gameId }: { leagueId: string; gameId: string }) {
  const c = useColors();
  const { profile } = useApp();
  const uid = profile?.uid;
  const [rival, setRival] = useState<Rival | null>(null);
  useEffect(() => {
    setRival(null);
    const db = getDb();
    if (DEMO || !db || !uid) return;
    let alive = true;
    const rivalries = collection(db, "leagues", leagueId, "rivalries");
    Promise.all([
      getDocs(query(rivalries, where("aUid", "==", uid))),
      getDocs(query(rivalries, where("bUid", "==", uid))),
      getDoc(doc(db, "leagues", leagueId, "gameSides", gameId)),
    ])
      .then(([a, b, sides]) => {
        if (!alive) return;
        const entries = sides.exists() ? ((sides.data() as GameSidesDoc).entries ?? []) : [];
        const best = [...a.docs, ...b.docs]
          .map((d) => {
            const r = d.data() as LeagueRivalry;
            const first = r.aUid === uid;
            const them = first ? r.bUid : r.aUid;
            return {
              name: first ? r.bName : r.aName,
              mine: first ? r.aWins : r.bWins,
              theirs: first ? r.bWins : r.aWins,
              pick: entries.find((e) => e.uid === them)?.label ?? null,
            };
          })
          .filter((r) => r.mine + r.theirs > 0)
          .sort((x, y) => Number(!!y.pick) - Number(!!x.pick) || y.mine + y.theirs - (x.mine + x.theirs))[0];
        setRival(best ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [leagueId, gameId, uid]);
  if (!rival) return null;
  const record = rival.mine === rival.theirs ? `You and ${rival.name} are level at ${rival.mine}–${rival.theirs}` : `You're ${rival.mine}–${rival.theirs} against ${rival.name}`;
  return (
    <View style={[styles.row, { backgroundColor: c.leagueSoft, borderColor: c.alpha(c.league, 0.45) }]}>
      <MaterialCommunityIcons name="sword-cross" size={15} color={c.league} />
      <Text style={[styles.text, { color: c.foreground }]} numberOfLines={2}>
        {record}.{rival.pick ? ` They have ${rival.pick} in this game.` : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1 },
  text: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
});
