#!/usr/bin/env node
/**
 * Builds the entire female character wardrobe & head accessories from scratch
 * directly around `superhero_female.glb` (ZERO repurposing from male garments):
 *   - 4 Bottoms:    bottom_pants_fem, bottom_joggers_fem, bottom_shorts_fem, bottom_sweatpants_fem
 *   - 6 Tops:       top_tee_fem, top_jersey_fem, top_longsleeve_fem, top_hoodie_fem, top_sweater_fem, top_sweatshirt_fem
 *   - 6 Outerwear:  outerwear_bomber_fem, outerwear_bomber_open_fem,
 *                   outerwear_varsity_fem, outerwear_varsity_open_fem,
 *                   outerwear_puffer_fem, outerwear_puffer_open_fem
 *   - 4 Shoes:      shoes_sneaker_fem, shoes_hightop_fem, shoes_boots_fem, shoes_slides_fem
 *
 * Uses `superhero_female.glb`'s own body geometry, own skeleton & inverseBindMatrices,
 * and tailored female proportions (narrower shoulders/arms, bust/waist/hip contour,
 * slimmer neck collar, and exact female foot bounds Z[-0.095..0.161]).
 *
 *   node scripts/avatar/hero_female_wardrobe.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";
import {
  addBoundaryRim,
  buildRadialEnvelope,
  clamp,
  clipMesh,
  computeNormals,
  enforceRadialClearance,
  extrudePatch,
  findBoundaryEdges,
  loadWeldedParts,
  makeSkinnedEllipsoid,
  makeSkinnedTube,
  mergeMeshes,
  nearestSkin,
  sstep,
  taubinSmooth,
  writeMultiPartGlb,
} from "./hero_mesh_utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const femRaw = readFileSync(join(ASSETS, "superhero_female.glb"));
const femGlb = readGlb(femRaw);

/**
 * Create a clean garment template GLB carrying `superhero_female.glb`'s exact
 * skeleton, bone hierarchy, and inverseBindMatrices (zero male skeleton reuse).
 */
function makeFemaleSkeletonTemplate(templateName, slot, hides, layer, version = 3) {
  const g = readGlb(femRaw);
  const skin0 = g.json.skins[0];
  const jointSet = new Set(skin0.joints);
  // Keep all nodes that are joints or ancestors of joints
  const parentOf = new Map();
  g.json.nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
  const keepNodes = new Set();
  for (const j of jointSet) {
    let cur = j;
    while (cur !== undefined) {
      keepNodes.add(cur);
      cur = parentOf.get(cur);
    }
  }
  const oldToNew = new Map();
  const newNodes = [];
  for (let i = 0; i < g.json.nodes.length; i++) {
    if (!keepNodes.has(i)) continue;
    oldToNew.set(i, newNodes.length);
    const n = { ...g.json.nodes[i] };
    delete n.mesh;
    delete n.skin;
    newNodes.push(n);
  }
  for (const n of newNodes) {
    if (n.children) {
      n.children = n.children.filter((c) => oldToNew.has(c)).map((c) => oldToNew.get(c));
      if (n.children.length === 0) delete n.children;
    }
  }
  const meshNodeIdx = newNodes.length;
  newNodes.push({ name: templateName, mesh: 0, skin: 0 });

  const newJoints = skin0.joints.map((j) => oldToNew.get(j));
  const rootNodes = (g.json.scenes[0].nodes || []).filter((ni) => oldToNew.has(ni)).map((ni) => oldToNew.get(ni));
  rootNodes.push(meshNodeIdx);

  g.json.nodes = newNodes;
  g.json.skins = [
    {
      name: "Avatar",
      joints: newJoints,
      inverseBindMatrices: skin0.inverseBindMatrices,
    },
  ];
  delete g.json.animations;
  delete g.json.images;
  delete g.json.textures;
  delete g.json.samplers;
  g.json.scenes = [
    {
      name: "Scene",
      nodes: rootNodes,
      extras: {
        sdAvatar: {
          rig: "sd_rig_hero",
          version,
          kind: "garment",
          template: templateName,
          slot,
          hairMode: null,
          excludes: [],
          hides,
          layer,
        },
      },
    },
  ];
  return g;
}

// Identity joint remap since every female garment uses superhero_female.glb's own exact skeleton
const IDENTITY_REMAP = femGlb.json.skins[0].joints.map((_, i) => i);

const ARM_BONES = new Set([
  "LeftArm", "LeftForeArm", "LeftForeArmRoll",
  "RightArm", "RightForeArm", "RightForeArmRoll",
]);
const FEM_ARM_JOINT_SET = new Set(
  femGlb.json.skins[0].joints
    .map((nodeIdx, jIdx) => (ARM_BONES.has(femGlb.json.nodes[nodeIdx]?.name) ? jIdx : -1))
    .filter((jIdx) => jIdx >= 0)
);

// Exact female arm landmarks (Left side; mirrored via |x|; 5.5cm narrower than male)
const L_ARM = [0.1515, 1.4306, -0.0343];
const L_ELBOW = [0.2334, 1.2003, -0.0445];
const L_HAND = [0.2985, 0.9745, -0.0111];

const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const UPPER_ARM_DIR = norm3(sub3(L_ELBOW, L_ARM));
const UPPER_ARM_LEN = Math.hypot(...sub3(L_ELBOW, L_ARM));
const FORE_ARM_DIR = norm3(sub3(L_HAND, L_ELBOW));
const FORE_ARM_LEN = Math.hypot(...sub3(L_HAND, L_ELBOW));

const forearmDist = (x, y, z) => dot3([Math.abs(x) - L_ELBOW[0], y - L_ELBOW[1], z - L_ELBOW[2]], FORE_ARM_DIR);
const upperArmDist = (x, y, z) => dot3([Math.abs(x) - L_ARM[0], y - L_ARM[1], z - L_ARM[2]], UPPER_ARM_DIR);

function vertexArmWeight(mesh, i, armJointSet) {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    if (armJointSet.has(mesh.jnt[i * 4 + k])) sum += mesh.wgt[i * 4 + k];
  }
  return sum;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. FEMALE BOTTOMS (built directly from superhero_female.glb lower body)
// ═══════════════════════════════════════════════════════════════════════════

const LOWER_PARTS = [
  "Body_abdomen",
  "Body_waist",
  "Body_hips",
  "Body_thighs",
  "Body_knees",
  "Body_shins",
  "Body_ankles",
];

// Female natural waist line cleanly covering Underwear (max Y = 1.026)
function femWaistTopY(x, z) {
  const r = Math.hypot(x, z) || 1;
  const backness = (1 - z / r) * 0.5;
  return 1.068 + 0.004 * backness;
}

function buildFemaleBottom(spec) {
  const tplGlb = makeFemaleSkeletonTemplate(spec.name, "bottom", spec.hides, 1, 1);
  const rawBody = loadWeldedParts(femGlb, LOWER_PARTS, IDENTITY_REMAP);
  const c1 = clipMesh(rawBody, (x, y, z) => y - femWaistTopY(x, z), 1);
  const clipped = clipMesh(c1, (_x, y) => spec.botY - y, 2);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 8, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const TAPER_H = 0.050;
  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const ox = origPos[i * 3], oy = origPos[i * 3 + 1], oz = origPos[i * 3 + 2];
    const topY = femWaistTopY(ox, oz);
    const u = clamp((oy - (topY - TAPER_H)) / TAPER_H, 0, 1);
    const ease = u * u * (3 - 2 * u);
    const localOff = spec.offsetM * (1 - ease) + 0.0020 * ease;
    const localMin = spec.minClearM * (1 - ease) + 0.0014 * ease;
    const conform = 0.85 * ease;

    const bx = smoothed[i * 3] + (ox - smoothed[i * 3]) * conform;
    const by = smoothed[i * 3 + 1] + (oy - smoothed[i * 3 + 1]) * conform;
    const bz = smoothed[i * 3 + 2] + (oz - smoothed[i * 3 + 2]) * conform;
    const nx = smoothNrm[i * 3] + (origNrm[i * 3] - smoothNrm[i * 3]) * conform;
    const ny = smoothNrm[i * 3 + 1] + (origNrm[i * 3 + 1] - smoothNrm[i * 3 + 1]) * conform;
    const nz = smoothNrm[i * 3 + 2] + (origNrm[i * 3 + 2] - smoothNrm[i * 3 + 2]) * conform;
    const nl = Math.hypot(nx, ny, nz) || 1;

    let px = bx + (nx / nl) * localOff;
    let py = by + (ny / nl) * localOff;
    let pz = bz + (nz / nl) * localOff;
    if (clipped.tag[i] !== 0) py = oy;

    const dx = px - ox, dy = py - oy, dz = pz - oz;
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    if (sd < localMin) {
      const push = localMin - sd;
      px += origNrm[i * 3] * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }
    if (oy < 0.78) {
      if (ox > 0.005 && px < 0.002) px = 0.002;
      if (ox < -0.005 && px > -0.002) px = -0.002;
    }
    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  const baseShell = { ...clipped, pos: offsetPos };
  const primaryMesh = addBoundaryRim(baseShell, (v, _x, _y, _z, _nx, _ny, _nz, tag) => {
    const bx = origPos[v * 3], by = origPos[v * 3 + 1], bz = origPos[v * 3 + 2];
    const bnx = origNrm[v * 3], bnz = origNrm[v * 3 + 2];
    if (tag === 1) return [bx - bnx * 0.0020, by - 0.0012, bz - bnz * 0.0020];
    return [bx - bnx * 0.0015, by + 0.002, bz - bnz * 0.0015];
  });

  const parts = [{ material: "primary", mesh: primaryMesh }];

  if (spec.hasTrim) {
    const waistPatch = clipMesh(baseShell, (x, y, z) => (femWaistTopY(x, z) - 0.030) - y, 10);
    const waistTrim = extrudePatch(waistPatch, 0.0014, 0.0004, (x, y, z) => {
      const topY = femWaistTopY(x, z);
      const t = clamp((y - (topY - 0.014)) / 0.014, 0, 1);
      return -0.0009 * t * t * (3 - 2 * t);
    });
    const cuffPatch = clipMesh(baseShell, (_x, y) => y - (spec.botY + 0.045), 11);
    const cuffTrim = extrudePatch(cuffPatch, 0.0022, 0.0006);
    const stripeBase = clipMesh(
      clipMesh(baseShell, (x, y, z) => y - (femWaistTopY(x, z) - 0.028), 12),
      (_x, y) => (spec.botY + 0.043) - y,
      12
    );
    const stripePatch = clipMesh(stripeBase, (x, _y, z) => Math.max(Math.abs(z + 0.015) - 0.013, 0.115 - Math.abs(x)), 12);
    const stripeTrim = extrudePatch(stripePatch, 0.0013, 0.0005);
    const sec = mergeMeshes([waistTrim, cuffTrim, stripeTrim]);
    if (sec) parts.push({ material: "secondary", mesh: sec });
  }

  writeMultiPartGlb(join(ASSETS, `${spec.name}.glb`), spec.name, tplGlb, parts);
}

console.log("--- Building Female Bottoms ---");
for (const spec of [
  { name: "bottom_pants_fem", botY: 0.082, offsetM: 0.0046, minClearM: 0.0030, hasTrim: false, hides: ["hips", "thighs", "knees", "shins"] },
  { name: "bottom_joggers_fem", botY: 0.102, offsetM: 0.0044, minClearM: 0.0028, hasTrim: true, hides: ["hips", "thighs", "knees", "shins"] },
  { name: "bottom_shorts_fem", botY: 0.575, offsetM: 0.0038, minClearM: 0.0025, hasTrim: false, hides: ["hips"] },
  { name: "bottom_sweatpants_fem", botY: 0.082, offsetM: 0.0054, minClearM: 0.0034, hasTrim: false, hides: ["hips", "thighs", "knees", "shins"] },
]) {
  buildFemaleBottom(spec);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. FEMALE TOPS (built directly from superhero_female.glb upper body)
// ═══════════════════════════════════════════════════════════════════════════

const UPPER_PARTS = [
  "Body_neck",
  "Body_shoulders",
  "Body_chest",
  "Body_abdomen",
  "Body_waist",
  "Body_hips",
  "Body_upperArms",
  "Body_elbows",
  "Body_forearms",
];

function femCrewNeckFn(x, y, z) {
  const neckY = 1.498 - 0.038 * clamp((z + 0.015) / 0.095, 0, 1);
  return y - neckY;
}
function femHoodieNeckFn(x, y, z) {
  const neckY = 1.510 - 0.042 * clamp((z + 0.015) / 0.095, 0, 1);
  return y - neckY;
}
function femJerseyNeckFn(x, y, z) {
  const frontDip = clamp((z + 0.015) / 0.10, 0, 1);
  const centerMask = 1 - sstep(0.048, 0.115, Math.abs(x));
  const neckY = 1.508 - (0.036 + 0.068 * centerMask) * frontDip;
  return y - neckY;
}
function femShortSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if ((y < 1.10 && ax < 0.195) || ax < 0.145) return -1;
  return upperArmDist(x, y, z) - UPPER_ARM_LEN * 0.48;
}
function femLongSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.205) return -1;
  return forearmDist(x, y, z) - FORE_ARM_LEN * 0.90;
}
function femSleevelessFn(x, y, _z) {
  const ax = Math.abs(x);
  if (y < 1.10 && ax < 0.195) return -1;
  const limit = 0.150 - 0.018 * sstep(1.36, 1.49, y);
  return ax - limit;
}

