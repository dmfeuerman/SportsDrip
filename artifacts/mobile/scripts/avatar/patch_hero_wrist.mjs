#!/usr/bin/env node
/**
 * Tightens and centers `Socket_Wrist_L` (and `Socket_Wrist_R` if present) in
 * `superhero_male.glb` so all wrist accessories (`acc_watch*.glb`, `acc_bracelet.glb`)
 * hug the hero's wrist snugly with zero air gap and natural dial proportions.
 *
 *   node artifacts/mobile/scripts/avatar/patch_hero_wrist.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGlb, writeGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");
const heroPath = join(ASSETS, "superhero_male.glb");

const glb = readGlb(readFileSync(heroPath));
for (const n of glb.json.nodes) {
  if (n.name === "Socket_Wrist_L") {
    n.translation = [0.0531, -0.2115, 0.0300];
    n.scale = [1.14, 1.05, 1.32];
  } else if (n.name === "Socket_Wrist_R") {
    n.translation = [-0.0531, -0.2115, 0.0300];
    n.scale = [1.14, 1.05, 1.32];
  }
}

writeGlb(heroPath, glb.json, glb.bin);
console.log("patched Socket_Wrist_L/R in superhero_male.glb");
