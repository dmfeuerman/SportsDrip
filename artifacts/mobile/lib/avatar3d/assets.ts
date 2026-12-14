import { AVATAR_ASSETS } from "./assetRegistry.generated";
import { DEFAULT_BASE, LEGACY_BASE } from "./avatarRules";
import type { AvatarAssetEntry } from "./spec";

export function baseEntry(key: string | undefined): { key: string; entry: AvatarAssetEntry } {
  const want = key ? (LEGACY_BASE[key] ?? key) : DEFAULT_BASE;
  const k = AVATAR_ASSETS[want]?.kind === "base" ? want : DEFAULT_BASE;
  return { key: k, entry: AVATAR_ASSETS[k]! };
}

export function assetEntry(key: string): AvatarAssetEntry | undefined {
  return AVATAR_ASSETS[key];
}
