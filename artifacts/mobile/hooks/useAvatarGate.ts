import { useEffect, useState } from "react";
import { normalizeAvatar } from "@/constants/avatarOptions";
import { loadGarments, loadParts } from "@/lib/avatar3d/useAvatarAssets";
import { loadAsset } from "@/lib/avatar3d/loader";
import { baseEntry } from "@/lib/avatar3d/assets";
import { resolveOutfit } from "@/lib/avatar3d/outfit";
import { useAvatarDrawn } from "@/lib/bootSignal";
import { bootTimeLeft } from "@/lib/bootGate";
import { FACIAL_HAIR, HAIR_STYLES } from "@/constants/avatarOptions";
import { assetEntry } from "@/lib/avatar3d/assets";
import { facialHairAssetKey, hairAssetKey } from "@/lib/avatar3d/spec";
import { STARTER_ITEMS } from "@/lib/tour/tours";

/**
 * After launch, everything else the avatar can wear is read into memory once,
 * one file at a time (so a garment the player taps never waits behind more than
 * one background file): the starter kit, everything they own, and every
 * hairstyle / facial hair. Trying things on and new stages are then instant.
 */
let warmed = "";
async function warmAvatarAssets(owned: string[], catalog: Map<string, any>, bodyFrame?: "masc" | "fem") {
  const key = `${bodyFrame ?? "masc"}|${owned.slice().sort().join(",")}`;
  if (warmed === key || !catalog.size) return;
  warmed = key;
  const ids = [...new Set([...STARTER_ITEMS, ...owned])];
  for (const id of ids) {
    const item = catalog.get(id);
    if (!item) continue;
    const pieces = resolveOutfit({ [item.slot]: id } as never, catalog).pieces;
    await loadGarments(pieces, bodyFrame).catch(() => undefined);
  }
  const parts = [
    ...HAIR_STYLES.map((h) => hairAssetKey(h.id)),
    "hair_under_hat",
    ...FACIAL_HAIR.map((f) => facialHairAssetKey(f.id)),
  ].filter((k): k is string => !!k && !!assetEntry(k));
  for (const k of [...new Set(parts)]) await loadAsset({ key: k }).catch(() => undefined);
}

export const AVATAR_LOAD_TIMEOUT_MS = 20_000;

/**
 * Holds the splash until the signed-in player's avatar (base body, hair and
 * every equipped garment) is downloaded and the live character has drawn with
 * that look, or until 20 seconds have passed.
 */
export function useAvatarGate(
  avatar: unknown,
  equipped: Record<string, string | null | undefined> | null | undefined,
  catalog: Map<string, any>,
  catalogLoading: boolean,
  profileLoaded: boolean,
  owned: string[] = []
): boolean {
  const [timedOut, setTimedOut] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const drawn = useAvatarDrawn();

  useEffect(() => {
    // Never outlast the launch loading screen's 30s ceiling.
    const t = setTimeout(() => setTimedOut(true), Math.min(AVATAR_LOAD_TIMEOUT_MS, bootTimeLeft()));
    return () => clearTimeout(t);
  }, []);

  const hasAvatar = !!avatar;
  const key = JSON.stringify([avatar ?? null, equipped ?? {}]);

  useEffect(() => {
    if (!profileLoaded || loaded) return;
    if (!hasAvatar) {
      setLoaded(true);
      return;
    }
    if (catalogLoading) return;
    let alive = true;
    const look = normalizeAvatar(avatar as never);
    const outfit = resolveOutfit(equipped ?? {}, catalog);
    Promise.all([loadAsset({ key: baseEntry(look.base, look.bodyFrame).key }), loadParts(look, outfit.hairMode), loadGarments(outfit.pieces, look.bodyFrame)])
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, profileLoaded, catalogLoading, loaded]);

  const ownedKey = owned.join(",");
  useEffect(() => {
    if (!loaded || catalogLoading) return;
    const frame = hasAvatar ? normalizeAvatar(avatar as never).bodyFrame : undefined;
    // Let the first screen settle before reading the rest.
    const t = setTimeout(() => void warmAvatarAssets(owned, catalog, frame), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, catalogLoading, ownedKey]);

  return timedOut || (loaded && (!hasAvatar || drawn));
}
