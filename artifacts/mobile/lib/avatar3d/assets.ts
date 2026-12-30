import { AVATAR_ASSETS } from "./assetRegistry.generated";
import { DEFAULT_BASE, FEMALE_BASE, LEGACY_BASE, type BodyFrame } from "./avatarRules";
import type { AvatarAssetEntry } from "./spec";

export function baseEntry(key: string | undefined, bodyFrame?: BodyFrame): { key: string; entry: AvatarAssetEntry } {
  let want = key ? (LEGACY_BASE[key] ?? key) : DEFAULT_BASE;
  if (bodyFrame === "fem" && want === DEFAULT_BASE) want = FEMALE_BASE;
  else if (bodyFrame === "masc" && want === FEMALE_BASE) want = DEFAULT_BASE;
  const k = AVATAR_ASSETS[want]?.kind === "base" ? want : DEFAULT_BASE;
  return { key: k, entry: AVATAR_ASSETS[k]! };
}

export function assetEntry(key: string): AvatarAssetEntry | undefined {
  return AVATAR_ASSETS[key];
}
