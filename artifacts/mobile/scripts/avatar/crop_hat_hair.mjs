import fs from "node:fs";
import path from "node:path";

const ROOT = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip";
const AVATAR_DIR = path.join(ROOT, "artifacts/mobile/assets/avatar");

const HAIR_FILES = [
  "hair_buzz.glb",
  "hair_short_crop.glb",
  "hair_fade.glb",
  "hair_curls.glb",
  "hair_afro.glb",
  "hair_long.glb",
  "hair_ponytail.glb",
  "hair_braids.glb",
];

function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  const binOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binOff);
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
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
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
      if (acc.componentType === 5126) v = bin.readFloatLE(p);
      else if (acc.componentType === 5123) v = bin.readUInt16LE(p);
      else if (acc.componentType === 5125) v = bin.readUInt32LE(p);
      else if (acc.componentType === 5122) v = bin.readInt16LE(p);
      else if (acc.componentType === 5121) v = bin.readUInt8(p);
      else if (acc.componentType === 5120) v = bin.readInt8(p);
      out[i * nComp + c] = v;
    }
  }
  return { acc, data: out, nComp };
}

/**
 * Exact Sutherland-Hodgman triangle clip against plane y <= yCut(z),
 * followed by a smooth radial tuck in the top `tuckBand` metres.
 */
function clipHairMesh(pos, norm, uv, indices, { yBack, yFront, tuckBand = 0.016, maxRadiusX = 0.083, maxRadiusZ = 0.093, zCenter = 0.0 }) {
  const cutYAtZ = (z) => {
    const t = Math.max(0, Math.min(1, (z - -0.06) / 0.14));
    return yBack + (yFront - yBack) * t;
  };
  const signedDist = (v) => v.y - cutYAtZ(v.z);

  const lerpVert = (a, b, t) => {
    const nx = a.nx + (b.nx - a.nx) * t;
    const ny = a.ny + (b.ny - a.ny) * t;
    const nz = a.nz + (b.nz - a.nz) * t;
    const nl = Math.hypot(nx, ny, nz) || 1;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      nx: nx / nl,
      ny: ny / nl,
      nz: nz / nl,
      u: a.u + (b.u - a.u) * t,
      v: a.v + (b.v - a.v) * t,
    };
  };

  const getVert = (i) => ({
    x: pos[i * 3],
    y: pos[i * 3 + 1],
    z: pos[i * 3 + 2],
    nx: norm ? norm[i * 3] : 0,
    ny: norm ? norm[i * 3 + 1] : 1,
    nz: norm ? norm[i * 3 + 2] : 0,
    u: uv ? uv[i * 2] : 0,
    v: uv ? uv[i * 2 + 1] : 0,
  });

  const outVerts = [];
  const outIdx = [];
  const vMap = new Map();

  const addVert = (v) => {
    const key = `${Math.round(v.x * 20000)},${Math.round(v.y * 20000)},${Math.round(v.z * 20000)},${Math.round(v.nx * 200)},${Math.round(v.ny * 200)},${Math.round(v.nz * 200)}`;
    const existing = vMap.get(key);
    if (existing !== undefined) return existing;
    const idx = outVerts.length;
    outVerts.push(v);
    vMap.set(key, idx);
    return idx;
  };

  for (let t = 0; t < indices.length; t += 3) {
    const tri = [getVert(indices[t]), getVert(indices[t + 1]), getVert(indices[t + 2])];
    const d = tri.map(signedDist);
    if (d[0] > 1e-6 && d[1] > 1e-6 && d[2] > 1e-6) continue;

    const poly = [];
    for (let i = 0; i < 3; i++) {
      const a = tri[i], b = tri[(i + 1) % 3];
      const da = d[i], db = d[(i + 1) % 3];
      const aIn = da <= 0;
      const bIn = db <= 0;
      if (aIn && bIn) {
        poly.push(b);
      } else if (aIn && !bIn) {
        const s = da / (da - db);
        poly.push(lerpVert(a, b, s));
      } else if (!aIn && bIn) {
        const s = da / (da - db);
        poly.push(lerpVert(a, b, s));
        poly.push(b);
      }
    }

    if (poly.length < 3) continue;
    for (let k = 1; k < poly.length - 1; k++) {
      const i0 = addVert(poly[0]);
      const i1 = addVert(poly[k]);
      const i2 = addVert(poly[k + 1]);
      if (i0 !== i1 && i1 !== i2 && i0 !== i2) {
        outIdx.push(i0, i1, i2);
      }
    }
  }

  if (outIdx.length === 0) {
    outVerts.push(
      { x: 0, y: 0.04, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 },
      { x: 0.001, y: 0.04, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 },
      { x: 0, y: 0.041, z: 0, nx: 0, ny: 1, nz: 0, u: 0, v: 0 }
    );
    outIdx.push(0, 1, 2);
  } else {
    for (const v of outVerts) {
      const yCut = cutYAtZ(v.z);
      const distBelow = yCut - v.y;
      if (distBelow < tuckBand) {
        const k = 1 - Math.max(0, distBelow) / tuckBand;
        const smooth = k * k * (3 - 2 * k);
        const dx = v.x;
        const dz = v.z - zCenter;
        const rx = dx / maxRadiusX;
        const rz = dz / maxRadiusZ;
        const rNorm = Math.hypot(rx, rz);
        if (rNorm > 1.0) {
          const targetR = 1.0 + (rNorm - 1.0) * (1.0 - smooth);
          const scale = targetR / rNorm;
          v.x = dx * scale;
          v.z = zCenter + dz * scale;
        }
      }
    }
  }

  const n = outVerts.length;
  const outPos = new Float32Array(n * 3);
  const outNorm = new Float32Array(n * 3);
  const outUv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = outVerts[i];
    outPos[i * 3] = v.x; outPos[i * 3 + 1] = v.y; outPos[i * 3 + 2] = v.z;
    outNorm[i * 3] = v.nx; outNorm[i * 3 + 1] = v.ny; outNorm[i * 3 + 2] = v.nz;
    outUv[i * 2] = v.u; outUv[i * 2 + 1] = v.v;
  }
  return { pos: outPos, norm: outNorm, uv: outUv, idx: outIdx };
}

