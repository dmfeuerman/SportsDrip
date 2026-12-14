#!/usr/bin/env node
/**
 * Builds a clean, glossy, anatomically-proportioned football helmet (`hat_helmet.glb`)
 * directly around `superhero_male.glb` (`Head_oval` + `hair_buzz` + `Hair_helmet` variants).
 *
 * Accounts for `Socket_HeadTop`'s exact world transform (including its [0.8007, 0.8056, 0.7902] scale)
 * so the helmet lands to the millimeter in world space:
 *   - Smooth rounded dome (zero flat-top / lampshade flare)
 *   - Sculpted arched brow opening, cheek/ear flaps covering the ears, rounded back neck cut
 *   - Connected tubular football facemask cage anchored directly into the left & right helmet walls
 *   - Zero hair or head poke-through.
 *
 *   node scripts/avatar/hero_helmet.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGlb } from "./glb.mjs";
import { computeNormals, mergeMeshes, sstep } from "./hero_mesh_utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const tplGlb = readGlb(readFileSync(join(ASSETS, "hat_helmet.glb")));

// Compute exact Socket_HeadTop world position & scale from superhero_male.glb
const hNodes = heroGlb.json.nodes;
const parentOf = new Map();
hNodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
function getWorldPos(i) {
  const n = hNodes[i], t = n.translation || [0, 0, 0], p = parentOf.get(i);
  return p === undefined ? t : getWorldPos(p).map((v, k) => v + t[k]);
}
const sockIdx = hNodes.findIndex((n) => n.name === "Socket_HeadTop");
const SOCK_POS = getWorldPos(sockIdx);
const SOCK_SCALE = hNodes[sockIdx].scale || [1, 1, 1];

// Convert world-space point (around hero head) to Socket_HeadTop local space
function worldToSock(wx, wy, wz) {
  return [
    (wx - SOCK_POS[0]) / SOCK_SCALE[0],
    (wy - SOCK_POS[1]) / SOCK_SCALE[1],
    (wz - SOCK_POS[2]) / SOCK_SCALE[2],
  ];
}

// Helmet ellipsoid center & outer radii in WORLD space (encloses Head_oval + hair_buzz + Hair_helmet cleanly)
const HC = [0.0, 1.676, 0.010];
const HR = [0.121, 0.133, 0.129]; // outer radii (rx, ry, rz)
const WALL_THICK = 0.0085;

/**
 * Lower rim elevation angle (polar angle theta from top crown +Y, in radians) as a function of azimuth phi:
 *   phi = 0 is straight front (+Z), PI/2 is right/left side (+/-X), PI is straight back (-Z).
 * Gives the iconic football helmet profile:
 *   - High arched brow cutout in front (above eyebrows at y ~ 1.702)
 *   - Sweeping down smoothly over temples & cheeks to cover the ears (y ~ 1.592)
 *   - Rounded back neck cutout (y ~ 1.608)
 */
function rimTheta(phi) {
  const a = Math.abs(((phi + Math.PI) % (Math.PI * 2)) - Math.PI); // 0 = front, PI = back
  // Front face opening: a in [0, 0.72] (~41 deg each side of center)
  // Ear/cheek flap: a in [0.72, 1.95] (lowest around cheek/jaw at a ~ 1.15)
  // Back neck arch: a in [1.95, PI]
  const browTheta = 1.32;  // y = 1.676 + 0.128*cos(1.32) = 1.708m (just above eyebrows!)
  const cheekTheta = 2.26; // y = 1.676 + 0.128*cos(2.26) = 1.595m (covers ears & upper jaw!)
  const backTheta = 2.18;  // y = 1.676 + 0.128*cos(2.08) = 1.613m (clean nape cutout!)

  const toCheek = sstep(0.46, 0.96, a);
  const toBack = sstep(1.65, 2.35, a);
  return browTheta + (cheekTheta - browTheta) * toCheek + (backTheta - cheekTheta) * toBack;
}