function surfaceFrontZ(mesh, targetX, targetY) {
  let bestZ = -Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const x = mesh.pos[i], y = mesh.pos[i + 1], z = mesh.pos[i + 2];
    if (z < 0.03) continue;
    const d = Math.hypot(x - targetX, y - targetY);
    if (d < 0.030 && z > bestZ) bestZ = z;
  }
  if (bestZ !== -Infinity) return bestZ;
  let bDist = Infinity, bZ = 0.14;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const z = mesh.pos[i + 2];
    if (z < 0.03) continue;
    const d = Math.hypot(mesh.pos[i] - targetX, mesh.pos[i + 1] - targetY);
    if (d < bDist) { bDist = d; bZ = z; }
  }
  return bZ;
}

function buildFemaleRestingHood(refMesh) {
  const segU = 28, segV = 14;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU;
    const ang = -Math.PI * 0.62 + u * Math.PI * 1.24;
    const backness = Math.cos(ang * 0.78);
    const endTaper = Math.sin(u * Math.PI);

    // Female neck is slimmer (r ~ 0.068m vs male 0.088m)
    const rNeck = 0.068 + 0.015 * backness;
    const cx = Math.sin(ang) * rNeck;
    const cz = -0.022 - Math.cos(ang) * rNeck;
    const cy = 1.495 - 0.024 * (1 - backness);

    const ox = Math.sin(ang);
    const oz = -Math.cos(ang);

    const drOut = 0.014 + 0.020 * endTaper;
    const drDown = 0.016 + 0.058 * endTaper;
    const drUp = 0.008 + 0.018 * endTaper;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const phi = v * Math.PI * 2;
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const radOff = cp >= 0 ? cp * drOut : cp * (0.008 * endTaper + 0.003);
      const yOff = sp >= 0 ? sp * drUp : sp * drDown;

      let px = cx + ox * radOff;
      let py = cy + yOff;
      let pz = cz + oz * radOff;
      if (sp < 0) pz += (-sp) * 0.010 * backness;

      pos.push(px, py, pz);
      uv.push(u, v);
      const sk = nearestSkin(refMesh, px, Math.min(py, 1.49), pz);
      jnt.push(...sk.jnt);
      wgt.push(...sk.wgt);
    }
  }
  const row = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * row + iv, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
}

const femPantsGlb = readGlb(readFileSync(join(ASSETS, "bottom_pants_fem.glb")));
const femShortsGlb = readGlb(readFileSync(join(ASSETS, "bottom_shorts_fem.glb")));
const femPantsEnv = buildRadialEnvelope(femPantsGlb, 0.90, 1.12, 0.22);
const femShortsEnv = buildRadialEnvelope(femShortsGlb, 0.90, 1.12, 0.22);
for (const [k, r] of femShortsEnv.entries()) {
  if (!femPantsEnv.has(k) || r > femPantsEnv.get(k)) femPantsEnv.set(k, r);
}

/**
 * Tailored women's garment chest drape modeled on the sleek, body-following fit of
 * `superhero_female.glb`'s own `Bra` plus real knit/woven fabric behavior:
 *   1. Preserves her natural body & bust contour (NEVER crushes or dents the bust inward).
 *   2. Bridges fabric smoothly in tension across the center sternum (no cleavage trench).
 *   3. Drapes smoothly downward from the bust apex to the waist (no harsh under-bust shelf).
 *   4. Runs gentle front-torso Z smoothing for clean, crease-free shading.
 */
function applyNaturalChestDrape(
  pos,
  origPos,
  origNrm,
  clipped,
  armJointSet,
  { bridgeStrength = 0.88, underBustDrape = 0.72, drapePower = 0.80, smoothPasses = 8, openFront = false }
) {
  const nV = pos.length / 3;
  const isFrontTorso = new Uint8Array(nV);
  for (let i = 0; i < nV; i++) {
    if (vertexArmWeight(clipped, i, armJointSet) >= 0.22) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (z > 0.025 && Math.abs(x) < 0.165 && y >= 1.04 && y <= 1.44) {
      isFrontTorso[i] = 1;
    }
  }

  // Step 1: Horizontal sternum bridge (fabric tension spanning left bust to right bust)
  const N_Y = 24;
  const yMinB = 1.24, yMaxB = 1.42;
  const bustZByY = new Float32Array(N_Y);
  for (let b = 0; b < N_Y; b++) {
    const yb = yMinB + ((b + 0.5) / N_Y) * (yMaxB - yMinB);
    let maxZ = -Infinity;
    for (let i = 0; i < nV; i++) {
      if (!isFrontTorso[i]) continue;
      const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (Math.abs(y - yb) < 0.014 && x >= 0.048 && x <= 0.092 && z > maxZ) maxZ = z;
    }
    bustZByY[b] = maxZ > -Infinity ? maxZ : 0;
  }
  const sampleBustZ = (y) => {
    const f = clamp(((y - yMinB) / (yMaxB - yMinB)) * N_Y - 0.5, 0, N_Y - 1);
    const i0 = Math.floor(f), i1 = Math.min(N_Y - 1, i0 + 1);
    const t = f - i0;
    return bustZByY[i0] * (1 - t) + bustZByY[i1] * t;
  };

  if (!openFront && bridgeStrength > 0) {
    for (let i = 0; i < nV; i++) {
      if (!isFrontTorso[i] || (clipped.tag[i] !== 0 && clipped.tag[i] !== 1)) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (y < 1.25 || y > 1.41 || Math.abs(x) > 0.080) continue;
      const bz = sampleBustZ(y);
      if (bz <= 0.05) continue;
      const xMask = 1 - sstep(0.042, 0.080, Math.abs(x));
      const yMask = sstep(1.25, 1.285, y) * (1 - sstep(1.375, 1.41, y));
      const bridgeZ = bz - 0.0018 * (1 - Math.abs(x) / 0.080);
      if (z < bridgeZ) {
        pos[i * 3 + 2] = z + (bridgeZ - z) * xMask * yMask * bridgeStrength;
      }
    }
  }

  // Step 2: Vertical gravity drape below the bust apex (y = 1.325 down to waist y = 1.115)
  const N_X = 28;
  const xSpan = 0.155;
  const apexZ = new Float32Array(N_X);
  const waistZ = new Float32Array(N_X);
  for (let b = 0; b < N_X; b++) {
    const xb = -xSpan + ((b + 0.5) / N_X) * (2 * xSpan);
    let aMax = -Infinity, wMax = -Infinity;
    for (let i = 0; i < nV; i++) {
      if (!isFrontTorso[i]) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (Math.abs(x - xb) > 0.016) continue;
      if (y >= 1.305 && y <= 1.350 && z > aMax) aMax = z;
      if (y >= 1.095 && y <= 1.135 && z > wMax) wMax = z;
    }
    apexZ[b] = aMax > -Infinity ? aMax : 0;
    waistZ[b] = wMax > -Infinity ? wMax : 0;
  }
  const sampleCol = (arr, x) => {
    const f = clamp(((x + xSpan) / (2 * xSpan)) * N_X - 0.5, 0, N_X - 1);
    const i0 = Math.floor(f), i1 = Math.min(N_X - 1, i0 + 1);
    const t = f - i0;
    return arr[i0] * (1 - t) + arr[i1] * t;
  };

  if (underBustDrape > 0) {
    const yApex = 1.325, yWaist = 1.115;
    for (let i = 0; i < nV; i++) {
      if (!isFrontTorso[i] || clipped.tag[i] !== 0) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (y <= yWaist || y >= yApex || Math.abs(x) > 0.145) continue;
      const az = sampleCol(apexZ, x);
      const wz = sampleCol(waistZ, x);
      if (az <= 0.05 || wz <= 0.04 || az <= wz) continue;
      const t = clamp((y - yWaist) / (yApex - yWaist), 0, 1);
      const drapeZ = wz + (az - wz) * Math.pow(t, drapePower);
      if (z < drapeZ) {
        const sideFade = 1 - sstep(0.105, 0.145, Math.abs(x));
        const endFade = sstep(yWaist, yWaist + 0.025, y) * (1 - sstep(yApex - 0.020, yApex, y));
        const w = sideFade * endFade * underBustDrape * (openFront ? 0.70 : 1.0);
        pos[i * 3 + 2] = z + (drapeZ - z) * w;
      }
    }
  }

  // Step 3: Gentle Laplacian smoothing on the front torso for silky-smooth shading (no dents/creases)
  if (smoothPasses > 0) {
    const adj = Array.from({ length: nV }, () => new Set());
    for (let t = 0; t < clipped.idx.length; t += 3) {
      const a = clipped.idx[t], b = clipped.idx[t + 1], c = clipped.idx[t + 2];
      adj[a].add(b); adj[a].add(c);
      adj[b].add(a); adj[b].add(c);
      adj[c].add(a); adj[c].add(b);
    }
    for (let pass = 0; pass < smoothPasses; pass++) {
      const nextX = new Float32Array(nV);
      const nextZ = new Float32Array(nV);
      for (let i = 0; i < nV; i++) {
        nextX[i] = pos[i * 3];
        nextZ[i] = pos[i * 3 + 2];
      }
      for (let i = 0; i < nV; i++) {
        if (!isFrontTorso[i] || clipped.tag[i] !== 0) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (y < 1.08 || y > 1.43 || z < 0.04) continue;
        const nb = adj[i];
        if (nb.size === 0) continue;
        let avgX = 0, avgZ = 0;
        for (const j of nb) {
          avgX += pos[j * 3];
          avgZ += pos[j * 3 + 2];
        }
        avgX /= nb.size;
        avgZ /= nb.size;
        const sMask = (1 - sstep(0.115, 0.155, Math.abs(x))) * sstep(1.08, 1.14, y) * (1 - sstep(1.39, 1.43, y));
        const deltaZ = avgZ - z;
        const factorZ = deltaZ >= 0 ? 0.55 : 0.30;
        nextZ[i] = z + deltaZ * factorZ * sMask;
        if (!openFront && Math.abs(x) < 0.075 && y >= 1.24 && y <= 1.40) {
          const xRelaxMask = (1 - sstep(0.035, 0.075, Math.abs(x))) * sstep(1.24, 1.28, y) * (1 - sstep(1.36, 1.40, y));
          let nxVal = x + (avgX - x) * 0.45 * xRelaxMask;
          if (origPos[i * 3] > 0.002 && nxVal < 0.001) nxVal = 0.001;
          if (origPos[i * 3] < -0.002 && nxVal > -0.001) nxVal = -0.001;
          nextX[i] = nxVal;
        }
      }
      for (let i = 0; i < nV; i++) {
        pos[i * 3] = nextX[i];
        pos[i * 3 + 2] = nextZ[i];
      }
    }
  }
}

function smoothHemBandXZ(pos, clipped, armJointSet, yMin, yMax, passes = 5) {
  const nV = pos.length / 3;
  const adj = Array.from({ length: nV }, () => new Set());
  for (let t = 0; t < clipped.idx.length; t += 3) {
    const a = clipped.idx[t], b = clipped.idx[t + 1], c = clipped.idx[t + 2];
    adj[a].add(b); adj[a].add(c);
    adj[b].add(a); adj[b].add(c);
    adj[c].add(a); adj[c].add(b);
  }
  for (let p = 0; p < passes; p++) {
    const nx = new Float32Array(nV), nz = new Float32Array(nV);
    for (let i = 0; i < nV; i++) { nx[i] = pos[i * 3]; nz[i] = pos[i * 3 + 2]; }
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, armJointSet) >= 0.22) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (y < yMin || y > yMax) continue;
      const nb = adj[i];
      if (nb.size === 0) continue;
      let ax = 0, az = 0, cnt = 0;
      for (const j of nb) {
        if (clipped.tag[i] === 2 && clipped.tag[j] !== 2) continue;
        ax += pos[j * 3]; az += pos[j * 3 + 2]; cnt++;
      }
      if (cnt === 0) continue;
      ax /= cnt; az /= cnt;
      const fade = 1 - sstep(yMax - 0.04, yMax, y);
      const tx = x + (ax - x) * 0.45 * fade;
      const tz = z + (az - z) * 0.45 * fade;
      // Never shrink radial clearance in the pants-waistband overlap zone (prevents hip poke-through)
      const oldR = Math.hypot(x, z);
      const newR = Math.hypot(tx, tz);
      if (y < 1.08 && newR < oldR && newR > 1e-4) {
        const s = oldR / newR;
        nx[i] = tx * s;
        nz[i] = tz * s;
      } else {
        nx[i] = tx;
        nz[i] = tz;
      }
    }
    for (let i = 0; i < nV; i++) { pos[i * 3] = nx[i]; pos[i * 3 + 2] = nz[i]; }
  }
}

