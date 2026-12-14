#!/usr/bin/env node
/**
 * Builds all four hero-rig shoe templates around `superhero_male.glb` using a true
 * athletic sneaker last (Air Force 1 / classic basketball sneaker proportions):
 *   - Wide, smoothly rounded U-shaped toe box (zero pointy diamond tip)
 *   - Vertical rounded toe bumper rising cleanly from a crisp flat cup sole (zero ski-ramp wedge)
 *   - Seamless heel-to-ankle curve (zero flat tabletop shelf on high-tops/boots)
 *   - Analytical surface-embedded laces (mathematically zero floating)
 *   - Upper bottom tucked inside the sole rim (zero sole-edge z-fighting)
 *
 *   node scripts/avatar/hero_shoes.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accessor, readGlb } from "./glb.mjs";
import {
  clamp,
  makeSkinnedTube,
  mergeMeshes,
  sstep,
  writeMultiPartGlb,
} from "./hero_mesh_utils.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = process.env.AVATAR_OUT ?? join(here, "..", "..", "assets", "avatar");

const heroGlb = readGlb(readFileSync(join(ASSETS, "superhero_male.glb")));

// Load hero Left foot + ankle points (x > 0) for verification
function loadHeroFootPoints() {
  const pts = [];
  for (const name of ["Body_feet", "Body_ankles"]) {
    const n = heroGlb.json.nodes.find((x) => x.name === name);
    if (!n) continue;
    const p = heroGlb.json.meshes[n.mesh].primitives[0];
    const pos = accessor(heroGlb.json, heroGlb.bin, p.attributes.POSITION);
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i] > 0 && pos[i + 1] < 0.21) pts.push([pos[i], pos[i + 1], pos[i + 2]]);
    }
  }
  return pts;
}
const LEFT_FOOT_PTS = loadHeroFootPoints();

// Plan-view foot bounds (Left foot, +X, in meters — fitted tightly to hero Body_feet [-0.071..0.190])
const Z_HEEL = -0.076;
const Z_TOE = 0.198;

/** Smooth Left-foot centerline X(z) following hero Body_feet anatomy. */
function footCenterX(z) {
  return 0.142 + 0.016 * sstep(-0.03, 0.095, z) - 0.014 * sstep(0.135, 0.195, z);
}

/**
 * Sleek, anatomical sneaker plan-view half-width W(z) matching hero Body_feet
 * (heel ~36mm, arch ~44mm, ball ~57mm) with a smooth rounded toe taper (no square brick corners).
 */
function soleHalfW(z, pad = 0) {
  const zMin = Z_HEEL - pad;
  const zMax = Z_TOE + pad;
  const zc = clamp(z, zMin + 1e-5, zMax - 1e-5);

  // Anatomical width from slender heel (36mm) through arch to forefoot ball (57mm)
  const midW = 0.036 + 0.021 * sstep(-0.045, 0.118, zc) + pad;

  // Smooth rounded elliptical front toe cap (starts at z = 0.122, natural curve to zMax)
  const toeStart = 0.122;
  let toeScale = 1.0;
  if (zc > toeStart) {
    const t = clamp((zc - toeStart) / (zMax - toeStart), 0, 1);
    toeScale = Math.pow(Math.max(0, 1 - Math.pow(t, 1.9)), 1 / 1.9);
  }

  // Smooth elliptical heel cap (starts at z = -0.028 back to zMin)
  const heelStart = -0.028;
  let heelScale = 1.0;
  if (zc < heelStart) {
    const t = clamp((heelStart - zc) / (heelStart - zMin), 0, 1);
    heelScale = Math.pow(Math.max(0, 1 - Math.pow(t, 1.95)), 1 / 1.95);
  }

  return Math.max(0.004, midW * toeScale * heelScale);
}

/** Subtle athletic toe spring (3mm lift at very front of sole). */
function toeSpring(z) {
  return 0.0035 * Math.pow(sstep(0.135, 0.204, z), 1.6);
}

/**
 * Sample the smooth closed perimeter of the shoe at parameter u in [0, 1] (a = 0 is front toe +Z, PI is back heel -Z).
 * Uses uniform arc-like distribution around the rounded U-toe & heel.
 */