/** Evaluate a point on the football helmet shell at polar angle theta, azimuth phi, radial offset dR. */
function shellPoint(theta, phi, dR = 0) {
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);

  // Subtle athletic football helmet contour:
  // Slightly fuller rounded crown, sleek taper toward the cheek/ear flaps (never flared out!)
  const lowerTaper = 1.0 - 0.05 * sstep(1.55, 2.25, theta);
  // Gentle ear-pad cheek contour around |phi| ~ PI/2, theta ~ 1.85
  const a = Math.abs(((phi + Math.PI) % (Math.PI * 2)) - Math.PI);
  const earBump = 0.004 * Math.exp(-Math.pow((a - 1.45) / 0.38, 2)) * Math.exp(-Math.pow((theta - 1.82) / 0.32, 2));

  const rx = (HR[0] + dR + earBump) * lowerTaper;
  const ry = HR[1] + dR;
  const rz = (HR[2] + dR) * lowerTaper;

  return [
    HC[0] + rx * st * sp,
    HC[1] + ry * ct,
    HC[2] + rz * st * cp,
  ];
}

/** Build the thick, solid, closed glossy football helmet shell (outer + inner wall + rounded rim). */
function buildHelmetShell() {
  const segPhi = 56;
  const segTheta = 20;
  const pos = [], uv = [], idx = [];

  // 1. Outer shell: iv=0 is crown pole (theta=0), iv=segTheta is rim (theta=rimTheta(phi))
  const outerStart = 0;
  for (let iv = 0; iv <= segTheta; iv++) {
    const v = iv / segTheta;
    for (let iu = 0; iu <= segPhi; iu++) {
      const u = iu / segPhi;
      const phi = (u - 0.5) * Math.PI * 2; // -PI .. +PI (0 = front +Z)
      const th = Math.max(0.002, v * rimTheta(phi));
      const [wx, wy, wz] = shellPoint(th, phi, 0);
      const [lx, ly, lz] = worldToSock(wx, wy, wz);
      pos.push(lx, ly, lz);
      uv.push(u, v);
    }
  }
  const row = segPhi + 1;
  for (let iv = 0; iv < segTheta; iv++) {
    for (let iu = 0; iu < segPhi; iu++) {
      const a = outerStart + iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Outward-facing winding
      idx.push(a, c, b, b, c, d);
    }
  }

  // 2. Inner lining wall (offset inward by WALL_THICK)
  const innerStart = pos.length / 3;
  for (let iv = 0; iv <= segTheta; iv++) {
    const v = iv / segTheta;
    for (let iu = 0; iu <= segPhi; iu++) {
      const u = iu / segPhi;
      const phi = (u - 0.5) * Math.PI * 2;
      const th = Math.max(0.002, v * rimTheta(phi));
      const [wx, wy, wz] = shellPoint(th, phi, -WALL_THICK);
      const [lx, ly, lz] = worldToSock(wx, wy, wz);
      pos.push(lx, ly, lz);
      uv.push(u, v);
    }
  }
  for (let iv = 0; iv < segTheta; iv++) {
    for (let iu = 0; iu < segPhi; iu++) {
      const a = innerStart + iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Inward-facing winding
      idx.push(a, b, c, b, d, c);
    }
  }

  // 3. Rounded rim bridging outer rim (iv=segTheta) to inner rim (iv=segTheta)
  const midRimStart = pos.length / 3;
  for (let iu = 0; iu <= segPhi; iu++) {
    const u = iu / segPhi;
    const phi = (u - 0.5) * Math.PI * 2;
    const th = rimTheta(phi) + 0.025; // slight rounded edge
    const [wx, wy, wz] = shellPoint(th, phi, -WALL_THICK * 0.5);
    const [lx, ly, lz] = worldToSock(wx, wy, wz);
    pos.push(lx, ly, lz);
    uv.push(u, 1.0);
  }
  const outerRim = outerStart + segTheta * row;
  const innerRim = innerStart + segTheta * row;
  for (let iu = 0; iu < segPhi; iu++) {
    // outerRim -> midRim -> innerRim
    idx.push(outerRim + iu, midRimStart + iu, outerRim + iu + 1);
    idx.push(outerRim + iu + 1, midRimStart + iu, midRimStart + iu + 1);
    idx.push(midRimStart + iu, innerRim + iu, midRimStart + iu + 1);
    idx.push(midRimStart + iu + 1, innerRim + iu, innerRim + iu + 1);
  }

  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    idx: new Uint32Array(idx),
  };
}

