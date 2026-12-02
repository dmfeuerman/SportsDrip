import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import KeyboardSheet from "@/components/KeyboardSheet";
import { Pressable } from "@/components/fx/Tap";
import { Button } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { useLeague } from "@/context/LeagueContext";
import { useColors } from "@/hooks/useColors";
import * as api from "@/lib/api";
import { haptic } from "@/lib/motion";

const QUICK = [100, 250, 500, 1000, 2500];

export interface SideOfferTarget {
  leagueId: string;
  gameId: string;
  side: "home" | "away";
  teamName: string;
  odds: number;
}

/**
 * Shown when a league moneyline pick locks in: post it to the league chat and
 * dare someone to take the other side for N credits each, winner takes the pot.
 * Nothing is charged until someone takes it; it closes at kickoff.
 */
export default function SideOfferSheet({ target, onClose }: { target: SideOfferTarget | null; onClose: () => void }) {
  const c = useColors();
  const { balance } = useApp();
  const { getLeague, sendMessage } = useLeague();
  const [amount, setAmount] = useState(250);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (target) {
      setErr(null);
      setBusy(false);
    }
  }, [target]);

  const league = target ? getLeague(target.leagueId) : undefined;
  const leagueName = league?.name ?? "your league";
  const short = amount > balance;

  const postOffer = async () => {
    if (!target) return;
    if (amount < 10) return setErr("Offer at least 10 credits.");
    setBusy(true);
    setErr(null);
    try {
      await api.postSideOffer({ leagueId: target.leagueId, gameId: target.gameId, side: target.side, stake: amount, idempotencyKey: api.newIdempotencyKey() });
      haptic.success();
      onClose();
    } catch (e) {
      setErr(api.friendlyError(e));
      setBusy(false);
    }
  };

  const postPickOnly = () => {
    if (!target) return;
    void sendMessage(target.leagueId, `🔒 Locked in: ${target.teamName} at ${target.odds.toFixed(2)}x. Who's taking the other side?`);
    haptic.success();
    onClose();
  };

  return (
    <KeyboardSheet visible={!!target} onClose={onClose}>
      <View style={styles.head}>
        <MaterialCommunityIcons name="sword-cross" size={20} color={c.league} />
        <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
          Who's taking the other side?
        </Text>
      </View>
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        Your pick, {target?.teamName}, goes to the {leagueName} chat with an open offer. The first league-mate to tap Take It gets the other side. You each put in{" "}
        <Text style={{ color: c.foreground, fontFamily: "Inter_700Bold" }}>{amount.toLocaleString()} credits</Text> and whoever's team wins takes the{" "}
        <Text style={{ color: c.foreground, fontFamily: "Inter_700Bold" }}>{(amount * 2).toLocaleString()}</Text> pot.
      </Text>
      <Text style={[styles.small, { color: c.subtleForeground }]}>Nothing is charged until someone takes it. Untaken offers close at kickoff. This uses your credits, not league tokens.</Text>

      <Text style={[styles.label, { color: c.subtleForeground }]}>HOW MUCH DO YOU WANT TO OFFER?</Text>
      <View style={styles.chips}>
        {QUICK.map((q) => {
          const on = q === amount;
          return (
            <Pressable
              key={q}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => setAmount(q)}
              style={[styles.chip, { borderColor: on ? c.league : c.border, backgroundColor: on ? c.alpha(c.league, 0.2) : c.secondary }]}
            >
              <Text style={[styles.chipText, { color: on ? c.foreground : c.mutedForeground }]}>{q.toLocaleString()}</Text>
            </Pressable>
          );
        })}
      </View>
      <TextInput
        value={String(amount)}
        onChangeText={(v) => setAmount(Math.min(1_000_000, Number(v.replace(/\D/g, "")) || 0))}
        keyboardType="number-pad"
        accessibilityLabel="Offer amount in credits"
        style={[styles.input, { color: c.foreground, borderColor: short ? c.negative : c.border, backgroundColor: c.secondary }]}
      />
      {short ? <Text style={[styles.small, { color: c.negative }]}>You have {balance.toLocaleString()} credits. You'll need {amount.toLocaleString()} when someone takes it.</Text> : null}
      {err ? <Text accessibilityRole="alert" style={[styles.small, { color: c.negative }]}>{err}</Text> : null}

      <Button label={`Offer ${amount.toLocaleString()} credits`} size="lg" variant="league" loading={busy} disabled={amount < 10 || short} onPress={postOffer} />
      <Button label="Just post my pick" variant="secondary" onPress={postPickOnly} />
      <Button label="Not now" variant="ghost" onPress={onClose} />
    </KeyboardSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 20, fontFamily: "Inter_700Bold", flexShrink: 1 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", marginTop: 8 },
  small: { fontSize: 12.5, lineHeight: 17, fontFamily: "Inter_400Regular", marginTop: 6 },
  label: { fontSize: 11, letterSpacing: 1, fontFamily: "Inter_700Bold", marginTop: 16, marginBottom: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  input: { marginTop: 10, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, fontFamily: "Inter_700Bold", marginBottom: 12 },
});