function perimeterPoint(u, pad = 0) {
  const a = u * Math.PI * 2; // 0 = front (+Z), PI/2 = outer (+X), PI = back (-Z), 3PI/2 = inner (-X)
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);
  const zMin = Z_HEEL - pad;
  const zMax = Z_TOE + pad;
  const zMid = (zMin + zMax) * 0.5;
  const zRad = (zMax - zMin) * 0.5;

  const z = zMid + cosA * zRad;
  const hw = soleHalfW(z, pad);
  // Smoothly distribute X using sign(sinA) * |sinA|^0.35 near ends so front/back round out evenly
  const xFrac = Math.sign(sinA) * Math.pow(Math.abs(sinA), 0.22);
  // Wait: at cosA=±1, sinA=0 -> xFrac=0; along sides sinA=±1 -> xFrac=±1; smooth U-curve!
  // Better: exact elliptical parameterization using soleHalfW(z) directly:
  const xOff = sinA >= 0 ? hw : -hw;
  // Blend smoothly near front/back poles (|sinA| < 0.35) so points wrap cleanly around the toe/heel arc
  const poleBlend = sstep(0.0, 0.35, Math.abs(sinA));
  const x = footCenterX(z) + (sinA >= 0 ? 1 : -1) * hw * (poleBlend + (1 - poleBlend) * Math.abs(sinA) / 0.35);
  return { x, z, hw, cosA, sinA, spring: toeSpring(z) };
}

/**
 * Build a crisp, flat-walled Air Force 1 cup sole with recessed inner floor
 * so the upper tucks cleanly inside the sole lip with ZERO z-fighting.
 */
