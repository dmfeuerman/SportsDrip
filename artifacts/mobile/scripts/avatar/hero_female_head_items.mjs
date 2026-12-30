#!/usr/bin/env node
/**
 * Builds female-fitted head assets directly conformed to `superhero_female.glb`'s `Head_oval`:
 *   1. All 5 female facial hair styles (`beard_*_fem.glb`):
 *        beard_long_fem, beard_beard_fem, beard_stubble_fem, beard_goatee_fem, beard_mustache_fem
 *   2. All 9 female hairstyles (`hair_*_fem.glb`) with a true female-skull under-hat scalp base
 *      and hat-cropped variants (`Hair_capped`, `Hair_covered`, `Hair_helmet`) so there is ZERO
 *      bald gap between hair and hats (including the snapback keyhole) and ZERO poke-through.
 *
 *   node scripts/avatar/hero_female_head_items.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");
const UBC_HAIR = join(here, "art", "universal_base_characters", "hairstyles");
const HERO_SCALE = 0.9742025525755154;

const sstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function loadFemaleHead() {
  const fem = readGlb(readFileSync(join(ASSETS, "superhero_female.glb")));
  const m = fem.json.meshes.find((x) => x.name === "Head_oval");
  const prim = m.primitives[0];
  return {
    pos: accessor(fem.json, fem.bin, prim.attributes.POSITION),
    nrm: accessor(fem.json, fem.bin, prim.attributes.NORMAL),
    uv: accessor(fem.json, fem.bin, prim.attributes.TEXCOORD_0),
    idx: accessor(fem.json, fem.bin, prim.indices),
    headJoint: fem.json.scenes[0].extras.sdAvatar.joints.Head,
  };
}

function nearestOnHead(head, x, y, z) {
  let bestD2 = Infinity;
  let bestJ = 0;
  for (let j = 0; j < head.pos.length; j += 3) {
    const dx = x - head.pos[j];
    const dy = y - head.pos[j + 1];
    const dz = z - head.pos[j + 2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestJ = j;
    }
  }
  const hx = head.pos[bestJ], hy = head.pos[bestJ + 1], hz = head.pos[bestJ + 2];
  const nx = head.nrm[bestJ], ny = head.nrm[bestJ + 1], nz = head.nrm[bestJ + 2];
  const sd = (x - hx) * nx + (y - hy) * ny + (z - hz) * nz;
  return { hx, hy, hz, nx, ny, nz, sd, dist: Math.sqrt(bestD2) };
}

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

function findBoundaryVerts(nVerts, idx) {
  const directed = new Set();
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let e = 0; e < 3; e++) directed.add(`${tri[e]}_${tri[(e + 1) % 3]}`);
  }
  const isB = new Uint8Array(nVerts);
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let e = 0; e < 3; e++) {
      if (!directed.has(`${tri[(e + 1) % 3]}_${tri[e]}`)) {
        isB[tri[e]] = 1;
        isB[tri[(e + 1) % 3]] = 1;
      }
    }
  }
  return isB;
}

function clipBeardMesh(mesh, fFn) {
  const nV = mesh.pos.length / 3;
  const fVals = new Float32Array(nV);
  for (let i = 0; i < nV; i++) fVals[i] = fFn(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
  const outPos = [], outNrm = [], outClip = [], outIdx = [];
  const vMap = new Map(), eMap = new Map();
  const copyV = (v) => {
    if (vMap.has(v)) return vMap.get(v);
    const id = outPos.length / 3;
    outPos.push(mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]);
    outNrm.push(mesh.nrm[v * 3], mesh.nrm[v * 3 + 1], mesh.nrm[v * 3 + 2]);
    outClip.push(0);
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
    const nx = mesh.nrm[a * 3] + (mesh.nrm[b * 3] - mesh.nrm[a * 3]) * t;
    const ny = mesh.nrm[a * 3 + 1] + (mesh.nrm[b * 3 + 1] - mesh.nrm[a * 3 + 1]) * t;
    const nz = mesh.nrm[a * 3 + 2] + (mesh.nrm[b * 3 + 2] - mesh.nrm[a * 3 + 2]) * t;
    const nl = Math.hypot(nx, ny, nz) || 1;
    outNrm.push(nx / nl, ny / nl, nz / nl);
    outClip.push(1);
    eMap.set(key, id);
    return id;
  };
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const v = [mesh.idx[t], mesh.idx[t + 1], mesh.idx[t + 2]];
    const inside = v.map((i) => fVals[i] <= 0);
    const cnt = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);
    if (cnt === 0) continue;
    if (cnt === 3) outIdx.push(copyV(v[0]), copyV(v[1]), copyV(v[2]));
    else if (cnt === 1) {
      const i0 = inside.indexOf(true), i1 = (i0 + 1) % 3, i2 = (i0 + 2) % 3;
      outIdx.push(copyV(v[i0]), interpE(v[i0], v[i1]), interpE(v[i0], v[i2]));
    } else {
      const iOut = inside.indexOf(false), i1 = (iOut + 1) % 3, i2 = (iOut + 2) % 3;
      const p1 = interpE(v[i1], v[iOut]), p2 = interpE(v[i2], v[iOut]);
      outIdx.push(copyV(v[i1]), copyV(v[i2]), p1, copyV(v[i2]), p2, p1);
    }
  }
  return { pos: new Float32Array(outPos), nrm: new Float32Array(outNrm), clip: new Uint8Array(outClip), idx: new Uint32Array(outIdx) };
}

function loadOriginalBeardForFemale(appHead) {
  const json = JSON.parse(readFileSync(join(UBC_HAIR, "Hair_Beard.gltf"), "utf8"));
  const bin = readFileSync(join(UBC_HAIR, json.buffers[0].uri));
  const nodes = json.nodes;
  const parent = new Map();
  nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const qMul = (q, v) => {
    const [qx, qy, qz, qw] = q, [vx, vy, vz] = v;
    const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
    return [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
  };
  const qComp = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const chain = [];
  let cur = nodes.findIndex((n) => n.name === "Head");
  while (cur !== undefined) { chain.push(cur); cur = parent.get(cur); }
  chain.reverse();
  let rawHead = [0, 0, 0], rot = [0, 0, 0, 1];
  for (const ni of chain) {
    const n = nodes[ni];
    const tr = qMul(rot, n.translation || [0, 0, 0]);
    rawHead = [rawHead[0] + tr[0], rawHead[1] + tr[1], rawHead[2] + tr[2]];
    if (n.rotation) rot = qComp(rot, n.rotation);
  }
  const prim = json.meshes[0].primitives[0];
  const rawPos = accessor(json, bin, prim.attributes.POSITION);
  const rawNrm = accessor(json, bin, prim.attributes.NORMAL);
  const rawIdx = accessor(json, bin, prim.indices);

  // Pre-fit to female jaw proportions (slightly narrower X and subtle Y/Z alignment to female chin/lips)
  const pos = new Float32Array(rawPos.length);
  for (let i = 0; i < rawPos.length; i += 3) {
    const lx = (rawPos[i] - rawHead[0]) * HERO_SCALE * 0.90;
    const ly = (rawPos[i + 1] - rawHead[1]) * HERO_SCALE + 0.002;
    const lz = (rawPos[i + 2] - rawHead[2]) * HERO_SCALE - 0.003;
    pos[i] = lx + appHead[0];
    pos[i + 1] = ly + appHead[1];
    pos[i + 2] = lz + appHead[2];
  }
  return { pos, nrm: new Float32Array(rawNrm), idx: new Uint32Array(rawIdx) };
}

function conformBeardToFemale(baseMesh, head, { targetOut, keepExcess, minFrontClear, tuckEdge }) {
  const m = { pos: new Float32Array(baseMesh.pos), nrm: new Float32Array(baseMesh.nrm), idx: new Uint32Array(baseMesh.idx) };
  const nV = m.pos.length / 3;
  const isB = findBoundaryVerts(nV, m.idx);
  for (let i = 0; i < nV; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    const h = nearestOnHead(head, x, y, z);
    const dotN = m.nrm[i * 3] * h.nx + m.nrm[i * 3 + 1] * h.ny + m.nrm[i * 3 + 2] * h.nz;
    let newSd = h.sd;
    if (isB[i] && tuckEdge !== null) {
      newSd = Math.min(h.sd, tuckEdge);
    } else if (h.sd > targetOut) {
      newSd = targetOut + (h.sd - targetOut) * keepExcess;
    }
    if (!isB[i] && dotN > -0.10 && newSd < minFrontClear) {
      newSd = minFrontClear;
    }
    // Pull any floating outer vertices cleanly onto the female jawline
    const delta = newSd - h.sd;
    if (Math.abs(delta) > 1e-6) {
      m.pos[i * 3] = x + h.nx * delta;
      m.pos[i * 3 + 1] = y + h.ny * delta;
      m.pos[i * 3 + 2] = z + h.nz * delta;
    }
  }
  return m;
}

function writeFemaleBeardGlb(style, worldMesh, headOrigin, tplBuf) {
  const { json } = readGlb(tplBuf);
  const nV = worldMesh.pos.length / 3;
  const localPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    localPos[i * 3] = worldMesh.pos[i * 3] - headOrigin[0];
    localPos[i * 3 + 1] = worldMesh.pos[i * 3 + 1] - headOrigin[1];
    localPos[i * 3 + 2] = worldMesh.pos[i * 3 + 2] - headOrigin[2];
  }
  const nrm = computeNormals(localPos, worldMesh.idx);
  const idx16 = new Uint16Array(worldMesh.idx.length);
  for (let i = 0; i < worldMesh.idx.length; i++) idx16[i] = worldMesh.idx[i];

  json.scenes[0].extras.sdAvatar = {
    rig: "sd_rig_hero",
    version: 1,
    kind: "facialHair",
    part: `beard_${style}_fem`,
    style,
  };
  json.materials = [
    {
      name: style === "stubble" ? "stubble" : "beard",
      pbrMetallicRoughness: { baseColorFactor: [0.91, 0.91, 0.91, 1.0], roughnessFactor: 0.72, metallicFactor: 0.0 },
    },
  ];
  const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
  const posBuf = Buffer.from(localPos.buffer, localPos.byteOffset, localPos.byteLength);
  const nrmBuf = Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength);
  const idxBuf = Buffer.from(idx16.buffer, idx16.byteOffset, idx16.byteLength);
  const b0 = pad4(posBuf), b1 = pad4(nrmBuf), b2 = pad4(idxBuf);
  const newBin = Buffer.concat([b0, b1, b2]);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < localPos.length; i += 3) {
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], localPos[i + k]); max[k] = Math.max(max[k], localPos[i + k]); }
  }
  json.bufferViews = [
    { buffer: 0, byteOffset: 0, byteLength: posBuf.length, target: 34962 },
    { buffer: 0, byteOffset: b0.length, byteLength: nrmBuf.length, target: 34962 },
    { buffer: 0, byteOffset: b0.length + b1.length, byteLength: idxBuf.length, target: 34963 },
  ];
  json.accessors = [
    { bufferView: 0, componentType: 5126, count: nV, type: "VEC3", min, max },
    { bufferView: 1, componentType: 5126, count: nV, type: "VEC3" },
    { bufferView: 2, componentType: 5123, count: idx16.length, type: "SCALAR" },
  ];
  json.buffers = [{ byteLength: newBin.length }];
  json.meshes = [{ name: "Beard_oval", primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }];
  const beardNode = json.nodes.find((n) => n.mesh !== undefined);
  beardNode.name = "Beard_oval";
  beardNode.mesh = 0;

  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + newBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLen, 8);
  const jChunk = Buffer.alloc(8);
  jChunk.writeUInt32LE(jsonBuf.length, 0); jChunk.writeUInt32LE(0x4e4f534a, 4);
  const bChunk = Buffer.alloc(8);
  bChunk.writeUInt32LE(newBin.length, 0); bChunk.writeUInt32LE(0x004e4942, 4);
  const outPath = join(ASSETS, `beard_${style}_fem.glb`);
  writeFileSync(outPath, Buffer.concat([header, jChunk, jsonBuf, bChunk, newBin]));
  console.log(`wrote beard_${style}_fem.glb (${nV} verts, ${idx16.length / 3} tris)`);
}

// ═══════════════════════════════════════════════════════════════════════════
// RUN 1: ALL 5 FEMALE-FITTED BEARDS
// ═══════════════════════════════════════════════════════════════════════════
console.log("--- Building Female-Fitted Beards ---");
const femHead = loadFemaleHead();
const beardTplBuf = readFileSync(join(ASSETS, "beard_stubble.glb"));
const origFemBeard = loadOriginalBeardForFemale(femHead.headJoint);

writeFemaleBeardGlb("long", conformBeardToFemale(origFemBeard, femHead, {
  targetOut: 0.013, keepExcess: 0.55, minFrontClear: 0.0034, tuckEdge: -0.0005,
}), femHead.headJoint, beardTplBuf);

writeFemaleBeardGlb("beard", conformBeardToFemale(origFemBeard, femHead, {
  targetOut: 0.0046, keepExcess: 0.12, minFrontClear: 0.0032, tuckEdge: -0.0005,
}), femHead.headJoint, beardTplBuf);

writeFemaleBeardGlb("stubble", conformBeardToFemale(origFemBeard, femHead, {
  targetOut: 0.0026, keepExcess: 0.06, minFrontClear: 0.0022, tuckEdge: -0.0003,
}), femHead.headJoint, beardTplBuf);

{
  const gBase = conformBeardToFemale(origFemBeard, femHead, {
    targetOut: 0.0048, keepExcess: 0.18, minFrontClear: 0.0032, tuckEdge: -0.0005,
  });
  const gClip = clipBeardMesh(gBase, (x, y, z) => {
    const ax = Math.abs(x);
    const maxX = 0.032 - 0.004 * sstep(1.595, 1.615, y);
    return Math.max(ax - maxX, 0.072 - z);
  });
  for (let i = 0; i < gClip.pos.length / 3; i++) {
    if (!gClip.clip[i]) continue;
    const h = nearestOnHead(femHead, gClip.pos[i * 3], gClip.pos[i * 3 + 1], gClip.pos[i * 3 + 2]);
    const d = -0.0004 - h.sd;
    gClip.pos[i * 3] += h.nx * d; gClip.pos[i * 3 + 1] += h.ny * d; gClip.pos[i * 3 + 2] += h.nz * d;
  }
  writeFemaleBeardGlb("goatee", gClip, femHead.headJoint, beardTplBuf);
}

{
  const sBase = conformBeardToFemale(origFemBeard, femHead, {
    targetOut: 0.0040, keepExcess: 0.12, minFrontClear: 0.0032, tuckEdge: -0.0005,
  });
  const sClip = clipBeardMesh(sBase, (x, y, z) => {
    const ax = Math.abs(x);
    const yBot = 1.598 - 0.006 * sstep(0.012, 0.032, ax);
    return Math.max(yBot - y, ax - 0.032, 0.088 - z);
  });
  for (let i = 0; i < sClip.pos.length / 3; i++) {
    if (!sClip.clip[i]) continue;
    const h = nearestOnHead(femHead, sClip.pos[i * 3], sClip.pos[i * 3 + 1], sClip.pos[i * 3 + 2]);
    const d = -0.0004 - h.sd;
    sClip.pos[i * 3] += h.nx * d; sClip.pos[i * 3 + 1] += h.ny * d; sClip.pos[i * 3 + 2] += h.nz * d;
  }
  writeFemaleBeardGlb("mustache", sClip, femHead.headJoint, beardTplBuf);
}

// ═══════════════════════════════════════════════════════════════════════════
// RUN 1.5: CALIBRATE FEMALE Socket_HeadTop TO MATCH MALE HAT CLEARANCE
// ═══════════════════════════════════════════════════════════════════════════
// Male Head_oval (y>1.66) sits at Z[-0.0740..0.1215] (center +0.0238, depth 0.1955).
// Female Head_oval (y>1.66) sits at Z[-0.0839..0.1183] (center +0.0172, depth 0.2022) —
// 6.6mm further back and 6.7mm deeper. Adjusting female Socket_HeadTop matches the male
// cap/beanie/headband back clearance (~12–14mm on caps/beanies, ~6mm on headband) while
// keeping the front brim & forehead alignment identical to male.
{
  const femPath = join(ASSETS, "superhero_female.glb");
  const femRawBuf = readFileSync(femPath);
  const femG = readGlb(femRawBuf);
  const sockNode = femG.json.nodes.find((n) => n.name === "Socket_HeadTop");
  if (sockNode) {
    sockNode.translation = [0, 0.21355, 0.00800];
    sockNode.scale = [0.808, 0.8056, 0.816];
    let jsonBuf = Buffer.from(JSON.stringify(femG.json), "utf8");
    while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
    const binPad = (4 - (femG.bin.length % 4)) % 4;
    const binBuf = binPad ? Buffer.concat([femG.bin, Buffer.alloc(binPad, 0)]) : femG.bin;
    const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLen, 8);
    const jChunk = Buffer.alloc(8);
    jChunk.writeUInt32LE(jsonBuf.length, 0); jChunk.writeUInt32LE(0x4e4f534a, 4);
    const bChunk = Buffer.alloc(8);
    bChunk.writeUInt32LE(binBuf.length, 0); bChunk.writeUInt32LE(0x004e4942, 4);
    writeFileSync(femPath, Buffer.concat([header, jChunk, jsonBuf, bChunk, binBuf]));
    console.log("updated superhero_female.glb Socket_HeadTop to match male hat clearance");
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// RUN 2: ALL FEMALE-FITTED HAIRSTYLES WITH ZERO HAT-HAIR GAP & ZERO POKE-THROUGH
// ═══════════════════════════════════════════════════════════════════════════
console.log("--- Building Female-Fitted Hair & Under-Hat Scalp Caps ---");

/**
 * Extract a tight scalp hair shell directly from `superhero_female.glb`'s `Head_oval`
 * in Head-local space, offset +1.8mm outside the female skull so it fills the back of
 * caps/beanies with ZERO bald gap, stays strictly inside the cap/snapback strap, and
 * NEVER touches the forehead or eyebrow ridge.
 */