console.log("--- Building Female Tops ---");
const FEM_TOP_SPECS = [
  { name: "top_tee_fem", neckFn: femCrewNeckFn, sleeveFn: femShortSleeveFn, botY: 0.990, offsetM: 0.0038, waistOffsetM: 0.0056, minClearM: 0.0026, pantsGap: 0.0030, kind: "tee", hides: ["chest", "abdomen", "waist"] },
  { name: "top_jersey_fem", neckFn: femJerseyNeckFn, sleeveFn: femSleevelessFn, botY: 0.975, offsetM: 0.0038, waistOffsetM: 0.0056, minClearM: 0.0026, pantsGap: 0.0030, kind: "jersey", hides: ["chest", "abdomen", "waist"] },
  { name: "top_longsleeve_fem", neckFn: femCrewNeckFn, sleeveFn: femLongSleeveFn, botY: 0.990, offsetM: 0.0038, waistOffsetM: 0.0056, minClearM: 0.0026, pantsGap: 0.0030, kind: "longsleeve", hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "top_hoodie_fem", neckFn: femHoodieNeckFn, sleeveFn: femLongSleeveFn, botY: 0.975, offsetM: 0.0058, waistOffsetM: 0.0076, minClearM: 0.0038, pantsGap: 0.0038, kind: "hoodie", hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "top_sweater_fem", neckFn: femCrewNeckFn, sleeveFn: femLongSleeveFn, botY: 0.980, offsetM: 0.0054, waistOffsetM: 0.0074, minClearM: 0.0036, pantsGap: 0.0036, kind: "sweatshirt", hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "top_sweatshirt_fem", neckFn: femCrewNeckFn, sleeveFn: femLongSleeveFn, botY: 0.980, offsetM: 0.0054, waistOffsetM: 0.0074, minClearM: 0.0036, pantsGap: 0.0036, kind: "sweatshirt", hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
];

for (const spec of FEM_TOP_SPECS) {
  const tplGlb = makeFemaleSkeletonTemplate(spec.name, "top", spec.hides, 2, 1);
  const rawBody = loadWeldedParts(femGlb, UPPER_PARTS, IDENTITY_REMAP);
  const c1 = clipMesh(rawBody, spec.neckFn, 1);
  const c2 = clipMesh(c1, (_x, y) => spec.botY - y, 2);
  const clipped = clipMesh(c2, spec.sleeveFn, 3);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 8, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const x0 = origPos[i * 3], y0 = origPos[i * 3 + 1], z0 = origPos[i * 3 + 2];
    const isArm = vertexArmWeight(clipped, i, FEM_ARM_JOINT_SET) >= 0.25;
    const waistFlare = !isArm ? sstep(1.16, 1.03, y0) : 0;
    const off = isArm ? spec.offsetM * 0.92 : spec.offsetM + (spec.waistOffsetM - spec.offsetM) * waistFlare;

    let snx = smoothNrm[i * 3], sny = smoothNrm[i * 3 + 1], snz = smoothNrm[i * 3 + 2];
    if (!isArm && z0 > 0.05 && y0 >= 1.22 && y0 <= 1.42 && Math.abs(x0) < 0.065 && x0 * snx < 0) {
      snx *= 0.10;
      const sl = Math.hypot(snx, sny, snz) || 1;
      snx /= sl; sny /= sl; snz /= sl;
    }

    let px = smoothed[i * 3] + snx * off;
    let py = smoothed[i * 3 + 1] + sny * off;
    let pz = smoothed[i * 3 + 2] + snz * off;
    if (clipped.tag[i] === 2) py = y0;

    const dx = px - x0, dy = py - y0, dz = pz - z0;
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    const floor = spec.minClearM + 0.0035 * waistFlare;
    if (sd < floor) {
      const push = floor - sd;
      let pnx = origNrm[i * 3];
      if (!isArm && z0 > 0.05 && y0 >= 1.22 && y0 <= 1.42 && Math.abs(x0) < 0.065 && x0 * pnx < 0) pnx *= 0.10;
      px += pnx * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }
    if (!isArm && z0 > 0.04 && y0 >= 1.15 && y0 <= 1.44) {
      if (x0 > 0.002 && px < 0.001) px = 0.001;
      if (x0 < -0.002 && px > -0.001) px = -0.001;
    }
    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  const isHeavyTop = spec.kind === "hoodie" || spec.kind === "sweatshirt";
  applyNaturalChestDrape(offsetPos, origPos, origNrm, clipped, FEM_ARM_JOINT_SET, {
    bridgeStrength: isHeavyTop ? 0.95 : 0.85,
    underBustDrape: isHeavyTop ? 0.88 : 0.68,
    drapePower: isHeavyTop ? 0.60 : 0.88,
    smoothPasses: isHeavyTop ? 10 : 7,
    openFront: false,
  });

  enforceRadialClearance(offsetPos, femPantsEnv, spec.pantsGap, spec.botY - 0.02, 1.09, 0.22);
  smoothHemBandXZ(offsetPos, clipped, FEM_ARM_JOINT_SET, spec.botY - 0.01, 1.12, 5);
  enforceRadialClearance(offsetPos, femPantsEnv, spec.pantsGap * 0.92, spec.botY - 0.02, 1.09, 0.22);
  smoothHemBandXZ(offsetPos, clipped, FEM_ARM_JOINT_SET, spec.botY - 0.01, 1.06, 3);

  const shellMesh = { ...clipped, pos: offsetPos };
  const primaryRimMesh = addBoundaryRim(shellMesh, (v, x, y, z, nx, ny, nz, tag) => {
    const bx = origPos[v * 3], by = origPos[v * 3 + 1], bz = origPos[v * 3 + 2];
    const bnx = origNrm[v * 3], bnz = origNrm[v * 3 + 2];
    if (tag === 2) return [x - nx * 0.0028, y + 0.0035, z - nz * 0.0028];
    return [bx - bnx * 0.0014, by, bz - bnz * 0.0014];
  });

  const parts = [];
  if (spec.kind === "hoodie") {
    const hood = buildFemaleRestingHood(shellMesh);
    parts.push({ material: "primary", mesh: mergeMeshes([primaryRimMesh, hood]) });

    const pocketPatch = clipMesh(
      clipMesh(shellMesh, (_x, y, z) => (z < 0.04 ? 1 : Math.max(y - 1.115, 0.995 - y)), 10),
      (x, y, _z) => Math.abs(x) - (0.098 - 0.030 * sstep(1.00, 1.11, y)),
      10
    );
    const pocketMesh = extrudePatch(pocketPatch, 0.0038, 0.0007);
    const hemPatch = clipMesh(shellMesh, (_x, y) => y - (spec.botY + 0.032), 11);
    const hemMesh = extrudePatch(hemPatch, 0.0018, 0.0005);
    const cuffPatch = clipMesh(shellMesh, (x, y, z) => (Math.abs(x) < 0.185 ? 1 : FORE_ARM_LEN * 0.74 - forearmDist(x, y, z)), 12);
    const cuffMesh = extrudePatch(cuffPatch, 0.0020, 0.0005);
    const darkMerged = mergeMeshes([pocketMesh, hemMesh, cuffMesh]);
    if (darkMerged) parts.push({ material: "primary_dark", mesh: darkMerged });

    const strings = [];
    for (const s of [1, -1]) {
      const pts = [];
      const ys = [1.458, 1.434, 1.408, 1.380, 1.352];
      for (let k = 0; k < ys.length; k++) {
        const px = s * (0.025 + 0.003 * (k / (ys.length - 1)));
        const py = ys[k];
        const pz = surfaceFrontZ(shellMesh, px, py) + 0.0024;
        pts.push([px, py, pz]);
      }
      const sk = nearestSkin(shellMesh, pts[2][0], pts[2][1], pts[2][2]);
      strings.push(makeSkinnedTube(pts, 0.0021, 0.0016, sk.jnt, sk.wgt, 8));
      const tip = pts[pts.length - 1];
      strings.push(makeSkinnedEllipsoid(tip[0], tip[1] - 0.0045, tip[2], 0.0025, 0.0050, 0.0020, sk.jnt, sk.wgt, 8, 6));
    }
    parts.push({ material: "secondary", mesh: mergeMeshes(strings) });
  } else if (spec.kind === "sweatshirt") {
    parts.push({ material: "primary", mesh: primaryRimMesh });
    const collarBand = buildFemaleCollar(shellMesh, { height: 0.010, thick: 0.0040, inward: 0.003, smoothPasses: 12 });
    const hemPatch = clipMesh(shellMesh, (_x, y) => y - (spec.botY + 0.032), 11);
    const hemMesh = extrudePatch(hemPatch, 0.0018, 0.0005);
    const cuffPatch = clipMesh(shellMesh, (x, y, z) => (Math.abs(x) < 0.185 ? 1 : FORE_ARM_LEN * 0.74 - forearmDist(x, y, z)), 12);
    const cuffMesh = extrudePatch(cuffPatch, 0.0020, 0.0005);
    const darkMerged = mergeMeshes([collarBand, hemMesh, cuffMesh]);
    if (darkMerged) parts.push({ material: "primary_dark", mesh: darkMerged });
  } else if (spec.kind === "tee" || spec.kind === "longsleeve") {
    const crewCollar = buildFemaleCollar(shellMesh, { height: 0.008, thick: 0.0036, inward: 0.0025, smoothPasses: 12 });
    parts.push({ material: "primary", mesh: mergeMeshes([primaryRimMesh, crewCollar]) });
  } else {
    parts.push({ material: "primary", mesh: primaryRimMesh });
  }

  writeMultiPartGlb(join(ASSETS, `${spec.name}.glb`), spec.name, tplGlb, parts);
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. FEMALE OUTERWEAR (sleek tailored jackets directly from superhero_female)
// ═══════════════════════════════════════════════════════════════════════════

function femJacketNeckFn(x, y, z) {
  const frontDip = clamp((z + 0.015) / 0.095, 0, 1);
  const neckY = 1.510 - 0.026 * frontDip;
  return y - neckY;
}
function femJacketSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.205) return -1;
  return forearmDist(x, y, z) - FORE_ARM_LEN * 0.90;
}
function femCuffSeamFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.185) return -1;
  return forearmDist(x, y, z) - FORE_ARM_LEN * 0.78;
}
function femOpenFrontCutFn(x, y, z) {
  if (z < 0.02) return -1;
  const halfGap = 0.032 + 0.018 * sstep(1.44, 0.98, y);
  return halfGap - Math.abs(x);
}
/** Smooth curved set-in sleeve armhole seam for varsity jackets (torso <= 0, sleeves >= 0). */
function femVarsityArmholeFn(x, y, z) {
  const ax = Math.abs(x);
  // Keep the front bust/chest 100% torso while curving smoothly from shoulder tip (0.154 at y=1.47)
  // down to the armpit crease (0.136 at y=1.32), staying at 0.136 past the inner forearm (y=1.18..1.32)
  // and widening to 0.220 at y=1.00 (outside the hip ~0.195, inside the lower forearm/wrist ~0.250).
  const bustProtect = 0.036 * sstep(0.025, 0.068, z) * (1 - sstep(1.37, 1.42, y)) * sstep(1.20, 1.26, y);
  const seamX = y >= 1.32
    ? 0.136 + 0.018 * sstep(1.32, 1.47, y) + bustProtect
    : 0.136 + 0.084 * sstep(1.18, 1.00, y) + bustProtect;
  return ax - seamX;
}

