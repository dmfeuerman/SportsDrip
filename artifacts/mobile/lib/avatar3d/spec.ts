/**
 * Runtime half of the avatar contract. The authoring half (bone positions,
 * layer offsets, how assets are built) is scripts/avatar/rig.mjs; this file
 * holds only what the renderer needs.
 */
import type { HairMode, Slot } from "./avatarRules";
export { DEFAULT_BASE } from "./avatarRules";
export type { HairMode } from "./avatarRules";

export const RIG_ID = "sd_rig_v3";

export interface AvatarAssetEntry {
  module: number;
  /** base character, garment template, or an appearance part (one hairstyle / facial-hair style). */
  kind: "base" | "garment" | "hair" | "facialHair" | "tattoo";
  version: number;
  slot?: Slot;
  hairMode?: HairMode | null;
  excludes?: Slot[];
  bytes: number;
}

/** Appearance parts load per look: one hairstyle and one facial-hair style at a time.
 *  Each hairstyle GLB ships its own cropped `Hair_capped` / `Hair_covered` / `Hair_helmet` variants
 *  so wearing a hat preserves that hairstyle below the rim instead of swapping to a single default. */
export const hairAssetKey = (style: string | undefined | null, _hairMode?: HairMode | null) =>
  style && style !== "bald" ? `hair_${style}` : null;
/**
 * Tattoo overlays on the hero rig (skinned decals fitted to Superhero_Male): which bundled overlay a
 * tattoo spot shows. Spots without an overlay of their own share the nearest one.
 */
export const TATTOO_OVERLAY: Record<string, string> = {
  forearmL: "tattoo_sleeve_l",
  upperArmL: "tattoo_sleeve_l",
  forearmR: "tattoo_sleeve_r",
  upperArmR: "tattoo_sleeve_r",
  chest: "tattoo_chest",
  neck: "tattoo_neck",
};

export const facialHairAssetKey = (style: string | undefined | null) => (style && style !== "none" ? `beard_${style}` : null);

/** Camera framings, in the avatar's rest-pose metres (sd_base_v3: 1.78 tall, eyes at 1.64). */
export type Focus = "full" | "head" | "hairSide" | "torso" | "legs" | "feet" | "reaction" | "hero" | "homeHero" | "dance";

export const FOCUS: Record<Focus, { target: [number, number, number]; distance: number; height: number; yaw?: number }> = {
  full: { target: [0, 0.88, 0], distance: 4.15, height: 0.03 },
  /** Head and top of the shoulders, the head in the upper third with room for a hat. */
  head: { target: [0, 1.53, 0], distance: 1.5, height: 0.03 },
  /** Close on the head, turned to a near-profile so the hair reads from the side. */
  hairSide: { target: [0, 1.55, 0], distance: 1.6, height: 0.06, yaw: 1.15 },
  torso: { target: [0, 1.24, 0], distance: 2.35, height: 0.05 },
  legs: { target: [0, 0.55, 0], distance: 2.4, height: 0.05 },
  feet: { target: [0, 0.12, 0], distance: 1.45, height: 0.13 },
  /** Knees to raised hands: bet-result reactions (fist pumps, hands to the face). */
  reaction: { target: [0, 1.18, 0], distance: 3.2, height: 0.05 },
  /** Head to toe filling the hero card cleanly (Player Card / Profile). */
  hero: { target: [0, 0.87, 0], distance: 4.05, height: 0.03 },
  /** Larger head-to-toe framing for the Home screen hero stage, sitting cleanly below the top bar. */
  homeHero: { target: [0, 0.87, 0], distance: 4.05, height: 0.03 },
  /** Floor to raised hands with headroom for the tallest build: a stage that exists to show a dance (taunts). */
  dance: { target: [0, 1.12, 0], distance: 5.5, height: 0.03 },
};

export const CAMERA_FOV = 28;
const TAN_HALF_FOV = Math.tan((CAMERA_FOV * Math.PI) / 360);

/** Pixel Y inside a stage of height `stageH` where the avatar's shoes (world y = 0) project. */
export function avatarFeetY(focus: Focus, stageH: number, insets: { top: number; bottom: number }): number {
  const f = FOCUS[focus];
  const visible = Math.max(stageH * 0.18, stageH - insets.top - insets.bottom);
  return insets.top + visible * (0.5 + f.target[1] / (2 * f.distance * TAN_HALF_FOV));
}

type Framing3 = (typeof FOCUS)[Focus];

/** Where a category's framing sits on the manual zoom path. */
export function focusToZoom(f: Focus): number {
  return f === "head" || f === "hairSide" ? 2 : f === "torso" ? 1 : 0;
}

/** Continuous framing along full body (0) → torso (1) → face (2), for pinch and wheel. */
export function zoomFraming(z: number): Framing3 {
  const [a, b, t] = z <= 1 ? [FOCUS.full, FOCUS.torso, z] : [FOCUS.torso, FOCUS.head, z - 1];
  const m = (x: number, y: number) => x + (y - x) * t;
  return {
    target: [m(a.target[0], b.target[0]), m(a.target[1], b.target[1]), m(a.target[2], b.target[2])],
    distance: m(a.distance, b.distance),
    height: m(a.height, b.height),
  };
}

/** Portrait framings rendered offscreen for small avatars. */
export type Framing = "bust" | "full" | "hero";
export const PORTRAIT_SIZE = { width: 256, height: 320 } as const;
/** The large full-body still at the top of Home: same 4:5 frame, more pixels. */
export const HERO_SIZE = { width: 480, height: 600 } as const;
export const PORTRAIT_FOCUS: Record<Framing, { target: [number, number, number]; distance: number; height: number }> = {
  bust: { target: [0, 1.53, 0], distance: 1.62, height: 0.04 },
  full: { target: [0, 0.9, 0], distance: 4.6, height: 0.04 },
  hero: { target: [0, 0.83, 0], distance: 4.65, height: 0.04 },
};

export const SLOT_FOCUS: Record<Slot, Focus> = {
  hat: "head",
  eyewear: "head",
  top: "torso",
  outerwear: "torso",
  bottom: "legs",
  shoes: "feet",
  accessory: "torso",
};