function buildFemaleScalpCap({ yBackTop, yFrontTop, yBackBot = 0.044, offset = 0.0018 }) {
  const [hx, hy, hz] = femHead.headJoint;
  const nV = femHead.pos.length / 3;
  const lPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    lPos[i * 3] = (femHead.pos[i * 3] - hx) + femHead.nrm[i * 3] * offset;
    lPos[i * 3 + 1] = (femHead.pos[i * 3 + 1] - hy) + femHead.nrm[i * 3 + 1] * offset;
    lPos[i * 3 + 2] = (femHead.pos[i * 3 + 2] - hz) + femHead.nrm[i * 3 + 2] * offset;
  }
  const inScalp = (x, y, z) => {
    const tZ = Math.max(0, Math.min(1, (z - -0.09) / 0.17));
    const yTop = yBackTop + (yFrontTop - yBackTop) * tZ;
    // Natural female temple-to-nape hairline: fills cleanly above the ear and temples up into the hat rim
    // while staying strictly above the eyebrows and forehead center.
    const yBot =
      yBackBot +
      (0.108 - yBackBot) * sstep(-0.028, 0.028, z) +
      0.018 * sstep(0.028, 0.068, z);
    // Cleanly exclude only the protruding female ear so the scalp right above the ear stays 100% solid
    if (Math.abs(x) > 0.074 && y < 0.115 && z > -0.036 && z < 0.020) return false;
    // Keep center forehead & eyebrows completely clean while filling the side temples up into the hat rim
    if (z > 0.068) return false;
    if (z > 0.048 && Math.abs(x) < 0.048) return false;
    return y >= yBot && y <= yTop;
  };
  const outPos = [], outNorm = [], outUv = [], outIdx = [];
  const vMap = new Map();
  const addV = (i) => {
    if (vMap.has(i)) return vMap.get(i);
    const id = outPos.length / 3;
    outPos.push(lPos[i * 3], lPos[i * 3 + 1], lPos[i * 3 + 2]);
    outNorm.push(femHead.nrm[i * 3], femHead.nrm[i * 3 + 1], femHead.nrm[i * 3 + 2]);
    outUv.push(femHead.uv[i * 2], femHead.uv[i * 2 + 1]);
    vMap.set(i, id);
    return id;
  };
  for (let t = 0; t < femHead.idx.length; t += 3) {
    const a = femHead.idx[t], b = femHead.idx[t + 1], c = femHead.idx[t + 2];
    const cx = (lPos[a * 3] + lPos[b * 3] + lPos[c * 3]) / 3;
    const cy = (lPos[a * 3 + 1] + lPos[b * 3 + 1] + lPos[c * 3 + 1]) / 3;
    const cz = (lPos[a * 3 + 2] + lPos[b * 3 + 2] + lPos[c * 3 + 2]) / 3;
    if (inScalp(cx, cy, cz)) {
      outIdx.push(addV(a), addV(b), addV(c));
    }
  }
  return {
    pos: new Float32Array(outPos),
    norm: new Float32Array(outNorm),
    uv: new Float32Array(outUv),
    idx: outIdx,
  };
}

