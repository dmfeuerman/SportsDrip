#!/usr/bin/env node
/**
 * Generates all hero-rig facial hair GLBs starting from the original asset-pack
 * beard (`scripts/avatar/art/universal_base_characters/hairstyles/Hair_Beard.gltf`):
 *
 *  - `beard_long.glb`     ("Long")     : exact original asset-pack beard on superhero_male
 *  - `beard_beard.glb`    ("Short")    : duplicate of original, trimmed closer & shorter to jawline
 *  - `beard_stubble.glb`  ("Stubble")  : duplicate of original, compressed tight to face skin
 *  - `beard_goatee.glb`   ("Goatee")   : duplicate of original, clipped to mouth/chin goatee region
 *  - `beard_mustache.glb` ("Mustache") : duplicate of original, clipped to upper-lip mustache region
 *
 *   node scripts/avatar/hero_facial_hair.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");
const UBC_HAIR = join(here, "art", "universal_base_characters", "hairstyles");

// Exact scale & Head alignment from _avatar_lookdev/hero_rig/build_base.py
const HERO_SCALE = 0.9742025525755154;

const sstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function loadHead() {
  const hero = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
  const m = hero.json.meshes.find((x) => x.name === "Head_oval");
  const prim = m.primitives[0];
  return {
    pos: accessor(hero.json, hero.bin, prim.attributes.POSITION),
    nrm: accessor(hero.json, hero.bin, prim.attributes.NORMAL),
    headJoint: hero.json.scenes[0].extras.sdAvatar.joints.Head,
  };
}

function loadOriginalAssetBeard(appHead) {
  const json = JSON.parse(readFileSync(join(UBC_HAIR, "Hair_Beard.gltf"), "utf8"));
  const bin = readFileSync(join(UBC_HAIR, json.buffers[0].uri));

  // Compute raw Head joint world position in Hair_Beard.gltf
  const nodes = json.nodes;
  const parent = new Map();
  nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const qMul = (q, v) => {
    const [qx, qy, qz, qw] = q, [vx, vy, vz] = v;
    const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
    return [
      vx + qw * tx + (qy * tz - qz * ty),
      vy + qw * ty + (qz * tx - qx * tz),
      vz + qw * tz + (qx * ty - qy * tx),
    ];
  };
  const qComp = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const chain = [];
  let cur = nodes.findIndex((n) => n.name === "Head");
  while (cur !== undefined) {
    chain.push(cur);
    cur = parent.get(cur);
  }
  chain.reverse();
  let rawHead = [0, 0, 0];
  let rot = [0, 0, 0, 1];
  for (const ni of chain) {
    const n = nodes[ni];
    const t = n.translation || [0, 0, 0];
    const tr = qMul(rot, t);
    rawHead = [rawHead[0] + tr[0], rawHead[1] + tr[1], rawHead[2] + tr[2]];
    if (n.rotation) rot = qComp(rot, n.rotation);
  }

  const prim = json.meshes[0].primitives[0];
  const rawPos = accessor(json, bin, prim.attributes.POSITION);
  const rawNrm = accessor(json, bin, prim.attributes.NORMAL);
  const rawIdx = accessor(json, bin, prim.indices);

  // Transform original asset-pack beard into superhero_male world space
  const pos = new Float32Array(rawPos.length);
  for (let i = 0; i < rawPos.length; i += 3) {
    pos[i] = (rawPos[i] - rawHead[0]) * HERO_SCALE + appHead[0];
    pos[i + 1] = (rawPos[i + 1] - rawHead[1]) * HERO_SCALE + appHead[1];
    pos[i + 2] = (rawPos[i + 2] - rawHead[2]) * HERO_SCALE + appHead[2];
  }
  return {
    pos,
    nrm: new Float32Array(rawNrm),
    idx: new Uint32Array(rawIdx),
  };
}

function cloneMesh(m) {
  return {
    pos: new Float32Array(m.pos),
    nrm: new Float32Array(m.nrm),
    idx: new Uint32Array(m.idx),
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
  return { hx, hy, hz, nx, ny, nz, sd };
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

/** Clip a mesh to f(x, y, z) <= 0 with exact edge interpolation. */
function clipMesh(mesh, fFn) {
  const nV = mesh.pos.length / 3;
  const fVals = new Float32Array(nV);
  for (let i = 0; i < nV; i++) {
    fVals[i] = fFn(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
  }
  const outPos = [];
  const outNrm = [];
  const outClip = [];
  const outIdx = [];
  const vMap = new Map();
  const eMap = new Map();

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
    nrm: new Float32Array(outNrm),
    clip: new Uint8Array(outClip),
    idx: new Uint32Array(outIdx),
  };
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

/** Write a hero-rig facialHair GLB in Head-local space using beard_stubble.glb's skeleton template. */
function writeFacialHairGlb(style, worldMesh, headOrigin, tplBuf, recomputeNrm = true) {
  const { json } = readGlb(tplBuf);
  const nV = worldMesh.pos.length / 3;
  const localPos = new Float32Array(nV * 3);
  for (let i = 0; i < nV; i++) {
    localPos[i * 3] = worldMesh.pos[i * 3] - headOrigin[0];
    localPos[i * 3 + 1] = worldMesh.pos[i * 3 + 1] - headOrigin[1];
    localPos[i * 3 + 2] = worldMesh.pos[i * 3 + 2] - headOrigin[2];
  }
  const nrm = recomputeNrm ? computeNormals(localPos, worldMesh.idx) : worldMesh.nrm;
  const idx16 = new Uint16Array(worldMesh.idx.length);
  for (let i = 0; i < worldMesh.idx.length; i++) idx16[i] = worldMesh.idx[i];

  json.scenes[0].extras.sdAvatar = {
    rig: "sd_rig_hero",
    version: 1,
    kind: "facialHair",
    part: `beard_${style}`,
    style,
  };
  json.materials = [
    {
      name: style === "stubble" ? "stubble" : "beard",
      pbrMetallicRoughness: {
        baseColorFactor: [0.91, 0.91, 0.91, 1.0],
        roughnessFactor: 0.72,
        metallicFactor: 0.0,
      },
    },
  ];

  const pad4 = (b) => {
    const rem = b.length % 4;
    return rem ? Buffer.concat([b, Buffer.alloc(4 - rem)]) : b;
  };
  const posBuf = Buffer.from(localPos.buffer, localPos.byteOffset, localPos.byteLength);
  const nrmBuf = Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength);
  const idxBuf = Buffer.from(idx16.buffer, idx16.byteOffset, idx16.byteLength);
  const b0 = pad4(posBuf);
  const b1 = pad4(nrmBuf);
  const b2 = pad4(idxBuf);
  const newBin = Buffer.concat([b0, b1, b2]);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < localPos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], localPos[i + k]);
      max[k] = Math.max(max[k], localPos[i + k]);
    }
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
  json.meshes = [
    {
      name: "Beard_oval",
      primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }],
    },
  ];
  const beardNode = json.nodes.find((n) => n.mesh !== undefined);
  beardNode.name = "Beard_oval";
  beardNode.mesh = 0;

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
  const outPath = join(ASSETS, `beard_${style}.glb`);
  writeFileSync(outPath, out);
  console.log(
    `wrote ${outPath} (${(out.length / 1024).toFixed(1)} KB, ${nV} verts, ${idx16.length / 3} tris)`
  );
}

