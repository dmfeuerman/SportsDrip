#!/usr/bin/env node
/**
 * Generates clean, form-fitting hero-rig tops directly from `superhero_male.glb`:
 *   - `top_tee.glb`
 *   - `top_jersey.glb`
 *   - `top_longsleeve.glb`
 *   - `top_hoodie.glb` (clean resting hood, kangaroo pocket, ribbed cuffs/hem, drawstrings)
 *   - `top_sweater.glb`
 *   - `top_sweatshirt.glb`
 *
 * Guarantees:
 *   - Zero stretched edges / zero "tails"
 *   - Explicit clearance over `bottom_pants.glb` & `bottom_shorts.glb` (zero pants clipping)
 *   - Clean tucked hems and multi-material trims matching the catalog thumbnails.
 *
 *   node scripts/avatar/hero_tops.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGlb } from "./glb.mjs";
import {
  addBoundaryRim,
  buildJointRemap,
  buildRadialEnvelope,
  clipMesh,
  computeNormals,
  enforceRadialClearance,
  extrudePatch,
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

// Hero arm landmarks (Left side; mirrored for Right side via |x|)
const L_ARM = [0.2065, 1.4306, -0.0343];
const L_ELBOW = [0.2884, 1.2003, -0.0445];
const L_HAND = [0.3535, 0.9745, -0.0111];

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

function crewNeckFn(x, y, z) {
  const neckY = 1.516 - 0.046 * Math.max(0, (z + 0.015) / 0.11);
  return y - neckY;
}

function hoodieNeckFn(x, y, z) {
  const neckY = 1.522 - 0.048 * Math.max(0, (z + 0.015) / 0.11);
  return y - neckY;
}

function jerseyNeckFn(x, y, z) {
  const frontDip = Math.max(0, (z + 0.015) / 0.11);
  const centerMask = 1 - sstep(0.055, 0.135, Math.abs(x));
  const neckY = 1.518 - (0.040 + 0.070 * centerMask) * frontDip;
  return y - neckY;
}

function shortSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.19) return -1;
  const d = dot3([ax - L_ARM[0], y - L_ARM[1], z - L_ARM[2]], UPPER_ARM_DIR);
  return d - UPPER_ARM_LEN * 0.52;
}

function longSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.24) return -1;
  const d = dot3([ax - L_ELBOW[0], y - L_ELBOW[1], z - L_ELBOW[2]], FORE_ARM_DIR);
  return d - FORE_ARM_LEN * 0.90;
}

function sleevelessFn(x, y, _z) {
  const ax = Math.abs(x);
  const limit = 0.195 - 0.020 * sstep(1.36, 1.50, y);
  return ax - limit;
}

function forearmDist(x, y, z) {
  const ax = Math.abs(x);
  return dot3([ax - L_ELBOW[0], y - L_ELBOW[1], z - L_ELBOW[2]], FORE_ARM_DIR);
}

/** Build a clean, smooth sculpted resting hood behind the hero's neck/upper back. */
function buildRestingHood(refMesh) {
  // Parametric draped hood torus-arc behind the neck, smoothly hugging the upper back
  // with zero stretched edges or discontinuous projections.
  const segU = 28; // around neck from right collarbone -> back -> left collarbone
  const segV = 14; // cross-section loop from inner collar -> outer fold -> lower back drape
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];

  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU; // 0 = right front, 0.5 = center back, 1 = left front
    const ang = -Math.PI * 0.62 + u * Math.PI * 1.24; // angle around back of neck (0 = straight back -Z)
    const backness = Math.cos(ang * 0.78); // 1 at center back, ~0.2 at front ends
    const endTaper = Math.sin(u * Math.PI); // 0 at ends, 1 at center back

    // Spine curve of the resting hood around the back of the neck
    const rNeck = 0.088 + 0.018 * backness;
    const cx = Math.sin(ang) * rNeck;
    const cz = -0.024 - Math.cos(ang) * rNeck;
    const cy = 1.505 - 0.026 * (1 - backness);

    // Outward radial direction in XZ from neck center (0, -0.018)
    const ox = Math.sin(ang);
    const oz = -Math.cos(ang);

    // Cross-section size: plump resting fold in back, tapering cleanly into the front neckline
    const drOut = 0.016 + 0.024 * endTaper; // radial projection outward behind neck
    const drDown = 0.018 + 0.068 * endTaper; // drape downward along upper back
    const drUp = 0.010 + 0.022 * endTaper; // soft rise behind neck

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const phi = v * Math.PI * 2;
      // Asymmetric teardrop cross-section: flat against back/neck on inside, soft draped fold on outside/bottom
      const cp = Math.cos(phi); // +1 = outward, -1 = inward toward neck
      const sp = Math.sin(phi); // +1 = up, -1 = down
      const radOff = cp >= 0 ? cp * drOut : cp * (0.010 * endTaper + 0.004);
      const yOff = sp >= 0 ? sp * drUp : sp * drDown;

      let px = cx + ox * radOff;
      let py = cy + yOff;
      let pz = cz + oz * radOff;

      // Tuck the lower drape slightly toward the upper back so it rests naturally on the shoulders
      if (sp < 0) {
        pz += (-sp) * 0.012 * backness;
      }

      pos.push(px, py, pz);
      uv.push(u, v);
      const sk = nearestSkin(refMesh, px, Math.min(py, 1.50), pz);
      jnt.push(...sk.jnt);
      wgt.push(...sk.wgt);
    }
  }

  const row = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * row + iv;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    jnt: new Uint16Array(jnt),
    wgt: new Float32Array(wgt),
    idx: new Uint32Array(idx),
  };
}