function buildCupSole(side, soleH, weltPad, jnt4, wgt4) {
  const segU = 40;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];

  const perim = [];
  for (let iu = 0; iu <= segU; iu++) {
    perim.push(perimeterPoint(iu / segU, weltPad));
  }

  // 4 vertical rings on outer sole wall + 1 inner lip ring recessed 5mm down
  const rings = [
    { yOff: 0.0, radOff: -0.0012 },
    { yOff: 0.0025, radOff: 0.0005 },
    { yOff: soleH - 0.0025, radOff: 0.0008 },
    { yOff: soleH, radOff: -0.0005 },
    { yOff: soleH - 0.005, radOff: -0.0045 }, // inner cup recess
  ];

  const zMid = (Z_HEEL + Z_TOE) * 0.5;
  for (let ir = 0; ir < rings.length; ir++) {
    for (let iu = 0; iu <= segU; iu++) {
      const p = perim[iu];
      const cx = footCenterX(p.z);
      const dx = p.x - cx, dz = p.z - zMid;
      const dl = Math.hypot(dx, dz) || 1;
      const lx = p.x + (dx / dl) * rings[ir].radOff;
      const lz = p.z + (dz / dl) * rings[ir].radOff;
      const ly = rings[ir].yOff + p.spring - 0.001;
      pos.push(side * lx, ly, lz);
      uv.push(iu / segU, ir / (rings.length - 1));
      jnt.push(...jnt4);
      wgt.push(...wgt4);
    }
  }

  const row = segU + 1;
  for (let ir = 0; ir < rings.length - 1; ir++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = ir * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }

  // Flat bottom cap
  const botC = pos.length / 3;
  pos.push(side * 0.150, -0.001, zMid);
  uv.push(0.5, 0.5);
  jnt.push(...jnt4);
  wgt.push(...wgt4);

  // Recessed inner insole cap
  const topC = pos.length / 3;
  pos.push(side * 0.150, soleH - 0.006, zMid);
  uv.push(0.5, 0.5);
  jnt.push(...jnt4);
  wgt.push(...wgt4);

  const lastRow = (rings.length - 1) * row;
  for (let iu = 0; iu < segU; iu++) {
    if (side > 0) {
      idx.push(botC, iu + 1, iu);
      idx.push(topC, lastRow + iu, lastRow + iu + 1);
    } else {
      idx.push(botC, iu, iu + 1);
      idx.push(topC, lastRow + iu + 1, lastRow + iu);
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

/**
 * True Air Force 1 / athletic sneaker side-profile height function `profileTopY(z, spec)`.
 * Key shape:
 *   - Vertical rounded toe bumper at z = 0.195 -> rises quickly to 5.8 cm!
 *   - Gently crowned toe box across z = 0.185..0.115 (5.8 -> 7.0 cm)
 *   - Smooth 36-deg laced vamp slope across z = 0.115..0.032 (7.0 -> 10.6 cm low-top, 12.6 cm high-top)
 *   - Seamless ankle/heel transition (ZERO flat horizontal shelf!)
 */
function profileTopY(z, soleH, isHigh, shaftTopY) {
  // Distance back from toe tip
  const dToe = Math.max(0, (Z_TOE - 0.002) - z);
  // Smooth rounded low-profile athletic toe cap (no tall blocky cliff)
  const bumper = Math.pow(Math.min(1, dToe / 0.038), 0.55);
  // Sleek toe box crown hugging hero Body_feet (4.2cm at z=0.18 -> 6.3cm at ball z=0.115)
  const toeBoxH = 0.022 + 0.024 * sstep(0.188, 0.105, z);
  // Natural laced vamp/instep slope (ball z=0.115 -> ankle front z=0.025)
  const vampRise = (isHigh ? 0.052 : 0.036) * sstep(0.115, 0.022, z);
  let y = soleH + toeBoxH * bumper + vampRise;

  if (isHigh && shaftTopY) {
    // Seamless smooth rise into the high-top/boot ankle collar (z <= 0.048)
    const shaftRise = Math.max(0, shaftTopY - y) * sstep(0.055, 0.010, z);
    y += shaftRise;
  }
  return y;
}

/**
 * Build a sleek, rounded athletic sneaker / high-top / boot upper around `superhero_male.glb`.
 */
function buildSneakerUpper(
  side,
  { soleH, collarTopY, isHigh = false, weltPad = 0.002 },
  footJnt,
  footWgt,
  ankleJnt,
  ankleWgt
) {
  const segU = 40;
  const segV = 16;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];

  // Ankle collar opening ellipse fitted snugly around hero's actual ankle
  const ankCx = 0.142;
  const ankCz = -0.016;
  const ankRx = isHigh ? 0.034 : 0.038;
  const ankRz = isHigh ? 0.046 : 0.049;

  // Helper to evaluate a point (lx, ly, lz) on the upper at (u, v)
  const evalUV = (u, v) => {
    const a = u * Math.PI * 2;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);

    // Bottom edge tucked inside the sole outer rim and below soleH (zero z-fighting)
    const p0 = perimeterPoint(u, weltPad - 0.0022);
    const x0 = p0.x;
    const z0 = p0.z;
    const y0 = soleH - 0.003 + p0.spring;

    // Top ankle opening ring
    const x1 = ankCx + sinA * ankRx;
    const z1 = ankCz + cosA * ankRz;
    let y1;
    if (isHigh) {
      y1 = collarTopY - 0.007 * sstep(0.02, -0.06, z1);
    } else {
      y1 = collarTopY - 0.012 * Math.abs(sinA) + 0.009 * sstep(0.01, 0.04, z1) + 0.006 * sstep(-0.03, -0.065, z1);
    }

    // Frontness mask (1 at toe +Z, 0 at heel -Z)
    const frontMask = sstep(-0.20, 0.55, cosA);

    // Smooth rounded dome rollout from sole -> toe cap -> sloped vamp (no boxy 90-deg brick corner)
    const wallFrac = sstep(0.0, 0.32, v);
    const vampFrac = sstep(0.12, 1.0, v);

    const tXZ = frontMask * (0.12 * wallFrac + 0.88 * Math.pow(vampFrac, 1.25))
      + (1 - frontMask) * Math.pow(v, 0.95);

    const lx = x0 + (x1 - x0) * tXZ;
    const lz = z0 + (z1 - z0) * tXZ;

    const ceilingY = profileTopY(lz, soleH, isHigh, collarTopY);
    const frontY = y0 + (ceilingY - y0) * Math.pow(wallFrac, 0.65) * (1 - Math.pow(vampFrac, 2.8))
      + (y1 - y0) * Math.pow(vampFrac, 2.8);
    const frontFinalY = frontY * (1 - sstep(0.82, 1.0, v)) + y1 * sstep(0.82, 1.0, v);
    const backFinalY = y0 + (y1 - y0) * v;

    let ly = backFinalY * (1 - frontMask) + frontFinalY * frontMask;
    ly += 0.0025 * Math.sin(wallFrac * Math.PI) * frontMask;

    return { lx, ly, lz };
  };

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const { lx, ly, lz } = evalUV(u, v);

      pos.push(side * lx, ly, lz);
      uv.push(u, v);

      const shinBlend = sstep(0.112, 0.155, ly);
      if (shinBlend <= 0.01) {
        jnt.push(...footJnt);
        wgt.push(...footWgt);
      } else if (shinBlend >= 0.99) {
        jnt.push(...ankleJnt);
        wgt.push(...ankleWgt);
      } else {
        jnt.push(footJnt[0], ankleJnt[0], 0, 0);
        wgt.push(1 - shinBlend, shinBlend, 0, 0);
      }
    }
  }

  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }

  // Padded inner collar lining tucked cleanly inside the ankle opening
  const rimOff = segV * row;
  const innerStart = pos.length / 3;
  for (let iu = 0; iu <= segU; iu++) {
    const src = rimOff + iu;
    const x = pos[src * 3], y = pos[src * 3 + 1], z = pos[src * 3 + 2];
    const cx = side * ankCx, cz = ankCz;
    pos.push(cx + (x - cx) * 0.84, y - 0.018, cz + (z - cz) * 0.84);
    uv.push(iu / segU, 1.0);
    jnt.push(jnt[src * 4], jnt[src * 4 + 1], jnt[src * 4 + 2], jnt[src * 4 + 3]);
    wgt.push(wgt[src * 4], wgt[src * 4 + 1], wgt[src * 4 + 2], wgt[src * 4 + 3]);
  }
  for (let iu = 0; iu < segU; iu++) {
    const a = rimOff + iu, b = a + 1, c = innerStart + iu, d = c + 1;
    if (side > 0) idx.push(a, b, c, b, d, c);
    else idx.push(a, c, b, b, c, d);
  }

  const mesh = {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    jnt: new Uint16Array(jnt),
    wgt: new Float32Array(wgt),
    idx: new Uint32Array(idx),
  };

  /**
   * Exact analytical surface height sampler on the front vamp for 100% flush, non-floating laces!
   * Finds the exact (u, v) on the generated upper mesh for a given (targetX, targetZ) via ray-triangle
   * intersection downward from +Y onto the actual mesh triangles!
   */
  const exactSurfaceY = (targetX, targetZ) => {
    let hitY = -Infinity;
    for (let t = 0; t < mesh.idx.length; t += 3) {
      const ia = mesh.idx[t] * 3, ib = mesh.idx[t + 1] * 3, ic = mesh.idx[t + 2] * 3;
      const ax = mesh.pos[ia], ay = mesh.pos[ia + 1], az = mesh.pos[ia + 2];
      const bx = mesh.pos[ib], by = mesh.pos[ib + 1], bz = mesh.pos[ib + 2];
      const cx = mesh.pos[ic], cy = mesh.pos[ic + 1], cz = mesh.pos[ic + 2];
      // Quick XZ AABB reject
      if (targetX < Math.min(ax, bx, cx) - 1e-5 || targetX > Math.max(ax, bx, cx) + 1e-5) continue;
      if (targetZ < Math.min(az, bz, cz) - 1e-5 || targetZ > Math.max(az, bz, cz) + 1e-5) continue;
      // 2D barycentric in XZ
      const v0x = cx - ax, v0z = cz - az;
      const v1x = bx - ax, v1z = bz - az;
      const v2x = targetX - ax, v2z = targetZ - az;
      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;
      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-12) continue;
      const inv = 1 / denom;
      const bu = (dot11 * dot02 - dot01 * dot12) * inv;
      const bv = (dot00 * dot12 - dot01 * dot02) * inv;
      if (bu >= -1e-4 && bv >= -1e-4 && bu + bv <= 1 + 1e-4) {
        const y = ay + bu * (cy - ay) + bv * (by - ay);
        if (y > hitY && y < collarTopY + 0.012) hitY = y;
      }
    }
    return hitY;
  };

  return { mesh, exactSurfaceY, evalUV };
}

