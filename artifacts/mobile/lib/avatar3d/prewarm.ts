import { normalizeAvatar } from "@/constants/avatarOptions";
import type { AvatarConfig } from "@/types/avatar";
import { baseEntry } from "./assets";
import { AvatarRig } from "./avatarRig";
import { loadAsset } from "./loader";
import { loadGarments, loadParts } from "./useAvatarAssets";
import { resolveOutfit } from "./outfit";
import type { CatalogItem } from "@/types/catalog";

/**
 * Gets a just-created character ready before it's first shown: body and hair
 * read into memory and the tutorial's shiver solved for that body, so the
 * BRRRRR card on Home draws it straight away. No GL work: the rig is built
 * off-screen only to solve the clip, then thrown away.
 */
export async function prewarmLook(avatar: Partial<AvatarConfig> | null | undefined, moves: string[] = ["shiver_loop"]) {
  if (!avatar) return;
  const look = normalizeAvatar(avatar);
  try {
    const [base, parts] = await Promise.all([loadAsset({ key: baseEntry(look.base, look.bodyFrame).key }), loadParts(look)]);
    const rig = new AvatarRig(base);
    rig.setAppearance(look, parts);
    for (const m of moves) rig.warmMove(m);
    rig.dispose();
  } catch {
    // Best effort: the stage loads it normally.
  }
}

/**
 * Reads the 3D garments for these catalog items into memory, one at a time and
 * in order (what's on screen first), so trying one on is instant. Returns a
 * cancel: switching shop category stops the old list after its current file.
 */
export function prefetchItems(items: CatalogItem[], catalog: Map<string, CatalogItem>): () => void {
  let alive = true;
  void (async () => {
    for (const item of items) {
      if (!alive) return;
      const pieces = resolveOutfit({ [item.slot]: item.id } as never, catalog).pieces;
      await loadGarments(pieces).catch(() => undefined);
    }
  })();
  return () => {
    alive = false;
  };
}
