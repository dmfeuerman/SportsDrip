import { MaterialCommunityIcons } from "@expo/vector-icons";
import { doc, onSnapshot } from "firebase/firestore";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui";
import { useColors } from "@/hooks/useColors";
import * as api from "@/lib/api";
import { getDb } from "@/lib/firebase";
import { haptic } from "@/lib/motion";

type Team = { name: string; abbreviation: string; color: string };
interface Offer {
  creatorUid: string;
  creatorName: string;
  side: "home" | "away";
  stake: number;
  startsAt: number;
  home: Team;
  away: Team;
  status: "open" | "taken" | "cancelled";
  takerUid: string | null;
  takerName: string | null;
}

/** A "who's taking the other side?" offer in league chat: anyone else can take it until kickoff. */
export default function SideOfferChatCard({ offerId, uid, now }: { offerId: string; uid: string | null; now: number }) {
  const c = useColors();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const db = getDb();
    if (!db) return;
    return onSnapshot(doc(db, "sideOffers", offerId), (s) => setOffer(s.exists() ? (s.data() as Offer) : null), () => {});
  }, [offerId]);

  if (!offer) return null;
  const pick = offer.side === "home" ? offer.home : offer.away;
  const other = offer.side === "home" ? offer.away : offer.home;
  const mine = offer.creatorUid === uid;
  const started = offer.startsAt <= now;
  const pot = (offer.stake * 2).toLocaleString();

  const run = async (fn: () => Promise<unknown>) => {
    // Feedback on tap; the card updates when the server writes the offer.
    haptic.success();
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      haptic.error();
      setErr(api.friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const status =
    offer.status === "taken"
      ? `${offer.takerUid === uid ? "You" : offer.takerName ?? "Someone"} took ${other.abbreviation}. ${pot} credits in the pot.`
      : offer.status === "cancelled"
        ? "Offer withdrawn."
        : started
          ? "Closed at kickoff. Nobody took it."
          : null;

  return (
    <View style={[styles.card, { borderColor: c.alpha(c.league, 0.5), backgroundColor: c.alpha(c.league, 0.1) }]}>
      <View style={styles.row}>
        <MaterialCommunityIcons name="sword-cross" size={16} color={c.league} />
        <Text style={[styles.title, { color: c.foreground }]}>
          {pick.abbreviation} vs {other.abbreviation}
        </Text>
      </View>
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        {mine ? "You have" : `${offer.creatorName} has`} {pick.name}. {offer.stake.toLocaleString()} credits each to take {other.name}, winner takes {pot}.
      </Text>
      {status ? (
        <Text style={[styles.body, { color: offer.status === "taken" ? c.positive : c.subtleForeground }]}>{status}</Text>
      ) : mine ? (
        <Button label="Withdraw offer" size="sm" variant="secondary" loading={busy} onPress={() => run(() => api.cancelSideOffer({ offerId }))} />
      ) : (
        <Button label={`Take ${other.abbreviation} for ${offer.stake.toLocaleString()}`} size="sm" variant="league" loading={busy} onPress={() => run(() => api.takeSideOffer({ offerId }))} />
      )}
      {err ? <Text accessibilityRole="alert" style={[styles.body, { color: c.negative }]}>{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8, marginTop: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 14, fontFamily: "Inter_700Bold" },
  body: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
});
