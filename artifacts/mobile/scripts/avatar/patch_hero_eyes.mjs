import fs from "node:fs";
import path from "node:path";

const ROOT = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip";
const GLB_PATH = path.join(ROOT, "artifacts/mobile/assets/avatar/superhero_male.glb");
const IRIS_TEX_PATH = path.join(ROOT, "_avatar_lookdev/T_Iris_Neutral.png");

function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error("Not a valid GLB file");
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error("Missing JSON chunk");
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const binOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binOff);
  const binType = buf.readUInt32LE(binOff + 4);
  if (binType !== 0x004e4942) throw new Error("Missing BIN chunk");
  const bin = Buffer.from(buf.subarray(binOff + 8, binOff + 8 + binLen));
  return { gltf, bin };
}

function writeGlb(filePath, gltf, bin) {
  const jsonRaw = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuf = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);

  const binPad = (4 - (bin.length % 4)) % 4;
  const binBuf = Buffer.concat([bin, Buffer.alloc(binPad, 0x00)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4);

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binBuf.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4);

  const out = Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]);
  fs.writeFileSync(filePath, out);
  return out.length;
}

const COMP_SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const compSize = COMP_SIZE[acc.componentType];
  const nComp = TYPE_COUNT[acc.type];
  const stride = bv.byteStride || compSize * nComp;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float32Array(acc.count * nComp);

  for (let i = 0; i < acc.count; i++) {
    const off = base + i * stride;
    for (let c = 0; c < nComp; c++) {
      const p = off + c * compSize;
      let v = 0;
      switch (acc.componentType) {
        case 5126: v = bin.readFloatLE(p); break;
        case 5123: v = bin.readUInt16LE(p); break;
        case 5125: v = bin.readUInt32LE(p); break;
        case 5122: v = bin.readInt16LE(p); break;
        case 5121: v = bin.readUInt8(p); break;
        case 5120: v = bin.readInt8(p); break;
        default: throw new Error(`Unsupported componentType ${acc.componentType}`);
      }
      if (acc.normalized) {
        if (acc.componentType === 5121) v /= 255;
        else if (acc.componentType === 5123) v /= 65535;
        else if (acc.componentType === 5120) v = Math.max(v / 127, -1);
        else if (acc.componentType === 5122) v = Math.max(v / 32767, -1);
      }
      out[i * nComp + c] = v;
    }
  }
  return { acc, data: out, nComp };
}

const { gltf, bin: origBin } = readGlb(GLB_PATH);

// Check if already split (idempotency guard)
const existingIrisNode = gltf.nodes.find((n) => n.name === "Iris");
const existingPupilsNode = gltf.nodes.find((n) => n.name === "Pupils");
if (existingIrisNode || existingPupilsNode) {
  console.log("superhero_male.glb already has Iris/Pupils nodes — aborting to avoid duplicate split.");
  process.exit(0);
}

const eyesNodeIdx = gltf.nodes.findIndex((n) => n.name === "Eyes");
if (eyesNodeIdx < 0) throw new Error("Eyes node not found");
const eyesNode = gltf.nodes[eyesNodeIdx];
const eyesMesh = gltf.meshes[eyesNode.mesh];
const prim = eyesMesh.primitives[0];

const pos = readAccessor(gltf, origBin, prim.attributes.POSITION);
const idx = readAccessor(gltf, origBin, prim.indices);
const uv = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, origBin, prim.attributes.TEXCOORD_0) : null;

// Split left (x > 0) and right (x <= 0) vertices to find eye sphere centers
const bounds = (pred) => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.acc.count; i++) {
    const x = pos.data[i * 3], y = pos.data[i * 3 + 1], z = pos.data[i * 3 + 2];
    if (!pred(x, y, z)) continue;
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
    if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
  }
  return [0.5 * (min[0] + max[0]), 0.5 * (min[1] + max[1]), 0.5 * (min[2] + max[2])];
};

const cL = bounds((x) => x > 0);
const cR = bounds((x) => x <= 0);

// Front direction in glTF Y-up space is +Z
const front = [0, 0, 1];
const scleraTris = [];
const irisTris = [];
const pupilTris = [];
let irisUvMin = Infinity, irisUvMax = -Infinity;

