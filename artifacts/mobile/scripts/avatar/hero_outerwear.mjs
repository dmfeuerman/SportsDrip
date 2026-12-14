#!/usr/bin/env node
/**
 * Builds all six hero-rig jacket GLBs from scratch directly around `superhero_male.glb`:
 *   - `outerwear_bomber.glb`, `outerwear_bomber_open.glb`
 *   - `outerwear_varsity.glb`, `outerwear_varsity_open.glb`
 *   - `outerwear_puffer.glb`, `outerwear_puffer_open.glb`
 *
 * Key design principles:
 *   1. Built purely from `superhero_male.glb` using its full 30-bone skeleton (including roll bones)
 *      so jackets deform in exact lockstep with the body and shirts in every animation pose.
 *   2. Zero cylindrical radial inflation above the waist (no webbed sides / bat-wings);
 *      layers nest cleanly by pure normal offset (`jacket > top > bottom > body`), with waist
 *      clearance checked strictly against `bottom_pants` + `bottom_shorts` below `y = 1.09`.
 *   3. Watertight collar extruded directly from the neckline loop, cleanly partitioned cuffs & hem
 *      (zero sleeve bleed beneath cuffs), and crisp parametric varsity chest patch.
 *
 *   node scripts/avatar/hero_outerwear.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";
import {
  addBoundaryRim,
  buildJointRemap,
  clipMesh,
  computeNormals,
  extrudePatch,
  findBoundaryEdges,
  loadWeldedParts,
  makeSkinnedEllipsoid,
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

function forearmDist(x, y, z) {
  return dot3([Math.abs(x) - L_ELBOW[0], y - L_ELBOW[1], z - L_ELBOW[2]], FORE_ARM_DIR);
}

function upperArmDist(x, y, z) {
  return dot3([Math.abs(x) - L_ARM[0], y - L_ARM[1], z - L_ARM[2]], UPPER_ARM_DIR);
}

// Tight neckline hugging the actual base of the hero's neck
function jacketNeckFn(x, y, z) {
  const frontDip = Math.max(0, (z + 0.018) / 0.095);
  const centerMask = 1 - sstep(0.05, 0.12, Math.abs(x));
  const neckY = 1.536 - (0.032 + 0.024 * centerMask) * frontDip;
  return y - neckY;
}

// Wrist sleeve end
function jacketSleeveFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.24) return -1;
  return forearmDist(x, y, z) - FORE_ARM_LEN * 0.90;
}

// Cuff seam line (f <= 0 is sleeve, f >= 0 is cuff)
function cuffSeamFn(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.24) return -1;
  return forearmDist(x, y, z) - FORE_ARM_LEN * 0.77;
}

/** Compute total arm-bone weight (LeftArm/RightArm/ForeArm/Roll) for vertex i of a mesh. */
function vertexArmWeight(mesh, i, armJointSet) {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    if (armJointSet.has(mesh.jnt[i * 4 + k])) sum += mesh.wgt[i * 4 + k];
  }
  return sum;
}

