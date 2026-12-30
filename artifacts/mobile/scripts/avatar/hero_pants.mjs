#!/usr/bin/env node
/**
 * Generates form-fitting hero-rig bottoms (`bottom_pants.glb`,
 * `bottom_joggers.glb`, `bottom_shorts.glb`) directly from the lower-body
 * meshes of `assets/avatar/superhero_male.glb`.
 *
 * - Starts cleanly at the top of the grey underwear line (~1.072–1.075 m) so
 *   zero grey/white waistband peeks out.
 * - Smooths out muscle definition using volume-preserving Taubin smoothing.
 * - Offsets outward by ~0.8–0.9 cm in proportion to the 1.78 m character.
 * - Adds a rolled, tucked top waistband lip and bottom hems so there is zero
 *   hollow gap from any camera angle.
 * - Preserves each template's skeleton, metadata (`hides`, `layer`), and
 *   remaps hero skinning weights by bone name.
 *
 *   node scripts/avatar/hero_pants.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const BODY_PARTS = [
  "Body_abdomen",
  "Body_waist",
  "Body_hips",
  "Body_thighs",
  "Body_knees",
  "Body_shins",
  "Body_ankles",
];

// Top of the grey underwear line on superhero_male.glb:
// front ~1.064, sides ~1.070, back ~1.072 -> start cleanly at 1.072..1.075
function waistTopY(x, z) {
  const r = Math.hypot(x, z) || 1;
  const backness = (1 - z / r) * 0.5;
  return 1.072 + 0.003 * backness;
}

const ALL_BOTTOM_SPECS = [
  { name: "bottom_pants", botY: 0.082, offsetM: 0.010, minClearM: 0.006 },
  { name: "bottom_joggers", botY: 0.103, offsetM: 0.009, minClearM: 0.005 },
  { name: "bottom_shorts", botY: 0.555, offsetM: 0.008, minClearM: 0.0045 },
];
const cliTargets = process.argv.slice(2);
const BOTTOM_SPECS = cliTargets.length
  ? ALL_BOTTOM_SPECS.filter((s) => cliTargets.includes(s.name) || cliTargets.includes(s.name.replace("bottom_", "")))
  : ALL_BOTTOM_SPECS;

/** Blend two 4-bone skinning influences and keep top-4 normalized to sum 1. */
function blendSkin(jA, wA, jB, wB, t) {
  const acc = new Map();
  for (let k = 0; k < 4; k++) {
    if (wA[k] > 0) acc.set(jA[k], (acc.get(jA[k]) || 0) + wA[k] * (1 - t));
    if (wB[k] > 0) acc.set(jB[k], (acc.get(jB[k]) || 0) + wB[k] * t);
  }
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  const j = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  for (let k = 0; k < top.length; k++) {
    j[k] = top[k][0];
    w[k] = top[k][1] / sum;
  }
  return { j, w };
}

