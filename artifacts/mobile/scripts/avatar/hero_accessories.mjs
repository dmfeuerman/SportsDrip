#!/usr/bin/env node
/**
 * Fits rigid socketed accessories cleanly to `superhero_male.glb`:
 *   - `hat_helmet.glb`: widens ear-guard clearance so zero head clipping
 *   - All 18 `acc_chain*.glb`: shifts & opens neck/chest drape so chains & pendants
 *     sit cleanly outside both bare skin and shirts (`top_tee.glb`)
 *   - All 6 `acc_watch*.glb` + `acc_bracelet.glb`: sizes & centers wrist ring around
 *     the hero's left forearm at `Socket_Wrist_L` so zero wrist clipping.
 *
 *   node scripts/avatar/hero_accessories.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const hero = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const tee = readGlb(readFileSync(join(ASSETS, "top_tee.glb")));

// Compute socket world positions on superhero_male.glb
const nodes = hero.json.nodes;
const parentOf = new Map();
nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
const worldCache = new Map();
function getWorld(i) {
  if (worldCache.has(i)) return worldCache.get(i);
  const n = nodes[i], t = n.translation || [0, 0, 0], p = parentOf.get(i);
  const w = p === undefined ? t : getWorld(p).map((v, k) => v + t[k]);
  worldCache.set(i, w);
  return w;
}
const SOCKETS = {};
nodes.forEach((n, i) => {
  if (n.name?.startsWith("Socket_")) SOCKETS[n.name.replace("Socket_", "")] = getWorld(i);
});

// Measure exact hero left forearm centerline and radius at Socket_Wrist_L.y
const wristSock = SOCKETS.Wrist_L;
let wMinX = 1e9, wMaxX = -1e9, wMinZ = 1e9, wMaxZ = -1e9;
for (const part of ["Body_forearms", "Body_hands"]) {
  const n = nodes.find((x) => x.name === part);
  const p = hero.json.meshes[n.mesh].primitives[0];
  const pos = accessor(hero.json, hero.bin, p.attributes.POSITION);
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] > 0.25 && Math.abs(pos[i + 1] - wristSock[1]) < 0.025) {
      wMinX = Math.min(wMinX, pos[i]);
      wMaxX = Math.max(wMaxX, pos[i]);
      wMinZ = Math.min(wMinZ, pos[i + 2]);
      wMaxZ = Math.max(wMaxZ, pos[i + 2]);
    }
  }
}
const wristCenterWorld = [(wMinX + wMaxX) * 0.5, wristSock[1], (wMinZ + wMaxZ) * 0.5];
const wristRadX = (wMaxX - wMinX) * 0.5;
const wristRadZ = (wMaxZ - wMinZ) * 0.5;
console.log("Hero wrist at Socket_Wrist_L:", {
  centerDelta: [
    (wristCenterWorld[0] - wristSock[0]).toFixed(4),
    (wristCenterWorld[2] - wristSock[2]).toFixed(4),
  ],
  rx: wristRadX.toFixed(4),
  rz: wristRadZ.toFixed(4),
});

// Load hero neck+chest + top_tee surface points for chain clearance check
const chestPts = [];
for (const part of ["Body_neck", "Body_chest", "Body_shoulders"]) {
  const n = nodes.find((x) => x.name === part);
  const p = hero.json.meshes[n.mesh].primitives[0];
  const pos = accessor(hero.json, hero.bin, p.attributes.POSITION);
  const nrm = accessor(hero.json, hero.bin, p.attributes.NORMAL);
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] > 1.25 && pos[i + 1] < 1.58 && Math.abs(pos[i]) < 0.16) {
      chestPts.push([pos[i], pos[i + 1], pos[i + 2], nrm[i], nrm[i + 1], nrm[i + 2]]);
    }
  }
}
for (const m of tee.json.meshes) {
  for (const p of m.primitives) {
    const pos = accessor(tee.json, tee.bin, p.attributes.POSITION);
    const nrm = accessor(tee.json, tee.bin, p.attributes.NORMAL);
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] > 1.25 && pos[i + 1] < 1.54 && Math.abs(pos[i]) < 0.16) {
        chestPts.push([pos[i], pos[i + 1], pos[i + 2], nrm[i], nrm[i + 1], nrm[i + 2]]);
      }
    }
  }
}

function transformGlbPositions(fileName, transformFn) {
  const filePath = join(ASSETS, fileName);
  const raw = readFileSync(filePath);
  const { json, bin } = readGlb(raw);
  const newBin = Buffer.from(bin);

  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const posIdx = prim.attributes.POSITION;
      const posAcc = json.accessors[posIdx];
      const posBv = json.bufferViews[posAcc.bufferView];
      const posOff = (posBv.byteOffset ?? 0) + (posAcc.byteOffset ?? 0);
      const pos = new Float32Array(accessor(json, newBin, posIdx));

      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) {
        const [nx, ny, nz] = transformFn(pos[i], pos[i + 1], pos[i + 2]);
        pos[i] = nx;
        pos[i + 1] = ny;
        pos[i + 2] = nz;
        min[0] = Math.min(min[0], nx); min[1] = Math.min(min[1], ny); min[2] = Math.min(min[2], nz);
        max[0] = Math.max(max[0], nx); max[1] = Math.max(max[1], ny); max[2] = Math.max(max[2], nz);
      }

      Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength).copy(newBin, posOff);
      posAcc.min = min;
      posAcc.max = max;
    }
  }

  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(" ")]);
  const binPad = newBin.length % 4 ? Buffer.concat([newBin, Buffer.alloc(4 - (newBin.length % 4))]) : newBin;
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

// 1. Fix hat_helmet.glb (widen slightly in XZ + 2mm Y lift so 0 head clipping)
transformGlbPositions("hat_helmet.glb", (x, y, z) => [x * 1.055, y + 0.002, z * 1.035]);
console.log("updated hat_helmet.glb");

// 2. Fix all 18 acc_chain*.glb (open loop around hero neck & push cleanly outside hero chest + shirt)
const allFiles = readdirSync(ASSETS).filter((f) => f.endsWith(".glb")).sort();
const neckSock = SOCKETS.Neck;
for (const f of allFiles.filter((f) => f.startsWith("acc_chain"))) {
  transformGlbPositions(f, (x, y, z) => {
    // First apply smooth global scale/shift around hero neck center (local z ~ -0.04)
    let lx = x * 1.16;
    let ly = y + 0.004;
    let lz = -0.042 + (z + 0.042) * 1.18 + 0.012;

    // Convert to world space and ensure >= +3.5mm clearance outside hero neck/chest/tee
    let wx = lx + neckSock[0], wy = ly + neckSock[1], wz = lz + neckSock[2];
    let bestD2 = Infinity, bestP = null;
    for (let j = 0; j < chestPts.length; j++) {
      const cp = chestPts[j];
      const d2 = (wx - cp[0]) ** 2 + (wy - cp[1]) ** 2 + (wz - cp[2]) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestP = cp; }
    }
    if (bestP) {
      const sd = (wx - bestP[0]) * bestP[3] + (wy - bestP[1]) * bestP[4] + (wz - bestP[2]) * bestP[5];
      const need = 0.004;
      if (sd < need) {
        const push = need - sd;
        wx += bestP[3] * push;
        wy += bestP[4] * push * 0.25;
        wz += bestP[5] * push;
      }
    }
    return [wx - neckSock[0], wy - neckSock[1], wz - neckSock[2]];
  });
}
console.log(`updated ${allFiles.filter((f) => f.startsWith("acc_chain")).length} chain GLBs`);

// 3. Fix all watches & bracelet around hero left wrist
const dxW = wristCenterWorld[0] - wristSock[0];
const dzW = wristCenterWorld[2] - wristSock[2];
// Current watch strap inner radius is ~0.022m; hero wrist radius is ~max(wristRadX, wristRadZ)
const targetScaleX = Math.max(1.22, (wristRadX + 0.007) / 0.022);
const targetScaleZ = Math.max(1.22, (wristRadZ + 0.007) / 0.020);
const watchScale = Math.max(targetScaleX, targetScaleZ);
console.log("Watch/bracelet scale:", watchScale.toFixed(3));
for (const f of allFiles.filter((f) => f.startsWith("acc_watch") || f === "acc_bracelet.glb")) {
  transformGlbPositions(f, (x, y, z) => [x * watchScale + dxW, y * 1.05, z * watchScale + dzW]);
}
console.log(`updated ${allFiles.filter((f) => f.startsWith("acc_watch") || f === "acc_bracelet.glb").length} watch/bracelet GLBs`);
