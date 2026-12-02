import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/fx/Tap";
import KeyboardSheet from "@/components/KeyboardSheet";
import { useColors } from "@/hooks/useColors";
import { haptic } from "@/lib/motion";

export interface ChatPlusAction {
  key: string;
  label: string;
  sub?: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  onPress: () => void;
}

/** The composer's + menu: send a dance move, request or send a loan, and so on. */
export default function ChatPlusMenu({
  visible,
  onClose,
  actions,
}: {
  visible: boolean;
  onClose: () => void;
  actions: ChatPlusAction[];
}) {
  const c = useColors();
  return (
    <KeyboardSheet visible={visible} onClose={onClose}>
      <View style={styles.body}>
        {actions.map((a) => (
          <Pressable
            key={a.key}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            onPress={() => {
              haptic.tick();
              onClose();
              // Let this sheet finish closing before the next one opens.
              setTimeout(a.onPress, 250);
            }}
            style={({ pressed }) => [styles.row, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.8 : 1 }]}
          >
            <View style={[styles.icon, { backgroundColor: c.alpha(c.primary, 0.14) }]}>
              <MaterialCommunityIcons name={a.icon} size={22} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: c.foreground }]}>{a.label}</Text>
              {a.sub ? <Text style={[styles.sub, { color: c.mutedForeground }]}>{a.sub}</Text> : null}
            </View>
            <MaterialCommunityIcons name="chevron-right" size={18} color={c.mutedForeground} />
          </Pressable>
        ))}
      </View>
    </KeyboardSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  sub: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 2 },
});
