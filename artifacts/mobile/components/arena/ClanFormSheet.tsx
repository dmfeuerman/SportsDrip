import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import ClanBadge from "@/components/arena/ClanBadge";
import { Pressable, Switch } from "@/components/fx/Tap";
import KeyboardSheet from "@/components/KeyboardSheet";
import { Button, type IconName } from "@/components/ui";
import { useColors } from "@/hooks/useColors";
import * as api from "@/lib/api";
import { CLAN_COLORS, CLAN_ICONS, type Clan } from "@/lib/arena";
import { haptic } from "@/lib/motion";

/** Start a clan, or (with `clan`) change its badge, description and who can join. Names and tags are permanent. */
export default function ClanFormSheet({ visible, clan, onClose }: { visible: boolean; clan?: Clan | null; onClose: () => void }) {
  const c = useColors();
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [icon, setIcon] = useState<string>(CLAN_ICONS[0]);
  const [color, setColor] = useState<string>(CLAN_COLORS[5]);
  const [about, setAbout] = useState("");
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (!clan) return;
    setIcon(clan.icon);
    setColor(clan.color);
    setAbout(clan.about);
    setOpen(clan.open);
    // Only when it opens: live clan updates mustn't overwrite edits in progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const ok = !!clan || (name.trim().length >= 3 && /^[A-Z0-9]{2,5}$/.test(tag));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (clan) await api.manageClan({ action: "settings", icon, color, about: about.trim(), open });
      else await api.createClan({ name: name.trim(), tag, icon, color, about: about.trim(), open });
      haptic.success();
      onClose();
    } catch (e) {
      setError(api.friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const input = [styles.input, { color: c.foreground, backgroundColor: c.secondary, borderColor: c.border }];
  return (
    <KeyboardSheet visible={visible} onClose={onClose} glowColor={color}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
        <View style={styles.row}>
          <ClanBadge icon={icon} color={color} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: c.foreground }]} numberOfLines={1}>{clan?.name ?? (name.trim() || "New Clan")}</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{clan?.tag ?? (tag || "TAG")}</Text>
          </View>
        </View>
        {clan ? null : (
          <View style={styles.row}>
            <TextInput accessibilityLabel="Clan name" value={name} onChangeText={setName} placeholder="Clan name" placeholderTextColor={c.subtleForeground} maxLength={20} style={[input, { flex: 1, minWidth: 0 }]} />
            <TextInput
              accessibilityLabel="Clan tag"
              value={tag}
              onChangeText={(t) => setTag(t.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              placeholder="Tag"
              placeholderTextColor={c.subtleForeground}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={5}
              style={[input, { width: 92 }]}
            />
          </View>
        )}
        <TextInput accessibilityLabel="Description" value={about} onChangeText={setAbout} placeholder="Description (optional)" placeholderTextColor={c.subtleForeground} maxLength={120} style={input} />
        <View style={styles.grid}>
          {CLAN_ICONS.map((i) => (
            <Pressable
              key={i}
              accessibilityRole="radio"
              accessibilityLabel={i.replace(/-/g, " ")}
              accessibilityState={{ selected: icon === i }}
              onPress={() => setIcon(i)}
              style={[styles.swatch, { backgroundColor: icon === i ? c.alpha(color, 0.25) : c.secondary, borderColor: icon === i ? color : c.border }]}
            >
              <MaterialCommunityIcons name={i as IconName} size={22} color={icon === i ? color : c.mutedForeground} />
            </Pressable>
          ))}
        </View>
        <View style={styles.grid}>
          {CLAN_COLORS.map((h, n) => (
            <Pressable
              key={h}
              accessibilityRole="radio"
              accessibilityLabel={`Color ${n + 1}`}
              accessibilityState={{ selected: color === h }}
              hitSlop={4}
              onPress={() => setColor(h)}
              style={[styles.dot, { backgroundColor: h, borderColor: color === h ? c.foreground : "transparent" }]}
            />
          ))}
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: c.foreground }]}>Anyone Can Join</Text>
            <Text style={[styles.sub, { color: c.mutedForeground }]}>{open ? "Players looking for a clan can join yours" : "Only people with your code can join"}</Text>
          </View>
          <Switch accessibilityLabel="Anyone can join" value={open} onValueChange={setOpen} trackColor={{ false: c.border, true: c.league }} />
        </View>
        {error ? <Text style={[styles.sub, { color: c.negative }]}>{error}</Text> : null}
        <Button label={clan ? "Save" : "Start Clan"} variant="league" loading={busy} disabled={!ok || busy} onPress={() => void save()} />
      </ScrollView>
    </KeyboardSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 20, fontFamily: "Inter_900Black" },
  label: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  input: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16, fontFamily: "Inter_500Medium" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  swatch: { width: 44, height: 44, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  dot: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
});
