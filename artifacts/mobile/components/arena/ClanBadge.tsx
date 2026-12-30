import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { View } from "react-native";
import type { IconName } from "@/components/ui";
import { useColors } from "@/hooks/useColors";

export default function ClanBadge({ icon, color, size = 44 }: { icon: string; color: string; size?: number }) {
  const c = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: c.alpha(color, 0.2),
        borderWidth: 1.5,
        borderColor: c.alpha(color, 0.75),
      }}
    >
      <MaterialCommunityIcons name={icon as IconName} size={size * 0.55} color={color} />
    </View>
  );
}