/** Load and spatially weld lower-body meshes from superhero_male.glb. */
function loadWeldedLowerBody(heroGlb, jointRemap) {
  const pos = [];
  const uv = [];
  const jnt = [];
  const wgt = [];
  const idx = [];
  const keyToVert = new Map();

  for (const name of BODY_PARTS) {
    const node = heroGlb.json.nodes.find((n) => n.name === name);
    const prim = heroGlb.json.meshes[node.mesh].primitives[0];
    const p = accessor(heroGlb.json, heroGlb.bin, prim.attributes.POSITION);
    const t = accessor(heroGlb.json, heroGlb.bin, prim.attributes.TEXCOORD_0);
    const j = accessor(heroGlb.json, heroGlb.bin, prim.attributes.JOINTS_0);
    const w = accessor(heroGlb.json, heroGlb.bin, prim.attributes.WEIGHTS_0);
    const ind = accessor(heroGlb.json, heroGlb.bin, prim.indices);

    const localToGlobal = new Int32Array(p.length / 3);
    for (let i = 0; i < p.length / 3; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
      let g = keyToVert.get(key);
      if (g === undefined) {
        g = pos.length / 3;
        keyToVert.set(key, g);
        pos.push(x, y, z);
        uv.push(t[i * 2], t[i * 2 + 1]);
        const j0 = [
          jointRemap[j[i * 4]],
          jointRemap[j[i * 4 + 1]],
          jointRemap[j[i * 4 + 2]],
          jointRemap[j[i * 4 + 3]],
        ];
        const w0 = [w[i * 4], w[i * 4 + 1], w[i * 4 + 2], w[i * 4 + 3]];
        const ws = w0[0] + w0[1] + w0[2] + w0[3] || 1;
        jnt.push(j0[0], j0[1], j0[2], j0[3]);
        wgt.push(w0[0] / ws, w0[1] / ws, w0[2] / ws, w0[3] / ws);
      }
      localToGlobal[i] = g;
    }
    for (let k = 0; k < ind.length; k += 3) {
      const a = localToGlobal[ind[k]];
      const b = localToGlobal[ind[k + 1]];
      const c = localToGlobal[ind[k + 2]];
      if (a !== b && b !== c && c !== a) idx.push(a, b, c);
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

/** Clip mesh triangles to f(x, y, z) <= 0 with exact edge interpolation. */
function clipMesh(mesh, fFn, boundaryTag) {
  const nV = mesh.pos.length / 3;
  const fVals = new Float32Array(nV);
  for (let i = 0; i < nV; i++) {
    fVals[i] = fFn(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
  }

  const outPos = [];
  const outUv = [];
  const outJnt = [];
  const outWgt = [];
  const outTag = [];
  const outIdx = [];
  const vMap = new Map();
  const eMap = new Map();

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
    const fa = fVals[a], fb = fVals[b];
    const t = Math.max(0, Math.min(1, fa / (fa - fb || 1e-12)));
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
    const sk = blendSkin(
      mesh.jnt.subarray(a * 4, a * 4 + 4),
      mesh.wgt.subarray(a * 4, a * 4 + 4),
      mesh.jnt.subarray(b * 4, b * 4 + 4),
      mesh.wgt.subarray(b * 4, b * 4 + 4),
      t
    );
    outJnt.push(...sk.j);
    outWgt.push(...sk.w);
    outTag.push(boundaryTag);
    eMap.set(key, id);
    return id;
  };

  for (let t = 0; t < mesh.idx.length; t += 3) {
    const v = [mesh.idx[t], mesh.idx[t + 1], mesh.idx[t + 2]];
    const inside = v.map((i) => fVals[i] <= 0);
    const cnt = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);
    if (cnt === 0) continue;
    if (cnt === 3) {
      outIdx.push(copyV(v[0]), copyV(v[1]), copyV(v[2]));
    } else if (cnt === 1) {
      const i0 = inside.indexOf(true);
      const i1 = (i0 + 1) % 3, i2 = (i0 + 2) % 3;
      outIdx.push(copyV(v[i0]), interpE(v[i0], v[i1]), interpE(v[i0], v[i2]));
    } else {
      const iOut = inside.indexOf(false);
      const i1 = (iOut + 1) % 3, i2 = (iOut + 2) % 3;
      const p1 = interpE(v[i1], v[iOut]);
      const p2 = interpE(v[i2], v[iOut]);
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
}

/** Compute smooth area-weighted vertex normals. */
function computeNormals(pos, idx) {
  const n = pos.length / 3;
  const nrm = new Float32Array(n * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k * 3] += nx;
      nrm[k * 3 + 1] += ny;
      nrm[k * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
    nrm[i * 3] /= l;
    nrm[i * 3 + 1] /= l;
    nrm[i * 3 + 2] /= l;
  }
  return nrm;
}

/** Volume-preserving Taubin smoothing to remove muscle ripples while keeping silhouette. */
function taubinSmooth(pos, idx, tag, iterations = 10, lambda = 0.5, mu = -0.52) {
  const n = pos.length / 3;
  const nbrs = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    nbrs[a].add(b); nbrs[a].add(c);
    nbrs[b].add(a); nbrs[b].add(c);
    nbrs[c].add(a); nbrs[c].add(b);
  }
  const cur = new Float32Array(pos);
  const tmp = new Float32Array(n * 3);

  const step = (factor) => {
    for (let i = 0; i < n; i++) {
      const nb = nbrs[i];
      if (nb.size === 0) {
        tmp[i * 3] = cur[i * 3];
        tmp[i * 3 + 1] = cur[i * 3 + 1];
        tmp[i * 3 + 2] = cur[i * 3 + 2];
        continue;
      }
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const j of nb) {
        if (tag[i] !== 0 && tag[j] !== tag[i]) continue;
        sx += cur[j * 3];
        sy += cur[j * 3 + 1];
        sz += cur[j * 3 + 2];
        cnt++;
      }
      if (cnt === 0) {
        tmp[i * 3] = cur[i * 3];
        tmp[i * 3 + 1] = cur[i * 3 + 1];
        tmp[i * 3 + 2] = cur[i * 3 + 2];
      } else {
        const dx = sx / cnt - cur[i * 3];
        const dy = sy / cnt - cur[i * 3 + 1];
        const dz = sz / cnt - cur[i * 3 + 2];
        tmp[i * 3] = cur[i * 3] + factor * dx;
        tmp[i * 3 + 1] = tag[i] !== 0 ? cur[i * 3 + 1] : cur[i * 3 + 1] + factor * dy;
        tmp[i * 3 + 2] = cur[i * 3 + 2] + factor * dz;
      }
    }
    cur.set(tmp);
  };

  for (let it = 0; it < iterations; it++) {
    step(lambda);
    step(mu);
  }
  return cur;
}

/** Find directed boundary edges (a -> b where only one triangle uses a->b). */
function findBoundaryEdges(idx) {
  const directed = new Set();
  const edges = [];
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let e = 0; e < 3; e++) directed.add(`${tri[e]}_${tri[(e + 1) % 3]}`);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      if (!directed.has(`${b}_${a}`)) edges.push([a, b]);
    }
  }
  return edges;
}