/** Split a mesh cleanly into torso (armWeight <= thresh) and sleeves (armWeight >= thresh) using exact hero bone weights. */
function splitByArmWeight(mesh, armJointSet, thresh = 0.28) {
  const nV = mesh.pos.length / 3;
  const fVals = new Float32Array(nV);
  for (let i = 0; i < nV; i++) fVals[i] = vertexArmWeight(mesh, i, armJointSet) - thresh;
  // Use clipMesh-style exact interpolation on fVals via lookup by vertex index
  const runSide = (sign, bTag) => {
    const outPos = [], outUv = [], outJnt = [], outWgt = [], outTag = [], outIdx = [];
    const vMap = new Map(), eMap = new Map();
    const copyV = (v) => {
      if (vMap.has(v)) return vMap.get(v);
      const id = outPos.length / 3;
      outPos.push(mesh.pos[v*3], mesh.pos[v*3+1], mesh.pos[v*3+2]);
      outUv.push(mesh.uv[v*2], mesh.uv[v*2+1]);
      outJnt.push(mesh.jnt[v*4], mesh.jnt[v*4+1], mesh.jnt[v*4+2], mesh.jnt[v*4+3]);
      outWgt.push(mesh.wgt[v*4], mesh.wgt[v*4+1], mesh.wgt[v*4+2], mesh.wgt[v*4+3]);
      outTag.push(mesh.tag ? mesh.tag[v] : 0);
      vMap.set(v, id);
      return id;
    };
    const interpE = (a, b) => {
      const key = a < b ? a + '_' + b : b + '_' + a;
      if (eMap.has(key)) return eMap.get(key);
      const fa = fVals[a] * sign, fb = fVals[b] * sign;
      const t = Math.max(0, Math.min(1, fa / (fa - fb || 1e-12)));
      const id = outPos.length / 3;
      outPos.push(
        mesh.pos[a*3] + (mesh.pos[b*3] - mesh.pos[a*3]) * t,
        mesh.pos[a*3+1] + (mesh.pos[b*3+1] - mesh.pos[a*3+1]) * t,
        mesh.pos[a*3+2] + (mesh.pos[b*3+2] - mesh.pos[a*3+2]) * t
      );
      outUv.push(
        mesh.uv[a*2] + (mesh.uv[b*2] - mesh.uv[a*2]) * t,
        mesh.uv[a*2+1] + (mesh.uv[b*2+1] - mesh.uv[a*2+1]) * t
      );
      const acc = new Map();
      for (let k = 0; k < 4; k++) {
        if (mesh.wgt[a*4+k] > 0) acc.set(mesh.jnt[a*4+k], (acc.get(mesh.jnt[a*4+k]) || 0) + mesh.wgt[a*4+k] * (1 - t));
        if (mesh.wgt[b*4+k] > 0) acc.set(mesh.jnt[b*4+k], (acc.get(mesh.jnt[b*4+k]) || 0) + mesh.wgt[b*4+k] * t);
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
      const v = [mesh.idx[t], mesh.idx[t+1], mesh.idx[t+2]];
      const inside = v.map((i) => fVals[i] * sign <= 0);
      const cnt = (inside[0]?1:0) + (inside[1]?1:0) + (inside[2]?1:0);
      if (cnt === 0) continue;
      if (cnt === 3) outIdx.push(copyV(v[0]), copyV(v[1]), copyV(v[2]));
      else if (cnt === 1) {
        const i0 = inside.indexOf(true), i1 = (i0+1)%3, i2 = (i0+2)%3;
        outIdx.push(copyV(v[i0]), interpE(v[i0], v[i1]), interpE(v[i0], v[i2]));
      } else {
        const iOut = inside.indexOf(false), i1 = (iOut+1)%3, i2 = (iOut+2)%3;
        const p1 = interpE(v[i1], v[iOut]), p2 = interpE(v[i2], v[iOut]);
        const a = copyV(v[i1]), b = copyV(v[i2]);
        outIdx.push(a, b, p1, b, p2, p1);
      }
    }
    return {
      pos: new Float32Array(outPos),
      uv: new Float32Array(outUv),
      jnt: new Uint16Array(outJnt),
      wgt: new Float32Array(outWgt),
      tag: new Uint8Array(outTag),
      idx: new Uint32Array(outIdx),
    };
  };
  return { torso: runSide(1, 20), sleeves: runSide(-1, 21) };
}

// Open-front vertical cutout (f <= 0 is kept cloth, f > 0 is open gap)
function openFrontCutFn(x, y, z) {
  if (z < 0.02) return -1;
  const halfGap = 0.036 + 0.022 * sstep(1.44, 0.96, y);
  return halfGap - Math.abs(x);
}

/**
 * Extrude a smooth, snug, rounded collar directly from the clipped neckline loop (`tag === 1`).
 * Smooths the boundary curve, hugs inward toward the hero's neck, uses a plump rounded profile,
 * and enforces outward-facing triangle winding so zero faces are backface-culled.
 */
function buildWatertightCollar(shellMesh, { height = 0.020, thick = 0.007, inward = 0.010 } = {}) {
  const bEdges = findBoundaryEdges(shellMesh.idx).filter(
    ([a, b]) => shellMesh.tag[a] === 1 && shellMesh.tag[b] === 1
  );
  if (bEdges.length === 0) return null;

  // Build adjacency on the neckline loop so we can smooth out polygonal kinks
  const adj = new Map();
  for (const [a, b] of bEdges) {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  }
  const loopVerts = [...adj.keys()];
  const basePos = new Map();
  for (const v of loopVerts) {
    basePos.set(v, [shellMesh.pos[v * 3], shellMesh.pos[v * 3 + 1], shellMesh.pos[v * 3 + 2]]);
  }
  // 4 passes of 1D smoothing along interior loop vertices (keep endpoints fixed on open jackets)
  for (let pass = 0; pass < 4; pass++) {
    const nextPos = new Map();
    for (const v of loopVerts) {
      const nb = [...adj.get(v)];
      const cur = basePos.get(v);
      if (nb.length !== 2) {
        nextPos.set(v, cur);
        continue;
      }
      const p0 = basePos.get(nb[0]);
      const p1 = basePos.get(nb[1]);
      nextPos.set(v, [
        cur[0] * 0.5 + (p0[0] + p1[0]) * 0.25,
        cur[1] * 0.5 + (p0[1] + p1[1]) * 0.25,
        cur[2] * 0.5 + (p0[2] + p1[2]) * 0.25,
      ]);
    }
    for (const [v, pt] of nextPos.entries()) basePos.set(v, pt);
  }

  const pos = [];
  const uv = [];
  const jnt = [];
  const wgt = [];
  const idx = [];

  // 7-ring plump rounded arch profile:
  // outer base (blends into shell) -> outer curve -> rounded top -> inner curve -> inner base
  const rings = [
    { h: -0.005, dr: thick * 0.25, inFrac: 0.00 },
    { h: height * 0.35, dr: thick * 0.58, inFrac: 0.35 },
    { h: height * 0.78, dr: thick * 0.50, inFrac: 0.75 },
    { h: height * 1.00, dr: thick * 0.10, inFrac: 1.00 },
    { h: height * 0.78, dr: -thick * 0.38, inFrac: 1.00 },
    { h: height * 0.30, dr: -thick * 0.48, inFrac: 0.85 },
    { h: -0.008, dr: -thick * 0.45, inFrac: 0.55 },
  ];

  // Neck center in XZ
  const neckCz = -0.015;
  const vRingMap = new Map();
  const getRings = (v) => {
    if (vRingMap.has(v)) return vRingMap.get(v);
    const [bx, by, bz] = basePos.get(v);
    const rx0 = bx;
    const rz0 = bz - neckCz;
    const rad = Math.hypot(rx0, rz0) || 1;
    const nx = rx0 / rad;
    const nz = rz0 / rad;

    // Pull wider shoulder-side vertices slightly more inward so the collar hugs the neck evenly
    const extraIn = Math.max(0, rad - 0.088) * 0.65;
    const totalIn = inward + extraIn;
    // Slight front dip in collar height so it never clips the chin/beard
    const frontFactor = Math.max(0, nz);
    const localHScale = 1.0 - 0.25 * frontFactor;

    const ids = [];
    for (let r = 0; r < rings.length; r++) {
      const id = pos.length / 3;
      const radialOffset = rings[r].dr - rings[r].inFrac * totalIn;
      // Keep minimum safe clearance (74mm) from neck centerline so collar never clips the neck
      const finalRad = Math.max(0.074, rad + radialOffset);
      const px = nx * finalRad;
      const py = by + rings[r].h * localHScale;
      const pz = neckCz + nz * finalRad;

      pos.push(px, py, pz);
      uv.push(shellMesh.uv[v * 2], r / (rings.length - 1));
      jnt.push(shellMesh.jnt[v * 4], shellMesh.jnt[v * 4 + 1], shellMesh.jnt[v * 4 + 2], shellMesh.jnt[v * 4 + 3]);
      wgt.push(shellMesh.wgt[v * 4], shellMesh.wgt[v * 4 + 1], shellMesh.wgt[v * 4 + 2], shellMesh.wgt[v * 4 + 3]);
      ids.push(id);
    }
    vRingMap.set(v, ids);
    return ids;
  };

  // Determine consistent outward winding from the first edge's outer wall
  let flip = false;
  {
    const [a0, b0] = bEdges[0];
    const ra = getRings(a0);
    const rb = getRings(b0);
    const pA = [pos[ra[0]*3], pos[ra[0]*3+1], pos[ra[0]*3+2]];
    const pB = [pos[rb[0]*3], pos[rb[0]*3+1], pos[rb[0]*3+2]];
    const pC = [pos[ra[1]*3], pos[ra[1]*3+1], pos[ra[1]*3+2]];
    const ux = pB[0]-pA[0], uy = pB[1]-pA[1], uz = pB[2]-pA[2];
    const vx = pC[0]-pA[0], vy = pC[1]-pA[1], vz = pC[2]-pA[2];
    const fnx = uy*vz - uz*vy, fnz = ux*vy - uy*vx;
    const outX = pA[0], outZ = pA[2] - neckCz;
    if (fnx * outX + fnz * outZ < 0) flip = true;
  }

  for (const [a, b] of bEdges) {
    const ra = getRings(a);
    const rb = getRings(b);
    for (let r = 0; r < rings.length - 1; r++) {
      if (!flip) {
        idx.push(ra[r], rb[r], ra[r + 1], rb[r], rb[r + 1], ra[r + 1]);
      } else {
        idx.push(ra[r], ra[r + 1], rb[r], rb[r], ra[r + 1], rb[r + 1]);
      }
    }
  }

  // Cap open front ends on open-front jackets
  for (const v of loopVerts) {
    if (adj.get(v).size === 1) {
      const rv = getRings(v);
      const mid = [0, 0, 0];
      for (const id of rv) { mid[0] += pos[id*3]; mid[1] += pos[id*3+1]; mid[2] += pos[id*3+2]; }
      mid[0] /= rv.length; mid[1] /= rv.length; mid[2] /= rv.length;
      const cid = pos.length / 3;
      pos.push(mid[0], mid[1], mid[2]);
      uv.push(0.5, 0.5);
      jnt.push(shellMesh.jnt[v * 4], shellMesh.jnt[v * 4 + 1], shellMesh.jnt[v * 4 + 2], shellMesh.jnt[v * 4 + 3]);
      wgt.push(shellMesh.wgt[v * 4], shellMesh.wgt[v * 4 + 1], shellMesh.wgt[v * 4 + 2], shellMesh.wgt[v * 4 + 3]);
      for (let r = 0; r < rv.length; r++) {
        const nxt = (r + 1) % rv.length;
        idx.push(cid, rv[r], rv[nxt]);
        idx.push(cid, rv[nxt], rv[r]);
      }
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

/** Query smooth front chest Z and normal near (targetX, targetY) on a mesh. */
function queryFrontChest(mesh, targetX, targetY) {
  let sumW = 0, sumZ = 0;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const x = mesh.pos[i], y = mesh.pos[i + 1], z = mesh.pos[i + 2];
    if (z < 0.04) continue;
    const d = Math.hypot(x - targetX, y - targetY);
    if (d < 0.036) {
      const w = 1 / (d + 0.004);
      sumW += w;
      sumZ += z * w;
    }
  }
  if (sumW > 0) return sumZ / sumW;
  let bDist = Infinity, bZ = 0.15;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const z = mesh.pos[i + 2];
    if (z < 0.04) continue;
    const d = Math.hypot(mesh.pos[i] - targetX, mesh.pos[i + 1] - targetY);
    if (d < bDist) { bDist = d; bZ = z; }
  }
  return bZ;
}

/**
 * Build a crisp parametric rounded-rectangle patch projected smoothly onto the left chest,
 * matching the clean yellow badge in `outerwear_letterman.webp`.
 */
function buildRoundedChestPatch(refMesh, { cx = 0.074, cy = 1.320, halfW = 0.025, halfH = 0.029, radius = 0.008, lift = 0.0045 } = {}) {
  const segPerSide = 6;
  const cornerPts = [];
  const corners = [
    [cx + halfW - radius, cy + halfH - radius, 0, Math.PI * 0.5],
    [cx - halfW + radius, cy + halfH - radius, Math.PI * 0.5, Math.PI],
    [cx - halfW + radius, cy - halfH + radius, Math.PI, Math.PI * 1.5],
    [cx + halfW - radius, cy - halfH + radius, Math.PI * 1.5, Math.PI * 2],
  ];
  for (const [ox, oy, a0, a1] of corners) {
    for (let k = 0; k < segPerSide; k++) {
      const a = a0 + ((a1 - a0) * k) / segPerSide;
      cornerPts.push([ox + Math.cos(a) * radius, oy + Math.sin(a) * radius]);
    }
  }

  const nP = cornerPts.length;
  const sk = nearestSkin(refMesh, cx, cy, queryFrontChest(refMesh, cx, cy));
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];

  const pushV = (x, y, z, u, v) => {
    const id = pos.length / 3;
    pos.push(x, y, z);
    uv.push(u, v);
    jnt.push(...sk.jnt);
    wgt.push(...sk.wgt);
    return id;
  };

  // Front center vertex
  const czFront = queryFrontChest(refMesh, cx, cy) + lift;
  const centerId = pushV(cx, cy, czFront, 0.5, 0.5);

  const frontRing = [];
  const backRing = [];
  for (let i = 0; i < nP; i++) {
    const [px, py] = cornerPts[i];
    const surfZ = queryFrontChest(refMesh, px, py);
    const u = (px - (cx - halfW)) / (2 * halfW);
    const v = (py - (cy - halfH)) / (2 * halfH);
    frontRing.push(pushV(px, py, surfZ + lift, u, v));
    backRing.push(pushV(px, py, surfZ - 0.0015, u, v));
  }

  // Front face fan + beveled side wall
  for (let i = 0; i < nP; i++) {
    const next = (i + 1) % nP;
    idx.push(centerId, frontRing[i], frontRing[next]);
    idx.push(frontRing[i], backRing[i], frontRing[next], frontRing[next], backRing[i], backRing[next]);
  }

  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    jnt: new Uint16Array(jnt),
    wgt: new Float32Array(wgt),
    idx: new Uint32Array(idx),
  };
}