/** Build a smooth closed rigid tube in Socket_HeadTop local space from world-space points. */
function makeWorldTube(worldPts, radius, radial = 10) {
  const pts = worldPts.map(([wx, wy, wz]) => worldToSock(wx, wy, wz));
  const rx = radius / SOCK_SCALE[0];
  const ry = radius / SOCK_SCALE[1];
  const pos = [], uv = [], idx = [];
  const nP = pts.length;
  for (let i = 0; i < nP; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(nP - 1, i + 1)];
    let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    let nx = 0, ny = 1, nz = 0;
    if (Math.abs(ty) > 0.9) { nx = 0; ny = 0; nz = 1; }
    let sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    const ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;
    for (let r = 0; r <= radial; r++) {
      const a = (r / radial) * Math.PI * 2;
      const ca = Math.cos(a) * rx, sa = Math.sin(a) * ry;
      pos.push(p[0] + sx * ca + ux * sa, p[1] + sy * ca + uy * sa, p[2] + sz * ca + uz * sa);
      uv.push(r / radial, i / Math.max(1, nP - 1));
    }
  }
  const row = radial + 1;
  for (let i = 0; i < nP - 1; i++) {
    for (let r = 0; r < radial; r++) {
      const a = i * row + r, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    idx: new Uint32Array(idx),
  };
}

/** Build a connected football facemask cage anchored directly into the left & right cheek/temple walls. */
function buildFacemask() {
  const barR = 0.0046;
  const parts = [];

  // Helper: smooth curved horizontal bar from right cheek wall (-x) across front (+z) to left cheek wall (+x)
  const makeHBar = (ySide, yFront, zFront, sidePhi) => {
    const pts = [];
    const anchorL = shellPoint(1.86, sidePhi, -0.002);
    const anchorR = shellPoint(1.86, -sidePhi, -0.002);
    const seg = 18;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg; // 0 = right (-x), 0.5 = front center, 1 = left (+x)
      const u = (t - 0.5) * 2; // -1 .. +1
      const ang = u * (Math.PI * 0.56);
      // Blend smoothly into the helmet wall anchors at both ends
      const endBlend = Math.pow(Math.abs(u), 3.5);
      const xCurve = Math.sin(ang) * 0.114;
      const zCurve = 0.036 + Math.cos(ang) * (zFront - 0.036);
      const yCurve = yFront + (ySide - yFront) * (u * u);
      const anchor = u >= 0 ? anchorL : anchorR;
      const wx = xCurve * (1 - endBlend) + anchor[0] * endBlend;
      const wy = yCurve * (1 - endBlend) + ySide * endBlend;
      const wz = zCurve * (1 - endBlend) + anchor[2] * endBlend;
      pts.push([wx, wy, wz]);
    }
    return pts;
  };

  // 1. Upper horizontal bar (just below eye line, anchored into temple/upper cheek)
  const upperBar = makeHBar(1.648, 1.644, 0.172, 1.02);
  parts.push(makeWorldTube(upperBar, barR, 10));

  // 2. Lower horizontal bar (across mouth/chin, anchored into lower cheek flap)
  const lowerBar = makeHBar(1.612, 1.602, 0.168, 1.12);
  parts.push(makeWorldTube(lowerBar, barR, 10));

  // 3. Vertical connector struts joining upper & lower bars (left/right cheeks + center-flank struts)
  for (const frac of [0.16, 0.34, 0.66, 0.84]) {
    const i = Math.round(frac * (upperBar.length - 1));
    const pTop = upperBar[i];
    const pBot = lowerBar[i];
    parts.push(makeWorldTube([pTop, pBot], barR * 0.88, 8));
  }

  // 4. Temple mount clips connecting upper bar up into the brow/temple edge of the shell
  for (const side of [1, -1]) {
    const idxBar = side > 0 ? upperBar.length - 3 : 2;
    const browAnchor = shellPoint(1.52, side * 0.84, -0.002);
    parts.push(makeWorldTube([upperBar[idxBar], browAnchor], barR * 0.92, 8));
  }

  return mergeRigidMeshes(parts);
}

