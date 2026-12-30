import { useEffect, useMemo, useRef, useState } from "react";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AvatarConfig, Equipped } from "@/types/avatar";
import type { CatalogItem } from "@/types/catalog";
import { assetEntry, baseEntry } from "./assets";
import type { AppearanceParts, GarmentSource } from "./avatarRig";
import { loadAsset, peekAsset, type AssetRef } from "./loader";
import { pieceLook, resolveOutfit, type OutfitPiece, type ResolvedOutfit } from "./outfit";
import { facialHairAssetKey, hairAssetKey, type HairMode } from "./spec";

export function useResolvedOutfit(equipped: Equipped, catalog: Map<string, CatalogItem>): ResolvedOutfit {
  // Key order varies between the phone's copy and the server's: don't re-resolve for that.
  const sig = Object.keys(equipped)
    .sort()
    .map((k) => `${k}=${equipped[k as keyof Equipped] ?? ""}`)
    .join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => resolveOutfit(equipped, catalog), [sig, catalog]);
}

export const pieceRef = (
  p: Pick<OutfitPiece, "template" | "url" | "version">,
  bodyFrame?: AvatarConfig["bodyFrame"]
): AssetRef => {
  if (p.template) {
    const femKey = `${p.template}_fem`;
    return { key: bodyFrame === "fem" && assetEntry(femKey) ? femKey : p.template };
  }
  return { url: p.url!, version: p.version ?? null };
};

const warned = new Set<string>();

/** Loads every garment in `pieces`; ones that fail are left out (and logged once). */
export async function loadGarments(
  pieces: OutfitPiece[],
  bodyFrame?: AvatarConfig["bodyFrame"]
): Promise<GarmentSource[]> {
  const out = await Promise.all(
    pieces.map(async (piece) => {
      try {
        return { piece, gltf: await loadAsset(pieceRef(piece, bodyFrame)) };
      } catch (e) {
        const id = `${piece.itemId}`;
        if (!warned.has(id)) {
          warned.add(id);
          console.warn(`[avatar] couldn't load garment for ${id}; rendering without it`, e);
        }
        return null;
      }
    })
  );
  return out.filter((x): x is GarmentSource => !!x);
}

/** Asset keys of the appearance parts a look needs (null where the look has none, or the asset isn't bundled). */
export function partKeys(avatar: AvatarConfig, hairMode?: HairMode | null) {
  const isFem = avatar.bodyFrame === "fem";
  const h = hairAssetKey(avatar.hairStyle, hairMode);
  const f = facialHairAssetKey(avatar.facialHair);
  const resolveKey = (k: string | null) => {
    if (!k) return null;
    if (isFem && assetEntry(`${k}_fem`)) return `${k}_fem`;
    return assetEntry(k) ? k : null;
  };
  // Tattoos render directly in the skin shader (tattoos.ts) on both hero and legacy rigs.
  return { hair: resolveKey(h), facialHair: resolveKey(f), tattoos: [] as string[] };
}

const loadPart = (key: string | null) =>
  key
    ? loadAsset({ key }).catch((e) => {
        if (!warned.has(key)) {
          warned.add(key);
          console.warn(`[avatar] couldn't load ${key}; rendering without it`, e);
        }
        return null;
      })
    : Promise.resolve(null);

/** Hair and facial hair for a look. A part that fails to load is left off rather than failing the character. */
export async function loadParts(avatar: AvatarConfig, hairMode?: HairMode | null): Promise<AppearanceParts> {
  const k = partKeys(avatar, hairMode);
  const [hair, facialHair, ...tats] = await Promise.all([loadPart(k.hair), loadPart(k.facialHair), ...k.tattoos.map(loadPart)]);
  const tattoos: Record<string, GLTF> = {};
  k.tattoos.forEach((key, i) => {
    if (tats[i]) tattoos[key] = tats[i]!;
  });
  return { hair, facialHair, tattoos };
}

function peekParts(avatar: AvatarConfig, hairMode?: HairMode | null): AppearanceParts | null {
  const k = partKeys(avatar, hairMode);
  const hair = k.hair ? peekAsset({ key: k.hair }) : null;
  const facialHair = k.facialHair ? peekAsset({ key: k.facialHair }) : null;
  if ((k.hair && !hair) || (k.facialHair && !facialHair)) return null;
  const tattoos: Record<string, GLTF> = {};
  for (const key of k.tattoos) {
    const t = peekAsset({ key });
    if (!t) return null;
    tattoos[key] = t;
  }
  return { hair: hair ?? null, facialHair: facialHair ?? null, tattoos };
}

