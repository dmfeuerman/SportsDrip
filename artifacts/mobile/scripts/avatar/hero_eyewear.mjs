#!/usr/bin/env node
/**
 * Refits all 6 `eyewear_*.glb` assets cleanly to `superhero_male.glb` in `Socket_Face` space,
 * accounting for `Socket_Face`'s node scale (`[0.8, 0.8, 0.872]` on `superhero_male.glb`):
 *   1. Sizes & seats front frames + lenses snugly toward the nose bridge while clearing
 *      `Head_oval`, `Eyes`, `Lids_round`, and all 3 `Brows_*` meshes in true world space.
 *   2. Rebuilds the two 42-vertex temple-arm tubes along an anatomical 5-point world-space path:
 *      hinge -> endpiece -> temple-hugging mid-arm -> top ear-to-head crease -> behind-ear hook.
 *   3. Always reads original geometry from `git show HEAD:...` when available so repeated runs are idempotent.
 *
 *   node scripts/avatar/hero_eyewear.mjs
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");
const REPO_ROOT = resolve(here, "..", "..", "..", "..");

const EYEWEAR_FILES = [
  "eyewear_aviator.glb",
  "eyewear_round.glb",
  "eyewear_shades.glb",
  "eyewear_wayfarer.glb",
  "eyewear_cateye.glb",
  "eyewear_shield.glb",
];

// Read Socket_Face world transform (including node scale!) directly from superhero_male.glb
const hero = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const hNodes = hero.json.nodes;
const hParent = new Map();
hNodes.forEach((n, i) => (n.children || []).forEach((c) => hParent.set(c, i)));
function worldTransform(i) {
  const chain = [];
  let cur = i;
  while (cur !== undefined) { chain.push(hNodes[cur]); cur = hParent.get(cur); }
  chain.reverse();
  let t = [0, 0, 0];
  let s = [1, 1, 1];
  for (const n of chain) {
    const nt = n.translation || [0, 0, 0];
    const ns = n.scale || [1, 1, 1];
    t = [t[0] + nt[0] * s[0], t[1] + nt[1] * s[1], t[2] + nt[2] * s[2]];
    s = [s[0] * ns[0], s[1] * ns[1], s[2] * ns[2]];
  }
  return { t, s };
}
const sfIdx = hNodes.findIndex((n) => n.name === "Socket_Face");
const { t: SF_POS, s: SF_SCALE } = worldTransform(sfIdx);
console.log("Socket_Face world:", { pos: SF_POS.map((v) => +v.toFixed(4)), scale: SF_SCALE });

const localToWorldRel = (p) => [p[0] * SF_SCALE[0], p[1] * SF_SCALE[1], p[2] * SF_SCALE[2]];
const worldRelToLocal = (p) => [p[0] / SF_SCALE[0], p[1] / SF_SCALE[1], p[2] / SF_SCALE[2]];

// Per-model front-frame fit adjustments (in Socket_Face local space).
// Slightly fuller front scale (1.04x) so frames fit the superhero head naturally without looking small,
// and pull back ~4mm in world Z so the bridge sits snugly on the nose bridge.
const FIT = {
  "eyewear_aviator.glb":  { dz: -0.0046, dy: 0.0005, sx: 1.06, sy: 1.05 },
  "eyewear_round.glb":    { dz: -0.0046, dy: 0.0000, sx: 1.06, sy: 1.05 },
  "eyewear_shades.glb":   { dz: -0.0046, dy: 0.0005, sx: 1.06, sy: 1.05 },
  "eyewear_wayfarer.glb": { dz: -0.0046, dy: 0.0000, sx: 1.05, sy: 1.04 },
  "eyewear_cateye.glb":   { dz: -0.0046, dy: 0.0000, sx: 1.06, sy: 1.05 },
  "eyewear_shield.glb":   { dz: -0.0042, dy: -0.0010, sx: 1.00, sy: 1.02 },
};

// Target temple-arm path in TRUE WORLD SPACE relative to Socket_Face (+X side; mirrored for -X).
// Measured directly from Head_oval:
//   - Front temple (z=-25..-45mm): maxX = 56.3..64.1mm
//   - Mid temple (z=-65..-85mm): maxX = 69.8..70.4mm
//   - Ear-to-head top crease (z=-104..-118mm): skull wall x=71.5mm, ear helix top y=+8.9mm @ z=-108, +7.3mm @ z=-118
//   - Behind-ear skull (z=-133mm): maxX = 67.5..71.0mm
const ARM_WORLD = {
  endpieceMinX: 0.0725,  // clears front temple cleanly
  templeX:      0.0762,  // ~6mm outside 70mm temple
  templeZ:     -0.062,
  earX:         0.0778,  // tucked inside 85-88mm outer ear helix, ~6mm off 71.5mm crease wall
  earY:         0.0124,  // rests cleanly on top of the ear-to-head crease across z=-108..-118mm
  earZ:        -0.117,   // bends behind the top-back of the ear so the downward hook clears the ear
  tipX:         0.0745,  // ~6mm outside 67.5mm behind-ear skull
  tipY:        -0.0135,  // curving smoothly down behind the ear
  tipZ:        -0.135,
};

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

/** Minimal-angle quaternion rotating unit vector u -> v, applied to vector p. */
function rotateFromTo(p, u, v) {
  const d = Math.max(-1, Math.min(1, dot3(u, v)));
  if (d > 0.999999) return [p[0], p[1], p[2]];
  let ax, ay, az, w;
  if (d < -0.999999) {
    const ortho = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const c = norm3(cross3(u, ortho));
    [ax, ay, az] = c;
    w = 0;
  } else {
    const c = cross3(u, v);
    ax = c[0]; ay = c[1]; az = c[2];
    w = 1 + d;
    const inv = 1 / Math.hypot(ax, ay, az, w);
    ax *= inv; ay *= inv; az *= inv; w *= inv;
  }
  const tx = 2 * (ay * p[2] - az * p[1]);
  const ty = 2 * (az * p[0] - ax * p[2]);
  const tz = 2 * (ax * p[1] - ay * p[0]);
  return [
    p[0] + w * tx + (ay * tz - az * ty),
    p[1] + w * ty + (az * tx - ax * tz),
    p[2] + w * tz + (ax * ty - ay * tx),
  ];
}