/**
 * Derive a closer-fitting beard from a duplicate of the original asset-pack beard.
 * Preserves the exact sculpted silhouette & topology while pulling excess volume
 * closer to Head_oval and keeping every front-facing vertex outside the skin.
 */
function conformFromOriginal(baseMesh, head, { targetOut, keepExcess, minFrontClear, tuckEdge }) {
  const m = cloneMesh(baseMesh);
  const nV = m.pos.length / 3;
  const isB = findBoundaryVerts(nV, m.idx);

  for (let i = 0; i < nV; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    const h = nearestOnHead(head, x, y, z);
    const dotN = m.nrm[i * 3] * h.nx + m.nrm[i * 3 + 1] * h.ny + m.nrm[i * 3 + 2] * h.nz;

    let newSd = h.sd;
    if (isB[i] && tuckEdge !== null) {
      // Tuck outer perimeter flush/slightly into face skin so edges always touch.
      newSd = Math.min(h.sd, tuckEdge);
    } else if (h.sd > targetOut) {
      newSd = targetOut + (h.sd - targetOut) * keepExcess;
    }

    // Never let front-facing beard surface sink into the skin (prevents chin holes).
    if (!isB[i] && dotN > 0.2 && newSd < minFrontClear) {
      newSd = minFrontClear;
    }

    const delta = newSd - h.sd;
    if (Math.abs(delta) > 1e-6) {
      m.pos[i * 3] = x + h.nx * delta;
      m.pos[i * 3 + 1] = y + h.ny * delta;
      m.pos[i * 3 + 2] = z + h.nz * delta;
    }
  }
  return m;
}

