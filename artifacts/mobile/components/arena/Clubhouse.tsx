import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import AvatarBackdrop from "@/components/avatar/AvatarBackdrop";
import AvatarDisplay from "@/components/AvatarDisplay";
import { Pressable } from "@/components/fx/Tap";
import KeyboardSheet from "@/components/KeyboardSheet";
import { Button, type IconName } from "@/components/ui";
import { BACKGROUNDS_BY_ID } from "@/constants/backgrounds";
import { useToast } from "@/context/ToastContext";
import { useCatalog } from "@/hooks/useCatalog";
import { useColors } from "@/hooks/useColors";
import { usePublicProfiles } from "@/hooks/usePublicProfiles";
import * as api from "@/lib/api";
import { HOUSE_BANNERS, HOUSE_SCENES, HOUSE_TROPHIES, type Clan } from "@/lib/arena";
import { haptic } from "@/lib/motion";

/** The clan's own place. Winning wars opens new scenes and banners; the shelf shows what it has done. */
export default function Clubhouse({ clan, stadiums, canEdit }: { clan: Clan; stadiums: number; canEdit: boolean }) {
  const c = useColors();
  const { byId } = useCatalog();
  const [edit, setEdit] = useState(false);
  const house = clan.house ?? { scene: "liquid_glass", banner: "plain" };
  const crew = Object.values(clan.members).sort((a, b) => a.joinedAt - b.joinedAt).slice(0, 5);
  const profiles = usePublicProfiles(crew.map((m) => m.uid));
  const next = [...HOUSE_SCENES.map((s) => ({ name: BACKGROUNDS_BY_ID.get(s.id)?.name ?? s.id, wins: s.wins })), ...HOUSE_BANNERS.map((b) => ({ name: `${b.name} banner`, wins: b.wins }))]
    .filter((u) => u.wins > clan.wins)
    .sort((a, b) => a.wins - b.wins)[0];
  const got = HOUSE_TROPHIES.filter((t) => t.has(clan, stadiums)).length;
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.room}>
        <View style={StyleSheet.absoluteFill}>
          <AvatarBackdrop id={house.scene} />
        </View>
        <View style={styles.banners} pointerEvents="none">
          <Banner clan={clan} kind={house.banner} />
          <Banner clan={clan} kind={house.banner} />
        </View>
        <View style={styles.crew} accessible accessibilityLabel={`In the clubhouse: ${crew.map((m) => m.name).join(", ")}`}>
          {crew.map((m) => (
            <View key={m.uid} style={{ flex: 1, height: 150 }}>
              <AvatarDisplay avatar={profiles[m.uid]?.avatar} equipped={profiles[m.uid]?.equipped} catalog={byId} size="sm" />
            </View>
          ))}
        </View>
      </View>
      {next ? (
        <View style={{ gap: 6 }}>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            {next.wins - clan.wins} more war {next.wins - clan.wins === 1 ? "win" : "wins"} to unlock {next.name}
          </Text>
          <View style={[styles.track, { backgroundColor: c.secondary }]}>
            <View style={{ width: `${(clan.wins / next.wins) * 100}%`, backgroundColor: clan.color }} />
          </View>
        </View>
      ) : null}
      <View style={styles.between}>
        <Text style={[styles.name, { color: c.foreground }]}>Trophy Shelf</Text>
        <Text style={[styles.sub, { color: c.mutedForeground }]}>{got} of {HOUSE_TROPHIES.length}</Text>
      </View>
      <View style={styles.shelf}>
        {HOUSE_TROPHIES.map((t) => {
          const has = t.has(clan, stadiums);
          return (
            <View key={t.id} accessible accessibilityLabel={`${t.name}, ${has ? "earned" : `not yet: ${t.how}`}`} style={[styles.trophy, { backgroundColor: has ? c.alpha("#F5B82E", 0.16) : c.secondary, borderColor: has ? c.alpha("#F5B82E", 0.6) : c.border }]}>
              <MaterialCommunityIcons name={t.icon} size={24} color={has ? "#D99A12" : c.subtleForeground} />
              <Text style={[styles.trophyName, { color: has ? c.foreground : c.mutedForeground }]} numberOfLines={1}>{t.name}</Text>
              <Text style={[styles.how, { color: c.mutedForeground }]} numberOfLines={2}>{t.how}</Text>
            </View>
          );
        })}
      </View>
      {canEdit ? <Button label="Change the Clubhouse" icon="palette" variant="secondary" onPress={() => setEdit(true)} /> : null}
      <Decorate visible={edit} clan={clan} house={house} onClose={() => setEdit(false)} />
    </View>
  );
}