/** Merge two geometries (e.g. buzz under-hat scalp base + cropped hairstyle below the hat rim). */
function mergeGeo(a, b) {
  const nA = a.pos.length / 3;
  const nB = b.pos.length / 3;
  const pos = new Float32Array((nA + nB) * 3);
  pos.set(a.pos, 0);
  pos.set(b.pos, nA * 3);

  const norm = new Float32Array((nA + nB) * 3);
  norm.set(a.norm, 0);
  norm.set(b.norm, nA * 3);

  const uv = new Float32Array((nA + nB) * 2);
  uv.set(a.uv, 0);
  uv.set(b.uv, nA * 2);

  const idx = new Array(a.idx.length + b.idx.length);
  for (let i = 0; i < a.idx.length; i++) idx[i] = a.idx[i];
  for (let i = 0; i < b.idx.length; i++) idx[a.idx.length + i] = b.idx[i] + nA;
  return { pos, norm, uv, idx };
}

function appendVariantToGltf(gltf, binChunks, binCursorRef, name, matIdx, geo) {
  const pushBytes = (bytes, target) => {
    const pad = (4 - (binCursorRef.val % 4)) % 4;
    if (pad > 0) {
      binChunks.push(Buffer.alloc(pad, 0));
      binCursorRef.val += pad;
    }
    const byteOffset = binCursorRef.val;
    binChunks.push(bytes);
    binCursorRef.val += bytes.length;
    const bv = { buffer: 0, byteOffset, byteLength: bytes.length };
    if (target) bv.target = target;
    const idx = gltf.bufferViews.length;
    gltf.bufferViews.push(bv);
    return idx;
  };

  const vCount = geo.pos.length / 3;
  const posMin = [Infinity, Infinity, Infinity];
  const posMax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vCount; i++) {
    for (let c = 0; c < 3; c++) {
      const val = geo.pos[i * 3 + c];
      if (val < posMin[c]) posMin[c] = val;
      if (val > posMax[c]) posMax[c] = val;
    }
  }

  const posBv = pushBytes(Buffer.from(geo.pos.buffer, geo.pos.byteOffset, geo.pos.byteLength), 34962);
  const posAcc = gltf.accessors.length;
  gltf.accessors.push({ bufferView: posBv, componentType: 5126, count: vCount, type: "VEC3", min: posMin, max: posMax });

  const normBv = pushBytes(Buffer.from(geo.norm.buffer, geo.norm.byteOffset, geo.norm.byteLength), 34962);
  const normAcc = gltf.accessors.length;
  gltf.accessors.push({ bufferView: normBv, componentType: 5126, count: vCount, type: "VEC3" });

  const uvBv = pushBytes(Buffer.from(geo.uv.buffer, geo.uv.byteOffset, geo.uv.byteLength), 34962);
  const uvAcc = gltf.accessors.length;
  gltf.accessors.push({ bufferView: uvBv, componentType: 5126, count: vCount, type: "VEC2" });

  const useU32 = vCount > 65535;
  const idxTyped = useU32 ? new Uint32Array(geo.idx) : new Uint16Array(geo.idx);
  let iMin = Infinity, iMax = -Infinity;
  for (const ix of geo.idx) {
    if (ix < iMin) iMin = ix;
    if (ix > iMax) iMax = ix;
  }
  const idxBv = pushBytes(Buffer.from(idxTyped.buffer, idxTyped.byteOffset, idxTyped.byteLength), 34963);
  const idxAcc = gltf.accessors.length;
  gltf.accessors.push({
    bufferView: idxBv,
    componentType: useU32 ? 5125 : 5123,
    count: geo.idx.length,
    type: "SCALAR",
    min: [iMin],
    max: [iMax],
  });

  const meshIdx = gltf.meshes.length;
  gltf.meshes.push({
    name,
    primitives: [
      {
        attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc },
        indices: idxAcc,
        material: matIdx,
        mode: 4,
      },
    ],
  });

  return { meshIdx, posMin, posMax, tris: geo.idx.length / 3 };
}