/** Build crisp lace bars embedded directly into the exact ray-hit upper surface (0.0mm floating!). */
function buildEmbeddedLaces(side, exactSurfaceY, zList, jnt4, wgt4) {
  const tubes = [];
  for (const z of zList) {
    const cx = side * footCenterX(z);
    const halfW = 0.0185;
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const t = -1 + (2 * k) / 6;
      const px = cx + t * halfW;
      const sy = exactSurfaceY(px, z);
      if (sy === -Infinity) continue;
      // Seat tube center only +0.6mm above the exact triangle surface (with 1.8mm radius, bottom half is embedded!)
      pts.push([px, sy + 0.0006, z]);
    }
    if (pts.length >= 2) {
      tubes.push(makeSkinnedTube(pts, 0.0022, 0.0016, jnt4, wgt4, 6));
    }
  }
  return mergeMeshes(tubes);
}

/**
 * Build a solid 3D trim ribbon directly from the analytical upper surface `evalUV(u, v)`.
 * Computes exact finite-difference outward surface normals so every stripe, heel tab,
 * ankle strap, and collar band sits uniformly proud of the upper with crisp edges and
 * zero buried triangles or jagged clipping.
 */
function buildAnalyticalRibbon(
  side,
  evalUV,
  { mapUV, segS, segT, outOff, inOff, closedS = false },
  footJnt,
  footWgt,
  ankleJnt,
  ankleWgt
) {
  const epsU = 0.002;
  const epsV = 0.004;
  const sampleOutward = (u, v) => {
    const uu = ((u % 1) + 1) % 1;
    const vv = clamp(v, 0.001, 0.999);
    const p = evalUV(uu, vv);
    const pu1 = evalUV(((uu + epsU) % 1 + 1) % 1, vv);
    const pu0 = evalUV(((uu - epsU) % 1 + 1) % 1, vv);
    const pv1 = evalUV(uu, Math.min(1, vv + epsV));
    const pv0 = evalUV(uu, Math.max(0, vv - epsV));
    const dux = pu1.lx - pu0.lx, duy = pu1.ly - pu0.ly, duz = pu1.lz - pu0.lz;
    const dvx = pv1.lx - pv0.lx, dvy = pv1.ly - pv0.ly, dvz = pv1.lz - pv0.lz;
    // cross(dP/du, dP/dv) points strictly outward in left-foot coordinates
    let nx = duy * dvz - duz * dvy;
    let ny = duz * dvx - dux * dvz;
    let nz = dux * dvy - duy * dvx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    return { p, nx, ny, nz };
  };

  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  const pushSkin = (ly) => {
    const shinBlend = sstep(0.112, 0.155, ly);
    if (shinBlend <= 0.01) {
      jnt.push(...footJnt); wgt.push(...footWgt);
    } else if (shinBlend >= 0.99) {
      jnt.push(...ankleJnt); wgt.push(...ankleWgt);
    } else {
      jnt.push(footJnt[0], ankleJnt[0], 0, 0);
      wgt.push(1 - shinBlend, shinBlend, 0, 0);
    }
  };

  const grid = [];
  for (let it = 0; it <= segT; it++) {
    const t = it / segT;
    for (let is = 0; is <= segS; is++) {
      const s = is / segS;
      const [u, v] = mapUV(s, t);
      grid.push(sampleOutward(u, v));
    }
  }

  const row = segS + 1;

  // Outer shell vertices (+outOff)
  for (let it = 0; it <= segT; it++) {
    for (let is = 0; is <= segS; is++) {
      const { p, nx, ny, nz } = grid[it * row + is];
      const ly = p.ly + ny * outOff;
      pos.push(side * (p.lx + nx * outOff), ly, p.lz + nz * outOff);
      uv.push(is / segS, it / segT);
      pushSkin(ly);
    }
  }
  // Lazily emit tucked inner-border vertices (-inOff) only on the perimeter (no unused interior verts)
  const innerMap = new Map();
  const innerIdx = (it, is) => {
    const key = it * row + is;
    let vi = innerMap.get(key);
    if (vi === undefined) {
      const { p, nx, ny, nz } = grid[key];
      const ly = p.ly - ny * inOff;
      vi = pos.length / 3;
      pos.push(side * (p.lx - nx * inOff), ly, p.lz - nz * inOff);
      uv.push(is / segS, it / segT);
      pushSkin(ly);
      innerMap.set(key, vi);
    }
    return vi;
  };

  // Outer surface faces (inner back-face omitted: sealed inside the opaque upper)
  for (let it = 0; it < segT; it++) {
    for (let is = 0; is < segS; is++) {
      const a = it * row + is, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  // Bottom edge cap (it = 0)
  for (let is = 0; is < segS; is++) {
    const oa = is, ob = is + 1, ia = innerIdx(0, is), ib = innerIdx(0, is + 1);
    if (side > 0) idx.push(oa, ia, ob, ob, ia, ib);
    else idx.push(oa, ob, ia, ob, ib, ia);
  }
  // Top edge cap (it = segT)
  const topRow = segT * row;
  for (let is = 0; is < segS; is++) {
    const oa = topRow + is, ob = oa + 1, ia = innerIdx(segT, is), ib = innerIdx(segT, is + 1);
    if (side > 0) idx.push(oa, ob, ia, ob, ib, ia);
    else idx.push(oa, ia, ob, ob, ia, ib);
  }
  if (!closedS) {
    // Left edge cap (is = 0)
    for (let it = 0; it < segT; it++) {
      const oa = it * row, ob = oa + row, ia = innerIdx(it, 0), ib = innerIdx(it + 1, 0);
      if (side > 0) idx.push(oa, ob, ia, ob, ib, ia);
      else idx.push(oa, ia, ob, ob, ia, ib);
    }
    // Right edge cap (is = segS)
    for (let it = 0; it < segT; it++) {
      const oa = it * row + segS, ob = oa + row, ia = innerIdx(it, segS), ib = innerIdx(it + 1, segS);
      if (side > 0) idx.push(oa, ia, ob, ob, ia, ib);
      else idx.push(oa, ob, ia, ob, ib, ia);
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

/** Solve `evalUV(u, v).ly = targetY` via binary search so horizontal straps/collars stay perfectly level. */
function vForY(evalUV, u, targetY) {
  let lo = 0.01, hi = 0.999;
  for (let iter = 0; iter < 16; iter++) {
    const mid = (lo + hi) * 0.5;
    if (evalUV(u, mid).ly < targetY) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

/** Build crisp analytical double slanted side stripes, heel tab, ankle strap, and padded top collar. */
function buildShoeTrim(
  side,
  evalUV,
  { hasStripes, stripeVRange = [0.08, 0.84], hasHeelTab, collarBandH, ankleStrapY },
  footJnt,
  footWgt,
  ankleJnt,
  ankleWgt
) {
  const parts = [];
  if (hasStripes) {
    const [v0, v1] = stripeVRange;
    const halfW = 0.0115;
    // Double slanted stripes on outer sidewall (u ~ 0.25) and mirrored inner sidewall (u ~ 0.75)
    // Slant cleanly back toward the heel (u -> 0.5) as v rises from sole to collar
    const specs = [
      { uBot: 0.232, uTop: 0.284 },
      { uBot: 0.274, uTop: 0.326 },
    ];
    for (const { uBot, uTop } of specs) {
      // Outer sidewall
      parts.push(buildAnalyticalRibbon(side, evalUV, {
        mapUV: (s, t) => [uBot + (uTop - uBot) * t + (s - 0.5) * 2 * halfW, v0 + (v1 - v0) * t],
        segS: 2,
        segT: 10,
        outOff: 0.0028,
        inOff: 0.0012,
      }, footJnt, footWgt, ankleJnt, ankleWgt));
      // Inner sidewall (exact mirror across heel u = 0.5)
      const iBot = 1 - uBot;
      const iTop = 1 - uTop;
      parts.push(buildAnalyticalRibbon(side, evalUV, {
        mapUV: (s, t) => [iBot + (iTop - iBot) * t + (s - 0.5) * 2 * halfW, v0 + (v1 - v0) * t],
        segS: 2,
        segT: 10,
        outOff: 0.0028,
        inOff: 0.0012,
      }, footJnt, footWgt, ankleJnt, ankleWgt));
    }
  }
  if (hasHeelTab) {
    parts.push(buildAnalyticalRibbon(side, evalUV, {
      mapUV: (s, t) => [0.445 + s * 0.110, 0.54 + t * 0.42],
      segS: 6,
      segT: 4,
      outOff: 0.0028,
      inOff: 0.0012,
    }, footJnt, footWgt, ankleJnt, ankleWgt));
  }
  if (collarBandH) {
    // Padded collar wraps around the back and sides (u in [0.10, 0.90]), leaving the front tongue clean
    parts.push(buildAnalyticalRibbon(side, evalUV, {
      mapUV: (s, t) => {
        const u = 0.10 + s * 0.80;
        const yTop = evalUV(u, 0.998).ly;
        const y = (yTop - collarBandH) + t * (collarBandH - 0.0005);
        return [u, vForY(evalUV, u, y)];
      },
      segS: 28,
      segT: 2,
      outOff: 0.0034,
      inOff: 0.0014,
      closedS: false,
    }, footJnt, footWgt, ankleJnt, ankleWgt));
  }
  if (ankleStrapY) {
    // Horizontal ankle strap sits level around the upper ankle shaft, cleanly above the laces
    const [y0, y1] = ankleStrapY;
    parts.push(buildAnalyticalRibbon(side, evalUV, {
      mapUV: (s, t) => {
        const u = s;
        const y = y0 + (y1 - y0) * t;
        return [u, vForY(evalUV, u, y)];
      },
      segS: 32,
      segT: 2,
      outOff: 0.0032,
      inOff: 0.0014,
      closedS: true,
    }, footJnt, footWgt, ankleJnt, ankleWgt));
  }
  return mergeMeshes(parts);
}

/** Build a clean athletic slide (contoured footbed + arched forefoot strap) for one foot. */
function buildSlide(side, jnt4, wgt4) {
  const footbed = buildCupSole(side, 0.018, 0.005, jnt4, wgt4);
  const segU = 20, segZ = 8;
  const pos = [], uv = [], jnt = [], wgt = [], idx = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = 0.035 + tz * 0.080;
    const cx = footCenterX(z);
    const hw = soleHalfW(z, 0.004);
    const archH = 0.082 - 0.016 * tz;
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU;
      const ang = tu * Math.PI;
      pos.push(side * (cx - Math.cos(ang) * hw), 0.014 + Math.sin(ang) * archH, z);
      uv.push(tu, tz);
      jnt.push(...jnt4);
      wgt.push(...wgt4);
    }
  }
  const row = segU + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iz * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const outerCount = pos.length / 3;
  const thick = 0.006;
  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = 0.035 + tz * 0.080;
    const cx = footCenterX(z);
    const hw = soleHalfW(z, 0.004) - thick;
    const archH = 0.082 - 0.016 * tz - thick;
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU;
      const ang = tu * Math.PI;
      pos.push(side * (cx - Math.cos(ang) * hw), 0.014 + Math.sin(ang) * archH, z);
      uv.push(tu, tz);
      jnt.push(...jnt4);
      wgt.push(...wgt4);
    }
  }
  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = outerCount + iz * row + iu, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  for (const iz of [0, segZ]) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iz * row + iu, b = a + 1;
      const c = outerCount + iz * row + iu, d = c + 1;
      const flip = (iz === 0) !== (side > 0);
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  return mergeMeshes([
    footbed,
    { pos: new Float32Array(pos), uv: new Float32Array(uv), jnt: new Uint16Array(jnt), wgt: new Float32Array(wgt), idx: new Uint32Array(idx) },
  ]);
}

function getFootBones(tplGlb) {
  const map = new Map(tplGlb.json.skins[0].joints.map((ni, ji) => [tplGlb.json.nodes[ni].name, ji]));
  return {
    lFoot: map.get("LeftFoot") ?? 0,
    rFoot: map.get("RightFoot") ?? 0,
    lLeg: map.get("LeftLeg") ?? map.get("LeftFoot") ?? 0,
    rLeg: map.get("RightLeg") ?? map.get("RightFoot") ?? 0,
  };
}

// 1. shoes_sneaker (sleek anatomical low-top athletic sneaker)
{
  const name = "shoes_sneaker";
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${name}.glb`)));
  const b = getFootBones(tplGlb);
  const soles = [], uppers = [], trims = [], laces = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    const aj = [side > 0 ? b.lLeg : b.rLeg, 0, 0, 0], aw = [1, 0, 0, 0];
    soles.push(buildCupSole(side, 0.019, 0.002, fj, fw));
    const { mesh: up, exactSurfaceY, evalUV } = buildSneakerUpper(side, {
      soleH: 0.019,
      collarTopY: 0.096,
      isHigh: false,
      weltPad: 0.002,
    }, fj, fw, aj, aw);
    uppers.push(up);
    trims.push(buildShoeTrim(side, evalUV, {
      hasStripes: true,
      stripeVRange: [0.08, 0.84],
      hasHeelTab: true,
    }, fj, fw, aj, aw));
    laces.push(buildEmbeddedLaces(side, exactSurfaceY, [0.054, 0.070, 0.086, 0.102], fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, `${name}.glb`), name, tplGlb, [
    { material: "sole", mesh: mergeMeshes(soles) },
    { material: "primary", mesh: mergeMeshes(uppers) },
    { material: "secondary", mesh: mergeMeshes(trims) },
    { material: "laces", mesh: mergeMeshes(laces) },
  ]);
}

// 2. shoes_hightop (sleek anatomical basketball high-top)
{
  const name = "shoes_hightop";
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${name}.glb`)));
  const b = getFootBones(tplGlb);
  const soles = [], uppers = [], trims = [], laces = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    const aj = [side > 0 ? b.lLeg : b.rLeg, 0, 0, 0], aw = [1, 0, 0, 0];
    soles.push(buildCupSole(side, 0.021, 0.002, fj, fw));
    const { mesh: up, exactSurfaceY, evalUV } = buildSneakerUpper(side, {
      soleH: 0.021,
      collarTopY: 0.158,
      isHigh: true,
      weltPad: 0.002,
    }, fj, fw, aj, aw);
    uppers.push(up);
    trims.push(buildShoeTrim(side, evalUV, {
      hasStripes: true,
      stripeVRange: [0.06, 0.56],
      hasHeelTab: false,
      collarBandH: 0.013,
      ankleStrapY: [0.132, 0.144],
    }, fj, fw, aj, aw));
    laces.push(buildEmbeddedLaces(side, exactSurfaceY, [0.070, 0.080, 0.090, 0.100, 0.110], fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, `${name}.glb`), name, tplGlb, [
    { material: "sole", mesh: mergeMeshes(soles) },
    { material: "primary", mesh: mergeMeshes(uppers) },
    { material: "secondary", mesh: mergeMeshes(trims) },
    { material: "laces", mesh: mergeMeshes(laces) },
  ]);
}