for (let t = 0; t < idx.acc.count; t += 3) {
  const i0 = idx.data[t], i1 = idx.data[t + 1], i2 = idx.data[t + 2];
  const cx = (pos.data[i0 * 3] + pos.data[i1 * 3] + pos.data[i2 * 3]) / 3;
  const cy = (pos.data[i0 * 3 + 1] + pos.data[i1 * 3 + 1] + pos.data[i2 * 3 + 1]) / 3;
  const cz = (pos.data[i0 * 3 + 2] + pos.data[i1 * 3 + 2] + pos.data[i2 * 3 + 2]) / 3;
  const c = cx > 0 ? cL : cR;
  const dx = cx - c[0], dy = cy - c[1], dz = cz - c[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dot = Math.max(-1, Math.min(1, (dx * front[0] + dy * front[1] + dz * front[2]) / len));
  const ang = (Math.acos(dot) * 180) / Math.PI;

  if (ang <= 9.0) {
    pupilTris.push(i0, i1, i2);
  } else if (ang <= 28.0) {
    irisTris.push(i0, i1, i2);
    if (uv) {
      for (const vi of [i0, i1, i2]) {
        const r = Math.hypot(uv.data[vi * 2] - 0.5, uv.data[vi * 2 + 1] - 0.5);
        if (r < irisUvMin) irisUvMin = r;
        if (r > irisUvMax) irisUvMax = r;
      }
    }
  } else {
    scleraTris.push(i0, i1, i2);
  }
}

console.log("Eye sphere centers (glTF Y-up):", { cL, cR });
console.log("Split triangle counts:", {
  sclera: scleraTris.length / 3,
  iris: irisTris.length / 3,
  pupil: pupilTris.length / 3,
  total: idx.acc.count / 3,
  irisUvRange: [Number(irisUvMin.toFixed(5)), Number(irisUvMax.toFixed(5))],
});

if (irisTris.length === 0 || pupilTris.length === 0 || scleraTris.length === 0) {
  throw new Error("Unexpected empty band when splitting Eyes — check front axis!");
}

// Helper to append padded bytes to BIN and create a bufferView
const binChunks = [origBin];
let binCursor = origBin.length;

function appendBufferView(bytes, target) {
  const pad = (4 - (binCursor % 4)) % 4;
  if (pad > 0) {
    binChunks.push(Buffer.alloc(pad, 0));
    binCursor += pad;
  }
  const byteOffset = binCursor;
  binChunks.push(bytes);
  binCursor += bytes.length;
  const bv = { buffer: 0, byteOffset, byteLength: bytes.length };
  if (target !== undefined) bv.target = target;
  const bvIdx = gltf.bufferViews.length;
  gltf.bufferViews.push(bv);
  return bvIdx;
}

function appendIndicesAccessor(indices) {
  const arr = new Uint16Array(indices);
  const bytes = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const bvIdx = appendBufferView(bytes, 34963); // ELEMENT_ARRAY_BUFFER
  let min = Infinity, max = -Infinity;
  for (const v of indices) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const accIdx = gltf.accessors.length;
  gltf.accessors.push({
    bufferView: bvIdx,
    componentType: 5123, // UNSIGNED_SHORT
    count: indices.length,
    type: "SCALAR",
    min: [min],
    max: [max],
  });
  return accIdx;
}

// 1. Embed T_Iris_Neutral.png into images + textures
const irisPng = fs.readFileSync(IRIS_TEX_PATH);
const irisImgBvIdx = appendBufferView(irisPng);
gltf.images = gltf.images || [];
const irisImgIdx = gltf.images.length;
gltf.images.push({
  name: "T_Iris_Neutral",
  mimeType: "image/png",
  bufferView: irisImgBvIdx,
});
gltf.textures = gltf.textures || [];
const irisTexIdx = gltf.textures.length;
gltf.textures.push({
  sampler: gltf.samplers && gltf.samplers.length > 0 ? 0 : undefined,
  source: irisImgIdx,
  name: "T_Iris_Neutral",
});

// 2. Update eye_white material (clean warm white sclera, no baked brown iris texture)
const eyeWhiteMatIdx = prim.material;
gltf.materials[eyeWhiteMatIdx] = {
  name: "eye_white",
  doubleSided: false,
  pbrMetallicRoughness: {
    baseColorFactor: [0.95, 0.94, 0.92, 1.0],
    metallicFactor: 0.0,
    roughnessFactor: 0.1,
  },
};

// 3. Add iris and pupil materials
const irisMatIdx = gltf.materials.length;
gltf.materials.push({
  name: "iris",
  doubleSided: false,
  pbrMetallicRoughness: {
    baseColorFactor: [1.0, 1.0, 1.0, 1.0],
    baseColorTexture: { index: irisTexIdx },
    metallicFactor: 0.0,
    roughnessFactor: 0.08,
  },
});

const pupilMatIdx = gltf.materials.length;
gltf.materials.push({
  name: "pupil",
  doubleSided: false,
  pbrMetallicRoughness: {
    baseColorFactor: [0.015, 0.015, 0.02, 1.0],
    metallicFactor: 0.0,
    roughnessFactor: 0.04,
  },
});

// 4. Append new index accessors
const scleraAccIdx = appendIndicesAccessor(scleraTris);
const irisAccIdx = appendIndicesAccessor(irisTris);
const pupilAccIdx = appendIndicesAccessor(pupilTris);

// 5. Update Eyes mesh to sclera only, and add Iris + Pupils meshes sharing the same vertex attributes
prim.indices = scleraAccIdx;
prim.material = eyeWhiteMatIdx;

const irisMeshIdx = gltf.meshes.length;
gltf.meshes.push({
  name: "Iris",
  primitives: [
    {
      attributes: { ...prim.attributes },
      indices: irisAccIdx,
      material: irisMatIdx,
      mode: prim.mode ?? 4,
    },
  ],
});

const pupilMeshIdx = gltf.meshes.length;
gltf.meshes.push({
  name: "Pupils",
  primitives: [
    {
      attributes: { ...prim.attributes },
      indices: pupilAccIdx,
      material: pupilMatIdx,
      mode: prim.mode ?? 4,
    },
  ],
});

// 6. Add Iris and Pupils skinned nodes under the same parent as Eyes
const parentNode = gltf.nodes.find((n) => Array.isArray(n.children) && n.children.includes(eyesNodeIdx));
if (!parentNode) throw new Error("Parent node of Eyes not found");

const irisNodeIdx = gltf.nodes.length;
gltf.nodes.push({
  name: "Iris",
  mesh: irisMeshIdx,
  skin: eyesNode.skin,
});

const pupilNodeIdx = gltf.nodes.length;
gltf.nodes.push({
  name: "Pupils",
  mesh: pupilMeshIdx,
  skin: eyesNode.skin,
});

parentNode.children.push(irisNodeIdx, pupilNodeIdx);

// 7. Update buffer byteLength and write GLB
const newBin = Buffer.concat(binChunks);
gltf.buffers[0].byteLength = newBin.length;
const outSize = writeGlb(GLB_PATH, gltf, newBin);
console.log(`Patched ${GLB_PATH} (${(outSize / 1024).toFixed(1)} KB)`);
