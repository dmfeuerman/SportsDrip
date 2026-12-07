import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/fx/Tap";
import TrophyArt from "@/components/TrophyArt";
import type { TrophyPiece } from "@/components/TrophyDetailModal";
import { METALS } from "@/constants/achievements";

const WOOD = { hi: "#7A4B28", mid: "#5A3418", lo: "#2E1A0B" };

/** A one-trophy display case (same wood, glass and spotlight as the Trophy Case screen) for the pinned trophy. */
export default function FeaturedTrophyCase({ piece, onPress }: { piece: TrophyPiece; onPress: () => void }) {
  const metal = METALS[piece.metal];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Featured trophy: ${piece.title}. View details`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1 })}
    >
      <LinearGradient colors={[WOOD.hi, WOOD.mid, WOOD.lo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cabinet}>
        <View style={styles.crown}>
          <LinearGradient colors={[METALS.gold.hi, METALS.gold.mid]} style={styles.nameplate}>
            <Text style={styles.nameplateText}>FEATURED TROPHY</Text>
          </LinearGradient>
        </View>
        <View style={styles.glass}>
          <LinearGradient colors={["#1B2230", "#0D1118", "#080A0F"]} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={["rgba(255,236,190,0.26)", "rgba(255,236,190,0)"]} style={styles.spot} />
          <View style={styles.stage}>
            <TrophyArt design={piece.design} metal={piece.metal} earned icon={piece.icon} size={104} uid={`case_${piece.key}`} />
          </View>
          <View style={styles.plankWrap}>
            <LinearGradient colors={[WOOD.hi, WOOD.mid]} style={styles.plankTop} />
            <LinearGradient colors={[WOOD.mid, WOOD.lo]} style={styles.plankFront} />
          </View>
          <View style={styles.plateRow}>
            <LinearGradient colors={[metal.hi, metal.mid]} style={styles.plate}>
              <Text style={styles.plateTitle} numberOfLines={1}>
                {piece.title}
              </Text>
              {piece.sub ? (
                <Text style={styles.plateSub} numberOfLines={1}>
                  {piece.sub}
                </Text>
              ) : null}
            </LinearGradient>
          </View>
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.08)", "rgba(255,255,255,0)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0.6 }}
            locations={[0.25, 0.4, 0.55]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cabinet: { borderRadius: 18, padding: 8, paddingTop: 0, shadowColor: "#000", shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  crown: { alignItems: "center", paddingVertical: 8 },
  nameplate: { paddingHorizontal: 14, paddingVertical: 4, borderRadius: 4 },
  nameplateText: { color: "#4A2C05", fontSize: 12, letterSpacing: 2.5, fontFamily: "Inter_900Black" },
  glass: { borderRadius: 12, overflow: "hidden", paddingTop: 14, paddingBottom: 12, borderWidth: 2, borderColor: "rgba(0,0,0,0.5)" },
  spot: { position: "absolute", top: 0, left: "20%", right: "20%", height: 180, borderBottomLeftRadius: 160, borderBottomRightRadius: 160 },
  stage: { alignItems: "center" },
  plankWrap: { marginTop: -2 },
  plankTop: { height: 6 },
  plankFront: { height: 10, borderBottomWidth: 1, borderBottomColor: "rgba(0,0,0,0.6)" },
  plateRow: { alignItems: "center", marginTop: 10, paddingHorizontal: 16 },
  plate: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 4, alignItems: "center", maxWidth: "100%" },
  plateTitle: { color: "#2A1A06", fontSize: 16, fontFamily: "Inter_900Black", letterSpacing: 0.3 },
  plateSub: { color: "rgba(42,26,6,0.72)", fontSize: 12, fontFamily: "Inter_700Bold", marginTop: 1 },
});