/** Exact front-most surface Z raycast at (targetX, targetY) across one or more meshes. */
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
      const v0x = cx - ax, v0y = cy - ay;
      const v1x = bx - ax, v1y = by - ay;
      const v2x = targetX - ax, v2y = targetY - ay;
      const d00 = v0x * v0x + v0y * v0y;
      const d01 = v0x * v1x + v0y * v1y;
      const d02 = v0x * v2x + v0y * v2y;
      const d11 = v1x * v1x + v1y * v1y;
      const d12 = v1x * v2x + v1y * v2y;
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

/** Build a clean raised center zipper strip running all the way from bottom hem to the top of the front collar. */
function buildCenterZipper(refMesh, collarMesh, hemMesh, yBot, halfW = 0.0045, lift = 0.0040) {
  const meshes = [refMesh, collarMesh, hemMesh].filter(Boolean);
  // Find exact top of front collar at x=0 (z > 0.04)
  let frontCollarTopY = 1.48;
  if (collarMesh) {
    let bestY = -Infinity;
    for (let i = 0; i < collarMesh.pos.length; i += 3) {
      if (Math.abs(collarMesh.pos[i]) < 0.025 && collarMesh.pos[i + 2] > 0.04) {
        if (collarMesh.pos[i + 1] > bestY) bestY = collarMesh.pos[i + 1];
      }
    }
    if (bestY > -Infinity) frontCollarTopY = bestY - 0.0015;
  }

  const segY = 36;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  let lastZ = queryFrontChest(refMesh, 0, yBot);
  let topZ = lastZ;

  for (let iy = 0; iy <= segY; iy++) {
    const t = iy / segY;
    const py = yBot + (frontCollarTopY - yBot) * t;
    // Raycast slightly left, center, and right of x=0 and take max Z so zipper never sinks into curved chest/collar
    const zC = rayFrontZ(meshes, 0, py);
    const zL = rayFrontZ(meshes, 0.004, py);
    const zR = rayFrontZ(meshes, -0.004, py);
    const best = Math.max(zC, zL, zR);
    const surfZ = best > -Infinity ? best : lastZ;
    lastZ = surfZ;
    if (iy === segY) topZ = surfZ;

    const sk = nearestSkin(refMesh, 0, Math.min(py, 1.49), surfZ);
    const cols = [
      [-halfW, surfZ - 0.002],
      [-halfW, surfZ + lift],
      [halfW, surfZ + lift],
      [halfW, surfZ - 0.002],
    ];
    for (let c = 0; c < 4; c++) {
      pos.push(cols[c][0], py, cols[c][1]);
      uv.push(c / 3, t);
      jnt.push(...sk.jnt);
      wgt.push(...sk.wgt);
    }
  }
  for (let iy = 0; iy < segY; iy++) {
    const r0 = iy * 4;
    const r1 = (iy + 1) * 4;
    for (let c = 0; c < 3; c++) {
      idx.push(r0 + c, r0 + c + 1, r1 + c, r0 + c + 1, r1 + c + 1, r1 + c);
    }
  }

  const strip = {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    jnt: new Uint16Array(jnt),
    wgt: new Float32Array(wgt),
    idx: new Uint32Array(idx),
  };
  // Add a clean zipper pull tab right at the top of the collar
  const skTop = nearestSkin(refMesh, 0, Math.min(frontCollarTopY, 1.49), topZ);
  const pull = makeSkinnedEllipsoid(0, frontCollarTopY - 0.008, topZ + lift + 0.003, 0.0042, 0.0095, 0.0022, skTop.jnt, skTop.wgt, 10, 6);
  return mergeMeshes([strip, pull]);
}