/** Add rolled/tucked collar rings along boundary edges so waist & hems look solid. */
function addRolledRims(mesh, basePos, baseNrm, smoothNrm, offsetM) {
  const pos = Array.from(mesh.pos);
  const uv = Array.from(mesh.uv);
  const jnt = Array.from(mesh.jnt);
  const wgt = Array.from(mesh.wgt);
  const idx = Array.from(mesh.idx);

  const bEdges = findBoundaryEdges(mesh.idx);

  // Top waistband (tag === 1): Ring 1 rounds softly into the skin, Ring 2 tucks inside waist skin.
  const topEdges = bEdges.filter(([a, b]) => mesh.tag[a] === 1 && mesh.tag[b] === 1);
  const topRing1 = new Map();
  const topRing2 = new Map();
  for (const [a, b] of topEdges) {
    for (const v of [a, b]) {
      if (!topRing1.has(v)) {
        const id1 = pos.length / 3;
        pos.push(
          basePos[v * 3] + baseNrm[v * 3] * 0.0004,
          basePos[v * 3 + 1] + 0.001,
          basePos[v * 3 + 2] + baseNrm[v * 3 + 2] * 0.0004
        );
        uv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
        jnt.push(mesh.jnt[v * 4], mesh.jnt[v * 4 + 1], mesh.jnt[v * 4 + 2], mesh.jnt[v * 4 + 3]);
        wgt.push(mesh.wgt[v * 4], mesh.wgt[v * 4 + 1], mesh.wgt[v * 4 + 2], mesh.wgt[v * 4 + 3]);
        topRing1.set(v, id1);

        const id2 = pos.length / 3;
        pos.push(
          basePos[v * 3] - baseNrm[v * 3] * 0.0022,
          basePos[v * 3 + 1] - 0.0015,
          basePos[v * 3 + 2] - baseNrm[v * 3 + 2] * 0.0022
        );
        uv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
        jnt.push(mesh.jnt[v * 4], mesh.jnt[v * 4 + 1], mesh.jnt[v * 4 + 2], mesh.jnt[v * 4 + 3]);
        wgt.push(mesh.wgt[v * 4], mesh.wgt[v * 4 + 1], mesh.wgt[v * 4 + 2], mesh.wgt[v * 4 + 3]);
        topRing2.set(v, id2);
      }
    }
    const a1 = topRing1.get(a), b1 = topRing1.get(b);
    const a2 = topRing2.get(a), b2 = topRing2.get(b);
    idx.push(b, a, a1, b, a1, b1);
    idx.push(b1, a1, a2, b1, a2, b2);
  }

  // Bottom leg hems (tag === 2): tuck cleanly inward toward leg skin.
  const botEdges = bEdges.filter(([a, b]) => mesh.tag[a] === 2 && mesh.tag[b] === 2);
  const botRing = new Map();
  for (const [a, b] of botEdges) {
    for (const v of [a, b]) {
      if (!botRing.has(v)) {
        const id = pos.length / 3;
        pos.push(
          basePos[v * 3] - baseNrm[v * 3] * 0.0015,
          basePos[v * 3 + 1] + 0.002,
          basePos[v * 3 + 2] - baseNrm[v * 3 + 2] * 0.0015
        );
        uv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
        jnt.push(mesh.jnt[v * 4], mesh.jnt[v * 4 + 1], mesh.jnt[v * 4 + 2], mesh.jnt[v * 4 + 3]);
        wgt.push(mesh.wgt[v * 4], mesh.wgt[v * 4 + 1], mesh.wgt[v * 4 + 2], mesh.wgt[v * 4 + 3]);
        botRing.set(v, id);
      }
    }
    const a2 = botRing.get(a), b2 = botRing.get(b);
    idx.push(b, a, a2, b, a2, b2);
  }

  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    jnt: new Uint16Array(jnt),
    wgt: new Float32Array(wgt),
    idx: new Uint32Array(idx),
  };
}