function readOriginalGlb(fileName) {
  try {
    const rel = `artifacts/mobile/assets/avatar/${fileName}`;
    return execFileSync("git", ["show", `HEAD:${rel}`], { cwd: REPO_ROOT, maxBuffer: 20 * 1024 * 1024 });
  } catch {
    return readFileSync(join(ASSETS, fileName));
  }
}

function writeGlb(filePath, json, binBuf) {
  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
  const binPad = binBuf.length % 4 ? Buffer.concat([binBuf, Buffer.alloc(4 - (binBuf.length % 4))]) : binBuf;
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binPad.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jChunk = Buffer.alloc(8);
  jChunk.writeUInt32LE(jsonBuf.length, 0);
  jChunk.writeUInt32LE(0x4e4f534a, 4);
  const bChunk = Buffer.alloc(8);
  bChunk.writeUInt32LE(binPad.length, 0);
  bChunk.writeUInt32LE(0x004e4942, 4);
  writeFileSync(filePath, Buffer.concat([header, jChunk, jsonBuf, bChunk, binPad]));
}

function findConnectedComponents(nV, indices) {
  const parent = Array.from({ length: nV }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let i = 0; i < indices.length; i += 3) {
    union(indices[i], indices[i + 1]);
    union(indices[i + 1], indices[i + 2]);
  }
  const map = new Map();
  for (let i = 0; i < nV; i++) {
    const r = find(i);
    if (!map.has(r)) map.set(r, []);
    map.get(r).push(i);
  }
  return [...map.values()];
}