function splitByArmWeight(mesh, armJointSet, thresh = 0.28) {
  const nV = mesh.pos.length / 3;
  const fVals = new Float32Array(nV);
  for (let i = 0; i < nV; i++) fVals[i] = vertexArmWeight(mesh, i, armJointSet) - thresh;
  const runSide = (sign, bTag) => {
    const outPos = [], outUv = [], outJnt = [], outWgt = [], outTag = [], outIdx = [];
    const vMap = new Map(), eMap = new Map();
    const copyV = (v) => {
      if (vMap.has(v)) return vMap.get(v);
      const id = outPos.length / 3;
      outPos.push(mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]);
      outUv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
      outJnt.push(mesh.jnt[v * 4], mesh.jnt[v * 4 + 1], mesh.jnt[v * 4 + 2], mesh.jnt[v * 4 + 3]);
      outWgt.push(mesh.wgt[v * 4], mesh.wgt[v * 4 + 1], mesh.wgt[v * 4 + 2], mesh.wgt[v * 4 + 3]);
      outTag.push(mesh.tag ? mesh.tag[v] : 0);
      vMap.set(v, id);
      return id;
    };
    const interpE = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (eMap.has(key)) return eMap.get(key);
      const fa = fVals[a] * sign, fb = fVals[b] * sign;
      const t = clamp(fa / (fa - fb || 1e-12), 0, 1);
      const id = outPos.length / 3;
      outPos.push(
        mesh.pos[a * 3] + (mesh.pos[b * 3] - mesh.pos[a * 3]) * t,
        mesh.pos[a * 3 + 1] + (mesh.pos[b * 3 + 1] - mesh.pos[a * 3 + 1]) * t,
        mesh.pos[a * 3 + 2] + (mesh.pos[b * 3 + 2] - mesh.pos[a * 3 + 2]) * t
      );
      outUv.push(
        mesh.uv[a * 2] + (mesh.uv[b * 2] - mesh.uv[a * 2]) * t,
        mesh.uv[a * 2 + 1] + (mesh.uv[b * 2 + 1] - mesh.uv[a * 2 + 1]) * t
      );
      const acc = new Map();
      for (let k = 0; k < 4; k++) {
        if (mesh.wgt[a * 4 + k] > 0) acc.set(mesh.jnt[a * 4 + k], (acc.get(mesh.jnt[a * 4 + k]) || 0) + mesh.wgt[a * 4 + k] * (1 - t));
        if (mesh.wgt[b * 4 + k] > 0) acc.set(mesh.jnt[b * 4 + k], (acc.get(mesh.jnt[b * 4 + k]) || 0) + mesh.wgt[b * 4 + k] * t);
      }
      const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
      const sm = top.reduce((s0, e) => s0 + e[1], 0) || 1;
      for (let k = 0; k < 4; k++) {
        outJnt.push(k < top.length ? top[k][0] : 0);
        outWgt.push(k < top.length ? top[k][1] / sm : 0);
      }
      outTag.push(bTag);
      eMap.set(key, id);
      return id;
    };
    for (let t = 0; t < mesh.idx.length; t += 3) {
      const v = [mesh.idx[t], mesh.idx[t + 1], mesh.idx[t + 2]];
      const inside = v.map((i) => fVals[i] * sign <= 0);
      const cnt = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);
      if (cnt === 0) continue;
      if (cnt === 3) outIdx.push(copyV(v[0]), copyV(v[1]), copyV(v[2]));
      else if (cnt === 1) {
        const i0 = inside.indexOf(true), i1 = (i0 + 1) % 3, i2 = (i0 + 2) % 3;
        outIdx.push(copyV(v[i0]), interpE(v[i0], v[i1]), interpE(v[i0], v[i2]));
      } else {
        const iOut = inside.indexOf(false), i1 = (iOut + 1) % 3, i2 = (iOut + 2) % 3;
        const p1 = interpE(v[i1], v[iOut]), p2 = interpE(v[i2], v[iOut]);
        const a = copyV(v[i1]), b = copyV(v[i2]);
        outIdx.push(a, b, p1, b, p2, p1);
      }
    }
    return { pos: new Float32Array(outPos), uv: new Float32Array(outUv), jnt: new Uint16Array(outJnt), wgt: new Float32Array(outWgt), tag: new Uint8Array(outTag), idx: new Uint32Array(outIdx) };
  };
  return { torso: runSide(1, 20), sleeves: runSide(-1, 21) };
}

function buildFemaleCollar(shellMesh, { height = 0.015, thick = 0.006, inward = 0.007, smoothPasses = 12 } = {}) {
  const bEdges = findBoundaryEdges(shellMesh.idx).filter(([a, b]) => shellMesh.tag[a] === 1 && shellMesh.tag[b] === 1);
  if (bEdges.length === 0) return null;
  const adj = new Map();
  for (const [a, b] of bEdges) {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  }
  const loopVerts = [...adj.keys()];
  const basePos = new Map();
  for (const v of loopVerts) basePos.set(v, [shellMesh.pos[v * 3], shellMesh.pos[v * 3 + 1], shellMesh.pos[v * 3 + 2]]);
  for (let pass = 0; pass < smoothPasses; pass++) {
    const nextPos = new Map();
    for (const v of loopVerts) {
      const nb = [...adj.get(v)];
      const cur = basePos.get(v);
      if (nb.length !== 2) { nextPos.set(v, cur); continue; }
      const p0 = basePos.get(nb[0]), p1 = basePos.get(nb[1]);
      nextPos.set(v, [
        cur[0] * 0.45 + (p0[0] + p1[0]) * 0.275,
        cur[1] * 0.35 + (p0[1] + p1[1]) * 0.325,
        cur[2] * 0.45 + (p0[2] + p1[2]) * 0.275,
      ]);
    }
    for (const [v, pt] of nextPos.entries()) basePos.set(v, pt);
  }

  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const rings = [
    { h: -0.004, dr: thick * 0.20, inFrac: 0.00 },
    { h: height * 0.35, dr: thick * 0.52, inFrac: 0.35 },
    { h: height * 0.78, dr: thick * 0.42, inFrac: 0.75 },
    { h: height * 1.00, dr: thick * 0.05, inFrac: 1.00 },
    { h: height * 0.78, dr: -thick * 0.35, inFrac: 1.00 },
    { h: height * 0.30, dr: -thick * 0.45, inFrac: 0.85 },
    { h: -0.007, dr: -thick * 0.42, inFrac: 0.55 },
  ];
  const neckCz = -0.014;
  const vRingMap = new Map();
  const getRings = (v) => {
    if (vRingMap.has(v)) return vRingMap.get(v);
    const [bx, by, bz] = basePos.get(v);
    const rx0 = bx, rz0 = bz - neckCz;
    const rad = Math.hypot(rx0, rz0) || 1;
    const nx = rx0 / rad, nz = rz0 / rad;
    const extraIn = Math.max(0, rad - 0.072) * 0.65;
    const totalIn = inward + extraIn;
    const localHScale = 1.0 - 0.25 * Math.max(0, nz);
    const ids = [];
    for (let r = 0; r < rings.length; r++) {
      const id = pos.length / 3;
      const finalRad = Math.max(0.056, rad + rings[r].dr - rings[r].inFrac * totalIn);
      pos.push(nx * finalRad, by + rings[r].h * localHScale, neckCz + nz * finalRad);
      uv.push(shellMesh.uv[v * 2], r / (rings.length - 1));
      jnt.push(shellMesh.jnt[v * 4], shellMesh.jnt[v * 4 + 1], shellMesh.jnt[v * 4 + 2], shellMesh.jnt[v * 4 + 3]);
      wgt.push(shellMesh.wgt[v * 4], shellMesh.wgt[v * 4 + 1], shellMesh.wgt[v * 4 + 2], shellMesh.wgt[v * 4 + 3]);
      ids.push(id);
    }
    vRingMap.set(v, ids);
    return ids;
  };

  let flip = false;
  {
    const [a0, b0] = bEdges[0];
    const ra = getRings(a0), rb = getRings(b0);
    const pA = [pos[ra[0] * 3], pos[ra[0] * 3 + 1], pos[ra[0] * 3 + 2]];
    const pB = [pos[rb[0] * 3], pos[rb[0] * 3 + 1], pos[rb[0] * 3 + 2]];
    const pC = [pos[ra[1] * 3], pos[ra[1] * 3 + 1], pos[ra[1] * 3 + 2]];
    const ux = pB[0] - pA[0], uy = pB[1] - pA[1], uz = pB[2] - pA[2];
    const vx = pC[0] - pA[0], vy = pC[1] - pA[1], vz = pC[2] - pA[2];
    const fnx = uy * vz - uz * vy, fnz = ux * vy - uy * vx;
    if (fnx * pA[0] + fnz * (pA[2] - neckCz) < 0) flip = true;
  }
  for (const [a, b] of bEdges) {
    const ra = getRings(a), rb = getRings(b);
    for (let r = 0; r < rings.length - 1; r++) {
      if (!flip) idx.push(ra[r], rb[r], ra[r + 1], rb[r], rb[r + 1], ra[r + 1]);
      else idx.push(ra[r], ra[r + 1], rb[r], rb[r], ra[r + 1], rb[r + 1]);
    }
  }
  for (const v of loopVerts) {
    if (adj.get(v).size === 1) {
      const rv = getRings(v);
      const mid = [0, 0, 0];
      for (const id of rv) { mid[0] += pos[id * 3]; mid[1] += pos[id * 3 + 1]; mid[2] += pos[id * 3 + 2]; }
      mid[0] /= rv.length; mid[1] /= rv.length; mid[2] /= rv.length;
      const cid = pos.length / 3;
      pos.push(mid[0], mid[1], mid[2]);
      uv.push(0.5, 0.5);
      jnt.push(shellMesh.jnt[v * 4], shellMesh.jnt[v * 4 + 1], shellMesh.jnt[v * 4 + 2], shellMesh.jnt[v * 4 + 3]);
      wgt.push(shellMesh.wgt[v * 4], shellMesh.wgt[v * 4 + 1], shellMesh.wgt[v * 4 + 2], shellMesh.wgt[v * 4 + 3]);
      for (let r = 0; r < rv.length; r++) {
        const nxt = (r + 1) % rv.length;
        idx.push(cid, rv[r], rv[nxt], cid, rv[nxt], rv[r]);
      }
    }
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
}

function rayFrontZ(meshes, targetX, targetY) {
  let hitZ = -Infinity;
  for (const mesh of meshes) {
    if (!mesh) continue;
    for (let t = 0; t < mesh.idx.length; t += 3) {
      const ia = mesh.idx[t] * 3, ib = mesh.idx[t + 1] * 3, ic = mesh.idx[t + 2] * 3;
      const ax = mesh.pos[ia], ay = mesh.pos[ia + 1], az = mesh.pos[ia + 2];
      const bx = mesh.pos[ib], by = mesh.pos[ib + 1], bz = mesh.pos[ib + 2];
      const cx = mesh.pos[ic], cy = mesh.pos[ic + 1], cz = mesh.pos[ic + 2];
      if (az < 0.02 && bz < 0.02 && cz < 0.02) continue;
      if (targetX < Math.min(ax, bx, cx) - 1e-4 || targetX > Math.max(ax, bx, cx) + 1e-4) continue;
      if (targetY < Math.min(ay, by, cy) - 1e-4 || targetY > Math.max(ay, by, cy) + 1e-4) continue;
      const v0x = cx - ax, v0y = cy - ay, v1x = bx - ax, v1y = by - ay, v2x = targetX - ax, v2y = targetY - ay;
      const d00 = v0x * v0x + v0y * v0y, d01 = v0x * v1x + v0y * v1y, d02 = v0x * v2x + v0y * v2y;
      const d11 = v1x * v1x + v1y * v1y, d12 = v1x * v2x + v1y * v2y;
      const den = d00 * d11 - d01 * d01;
      if (Math.abs(den) < 1e-12) continue;
      const bu = (d11 * d02 - d01 * d12) / den;
      const bv = (d00 * d12 - d01 * d02) / den;
      if (bu >= -1e-3 && bv >= -1e-3 && bu + bv <= 1 + 1e-3) {
        const z = az + bu * (cz - az) + bv * (bz - az);
        if (z > hitZ) hitZ = z;
      }
    }
  }
  return hitZ;
}

/** Flat-conforming rounded-square chest patch (subdivided grid, zero pyramid faceting). */
function buildFemaleChestPatch(refMesh, { cx = 0.056, cy = 1.358, halfW = 0.021, halfH = 0.022, lift = 0.0020 } = {}) {
  const sampleZ = (x, y) => {
    const r = rayFrontZ([refMesh], x, y);
    return r > -Infinity ? r : surfaceFrontZ(refMesh, x, y);
  };
  const N = 8;
  const sk = nearestSkin(refMesh, cx, cy, sampleZ(cx, cy));
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const pushV = (x, y, z, u, v) => {
    const id = pos.length / 3;
    pos.push(x, y, z); uv.push(u, v); jnt.push(...sk.jnt); wgt.push(...sk.wgt);
    return id;
  };
  // Map [-1,1]^2 onto a smooth rounded square (squircle p=6)
  const mapRoundedSq = (su, sv) => {
    const rMax = Math.max(Math.abs(su), Math.abs(sv));
    if (rMax < 1e-6) return [cx, cy];
    const p = 6.0;
    const lp = Math.pow(Math.pow(Math.abs(su), p) + Math.pow(Math.abs(sv), p), 1 / p);
    const scale = rMax / (lp || 1);
    return [cx + su * scale * halfW, cy + sv * scale * halfH];
  };
  const grid = [];
  for (let iy = 0; iy <= N; iy++) {
    const row = [];
    const sv = -1 + (2 * iy) / N;
    for (let ix = 0; ix <= N; ix++) {
      const su = -1 + (2 * ix) / N;
      const [px, py] = mapRoundedSq(su, sv);
      const sz = sampleZ(px, py);
      row.push(pushV(px, py, sz + lift, ix / N, iy / N));
    }
    grid.push(row);
  }
  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const a = grid[iy][ix], b = grid[iy][ix + 1], c = grid[iy + 1][ix], d = grid[iy + 1][ix + 1];
      idx.push(a, b, d, a, d, c);
    }
  }
  // Perimeter skirt tucking neatly into the jacket surface
  const perim = [];
  for (let ix = 0; ix < N; ix++) perim.push(grid[0][ix]);
  for (let iy = 0; iy < N; iy++) perim.push(grid[iy][N]);
  for (let ix = N; ix > 0; ix--) perim.push(grid[N][ix]);
  for (let iy = N; iy > 0; iy--) perim.push(grid[iy][0]);
  const backRing = perim.map((vid) => {
    const px = pos[vid * 3], py = pos[vid * 3 + 1], pz = pos[vid * 3 + 2];
    return pushV(px, py, pz - lift - 0.0014, 0.5, 0.5);
  });
  for (let i = 0; i < perim.length; i++) {
    const nxt = (i + 1) % perim.length;
    idx.push(perim[i], backRing[i], perim[nxt], perim[nxt], backRing[i], backRing[nxt]);
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
}

