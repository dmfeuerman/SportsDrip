import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { LiquidGlass } from "@/components/ui/LiquidGlass";
import { AD_REWARD_DISPLAY } from "@/constants/ads";
import { useColors } from "@/hooks/useColors";
import { useBonusVideo } from "@/hooks/useBonusVideo";

/**
 * "Watch a video for credits", wherever credits run short: a small pill next
 * to a balance, or a full-width row under a "not enough credits" message.
 * Renders nothing when ads are off or today's videos are used up.
 */
export default function EarnCreditsButton({
  variant = "pill",
  glass = true,
  onScene = false,
  style,
}: {
  variant?: "pill" | "row";
  glass?: boolean;
  onScene?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const v = useBonusVideo();
  if (!v.available || (v.done && !v.note)) return null;
  return variant === "pill" ? (
    <Pill v={v} glass={glass} onScene={onScene} style={style} />
  ) : (
    <Row v={v} glass={glass} style={style} />
  );
}

type V = ReturnType<typeof useBonusVideo>;

function Pill({ v, glass, onScene, style }: { v: V; glass: boolean; onScene: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const busy = v.crediting || (!v.ready && !v.button.onPress);
  const iconColor = onScene ? "#FFD54A" : c.primary;
  const textColor = onScene ? "#FFFFFF" : c.primary;

  const inner = (
    <>
      {v.crediting ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : (
        <MaterialCommunityIcons name="play-circle" size={15} color={iconColor} />
      )}
      <Text style={[styles.pillText, { color: textColor }]}>+{AD_REWARD_DISPLAY.credits}</Text>
    </>
  );

  return (
    <Pressable
      onPress={v.ready ? v.watch : v.button.onPress}
      disabled={!v.button.onPress}
      accessibilityRole="button"
      accessibilityLabel={`Watch a video for ${AD_REWARD_DISPLAY.credits} free credits`}
      hitSlop={8}
      style={({ pressed }) => [{ opacity: pressed ? 0.72 : busy ? 0.6 : 1 }, style]}
    >
      {glass ? (
        <LiquidGlass
          variant="pill"
          interactive
          tintColor={
            onScene
              ? "rgba(255, 255, 255, 0.14)"
              : c.isDark
                ? c.alpha(c.primary, 0.18)
                : c.alpha(c.primary, 0.14)
          }
          borderColor={
            onScene
              ? "rgba(255, 255, 255, 0.28)"
              : c.isDark
                ? c.alpha(c.primary, 0.48)
                : c.alpha(c.primary, 0.36)
          }
          contentStyle={styles.pillGlass}
        >
          {inner}
        </LiquidGlass>
      ) : (
        <View style={[styles.pill, { backgroundColor: c.primarySoft, borderColor: c.alpha(c.primary, 0.45) }]}>
          {inner}
        </View>
      )}
    </Pressable>
  );
}

function Row({ v, glass, style }: { v: V; glass: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const { button, note } = v;
  const inner = (
    <>
      {button.loading ? (
        <ActivityIndicator size="small" color={c.primary} />
      ) : (
        <MaterialCommunityIcons name={v.done ? "check" : "play-circle"} size={18} color={c.primary} />
      )}
      <Text style={[styles.rowText, { color: c.primary }]}>
        {v.ready ? `Short on credits? Watch a video for +${AD_REWARD_DISPLAY.credits}` : button.label}
      </Text>
    </>
  );

  return (
    <View style={[styles.rowWrap, style]}>
      <Pressable
        onPress={button.onPress}
        disabled={button.disabled}
        accessibilityRole="button"
        style={({ pressed }) => [{ opacity: pressed ? 0.75 : button.disabled ? 0.6 : 1 }]}
      >
        {glass ? (
          <LiquidGlass
            variant="tile"
            interactive
            radius={14}
            tintColor={c.isDark ? c.alpha(c.primary, 0.16) : c.alpha(c.primary, 0.12)}
            borderColor={c.isDark ? c.alpha(c.primary, 0.44) : c.alpha(c.primary, 0.34)}
            contentStyle={styles.rowGlass}
          >
            {inner}
          </LiquidGlass>
        ) : (
          <View style={[styles.row, { backgroundColor: c.primarySoft, borderColor: c.alpha(c.primary, 0.45) }]}>
            {inner}
          </View>
        )}
      </Pressable>
      {note ? (
        <Text style={[styles.note, { color: note.tone === "ok" ? c.positive : c.mutedForeground }]}>{note.text}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1 },
  pillGlass: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6 },
  pillText: { fontSize: 13, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  rowWrap: { gap: 6 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1 },
  rowGlass: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 11, paddingHorizontal: 14 },
  rowText: { fontSize: 13, fontFamily: "Inter_700Bold", flexShrink: 1 },
  note: { fontSize: 13, fontFamily: "Inter_500Medium", textAlign: "center" },
});