export interface AvatarAssets {
  base: GLTF | null;
  parts: AppearanceParts;
  garments: GarmentSource[];
  status: "loading" | "ready" | "error";
  /** The look these assets dress: always draw `avatar` + `outfit` from here, never the props. */
  avatar: AvatarConfig;
  outfit: ResolvedOutfit;
}

const outfitSig = (outfit: ResolvedOutfit) =>
  outfit.pieces.map((p) => `${p.slot}:${pieceLook(p)}:${p.attach ? JSON.stringify(p.attach) : ""}:${p.hides?.join("+") ?? "-"}:${p.layer}`).join(",");

/** Everything the look needs, if it's all already in memory (no await, no flash). */
function peekAll(avatar: AvatarConfig, outfit: ResolvedOutfit): Omit<AvatarAssets, "status" | "avatar" | "outfit"> | null {
  const baseKey = baseEntry(avatar.base, avatar.bodyFrame).key;
  const base = peekAsset({ key: baseKey });
  if (!base) return null;
  const parts = peekParts(avatar, outfit.hairMode);
  if (!parts) return null;
  const garments: GarmentSource[] = [];
  for (const piece of outfit.pieces) {
    const gltf = peekAsset(pieceRef(piece, avatar.bodyFrame));
    if (!gltf) return null;
    garments.push({ piece, gltf });
  }
  return { base, parts, garments };
}

type Loaded = { key: string; base: GLTF; parts: AppearanceParts; garments: GarmentSource[] } | { key: string; error: true };

/**
 * Base + hair + facial hair + garments for a look, all or nothing: a look is
 * only ever handed over complete. Already-cached looks (anything tried on in
 * the Drip Shop) are returned on the same render; while a new one downloads,
 * the previous complete look stays up, so a character never shows a body
 * without its clothes or an outfit missing a piece.
 */
export function useAvatarAssets(avatar: AvatarConfig, outfit: ResolvedOutfit): AvatarAssets {
  const baseKey = baseEntry(avatar.base, avatar.bodyFrame).key;
  const keys = partKeys(avatar, outfit.hairMode);
  const key = `${baseKey}|${keys.hair ?? "-"}|${keys.facialHair ?? "-"}|${keys.tattoos.join("+") || "-"}|${outfitSig(outfit)}`;

  // Cheap Map lookups; recomputed when the look changes.
  const peeked = useMemo(() => peekAll(avatar, outfit), [avatar, outfit]);
  const need = !peeked;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!need) return;
    let alive = true;
    Promise.all([loadAsset({ key: baseKey }), loadParts(avatar, outfit.hairMode), loadGarments(outfit.pieces, avatar.bodyFrame)])
      .then(([base, parts, garments]) => alive && setLoaded({ key, base, parts, garments }))
      .catch((e) => {
        console.warn("[avatar] base model failed to load", e);
        if (alive) setLoaded({ key, error: true });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, need]);

  // The last complete look handed out, shown while the next one loads.
  const last = useRef<AvatarAssets | null>(null);
  const fresh = peeked ?? (loaded && loaded.key === key && !("error" in loaded) ? loaded : null);
  if (fresh) {
    const prev = last.current;
    // Same objects as last render when nothing changed, so the scene doesn't rebind.
    if (!prev || prev.base !== fresh.base || prev.avatar !== avatar || prev.outfit !== outfit || !sameParts(prev.parts, fresh.parts) || !sameGarments(prev.garments, fresh.garments)) {
      last.current = { base: fresh.base, parts: fresh.parts, garments: fresh.garments, status: "ready", avatar, outfit };
    }
    return last.current!;
  }
  if (last.current) return last.current;
  return {
    base: null,
    parts: NO_PARTS,
    garments: NO_GARMENTS,
    status: loaded && loaded.key === key && "error" in loaded ? "error" : "loading",
    avatar,
    outfit,
  };
}

const NO_PARTS: AppearanceParts = { hair: null, facialHair: null, tattoos: {} };
const NO_GARMENTS: GarmentSource[] = [];
const sameParts = (a: AppearanceParts, b: AppearanceParts) => {
  const ka = Object.keys(a.tattoos ?? {});
  return a.hair === b.hair && a.facialHair === b.facialHair && ka.length === Object.keys(b.tattoos ?? {}).length && ka.every((k) => a.tattoos[k] === b.tattoos?.[k]);
};
const sameGarments = (a: GarmentSource[], b: GarmentSource[]) =>
  a.length === b.length && a.every((g, i) => g.gltf === b[i]!.gltf && g.piece === b[i]!.piece);
