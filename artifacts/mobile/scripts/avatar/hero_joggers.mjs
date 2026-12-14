#!/usr/bin/env node
/**
 * Rebuilds `bottom_joggers.glb` and `bottom_sweatpants.glb` directly on
 * `superhero_male.glb` starting cleanly at the top of the grey underwear line
 * (y = 1.072..1.075 m), form-fitting, with `secondary` ribbed waistband,
 * ankle cuffs, and outer leg stripes on `bottom_joggers.glb` matching its thumbnail.
 * (Leaves `bottom_pants.glb` and `bottom_shorts.glb` untouched.)
 *
 *   node scripts/avatar/hero_joggers.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGlb } from "./glb.mjs";
import {
  addBoundaryRim,
  buildJointRemap,
  clipMesh,
  computeNormals,
  extrudePatch,
  loadWeldedParts,
  mergeMeshes,
  taubinSmooth,
  writeMultiPartGlb,
} from "./hero_mesh_utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const LOWER_PARTS = [
  "Body_abdomen",
  "Body_waist",
  "Body_hips",
  "Body_thighs",
  "Body_knees",
  "Body_shins",
  "Body_ankles",
];

function waistTopY(x, z) {
  const r = Math.hypot(x, z) || 1;
  const backness = (1 - z / r) * 0.5;
  return 1.072 + 0.003 * backness;
}

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));

function buildJoggerType(name, { botY, offsetM, minClearM, hasTrim }) {
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${name}.glb`)));
  const jointRemap = buildJointRemap(heroGlb, tplGlb, name);
  const rawBody = loadWeldedParts(heroGlb, LOWER_PARTS, jointRemap);

  const c1 = clipMesh(rawBody, (x, y, z) => y - waistTopY(x, z), 1);
  const clipped = clipMesh(c1, (_x, y) => botY - y, 2);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 10, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    let px = smoothed[i * 3] + smoothNrm[i * 3] * offsetM;
    let py = smoothed[i * 3 + 1] + smoothNrm[i * 3 + 1] * offsetM;
    let pz = smoothed[i * 3 + 2] + smoothNrm[i * 3 + 2] * offsetM;
    if (clipped.tag[i] !== 0) py = origPos[i * 3 + 1];

    const dx = px - origPos[i * 3], dy = py - origPos[i * 3 + 1], dz = pz - origPos[i * 3 + 2];
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    if (sd < minClearM) {
      const push = minClearM - sd;
      px += origNrm[i * 3] * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }
    if (origPos[i * 3 + 1] < 0.78) {
      if (origPos[i * 3] > 0.005 && px < 0.002) px = 0.002;
      if (origPos[i * 3] < -0.005 && px > -0.002) px = -0.002;
    }
    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  const baseShell = { ...clipped, pos: offsetPos };
  const primaryMesh = addBoundaryRim(baseShell, (v, _x, _y, _z, _nx, _ny, _nz, tag) => {
    const bx = origPos[v * 3], by = origPos[v * 3 + 1], bz = origPos[v * 3 + 2];
    const bnx = origNrm[v * 3], bnz = origNrm[v * 3 + 2];
    if (tag === 1) return [bx - bnx * 0.002, by - 0.001, bz - bnz * 0.002];
    return [bx - bnx * 0.0015, by + 0.002, bz - bnz * 0.0015];
  });

  const parts = [{ material: "primary", mesh: primaryMesh }];

  if (hasTrim) {
    // Secondary ribbed waistband (top 3.2 cm), ankle cuffs (bottom 4.8 cm), and subtle outer side stripes.
    const waistPatch = clipMesh(baseShell, (x, y, z) => (waistTopY(x, z) - 0.032) - y, 10);
    const waistTrim = extrudePatch(waistPatch, 0.0018, 0.0006);

    const cuffPatch = clipMesh(baseShell, (_x, y) => y - (botY + 0.048), 11);
    const cuffTrim = extrudePatch(cuffPatch, 0.0026, 0.0008);

    // Outer side stripe along each leg (|x| > 0.11, |z| < 0.015, below waistband & above cuff)
    const stripeBase = clipMesh(
      clipMesh(baseShell, (x, y, z) => y - (waistTopY(x, z) - 0.030), 12),
      (_x, y) => (botY + 0.046) - y,
      12
    );
    const stripePatch = clipMesh(stripeBase, (x, _y, z) => Math.max(Math.abs(z) - 0.013, 0.105 - Math.abs(x)), 12);
    const stripeTrim = extrudePatch(stripePatch, 0.0014, 0.0005);

    const secondaryMerged = mergeMeshes([waistTrim, cuffTrim, stripeTrim]);
    if (secondaryMerged) parts.push({ material: "secondary", mesh: secondaryMerged });
  }

  writeMultiPartGlb(join(ASSETS, `${name}.glb`), name, tplGlb, parts);
}

buildJoggerType("bottom_joggers", { botY: 0.103, offsetM: 0.009, minClearM: 0.0055, hasTrim: true });
buildJoggerType("bottom_sweatpants", { botY: 0.082, offsetM: 0.010, minClearM: 0.006, hasTrim: false });