const ARM_BONES = new Set(["LeftArm", "LeftForeArm", "LeftForeArmRoll", "RightArm", "RightForeArm", "RightForeArmRoll"]);

/**
 * Build a fine torso-only cylindrical radial envelope (1cm Y × 5° angle) across all under-layers
 * (all 6 tops + pants + shorts), filtering out arm-skinned vertices (armWeight >= 0.15) so hanging
 * sleeves can NEVER inflate the torso sides, and excluding `top_hoodie`'s resting hood drape.
 */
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
          if (excludeHood && y > 1.40 && z < -0.045) continue;
          if (jnt && wgt && armSet.size > 0) {
            let aw = 0;
            for (let k = 0; k < 4; k++) {
              if (armSet.has(jnt[i * 4 + k])) aw += wgt[i * 4 + k];
            }
            if (aw >= 0.15) continue;
          } else if (Math.abs(x) > 0.215) {
            continue;
          }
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
    if (aw >= 0.25) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (y < yMin || y > yMax) continue;
    const yb = Math.round(y * 100);
    const ab = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * N_ANG) % N_ANG;
    const refR = envelope.get(`${yb}_${ab}`);
    if (refR === undefined) continue;
    const r = Math.hypot(x, z);
    const need = refR + minGap;
    if (r > 1e-4 && r < need) {
      // Smoothly feather clearance to 0 near the shoulder/arm transition (aw 0.15..0.25)
      const blend = 1 - sstep(0.15, 0.25, aw);
      const targetR = r + (need - r) * blend;
      const scale = targetR / r;
      pos[i * 3] = x * scale;
      pos[i * 3 + 2] = z * scale;
    }
  }
}

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const pantsGlb = readGlb(readFileSync(join(ASSETS, "bottom_pants.glb")));
const shortsGlb = readGlb(readFileSync(join(ASSETS, "bottom_shorts.glb")));
const topGlbs = [
  "top_tee",
  "top_jersey",
  "top_longsleeve",
  "top_hoodie",
  "top_sweater",
  "top_sweatshirt",
].map((name) => ({
  glb: readGlb(readFileSync(join(ASSETS, `${name}.glb`))),
  excludeHood: name === "top_hoodie",
}));
// Full 30-bone hero skeleton template (identical to superhero_male.glb, zero missing roll bones!)
const baseSkelRaw = readFileSync(join(ASSETS, "outerwear_bomber.glb"));