/** Garbage-collect unreferenced meshes, accessors, and bufferViews and repack BIN tightly. */
function repackGlb(gltf, bin) {
  const usedMeshes = new Map();
  for (const n of gltf.nodes || []) {
    if (n.mesh !== undefined) {
      if (!usedMeshes.has(n.mesh)) usedMeshes.set(n.mesh, usedMeshes.size);
      n.mesh = usedMeshes.get(n.mesh);
    }
  }
  const newMeshes = [];
  for (const oldIdx of usedMeshes.keys()) newMeshes.push(gltf.meshes[oldIdx]);
  gltf.meshes = newMeshes;

  const usedAccs = new Map();
  const remapAcc = (idx) => {
    if (idx === undefined) return undefined;
    if (!usedAccs.has(idx)) usedAccs.set(idx, usedAccs.size);
    return usedAccs.get(idx);
  };
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives || []) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = remapAcc(p.attributes[k]);
      if (p.indices !== undefined) p.indices = remapAcc(p.indices);
      for (const t of p.targets || []) {
        for (const k of Object.keys(t)) t[k] = remapAcc(t[k]);
      }
    }
  }
  for (const s of gltf.skins || []) {
    if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = remapAcc(s.inverseBindMatrices);
  }
  for (const a of gltf.animations || []) {
    for (const s of a.samplers || []) {
      s.input = remapAcc(s.input);
      s.output = remapAcc(s.output);
    }
  }
  const newAccs = [];
  for (const oldIdx of usedAccs.keys()) newAccs.push(gltf.accessors[oldIdx]);
  gltf.accessors = newAccs;

  const usedBvs = new Map();
  const remapBv = (idx) => {
    if (idx === undefined) return undefined;
    if (!usedBvs.has(idx)) usedBvs.set(idx, usedBvs.size);
    return usedBvs.get(idx);
  };
  for (const a of gltf.accessors || []) {
    if (a.bufferView !== undefined) a.bufferView = remapBv(a.bufferView);
    if (a.sparse) {
      a.sparse.indices.bufferView = remapBv(a.sparse.indices.bufferView);
      a.sparse.values.bufferView = remapBv(a.sparse.values.bufferView);
    }
  }
  for (const img of gltf.images || []) {
    if (img.bufferView !== undefined) img.bufferView = remapBv(img.bufferView);
  }

  const newBvs = [];
  const chunks = [];
  let cursor = 0;
  for (const oldIdx of usedBvs.keys()) {
    const bv = { ...gltf.bufferViews[oldIdx] };
    const start = bv.byteOffset || 0;
    const slice = bin.subarray(start, start + bv.byteLength);
    const pad = (4 - (cursor % 4)) % 4;
    if (pad > 0) {
      chunks.push(Buffer.alloc(pad, 0));
      cursor += pad;
    }
    bv.byteOffset = cursor;
    chunks.push(slice);
    cursor += slice.length;
    newBvs.push(bv);
  }
  gltf.bufferViews = newBvs;
  const newBin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = newBin.length;
  return newBin;
}

// 1. Build the tight scalp under-hat buzz base from hair_buzz.glb first:
//    This hugs the scalp cleanly (maxX=0.075, minZ=-0.088), fills the underside of the hat rim
//    and the back snapback keyhole cutout in the avatar's hair color, and never pokes through any hat.
const BUZZ_VARIANTS = {
  Hair_capped:  { yBack: 0.150, yFront: 0.128, tuckBand: 0.024, maxRadiusX: 0.083, maxRadiusZ: 0.093, zCenter: 0.0 },
  Hair_covered: { yBack: 0.145, yFront: 0.144, tuckBand: 0.024, maxRadiusX: 0.081, maxRadiusZ: 0.092, zCenter: 0.0 },
  Hair_helmet:  { yBack: 0.036, yFront: 0.036, tuckBand: 0.022, maxRadiusX: 0.081, maxRadiusZ: 0.092, zCenter: 0.0 },
};