/** Subtle vertical center snap placket for closed varsity jackets. */
function buildFemaleVarsityPlacket(refMesh, hemMesh, yBot, yTop, halfW = 0.0115, lift = 0.0018) {
  const meshes = [refMesh, hemMesh].filter(Boolean);
  const segY = 36;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  let lastZ = surfaceFrontZ(refMesh, 0, yBot);
  for (let iy = 0; iy <= segY; iy++) {
    const t = iy / segY;
    const py = yBot + (yTop - yBot) * t;
    const zL = rayFrontZ(meshes, -halfW, py);
    const zC = rayFrontZ(meshes, 0, py);
    const zR = rayFrontZ(meshes, halfW, py);
    const surfZ = Math.max(zL, zC, zR) > -Infinity ? Math.max(zL, zC, zR) : lastZ;
    lastZ = surfZ;
    const sk = nearestSkin(refMesh, 0, Math.min(py, 1.48), surfZ);
    const cols = [[-halfW, surfZ - 0.0014], [-halfW, surfZ + lift], [halfW, surfZ + lift], [halfW, surfZ - 0.0014]];
    for (let c = 0; c < 4; c++) {
      pos.push(cols[c][0], py, cols[c][1]);
      uv.push(c / 3, t);
      jnt.push(...sk.jnt);
      wgt.push(...sk.wgt);
    }
  }
  for (let iy = 0; iy < segY; iy++) {
    const r0 = iy * 4, r1 = (iy + 1) * 4;
    for (let c = 0; c < 3; c++) idx.push(r0 + c, r0 + c + 1, r1 + c, r0 + c + 1, r1 + c + 1, r1 + c);
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
}

function buildFemaleZipper(refMesh, collarMesh, hemMesh, yBot, halfW = 0.0040, lift = 0.0036) {
  const meshes = [refMesh, collarMesh, hemMesh].filter(Boolean);
  let frontCollarTopY = 1.47;
  if (collarMesh) {
    let bestY = -Infinity;
    for (let i = 0; i < collarMesh.pos.length; i += 3) {
      if (Math.abs(collarMesh.pos[i]) < 0.022 && collarMesh.pos[i + 2] > 0.04) {
        if (collarMesh.pos[i + 1] > bestY) bestY = collarMesh.pos[i + 1];
      }
    }
    if (bestY > -Infinity) frontCollarTopY = bestY - 0.0015;
  }
  const segY = 36;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  let lastZ = surfaceFrontZ(refMesh, 0, yBot);
  let topZ = lastZ;
  for (let iy = 0; iy <= segY; iy++) {
    const t = iy / segY;
    const py = yBot + (frontCollarTopY - yBot) * t;
    const best = Math.max(rayFrontZ(meshes, 0, py), rayFrontZ(meshes, 0.004, py), rayFrontZ(meshes, -0.004, py));
    const surfZ = best > -Infinity ? best : lastZ;
    lastZ = surfZ;
    if (iy === segY) topZ = surfZ;
    const sk = nearestSkin(refMesh, 0, Math.min(py, 1.48), surfZ);
    const cols = [[-halfW, surfZ - 0.0018], [-halfW, surfZ + lift], [halfW, surfZ + lift], [halfW, surfZ - 0.0018]];
    for (let c = 0; c < 4; c++) {
      pos.push(cols[c][0], py, cols[c][1]);
      uv.push(c / 3, t);
      jnt.push(...sk.jnt);
      wgt.push(...sk.wgt);
    }
  }
  for (let iy = 0; iy < segY; iy++) {
    const r0 = iy * 4, r1 = (iy + 1) * 4;
    for (let c = 0; c < 3; c++) idx.push(r0 + c, r0 + c + 1, r1 + c, r0 + c + 1, r1 + c + 1, r1 + c);
  }
  const strip = { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
  const skTop = nearestSkin(refMesh, 0, Math.min(frontCollarTopY, 1.48), topZ);
  const pull = makeSkinnedEllipsoid(0, frontCollarTopY - 0.007, topZ + lift + 0.0028, 0.0038, 0.0085, 0.0020, skTop.jnt, skTop.wgt, 10, 6);
  return mergeMeshes([strip, pull]);
}

function buildTorsoUnderLayerEnvelope(items, yMin, yMax) {
  const bins = new Map();
  const N_ANG = 72;
  for (const { glb, excludeHood } of items) {
    const skin = glb.json.skins?.[0];
    const armSet = new Set();
    if (skin) {
      skin.joints.forEach((nodeIdx, jIdx) => {
        if (ARM_BONES.has(glb.json.nodes[nodeIdx]?.name)) armSet.add(jIdx);
      });
    }
    for (const m of glb.json.meshes) {
      for (const p of m.primitives) {
        const pos = accessor(glb.json, glb.bin, p.attributes.POSITION);
        const jnt = p.attributes.JOINTS_0 !== undefined ? accessor(glb.json, glb.bin, p.attributes.JOINTS_0) : null;
        const wgt = p.attributes.WEIGHTS_0 !== undefined ? accessor(glb.json, glb.bin, p.attributes.WEIGHTS_0) : null;
        const nV = pos.length / 3;
        for (let i = 0; i < nV; i++) {
          const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
          if (y < yMin || y > yMax) continue;
          if (excludeHood && y > 1.39 && z < -0.042) continue;
          if (jnt && wgt && armSet.size > 0) {
            let aw = 0;
            for (let k = 0; k < 4; k++) if (armSet.has(jnt[i * 4 + k])) aw += wgt[i * 4 + k];
            if (aw >= 0.22) continue;
          } else if (Math.abs(x) > 0.185) continue;
          const yb = Math.round(y * 100);
          const ab = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * N_ANG) % N_ANG;
          const r = Math.hypot(x, z);
          for (let dy = -1; dy <= 1; dy++) {
            for (let da = -1; da <= 1; da++) {
              const key = `${yb + dy}_${(ab + da + N_ANG) % N_ANG}`;
              if (!bins.has(key) || r > bins.get(key)) bins.set(key, r);
            }
          }
        }
      }
    }
  }
  return bins;
}

function enforceTorsoUnderLayerClearance(pos, clipped, armJointSet, envelope, minGap, yMin, yMax) {
  const N_ANG = 72;
  const nV = pos.length / 3;
  for (let i = 0; i < nV; i++) {
    const aw = vertexArmWeight(clipped, i, armJointSet);
    if (aw >= 0.26) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (y < yMin || y > yMax) continue;
    const yb = Math.round(y * 100);
    const ab = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * N_ANG) % N_ANG;
    const refR = envelope.get(`${yb}_${ab}`);
    if (refR === undefined) continue;
    const r = Math.hypot(x, z);
    const need = refR + minGap;
    if (r > 1e-4 && r < need) {
      const blend = 1 - sstep(0.18, 0.26, aw);
      const scale = (r + (need - r) * blend) / r;
      pos[i * 3] = x * scale;
      pos[i * 3 + 2] = z * scale;
    }
  }
}

const femTopGlbs = [
  "top_tee_fem", "top_jersey_fem", "top_longsleeve_fem",
  "top_hoodie_fem", "top_sweater_fem", "top_sweatshirt_fem",
].map((name) => ({ glb: readGlb(readFileSync(join(ASSETS, `${name}.glb`))), excludeHood: name === "top_hoodie_fem" }));

const femJoggersGlb = readGlb(readFileSync(join(ASSETS, "bottom_joggers_fem.glb")));
const femSweatpantsGlb = readGlb(readFileSync(join(ASSETS, "bottom_sweatpants_fem.glb")));

const femUnderLayerEnv = buildTorsoUnderLayerEnvelope(
  [
    { glb: femPantsGlb, excludeHood: false },
    { glb: femShortsGlb, excludeHood: false },
    { glb: femJoggersGlb, excludeHood: false },
    { glb: femSweatpantsGlb, excludeHood: false },
    ...femTopGlbs,
  ],
  0.90,
  1.50
);

/**
 * Tailored outerwear sculpting pass specifically for the female varsity jacket:
 *   1. Unified structured chest bridge (zero center cleavage dip or molded cup outline)
 *      with a smooth vertical drape from bust apex to the slim hourglass waist.
 *   2. Realistic sleeve volume along upper arms & forearms, rounded shoulder caps,
 *      subtle elbow ease, and natural fabric blousing just above the snug ribbed cuffs.
 *   3. Straight, ripple-free lower hem ready for the snug ribbed waistband.
 */