function clipHairMeshFem(pos, norm, uv, indices, { yBack, yFront, rimBack = 0.105, rimFront = 0.120, tuckBand = 0.062, maxRadiusX = 0.077, maxRadiusZ = 0.095, zCenter = 0.002, stripFrontBrow = true, stripSideBuns = false }) {
  const cutYAtZ = (z) => {
    const t = Math.max(0, Math.min(1, (z - -0.09) / 0.18));
    return yBack + (yFront - yBack) * t;
  };
  const rimYAtZ = (z) => {
    const t = Math.max(0, Math.min(1, (z - -0.09) / 0.18));
    return rimBack + (rimFront - rimBack) * t;
  };
  const signedDist = (v) => v.y - cutYAtZ(v.z);
  const lerpVert = (a, b, t) => {
    const nx = a.nx + (b.nx - a.nx) * t, ny = a.ny + (b.ny - a.ny) * t, nz = a.nz + (b.nz - a.nz) * t;
    const nl = Math.hypot(nx, ny, nz) || 1;
    return {
      x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
      nx: nx / nl, ny: ny / nl, nz: nz / nl,
      u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t,
    };
  };
  const getVert = (i) => ({
    x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2],
    nx: norm ? norm[i * 3] : 0, ny: norm ? norm[i * 3 + 1] : 1, nz: norm ? norm[i * 3 + 2] : 0,
    u: uv ? uv[i * 2] : 0, v: uv ? uv[i * 2 + 1] : 0,
  });
  const [hx, hy, hz] = femHead.headJoint;
  // Only drop truly embedded center-brow spikes; never punch holes through outer face-framing strands
  const inBrowZone = (v) => {
    if (!stripFrontBrow) return false;
    if (Math.abs(v.x) >= 0.038 || v.y <= 0.078 || v.y >= 0.126 || v.z <= 0.074) return false;
    const h = nearestOnHead(femHead, v.x + hx, v.y + hy, v.z + hz);
    return h.sd < 0.0012;
  };
  // Strip high lateral twin-bun protrusions (hair_ponytail) that would otherwise leave sliced fins sticking out of hats
  const inSideBun = (v) => stripSideBuns && Math.abs(v.x) > 0.084 && v.y > 0.086 && v.z < 0.015;

  const outVerts = [], outIdx = [];
  const vMap = new Map();
  const addVert = (v) => {
    const key = `${Math.round(v.x * 20000)},${Math.round(v.y * 20000)},${Math.round(v.z * 20000)}`;
    const ex = vMap.get(key);
    if (ex !== undefined) return ex;
    const idx = outVerts.length;
    outVerts.push(v);
    vMap.set(key, idx);
    return idx;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [getVert(indices[t]), getVert(indices[t + 1]), getVert(indices[t + 2])];
    if (inBrowZone(tri[0]) || inBrowZone(tri[1]) || inBrowZone(tri[2])) continue;
    if (inSideBun(tri[0]) || inSideBun(tri[1]) || inSideBun(tri[2])) continue;
    const d = tri.map(signedDist);
    if (d[0] > 1e-6 && d[1] > 1e-6 && d[2] > 1e-6) continue;
    const poly = [];
    for (let i = 0; i < 3; i++) {
      const a = tri[i], b = tri[(i + 1) % 3], da = d[i], db = d[(i + 1) % 3];
      if (da <= 0 && db <= 0) poly.push(b);
      else if (da <= 0 && db > 0) poly.push(lerpVert(a, b, da / (da - db)));
      else if (da > 0 && db <= 0) { poly.push(lerpVert(a, b, da / (da - db))); poly.push(b); }
    }
    if (poly.length < 3) continue;
    for (let k = 1; k < poly.length - 1; k++) {
      const i0 = addVert(poly[0]), i1 = addVert(poly[k]), i2 = addVert(poly[k + 1]);
      if (i0 !== i1 && i1 !== i2 && i0 !== i2) outIdx.push(i0, i1, i2);
    }
  }
  if (outIdx.length === 0) {
    outVerts.push({ x: 0, y: 0.04, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 }, { x: 0.001, y: 0.04, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 }, { x: 0, y: 0.041, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 });
    outIdx.push(0, 1, 2);
  } else {
    for (const v of outVerts) {
      const yCut = cutYAtZ(v.z);
      const yRim = rimYAtZ(v.z);
      const distBelow = yCut - v.y;
      // Smoothly taper hair inward into the hat's inner crown, reaching 100% containment right at the hat rim
      if (distBelow < tuckBand || v.y >= yRim - 0.022) {
        const k = Math.max(0, Math.min(1, 1 - distBelow / tuckBand));
        const smooth = k * k * (3 - 2 * k);
        const fullClamp = sstep(yRim - 0.022, yRim - 0.002, v.y);
        const blend = Math.max(smooth, fullClamp);
        const dx = v.x, dz = v.z - zCenter;
        const crownShrink = 1 - 0.06 * sstep(yRim, yCut, v.y);
        const rx = maxRadiusX * crownShrink;
        const rz = maxRadiusZ * crownShrink;
        const rNorm = Math.hypot(dx / rx, dz / rz);
        if (rNorm > 1.0 && blend > 1e-4) {
          const scale = (1.0 + (rNorm - 1.0) * (1.0 - blend)) / rNorm;
          v.x = dx * scale;
          v.z = zCenter + dz * scale;
        }
      }
      // Smooth back-rim clearance so nothing pokes out behind the cap/beanie rim or snapback keyhole
      if (v.y > yRim - 0.016 && v.z < -0.094) {
        const bBlend = sstep(yRim - 0.016, yRim - 0.001, v.y);
        v.z = v.z + (-0.094 - v.z) * bBlend;
      }
      // Never let tucked hair collapse inside the female skull/temples/cheeks
      if (v.y > 0.035 && v.y < 0.145 && v.z > -0.088) {
        const h = nearestOnHead(femHead, v.x + hx, v.y + hy, v.z + hz);
        if (h.sd < 0.0016 && h.dist < 0.022) {
          const push = 0.0018 - h.sd;
          v.x += h.nx * push;
          v.y += h.ny * push;
          v.z += h.nz * push;
        }
      }
    }
  }
  const n = outVerts.length;
  const outPos = new Float32Array(n * 3), outNorm = new Float32Array(n * 3), outUv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = outVerts[i];
    outPos[i * 3] = v.x; outPos[i * 3 + 1] = v.y; outPos[i * 3 + 2] = v.z;
    outNorm[i * 3] = v.nx; outNorm[i * 3 + 1] = v.ny; outNorm[i * 3 + 2] = v.nz;
    outUv[i * 2] = v.u; outUv[i * 2 + 1] = v.v;
  }
  return { pos: outPos, norm: outNorm, uv: outUv, idx: outIdx };
}