/** Write hero-rig bottom GLB using existing template's skeleton & metadata. */
function writeBottomGlb(name, tplGlb, mesh) {
  const { json, bin } = tplGlb;
  const ibmAcc = json.accessors[json.skins[0].inverseBindMatrices];
  const ibmBv = json.bufferViews[ibmAcc.bufferView];
  const ibmBuf = Buffer.from(bin.subarray(ibmBv.byteOffset, ibmBv.byteOffset + ibmBv.byteLength));

  const nrm = computeNormals(mesh.pos, mesh.idx);
  const idx16 = new Uint16Array(mesh.idx.length);
  for (let i = 0; i < mesh.idx.length; i++) idx16[i] = mesh.idx[i];

  const pad4 = (b) => {
    const rem = b.length % 4;
    return rem ? Buffer.concat([b, Buffer.alloc(4 - rem)]) : b;
  };
  const posBuf = Buffer.from(mesh.pos.buffer, mesh.pos.byteOffset, mesh.pos.byteLength);
  const nrmBuf = Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength);
  const uvBuf = Buffer.from(mesh.uv.buffer, mesh.uv.byteOffset, mesh.uv.byteLength);
  const jntBuf = Buffer.from(mesh.jnt.buffer, mesh.jnt.byteOffset, mesh.jnt.byteLength);
  const wgtBuf = Buffer.from(mesh.wgt.buffer, mesh.wgt.byteOffset, mesh.wgt.byteLength);
  const idxBuf = Buffer.from(idx16.buffer, idx16.byteOffset, idx16.byteLength);

  const chunks = [];
  const bufferViews = [];
  let off = 0;
  const push = (buf, target) => {
    const p = pad4(buf);
    const id = bufferViews.length;
    const bv = { buffer: 0, byteOffset: off, byteLength: buf.length };
    if (target) bv.target = target;
    bufferViews.push(bv);
    chunks.push(p);
    off += p.length;
    return id;
  };

  const bvIbm = push(ibmBuf);
  const bvPos = push(posBuf, 34962);
  const bvNrm = push(nrmBuf, 34962);
  const bvUv = push(uvBuf, 34962);
  const bvJnt = push(jntBuf, 34962);
  const bvWgt = push(wgtBuf, 34962);
  const bvIdx = push(idxBuf, 34963);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.pos[i + k]);
      max[k] = Math.max(max[k], mesh.pos[i + k]);
    }
  }

  const nV = mesh.pos.length / 3;
  json.bufferViews = bufferViews;
  json.accessors = [
    { bufferView: bvIbm, componentType: 5126, count: ibmAcc.count, type: "MAT4" },
    { bufferView: bvPos, componentType: 5126, count: nV, type: "VEC3", min, max },
    { bufferView: bvNrm, componentType: 5126, count: nV, type: "VEC3" },
    { bufferView: bvUv, componentType: 5126, count: nV, type: "VEC2" },
    { bufferView: bvJnt, componentType: 5123, count: nV, type: "VEC4" },
    { bufferView: bvWgt, componentType: 5126, count: nV, type: "VEC4" },
    { bufferView: bvIdx, componentType: 5123, count: idx16.length, type: "SCALAR" },
  ];
  const newBin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: newBin.length }];
  json.skins[0].inverseBindMatrices = 0;
  json.meshes = [
    {
      name,
      primitives: [
        {
          attributes: { POSITION: 1, NORMAL: 2, TEXCOORD_0: 3, JOINTS_0: 4, WEIGHTS_0: 5 },
          indices: 6,
          material: 0,
        },
      ],
    },
  ];
  json.materials = [
    {
      name: "primary",
      pbrMetallicRoughness: {
        baseColorFactor: [0.91, 0.91, 0.91, 1.0],
        roughnessFactor: 0.78,
        metallicFactor: 0.0,
      },
    },
  ];

  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + newBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jChunk = Buffer.alloc(8);
  jChunk.writeUInt32LE(jsonBuf.length, 0);
  jChunk.writeUInt32LE(0x4e4f534a, 4);
  const bChunk = Buffer.alloc(8);
  bChunk.writeUInt32LE(newBin.length, 0);
  bChunk.writeUInt32LE(0x004e4942, 4);

  const out = Buffer.concat([header, jChunk, jsonBuf, bChunk, newBin]);
  const outPath = join(ASSETS, `${name}.glb`);
  writeFileSync(outPath, out);
  console.log(
    `wrote ${outPath} (${(out.length / 1024).toFixed(1)} KB, ${nV} verts, ${idx16.length / 3} tris, y=[${min[1].toFixed(4)}, ${max[1].toFixed(4)}])`
  );
}