/** Find front-most Z on a mesh near (targetX, targetY) for flush seating of drawstrings/buttons. */
function surfaceFrontZ(mesh, targetX, targetY) {
  let bestZ = -Infinity;
  let bestD = Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const x = mesh.pos[i], y = mesh.pos[i + 1], z = mesh.pos[i + 2];
    if (z < 0.03) continue;
    const d = Math.hypot(x - targetX, y - targetY);
    if (d < 0.032) {
      if (z > bestZ) bestZ = z;
    } else if (d < bestD && bestZ === -Infinity) {
      bestD = d;
    }
  }
  if (bestZ !== -Infinity) return bestZ;
  // Fallback nearest
  let bDist = Infinity, bZ = 0.13;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const z = mesh.pos[i + 2];
    if (z < 0.03) continue;
    const d = Math.hypot(mesh.pos[i] - targetX, mesh.pos[i + 1] - targetY);
    if (d < bDist) { bDist = d; bZ = z; }
  }
  return bZ;
}

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const pantsGlb = readGlb(readFileSync(join(ASSETS, "bottom_pants.glb")));
const shortsGlb = readGlb(readFileSync(join(ASSETS, "bottom_shorts.glb")));

// Combined pants + shorts radial envelope at the waist so NO top ever clips bottoms!
const pantsEnv = buildRadialEnvelope(pantsGlb, 0.90, 1.12, 0.22);
const shortsEnv = buildRadialEnvelope(shortsGlb, 0.90, 1.12, 0.22);
for (const [k, r] of shortsEnv.entries()) {
  if (!pantsEnv.has(k) || r > pantsEnv.get(k)) pantsEnv.set(k, r);
}

const TOP_SPECS = [
  {
    name: "top_tee",
    neckFn: crewNeckFn,
    sleeveFn: shortSleeveFn,
    botY: 0.975,
    offsetM: 0.0085,
    waistOffsetM: 0.0155,
    minClearM: 0.005,
    pantsGap: 0.0038,
    kind: "tee",
  },
  {
    name: "top_jersey",
    neckFn: jerseyNeckFn,
    sleeveFn: sleevelessFn,
    botY: 0.955,
    offsetM: 0.0085,
    waistOffsetM: 0.0155,
    minClearM: 0.005,
    pantsGap: 0.0038,
    kind: "jersey",
  },
  {
    name: "top_longsleeve",
    neckFn: crewNeckFn,
    sleeveFn: longSleeveFn,
    botY: 0.975,
    offsetM: 0.0085,
    waistOffsetM: 0.0155,
    minClearM: 0.005,
    pantsGap: 0.0038,
    kind: "longsleeve",
  },
  {
    name: "top_hoodie",
    neckFn: hoodieNeckFn,
    sleeveFn: longSleeveFn,
    botY: 0.955,
    offsetM: 0.0110,
    waistOffsetM: 0.0170,
    minClearM: 0.007,
    pantsGap: 0.0045,
    kind: "hoodie",
  },
  {
    name: "top_sweater",
    neckFn: crewNeckFn,
    sleeveFn: longSleeveFn,
    botY: 0.960,
    offsetM: 0.0105,
    waistOffsetM: 0.0165,
    minClearM: 0.0065,
    pantsGap: 0.0042,
    kind: "sweatshirt",
  },
  {
    name: "top_sweatshirt",
    neckFn: crewNeckFn,
    sleeveFn: longSleeveFn,
    botY: 0.960,
    offsetM: 0.0105,
    waistOffsetM: 0.0165,
    minClearM: 0.0065,
    pantsGap: 0.0042,
    kind: "sweatshirt",
  },
];

