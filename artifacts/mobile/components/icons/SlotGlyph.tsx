import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import Svg, { Path } from "react-native-svg";
import { SLOT_ICONS } from "@/types/catalog";

/**
 * A slot's icon. Material Community Icons has no jacket (its outerwear stand-in
 * was a coat rack), so jackets get their own: a zip-up bomber, drawn in the
 * same 24-unit grid and filled style as the rest.
 */
export function JacketIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* Left and right fronts, a zip's width apart; ribbed cuffs and hem as notches. */}
      <Path fill={color} d="M11.35 4.6C10.1 4.3 9.4 3.6 9.1 2.6L6.8 3.2 2.6 6.6 4.2 13.4 6.3 12.6V19.2H11.35ZM6.3 19.9H11.35V21.4H6.3Z" />
      <Path fill={color} d="M12.65 4.6C13.9 4.3 14.6 3.6 14.9 2.6L17.2 3.2 21.4 6.6 19.8 13.4 17.7 12.6V19.2H12.65ZM12.65 19.9H17.7V21.4H12.65Z" />
    </Svg>
  );
}

export default function SlotGlyph({ slot, size, color }: { slot: string; size: number; color: string }) {
  if (slot === "outerwear") return <JacketIcon size={size} color={color} />;
  return <MaterialCommunityIcons name={(SLOT_ICONS as Record<string, string>)[slot] as never} size={size} color={color} />;
}
