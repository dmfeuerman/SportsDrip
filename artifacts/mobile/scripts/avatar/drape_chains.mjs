#!/usr/bin/env node
/**
 * Drapes all 18 `acc_chain*.glb` necklaces cleanly onto the hero's upper torso / jacket
 * surface (`top_sweatshirt.glb`) so chains never float over the collarbone and pendants
 * never sink into the chest/jacket.
 *
 * Preserves every chain's original 3D link geometry, pendant sculpture, and
 * `KHR_mesh_quantization` interleaved INT16 layout.
 *
 *   node artifacts/mobile/scripts/avatar/drape_chains.mjs
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb, writeGlb } from "./glb.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, "..", "..", "..", "..");
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

function mat4Mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
  return o;
}
function nodeLocal(n) {
  if (n.matrix) return Float64Array.from(n.matrix);
  const t = n.translation ?? [0, 0, 0];
  const r = n.rotation ?? [0, 0, 0, 1];
  const s = n.scale ?? [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return Float64Array.from([
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ]);
}
function buildWorldMats(json) {
  const nodes = json.nodes;
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parentOf[c] = i)));
  return (idx) => {
    const chain = [];
    for (let cur = idx; cur !== -1; cur = parentOf[cur]) chain.push(cur);
    let m = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    for (let i = chain.length - 1; i >= 0; i--) m = mat4Mul(m, nodeLocal(nodes[chain[i]]));
    return m;
  };
}
function sstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 1. Load hero Socket_Neck world transform
const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));
const snIdx = heroGlb.json.nodes.findIndex((n) => n.name === "Socket_Neck");
const snWorld = buildWorldMats(heroGlb.json)(snIdx);
const snPos = [snWorld[12], snWorld[13], snWorld[14]];
const snScale = [
  Math.hypot(snWorld[0], snWorld[1], snWorld[2]),
  Math.hypot(snWorld[4], snWorld[5], snWorld[6]),
  Math.hypot(snWorld[8], snWorld[9], snWorld[10]),
];

// 2. Build triangle soup of the representative upper-torso jacket surface (`top_sweatshirt.glb`)
const topGlb = readGlb(readFileSync(join(ASSETS, "top_sweatshirt.glb")));
const topTris = [];
for (const m of topGlb.json.meshes) {
  for (const p of m.primitives) {
    const pos = accessor(topGlb.json, topGlb.bin, p.attributes.POSITION);
    const idx = accessor(topGlb.json, topGlb.bin, p.indices);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
      const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
      if (Math.max(ay, by, cy) < 1.25 || Math.min(ay, by, cy) > 1.60) continue;
      if (Math.min(ax, bx, cx) > 0.16 || Math.max(ax, bx, cx) < -0.16) continue;
      topTris.push([ax, ay, az, bx, by, bz, cx, cy, cz]);
    }
  }
}

function surfaceFrontZ(wx, wy) {
  let hitZ = -Infinity;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of topTris) {
    if (wx < Math.min(ax, bx, cx) - 1e-4 || wx > Math.max(ax, bx, cx) + 1e-4) continue;
    if (wy < Math.min(ay, by, cy) - 1e-4 || wy > Math.max(ay, by, cy) + 1e-4) continue;
    const v0x = cx - ax, v0y = cy - ay;
    const v1x = bx - ax, v1y = by - ay;
    const v2x = wx - ax, v2y = wy - ay;
    const d00 = v0x * v0x + v0y * v0y;
    const d01 = v0x * v1x + v0y * v1y;
    const d02 = v0x * v2x + v0y * v2y;
    const d11 = v1x * v1x + v1y * v1y;
    const d12 = v1x * v2x + v1y * v2y;
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) < 1e-12) continue;
    const inv = 1 / denom;
    const bu = (d11 * d02 - d01 * d12) * inv;
    const bv = (d00 * d12 - d01 * d02) * inv;
    if (bu >= -1e-4 && bv >= -1e-4 && bu + bv <= 1 + 1e-4) {
      const z = az + bu * (cz - az) + bv * (bz - az);
      if (z > hitZ) hitZ = z;
    }
  }
  return hitZ;
}

function surfaceTopY(wx, wz) {
  let hitY = -Infinity;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of topTris) {
    if (wx < Math.min(ax, bx, cx) - 1e-4 || wx > Math.max(ax, bx, cx) + 1e-4) continue;
    if (wz < Math.min(az, bz, cz) - 1e-4 || wz > Math.max(az, bz, cz) + 1e-4) continue;
    const v0x = cx - ax, v0z = cz - az;
    const v1x = bx - ax, v1z = bz - az;
    const v2x = wx - ax, v2z = wz - az;
    const d00 = v0x * v0x + v0z * v0z;
    const d01 = v0x * v1x + v0z * v1z;
    const d02 = v0x * v2x + v0z * v2z;
    const d11 = v1x * v1x + v1z * v1z;
    const d12 = v1x * v2x + v1z * v2z;
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) < 1e-12) continue;
    const inv = 1 / denom;
    const bu = (d11 * d02 - d01 * d12) * inv;
    const bv = (d00 * d12 - d01 * d02) * inv;
    if (bu >= -1e-4 && bv >= -1e-4 && bu + bv <= 1 + 1e-4) {
      const y = ay + bu * (cy - ay) + bv * (by - ay);
      if (y > hitY) hitY = y;
    }
  }
  return hitY;
}

function targetChestZ(wx, wy) {
  const ax = Math.abs(wx);
  const hit = Math.max(surfaceFrontZ(ax, wy), surfaceFrontZ(-ax, wy));
  if (hit > 0.04) return hit;
  const low = Math.max(surfaceFrontZ(ax, wy - 0.015), surfaceFrontZ(-ax, wy - 0.015));
  return low > 0.04 ? low - 0.010 : -Infinity;
}

const chainFiles = readdirSync(ASSETS)
  .filter((f) => f.startsWith("acc_chain") && f.endsWith(".glb"))
  .sort();

for (const file of chainFiles) {
  const relPath = `artifacts/mobile/assets/avatar/${file}`;
  const rawBuf = execFileSync("git", ["show", `HEAD:${relPath}`], {
    cwd: REPO,
    maxBuffer: 20 * 1024 * 1024,
  });
  const glb = readGlb(rawBuf);
  const sn = glb.json.nodes.find((n) => n.name === "Socket_Neck");
  if (!sn || !sn.children?.length) continue;

  // Gather all mesh primitives attached under Socket_Neck (decoded to Float32 via accessor())
  const entries = [];
  for (const ci of sn.children) {
    const cn = glb.json.nodes[ci];
    if (cn.mesh === undefined) continue;
    const t = cn.translation ? [...cn.translation] : [0, 0, 0];
    const s = cn.scale ? [...cn.scale] : [1, 1, 1];
    const mesh = glb.json.meshes[cn.mesh];
    for (const prim of mesh.primitives) {
      const posAccIdx = prim.attributes.POSITION;
      const posAcc = glb.json.accessors[posAccIdx];
      const bv = glb.json.bufferViews[posAcc.bufferView];
      const decoded = accessor(glb.json, glb.bin, posAccIdx);
      entries.push({ cn, t, s, posAcc, bv, decoded });
    }
  }

  // First pass: bin chain centerline by angle around neck
  const N_BINS = 72;
  const bins = Array.from({ length: N_BINS }, () => ({ sx: 0, sy: 0, sz: 0, cnt: 0 }));
  let minYAll = Infinity;

  for (const e of entries) {
    for (let i = 0; i < e.decoded.length; i += 3) {
      const lx = e.decoded[i] * e.s[0] + e.t[0];
      const ly = e.decoded[i + 1] * e.s[1] + e.t[1];
      const lz = e.decoded[i + 2] * e.s[2] + e.t[2];
      const wx = lx * snScale[0] + snPos[0];
      const wy = ly * snScale[1] + snPos[1];
      const wz = lz * snScale[2] + snPos[2];
      if (wy < minYAll) minYAll = wy;
      if (wy < 1.405 && Math.abs(wx) < 0.032 && wz > 0.11) continue;
      const ang = Math.atan2(wx, wz - 0.005);
      const bi = ((Math.floor(((ang + Math.PI) / (2 * Math.PI)) * N_BINS) % N_BINS) + N_BINS) % N_BINS;
      bins[bi].sx += wx;
      bins[bi].sy += wy;
      bins[bi].sz += wz;
      bins[bi].cnt++;
    }
  }

  const rawDz = new Float64Array(N_BINS);
  const rawDy = new Float64Array(N_BINS);
  for (let bi = 0; bi < N_BINS; bi++) {
    if (bins[bi].cnt === 0) continue;
    const cx = bins[bi].sx / bins[bi].cnt;
    const cy = bins[bi].sy / bins[bi].cnt;
    const cz = bins[bi].sz / bins[bi].cnt;
    const frontMask = sstep(0.005, 0.055, cz);
    if (frontMask <= 0) continue;

    // 1. Settle chain gently onto collarbone/shoulders if floating above jacket top
    const topY = surfaceTopY(cx, cz);
    let dy = 0;
    if (topY > 1.38 && cy > topY + 0.006) {
      dy = Math.max(-0.016, (topY + 0.005) - cy) * frontMask;
    }
    const settledY = cy + dy;

    // 2. Drape front Z cleanly at surfZ + 11.0mm (so even thick Cuban/Rope links clear the jacket cleanly)
    const surfZ = targetChestZ(cx, settledY);
    let dz = 0;
    if (surfZ > 0.05) {
      dz = (surfZ + 0.0110 - cz) * frontMask;
    }
    rawDz[bi] = dz;
    rawDy[bi] = dy;
  }

  // Smooth circularly (4 passes) for a natural drape curve
  let smoothDz = Float64Array.from(rawDz);
  let smoothDy = Float64Array.from(rawDy);
  for (let pass = 0; pass < 4; pass++) {
    const nextDz = new Float64Array(N_BINS);
    const nextDy = new Float64Array(N_BINS);
    for (let bi = 0; bi < N_BINS; bi++) {
      const prev = (bi + N_BINS - 1) % N_BINS;
      const next = (bi + 1) % N_BINS;
      nextDz[bi] = 0.25 * smoothDz[prev] + 0.5 * smoothDz[bi] + 0.25 * smoothDz[next];
      nextDy[bi] = 0.25 * smoothDy[prev] + 0.5 * smoothDy[bi] + 0.25 * smoothDy[next];
    }
    smoothDz = nextDz;
    smoothDy = nextDy;
  }

  const sampleSmooth = (arr, ang) => {
    const f = (((ang + Math.PI) / (2 * Math.PI)) * N_BINS) % N_BINS;
    const i0 = ((Math.floor(f) % N_BINS) + N_BINS) % N_BINS;
    const i1 = (i0 + 1) % N_BINS;
    const frac = f - Math.floor(f);
    return arr[i0] * (1 - frac) + arr[i1] * frac;
  };

  // Extra pendant clearance check at bottom front so the back of any pendant clears the jacket cleanly
  const bailDz = sampleSmooth(smoothDz, 0);
  const bailDy = sampleSmooth(smoothDy, 0);
  const pendantSurfZ = targetChestZ(0, minYAll + bailDy + 0.015);
  let pendMinZ = Infinity, pendCnt = 0;
  for (const e of entries) {
    for (let i = 0; i < e.decoded.length; i += 3) {
      const wx = (e.decoded[i] * e.s[0] + e.t[0]) * snScale[0] + snPos[0];
      const wy = (e.decoded[i + 1] * e.s[1] + e.t[1]) * snScale[1] + snPos[1];
      const wz = (e.decoded[i + 2] * e.s[2] + e.t[2]) * snScale[2] + snPos[2];
      if (wy < 1.415 && Math.abs(wx) < 0.035 && wz > 0.10) {
        if (wz < pendMinZ) pendMinZ = wz;
        pendCnt++;
      }
    }
  }
  let extraPendDz = 0;
  if (pendCnt > 0 && pendantSurfZ > 0.08) {
    const drapedBackZ = pendMinZ + bailDz;
    const minAllowedBackZ = pendantSurfZ + 0.004;
    if (drapedBackZ < minAllowedBackZ) {
      extraPendDz = minAllowedBackZ - drapedBackZ;
    }
  }

  // Second pass: compute new socket-local coords, adjust node scale if needed for INT16 [-1,1], and write back
  const dv = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
  let minClearMm = Infinity, maxGapMm = -Infinity;

  // Group entries by node (since a node's scale applies to all its mesh primitives)
  const byNode = new Map();
  for (const e of entries) {
    if (!byNode.has(e.cn)) byNode.set(e.cn, []);
    byNode.get(e.cn).push(e);
  }

  for (const [cn, nodeEntries] of byNode) {
    // Compute draped local coordinates (relative to node's translation) and find max |coord|
    let maxAbs = 0;
    const newLocals = [];
    for (const e of nodeEntries) {
      const arr = new Float32Array(e.decoded.length);
      for (let i = 0; i < e.decoded.length; i += 3) {
        const lx = e.decoded[i] * e.s[0] + e.t[0];
        const ly = e.decoded[i + 1] * e.s[1] + e.t[1];
        const lz = e.decoded[i + 2] * e.s[2] + e.t[2];
        const wx = lx * snScale[0] + snPos[0];
        const wy = ly * snScale[1] + snPos[1];
        const wz = lz * snScale[2] + snPos[2];

        const ang = Math.atan2(wx, wz - 0.005);
        const isFrontLow =
          sstep(1.435, 1.410, wy) * sstep(0.055, 0.025, Math.abs(wx)) * sstep(0.08, 0.11, wz);
        const dz = sampleSmooth(smoothDz, ang) + extraPendDz * isFrontLow;
        const dy = sampleSmooth(smoothDy, ang);

        const nwy = wy + dy;
        const nwz = wz + dz;

        if (nwz > 0.10 && nwy < 1.46) {
          const sz = targetChestZ(wx, nwy);
          if (sz > 0.08) {
            const clr = (nwz - sz) * 1000;
            if (clr < minClearMm) minClearMm = clr;
            if (clr > maxGapMm) maxGapMm = clr;
          }
        }

        const nly = (nwy - snPos[1]) / snScale[1];
        const nlz = (nwz - snPos[2]) / snScale[2];
        const dx = lx - e.t[0];
        const dyL = nly - e.t[1];
        const dzL = nlz - e.t[2];
        arr[i] = dx;
        arr[i + 1] = dyL;
        arr[i + 2] = dzL;
        maxAbs = Math.max(maxAbs, Math.abs(dx), Math.abs(dyL), Math.abs(dzL));
      }
      newLocals.push(arr);
    }

    // Ensure node scale gives headroom for normalized INT16 [-1, 1]
    const newScale = Math.max(nodeEntries[0].s[0], maxAbs * 1.02);
    cn.scale = [newScale, newScale, newScale];

    nodeEntries.forEach((e, idxE) => {
      const arr = newLocals[idxE];
      const baseOff = (e.bv.byteOffset ?? 0) + (e.posAcc.byteOffset ?? 0);
      const isInt16 = e.posAcc.componentType === 5122;
      const stride = e.bv.byteStride ?? (isInt16 ? 6 : 12);
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];

      for (let v = 0; v < e.posAcc.count; v++) {
        const off = baseOff + v * stride;
        for (let k = 0; k < 3; k++) {
          const val = arr[v * 3 + k] / newScale;
          if (isInt16) {
            const q = Math.max(-32767, Math.min(32767, Math.round(val * 32767)));
            dv.setInt16(off + k * 2, q, true);
            if (q < min[k]) min[k] = q;
            if (q > max[k]) max[k] = q;
          } else {
            dv.setFloat32(off + k * 4, val, true);
            if (val < min[k]) min[k] = val;
            if (val > max[k]) max[k] = val;
          }
        }
      }
      e.posAcc.min = min;
      e.posAcc.max = max;
    });
  }

  writeGlb(join(ASSETS, file), glb.json, glb.bin);
  console.log(
    `draped ${file.padEnd(24)} bailDz=${(bailDz * 1000).toFixed(1)}mm extraPendDz=${(extraPendDz * 1000).toFixed(1)}mm | chestClr=[${minClearMm.toFixed(1)}mm, ${maxGapMm.toFixed(1)}mm]`
  );
}