// 2. For all other hairstyles, crop the style cleanly RIGHT AT the hat rim (so thick strands/locks
//    never poke through the hat crown), then layer it right over the buzz scalp base!
const STYLE_VARIANTS = {
  Hair_capped:  { yBack: 0.112, yFront: 0.128, tuckBand: 0.022, maxRadiusX: 0.076, maxRadiusZ: 0.086, zCenter: 0.0, addBuzzBase: true },
  Hair_covered: { yBack: 0.120, yFront: 0.140, tuckBand: 0.022, maxRadiusX: 0.075, maxRadiusZ: 0.085, zCenter: 0.0, addBuzzBase: true },
  Hair_helmet:  { yBack: 0.036, yFront: 0.036, tuckBand: 0.022, maxRadiusX: 0.081, maxRadiusZ: 0.092, zCenter: 0.0, addBuzzBase: false },
};

// Precompute buzz under-hat base geometries from hair_buzz.glb
const buzzRaw = readGlb(path.join(AVATAR_DIR, "hair_buzz.glb"));
const buzzHairNode = buzzRaw.gltf.nodes.find((n) => n.name === "Hair");
const buzzPrim = buzzRaw.gltf.meshes[buzzHairNode.mesh].primitives[0];
const buzzPos = readAccessor(buzzRaw.gltf, buzzRaw.bin, buzzPrim.attributes.POSITION).data;
const buzzNorm = readAccessor(buzzRaw.gltf, buzzRaw.bin, buzzPrim.attributes.NORMAL).data;
const buzzUv = readAccessor(buzzRaw.gltf, buzzRaw.bin, buzzPrim.attributes.TEXCOORD_0).data;
const buzzIdx = readAccessor(buzzRaw.gltf, buzzRaw.bin, buzzPrim.indices).data;

const buzzBases = {};
for (const [name, spec] of Object.entries(BUZZ_VARIANTS)) {
  buzzBases[name] = clipHairMesh(buzzPos, buzzNorm, buzzUv, buzzIdx, spec);
}

for (const file of HAIR_FILES) {
  const fullPath = path.join(AVATAR_DIR, file);
  const { gltf, bin: origBin } = readGlb(fullPath);
  const isBuzz = file === "hair_buzz.glb";

  const hairNodeIdx = gltf.nodes.findIndex((n) => n.name === "Hair");
  if (hairNodeIdx < 0) throw new Error(`Missing Hair node in ${file}`);
  const headNode = gltf.nodes.find((n) => n.name === "Head");
  if (!headNode) throw new Error(`Missing Head node in ${file}`);

  const hairNode = gltf.nodes[hairNodeIdx];
  const hairPrim = gltf.meshes[hairNode.mesh].primitives[0];
  const pos = readAccessor(gltf, origBin, hairPrim.attributes.POSITION).data;
  const norm = hairPrim.attributes.NORMAL !== undefined ? readAccessor(gltf, origBin, hairPrim.attributes.NORMAL).data : null;
  const uv = hairPrim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, origBin, hairPrim.attributes.TEXCOORD_0).data : null;
  const indices = readAccessor(gltf, origBin, hairPrim.indices).data;
  const matIdx = hairPrim.material;

  const binChunks = [origBin];
  const binCursorRef = { val: origBin.length };

  const summary = [];
  const specMap = isBuzz ? BUZZ_VARIANTS : STYLE_VARIANTS;

  for (const [name, spec] of Object.entries(specMap)) {
    let geo = isBuzz ? buzzBases[name] : clipHairMesh(pos, norm, uv, indices, spec);
    if (!isBuzz && spec.addBuzzBase) {
      geo = mergeGeo(buzzBases[name], geo);
    }
    const { meshIdx, posMin, posMax, tris } = appendVariantToGltf(gltf, binChunks, binCursorRef, name, matIdx, geo);

    const existingNodeIdx = gltf.nodes.findIndex((n) => n.name === name);
    if (existingNodeIdx >= 0) {
      gltf.nodes[existingNodeIdx].mesh = meshIdx;
    } else {
      const newNodeIdx = gltf.nodes.length;
      gltf.nodes.push({ name, mesh: meshIdx });
      headNode.children = headNode.children || [];
      headNode.children.push(newNodeIdx);
    }
    summary.push(`${name}:${tris}t(y:${posMin[1].toFixed(3)}..${posMax[1].toFixed(3)})`);
  }

  const combinedBin = Buffer.concat(binChunks);
  const packedBin = repackGlb(gltf, combinedBin);
  const outBytes = writeGlb(fullPath, gltf, packedBin);
  console.log(`${file.padEnd(20)} ${(outBytes / 1024).toFixed(0).padStart(5)} KB | ${summary.join(" | ")}`);
}