/* ── run ─────────────────────────────────────────────────────────────────── */

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));

for (const spec of BOTTOM_SPECS) {
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${spec.name}.glb`)));

  const tplJointIdxByName = new Map(
    tplGlb.json.skins[0].joints.map((nodeIdx, jIdx) => [tplGlb.json.nodes[nodeIdx].name, jIdx])
  );
  const jointRemap = heroGlb.json.skins[0].joints.map((nodeIdx) => {
    const jName = heroGlb.json.nodes[nodeIdx].name;
    return tplJointIdxByName.get(jName) ?? 0;
  });

  const rawBody = loadWeldedLowerBody(heroGlb, jointRemap);
  const topClipped = clipMesh(rawBody, (x, y, z) => y - waistTopY(x, z), 1);
  const clipped = clipMesh(topClipped, (_x, y) => spec.botY - y, 2);

  const origPos = new Float32Array(clipped.pos);
  const origNrm = computeNormals(origPos, clipped.idx);

  const smoothed = taubinSmooth(origPos, clipped.idx, clipped.tag, 10, 0.5, -0.52);
  const smoothNrm = computeNormals(smoothed, clipped.idx);

  const TAPER_H = 0.055;
  const nV = smoothed.length / 3;
  const offsetPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    const ox = origPos[i * 3], oy = origPos[i * 3 + 1], oz = origPos[i * 3 + 2];
    const topY = waistTopY(ox, oz);
    const u = Math.max(0, Math.min(1, (oy - (topY - TAPER_H)) / TAPER_H));
    // Smooth S-curve inward taper over the top 5.5 cm so the waistband hugs the torso with zero floating gap.
    const ease = u * u * (3 - 2 * u);
    const localOff = spec.offsetM * (1 - ease) + 0.0015 * ease;
    const localMin = spec.minClearM * (1 - ease) + 0.0010 * ease;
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

    const dx = px - ox;
    const dy = py - oy;
    const dz = pz - oz;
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

  clipped.pos = offsetPos;
  const finalMesh = addRolledRims(clipped, origPos, origNrm, smoothNrm, spec.offsetM);
  writeBottomGlb(spec.name, tplGlb, finalMesh);
}