function mergeHairGeo(a, b) {
  const nA = a.pos.length / 3, nB = b.pos.length / 3;
  const pos = new Float32Array((nA + nB) * 3); pos.set(a.pos, 0); pos.set(b.pos, nA * 3);
  const norm = new Float32Array((nA + nB) * 3); norm.set(a.norm, 0); norm.set(b.norm, nA * 3);
  const uv = new Float32Array((nA + nB) * 2); uv.set(a.uv, 0); uv.set(b.uv, nA * 2);
  const idx = new Array(a.idx.length + b.idx.length);
  for (let i = 0; i < a.idx.length; i++) idx[i] = a.idx[i];
  for (let i = 0; i < b.idx.length; i++) idx[a.idx.length + i] = b.idx[i] + nA;
  return { pos, norm, uv, idx };
}

/**
 * Push any back/top hair vertices buried inside the female cranium cleanly outside,
 * AND strip any stray interior bangs/forehead triangles that graze the eyebrow skin
 * so zero blue triangles poke through the forehead.
 */
function clearFemaleSkull(pos, idx) {
  const out = new Float32Array(pos);
  const [hx, hy, hz] = femHead.headJoint;
  const nV = out.length / 3;
  for (let i = 0; i < nV; i++) {
    const lx = out[i * 3], ly = out[i * 3 + 1], lz = out[i * 3 + 2];
    const wx = lx + hx, wy = ly + hy, wz = lz + hz;
    if (wy >= hy + 0.03 && wz <= hz + 0.04) {
      const h = nearestOnHead(femHead, wx, wy, wz);
      if (h.sd < 0.0020 && h.dist < 0.025) {
        const push = 0.0022 - h.sd;
        out[i * 3] += h.nx * push;
        out[i * 3 + 1] += h.ny * push;
        out[i * 3 + 2] += h.nz * push;
      }
    }
  }
  // Remove only stray hair triangles genuinely embedded inside the center brow/eyebrow skin
  const cleanIdx = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    let bad = false;
    for (const k of [a, b, c]) {
      const lx = out[k * 3], ly = out[k * 3 + 1], lz = out[k * 3 + 2];
      if (Math.abs(lx) < 0.038 && ly > 0.078 && ly < 0.126 && lz > 0.074) {
        const h = nearestOnHead(femHead, lx + hx, ly + hy, lz + hz);
        if (h.sd < 0.0012) { bad = true; break; }
      }
    }
    if (!bad) cleanIdx.push(a, b, c);
  }
  return { pos: out, idx: cleanIdx };
}