function tailorVarsityJacketMesh(pos, origPos, origNrm, clipped, armJointSet, { openFront = false, botY = 0.968 }) {
  const nV = pos.length / 3;
  const adj = Array.from({ length: nV }, () => new Set());
  for (let t = 0; t < clipped.idx.length; t += 3) {
    const a = clipped.idx[t], b = clipped.idx[t + 1], c = clipped.idx[t + 2];
    adj[a].add(b); adj[a].add(c);
    adj[b].add(a); adj[b].add(c);
    adj[c].add(a); adj[c].add(b);
  }

  // 1. Unified bust bridge across the full upper chest (eliminates cleavage trench & molded cup outline)
  const N_Y = 28;
  const yMinB = 1.22, yMaxB = 1.44;
  const bustZByY = new Float32Array(N_Y);
  for (let b = 0; b < N_Y; b++) {
    const yb = yMinB + ((b + 0.5) / N_Y) * (yMaxB - yMinB);
    let maxZ = -Infinity;
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, armJointSet) >= 0.22) continue;
      const ax = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (z > 0.03 && Math.abs(y - yb) < 0.014 && ax >= 0.044 && ax <= 0.105 && z > maxZ) maxZ = z;
    }
    bustZByY[b] = maxZ > -Infinity ? maxZ : 0;
  }
  const sampleBustZ = (y) => {
    const f = clamp(((y - yMinB) / (yMaxB - yMinB)) * N_Y - 0.5, 0, N_Y - 1);
    const i0 = Math.floor(f), i1 = Math.min(N_Y - 1, i0 + 1);
    const t = f - i0;
    return bustZByY[i0] * (1 - t) + bustZByY[i1] * t;
  };

  if (!openFront) {
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, armJointSet) >= 0.22) continue;
      if (clipped.tag[i] !== 0 && clipped.tag[i] !== 1) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (z < 0.03 || y < 1.22 || y > 1.43 || Math.abs(x) > 0.098) continue;
      const bz = sampleBustZ(y);
      if (bz <= 0.05) continue;
      const xMask = 1 - sstep(0.055, 0.098, Math.abs(x));
      const yMask = sstep(1.22, 1.265, y) * (1 - sstep(1.39, 1.43, y));
      const bridgeZ = bz - 0.0003 * (1 - Math.abs(x) / 0.098);
      if (z < bridgeZ) {
        pos[i * 3 + 2] = z + (bridgeZ - z) * xMask * yMask;
      }
    }
  }

  // 2. Smooth vertical jacket drape from bust apex (y = 1.345) down to slim hourglass waist (y = 1.135)
  //    Covers full front + lateral underbust width (|x| <= 0.160) so both front & side have ZERO underbust shelf.
  const N_X = 32;
  const xSpan = 0.168;
  const apexZ = new Float32Array(N_X);
  const waistZ = new Float32Array(N_X);
  for (let b = 0; b < N_X; b++) {
    const xb = -xSpan + ((b + 0.5) / N_X) * (2 * xSpan);
    let aMax = -Infinity, wMax = -Infinity;
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, armJointSet) >= 0.24) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (z < 0.01 || Math.abs(x - xb) > 0.018) continue;
      if (y >= 1.315 && y <= 1.365 && z > aMax) aMax = z;
      if (y >= 1.115 && y <= 1.155 && z > wMax) wMax = z;
    }
    apexZ[b] = aMax > -Infinity ? aMax : 0;
    waistZ[b] = wMax > -Infinity ? wMax : 0;
  }
  const sampleCol = (arr, x) => {
    const f = clamp(((x + xSpan) / (2 * xSpan)) * N_X - 0.5, 0, N_X - 1);
    const i0 = Math.floor(f), i1 = Math.min(N_X - 1, i0 + 1);
    const t = f - i0;
    return arr[i0] * (1 - t) + arr[i1] * t;
  };

  const yApex = 1.345, yWaist = 1.135;
  for (let i = 0; i < nV; i++) {
    if (vertexArmWeight(clipped, i, armJointSet) >= 0.24 || clipped.tag[i] !== 0) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (z < 0.010 || y <= yWaist || y >= yApex || Math.abs(x) > 0.160) continue;
    const az = sampleCol(apexZ, x);
    const wz = sampleCol(waistZ, x);
    if (az <= 0.04 || wz <= 0.03 || az <= wz) continue;
    const t = clamp((y - yWaist) / (yApex - yWaist), 0, 1);
    const drapeCurve = 0.58 * t + 0.42 * (t * t * (3 - 2 * t));
    const drapeZ = wz + (az - wz) * drapeCurve;
    if (z < drapeZ) {
      const sideFade = 1 - sstep(0.125, 0.160, Math.abs(x));
      const botFade = sstep(yWaist, yWaist + 0.022, y);
      const topFade = 1 - sstep(yApex - 0.014, yApex, y);
      const w = sideFade * botFade * topFade * (openFront ? 0.78 : 1.0);
      pos[i * 3 + 2] = z + (drapeZ - z) * w;
    }
  }

  // 3. Multi-pass structured torso smoothing (front + side chest + gentle back waist drape)
  //    Strictly outward-biased on bust peaks so bust never collapses into skin or under-shirt.
  for (let pass = 0; pass < 18; pass++) {
    const nextX = new Float32Array(nV);
    const nextZ = new Float32Array(nV);
    for (let i = 0; i < nV; i++) {
      nextX[i] = pos[i * 3];
      nextZ[i] = pos[i * 3 + 2];
    }
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, armJointSet) >= 0.22 || clipped.tag[i] !== 0) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const nb = adj[i];
      if (nb.size === 0) continue;
      let avgX = 0, avgZ = 0;
      for (const j of nb) {
        avgX += pos[j * 3];
        avgZ += pos[j * 3 + 2];
      }
      avgX /= nb.size;
      avgZ /= nb.size;

      if (y >= 1.09 && y <= 1.44 && z >= 0.010) {
        const sMask = (1 - sstep(0.135, 0.168, Math.abs(x))) * sstep(1.09, 1.14, y) * (1 - sstep(1.40, 1.44, y));
        const deltaZ = avgZ - z;
        const factorZ = deltaZ >= 0 ? 0.65 : 0.08;
        nextZ[i] = z + deltaZ * factorZ * sMask;
        if (y >= 1.18 && y <= 1.40) {
          const yLat = sstep(1.18, 1.24, y) * (1 - sstep(1.36, 1.40, y));
          const deltaX = avgX - x;
          const xBlend = (!openFront && Math.abs(x) < 0.085) ? 0.45 : 0.28;
          let nxVal = x + deltaX * xBlend * yLat * sMask;
          if (origPos[i * 3] > 0.002 && nxVal < 0.001) nxVal = 0.001;
          if (origPos[i * 3] < -0.002 && nxVal > -0.001) nxVal = -0.001;
          nextX[i] = nxVal;
        }
      }
      // Smooth the lower-back hollow (z < -0.02, y in [0.97, 1.28]) so the back drapes naturally without duck-tail flare
      if (y >= 0.97 && y <= 1.28 && z < -0.02) {
        const backMask = sstep(0.97, 1.01, y) * (1 - sstep(1.22, 1.28, y)) * (1 - sstep(0.12, 0.17, Math.abs(x)));
        const deltaZ = avgZ - z;
        if (deltaZ < 0) {
          nextZ[i] = z + deltaZ * 0.72 * backMask;
        }
      }
    }
    for (let i = 0; i < nV; i++) {
      pos[i * 3] = nextX[i];
      pos[i * 3 + 2] = nextZ[i];
    }
  }

  // Smooth open-front placket boundary vertices (tag === 4) so the front opening is a clean vertical line
  if (openFront) {
    for (let pass = 0; pass < 14; pass++) {
      const nx = new Float32Array(nV), nz = new Float32Array(nV);
      for (let i = 0; i < nV; i++) { nx[i] = pos[i * 3]; nz[i] = pos[i * 3 + 2]; }
      for (let i = 0; i < nV; i++) {
        if (clipped.tag[i] !== 4) continue;
        const nb = [...adj[i]].filter((j) => clipped.tag[j] === 4);
        if (nb.length === 0) continue;
        let ax = 0, az = 0;
        for (const j of nb) { ax += pos[j * 3]; az += pos[j * 3 + 2]; }
        ax /= nb.length; az /= nb.length;
        nx[i] = pos[i * 3] * 0.5 + ax * 0.5;
        nz[i] = pos[i * 3 + 2] * 0.5 + az * 0.5;
      }
      for (let i = 0; i < nV; i++) { pos[i * 3] = nx[i]; pos[i * 3 + 2] = nz[i]; }
    }
  }

  // 4. Realistic sleeve volume, rounded shoulder caps, subtle elbow ease & cuff blousing
  //    Volume-preserving Taubin smoothing on arm vertices + strict radial floor off skin & tee sleeves.
  const armBlendArr = new Float32Array(nV);
  for (let i = 0; i < nV; i++) {
    armBlendArr[i] = sstep(0.18, 0.42, vertexArmWeight(clipped, i, armJointSet));
  }

  const armCenter = (x, y, z) => {
    const uDist = upperArmDist(x, y, z);
    const fDist = forearmDist(x, y, z);
    if (fDist > 0) {
      const t = clamp(fDist, 0, FORE_ARM_LEN);
      return [L_ELBOW[0] + FORE_ARM_DIR[0] * t, L_ELBOW[1] + FORE_ARM_DIR[1] * t, L_ELBOW[2] + FORE_ARM_DIR[2] * t, uDist, fDist];
    }
    const t = clamp(uDist, 0, UPPER_ARM_LEN);
    return [L_ARM[0] + UPPER_ARM_DIR[0] * t, L_ARM[1] + UPPER_ARM_DIR[1] * t, L_ARM[2] + UPPER_ARM_DIR[2] * t, uDist, fDist];
  };

  for (let pass = 0; pass < 8; pass++) {
    for (const lam of [0.45, -0.47]) {
      const nx = new Float32Array(nV), ny = new Float32Array(nV), nz = new Float32Array(nV);
      for (let i = 0; i < nV; i++) { nx[i] = pos[i * 3]; ny[i] = pos[i * 3 + 1]; nz[i] = pos[i * 3 + 2]; }
      for (let i = 0; i < nV; i++) {
        const b = armBlendArr[i];
        if (b <= 0.01 || clipped.tag[i] !== 0) continue;
        const nb = adj[i];
        if (nb.size === 0) continue;
        let ax = 0, ay = 0, az = 0;
        for (const j of nb) { ax += pos[j * 3]; ay += pos[j * 3 + 1]; az += pos[j * 3 + 2]; }
        ax /= nb.size; ay /= nb.size; az /= nb.size;
        const w = lam * b;
        nx[i] = pos[i * 3] + (ax - pos[i * 3]) * w;
        ny[i] = pos[i * 3 + 1] + (ay - pos[i * 3 + 1]) * w;
        nz[i] = pos[i * 3 + 2] + (az - pos[i * 3 + 2]) * w;
      }
      for (let i = 0; i < nV; i++) { pos[i * 3] = nx[i]; pos[i * 3 + 1] = ny[i]; pos[i * 3 + 2] = nz[i]; }
    }
  }

  // Apply structured shoulder-cap rounding, elbow ease, cuff blousing, AND hard radial floor above skin + tee
  for (let i = 0; i < nV; i++) {
    const b = armBlendArr[i];
    if (b <= 0.01) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const side = x >= 0 ? 1 : -1;
    const ax = Math.abs(x);

    const [cx, cy, cz, uDist, fDist] = armCenter(x, y, z);
    const rx = ax - cx, ry = y - cy, rz = z - cz;
    const rad = Math.hypot(rx, ry, rz);
    if (rad < 1e-4) continue;
    const rnx = rx / rad, rny = ry / rad, rnz = rz / rad;
    const ang = Math.atan2(rz, rx);

    const ox = Math.abs(origPos[i * 3]), oy = origPos[i * 3 + 1], oz = origPos[i * 3 + 2];
    const [ocx, ocy, ocz] = armCenter(origPos[i * 3], oy, oz);
    const skinRad = Math.hypot(ox - ocx, oy - ocy, oz - ocz);

    const cuffSeam = FORE_ARM_LEN * 0.78;
    const inCuff = sstep(cuffSeam - 0.008, cuffSeam + 0.014, fDist);
    let targetEase = 0.0155 * (1 - inCuff) + 0.0085 * inCuff;

    // A. Rounded shoulder cap ease (clears top_tee_fem short sleeves cleanly)
    const shCap = sstep(-0.030, 0.010, uDist) * (1 - sstep(0.065, 0.130, uDist)) * sstep(1.34, 1.44, y);
    targetEase += 0.0055 * shCap;

    // B. Subtle elbow ease + gentle organic fabric fold
    const elbowZone = Math.exp(-Math.pow((fDist + 0.008) / 0.044, 2));
    const elbowCrease = 0.0014 * Math.sin((fDist + 0.008) * 90) * (0.4 + 0.6 * Math.max(0, rnz));
    targetEase += (0.0030 + elbowCrease) * elbowZone;

    // C. Natural sleeve blousing/gathering just above the ribbed cuff (peaks ~1.5cm above cuff seam)
    const blouseUp = sstep(FORE_ARM_LEN * 0.48, FORE_ARM_LEN * 0.70, fDist);
    const blouseDrop = 1 - sstep(FORE_ARM_LEN * 0.73, cuffSeam + 0.003, fDist);
    const gatherWave = 1.0 + 0.18 * Math.sin(ang * 5.0);
    targetEase += 0.0055 * blouseUp * blouseDrop * gatherWave;

    const targetRad = skinRad + targetEase;
    const finalRad = rad + (Math.max(rad, targetRad) - rad) * b;
    const clampedRad = inCuff > 0.1
      ? Math.max(skinRad + 0.0075, rad + (targetRad - rad) * b)
      : finalRad;

    const delta = clampedRad - rad;
    pos[i * 3] = side * (ax + rnx * delta);
    pos[i * 3 + 1] = y + rny * delta;
    pos[i * 3 + 2] = z + rnz * delta;
  }

  // 5. Straighten & tame any outward skirt-like flare on the lower hip/waistband zone (botY .. botY + 0.085)
  const bandTopY = botY + 0.085;
  for (let i = 0; i < nV; i++) {
    if (vertexArmWeight(clipped, i, armJointSet) >= 0.22) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (y < botY - 0.01 || y > bandTopY) continue;
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const cinch = 1 - sstep(botY, botY + 0.045, y);
    const pullIn = 0.0025 * cinch;
    const newR = Math.max(0.05, r - pullIn);
    const s = newR / r;
    pos[i * 3] = x * s;
    pos[i * 3 + 2] = z * s;
  }

  // 6. Hard safety floor: guarantee ZERO torso skin poke-through anywhere (min 8.5mm outside original body normal)
  for (let i = 0; i < nV; i++) {
    if (vertexArmWeight(clipped, i, armJointSet) >= 0.25) continue;
    const x0 = origPos[i * 3], y0 = origPos[i * 3 + 1], z0 = origPos[i * 3 + 2];
    const nx = origNrm[i * 3], ny = origNrm[i * 3 + 1], nz = origNrm[i * 3 + 2];
    const sd = (pos[i * 3] - x0) * nx + (pos[i * 3 + 1] - y0) * ny + (pos[i * 3 + 2] - z0) * nz;
    const floor = 0.0085;
    if (sd < floor) {
      const push = floor - sd;
      pos[i * 3] += nx * push;
      if (clipped.tag[i] === 0) pos[i * 3 + 1] += ny * push;
      pos[i * 3 + 2] += nz * push;
    }
  }
}

console.log("--- Building Female Outerwear ---");
const FEM_JACKET_SPECS = [
  { name: "outerwear_bomber_fem", kind: "bomber", open: false, botY: 0.968, torsoOff: 0.0088, waistOff: 0.0092, armOff: 0.0082, gap: 0.0046, hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "outerwear_bomber_open_fem", kind: "bomber", open: true, botY: 0.968, torsoOff: 0.0088, waistOff: 0.0092, armOff: 0.0082, gap: 0.0046, hides: ["upperArms", "elbows"] },
  { name: "outerwear_varsity_fem", kind: "varsity", open: false, botY: 0.968, torsoOff: 0.0096, waistOff: 0.0094, armOff: 0.0155, gap: 0.0048, hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "outerwear_varsity_open_fem", kind: "varsity", open: true, botY: 0.968, torsoOff: 0.0096, waistOff: 0.0094, armOff: 0.0155, gap: 0.0048, hides: ["upperArms", "elbows"] },
  { name: "outerwear_puffer_fem", kind: "puffer", open: false, botY: 0.964, torsoOff: 0.0112, waistOff: 0.0118, armOff: 0.0098, gap: 0.0052, hides: ["chest", "abdomen", "waist", "upperArms", "elbows"] },
  { name: "outerwear_puffer_open_fem", kind: "puffer", open: true, botY: 0.964, torsoOff: 0.0112, waistOff: 0.0118, armOff: 0.0098, gap: 0.0052, hides: ["upperArms", "elbows"] },
];

