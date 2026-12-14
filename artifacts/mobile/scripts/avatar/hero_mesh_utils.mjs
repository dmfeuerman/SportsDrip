/**
 * Shared hero-rig mesh utilities for building clean, multi-material,
 * zero-stretched-edge garments and shoes directly on `superhero_male.glb`.
 */
import { writeFileSync } from "node:fs";
import { accessor } from "./glb.mjs";

export const sstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const MAT_PRESETS = {
  primary: { baseColorFactor: [0.91, 0.91, 0.91, 1.0], roughnessFactor: 0.78, metallicFactor: 0.0 },
  primary_dark: { baseColorFactor: [0.72, 0.72, 0.72, 1.0], roughnessFactor: 0.84, metallicFactor: 0.0 },
  secondary: { baseColorFactor: [0.91, 0.91, 0.91, 1.0], roughnessFactor: 0.72, metallicFactor: 0.0 },
  secondary_dark: { baseColorFactor: [0.72, 0.72, 0.72, 1.0], roughnessFactor: 0.82, metallicFactor: 0.0 },
  metal: { baseColorFactor: [0.86, 0.87, 0.90, 1.0], roughnessFactor: 0.25, metallicFactor: 0.92 },
  sole: { baseColorFactor: [0.94, 0.94, 0.94, 1.0], roughnessFactor: 0.74, metallicFactor: 0.0 },
  laces: { baseColorFactor: [0.96, 0.96, 0.96, 1.0], roughnessFactor: 0.80, metallicFactor: 0.0 },
};