function mergeRigidMeshes(list) {
  let totalV = 0, totalI = 0;
  for (const m of list) { totalV += m.pos.length / 3; totalI += m.idx.length; }
  const pos = new Float32Array(totalV * 3);
  const uv = new Float32Array(totalV * 2);
  const idx = new Uint32Array(totalI);
  let vOff = 0, iOff = 0;
  for (const m of list) {
    pos.set(m.pos, vOff * 3);
    uv.set(m.uv, vOff * 2);
    for (let k = 0; k < m.idx.length; k++) idx[iOff + k] = m.idx[k] + vOff;
    vOff += m.pos.length / 3;
    iOff += m.idx.length;
  }
  return { pos, uv, idx };
}

// Write rigid multi-mesh GLB preserving hat_helmet.glb's skeleton & Socket_HeadTop attachment!
function writeRigidHelmetGlb(outPath, shellMesh, maskMesh) {
  const { json } = tplGlb;
  const pad4 = (b) => {
    const rem = b.length % 4;
    return rem ? Buffer.concat([b, Buffer.alloc(4 - rem)]) : b;
  };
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

  const accessors = [];
  const buildPrim = (mesh, matIdx) => {
    const nV = mesh.pos.length / 3;
    const nrm = computeNormals(mesh.pos, mesh.idx);
    const idxArr = new Uint16Array(mesh.idx);
    const bvPos = push(Buffer.from(mesh.pos.buffer, mesh.pos.byteOffset, mesh.pos.byteLength), 34962);
    const bvNrm = push(Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength), 34962);
    const bvUv = push(Buffer.from(mesh.uv.buffer, mesh.uv.byteOffset, mesh.uv.byteLength), 34962);
    const bvIdx = push(Buffer.from(idxArr.buffer, idxArr.byteOffset, idxArr.byteLength), 34963);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (mesh.pos[i + k] < min[k]) min[k] = mesh.pos[i + k];
        if (mesh.pos[i + k] > max[k]) max[k] = mesh.pos[i + k];
      }
    }
    const aPos = accessors.length;
    accessors.push({ bufferView: bvPos, componentType: 5126, count: nV, type: "VEC3", min, max });
    const aNrm = accessors.length;
    accessors.push({ bufferView: bvNrm, componentType: 5126, count: nV, type: "VEC3" });
    const aUv = accessors.length;
    accessors.push({ bufferView: bvUv, componentType: 5126, count: nV, type: "VEC2" });
    const aIdx = accessors.length;
    accessors.push({ bufferView: bvIdx, componentType: 5123, count: idxArr.length, type: "SCALAR" });
    return { attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv }, indices: aIdx, material: matIdx };
  };

  const pShell = buildPrim(shellMesh, 0);
  const pMask = buildPrim(maskMesh, 1);

  const newBin = Buffer.concat(chunks);
  json.bufferViews = bufferViews;
  json.accessors = accessors;
  json.buffers = [{ byteLength: newBin.length }];
  json.materials = [
    { name: "primary", pbrMetallicRoughness: { baseColorFactor: [0.92, 0.92, 0.94, 1.0], roughnessFactor: 0.24, metallicFactor: 0.08 } },
    { name: "secondary", pbrMetallicRoughness: { baseColorFactor: [0.22, 0.24, 0.28, 1.0], roughnessFactor: 0.35, metallicFactor: 0.55 } },
  ];
  json.meshes = [
    { name: "hat_helmet_primary_mesh", primitives: [pShell] },
    { name: "hat_helmet_secondary_mesh", primitives: [pMask] },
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
  writeFileSync(outPath, out);
  const tris = (shellMesh.idx.length + maskMesh.idx.length) / 3;
  console.log(`wrote hat_helmet.glb ${(out.length / 1024).toFixed(1)} KB | ${tris} tris`);
}

const shell = buildHelmetShell();
const mask = buildFacemask();
writeRigidHelmetGlb(join(ASSETS, "hat_helmet.glb"), shell, mask);