// Torso-only under-layer envelope across all 6 tops + pants + shorts (arm vertices excluded!)
const underLayerEnv = buildTorsoUnderLayerEnvelope(
  [{ glb: pantsGlb, excludeHood: false }, { glb: shortsGlb, excludeHood: false }, ...topGlbs],
  0.90,
  1.49
);

const JACKET_SPECS = [
  {
    name: "outerwear_bomber",
    kind: "bomber",
    open: false,
    botY: 0.952,
    torsoOff: 0.0175,
    waistOff: 0.0210,
    armOff: 0.0175,
    gap: 0.0045,
    hides: ["abdomen", "waist", "upperArms", "elbows"],
  },
  {
    name: "outerwear_bomber_open",
    kind: "bomber",
    open: true,
    botY: 0.952,
    torsoOff: 0.0175,
    waistOff: 0.0210,
    armOff: 0.0175,
    gap: 0.0045,
    hides: ["upperArms", "elbows"],
  },
  {
    name: "outerwear_varsity",
    kind: "varsity",
    open: false,
    botY: 0.952,
    torsoOff: 0.0175,
    waistOff: 0.0210,
    armOff: 0.0175,
    gap: 0.0045,
    hides: ["abdomen", "waist", "upperArms", "elbows"],
  },
  {
    name: "outerwear_varsity_open",
    kind: "varsity",
    open: true,
    botY: 0.952,
    torsoOff: 0.0175,
    waistOff: 0.0210,
    armOff: 0.0175,
    gap: 0.0045,
    hides: ["upperArms", "elbows"],
  },
  {
    name: "outerwear_puffer",
    kind: "puffer",
    open: false,
    botY: 0.948,
    torsoOff: 0.0210,
    waistOff: 0.0240,
    armOff: 0.0195,
    gap: 0.0055,
    hides: ["abdomen", "waist", "upperArms", "elbows"],
  },
  {
    name: "outerwear_puffer_open",
    kind: "puffer",
    open: true,
    botY: 0.948,
    torsoOff: 0.0210,
    waistOff: 0.0240,
    armOff: 0.0195,
    gap: 0.0055,
    hides: ["upperArms", "elbows"],
  },
];