const FEM_SCALP_CAPPED = buildFemaleScalpCap({ yBackTop: 0.146, yFrontTop: 0.142, yBackBot: 0.044, offset: 0.0018 });
const FEM_SCALP_COVERED = buildFemaleScalpCap({ yBackTop: 0.148, yFrontTop: 0.150, yBackBot: 0.044, offset: 0.0018 });

const HAIR_STYLES = [
  "hair_buzz", "hair_short_crop", "hair_fade", "hair_curls",
  "hair_afro", "hair_long", "hair_ponytail", "hair_braids", "hair_under_hat",
];

function writeHairVariantsGlb(outPath, tplGlb, matIdx, variants) {
  const gltf = JSON.parse(JSON.stringify(tplGlb.json));
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let cursor = 0;
  const pushBytes = (bytes, target) => {
    const pad = (4 - (cursor % 4)) % 4;
    if (pad > 0) { chunks.push(Buffer.alloc(pad, 0)); cursor += pad; }
    const off = cursor;
    chunks.push(bytes); cursor += bytes.length;
    const bv = { buffer: 0, byteOffset: off, byteLength: bytes.length };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  };

  const meshes = [];
  const keptNodes = [];
  const oldToNew = new Map();
  gltf.nodes.forEach((n, i) => {
    if (n.mesh === undefined) {
      oldToNew.set(i, keptNodes.length);
      keptNodes.push({ ...n });
    }
  });
  for (const n of keptNodes) {
    if (n.children) n.children = n.children.filter((c) => oldToNew.has(c)).map((c) => oldToNew.get(c));
  }
  const newHead = keptNodes.find((n) => n.name === "Head");
  newHead.children = newHead.children || [];

  for (const [name, geo] of Object.entries(variants)) {
    const vCount = geo.pos.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vCount; i++) {
      for (let c = 0; c < 3; c++) {
        const v = geo.pos[i * 3 + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
    const posBv = pushBytes(Buffer.from(geo.pos.buffer, geo.pos.byteOffset, geo.pos.byteLength), 34962);
    const posAcc = accessors.length;
    accessors.push({ bufferView: posBv, componentType: 5126, count: vCount, type: "VEC3", min, max });

    const normBv = pushBytes(Buffer.from(geo.norm.buffer, geo.norm.byteOffset, geo.norm.byteLength), 34962);
    const normAcc = accessors.length;
    accessors.push({ bufferView: normBv, componentType: 5126, count: vCount, type: "VEC3" });

    const uvBv = pushBytes(Buffer.from(geo.uv.buffer, geo.uv.byteOffset, geo.uv.byteLength), 34962);
    const uvAcc = accessors.length;
    accessors.push({ bufferView: uvBv, componentType: 5126, count: vCount, type: "VEC2" });

    const use32 = vCount > 65535;
    const idxTyped = use32 ? new Uint32Array(geo.idx) : new Uint16Array(geo.idx);
    let iMin = Infinity, iMax = -Infinity;
    for (const ix of geo.idx) { if (ix < iMin) iMin = ix; if (ix > iMax) iMax = ix; }
    const idxBv = pushBytes(Buffer.from(idxTyped.buffer, idxTyped.byteOffset, idxTyped.byteLength), 34963);
    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxBv, componentType: use32 ? 5125 : 5123, count: geo.idx.length, type: "SCALAR", min: [iMin], max: [iMax] });

    const meshIdx = meshes.length;
    meshes.push({ name, primitives: [{ attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc }, indices: idxAcc, material: 0, mode: 4 }] });
    const nodeIdx = keptNodes.length;
    keptNodes.push({ name, mesh: meshIdx });
    newHead.children.push(nodeIdx);
  }

  gltf.nodes = keptNodes;
  gltf.meshes = meshes;
  gltf.accessors = accessors;
  gltf.bufferViews = bufferViews;
  gltf.materials = [gltf.materials[matIdx] || { name: "hair", pbrMetallicRoughness: { baseColorFactor: [0.91, 0.91, 0.91, 1], roughnessFactor: 0.65, metallicFactor: 0 } }];
  delete gltf.images; delete gltf.textures; delete gltf.samplers;
  if (gltf.materials[0].pbrMetallicRoughness) delete gltf.materials[0].pbrMetallicRoughness.baseColorTexture;
  delete gltf.materials[0].normalTexture;
  gltf.scenes[0].nodes = (gltf.scenes[0].nodes || []).filter((ni) => oldToNew.has(ni)).map((ni) => oldToNew.get(ni));
  if (gltf.scenes[0].extras?.sdAvatar) {
    gltf.scenes[0].extras.sdAvatar.part = `${gltf.scenes[0].extras.sdAvatar.part}_fem`;
  }

  const bin = Buffer.concat(chunks);
  gltf.buffers = [{ byteLength: bin.length }];
  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binBuf = binPad ? Buffer.concat([bin, Buffer.alloc(binPad, 0)]) : bin;
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLen, 8);
  const jChunk = Buffer.alloc(8);
  jChunk.writeUInt32LE(jsonBuf.length, 0); jChunk.writeUInt32LE(0x4e4f534a, 4);
  const bChunk = Buffer.alloc(8);
  bChunk.writeUInt32LE(binBuf.length, 0); bChunk.writeUInt32LE(0x004e4942, 4);
  writeFileSync(outPath, Buffer.concat([header, jChunk, jsonBuf, bChunk, binBuf]));
  console.log(`wrote ${outPath.split("/").pop()} (${(totalLen / 1024).toFixed(1)} KB)`);
}