// 3. shoes_boots
{
  const name = "shoes_boots";
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${name}.glb`)));
  const b = getFootBones(tplGlb);
  const soles = [], uppers = [], trims = [], laces = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    const aj = [side > 0 ? b.lLeg : b.rLeg, 0, 0, 0], aw = [1, 0, 0, 0];
    soles.push(buildCupSole(side, 0.023, 0.003, fj, fw));
    const { mesh: up, exactSurfaceY, evalUV } = buildSneakerUpper(side, {
      soleH: 0.023,
      collarTopY: 0.190,
      isHigh: true,
      weltPad: 0.003,
    }, fj, fw, aj, aw);
    uppers.push(up);
    trims.push(buildShoeTrim(side, evalUV, {
      hasStripes: false,
      hasHeelTab: false,
      collarBandH: 0.017,
    }, fj, fw, aj, aw));
    laces.push(buildEmbeddedLaces(side, exactSurfaceY, [0.056, 0.068, 0.080, 0.092, 0.104], fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, `${name}.glb`), name, tplGlb, [
    { material: "sole", mesh: mergeMeshes(soles) },
    { material: "primary", mesh: mergeMeshes(uppers) },
    { material: "secondary", mesh: mergeMeshes(trims) },
    { material: "laces", mesh: mergeMeshes(laces) },
  ]);
}

// 4. shoes_slides
{
  const name = "shoes_slides";
  const tplGlb = readGlb(readFileSync(join(ASSETS, `${name}.glb`)));
  const b = getFootBones(tplGlb);
  const slides = [];
  for (const side of [1, -1]) {
    const fj = [side > 0 ? b.lFoot : b.rFoot, 0, 0, 0], fw = [1, 0, 0, 0];
    slides.push(buildSlide(side, fj, fw));
  }
  writeMultiPartGlb(join(ASSETS, `${name}.glb`), name, tplGlb, [
    { material: "primary", mesh: mergeMeshes(slides) },
  ]);
}