for (const spec of JACKET_SPECS) {
  // Always use the full 30-bone hero skeleton, with exact per-jacket sdAvatar metadata
  const tplGlb = readGlb(baseSkelRaw);
  tplGlb.json.scenes[0].extras = {
    sdAvatar: {
      rig: "sd_rig_hero",
      version: 3,
      kind: "garment",
      template: spec.name,
      slot: "outerwear",
      hairMode: null,
      excludes: [],
      hides: spec.hides,
      layer: 4,
    },
  };
  const jointRemap = buildJointRemap(heroGlb, tplGlb, spec.name);
  const armJointSet = new Set(
    tplGlb.json.skins[0].joints
      .map((nodeIdx, jIdx) => (ARM_BONES.has(tplGlb.json.nodes[nodeIdx].name) ? jIdx : -1))
      .filter((jIdx) => jIdx >= 0)
  );

  const rawBody = loadWeldedParts(heroGlb, UPPER_PARTS, jointRemap);
  let clipped = clipMesh(rawBody, jacketNeckFn, 1);
  clipped = clipMesh(clipped, (_x, y) => spec.botY - y, 2);
  clipped = clipMesh(clipped, jacketSleeveFn, 3);
  if (spec.open) {
    clipped = clipMesh(clipped, openFrontCutFn, 4);
  }

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);
  // Match hero_tops.mjs smoothing curvature so jackets drape smoothly over shirts with zero lumbar poke-through
  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 10, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const x0 = origPos[i * 3], y0 = origPos[i * 3 + 1], z0 = origPos[i * 3 + 2];
    const isArm = vertexArmWeight(clipped, i, armJointSet) >= 0.25;
    const waistFlare = !isArm ? sstep(1.16, 1.03, y0) : 0;
    let off = isArm ? spec.armOff : spec.torsoOff + (spec.waistOff - spec.torsoOff) * waistFlare;

    // Puffer smooth horizontal quilted baffles
    if (spec.kind === "puffer") {
      const armBlend = sstep(0.17, 0.23, Math.abs(x0));
      const ad = Math.hypot(Math.abs(x0) - L_ARM[0], y0 - L_ARM[1], z0 - L_ARM[2]);
      const torsoBaffle = 0.0048 * Math.pow(Math.abs(Math.sin(((y0 - spec.botY) * Math.PI) / 0.068)), 0.55);
      const armBaffle = 0.0040 * Math.pow(Math.abs(Math.sin((ad * Math.PI) / 0.072)), 0.55);
      off += torsoBaffle * (1 - armBlend) + armBaffle * armBlend;
    }

    let px = smoothed[i * 3] + smoothNrm[i * 3] * off;
    let py = smoothed[i * 3 + 1] + smoothNrm[i * 3 + 1] * off;
    let pz = smoothed[i * 3 + 2] + smoothNrm[i * 3 + 2] * off;
    if (clipped.tag[i] === 2) py = y0;

    // Strict floor over raw hero body so shirts (8.5–11mm) and skin NEVER poke through, even in arms-up animations
    const dx = px - x0, dy = py - y0, dz = pz - z0;
    const sd = dx * origNrm[i * 3] + dy * origNrm[i * 3 + 1] + dz * origNrm[i * 3 + 2];
    const minFloor = isArm ? spec.armOff * 0.86 : spec.torsoOff * 0.85 + 0.004 * waistFlare;
    if (sd < minFloor) {
      const push = minFloor - sd;
      px += origNrm[i * 3] * push;
      if (clipped.tag[i] === 0) py += origNrm[i * 3 + 1] * push;
      pz += origNrm[i * 3 + 2] * push;
    }

    offsetPos[i * 3] = px;
    offsetPos[i * 3 + 1] = py;
    offsetPos[i * 3 + 2] = pz;
  }

  // Enforce strict torso-only clearance over ALL 6 tops + pants + shorts (arm vertices excluded -> zero webbed sides!)
  enforceTorsoUnderLayerClearance(offsetPos, clipped, armJointSet, underLayerEnv, spec.gap, spec.botY - 0.015, 1.48);

  const shellMesh = { ...clipped, pos: offsetPos };

  // Cleanly partition wrist cuffs off the sleeves so sleeve color NEVER bleeds beneath the cuff!
  const bodyNoCuffs = clipMesh(shellMesh, cuffSeamFn, 30);
  const cuffsOnly = clipMesh(shellMesh, (x, y, z) => -cuffSeamFn(x, y, z), 31);
  const cuffMesh = extrudePatch(cuffsOnly, 0.0022, 0.0005);

  // Cleanly partition bottom ribbed hem on bomber & varsity (puffer keeps full baffled hem)
  const useHemBand = spec.kind === "bomber" || spec.kind === "varsity";
  const hemLineY = spec.botY + 0.036;
  const mainShell = useHemBand
    ? clipMesh(bodyNoCuffs, (_x, y) => hemLineY - y, 32)
    : bodyNoCuffs;
  const hemOnly = useHemBand
    ? clipMesh(bodyNoCuffs, (_x, y) => y - hemLineY, 33)
    : null;
  const hemMesh = hemOnly ? extrudePatch(hemOnly, 0.0022, 0.0005) : null;

  // Watertight stand collar extruded directly from neckline loop (tag === 1)
  const collarMesh = buildWatertightCollar(shellMesh, {
    height: spec.kind === "puffer" ? 0.030 : 0.018,
    thick: spec.kind === "puffer" ? 0.011 : 0.007,
    inward: spec.kind === "puffer" ? 0.012 : 0.010,
  });

  // Open-front placket trim
  let openPlacketMesh = null;
  if (spec.open) {
    const placketPatch = clipMesh(mainShell, (x, y, z) => {
      if (z < 0.03) return 1;
      const halfGap = 0.036 + 0.022 * sstep(1.44, 0.96, y);
      return Math.abs(x) - (halfGap + 0.016);
    }, 13);
    openPlacketMesh = extrudePatch(placketPatch, 0.0022, 0.0006);
  }

  const rimTuck = (_v, x, y, z, nx, _ny, nz, tag) => {
    // Only rim-tuck genuine outer openings (hem tag 2, open-front tag 4); never internal seam tags (1, 30, 32, 20, 21)
    if (tag === 2 || tag === 4) {
      return [x - nx * 0.0035, y + (tag === 2 ? 0.004 : 0), z - nz * 0.0035];
    }
    return null;
  };

  const parts = [];

  if (spec.kind === "varsity") {
    // Exact anatomical non-overlapping split between primary torso & secondary contrast sleeves
    const { torso: torsoOnly, sleeves: sleevesOnly } = splitByArmWeight(mainShell, armJointSet, 0.28);

    const torsoRimmed = addBoundaryRim(torsoOnly, rimTuck);
    parts.push({ material: "primary", mesh: torsoRimmed });

    // Secondary: contrast sleeves + crisp parametric rounded-rectangle chest patch
    const chestPatch = buildRoundedChestPatch(torsoOnly);
    parts.push({ material: "secondary", mesh: mergeMeshes([sleevesOnly, chestPatch]) });

    // Primary_dark: watertight stand collar, ribbed hem, wrist cuffs, open-front placket
    parts.push({
      material: "primary_dark",
      mesh: mergeMeshes([collarMesh, hemMesh, cuffMesh, openPlacketMesh]),
    });

    // Metal: 5 evenly spaced flush snap buttons on closed varsity
    if (!spec.open) {
      const snaps = [];
      for (let k = 0; k < 5; k++) {
        const by = 1.005 + k * 0.094;
        const bz = queryFrontChest(shellMesh, 0, by) + 0.0030;
        const sk = nearestSkin(shellMesh, 0, by, bz);
        snaps.push(makeSkinnedEllipsoid(0, by, bz, 0.0072, 0.0072, 0.0032, sk.jnt, sk.wgt, 12, 8));
      }
      parts.push({ material: "metal", mesh: mergeMeshes(snaps) });
    }
  } else if (spec.kind === "puffer") {
    parts.push({ material: "primary", mesh: addBoundaryRim(mainShell, rimTuck) });
    parts.push({
      material: "primary_dark",
      mesh: mergeMeshes([collarMesh, cuffMesh, openPlacketMesh]),
    });
    if (!spec.open) {
      parts.push({ material: "metal", mesh: buildCenterZipper(shellMesh, collarMesh, hemMesh, spec.botY + 0.004) });
    }
  } else {
    // Bomber
    parts.push({ material: "primary", mesh: addBoundaryRim(mainShell, rimTuck) });
    const pocketClip = clipMesh(mainShell, (x, y, z) => {
      if (x < 0.21) return 1;
      const d = upperArmDist(x, y, z);
      return Math.max(Math.abs(d - UPPER_ARM_LEN * 0.42) - 0.030, Math.abs(z + 0.035) - 0.022);
    }, 24);
    const sleevePocket = extrudePatch(pocketClip, 0.0026, 0.0006);
    parts.push({
      material: "primary_dark",
      mesh: mergeMeshes([collarMesh, hemMesh, cuffMesh, sleevePocket, openPlacketMesh]),
    });
    if (!spec.open) {
      parts.push({ material: "metal", mesh: buildCenterZipper(shellMesh, collarMesh, hemMesh, spec.botY + 0.004) });
    }
  }

  writeMultiPartGlb(join(ASSETS, `${spec.name}.glb`), spec.name, tplGlb, parts);
}