for (const style of HAIR_STYLES) {
  const srcGlb = readGlb(readFileSync(join(ASSETS, `${style}.glb`)));
  const hairNode = srcGlb.json.nodes.find((n) => n.name === "Hair");
  if (!hairNode) continue;
  const prim = srcGlb.json.meshes[hairNode.mesh].primitives[0];
  const rawPos = accessor(srcGlb.json, srcGlb.bin, prim.attributes.POSITION);
  const rawNorm = prim.attributes.NORMAL !== undefined ? accessor(srcGlb.json, srcGlb.bin, prim.attributes.NORMAL) : null;
  const rawUv = prim.attributes.TEXCOORD_0 !== undefined ? accessor(srcGlb.json, srcGlb.bin, prim.attributes.TEXCOORD_0) : null;
  const rawIdx = Array.from(accessor(srcGlb.json, srcGlb.bin, prim.indices));

  const cleaned = clearFemaleSkull(rawPos, rawIdx);
  const fittedPos = cleaned.pos;
  const fittedIdx = cleaned.idx;
  const fittedNorm = rawNorm || computeNormals(fittedPos, fittedIdx);
  const fittedUv = rawUv || new Float32Array((fittedPos.length / 3) * 2);

  const isBuzz = style === "hair_buzz" || style === "hair_under_hat";
  const variants = {
    Hair: { pos: fittedPos, norm: fittedNorm, uv: fittedUv, idx: fittedIdx },
  };

  if (isBuzz) {
    variants.Hair_capped = FEM_SCALP_CAPPED;
    variants.Hair_covered = FEM_SCALP_COVERED;
    variants.Hair_helmet = clipHairMeshFem(fittedPos, fittedNorm, fittedUv, fittedIdx, { yBack: 0.036, yFront: 0.036, tuckBand: 0.020, maxRadiusX: 0.075, maxRadiusZ: 0.088 });
  } else {
    // Flow smoothly up inside the hat crown, reaching full containment right at the hat rim
    const stripSideBuns = style === "hair_ponytail";
    const cappedStyle = clipHairMeshFem(fittedPos, fittedNorm, fittedUv, fittedIdx, { yBack: 0.146, yFront: 0.142, rimBack: 0.104, rimFront: 0.114, tuckBand: 0.062, maxRadiusX: 0.082, maxRadiusZ: 0.096, zCenter: 0.002, stripSideBuns });
    const coveredStyle = clipHairMeshFem(fittedPos, fittedNorm, fittedUv, fittedIdx, { yBack: 0.148, yFront: 0.152, rimBack: 0.115, rimFront: 0.133, tuckBand: 0.065, maxRadiusX: 0.076, maxRadiusZ: 0.093, zCenter: 0.002, stripSideBuns });
    const helmetStyle = clipHairMeshFem(fittedPos, fittedNorm, fittedUv, fittedIdx, { yBack: 0.036, yFront: 0.036, rimBack: 0.030, rimFront: 0.030, tuckBand: 0.020, maxRadiusX: 0.076, maxRadiusZ: 0.088, zCenter: 0.000 });
    variants.Hair_capped = mergeHairGeo(FEM_SCALP_CAPPED, cappedStyle);
    variants.Hair_covered = mergeHairGeo(FEM_SCALP_COVERED, coveredStyle);
    variants.Hair_helmet = helmetStyle;
  }

  writeHairVariantsGlb(join(ASSETS, `${style}_fem.glb`), srcGlb, prim.material ?? 0, variants);
}