for (const spec of TOP_SPECS) {
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${spec.name}.glb`)));
  const jointRemap = buildJointRemap(heroGlb, tplGlb, spec.name);

  const rawBody = loadWeldedParts(heroGlb, UPPER_PARTS, jointRemap);
  const c1 = clipMesh(rawBody, spec.neckFn, 1);
  const c2 = clipMesh(c1, (_x, y) => spec.botY - y, 2);
  const clipped = clipMesh(c2, spec.sleeveFn, 3);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 10, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const y0 = origPos[i * 3 + 1];
    const waistFlare = Math.abs(origPos[i * 3]) < 0.21 ? sstep(1.16, 1.04, y0) : 0;
    const off = spec.offsetM + (spec.waistOffsetM - spec.offsetM) * waistFlare;

    let px = smoothed[i * 3] + smoothNrm[i * 3] * off;
    let py = smoothed[i * 3 + 1] + smoothNrm[i * 3 + 1] * off;
    let pz = smoothed[i * 3 + 2] + smoothNrm[i * 3 + 2] * off;

    if (clipped.tag[i] === 2) py = origPos[i * 3 + 1];

    const dx = px - origPos[i * 3], dy = py - origPos[i * 3 + 1], dz = pz - origPos[i * 3 + 2];
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    const floor = spec.minClearM + 0.005 * waistFlare;
    if (sd < floor) {
      const push = floor - sd;
      px += origNrm[i * 3] * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }

    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  // Enforce strict radial clearance over bottom_pants & bottom_shorts so zero pants ever clip through!
  enforceRadialClearance(offsetPos, pantsEnv, spec.pantsGap, spec.botY - 0.02, 1.11, 0.215);

  const shellMesh = { ...clipped, pos: offsetPos };
  const primaryRimMesh = addBoundaryRim(shellMesh, (v, x, y, z, nx, ny, nz, tag) => {
    const bx = origPos[v * 3], by = origPos[v * 3 + 1], bz = origPos[v * 3 + 2];
    const bnx = origNrm[v * 3], bnz = origNrm[v * 3 + 2];
    if (tag === 2) {
      // Bottom hem tucks slightly inward by 3mm from the hem itself (staying outside pants!)
      return [x - nx * 0.003, y + 0.004, z - nz * 0.003];
    }
    return [bx - bnx * 0.0015, by, bz - bnz * 0.0015];
  });

  const parts = [];

  if (spec.kind === "hoodie") {
    const hood = buildRestingHood(shellMesh);
    parts.push({ material: "primary", mesh: mergeMeshes([primaryRimMesh, hood]) });

    // Primary_dark: kangaroo pocket + ribbed hem band + ribbed wrist cuffs
    const pocketPatch = clipMesh(
      clipMesh(shellMesh, (_x, y, z) => (z < 0.04 ? 1 : Math.max(y - 1.105, 0.978 - y)), 10),
      (x, y, _z) => {
        const halfW = 0.112 - 0.036 * sstep(0.99, 1.10, y);
        return Math.abs(x) - halfW;
      },
      10
    );
    const pocketMesh = extrudePatch(pocketPatch, 0.0045, 0.0008);

    const hemPatch = clipMesh(shellMesh, (_x, y) => y - (spec.botY + 0.036), 11);
    const hemMesh = extrudePatch(hemPatch, 0.0022, 0.0006);

    const cuffPatch = clipMesh(shellMesh, (x, y, z) => {
      if (Math.abs(x) < 0.24) return 1;
      return (FORE_ARM_LEN * 0.74) - forearmDist(x, y, z);
    }, 12);
    const cuffMesh = extrudePatch(cuffPatch, 0.0024, 0.0006);

    const darkMerged = mergeMeshes([pocketMesh, hemMesh, cuffMesh]);
    if (darkMerged) parts.push({ material: "primary_dark", mesh: darkMerged });

    // Secondary: two clean drawstrings seated flush on the hoodie front chest
    const strings = [];
    for (const s of [1, -1]) {
      const pts = [];
      const ys = [1.468, 1.442, 1.414, 1.384, 1.354];
      for (let k = 0; k < ys.length; k++) {
        const px = s * (0.030 + 0.003 * (k / (ys.length - 1)));
        const py = ys[k];
        const pz = surfaceFrontZ(shellMesh, px, py) + 0.0028;
        pts.push([px, py, pz]);
      }
      const sk = nearestSkin(shellMesh, pts[2][0], pts[2][1], pts[2][2]);
      strings.push(makeSkinnedTube(pts, 0.0024, 0.0018, sk.jnt, sk.wgt, 8));
      const tip = pts[pts.length - 1];
      strings.push(makeSkinnedEllipsoid(tip[0], tip[1] - 0.005, tip[2], 0.0028, 0.0055, 0.0022, sk.jnt, sk.wgt, 8, 6));
    }
    parts.push({ material: "secondary", mesh: mergeMeshes(strings) });
  } else if (spec.kind === "sweatshirt") {
    parts.push({ material: "primary", mesh: primaryRimMesh });
    const hemPatch = clipMesh(shellMesh, (_x, y) => y - (spec.botY + 0.036), 11);
    const hemMesh = extrudePatch(hemPatch, 0.0020, 0.0006);
    const cuffPatch = clipMesh(shellMesh, (x, y, z) => {
      if (Math.abs(x) < 0.24) return 1;
      return (FORE_ARM_LEN * 0.74) - forearmDist(x, y, z);
    }, 12);
    const cuffMesh = extrudePatch(cuffPatch, 0.0022, 0.0006);
    const darkMerged = mergeMeshes([hemMesh, cuffMesh]);
    if (darkMerged) parts.push({ material: "primary_dark", mesh: darkMerged });
  } else {
    parts.push({ material: "primary", mesh: primaryRimMesh });
  }

  writeMultiPartGlb(join(ASSETS, `${spec.name}.glb`), spec.name, tplGlb, parts);
}