export function blendSkin(jA, wA, jB, wB, t) {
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

export function buildJointRemap(heroGlb, tplGlb, name) {
  const tplJointIdxByName = new Map(
    tplGlb.json.skins[0].joints.map((nodeIdx, jIdx) => [tplGlb.json.nodes[nodeIdx].name, jIdx])
  );
  const heroParent = new Map();
  heroGlb.json.nodes.forEach((n, i) => (n.children || []).forEach((c) => heroParent.set(c, i)));
  return heroGlb.json.skins[0].joints.map((nodeIdx) => {
    let cur = nodeIdx;
    while (cur !== undefined) {
      const jName = heroGlb.json.nodes[cur].name;
      const mapped = tplJointIdxByName.get(jName);
      if (mapped !== undefined) return mapped;
      cur = heroParent.get(cur);
    }
    return 0;
  });
}

export function loadWeldedParts(heroGlb, partNames, jointRemap) {
  const pos = [];
  const uv = [];
  const jnt = [];
  const wgt = [];
  const idx = [];
  const keyToVert = new Map();

  for (const name of partNames) {
    const node = heroGlb.json.nodes.find((n) => n.name === name);
    if (!node) continue;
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
    tag: new Uint8Array(pos.length / 3),
    idx: new Uint32Array(idx),
  };
}

export function clipMesh(mesh, fFn, boundaryTag) {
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

export function computeNormals(pos, idx) {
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

export function taubinSmooth(pos, idx, tag, iterations = 10, lambda = 0.5, mu = -0.52) {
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
      if (tag && tag[i] !== 0) {
        tmp[i * 3] = cur[i * 3];
        tmp[i * 3 + 1] = cur[i * 3 + 1];
        tmp[i * 3 + 2] = cur[i * 3 + 2];
        continue;
      }
      const nb = nbrs[i];
      if (nb.size === 0) {
        tmp[i * 3] = cur[i * 3];
        tmp[i * 3 + 1] = cur[i * 3 + 1];
        tmp[i * 3 + 2] = cur[i * 3 + 2];
        continue;
      }
      let sx = 0, sy = 0, sz = 0;
      for (const j of nb) {
        sx += cur[j * 3];
        sy += cur[j * 3 + 1];
        sz += cur[j * 3 + 2];
      }
      const inv = 1 / nb.size;
      tmp[i * 3] = cur[i * 3] + factor * (sx * inv - cur[i * 3]);
      tmp[i * 3 + 1] = cur[i * 3 + 1] + factor * (sy * inv - cur[i * 3 + 1]);
      tmp[i * 3 + 2] = cur[i * 3 + 2] + factor * (sz * inv - cur[i * 3 + 2]);
    }
    cur.set(tmp);
  };

  for (let it = 0; it < iterations; it++) {
    step(lambda);
    step(mu);
  }
  return cur;
}

export function findBoundaryEdges(idx) {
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

/** Add a solid inner rim along boundary edges with custom per-vertex tuck offset. */
export function addBoundaryRim(mesh, tuckFn) {
  const pos = Array.from(mesh.pos);
  const uv = Array.from(mesh.uv);
  const jnt = Array.from(mesh.jnt);
  const wgt = Array.from(mesh.wgt);
  const idx = Array.from(mesh.idx);
  const nrm = computeNormals(mesh.pos, mesh.idx);

  const bEdges = findBoundaryEdges(mesh.idx);
  const rimMap = new Map();
  for (const [a, b] of bEdges) {
    for (const v of [a, b]) {
      if (!rimMap.has(v)) {
        const res = tuckFn(v, mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2], nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2], mesh.tag ? mesh.tag[v] : 0);
        if (!res) continue;
        const id = pos.length / 3;
        pos.push(res[0], res[1], res[2]);
        uv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
        jnt.push(mesh.jnt[v * 4], mesh.jnt[v * 4 + 1], mesh.jnt[v * 4 + 2], mesh.jnt[v * 4 + 3]);
        wgt.push(mesh.wgt[v * 4], mesh.wgt[v * 4 + 1], mesh.wgt[v * 4 + 2], mesh.wgt[v * 4 + 3]);
        rimMap.set(v, id);
      }
    }
    const a2 = rimMap.get(a), b2 = rimMap.get(b);
    if (a2 !== undefined && b2 !== undefined) {
      idx.push(b, a, a2, b, a2, b2);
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

/** Extrude a clipped surface patch outward by `thick` with closed side walls (for pockets, cuffs, hems, collars, stripes). */
export function extrudePatch(patch, thick, baseLift = 0.0008, extraFn = null) {
  const nV = patch.pos.length / 3;
  if (nV === 0 || patch.idx.length === 0) return null;
  const nrm = computeNormals(patch.pos, patch.idx);

  const pos = [];
  const uv = [];
  const jnt = [];
  const wgt = [];
  const idx = [];

  // Outer surface (0..nV-1)
  for (let i = 0; i < nV; i++) {
    const x = patch.pos[i * 3], y = patch.pos[i * 3 + 1], z = patch.pos[i * 3 + 2];
    const ex = extraFn ? extraFn(x, y, z) : 0;
    const d = baseLift + thick + ex;
    pos.push(x + nrm[i * 3] * d, y + nrm[i * 3 + 1] * d, z + nrm[i * 3 + 2] * d);
    uv.push(patch.uv[i * 2], patch.uv[i * 2 + 1]);
    jnt.push(patch.jnt[i * 4], patch.jnt[i * 4 + 1], patch.jnt[i * 4 + 2], patch.jnt[i * 4 + 3]);
    wgt.push(patch.wgt[i * 4], patch.wgt[i * 4 + 1], patch.wgt[i * 4 + 2], patch.wgt[i * 4 + 3]);
  }
  for (let t = 0; t < patch.idx.length; t++) idx.push(patch.idx[t]);

  // Boundary skirt down to base surface
  const bEdges = findBoundaryEdges(patch.idx);
  const botMap = new Map();
  for (const [a, b] of bEdges) {
    for (const v of [a, b]) {
      if (!botMap.has(v)) {
        const id = pos.length / 3;
        const d = baseLift - 0.0012;
        pos.push(
          patch.pos[v * 3] + nrm[v * 3] * d,
          patch.pos[v * 3 + 1] + nrm[v * 3 + 1] * d,
          patch.pos[v * 3 + 2] + nrm[v * 3 + 2] * d
        );
        uv.push(patch.uv[v * 2], patch.uv[v * 2 + 1]);
        jnt.push(patch.jnt[v * 4], patch.jnt[v * 4 + 1], patch.jnt[v * 4 + 2], patch.jnt[v * 4 + 3]);
        wgt.push(patch.wgt[v * 4], patch.wgt[v * 4 + 1], patch.wgt[v * 4 + 2], patch.wgt[v * 4 + 3]);
        botMap.set(v, id);
      }
    }
    const a2 = botMap.get(a), b2 = botMap.get(b);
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

/** Merge an array of meshes with the same material into one mesh. */
export function mergeMeshes(list) {
  const valid = list.filter((m) => m && m.pos.length > 0 && m.idx.length > 0);
  if (valid.length === 0) return null;
  let totalV = 0, totalI = 0;
  for (const m of valid) {
    totalV += m.pos.length / 3;
    totalI += m.idx.length;
  }
  const pos = new Float32Array(totalV * 3);
  const uv = new Float32Array(totalV * 2);
  const jnt = new Uint16Array(totalV * 4);
  const wgt = new Float32Array(totalV * 4);
  const idx = new Uint32Array(totalI);
  let vOff = 0, iOff = 0;
  for (const m of valid) {
    const nV = m.pos.length / 3;
    pos.set(m.pos, vOff * 3);
    uv.set(m.uv, vOff * 2);
    jnt.set(m.jnt, vOff * 4);
    wgt.set(m.wgt, vOff * 4);
    for (let k = 0; k < m.idx.length; k++) idx[iOff + k] = m.idx[k] + vOff;
    vOff += nV;
    iOff += m.idx.length;
  }
  return { pos, uv, jnt, wgt, idx };
}

/** Build a skinned ellipsoid primitive (e.g. snap buttons, drawstring aglets). */
export function makeSkinnedEllipsoid(cx, cy, cz, rx, ry, rz, jnt4, wgt4, segU = 12, segV = 8) {
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const theta = v * Math.PI;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const phi = u * Math.PI * 2;
      pos.push(cx + rx * st * Math.cos(phi), cy + ry * ct, cz + rz * st * Math.sin(phi));
      uv.push(u, v);
      jnt.push(jnt4[0], jnt4[1], jnt4[2], jnt4[3]);
      wgt.push(wgt4[0], wgt4[1], wgt4[2], wgt4[3]);
    }
  }
  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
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

/** Build a skinned tube along a polyline `pts` with cross-section radii (rx, rz). */
export function makeSkinnedTube(pts, rx, rz, jnt4, wgt4, radial = 8) {
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const nP = pts.length;
  for (let i = 0; i < nP; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(nP - 1, i + 1)];
    let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    // Reference normal pointing mostly +Z (out of chest/vamp) or +Y
    let nx = 0, ny = 0, nz = 1;
    if (Math.abs(tz) > 0.9) { nx = 0; ny = 1; nz = 0; }
    // side = normalize(cross(n, t))
    let sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    // up = cross(t, s)
    const ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;
    for (let r = 0; r <= radial; r++) {
      const a = (r / radial) * Math.PI * 2;
      const ca = Math.cos(a) * rx, sa = Math.sin(a) * rz;
      pos.push(p[0] + sx * ca + ux * sa, p[1] + sy * ca + uy * sa, p[2] + sz * ca + uz * sa);
      uv.push(r / radial, i / Math.max(1, nP - 1));
      jnt.push(jnt4[0], jnt4[1], jnt4[2], jnt4[3]);
      wgt.push(wgt4[0], wgt4[1], wgt4[2], wgt4[3]);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < nP - 1; i++) {
    for (let r = 0; r < radial; r++) {
      const a = i * row + r;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  // End caps
  for (const endIdx of [0, nP - 1]) {
    const cId = pos.length / 3;
    const p = pts[endIdx];
    pos.push(p[0], p[1], p[2]);
    uv.push(0.5, endIdx === 0 ? 0 : 1);
    jnt.push(jnt4[0], jnt4[1], jnt4[2], jnt4[3]);
    wgt.push(wgt4[0], wgt4[1], wgt4[2], wgt4[3]);
    const base = endIdx * row;
    for (let r = 0; r < radial; r++) {
      if (endIdx === 0) idx.push(cId, base + r + 1, base + r);
      else idx.push(cId, base + r, base + r + 1);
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

/** Find nearest vertex skinning weights on a reference mesh. */
export function nearestSkin(refMesh, x, y, z) {
  let bestD2 = Infinity, bestI = 0;
  for (let i = 0; i < refMesh.pos.length; i += 3) {
    const dx = x - refMesh.pos[i], dy = y - refMesh.pos[i + 1], dz = z - refMesh.pos[i + 2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; bestI = i / 3; }
  }
  return {
    jnt: [refMesh.jnt[bestI * 4], refMesh.jnt[bestI * 4 + 1], refMesh.jnt[bestI * 4 + 2], refMesh.jnt[bestI * 4 + 3]],
    wgt: [refMesh.wgt[bestI * 4], refMesh.wgt[bestI * 4 + 1], refMesh.wgt[bestI * 4 + 2], refMesh.wgt[bestI * 4 + 3]],
  };
}

/** Build a radial envelope from a reference GLB (e.g. bottom_pants.glb) so outer layers never clip it. */
export function buildRadialEnvelope(glb, yMin, yMax, maxAbsX = 0.22) {
  const bins = new Map();
  for (const m of glb.json.meshes) {
    for (const p of m.primitives) {
      const pos = accessor(glb.json, glb.bin, p.attributes.POSITION);
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (y < yMin || y > yMax || Math.abs(x) > maxAbsX) continue;
        const yb = Math.round(y * 100); // 1cm bins
        const ab = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * 36) % 36;
        const r = Math.hypot(x, z);
        for (let dy = -1; dy <= 1; dy++) {
          for (let da = -1; da <= 1; da++) {
            const key = `${yb + dy}_${(ab + da + 36) % 36}`;
            if (!bins.has(key) || r > bins.get(key)) bins.set(key, r);
          }
        }
      }
    }
  }
  return bins;
}

export function enforceRadialClearance(pos, envelope, minGap, yMin, yMax, maxAbsX = 0.215) {
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (y < yMin || y > yMax || Math.abs(x) > maxAbsX) continue;
    const yb = Math.round(y * 100);
    const ab = Math.round(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * 36) % 36;
    const refR = envelope.get(`${yb}_${ab}`);
    if (refR === undefined) continue;
    const r = Math.hypot(x, z);
    const need = refR + minGap;
    if (r > 1e-4 && r < need) {
      const scale = need / r;
      pos[i] = x * scale;
      pos[i + 2] = z * scale;
    }
  }
}

/** Write a multi-primitive skinned GLB preserving the template's skeleton and metadata. */
export function writeMultiPartGlb(outPath, name, tplGlb, parts) {
  const { json, bin } = tplGlb;
  const ibmAcc = json.accessors[json.skins[0].inverseBindMatrices];
  const ibmBv = json.bufferViews[ibmAcc.bufferView];
  const ibmBuf = Buffer.from(bin.subarray(ibmBv.byteOffset, ibmBv.byteOffset + ibmBv.byteLength));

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

  const bvIbm = push(ibmBuf);
  const accessors = [
    { bufferView: bvIbm, componentType: 5126, count: ibmAcc.count, type: "MAT4" },
  ];

  // Deduplicate materials by name
  const matNameToIdx = new Map();
  const materials = [];
  const getMatIdx = (matName, override = null) => {
    if (matNameToIdx.has(matName)) return matNameToIdx.get(matName);
    const id = materials.length;
    const preset = { ...(MAT_PRESETS[matName] || MAT_PRESETS.primary), ...(override || {}) };
    materials.push({
      name: matName,
      pbrMetallicRoughness: preset,
    });
    matNameToIdx.set(matName, id);
    return id;
  };

  const primitives = [];
  let totalVerts = 0, totalTris = 0;
  let gMinY = Infinity, gMaxY = -Infinity;

  for (const part of parts) {
    const mesh = part.mesh;
    if (!mesh || mesh.pos.length === 0 || mesh.idx.length === 0) continue;
    const nV = mesh.pos.length / 3;
    const nrm = computeNormals(mesh.pos, mesh.idx);
    const use32 = nV > 65535;
    const idxArr = use32 ? new Uint32Array(mesh.idx) : new Uint16Array(mesh.idx);

    const bvPos = push(Buffer.from(mesh.pos.buffer, mesh.pos.byteOffset, mesh.pos.byteLength), 34962);
    const bvNrm = push(Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength), 34962);
    const bvUv = push(Buffer.from(mesh.uv.buffer, mesh.uv.byteOffset, mesh.uv.byteLength), 34962);
    const bvJnt = push(Buffer.from(mesh.jnt.buffer, mesh.jnt.byteOffset, mesh.jnt.byteLength), 34962);
    const bvWgt = push(Buffer.from(mesh.wgt.buffer, mesh.wgt.byteOffset, mesh.wgt.byteLength), 34962);
    const bvIdx = push(Buffer.from(idxArr.buffer, idxArr.byteOffset, idxArr.byteLength), 34963);

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (mesh.pos[i + k] < min[k]) min[k] = mesh.pos[i + k];
        if (mesh.pos[i + k] > max[k]) max[k] = mesh.pos[i + k];
      }
    }
    gMinY = Math.min(gMinY, min[1]);
    gMaxY = Math.max(gMaxY, max[1]);

    const aPos = accessors.length;
    accessors.push({ bufferView: bvPos, componentType: 5126, count: nV, type: "VEC3", min, max });
    const aNrm = accessors.length;
    accessors.push({ bufferView: bvNrm, componentType: 5126, count: nV, type: "VEC3" });
    const aUv = accessors.length;
    accessors.push({ bufferView: bvUv, componentType: 5126, count: nV, type: "VEC2" });
    const aJnt = accessors.length;
    accessors.push({ bufferView: bvJnt, componentType: 5123, count: nV, type: "VEC4" });
    const aWgt = accessors.length;
    accessors.push({ bufferView: bvWgt, componentType: 5126, count: nV, type: "VEC4" });
    const aIdx = accessors.length;
    accessors.push({ bufferView: bvIdx, componentType: use32 ? 5125 : 5123, count: idxArr.length, type: "SCALAR" });

    primitives.push({
      attributes: { POSITION: aPos, NORMAL: aNrm, TEXCOORD_0: aUv, JOINTS_0: aJnt, WEIGHTS_0: aWgt },
      indices: aIdx,
      material: getMatIdx(part.material, part.matOverride),
    });
    totalVerts += nV;
    totalTris += idxArr.length / 3;
  }

  const newBin = Buffer.concat(chunks);
  json.bufferViews = bufferViews;
  json.accessors = accessors;
  json.buffers = [{ byteLength: newBin.length }];
  json.skins[0].inverseBindMatrices = 0;
  json.meshes = [{ name, primitives }];
  json.materials = materials;
  // Ensure mesh node references mesh 0 (in case old template had multiple mesh nodes)
  const skinnedNode = json.nodes.find((n) => n.skin !== undefined);
  if (skinnedNode) {
    skinnedNode.mesh = 0;
    for (const nd of json.nodes) {
      if (nd !== skinnedNode && nd.mesh !== undefined) {
        delete nd.mesh;
        delete nd.skin;
      }
    }
    // Remove extra mesh nodes from scene if any
    for (const s of json.scenes || []) {
      s.nodes = s.nodes.filter((ni) => {
        const nd = json.nodes[ni];
        return nd === skinnedNode || nd.mesh === undefined;
      });
    }
  }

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
  console.log(
    `wrote ${name.padEnd(24)} ${(out.length / 1024).toFixed(1).padStart(5)} KB | ${totalVerts} verts | ${totalTris} tris | mats=[${materials.map((m) => m.name).join(",")}] | y=[${gMinY.toFixed(3)},${gMaxY.toFixed(3)}]`
  );
}