for (const spec of FEM_JACKET_SPECS) {
  const tplGlb = makeFemaleSkeletonTemplate(spec.name, "outerwear", spec.hides, 4, 3);
  const rawBody = loadWeldedParts(femGlb, UPPER_PARTS, IDENTITY_REMAP);
  let clipped = clipMesh(rawBody, femJacketNeckFn, 1);
  clipped = clipMesh(clipped, (_x, y) => spec.botY - y, 2);
  clipped = clipMesh(clipped, femJacketSleeveFn, 3);
  if (spec.open) clipped = clipMesh(clipped, femOpenFrontCutFn, 4);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 8, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const x0 = origPos[i * 3], y0 = origPos[i * 3 + 1], z0 = origPos[i * 3 + 2];
    const isArm = vertexArmWeight(clipped, i, FEM_ARM_JOINT_SET) >= 0.25;
    const waistFlare = !isArm ? sstep(1.16, 1.03, y0) : 0;
    let off = isArm ? spec.armOff : spec.torsoOff + (spec.waistOff - spec.torsoOff) * waistFlare;

    if (spec.kind === "puffer") {
      const armBlend = sstep(0.135, 0.185, Math.abs(x0));
      const ad = Math.hypot(Math.abs(x0) - L_ARM[0], y0 - L_ARM[1], z0 - L_ARM[2]);
      const torsoBaffle = 0.0040 * Math.pow(Math.abs(Math.sin(((y0 - spec.botY) * Math.PI) / 0.064)), 0.55);
      const armBaffle = 0.0032 * Math.pow(Math.abs(Math.sin((ad * Math.PI) / 0.068)), 0.55);
      off += torsoBaffle * (1 - armBlend) + armBaffle * armBlend;
    }

    let snx = smoothNrm[i * 3], sny = smoothNrm[i * 3 + 1], snz = smoothNrm[i * 3 + 2];
    if (!isArm && z0 > 0.05 && y0 >= 1.22 && y0 <= 1.42 && Math.abs(x0) < 0.065 && x0 * snx < 0) {
      snx *= 0.10;
      const sl = Math.hypot(snx, sny, snz) || 1;
      snx /= sl; sny /= sl; snz /= sl;
    }

    let px = smoothed[i * 3] + snx * off;
    let py = smoothed[i * 3 + 1] + sny * off;
    let pz = smoothed[i * 3 + 2] + snz * off;
    if (clipped.tag[i] === 2) py = y0;

    const dx = px - x0, dy = py - y0, dz = pz - z0;
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    const minFloor = isArm ? spec.armOff * 0.85 : spec.torsoOff * 0.85 + 0.003 * waistFlare;
    if (sd < minFloor) {
      const push = minFloor - sd;
      let pnx = origNrm[i * 3];
      if (!isArm && z0 > 0.05 && y0 >= 1.22 && y0 <= 1.42 && Math.abs(x0) < 0.065 && x0 * pnx < 0) pnx *= 0.10;
      px += pnx * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }
    if (!isArm && z0 > 0.04 && y0 >= 1.15 && y0 <= 1.44) {
      if (x0 > 0.002 && px < 0.001) px = 0.001;
      if (x0 < -0.002 && px > -0.001) px = -0.001;
    }
    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  if (spec.kind === "varsity") {
    tailorVarsityJacketMesh(offsetPos, origPos, origNrm, clipped, FEM_ARM_JOINT_SET, {
      openFront: spec.open,
      botY: spec.botY,
    });
  } else {
    applyNaturalChestDrape(offsetPos, origPos, origNrm, clipped, FEM_ARM_JOINT_SET, {
      bridgeStrength: 0.96,
      underBustDrape: 0.92,
      drapePower: 0.52,
      smoothPasses: 10,
      openFront: spec.open,
    });
  }

  // Push cleanly outside all female tops & bottoms with extra buffer before smoothing
  enforceTorsoUnderLayerClearance(offsetPos, clipped, FEM_ARM_JOINT_SET, femUnderLayerEnv, spec.gap + 0.0012, spec.botY - 0.015, 1.49);

  // Smooth out any discrete radial-bin steps introduced by under-layer clearance
  applyNaturalChestDrape(offsetPos, origPos, origNrm, clipped, FEM_ARM_JOINT_SET, {
    bridgeStrength: 0,
    underBustDrape: 0,
    smoothPasses: spec.kind === "varsity" ? 4 : 5,
    openFront: spec.open,
  });
  smoothHemBandXZ(offsetPos, clipped, FEM_ARM_JOINT_SET, spec.botY - 0.01, 1.12, spec.kind === "varsity" ? 10 : 5);

  // Final hard-guarantee clearance pass AFTER all smoothing so under-shirts, bottoms, & skin can NEVER poke through
  enforceTorsoUnderLayerClearance(offsetPos, clipped, FEM_ARM_JOINT_SET, femUnderLayerEnv, spec.gap, spec.botY - 0.015, 1.49);
  if (spec.kind === "varsity") {
    for (let i = 0; i < nV; i++) {
      if (vertexArmWeight(clipped, i, FEM_ARM_JOINT_SET) >= 0.25) continue;
      const x0 = origPos[i * 3], y0 = origPos[i * 3 + 1], z0 = origPos[i * 3 + 2];
      const nx = origNrm[i * 3], ny = origNrm[i * 3 + 1], nz = origNrm[i * 3 + 2];
      const sd = (offsetPos[i * 3] - x0) * nx + (offsetPos[i * 3 + 1] - y0) * ny + (offsetPos[i * 3 + 2] - z0) * nz;
      const floor = 0.0095;
      if (sd < floor) {
        const push = floor - sd;
        offsetPos[i * 3] += nx * push;
        if (clipped.tag[i] === 0) offsetPos[i * 3 + 1] += ny * push;
        offsetPos[i * 3 + 2] += nz * push;
      }
    }
  }

  const shellMesh = { ...clipped, pos: offsetPos };
  const bodyNoCuffs = clipMesh(shellMesh, femCuffSeamFn, 30);
  const cuffsOnly = clipMesh(shellMesh, (x, y, z) => -femCuffSeamFn(x, y, z), 31);
  const cuffMesh = extrudePatch(cuffsOnly, spec.kind === "varsity" ? 0.0022 : 0.0020, 0.0005);

  const useHemBand = spec.kind === "bomber" || spec.kind === "varsity";
  const hemLineY = spec.botY + 0.036;
  const mainShell = useHemBand ? clipMesh(bodyNoCuffs, (_x, y) => hemLineY - y, 32) : bodyNoCuffs;
  const hemOnly = useHemBand ? clipMesh(bodyNoCuffs, (_x, y) => y - hemLineY, 33) : null;
  const hemMesh = hemOnly
    ? extrudePatch(
        hemOnly,
        spec.kind === "varsity" ? 0.0022 : 0.0018,
        0.0005,
        (_x, y) => (spec.kind === "varsity" ? -0.0018 : -0.0012) * (1 - sstep(spec.botY, spec.botY + 0.024, y))
      )
    : null;

  const collarMesh = buildFemaleCollar(shellMesh, {
    height: spec.kind === "puffer" ? 0.024 : 0.015,
    thick: spec.kind === "puffer" ? 0.0085 : 0.0064,
    inward: spec.kind === "puffer" ? 0.0085 : 0.0062,
    smoothPasses: spec.kind === "varsity" ? 16 : 12,
  });

  let openPlacketMesh = null;
  if (spec.open) {
    const placketPatch = clipMesh(mainShell, (x, y, z) => {
      if (z < 0.03) return 1;
      const halfGap = 0.032 + 0.018 * sstep(1.44, 0.98, y);
      return Math.abs(x) - (halfGap + 0.014);
    }, 13);
    openPlacketMesh = extrudePatch(placketPatch, 0.0018, 0.0005);
  }

  const rimTuck = (_v, x, y, z, nx, _ny, nz, tag) => {
    if (tag === 2 || tag === 4) return [x - nx * 0.0030, y + (tag === 2 ? 0.0035 : 0), z - nz * 0.0030];
    return null;
  };

  const parts = [];
  if (spec.kind === "varsity") {
    const torsoOnly = clipMesh(mainShell, femVarsityArmholeFn, 20);
    const sleevesOnly = clipMesh(mainShell, (x, y, z) => -femVarsityArmholeFn(x, y, z), 21);
    parts.push({ material: "primary", mesh: addBoundaryRim(torsoOnly, rimTuck) });
    const chestPatch = buildFemaleChestPatch(torsoOnly);
    parts.push({ material: "secondary", mesh: mergeMeshes([sleevesOnly, chestPatch]) });
    const centerPlacket = !spec.open ? buildFemaleVarsityPlacket(shellMesh, hemMesh, spec.botY + 0.002, 1.466) : null;
    parts.push({ material: "primary_dark", mesh: mergeMeshes([collarMesh, hemMesh, cuffMesh, centerPlacket, openPlacketMesh]) });
    if (!spec.open) {
      const snaps = [];
      const snapYs = [0.984, 1.032, 1.115, 1.200, 1.285, 1.372, 1.458];
      for (const by of snapYs) {
        const r = rayFrontZ([centerPlacket, shellMesh, hemMesh], 0, by);
        const bz = (r > -Infinity ? r : surfaceFrontZ(shellMesh, 0, by)) + 0.0022;
        const sk = nearestSkin(shellMesh, 0, by, bz);
        snaps.push(makeSkinnedEllipsoid(0, by, bz, 0.0058, 0.0058, 0.0022, sk.jnt, sk.wgt, 12, 8));
      }
      parts.push({ material: "metal", mesh: mergeMeshes(snaps) });
    }
  } else if (spec.kind === "puffer") {
    parts.push({ material: "primary", mesh: addBoundaryRim(mainShell, rimTuck) });
    parts.push({ material: "primary_dark", mesh: mergeMeshes([collarMesh, cuffMesh, openPlacketMesh]) });
    if (!spec.open) parts.push({ material: "metal", mesh: buildFemaleZipper(shellMesh, collarMesh, hemMesh, spec.botY + 0.004) });
  } else {
    parts.push({ material: "primary", mesh: addBoundaryRim(mainShell, rimTuck) });
    const pocketClip = clipMesh(mainShell, (x, y, z) => {
      if (x < 0.16) return 1;
      const d = upperArmDist(x, y, z);
      return Math.max(Math.abs(d - UPPER_ARM_LEN * 0.42) - 0.026, Math.abs(z + 0.032) - 0.018);
    }, 24);
    const sleevePocket = extrudePatch(pocketClip, 0.0022, 0.0005);
    parts.push({ material: "primary_dark", mesh: mergeMeshes([collarMesh, hemMesh, cuffMesh, sleevePocket, openPlacketMesh]) });
    if (!spec.open) parts.push({ material: "metal", mesh: buildFemaleZipper(shellMesh, collarMesh, hemMesh, spec.botY + 0.004) });
  }

  writeMultiPartGlb(join(ASSETS, `${spec.name}.glb`), spec.name, tplGlb, parts);
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. FEMALE SHOES (built directly to superhero_female.glb foot Z[-0.095..0.161])
// ═══════════════════════════════════════════════════════════════════════════

const Z_HEEL = -0.100;
const Z_TOE = 0.170;

function femFootCenterX(z) {
  return 0.143 + 0.011 * sstep(-0.05, 0.07, z) - 0.015 * sstep(0.095, 0.165, z);
}

function femSoleHalfW(z, pad = 0) {
  const zMin = Z_HEEL - pad;
  const zMax = Z_TOE + pad;
  const zc = clamp(z, zMin + 1e-5, zMax - 1e-5);
  const midW = 0.041 + 0.024 * sstep(-0.065, 0.095, zc) + pad;
  let toeScale = 1.0;
  if (zc > 0.098) {
    const t = clamp((zc - 0.098) / (zMax - 0.098), 0, 1);
    toeScale = Math.pow(Math.max(0, 1 - Math.pow(t, 1.9)), 1 / 1.9);
  }
  let heelScale = 1.0;
  if (zc < -0.052) {
    const t = clamp((-0.052 - zc) / (-0.052 - zMin), 0, 1);
    heelScale = Math.pow(Math.max(0, 1 - Math.pow(t, 1.95)), 1 / 1.95);
  }
  return Math.max(0.004, midW * toeScale * heelScale);
}

function femToeSpring(z) {
  return 0.0032 * Math.pow(sstep(0.110, 0.176, z), 1.6);
}

function femPerimeterPoint(u, pad = 0) {
  const a = u * Math.PI * 2;
  const cosA = Math.cos(a), sinA = Math.sin(a);
  const zMin = Z_HEEL - pad, zMax = Z_TOE + pad;
  const z = (zMin + zMax) * 0.5 + cosA * (zMax - zMin) * 0.5;
  const hw = femSoleHalfW(z, pad);
  const poleBlend = sstep(0.0, 0.35, Math.abs(sinA));
  const x = femFootCenterX(z) + (sinA >= 0 ? 1 : -1) * hw * (poleBlend + (1 - poleBlend) * Math.abs(sinA) / 0.35);
  return { x, z, hw, cosA, sinA, spring: femToeSpring(z) };
}

function buildFemCupSole(side, soleH, weltPad, jnt4, wgt4) {
  const segU = 40;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const perim = [];
  for (let iu = 0; iu <= segU; iu++) perim.push(femPerimeterPoint(iu / segU, weltPad));
  const rings = [
    { yOff: 0.0, radOff: -0.0012 },
    { yOff: 0.0024, radOff: 0.0005 },
    { yOff: soleH - 0.0024, radOff: 0.0007 },
    { yOff: soleH, radOff: -0.0005 },
    { yOff: soleH - 0.0048, radOff: -0.0042 },
  ];
  const zMid = (Z_HEEL + Z_TOE) * 0.5;
  for (let ir = 0; ir < rings.length; ir++) {
    for (let iu = 0; iu <= segU; iu++) {
      const p = perim[iu];
      const dx = p.x - femFootCenterX(p.z), dz = p.z - zMid;
      const dl = Math.hypot(dx, dz) || 1;
      pos.push(side * (p.x + (dx / dl) * rings[ir].radOff), rings[ir].yOff + p.spring - 0.001, p.z + (dz / dl) * rings[ir].radOff);
      uv.push(iu / segU, ir / (rings.length - 1));
      jnt.push(...jnt4); wgt.push(...wgt4);
    }
  }
  const row = segU + 1;
  for (let ir = 0; ir < rings.length - 1; ir++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = ir * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const botC = pos.length / 3;
  pos.push(side * 0.145, -0.001, zMid); uv.push(0.5, 0.5); jnt.push(...jnt4); wgt.push(...wgt4);
  const topC = pos.length / 3;
  pos.push(side * 0.145, soleH - 0.0055, zMid); uv.push(0.5, 0.5); jnt.push(...jnt4); wgt.push(...wgt4);
  const lastRow = (rings.length - 1) * row;
  for (let iu = 0; iu < segU; iu++) {
    if (side > 0) { idx.push(botC, iu + 1, iu); idx.push(topC, lastRow + iu, lastRow + iu + 1); }
    else { idx.push(botC, iu, iu + 1); idx.push(topC, lastRow + iu + 1, lastRow + iu); }
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };
}

function femProfileTopY(z, soleH, isHigh, shaftTopY) {
  const dToe = Math.max(0, (Z_TOE - 0.002) - z);
  const bumper = Math.pow(Math.min(1, dToe / 0.036), 0.55);
  const toeBoxH = 0.021 + 0.024 * sstep(0.160, 0.082, z);
  const vampRise = (isHigh ? 0.050 : 0.034) * sstep(0.090, -0.005, z);
  let y = soleH + toeBoxH * bumper + vampRise;
  if (isHigh && shaftTopY) {
    y += Math.max(0, shaftTopY - y) * sstep(0.025, -0.015, z);
  }
  return y;
}

function buildFemSneakerUpper(side, { soleH, collarTopY, isHigh = false, weltPad = 0.002 }, footJnt, footWgt, ankleJnt, ankleWgt) {
  const segU = 40, segV = 16;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const ankCx = 0.139, ankCz = -0.043;
  const ankRx = isHigh ? 0.038 : 0.043;
  const ankRz = isHigh ? 0.047 : 0.051;

  const evalUV = (u, v) => {
    const a = u * Math.PI * 2;
    const cosA = Math.cos(a), sinA = Math.sin(a);
    const p0 = femPerimeterPoint(u, weltPad - 0.0020);
    const x0 = p0.x, z0 = p0.z, y0 = soleH - 0.003 + p0.spring;
    const x1 = ankCx + sinA * ankRx, z1 = ankCz + cosA * ankRz;
    const y1 = isHigh
      ? collarTopY - 0.006 * sstep(-0.01, -0.08, z1)
      : collarTopY - 0.011 * Math.abs(sinA) + 0.008 * sstep(-0.015, 0.015, z1) + 0.005 * sstep(-0.055, -0.085, z1);
    const frontMask = sstep(-0.20, 0.55, cosA);
    const wallFrac = sstep(0.0, 0.32, v);
    const vampFrac = sstep(0.12, 1.0, v);
    const tXZ = frontMask * (0.12 * wallFrac + 0.88 * Math.pow(vampFrac, 1.25)) + (1 - frontMask) * Math.pow(v, 0.95);
    const lx = x0 + (x1 - x0) * tXZ;
    const lz = z0 + (z1 - z0) * tXZ;
    const ceilingY = femProfileTopY(lz, soleH, isHigh, collarTopY);
    const frontY = y0 + (ceilingY - y0) * Math.pow(wallFrac, 0.65) * (1 - Math.pow(vampFrac, 2.8)) + (y1 - y0) * Math.pow(vampFrac, 2.8);
    const frontFinalY = frontY * (1 - sstep(0.82, 1.0, v)) + y1 * sstep(0.82, 1.0, v);
    const backFinalY = y0 + (y1 - y0) * v;
    const ly = backFinalY * (1 - frontMask) + frontFinalY * frontMask + 0.0022 * Math.sin(wallFrac * Math.PI) * frontMask;
    return { lx, ly, lz };
  };

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const { lx, ly, lz } = evalUV(u, v);
      pos.push(side * lx, ly, lz);
      uv.push(u, v);
      const sb = sstep(0.110, 0.152, ly);
      if (sb <= 0.01) { jnt.push(...footJnt); wgt.push(...footWgt); }
      else if (sb >= 0.99) { jnt.push(...ankleJnt); wgt.push(...ankleWgt); }
      else { jnt.push(footJnt[0], ankleJnt[0], 0, 0); wgt.push(1 - sb, sb, 0, 0); }
    }
  }
  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const rimOff = segV * row;
  const innerStart = pos.length / 3;
  for (let iu = 0; iu <= segU; iu++) {
    const src = rimOff + iu;
    const cx = side * ankCx, cz = ankCz;
    pos.push(cx + (pos[src * 3] - cx) * 0.84, pos[src * 3 + 1] - 0.016, cz + (pos[src * 3 + 2] - cz) * 0.84);
    uv.push(iu / segU, 1.0);
    jnt.push(jnt[src * 4], jnt[src * 4 + 1], jnt[src * 4 + 2], jnt[src * 4 + 3]);
    wgt.push(wgt[src * 4], wgt[src * 4 + 1], wgt[src * 4 + 2], wgt[src * 4 + 3]);
  }
  for (let iu = 0; iu < segU; iu++) {
    const a = rimOff + iu, b = a + 1, c = innerStart + iu, d = c + 1;
    if (side > 0) idx.push(a, b, c, b, d, c);
    else idx.push(a, c, b, b, c, d);
  }
  const mesh = { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) };

  const exactSurfaceY = (targetX, targetZ) => {
    let hitY = -Infinity;
    for (let t = 0; t < mesh.idx.length; t += 3) {
      const ia = mesh.idx[t] * 3, ib = mesh.idx[t + 1] * 3, ic = mesh.idx[t + 2] * 3;
      const ax = mesh.pos[ia], ay = mesh.pos[ia + 1], az = mesh.pos[ia + 2];
      const bx = mesh.pos[ib], by = mesh.pos[ib + 1], bz = mesh.pos[ib + 2];
      const cx = mesh.pos[ic], cy = mesh.pos[ic + 1], cz = mesh.pos[ic + 2];
      if (targetX < Math.min(ax, bx, cx) - 1e-5 || targetX > Math.max(ax, bx, cx) + 1e-5) continue;
      if (targetZ < Math.min(az, bz, cz) - 1e-5 || targetZ > Math.max(az, bz, cz) + 1e-5) continue;
      const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = targetX - ax, v2z = targetZ - az;
      const d00 = v0x * v0x + v0z * v0z, d01 = v0x * v1x + v0z * v1z, d02 = v0x * v2x + v0z * v2z;
      const d11 = v1x * v1x + v1z * v1z, d12 = v1x * v2x + v1z * v2z;
      const den = d00 * d11 - d01 * d01;
      if (Math.abs(den) < 1e-12) continue;
      const bu = (d11 * d02 - d01 * d12) / den, bv = (d00 * d12 - d01 * d02) / den;
      if (bu >= -1e-4 && bv >= -1e-4 && bu + bv <= 1 + 1e-4) {
        const y = ay + bu * (cy - ay) + bv * (by - ay);
        if (y > hitY && y < collarTopY + 0.012) hitY = y;
      }
    }
    return hitY;
  };
  return { mesh, exactSurfaceY, evalUV };
}

