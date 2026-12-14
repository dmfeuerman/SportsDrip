import { AVATAR_ASSETS } from "./assetRegistry.generated";
import type { AvatarAssetEntry } from "./spec";

export const STANDALONE_BASE_KEY = "superhero_male";

const STANDALONE_BASE_ENTRY: AvatarAssetEntry = {
  module: require("@/assets/avatar/superhero_male.glb"),
  kind: "base",
  version: 1,
  bytes: 1855078,
};

export function baseEntry(_key: string | undefined): { key: string; entry: AvatarAssetEntry } {
  return { key: STANDALONE_BASE_KEY, entry: STANDALONE_BASE_ENTRY };
}

export function assetEntry(key: string): AvatarAssetEntry | undefined {
  if (key === STANDALONE_BASE_KEY) return STANDALONE_BASE_ENTRY;
  return AVATAR_ASSETS[key];
}
