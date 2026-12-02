import React, { useId } from "react";
import { Text, useColorScheme, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";

export const BRAND = {
  felt: "#0F5A3F",
  deepFelt: "#062A1D",
  surface: "#063020",
  gold: "#F5C542",
  cream: "#FAF2D2",
  muted: "#9FB8AC",
} as const;

const NOTCHES = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * The chunky 2026 "House Chip" mark: satin-gold poker chip with 8 flush cream notches,
 * recessed inner bevel ring, deep-emerald center disc, chunky rounded symmetrical house,
 * and a centered dark-emerald lightning bolt. `tile` draws the full-bleed app-icon square behind it.
 */
export function HouseMark({ size = 96, tile = false }: { size?: number; tile?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (k: string) => `hm_${uid}_${k}`;
  return (
    <Svg width={size} height={size} viewBox={tile ? "0 0 1024 1024" : "104 104 816 816"}>
      <Defs>
        <RadialGradient id={id("bg")} cx="50%" cy="46%" r="65%">
          <Stop offset="0%" stopColor="#0A3D29" />
          <Stop offset="100%" stopColor="#042116" />
        </RadialGradient>
        <LinearGradient id={id("chip")} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor="#F9DF8B" />
          <Stop offset="28%" stopColor="#F2C23B" />
          <Stop offset="76%" stopColor="#E6AE22" />
          <Stop offset="100%" stopColor="#CE9212" />
        </LinearGradient>
        <LinearGradient id={id("notch")} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor="#FFFDF2" />
          <Stop offset="100%" stopColor="#EFE4BA" />
        </LinearGradient>
        <LinearGradient id={id("bevel")} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor="#BA830E" />
          <Stop offset="50%" stopColor="#D9A01C" />
          <Stop offset="100%" stopColor="#F7D97A" />
        </LinearGradient>
        <RadialGradient id={id("disc")} cx="50%" cy="42%" r="58%">
          <Stop offset="0%" stopColor="#0A402B" />
          <Stop offset="100%" stopColor="#052619" />
        </RadialGradient>
        <LinearGradient id={id("house")} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor="#F7CE4E" />
          <Stop offset="100%" stopColor="#DFA419" />
        </LinearGradient>
        <LinearGradient id={id("sheen")} x1="50%" y1="0%" x2="50%" y2="55%">
          <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </LinearGradient>
        <ClipPath id={id("chipClip")}>
          <Circle cx={512} cy={512} r={392} />
        </ClipPath>
      </Defs>

      {tile ? <Rect width={1024} height={1024} fill={`url(#${id("bg")})`} /> : null}

      {/* Soft grounded shadow under chip */}
      <Circle cx={512} cy={526} r={392} fill="#000000" opacity={0.32} />

      {/* Outer chunky gold poker chip + 8 flush cream notches */}
      <G clipPath={`url(#${id("chipClip")})`}>
        <Circle cx={512} cy={512} r={392} fill={`url(#${id("chip")})`} />
        <G fill={`url(#${id("notch")})`}>
          {NOTCHES.map((deg) => (
            <Rect
              key={deg}
              x={452}
              y={104}
              width={120}
              height={102}
              rx={22}
              transform={`rotate(${deg} 512 512)`}
            />
          ))}
        </G>
        {/* Subtle satin top sheen */}
        <Circle cx={512} cy={512} r={392} fill={`url(#${id("sheen")})`} />
      </G>

      {/* Recessed inner bevel ring */}
      <Circle cx={512} cy={512} r={272} fill={`url(#${id("bevel")})`} />
      <Circle cx={512} cy={512} r={248} fill={`url(#${id("disc")})`} />

      {/* Subtle shadow under house */}
      <Path
        d="M512 365 Q522 365 530 372 L656 482 Q668 492 664 506 Q660 518 645 518 L630 518 L630 626 Q630 652 604 652 L420 652 Q394 652 394 626 L394 518 L379 518 Q364 518 360 506 Q356 492 368 482 L494 372 Q502 365 512 365 Z"
        fill="#000000"
        opacity={0.28}
        transform="translate(0, 10)"
      />

      {/* Chunky rounded symmetrical gold house */}
      <Path
        d="M512 365 Q522 365 530 372 L656 482 Q668 492 664 506 Q660 518 645 518 L630 518 L630 626 Q630 652 604 652 L420 652 Q394 652 394 626 L394 518 L379 518 Q364 518 360 506 Q356 492 368 482 L494 372 Q502 365 512 365 Z"
        fill={`url(#${id("house")})`}
      />

      {/* Centered dark-emerald lightning bolt (fully inside house, clear of bottom edge) */}
      <Path
        d="M532 434 L468 524 Q462 533 472 536 L508 536 L488 606 Q485 616 496 610 L558 518 Q564 509 554 506 L518 506 L542 440 Q545 430 532 434 Z"
        fill={BRAND.surface}
      />
    </Svg>
  );
}

/** Mark stacked over the HOUSE / MONEY wordmark. */
export default function HouseLogo({
  size = 112,
  tagline,
  variant,
}: {
  size?: number;
  tagline?: string;
  variant?: "dark" | "light";
}) {
  const scheme = useColorScheme();
  const onLight = (variant ?? (scheme === "light" ? "light" : "dark")) === "light";
  const s = size / 112;
  return (
    <View style={{ alignItems: "center" }}>
      <HouseMark size={size} />
      <Text
        style={{ marginTop: 16 * s, fontFamily: "Inter_900Black", fontSize: 20 * s, letterSpacing: 4 * s, color: onLight ? BRAND.deepFelt : BRAND.cream }}
      >
        HOUSE
      </Text>
      <Text
        style={{
          fontFamily: "Inter_900Black",
          fontSize: 48 * s,
          lineHeight: 52 * s,
          letterSpacing: 2 * s,
          color: onLight ? BRAND.felt : BRAND.gold,
        }}
      >
        MONEY
      </Text>
      {tagline ? (
        <Text style={{ marginTop: 6 * s, fontFamily: "Inter_500Medium", fontSize: 14 * s, color: onLight ? "#5B6F65" : BRAND.muted }}>{tagline}</Text>
      ) : null}
    </View>
  );
}