/* ── run ─────────────────────────────────────────────────────────────────── */

const head = loadHead();
const tplBuf = readFileSync(join(ASSETS, "beard_stubble.glb"));
const origBeard = loadOriginalAssetBeard(head.headJoint);

// 1. "Long" (beard_long.glb): exact original asset-pack beard (nudge only the 12 buried front chin verts)
const longMesh = conformFromOriginal(origBeard, head, {
  targetOut: 1.0, // untouched outer volume
  keepExcess: 1.0,
  minFrontClear: 0.0012,
  tuckEdge: null,
});
writeFacialHairGlb("long", longMesh, head.headJoint, tplBuf, false);

// 2. "Short" (beard_beard.glb): duplicate of original, trimmed shorter & snug to face/jaw
const shortMesh = conformFromOriginal(origBeard, head, {
  targetOut: 0.0036,
  keepExcess: 0.12,
  minFrontClear: 0.0018,
  tuckEdge: -0.0004,
});
writeFacialHairGlb("beard", shortMesh, head.headJoint, tplBuf, true);

// 3. "Stubble" (beard_stubble.glb): duplicate of original, compressed tight onto face skin
const stubbleMesh = conformFromOriginal(origBeard, head, {
  targetOut: 0.0018,
  keepExcess: 0.04,
  minFrontClear: 0.0012,
  tuckEdge: -0.0003,
});
writeFacialHairGlb("stubble", stubbleMesh, head.headJoint, tplBuf, true);

// 4. "Goatee" (beard_goatee.glb): duplicate of original, clipped to mouth + chin region
const goateeBase = conformFromOriginal(origBeard, head, {
  targetOut: 0.0042,
  keepExcess: 0.20,
  minFrontClear: 0.0018,
  tuckEdge: -0.0004,
});
const goateeClip = clipMesh(goateeBase, (x, y, z) => {
  const ax = Math.abs(x);
  // Slightly wider at chin/mouth (0.036), tapering cleanly above lips
  const maxX = 0.036 - 0.004 * sstep(1.595, 1.615, y);
  return Math.max(ax - maxX, 0.072 - z);
});
for (let i = 0; i < goateeClip.pos.length / 3; i++) {
  if (!goateeClip.clip[i]) continue;
  const x = goateeClip.pos[i * 3], y = goateeClip.pos[i * 3 + 1], z = goateeClip.pos[i * 3 + 2];
  const h = nearestOnHead(head, x, y, z);
  const delta = -0.0004 - h.sd;
  goateeClip.pos[i * 3] = x + h.nx * delta;
  goateeClip.pos[i * 3 + 1] = y + h.ny * delta;
  goateeClip.pos[i * 3 + 2] = z + h.nz * delta;
}
writeFacialHairGlb("goatee", goateeClip, head.headJoint, tplBuf, true);

// 5. "Mustache" (beard_mustache.glb): duplicate of original, clipped to upper-lip mustache region
const stacheBase = conformFromOriginal(origBeard, head, {
  targetOut: 0.0032,
  keepExcess: 0.15,
  minFrontClear: 0.0018,
  tuckEdge: -0.0004,
});
const stacheClip = clipMesh(stacheBase, (x, y, z) => {
  const ax = Math.abs(x);
  const yBot = 1.5955 - 0.0065 * sstep(0.014, 0.034, ax);
  return Math.max(yBot - y, ax - 0.036, 0.088 - z);
});
for (let i = 0; i < stacheClip.pos.length / 3; i++) {
  if (!stacheClip.clip[i]) continue;
  const x = stacheClip.pos[i * 3], y = stacheClip.pos[i * 3 + 1], z = stacheClip.pos[i * 3 + 2];
  const h = nearestOnHead(head, x, y, z);
  const delta = -0.0004 - h.sd;
  stacheClip.pos[i * 3] = x + h.nx * delta;
  stacheClip.pos[i * 3 + 1] = y + h.ny * delta;
  stacheClip.pos[i * 3 + 2] = z + h.nz * delta;
}
writeFacialHairGlb("mustache", stacheClip, head.headJoint, tplBuf, true);