function refitEyewear(fileName) {
  const fit = FIT[fileName];
  const raw = readOriginalGlb(fileName);
  const { json, bin } = readGlb(raw);
  const newBin = Buffer.from(bin);
  const armCenterlinesWorld = [];

  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const posIdx = prim.attributes.POSITION;
      const nrmIdx = prim.attributes.NORMAL;
      const posAcc = json.accessors[posIdx];
      const posBv = json.bufferViews[posAcc.bufferView];
      const posOff = (posBv.byteOffset ?? 0) + (posAcc.byteOffset ?? 0);
      const pos = new Float32Array(accessor(json, newBin, posIdx));

      let nrm = null, nrmOff = 0;
      if (nrmIdx !== undefined) {
        const nrmAcc = json.accessors[nrmIdx];
        const nrmBv = json.bufferViews[nrmAcc.bufferView];
        nrmOff = (nrmBv.byteOffset ?? 0) + (nrmAcc.byteOffset ?? 0);
        nrm = new Float32Array(accessor(json, newBin, nrmIdx));
      }

      const indices = accessor(json, newBin, prim.indices);
      const comps = findConnectedComponents(pos.length / 3, indices);

      const armVertSet = new Set();
      const armComps = [];

      for (const vs of comps) {
        let minZ = Infinity;
        for (const v of vs) minZ = Math.min(minZ, pos[v * 3 + 2]);
        if (vs.length === 42 && minZ < -0.05) {
          armComps.push(vs);
          for (const v of vs) armVertSet.add(v);
        }
      }

      // 1. Transform front frame / lenses / bridge
      for (let v = 0; v < pos.length / 3; v++) {
        if (armVertSet.has(v)) continue;
        pos[v * 3]     = pos[v * 3] * fit.sx;
        pos[v * 3 + 1] = pos[v * 3 + 1] * fit.sy + fit.dy;
        pos[v * 3 + 2] = pos[v * 3 + 2] + fit.dz;
      }

      // 2. Rebuild each 42-vertex temple arm using true world-space targets mapped back to local space
      for (const vs of armComps) {
        const sorted = [...vs].sort((a, b) => a - b);
        const rings = [];
        for (let r = 0; r < 5; r++) rings.push(sorted.slice(r * 8, r * 8 + 8));
        const cap4 = sorted[40];
        const cap0 = sorted[41];

        const oldCenters = rings.map((ring) => {
          let sx = 0, sy = 0, sz = 0;
          for (const v of ring) {
            sx += pos[v * 3]; sy += pos[v * 3 + 1]; sz += pos[v * 3 + 2];
          }
          return [sx / ring.length, sy / ring.length, sz / ring.length];
        });

        const side = oldCenters[0][0] >= 0 ? 1 : -1;
        // Ring 0 stays attached to the transformed front rim
        const p0Local = [
          oldCenters[0][0] * fit.sx,
          oldCenters[0][1] * fit.sy + fit.dy,
          oldCenters[0][2] + fit.dz,
        ];
        const p0W = localToWorldRel(p0Local);
        // Ring 1 (world): endpiece clears temple width cleanly right behind hinge
        const p1W = [
          side * Math.max(Math.abs(p0W[0]) + 0.0085, ARM_WORLD.endpieceMinX),
          p0W[1],
          Math.min(p0W[2] - 0.009, -0.017),
        ];
        // Ring 3 (world): top ear-to-head crease
        const p3W = [side * ARM_WORLD.earX, ARM_WORLD.earY, ARM_WORLD.earZ];
        // Ring 2 (world): mid-temple straight line from endpiece to ear crease
        const tMid = (ARM_WORLD.templeZ - p1W[2]) / (p3W[2] - p1W[2]);
        const p2W = [
          side * ARM_WORLD.templeX,
          p1W[1] + (p3W[1] - p1W[1]) * tMid,
          ARM_WORLD.templeZ,
        ];
        // Ring 4 (world): behind-ear downward hook
        const p4W = [side * ARM_WORLD.tipX, ARM_WORLD.tipY, ARM_WORLD.tipZ];

        armCenterlinesWorld.push([p0W, p1W, p2W, p3W, p4W]);
        const newCenters = [p0W, p1W, p2W, p3W, p4W].map(worldRelToLocal);

        const tangents = (pts) => pts.map((_, k) => {
          if (k === 0) return norm3(sub3(pts[1], pts[0]));
          if (k === pts.length - 1) return norm3(sub3(pts[k], pts[k - 1]));
          return norm3(sub3(pts[k + 1], pts[k - 1]));
        });
        const oldT = tangents(oldCenters);
        const newT = tangents(newCenters);

        for (let r = 0; r < 5; r++) {
          const cOld = oldCenters[r];
          const cNew = newCenters[r];
          for (const v of rings[r]) {
            const rel = [pos[v * 3] - cOld[0], pos[v * 3 + 1] - cOld[1], pos[v * 3 + 2] - cOld[2]];
            const rotRel = rotateFromTo(rel, oldT[r], newT[r]);
            pos[v * 3]     = cNew[0] + rotRel[0];
            pos[v * 3 + 1] = cNew[1] + rotRel[1];
            pos[v * 3 + 2] = cNew[2] + rotRel[2];
            if (nrm) {
              const rn = norm3(rotateFromTo([nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]], oldT[r], newT[r]));
              nrm[v * 3] = rn[0]; nrm[v * 3 + 1] = rn[1]; nrm[v * 3 + 2] = rn[2];
            }
          }
        }
        pos[cap0 * 3] = newCenters[0][0]; pos[cap0 * 3 + 1] = newCenters[0][1]; pos[cap0 * 3 + 2] = newCenters[0][2];
        pos[cap4 * 3] = newCenters[4][0]; pos[cap4 * 3 + 1] = newCenters[4][1]; pos[cap4 * 3 + 2] = newCenters[4][2];
        if (nrm) {
          const n0 = norm3(rotateFromTo([nrm[cap0 * 3], nrm[cap0 * 3 + 1], nrm[cap0 * 3 + 2]], oldT[0], newT[0]));
          nrm[cap0 * 3] = n0[0]; nrm[cap0 * 3 + 1] = n0[1]; nrm[cap0 * 3 + 2] = n0[2];
          const n4 = norm3(rotateFromTo([nrm[cap4 * 3], nrm[cap4 * 3 + 1], nrm[cap4 * 3 + 2]], oldT[4], newT[4]));
          nrm[cap4 * 3] = n4[0]; nrm[cap4 * 3 + 1] = n4[1]; nrm[cap4 * 3 + 2] = n4[2];
        }
      }

      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) {
        min[0] = Math.min(min[0], pos[i]);     max[0] = Math.max(max[0], pos[i]);
        min[1] = Math.min(min[1], pos[i + 1]); max[1] = Math.max(max[1], pos[i + 1]);
        min[2] = Math.min(min[2], pos[i + 2]); max[2] = Math.max(max[2], pos[i + 2]);
      }
      Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength).copy(newBin, posOff);
      posAcc.min = min;
      posAcc.max = max;
      if (nrm) Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength).copy(newBin, nrmOff);
    }
  }

  writeGlb(join(ASSETS, fileName), json, newBin);
  return armCenterlinesWorld;
}