/** A hanging pennant in the clan's color. */
function Banner({ clan, kind }: { clan: Clan; kind: string }) {
  const light = "rgba(255,255,255,0.82)";
  return (
    <View style={styles.banner}>
      <View style={[styles.cloth, { backgroundColor: clan.color }]}>
        {kind === "stripe" ? <View style={{ position: "absolute", left: 0, right: 0, bottom: 10, height: 6, backgroundColor: light }} /> : null}
        {kind === "split" ? <View style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: "50%", backgroundColor: "rgba(0,0,0,0.28)" }} /> : null}
        {kind === "chevron" ? <MaterialCommunityIcons name="chevron-double-up" size={22} color={light} style={{ position: "absolute", bottom: 0 }} /> : null}
        {kind === "star" || kind === "crown" ? <MaterialCommunityIcons name={kind} size={16} color="#FFD54A" style={{ position: "absolute", bottom: 5 }} /> : null}
        <MaterialCommunityIcons name={clan.icon as IconName} size={24} color="#FFFFFF" />
      </View>
      <View style={[styles.tail, { borderTopColor: clan.color }]} />
    </View>
  );
}

function Decorate({ visible, clan, house, onClose }: { visible: boolean; clan: Clan; house: { scene: string; banner: string }; onClose: () => void }) {
  const c = useColors();
  const { show } = useToast();
  // Shown at once; the clan document confirms it.
  const [pending, setPending] = useState<{ scene: string; banner: string } | null>(null);
  const now = pending ?? house;
  const choose = async (next: { scene: string; banner: string }) => {
    setPending(next);
    haptic.tick();
    try {
      await api.manageClan({ action: "house", ...next });
    } catch (e) {
      show({ kind: "warning", title: "That didn't change", body: api.friendlyError(e) });
    } finally {
      setPending(null);
    }
  };
  return (
    <KeyboardSheet visible={visible} onClose={onClose} glowColor={clan.color}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
        <Text style={[styles.name, { color: c.foreground }]}>Scene</Text>
        <View style={styles.grid}>
          {HOUSE_SCENES.map((s) => {
            const locked = s.wins > clan.wins;
            const name = BACKGROUNDS_BY_ID.get(s.id)?.name ?? s.id;
            return (
              <Pressable key={s.id} accessibilityRole="radio" accessibilityState={{ selected: now.scene === s.id, disabled: locked }} accessibilityLabel={`${name}${locked ? `, unlocks at ${s.wins} war wins` : ""}`} disabled={locked} onPress={() => void choose({ ...now, scene: s.id })} style={[styles.scene, { borderColor: now.scene === s.id ? c.primary : c.border }]}>
                <AvatarBackdrop id={s.id} />
                {locked ? (
                  <View style={styles.lock}>
                    <MaterialCommunityIcons name="lock" size={16} color="#FFFFFF" />
                    <Text style={styles.lockText}>{s.wins} wins</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.name, { color: c.foreground }]}>Banner</Text>
        <View style={styles.grid}>
          {HOUSE_BANNERS.map((b) => {
            const locked = b.wins > clan.wins;
            return (
              <Pressable key={b.id} accessibilityRole="radio" accessibilityState={{ selected: now.banner === b.id, disabled: locked }} accessibilityLabel={`${b.name} banner${locked ? `, unlocks at ${b.wins} war wins` : ""}`} disabled={locked} onPress={() => void choose({ ...now, banner: b.id })} style={[styles.pick, { borderColor: now.banner === b.id ? c.primary : c.border, opacity: locked ? 0.5 : 1 }]}>
                <Banner clan={clan} kind={b.id} />
                <Text style={[styles.sub, { color: c.mutedForeground }]}>{locked ? `${b.wins} wins` : b.name}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </KeyboardSheet>
  );
}

const styles = StyleSheet.create({
  room: { height: 270, borderRadius: 22, overflow: "hidden", justifyContent: "flex-end" },
  banners: { position: "absolute", left: 26, right: 26, top: 0, flexDirection: "row", justifyContent: "space-between" },
  banner: { alignItems: "center" },
  cloth: { width: 46, height: 66, alignItems: "center", paddingTop: 10 },
  tail: { width: 0, height: 0, borderLeftWidth: 23, borderRightWidth: 23, borderTopWidth: 14, borderLeftColor: "transparent", borderRightColor: "transparent" },
  crew: { flexDirection: "row", paddingHorizontal: 10, paddingBottom: 6 },
  track: { height: 8, borderRadius: 4, overflow: "hidden", flexDirection: "row" },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  name: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  shelf: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  trophy: { width: "31.5%", flexGrow: 1, borderRadius: 14, borderWidth: 1, padding: 10, alignItems: "center", gap: 3 },
  trophyName: { fontSize: 13, fontFamily: "Inter_700Bold" },
  how: { fontSize: 12, lineHeight: 15, fontFamily: "Inter_500Medium", textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  scene: { width: "31%", flexGrow: 1, height: 84, borderRadius: 12, borderWidth: 2, overflow: "hidden" },
  lock: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(5,12,22,0.68)", gap: 2 },
  lockText: { color: "#FFFFFF", fontSize: 12, fontFamily: "Inter_700Bold" },
  pick: { width: "31%", flexGrow: 1, borderRadius: 12, borderWidth: 2, alignItems: "center", paddingBottom: 6, gap: 4 },
});