function buildFemLaces(side, exactSurfaceY, zList, jnt4, wgt4) {
  const tubes = [];
  for (const z of zList) {
    const cx = side * femFootCenterX(z);
    const halfW = 0.017;
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const px = cx + (-1 + (2 * k) / 6) * halfW;
      const sy = exactSurfaceY(px, z);
      if (sy !== -Infinity) pts.push([px, sy + 0.0006, z]);
    }
    if (pts.length >= 2) tubes.push(makeSkinnedTube(pts, 0.0020, 0.0015, jnt4, wgt4, 6));
  }
  return mergeMeshes(tubes);
}

function buildFemSlide(side, jnt4, wgt4) {
  const footbed = buildFemCupSole(side, 0.017, 0.004, jnt4, wgt4);
  const segU = 20, segZ = 8;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = 0.012 + tz * 0.075;
    const cx = femFootCenterX(z), hw = femSoleHalfW(z, 0.0035);
    const archH = 0.078 - 0.015 * tz;
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU, ang = tu * Math.PI;
      pos.push(side * (cx - Math.cos(ang) * hw), 0.013 + Math.sin(ang) * archH, z);
      uv.push(tu, tz); jnt.push(...jnt4); wgt.push(...wgt4);
    }
  }
  const row = segU + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iz * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const outerCount = pos.length / 3;
  const thick = 0.0055;
  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = 0.012 + tz * 0.075;
    const cx = femFootCenterX(z), hw = femSoleHalfW(z, 0.0035) - thick;
    const archH = 0.078 - 0.015 * tz - thick;
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU, ang = tu * Math.PI;
      pos.push(side * (cx - Math.cos(ang) * hw), 0.013 + Math.sin(ang) * archH, z);
      uv.push(tu, tz); jnt.push(...jnt4); wgt.push(...wgt4);
    }
  }
  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = outerCount + iz * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  for (const iz of [0, segZ]) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iz * row + iu, b = a + 1, c = outerCount + iz * row + iu, d = c + 1;
      if ((iz === 0) !== (side > 0)) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  return mergeMeshes([footbed, { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) }]);
}

function getFemFootBones(tplGlb) {
  const map = new Map(tplGlb.json.skins[0].joints.map((ni, ji) => [tplGlb.json.nodes[ni].name, ji]));
  return {
    lFoot: map.get("LeftFoot") ?? 0,
    rFoot: map.get("RightFoot") ?? 0,
    lLeg: map.get("LeftLeg") ?? map.get("LeftFoot") ?? 0,
    rLeg: map.get("RightLeg") ?? map.get("RightFoot") ?? 0,
  };
}

console.log("--- Building Female Shoes ---");
for (const shoeSpec of [
  { name: "shoes_sneaker_fem", soleH: 0.018, collarTopY: 0.104, isHigh: false, weltPad: 0.002, lacesZ: [0.028, 0.044, 0.060, 0.076], hides: ["feet"] },
  { name: "shoes_hightop_fem", soleH: 0.020, collarTopY: 0.155, isHigh: true, weltPad: 0.002, lacesZ: [0.042, 0.054, 0.066, 0.078, 0.090], hides: ["feet", "ankles"] },
  { name: "shoes_boots_fem", soleH: 0.022, collarTopY: 0.188, isHigh: true, weltPad: 0.003, lacesZ: [0.032, 0.044, 0.056, 0.068, 0.080], hides: ["feet", "ankles"] },
]) {
  const tplGlb = makeFemaleSkeletonTemplate(shoeSpec.name, "shoes", shoeSpec.hides, 2, 2);
  const b = getFemFootBones(tplGlb);
  const soles = [], uppers = [], laces = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    const aj = [side > 0 ? b.lLeg : b.rLeg, 0, 0, 0], aw = [1, 0, 0, 0];
    soles.push(buildFemCupSole(side, shoeSpec.soleH, shoeSpec.weltPad, fj, fw));
    const { mesh: up, exactSurfaceY } = buildFemSneakerUpper(side, shoeSpec, fj, fw, aj, aw);
    uppers.push(up);
    laces.push(buildFemLaces(side, exactSurfaceY, shoeSpec.lacesZ, fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, `${shoeSpec.name}.glb`), shoeSpec.name, tplGlb, [
    { material: "sole", mesh: mergeMeshes(soles) },
    { material: "primary", mesh: mergeMeshes(uppers) },
    { material: "laces", mesh: mergeMeshes(laces) },
  ]);
}

{
  const tplGlb = makeFemaleSkeletonTemplate("shoes_slides_fem", "shoes", [], 2, 2);
  const b = getFemFootBones(tplGlb);
  const slides = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    slides.push(buildFemSlide(side, fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, "shoes_slides_fem.glb"), "shoes_slides_fem", tplGlb, [
    { material: "primary", mesh: mergeMeshes(slides) },
  ]);
}