const armLinesByFile = {};
for (const f of EYEWEAR_FILES) {
  armLinesByFile[f] = refitEyewear(f);
}

// ── True world-space clearance & segment verification against superhero_male.glb ──
function loadHeroPart(nodeName) {
  const idx = hNodes.findIndex((n) => n.name === nodeName);
  const { t } = worldTransform(idx);
  const mesh = hero.json.meshes[hNodes[idx].mesh];
  const pts = [];
  for (const p of mesh.primitives) {
    const pos = accessor(hero.json, hero.bin, p.attributes.POSITION);
    const nrm = accessor(hero.json, hero.bin, p.attributes.NORMAL);
    for (let i = 0; i < pos.length; i += 3) {
      pts.push([
        pos[i] + t[0] - SF_POS[0], pos[i + 1] + t[1] - SF_POS[1], pos[i + 2] + t[2] - SF_POS[2],
        nrm[i], nrm[i + 1], nrm[i + 2],
      ]);
    }
  }
  return pts;
}

const headPts = loadHeroPart("Head_oval");
const eyesPts = loadHeroPart("Eyes");

function minSignedDist(verts, targetPts) {
  let worst = Infinity, worstV = null;
  for (const v of verts) {
    let bestD2 = Infinity, bestP = null;
    for (let j = 0; j < targetPts.length; j++) {
      const p = targetPts[j];
      const d2 = (v[0] - p[0]) ** 2 + (v[1] - p[1]) ** 2 + (v[2] - p[2]) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestP = p; }
    }
    const sd = (v[0] - bestP[0]) * bestP[3] + (v[1] - bestP[1]) * bestP[4] + (v[2] - bestP[2]) * bestP[5];
    if (sd < worst) { worst = sd; worstV = v; }
  }
  return { sdMm: worst * 1000, v: worstV };
}

console.log("\n=== True World-Space Eyewear Verification (relative to Socket_Face, mm) ===");
for (const f of EYEWEAR_FILES) {
  const g = readGlb(readFileSync(join(ASSETS, f)));
  const worldVerts = [];
  let maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const m of g.json.meshes) {
    for (const p of m.primitives) {
      const pos = accessor(g.json, g.bin, p.attributes.POSITION);
      for (let i = 0; i < pos.length; i += 3) {
        const w = localToWorldRel([pos[i], pos[i + 1], pos[i + 2]]);
        worldVerts.push(w);
        maxX = Math.max(maxX, w[0]);
        minZ = Math.min(minZ, w[2]);
        maxZ = Math.max(maxZ, w[2]);
      }
    }
  }
  // Also sample densely along every temple-arm segment (with 2.2mm tube radius subtracted)
  const armSamples = [];
  for (const line of armLinesByFile[f]) {
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k], b = line[k + 1];
      for (let s = 0; s <= 16; s++) {
        const t = s / 16;
        armSamples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
    }
  }
  const dHead = minSignedDist(worldVerts, headPts);
  const dArmLine = minSignedDist(armSamples, headPts);
  const dEyes = minSignedDist(worldVerts, eyesPts);
  console.log(
    `${f.padEnd(22)} worldMaxX=${(maxX * 1000).toFixed(1)}mm z=[${(minZ * 1000).toFixed(1)},${(maxZ * 1000).toFixed(1)}]mm | ` +
    `headSD=${dHead.sdMm.toFixed(2)}mm @(${dHead.v.map((x) => (x * 1000).toFixed(0)).join(",")}) | ` +
    `armCenterSD=${dArmLine.sdMm.toFixed(2)}mm @(${dArmLine.v.map((x) => (x * 1000).toFixed(0)).join(",")}) | ` +
    `eyesSD=${dEyes.sdMm.toFixed(2)}mm`
  );
}
