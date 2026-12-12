/**
 * Garment templates. A template is a silhouette; catalog items pick a
 * template and colours, so "MVP Jersey" and "Flame Jersey" share one model.
 *
 * Skinned clothing is the body's own surface pushed out by a layer offset and
 * cut to a region (sleeve ends, hems, necklines), so it follows the real
 * silhouette and takes the body's skin weights. Headwear is fitted to the
 * shared fit volumes in fit.mjs. Rigid wearables are authored in their
 * socket's space (rig.SOCKETS) and placed by their attachment (attachments.mjs).
 *
 * Part kinds:
 *   cloth(material, field, box, opts)   skinned, meshed from a distance field
 *   rigid(material, field, box, opts)   on the template's socket, meshed from a field
 *   built(material, build, opts)        on the socket, built from primitives (MeshBuilder)
 *
 * Material names are the tint contract the runtime understands: primary,
 * secondary, primary_dark, secondary_dark, metal, lens, sole, laces, plastic.
 */
import { LAYER_OFFSET as L, REST, sideBone as B } from "./rig.mjs";
import { bodyD, drapeD, EAR_C, EYE, faceSurfaceZ, headD, limbParam, PARTS } from "./character.mjs";
import { arm, leg, sgn } from "./anatomy.mjs";
import { coverage, CUP, cupCentre, edgeAngle, HAT_FIT, hatInnerD, polar, R_MEAN, scalpD } from "./fit.mjs";
import { noise3 } from "./hair.mjs";
import * as THREE from "three";
import { ellipsoid, torus, tube } from "./geometry.mjs";
import { clamp, gauss, sdCone, sdEllipsoid, sdRoundBox, smax, smin, sstep } from "./sdf.mjs";

const SIDES = ["L", "R"];
const lerp = (a, b, t) => a + (b - a) * t;

const cloth = (material, field, box, opts = {}) => ({ material, kind: "skinned", field, box, h: opts.h ?? 0.0026, keep: opts.keep ?? null, ao: opts.ao ?? true, error: opts.error ?? 0.0004, tris: opts.tris ?? 12000, look: opts.look ?? null });
const rigid = (material, field, box, opts = {}) => ({ material, kind: "rigid", field, box, h: opts.h ?? 0.0012, keep: opts.keep ?? null, ao: opts.ao ?? true, error: opts.error ?? 0.0003, tris: opts.tris ?? 7000, look: opts.look ?? null });
const built = (material, build, opts = {}) => ({ material, kind: "built", build, skinned: opts.skinned ?? false });

/* ── regions (negative inside the garment) ───────────────────────────────── */

const ARM_LEN = arm("L").arcLength;
const LEG_LEN = leg("L").arcLength;

/** Signed distance along an arm past parameter t1 (positive = beyond, i.e. cut), for points on an arm. */
function armPast(t1, x, y, z, slack = 0) {
  for (const s of SIDES) {
    if (sgn(s) * x < 0.1 || y < 0.7) continue;
    const p = limbParam("arm", s, x, y, z);
    if (p.t < 0 || p.d > PARTS.torsoD(x, y, z) + slack) continue;
    return (p.t - t1) * ARM_LEN;
  }
  return -1;
}

/** Same for the legs (t: 0 hip → 1 ankle). */
function legPast(t1, x, y, z) {
  for (const s of SIDES) {
    if (sgn(s) * x < -0.02 || y > 1.0) continue;
    const p = limbParam("leg", s, x, y, z);
    if (p.t < 0 || p.t < 0.08) continue;
    return (p.t - t1) * LEG_LEN;
  }
  return -1;
}

/** Arm parameter for points on an arm, else -1. */
function armT(x, y, z) {
  for (const s of SIDES) {
    if (sgn(s) * x < 0.1 || y < 0.7) continue;
    const p = limbParam("arm", s, x, y, z);
    if (p.t >= 0 && p.d < PARTS.torsoD(x, y, z)) return p.t;
  }
  return -1;
}
/** Continuous signed distance across the torso/arm seam (negative on arm, positive on torso). */
function armSeam(x, y, z) {
  const s = x >= 0 ? "L" : "R";
  return 0.5 * (PARTS.armD(s, x, y, z) - PARTS.torsoD(x, y, z));
}
function legT(x, y, z) {
  for (const s of SIDES) {
    if (sgn(s) * x < -0.02 || y > 1.02) continue;
    const p = limbParam("leg", s, x, y, z);
    if (p.t >= 0.06) return p.t;
  }
  return -1;
}

/**
 * Neck opening: a soft cylinder around the neck, open above `front` at the
 * front and `back` at the back. `vee` deepens it to a V at the front.
 * Returns a region term (positive inside the opening = no cloth).
 */
function neckOpening({ r = 0.07, front = 1.42, back = 1.45, vee = 0 }, x, y, z) {
  const zc = -0.012;
  const radial = Math.hypot(x, (z - zc) * 0.92);
  const fz = sstep(-0.06, 0.06, z);
  let yOpen = lerp(back, front, fz);
  if (vee) yOpen = Math.min(yOpen, front - vee + 1.6 * Math.abs(x)) * fz + yOpen * (1 - fz);
  return -Math.max(radial - r, yOpen - y);
}

/** Distance of a point from the edge of a neck opening (for collar bands), capped above the neckline so the cylinder wall never clips the jaw. */
function collarBand(o, x, y, z, width) {
  return Math.max(Math.abs(neckOpening(o, x, y, z)) - width, y - (o.back + width + 0.015));
}

/** A top's offset: `off`, plus the waist allowance as it comes down over the bottoms' waistband. */
const overWaist = (off) => (x, y, z) => off + L.waist * sstep(1.06, 0.99, y);

/** Snug top offset: hugs shoulders and neckline naturally while keeping waist clearance over bottoms. */
function shirtOff(base, { collarPinch = 0.003 } = {}) {
  return (x, y, z) => {
    const waistBoost = Math.max(L.waist, L.top + L.waist - base) * sstep(1.06, 0.99, y);
    const neckR = Math.hypot(x, (z + 0.012) * 0.92);
    const collar = sstep(1.36, 1.43, y) * sstep(0.16, 0.095, neckR);
    return base + waistBoost - collarPinch * collar;
  };
}

/**
 * Tightens cloth right inside the armpit crease (between the inner arm and side
 * of the torso below y = 1.35) so sleeves stay cleanly separated from the torso
 * instead of fusing into a webbed wing when the arms rest or lift.
 */
function armpitPinch(x, y, z) {
  const ax = Math.abs(x);
  if (ax < 0.1 || y < 1.1 || y > 1.30 || z < -0.09 || z > 0.03) return 0;
  const s = x >= 0 ? "L" : "R";
  const t = PARTS.torsoD(x, y, z);
  const a = PARTS.armD(s, x, y, z);
  const seam = sstep(0.045, 0.005, Math.abs(t - a));
  const yMask = sstep(1.12, 1.18, y) * sstep(1.28, 1.23, y);
  const zMask = sstep(0.025, -0.01, z);
  return seam * yMask * zMask;
}

/** A garment field: the body pushed out by `off`, intersected with `region`. */
function inflate(off, region, { hands = false, feet = false, k = 0.004, detail = null, drape = drapeD } = {}) {
  return (x, y, z) => {
    const r = region(x, y, z);
    if (r > 0.03) return r; // far outside the region: cheap early out
    const o = typeof off === "function" ? off(x, y, z) : off;
    const p = armpitPinch(x, y, z);
    let b = bodyD(x, y, z, { hands, feet });
    if (drape) b = smin(b, drape(x, y, z) + 0.04 * p, 0.01 * (1 - 0.8 * p));
    let d = b - o * (1 - 0.15 * p);
    if (detail) d -= detail(x, y, z);
    return smax(d, r, k);
  };
}

/** Rib knit: fine grooves around a cuff or band. */
const rib = (x, z, n = 70, depth = 0.0008) => depth * Math.abs(Math.sin(Math.atan2(x, z) * n));
/** Gentle fabric folds, so cloth doesn't read as painted on. */
const folds = (x, y, z, amp = 0.0011, f = 38) => amp * noise3(x * f, y * f * 0.7, z * f);

const TOP_BOX = [[-0.5, 0.82, -0.19], [0.5, 1.56, 0.21]];
const BOTTOM_BOX = [[-0.25, 0.0, -0.2], [0.25, 1.06, 0.2]];
const SHOE_BOX = [[-0.22, -0.01, -0.14], [0.22, 0.22, 0.25]];

/* ── tops ────────────────────────────────────────────────────────────────── */

const CREW = { r: 0.086, front: 1.402, back: 1.452 };

function torsoAndSleeves({ off, hem, sleeve, neck, extra = null }) {
  return (x, y, z) => {
    let r = hem - y;
    r = Math.max(r, neckOpening(neck, x, y, z));
    if (sleeve !== null) r = Math.max(r, armPast(sleeve, x, y, z));
    if (extra) r = Math.max(r, extra(x, y, z));
    return r;
  };
}

function sleeveBand(t0, t1, x, y, z) {
  const t = armT(x, y, z);
  if (t < 0) return 1;
  return Math.max((t0 - t) * ARM_LEN, (t - t1) * ARM_LEN);
}

const tee = (off, hem, sleeve) =>
  inflate(off, torsoAndSleeves({ off, hem, sleeve, neck: CREW }), { detail: (x, y, z) => folds(x, y, z) - 0.002 * sstep(sleeve * 0.75, sleeve, Math.max(0, armT(x, y, z))) * 0 });

/* Jersey: sleeveless, deep armholes, V-neck, side panels and a number. */
const JERSEY_NECK = { r: 0.09, front: 1.4, back: 1.452, vee: 0.075 };
function armhole(x, y, z) {
  const sx = Math.abs(x);
  // Smooth continuous armhole cutout so marching cubes never tears jagged holes along the shoulder.
  const xa = 0.134 + 0.026 * sstep(1.22, 1.42, y) - 0.01 * gauss(y, 1.26, 0.045);
  const sideCut = (sx - xa) * sstep(1.12, 1.18, y) - 0.08 * (1 - sstep(1.12, 1.18, y));
  return Math.max(sideCut, armPast(0.01, x, y, z));
}
/** "10" in chunky block digits on the chest and back: 2D field in (u, v) metres. */
function numberD(u, v) {
  const seg = (cx, cy, hx, hy) => sdRoundBox(u - cx, v - cy, 0, hx, hy, 1, 0.006);
  const one = Math.min(seg(-0.042, 0, 0.0095, 0.052), seg(-0.052, 0.04, 0.012, 0.009));
  const zero = Math.max(seg(0.03, 0, 0.034, 0.052), -sdRoundBox(u - 0.03, v, 0, 0.014, 0.032, 1, 0.006));
  return Math.min(one, zero);
}
const jerseyRegion = (x, y, z) => Math.max(0.915 - y, neckOpening(JERSEY_NECK, x, y, z), armhole(x, y, z));
const sidePanel = (x, y, z) => Math.abs(z - 0.0) - 0.035 - 0.012 * sstep(1.2, 0.95, y);

/* Hoodie: hood behind the neck, kangaroo pocket, drawstrings, ribbed cuffs and hem. */
const HOOD_NECK = { r: 0.09, front: 1.42, back: 1.465 };
function hoodD(x, y, z) {
  // Flat draped resting hood laying naturally down the upper back with a soft collar fold
  // (replaces the puffy neck-pillow ellipsoid and stays sleek under outerwear).
  const ax = Math.abs(x);
  if (y < 1.34 || y > 1.49 || ax > 0.14 || z > 0.04) return 0.05;
  const base = smin(bodyD(x, y, z), drapeD(x, y, z), 0.012);
  // Sleek 14.5 mm flat drape over the upper back (clears outerwear) rising softly to a 22 mm fold behind the neck.
  const thick = 0.0142 + 0.0082 * sstep(1.415, 1.458, y) - 0.0018 * gauss(x, 0, 0.026) * sstep(1.45, 1.38, y);
  const halfW = 0.106 - 0.024 * sstep(1.445, 1.365, y);
  const yBot = 1.368 + 0.024 * Math.min(1.2, (ax / Math.max(0.05, halfW)) ** 2);
  const zFront = 0.006 - 0.050 * sstep(0.098, 0.0, ax) - 0.032 * sstep(1.43, 1.37, y);
  const reg = Math.max(ax - halfW, y - 1.468, yBot - y, z - zFront);
  let d = smax(base - thick, reg, 0.008);
  d = smax(d, -(bodyD(x, y, z) - 0.008), 0.005);
  d = smax(d, -(scalpD(x, y, z) - 0.004), 0.005);
  return d;
}
function pocketRegion(x, y, z) {
  if (z < 0) return 1;
  const ax = Math.abs(x);
  const top = 1.075 - 0.0, bot = 0.945;
  const w = 0.11 - 0.035 * sstep(bot + 0.03, top, y); // slanted hand openings
  return Math.max(ax - w, y - top, bot - y);
}

/* ── outerwear ───────────────────────────────────────────────────────────── */

const JACKET_NECK = { r: 0.089, front: 1.418, back: 1.458 };
const zipLine = (x, y, z) => Math.max(Math.abs(x) - 0.0036, -z);
const JACKET_BASE = 0.0185;

/** Tailored outerwear offset: hugs the neckline and shoulders naturally and tapers sleeves toward the wrist while clearing slimmed tops underneath. */
function jacketOff(base = JACKET_BASE, { shoulderTrim = 0.0018, sleeveTaper = 0.0014, collarPinch = 0.0034 } = {}) {
  const withWaist = overWaist(base);
  return (x, y, z) => {
    const ax = Math.abs(x);
    const neckR = Math.hypot(x, (z + 0.012) * 0.92);
    const collar = sstep(1.36, 1.43, y) * sstep(0.16, 0.095, neckR);
    const sh = sstep(1.32, 1.44, y) * sstep(0.1, 0.21, ax);
    const at = Math.max(0, armT(x, y, z));
    const tap = sstep(0.35, 0.92, at);
    return withWaist(x, y, z) - collarPinch * collar - shoulderTrim * sh - sleeveTaper * tap;
  };
}

function standCollar(off = JACKET_BASE, height = 0.026) {
  // A snug rib-knit collar seated cleanly on the tailored jacket neckline.
  return (x, y, z) => {
    const o = JACKET_NECK;
    const zc = -0.012;
    const radial = Math.hypot(x, (z - zc) * 0.92);
    const fz = sstep(-0.06, 0.06, z);
    const y0 = lerp(o.back, o.front, fz);
    const ring = Math.abs(radial - (o.r + off * 0.22)) - 0.005;
    let d = smax(ring, Math.max(y0 - 0.015 - y, y - (y0 + height)), 0.0025);
    d = smax(d, -(bodyD(x, y, z) - 0.003), 0.003);
    return d - rib(x, z, 48, 0.00035);
  };
}

const quilt = (y, pitch = 0.062, depth = 0.0075) => depth * (1 - Math.pow(Math.abs(Math.cos((Math.PI * y) / pitch)), 0.35));

/* ── bottoms ─────────────────────────────────────────────────────────────── */

const WAIST = 1.005;
/** Bottoms hang from the hips without webbing across the crotch: smooth ramp avoids a hard shelf at the fly. */
const hipDrape = (x, y, z) => {
  const t = sstep(0.89, 0.975, y);
  if (t <= 0) return 0.1;
  return drapeD(x, y, z) + (1 - t) * 0.06;
};
function bottomsRegion(legEnd, waist = WAIST) {
  return (x, y, z) => Math.max(y - waist, legPast(legEnd, x, y, z));
}
function legBand(t0, t1, x, y, z) {
  const t = legT(x, y, z);
  if (t < 0) return 1;
  return Math.max((t0 - t) * LEG_LEN, (t - t1) * LEG_LEN);
}
/** Outer side of a leg: positive away from the stripe. */
function legStripe(x, y, z, half = 0.009) {
  for (const s of SIDES) {
    if (sgn(s) * x < 0.02) continue;
    const p = limbParam("leg", s, x, y, z);
    if (p.t < 0) continue;
    const c = leg(s)(clamp(p.t, 0, 1)).c;
    const a = Math.atan2(z - c.z, (x - c.x) * sgn(s)); // 0 = straight out to the side
    return Math.abs(a) * 0.08 - half;
  }
  return 1;
}

/* ── shoes ───────────────────────────────────────────────────────────────── */

const footLocal = (s, x, y, z) => [(x - REST[B("Foot", s)][0]) * sgn(s), y, z]; // lx: + outward

const LOW_SHOE_COLLAR = (zz) => 0.098 + 0.03 * sstep(0.02, 0.1, zz) + 0.01 * sstep(-0.02, -0.06, zz);
const HIGH_SHOE_COLLAR = (zz) => 0.175 - 0.012 * sstep(0.0, 0.06, zz);

const shoeSpring = (z) => 0.006 * sstep(0.115, 0.185, z) + 0.002 * sstep(-0.025, -0.065, z);

/** Shared sleek athletic shoe last used by both upper and sole so they mate with zero overhang. */
function shoeLast(s, x, y, z) {
  const [lx] = footLocal(s, x, y, z);
  const foot = PARTS.footD(s, x, y, z);
  const toe = sdEllipsoid(lx - 0.001, y - 0.027, z - 0.112, 0.041, 0.02, 0.052);
  return smin(foot, toe, 0.016);
}

function shoeUpper(s, x, y, z, collar) {
  let foot = shoeLast(s, x, y, z);
  // The ankle, so the collar wraps it.
  const lg = limbParam("leg", s, x, y, z);
  if (lg.t > 0.8) foot = smin(foot, lg.d + 0.003, 0.028);
  let d = foot - L.shoes;
  d = smax(d, y - collar(z), 0.011);
  // The sole carries the bottom ~2.1 cm (with gentle toe spring matching soleD).
  d = smax(d, 0.021 + shoeSpring(z) - y, 0.004);
  return d;
}

const upperTop = new Map();
/** Height of a shoe upper's top surface at (x, z) — where laces sit. */
function upperY(s, z, collar) {
  const key = `${s}:${z.toFixed(4)}:${collar}`;
  if (upperTop.has(key)) return upperTop.get(key);
  const x = REST[B("Foot", s)][0] - sgn(s) * 0.001;
  const c = collar === "high" ? HIGH_SHOE_COLLAR : LOW_SHOE_COLLAR;
  let y = 0.22;
  for (let i = 0; i < 400; i++) {
    const d = shoeUpper(s, x, y, z, c);
    if (d < 0.0002) break;
    y -= Math.max(0.0003, d * 0.8);
  }
  upperTop.set(key, y);
  return y;
}

function soleD(s, x, y, z) {
  const yy = y - shoeSpring(z);
  // Footprint matches the exact shoe last + 3.6 mm welt so the upper never overhangs the sole.
  const print = shoeLast(s, x, 0.024, z) - (L.shoes + 0.0036);
  let d = smax(print, Math.abs(yy - 0.0125) - 0.0125, 0.0042);
  d -= 0.0011 * sstep(0.0038, 0.0, Math.abs(yy - 0.019)); // crisp midsole foxing line
  return d;
}

function lacesD(s, x, y, z, from, to, n, collar = "low") {
  const cx = REST[B("Foot", s)][0] - sgn(s) * 0.001;
  let d = 1;
  for (let i = 0; i < n; i++) {
    const zz = lerp(from, to, i / (n - 1));
    // Seat laces flush into the upper surface so they never float above the vamp.
    const yy = upperY(s, zz, collar) - 0.0004;
    d = Math.min(d, sdRoundBox(x - cx, y - yy - 0.16 * (z - zz), z - zz, 0.02, 0.003, 0.0046, 0.0024));
  }
  return d;
}

function shoeStripe(s, x, y, z) {
  const [lx] = footLocal(s, x, y, z);
  if (Math.abs(lx) < 0.02) return 1;
  // Two parallel slanted bands on each side of the shoe.
  const u = z + 0.55 * (y - 0.03);
  const a = Math.abs(u - 0.035) - 0.0075;
  const b = Math.abs(u - 0.062) - 0.0075;
  return Math.max(Math.min(a, b), 0.022 - y, y - 0.085);
}

/* ── headwear ────────────────────────────────────────────────────────────── */

/** A hat shell: from the fit mode's inner surface out by `thick`, inside its coverage, rounded at the edge. */
function hatShell(mode, thick, { extra = 0 } = {}) {
  return (x, y, z) => {
    const { u, v } = coverage(mode, x, y, z);
    const inner = scalpD(x, y, z) - HAT_FIT[mode].hatGap(v);
    const t = thick + (typeof extra === "function" ? extra(x, y, z, v) : extra);
    const d = Math.max(inner - t, -inner);
    return smax(d, -u, 0.0025);
  };
}

/** Polar angle of the cap's front edge, for the brim. */
const CAP = HAT_FIT.capped;
function capBrimD(x, y, z) {
  if (z < 0.0 || y < 1.6 || y > 1.78) return 0.05;
  // Anchor the brim directly to the crown's own coverage edge (`u`), so it welds cleanly into
  // the front wall from center forehead to both temples regardless of forehead fullness.
  const { u } = coverage("capped", x, y, z);
  const sd = scalpD(x, y, z);
  const hOut = Math.max(0, sd - CAP.hatGap(1) - 0.001);
  const pitch = Math.tan(0.22);
  const curl = 2.8;
  const plane = (u - 0.004) + pitch * hOut + curl * x * x * sstep(0.0, 0.045, hOut);
  const thick = Math.abs(plane) - 0.0034;
  // Outline: a D-shape — anchored inside the crown's front wall, ellipse at the front.
  const reach = Math.hypot(x / 0.104, (z - 0.088) / 0.122) - 1;
  const inner = -(sd - CAP.hatGap(1) + 0.0015);
  const outline = Math.max(reach * 0.09, -z + 0.045);
  return smax(smax(thick, outline, 0.004), inner, 0.003);
}

/* ── fabric textures (normal-map detail, bake.mjs) ───────────────────────── */

/** Around-the-body arc coordinate for patterns: metres along the surface, roughly. */
const around = (x, z) => Math.atan2(x, z + 0.012) * 0.14;
const TEXTURE = {
  /** Plain cotton jersey: a faint irregular slub. */
  cotton: (x, y, z) => 0.00009 * noise3(x * 260, y * 260, z * 260),
  /** Athletic mesh: a grid of small perforations. */
  mesh: (x, y, z) => {
    const p = 0.0048;
    const u = around(x, z) / p, v = y / p + 0.5 * (Math.round(around(x, z) / p) & 1);
    const d = Math.hypot(u - Math.round(u), v - Math.round(v)) * p;
    return -0.00045 * sstep(0.0013, 0.0007, d);
  },
  /** Brushed fleece: soft, uneven pile. */
  fleece: (x, y, z) => 0.00016 * noise3(x * 220, y * 220, z * 220),
  /** Nylon shell: fine crinkles. */
  nylon: (x, y, z) => 0.00018 * (noise3(x * 140, y * 90, z * 140) + 0.5 * noise3(x * 300 + 3, y * 300, z * 300)),
  /** Twill (denim, canvas): diagonal wales. */
  twill: (x, y, z) => 0.00012 * Math.sin((2 * Math.PI * (around(x, z) * 0.8 + y)) / 0.0045) + 0.00006 * noise3(x * 300, y * 300, z * 300),
  /** Knit: rows of stitches over the ribs. */
  knit: (x, y, z) => 0.00028 * Math.abs(Math.sin((Math.PI * y) / 0.0042 + 1.4 * Math.abs(Math.sin(Math.atan2(x, z) * 56)))),
};

/* ── the templates ───────────────────────────────────────────────────────── */

/**
 * `hides`: body regions the garment covers completely, so the runtime stops
 * drawing that skin (measured by `fitcheck.mjs --hides`, which also fails the
 * build if a garment stops covering a region it claims).
 */
export const TEMPLATES = {
  /* ── tops ── */
  top_tee: {
    slot: "top",
    hides: ["shoulders", "chest", "abdomen", "upperArms"],
    look: "cotton",
    texture: TEXTURE.cotton,
    parts: [
      cloth("primary", inflate(shirtOff(0.0068), torsoAndSleeves({ hem: 0.925, sleeve: 0.36, neck: CREW }), { detail: (x, y, z) => folds(x, y, z, 0.0008, 40) }), TOP_BOX),
      cloth("secondary", inflate(shirtOff(0.0068 + 0.0019), (x, y, z) => Math.max(collarBand(CREW, x, y, z, 0.0075), -neckOpening(CREW, x, y, z))), TOP_BOX, { h: 0.0018 }),
      cloth("secondary", inflate(0.0068 + 0.0019, (x, y, z) => sleeveBand(0.335, 0.36, x, y, z)), TOP_BOX, { h: 0.002 }),
    ],
  },
  top_longsleeve: {
    slot: "top",
    hides: ["shoulders", "chest", "abdomen", "upperArms", "elbows"],
    look: "cotton",
    texture: TEXTURE.cotton,
    parts: [
      cloth("primary", inflate(shirtOff(0.0068), torsoAndSleeves({ hem: 0.925, sleeve: 0.95, neck: CREW }), { detail: (x, y, z) => folds(x, y, z, 0.0008, 40) + 0.0005 * gauss(armT(x, y, z), 0.55, 0.05) * Math.sin(y * 260) }), TOP_BOX),
      cloth("secondary", inflate(shirtOff(0.0068 + 0.0019), (x, y, z) => Math.max(collarBand(CREW, x, y, z, 0.0075), -neckOpening(CREW, x, y, z))), TOP_BOX, { h: 0.0018 }),
      cloth("secondary", inflate(0.0068 + 0.0019, (x, y, z) => sleeveBand(0.89, 0.95, x, y, z), { detail: (x, y, z) => -rib(x - 0.3 * Math.sign(x), z, 50, 0.0006) }), TOP_BOX, { h: 0.002 }),
    ],
  },
  top_jersey: {
    slot: "top",
    hides: [],
    look: "mesh",
    texture: TEXTURE.mesh,
    parts: [
      // Solid continuous jersey shell (no split seam along side panels).
      cloth("primary", inflate(shirtOff(0.0082), jerseyRegion, { detail: (x, y, z) => folds(x, y, z, 0.0008, 40) }), TOP_BOX),
      // Raised side panels layered cleanly over the primary body.
      cloth("secondary", inflate(shirtOff(0.0082 + 0.0020), (x, y, z) => Math.max(jerseyRegion(x, y, z), sidePanel(x, y, z), 0.08 - Math.abs(x))), TOP_BOX, { h: 0.0022 }),
      // Trim around the neck and armholes.
      cloth("secondary", inflate(shirtOff(0.0082 + 0.0022), (x, y, z) => Math.max(Math.min(Math.abs(neckOpening(JERSEY_NECK, x, y, z)) - 0.0085, Math.abs(armhole(x, y, z)) - 0.0085), 0.915 - y, neckOpening(JERSEY_NECK, x, y, z), armhole(x, y, z))), TOP_BOX, { h: 0.0018 }),
      // Number, front and back.
      cloth("secondary", inflate(shirtOff(0.0082 + 0.0022), (x, y, z) => {
        if (Math.abs(z) < 0.04) return 1;
        const u = z > 0 ? x : -x; // reads left-to-right from the front, and from behind
        return Math.max(numberD(u, y - (z > 0 ? 1.205 : 1.24)), jerseyRegion(x, y, z));
      }), [[-0.13, 1.1, -0.2], [0.13, 1.33, 0.2]], { h: 0.0016 }),
    ],
  },
  top_hoodie: {
    slot: "top",
    hides: ["shoulders", "chest", "abdomen", "upperArms", "elbows"],
    look: "fleece",
    texture: TEXTURE.fleece,
    parts: [
      cloth("primary", inflate(shirtOff(0.0108), torsoAndSleeves({ hem: 0.913, sleeve: 0.915, neck: HOOD_NECK }), { detail: (x, y, z) => folds(x, y, z, 0.0012, 32) }), TOP_BOX),
      cloth("primary", hoodD, [[-0.16, 1.30, -0.18], [0.16, 1.50, 0.05]], { h: 0.0022 }),
      cloth("primary_dark", inflate(shirtOff(0.0108 + 0.0024), (x, y, z) => Math.max(pocketRegion(x, y, z), 0.913 - y)), [[-0.15, 0.92, 0.0], [0.15, 1.1, 0.18]], { h: 0.002 }),
      cloth("primary_dark", inflate(0.0108 + 0.0024, (x, y, z) => sleeveBand(0.865, 0.92, x, y, z), { detail: (x, y, z) => -rib(x - 0.3 * Math.sign(x), z, 50, 0.0007) }), TOP_BOX, { h: 0.002 }),
      cloth("primary_dark", inflate(overWaist(0.0108 + 0.0018), (x, y, z) => Math.max(y - 0.942, 0.912 - y, neckOpening(HOOD_NECK, x, y, z)), { detail: (x, y, z) => -rib(x, z, 120, 0.0007) }), [[-0.22, 0.87, -0.17], [0.22, 0.98, 0.18]], { h: 0.002 }),
      built("secondary", (b) => {
        for (const s of [1, -1]) {
          const x = 0.032 * s;
          const z0 = 0.08;
          // Seat drawstrings cleanly on top of the hoodie chest while staying inside zipped outerwear on all frames.
          const raw = [
            [x, 1.425, z0],
            [x * 1.02, 1.404, z0 + 0.015],
            [x * 1.04, 1.384, z0 + 0.025],
            [x * 1.05, 1.365, z0 + 0.031],
            [x * 1.06, 1.348, z0 + 0.033],
          ];
          const pts = raw.map((p) => onBody(p, 0.0108 - 0.0008));
          tube(b, pts.map((c) => ({ c, rx: 0.0026, rz: 0.0011, w: { Spine2: 1 } })), { steps: 8, radial: 8, capEnd: true });
          ellipsoid(b, { c: pts[pts.length - 1].map((v, i) => v + [0, -0.0068, -0.0004][i]), r: [0.0028, 0.0064, 0.0011], rows: 6, cols: 10, w: { Spine2: 1 } });
        }
      }, { skinned: true }),
    ],
  },

  /* ── outerwear ── */
  outerwear_bomber: {
    slot: "outerwear",
    hides: ["shoulders", "chest", "abdomen", "elbows"],
    look: "nylon",
    texture: TEXTURE.nylon,
    parts: [
      cloth("primary", inflate(jacketOff(JACKET_BASE), torsoAndSleeves({ hem: 0.93, sleeve: 0.93, neck: JACKET_NECK }), { detail: (x, y, z) => folds(x, y, z, 0.0011, 30) }), TOP_BOX, { h: 0.0028 }),
      cloth("primary_dark", inflate(overWaist(JACKET_BASE + 0.0024), (x, y, z) => Math.max(y - 0.955, 0.908 - y), { detail: (x, y, z) => -rib(x, z, 110, 0.0008) }), [[-0.24, 0.88, -0.19], [0.24, 1.0, 0.2]], { h: 0.0022 }),
      cloth("primary_dark", inflate(jacketOff(JACKET_BASE + 0.0020), (x, y, z) => sleeveBand(0.885, 0.95, x, y, z), { detail: (x, y, z) => -rib(x - 0.3 * Math.sign(x), z, 50, 0.0007) }), TOP_BOX, { h: 0.0022 }),
      cloth("primary_dark", standCollar(JACKET_BASE, 0.024), [[-0.14, 1.39, -0.13], [0.14, 1.53, 0.13]], { h: 0.0018 }),
      cloth("metal", inflate(overWaist(JACKET_BASE + 0.0024), (x, y, z) => Math.max(zipLine(x, y, z), 0.92 - y, y - 1.445)), [[-0.02, 0.9, 0.05], [0.02, 1.48, 0.22]], { h: 0.0012 }),
      // Utility pocket on the left sleeve.
      cloth("primary_dark", inflate(jacketOff(JACKET_BASE + 0.0022), (x, y, z) => {
        if (x < 0.15) return 1;
        const t = armT(x, y, z);
        if (t < 0) return 1;
        return Math.max(Math.abs(t - 0.24) * ARM_LEN - 0.028, Math.abs(z - 0.0) - 0.022);
      }), [[0.15, 1.15, -0.08], [0.32, 1.38, 0.08]], { h: 0.0018 }),
    ],
  },
  outerwear_varsity: {
    slot: "outerwear",
    hides: ["chest", "abdomen", "elbows"],
    look: "suede",
    parts: [
      cloth("primary", inflate(jacketOff(JACKET_BASE), torsoAndSleeves({ hem: 0.93, sleeve: null, neck: JACKET_NECK, extra: (x, y, z) => -armSeam(x, y, z) - 0.016 }), { detail: (x, y, z) => folds(x, y, z, 0.0011, 30) }), TOP_BOX, { h: 0.0028 }),
      cloth("secondary", inflate(jacketOff(JACKET_BASE + 0.0032), (x, y, z) => Math.max(armSeam(x, y, z) - 0.002, armPast(0.93, x, y, z), neckOpening(JACKET_NECK, x, y, z)), { detail: (x, y, z) => folds(x, y, z, 0.0011, 30) }), TOP_BOX, { h: 0.0028, look: "leather" }),
      cloth("primary_dark", inflate(overWaist(JACKET_BASE + 0.0024), (x, y, z) => Math.max(y - 0.955, 0.908 - y), { detail: (x, y, z) => -rib(x, z, 110, 0.0008) - 0.0014 * gauss(y, 0.932, 0.0035) }), [[-0.24, 0.88, -0.19], [0.24, 1.0, 0.2]], { h: 0.0018 }),
      cloth("primary_dark", inflate(jacketOff(JACKET_BASE + 0.0036), (x, y, z) => sleeveBand(0.885, 0.95, x, y, z), { detail: (x, y, z) => -rib(x - 0.3 * Math.sign(x), z, 50, 0.0007) }), TOP_BOX, { h: 0.0022 }),
      cloth("primary_dark", standCollar(JACKET_BASE, 0.022), [[-0.14, 1.39, -0.13], [0.14, 1.53, 0.13]], { h: 0.0018 }),
      // Five uniform, clearly defined metal snap buttons seated cleanly down the front placket.
      built("metal", (b) => {
        const jOff = jacketOff(JACKET_BASE);
        for (let i = 0; i < 5; i++) {
          const y = 1.005 + i * 0.092;
          const off = jOff(0, y, 0.13) + 0.0022;
          const c = onCloth([0, y, 0.14], off);
          const w = y < 1.12 ? { Spine: 0.65, Spine1: 0.35 } : y < 1.26 ? { Spine1: 0.55, Spine2: 0.45 } : { Spine2: 1 };
          ellipsoid(b, { c, r: [0.0072, 0.0072, 0.0026], rows: 5, cols: 12, w });
        }
      }, { skinned: true }),
      // Felt chest patch.
      cloth("secondary", inflate(JACKET_BASE + 0.0024, (x, y, z) => (z < 0.03 ? 1 : sdRoundBox(x - 0.075, y - 1.27, 0, 0.03, 0.034, 1, 0.011))), [[0.02, 1.2, 0.03], [0.13, 1.34, 0.22]], { h: 0.0015 }),
    ],
  },
  outerwear_puffer: {
    slot: "outerwear",
    hides: ["shoulders", "chest", "abdomen", "upperArms", "elbows"],
    look: "nylon",
    texture: TEXTURE.nylon,
    parts: [
      cloth("primary", inflate((x, y, z) => jacketOff(0.0198, { shoulderTrim: 0.0020, sleeveTaper: 0.0016, collarPinch: 0.0030 })(x, y, z) + 0.0014 * sstep(1.0, 1.28, y), torsoAndSleeves({ hem: 0.91, sleeve: 0.93, neck: { r: 0.09, front: 1.422, back: 1.46 } }), {
        detail: (x, y, z) => {
          // Continuous everywhere: the sleeve quilt rings are measured as
          // distance from the shoulder joint (not the arm parameter, whose
          // inside/outside test flickers at the shoulder and inner sleeve and
          // tore the surface open there), and the torso and sleeve patterns
          // cross-fade over the deltoid instead of switching on a hard line.
          const side = x >= 0 ? "L" : "R";
          const U = REST[B("Arm", side)];
          const ad = Math.hypot(x - U[0], y - U[1], z - U[2]);
          const s = sstep(0.13, 0.24, Math.abs(x));
          return -lerp(quilt(y, 0.062, 0.0044), quilt(ad, 0.07, 0.0036), s);
        },
        k: 0.007,
      }), TOP_BOX, { h: 0.003 }),
      // High collar.
      cloth("primary_dark", (x, y, z) => {
        const radial = Math.hypot(x, (z + 0.012) * 0.92);
        let d = Math.max(Math.abs(radial - 0.084) - 0.0066, 1.415 - y, y - 1.502);
        d = smax(d, -(bodyD(x, y, z) - 0.004), 0.005);
        return d - quilt(y, 0.045, 0.0022);
      }, [[-0.15, 1.38, -0.15], [0.15, 1.54, 0.15]], { h: 0.0022 }),
      cloth("primary_dark", inflate(jacketOff(0.0198 + 0.0020, { shoulderTrim: 0.0020, sleeveTaper: 0.0016, collarPinch: 0.0030 }), (x, y, z) => sleeveBand(0.89, 0.95, x, y, z), { detail: (x, y, z) => -rib(x - 0.3 * Math.sign(x), z, 50, 0.0007) }), TOP_BOX, { h: 0.0022 }),
      cloth("metal", inflate(overWaist(0.0198 + 0.0036), (x, y, z) => Math.max(zipLine(x, y, z), 0.915 - y, y - 1.48)), [[-0.02, 0.89, 0.05], [0.02, 1.5, 0.24]], { h: 0.0012 }),
    ],
  },

  /* ── bottoms ── */
  bottom_shorts: {
    slot: "bottom",
    hides: ["hips", "thighs"],
    look: "mesh",
    texture: TEXTURE.mesh,
    parts: [
      cloth("primary", inflate((x, y, z) => L.bottom + 0.0035 + 0.012 * sstep(0.12, 0.5, Math.max(0, legT(x, y, z))), bottomsRegion(0.535, WAIST - 0.02), { drape: hipDrape, detail: (x, y, z) => folds(x, y, z, 0.0011, 32) }), BOTTOM_BOX),
      cloth("secondary", inflate(L.bottom + 0.0035 + 0.0024, (x, y, z) => Math.max(y - WAIST, WAIST - 0.035 - y), { drape: hipDrape, detail: (x, y, z) => -rib(x, z, 100, 0.0006) }), [[-0.22, 0.94, -0.17], [0.22, 1.03, 0.17]], { h: 0.0018 }),
      cloth("secondary", inflate((x, y, z) => L.bottom + 0.0035 + 0.0028 + 0.012 * sstep(0.12, 0.5, Math.max(0, legT(x, y, z))), (x, y, z) => Math.max(legStripe(x, y, z, 0.007), bottomsRegion(0.535, WAIST - 0.03)(x, y, z), legT(x, y, z) < 0.07 ? 0.01 : -1), { drape: hipDrape }), BOTTOM_BOX, { h: 0.0018 }),
    ],
  },
  bottom_pants: {
    slot: "bottom",
    hides: ["hips", "thighs", "knees"],
    look: "canvas",
    texture: TEXTURE.twill,
    parts: [
      cloth("primary", inflate((x, y, z) => L.bottom + 0.0045 + 0.005 * sstep(0.3, 0.9, Math.max(0, legT(x, y, z))), bottomsRegion(0.965, WAIST - 0.02), { drape: hipDrape, detail: (x, y, z) => folds(x, y, z, 0.0012, 32) + 0.0006 * gauss(legT(x, y, z), 0.53, 0.05) * Math.sin(y * 160 + 4 * noise3(x * 30, 0, z * 30)) }), BOTTOM_BOX, { h: 0.0028 }),
      // Belt with a buckle.
      cloth("secondary_dark", inflate(L.bottom + 0.0045 + 0.0024, (x, y, z) => Math.max(y - WAIST, WAIST - 0.03 - y), { drape: hipDrape }), [[-0.22, 0.95, -0.17], [0.22, 1.03, 0.17]], { h: 0.0018 }),
      cloth("metal", inflate(L.bottom + 0.0045 + 0.0042, (x, y, z) => (z < 0.05 ? 1 : Math.max(sdRoundBox(x, y - (WAIST - 0.015), 0, 0.022, 0.017, 1, 0.003), -sdRoundBox(x, y - (WAIST - 0.015), 0, 0.014, 0.009, 1, 0.002)))), [[-0.04, 0.96, 0.05], [0.04, 1.03, 0.17]], { h: 0.001 }),
      // Cargo pockets.
      cloth("secondary", inflate((x, y, z) => L.bottom + 0.0095 + 0.005 * sstep(0.3, 0.9, Math.max(0, legT(x, y, z))), (x, y, z) => {
        const t = legT(x, y, z);
        if (t < 0) return 1;
        return Math.max(Math.abs(t - 0.36) * LEG_LEN - 0.065, legStripe(x, y, z, 0.03));
      }, { drape: null, detail: (x, y, z) => -0.0012 * sstep(0.004, 0, Math.abs(y - 0.775)) }), BOTTOM_BOX, { h: 0.002 }),
    ],
  },
  bottom_joggers: {
    slot: "bottom",
    hides: ["hips", "thighs", "knees"],
    look: "fleece",
    texture: TEXTURE.fleece,
    parts: [
      cloth("primary", inflate((x, y, z) => L.bottom + 0.0048 + 0.002 * sstep(0.1, 0.3, Math.max(0, legT(x, y, z))) - 0.0045 * sstep(0.6, 0.93, Math.max(0, legT(x, y, z))), bottomsRegion(0.93, WAIST - 0.02), { drape: hipDrape, detail: (x, y, z) => folds(x, y, z, 0.0012, 32) + 0.0007 * sstep(0.75, 0.9, legT(x, y, z)) * Math.sin(y * 260) }), BOTTOM_BOX, { h: 0.0028 }),
      cloth("secondary", inflate(L.bottom + 0.0085, (x, y, z) => legBand(0.9, 0.97, x, y, z), { drape: null, detail: (x, y, z) => -rib(x - 0.1 * Math.sign(x), z, 60, 0.0007) }), BOTTOM_BOX, { h: 0.002 }),
      cloth("secondary", inflate(L.bottom + 0.0048 + 0.0024, (x, y, z) => Math.max(y - WAIST, WAIST - 0.035 - y), { drape: hipDrape, detail: (x, y, z) => -rib(x, z, 100, 0.0006) }), [[-0.22, 0.94, -0.17], [0.22, 1.03, 0.17]], { h: 0.0018 }),
      cloth("secondary", inflate((x, y, z) => L.bottom + 0.0048 + 0.0028 + 0.002 * sstep(0.1, 0.3, Math.max(0, legT(x, y, z))) - 0.0045 * sstep(0.6, 0.93, Math.max(0, legT(x, y, z))), (x, y, z) => Math.max(legStripe(x, y, z, 0.006), bottomsRegion(0.9, WAIST - 0.035)(x, y, z), legT(x, y, z) < 0.07 ? 0.01 : -1), { drape: hipDrape }), BOTTOM_BOX, { h: 0.0018 }),
    ],
  },

  /* ── shoes ── */
  shoes_sneaker: {
    slot: "shoes",
    look: "leather",
    parts: [
      cloth("primary", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) d = Math.min(d, shoeUpper(s, x, y, z, (zz) => 0.098 + 0.03 * sstep(0.02, 0.1, zz) + 0.01 * sstep(-0.02, -0.06, zz)));
        return d - folds(x, y, z, 0.0006, 60);
      }, SHOE_BOX, { h: 0.0018 }),
      cloth("sole", (x, y, z) => Math.min(soleD("L", x, y, z), soleD("R", x, y, z)), SHOE_BOX, { h: 0.0018 }),
      cloth("secondary", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) {
          const up = shoeUpper(s, x, y, z, (zz) => 0.098 + 0.03 * sstep(0.02, 0.1, zz) + 0.01 * sstep(-0.02, -0.06, zz)) - 0.0028;
          d = Math.min(d, smax(up, shoeStripe(s, x, y, z), 0.002));
          // Heel tab.
          d = Math.min(d, smax(up - 0.001, Math.max(z + 0.035, -(z + 0.08), 0.06 - y, y - 0.112, Math.abs(x - REST[B("Foot", s)][0]) - 0.016), 0.002));
        }
        return d;
      }, SHOE_BOX, { h: 0.0015 }),
      cloth("laces", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) d = Math.min(d, lacesD(s, x, y, z, 0.052, 0.112, 4, "low"));
        return d;
      }, SHOE_BOX, { h: 0.001 }),
    ],
  },
  shoes_hightop: {
    slot: "shoes",
    hides: ["feet"],
    look: "canvas",
    texture: TEXTURE.twill,
    parts: [
      cloth("primary", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) d = Math.min(d, shoeUpper(s, x, y, z, (zz) => 0.175 - 0.012 * sstep(0.0, 0.06, zz) + 0.0 * zz));
        return d - folds(x, y, z, 0.0006, 60);
      }, SHOE_BOX, { h: 0.0018 }),
      cloth("sole", (x, y, z) => Math.min(soleD("L", x, y, z), soleD("R", x, y, z)), SHOE_BOX, { h: 0.0018 }),
      // Padded collar, ankle strap, and stripes seated cleanly outside the upper.
      cloth("secondary", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) {
          const up = shoeUpper(s, x, y, z, () => 0.2) - 0.0036;
          d = Math.min(d, smax(up, Math.abs(y - 0.162) - 0.014 - 0.006 * sstep(0.0, 0.05, -z), 0.003));
          d = Math.min(d, smax(up + 0.0004, Math.abs(y - 0.122 - 0.25 * Math.max(0, z - 0.02)) - 0.011, 0.002));
          d = Math.min(d, smax(up + 0.0006, shoeStripe(s, x, y, z), 0.002));
        }
        return d;
      }, SHOE_BOX, { h: 0.0015 }),
      cloth("laces", (x, y, z) => {
        let d = 1;
        for (const s of SIDES) d = Math.min(d, lacesD(s, x, y, z, 0.02, 0.105, 5, "high"));
        return d;
      }, SHOE_BOX, { h: 0.001 }),
    ],
  },

  /* ── headwear (rigid, on the HeadTop socket) ── */
  hat_cap: {
    slot: "hat",
    look: "canvas",
    texture: TEXTURE.twill,
    hairMode: "capped",
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => {
        let d = hatShell("capped", 0.0034)(x, y, z);
        // Six panels: seams along meridians, and the snapback opening at the back.
        const { theta, phi } = polar(x, y, z);
        const seam = Math.abs(Math.sin(phi * 3)) ;
        d += 0.0009 * sstep(0.08, 0.0, seam) * sstep(0.15, 0.4, theta);
        const back = Math.abs(Math.atan2(Math.sin(phi - Math.PI), Math.cos(phi - Math.PI)));
        const above = (edgeAngle(CAP.edge, phi) - theta) * R_MEAN; // height above the back edge
        const opening = Math.hypot(back * R_MEAN * 0.95, Math.max(0, above - 0.006)) - 0.03;
        d = smax(d, -opening, 0.003);
        return d;
      }, [[-0.13, 1.6, -0.15], [0.13, 1.8, 0.14]], { h: 0.0011 }),
      rigid("secondary", capBrimD, [[-0.12, 1.6, 0.0], [0.12, 1.76, 0.22]], { h: 0.001 }),
      // Snapback strap across the opening, and the top button.
      rigid("secondary", (x, y, z) => {
        const { phi } = polar(x, y, z);
        const back = Math.abs(Math.atan2(Math.sin(phi - Math.PI), Math.cos(phi - Math.PI)));
        const { u } = coverage("capped", x, y, z);
        const band = Math.max(Math.abs(u + 0.0) - 0.0065, back * R_MEAN - 0.04);
        const inner = scalpD(x, y, z) - CAP.hatGap(1);
        let d = smax(band, Math.abs(inner - 0.0025) - 0.0026, 0.002);
        const top = [0, 1.648 + 0.128 + CAP.hatGap(0) + 0.0034, 0.004];
        d = Math.min(d, sdEllipsoid(x - top[0], y - top[1], z - top[2], 0.0085, 0.004, 0.0085));
        return d;
      }, [[-0.08, 1.6, -0.15], [0.08, 1.8, 0.0]], { h: 0.001 }),
    ],
  },
  hat_beanie: {
    slot: "hat",
    look: "knit",
    texture: TEXTURE.knit,
    hairMode: "covered",
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => {
        let d = hatShell("covered", 0.0045, { extra: (x, y, z, v) => 0.011 * (1 - v) ** 2 })(x, y, z);
        d = smax(d, 0.012 - coverage("covered", x, y, z).u, 0.002); // starts under the cuff
        const { phi, theta } = polar(x, y, z);
        d += 0.0009 * Math.abs(Math.sin(phi * 28)) * sstep(0.2, 0.5, theta); // knit ribs
        return d;
      }, [[-0.14, 1.56, -0.15], [0.14, 1.8, 0.14]], { h: 0.0012, error: 0.0004, tris: 9000 }),
      // Folded cuff.
      rigid("secondary", (x, y, z) => {
        const { u, v } = coverage("covered", x, y, z);
        const inner = scalpD(x, y, z) - HAT_FIT.covered.hatGap(v);
        let d = Math.max(inner - 0.0095, -inner + 0.0004, u - 0.036, -u);
        d = smax(d, 0, 0) ;
        const { phi } = polar(x, y, z);
        d += 0.0008 * Math.abs(Math.sin(phi * 34));
        return d - 0.0016;
      }, [[-0.14, 1.56, -0.15], [0.14, 1.74, 0.14]], { h: 0.0012, error: 0.0004, tris: 5000 }),
    ],
  },
  hat_bucket: {
    slot: "hat",
    look: "canvas",
    texture: TEXTURE.twill,
    hairMode: "covered",
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => {
        // Crown: the fitted shell, carried up into a low, tapered crown (a straight-sided
        // drum read as a top hat).
        const { u, v } = coverage("covered", x, y, z);
        const inner = scalpD(x, y, z) - HAT_FIT.covered.hatGap(v);
        const r = 0.113 - 0.3 * Math.max(0, y - 1.715);
        const drum = Math.max(Math.hypot(x / 1.0, (z - 0.004) * 0.98) - r, y - 1.792);
        const outer = smin(inner - 0.004, drum, 0.03);
        let d = Math.max(outer, -inner, -u + 0.0);
        d = smax(d, -u, 0.002);
        // A stitched band around the base of the crown.
        d -= 0.0008 * sstep(0.004, 0, Math.abs(u - 0.02));
        return d;
      }, [[-0.14, 1.58, -0.15], [0.14, 1.82, 0.14]], { h: 0.0012 }),
      rigid("primary", (x, y, z) => {
        // Brim: anchored directly to the covered crown edge (`u`) 360° around the head,
        // sloping down ~26° for 5.5 cm with zero forehead/temple gap.
        const { u } = coverage("covered", x, y, z);
        const sd = scalpD(x, y, z);
        const gap = HAT_FIT.covered.hatGap(1);
        const hOut = Math.max(0, sd - gap - 0.001);
        const slope = Math.tan(0.46);
        const plane = (u - 0.005) + slope * hOut;
        let d = Math.abs(plane) - 0.0028;
        d = smax(d, hOut - 0.056, 0.004);
        d = smax(d, -(sd - gap + 0.0015), 0.003);
        return d;
      }, [[-0.19, 1.54, -0.20], [0.19, 1.75, 0.20]], { h: 0.0013 }),
    ],
  },
  hat_helmet: {
    slot: "hat",
    look: "plastic",
    hairMode: "helmet",
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => {
        const shell = hatShell("helmet", 0.007)(x, y, z);
        // Ear guards: the shell swells out over the ears, with a hole.
        let d = shell;
        for (const s of [1, -1]) {
          const c = EAR_C[s === 1 ? "L" : "R"];
          const e = sdEllipsoid(x - (c[0] + 0.012 * s), y - c[1], z - c[2], 0.034, 0.046, 0.04);
          d = smin(d, Math.max(e, -e - 0.007), 0.012);
          d = smax(d, -(Math.hypot(y - c[1], z - c[2]) - 0.012 + Math.max(0, -(x * s - 0.1)) * 10), 0.002);
        }
        d = smax(d, -(scalpD(x, y, z) - HAT_FIT.helmet.hatGap(1)), 0.002);
        // Vents on the top.
        const { phi, theta } = polar(x, y, z);
        for (const ph of [-0.5, 0, 0.5]) d = smax(d, -(Math.hypot(theta - 0.55, (phi - ph) * Math.sin(theta)) * R_MEAN - 0.006), 0.003);
        return d;
      }, [[-0.17, 1.52, -0.16], [0.17, 1.82, 0.15]], { h: 0.0013 }),
      // Short visor.
      rigid("secondary", (x, y, z) => {
        if (z < 0.0) return 0.05;
        const e = edgeAngle(HAT_FIT.helmet.edge, 0);
        const edgeY = 1.648 + 0.128 * Math.cos(e) - 0.002;
        const plane = y - (edgeY - Math.tan(0.18) * Math.max(0, z - 0.07) - 2.4 * x * x);
        let d = Math.abs(plane) - 0.0035;
        d = smax(d, Math.hypot(x / 0.1, (z - 0.06) / 0.075) - 1, 0.004);
        d = smax(d, -(scalpD(x, y, z) - HAT_FIT.helmet.hatGap(1) - 0.004), 0.003);
        return d;
      }, [[-0.12, 1.66, 0.0], [0.12, 1.76, 0.16]], { h: 0.001 }),
    ],
  },
  hat_crown: {
    slot: "hat",
    // Eight points, balls and a flared band: it needs more than a plain hat to keep its edges.
    tris: 2800,
    hairMode: null,
    socket: "HeadTop",
    // Sits on top of the hair, so its height comes from the hairstyle (attachments.mjs).
    parts: [
      rigid("metal", (x, y, z) => crownD(x, y, z), [[-0.1, 1.73, -0.1], [0.1, 1.86, 0.1]], { h: 0.0008 }),
      rigid("secondary", (x, y, z) => crownGemsD(x, y, z), [[-0.1, 1.73, -0.1], [0.1, 1.86, 0.1]], { h: 0.0006 }),
    ],
  },

  /* ── eyewear (Face socket) ── */
  eyewear_shades: {
    slot: "eyewear",
    look: "plastic",
    socket: "Face",
    parts: [
      rigid("lens", (x, y, z) => shadesLensD(x, y, z), [[-0.075, 1.6, 0.08], [0.075, 1.68, 0.16]], { h: 0.0007, ao: false }),
      rigid("primary", (x, y, z) => shadesFrameD(x, y, z), [[-0.135, 1.6, -0.06], [0.135, 1.69, 0.16]], { h: 0.0008 }),
    ],
  },

  /* ── accessories ── */
  acc_watch: {
    slot: "accessory",
    look: "rubber",
    socket: "Wrist_L",
    parts: [
      rigid("primary", (x, y, z) => watchStrapD(x, y, z), [[0.29, 0.86, -0.05], [0.42, 0.98, 0.07]], { h: 0.0008 }),
      rigid("metal", (x, y, z) => watchCaseD(x, y, z), [[0.29, 0.86, -0.05], [0.42, 0.98, 0.07]], { h: 0.0006 }),
      rigid("lens", (x, y, z) => watchFaceD(x, y, z), [[0.29, 0.86, -0.05], [0.42, 0.98, 0.07]], { h: 0.0005, ao: false }),
    ],
  },
  hat_headband: {
    slot: "hat",
    look: "knit",
    texture: TEXTURE.knit,
    hairMode: "banded",
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => {
        const { u, v } = coverage("banded", x, y, z);
        const inner = scalpD(x, y, z) - HAT_FIT.banded.hatGap(v);
        let d = Math.max(inner - 0.0085, -inner - 0.0018, u - 0.034, -u);
        const { phi } = polar(x, y, z);
        d += 0.0008 * Math.abs(Math.sin(phi * 36)); // knit ribs
        return d;
      }, [[-0.14, 1.56, -0.15], [0.14, 1.78, 0.14]], { h: 0.0012, error: 0.0004, tris: 6000 }),
    ],
  },
  acc_bracelet: {
    slot: "accessory",
    look: "rubber",
    socket: "Wrist_L",
    parts: [
      rigid("primary", (x, y, z) => watchStrapD(x, y, z), [[0.29, 0.86, -0.05], [0.42, 0.98, 0.07]], { h: 0.0008 }),
    ],
  },
  acc_headphones: {
    slot: "accessory",
    look: "plastic",
    hairMode: "banded",
    excludes: ["hat"],
    socket: "HeadTop",
    parts: [
      rigid("primary", (x, y, z) => headbandD(x, y, z), [[-0.15, 1.58, -0.04], [0.15, 1.8, 0.04]], { h: 0.0011 }),
      rigid("secondary", (x, y, z) => cupsD(x, y, z), [[-0.16, 1.56, -0.07], [0.16, 1.7, 0.06]], { h: 0.0011 }),
    ],
  },
};

/* ── open-front jackets: the same cut worn unzipped, so the top underneath shows ── */

/** Half-width of the open front at height y: a narrow V at the collar, hanging wider at the hem. */
const openGap = (y) => 0.034 + 0.026 * sstep(1.38, 0.98, y);
const openFrontD = (x, y, z) => (z < 0.02 ? -1 : openGap(y) - Math.abs(x)); // positive inside the opening

/**
 * An open variant of a jacket template: every skinned part (body, hem band, collar)
 * is cut down the front, the fastenings go, and a facing band finishes each edge.
 * Hides nothing up front: the chest and the top stay visible.
 */
function openFront(t, { hem, neck, off = L.outer, facing = "primary_dark", hides = [] }) {
  const parts = t.parts
    .filter((p) => p.material !== "metal")
    .map((p) => (p.kind === "skinned" ? { ...p, field: ((f) => (x, y, z) => smax(f(x, y, z), openFrontD(x, y, z), 0.002))(p.field) } : p));
  parts.push(
    cloth(
      facing,
      inflate(overWaist(off + L.trim * 0.6), (x, y, z) => (z < 0.02 ? 1 : Math.max(Math.abs(Math.abs(x) - openGap(y) - 0.008) - 0.008, hem - y, neckOpening(neck, x, y, z)))),
      [[-0.14, hem - 0.02, 0.02], [0.14, 1.5, 0.24]],
      { h: 0.0018 }
    )
  );
  return { ...t, hides, parts };
}
TEMPLATES.outerwear_bomber_open = openFront(TEMPLATES.outerwear_bomber, { hem: 0.915, neck: JACKET_NECK, off: JACKET_BASE });
TEMPLATES.outerwear_varsity_open = openFront(TEMPLATES.outerwear_varsity, { hem: 0.915, neck: JACKET_NECK, off: JACKET_BASE, hides: ["elbows"] });
TEMPLATES.outerwear_puffer_open = openFront(TEMPLATES.outerwear_puffer, { hem: 0.91, neck: { r: 0.09, front: 1.422, back: 1.46 }, off: 0.0205, hides: ["elbows"] });

/* ── crown ───────────────────────────────────────────────────────────────── */

/** The crown's ring sits at this height above the HeadTop socket before per-hair offsets. */
export const CROWN = { y: 1.748, r: 0.074, ez: 1.14 }; // ez: front-to-back stretch, the cranium's own (rig.HEAD radii z / x)
function crownD(x, y, z) {
  const zc = 0.004;
  const a = Math.atan2(x, z - zc);
  const rr = Math.hypot(x, (z - zc) / CROWN.ez);
  const yy = y - CROWN.y;
  // Band: a slightly flared ring 2.4 cm tall.
  const R = CROWN.r + 0.08 * Math.max(0, yy);
  let d = Math.max(Math.abs(rr - R) - 0.0026, Math.abs(yy - 0.012) - 0.012);
  // Points: eight, rising 3 cm from the band, each tipped with a ball.
  const k = 8;
  const f = (a * k) / (2 * Math.PI);
  const cell = Math.round(f);
  const fa = Math.abs(f - cell); // 0 at a point's centre
  const peak = 0.024 + 0.03 * Math.max(0, 1 - fa * 2.2);
  const points = Math.max(Math.abs(rr - R) - 0.0024, yy - peak, -yy);
  d = smin(d, points, 0.003);
  const pa = ((cell) * 2 * Math.PI) / k;
  const tipY = CROWN.y + 0.024 + 0.03 + 0.003;
  const tipR = CROWN.r + 0.08 * (tipY - CROWN.y);
  d = Math.min(d, Math.hypot(x - tipR * Math.sin(pa), y - tipY, z - zc - tipR * Math.cos(pa)) - 0.0055);
  // Beading along the base.
  d -= 0.0008 * sstep(0.003, 0.0, Math.abs(yy - 0.004)) * Math.abs(Math.sin(a * 40));
  return d;
}
function crownGemsD(x, y, z) {
  const zc = 0.004;
  let d = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i * 2 * Math.PI) / 8;
    const R = CROWN.r + 0.08 * 0.012 + 0.0025;
    d = Math.min(d, sdEllipsoid(x - R * Math.sin(a), y - (CROWN.y + 0.012), z - zc - R * Math.cos(a), 0.0055, 0.0065, 0.0055));
  }
  return d;
}

/* ── shades ──────────────────────────────────────────────────────────────── */

const LENS = { y: 1.643, w: 0.024, h: 0.0182, x: 0.0385 };
/** Lens plane depth: clear of the brow ridge and cheek around the eye (the eye opening itself is a hole in the head field). */
function lensZ(x, y) {
  let z = 0;
  for (const shape of ["oval", "round", "square", "heart"]) z = Math.max(z, faceSurfaceZ(x, y + 0.026, shape), faceSurfaceZ(x, y - 0.024, shape));
  return z + 0.012 - 0.12 * (x * x);
}
const LENS_Z = Object.fromEntries([1, -1].map((s) => [s, lensZ(LENS.x * s, LENS.y)]));
function lensShape(s, x, y) {
  const u = (x - LENS.x * s) * s, v = y - LENS.y;
  // Rounded aviator-ish shape, wider at the top outer corner.
  const top = LENS.h * (1 + 0.15 * u / LENS.w);
  return Math.max(Math.hypot(u / LENS.w, Math.max(0, v) / top + Math.min(0, v) / (LENS.h * 1.05) * -1 * 0 + (v < 0 ? -v / (LENS.h * 1.05) : 0)) - 1, 0) * 0.02 + Math.max(Math.abs(u) - LENS.w, Math.abs(v) - top) * 0;
}
function lensPlane(s, x, y, z) {
  const zc = LENS_Z[s] - 0.25 * ((x - LENS.x * s) * s) * 0.2;
  // Gently curved lens surface.
  return z - (zc - 0.9 * (x - LENS.x * s) ** 2 - 0.6 * (y - LENS.y) ** 2);
}
function shadesLensD(x, y, z) {
  const s = x >= 0 ? 1 : -1;
  const u = (x - LENS.x * s) * s, v = y - LENS.y;
  const outline = Math.hypot(u / LENS.w, v / (LENS.h * (v > 0 ? 1.0 : 1.08))) - 1;
  return smax(Math.abs(lensPlane(s, x, y, z)) - 0.0014, outline * 0.02, 0.0008);
}
function shadesFrameD(x, y, z) {
  const s = x >= 0 ? 1 : -1;
  const u = (x - LENS.x * s) * s, v = y - LENS.y;
  const outline = (Math.hypot(u / LENS.w, v / (LENS.h * (v > 0 ? 1.0 : 1.08))) - 1) * 0.02;
  let d = smax(Math.abs(lensPlane(s, x, y, z)) - 0.0032, Math.abs(outline + 0.0005) - 0.0016, 0.0008);
  // Bridge.
  const bz = LENS_Z[1] + 0.001;
  d = Math.min(d, sdCone(Math.abs(x), y, z, [0.0, LENS.y + 0.012, bz + 0.002], [0.017, LENS.y + 0.011, bz - 0.002], 0.0022, 0.0024));
  // Temples hug the side of the face with ~3.5-4.5 mm clearance over all face shapes, then hook behind the ears.
  for (const ss of [1, -1]) {
    const ear = EAR_C[ss === 1 ? "L" : "R"];
    const p0 = [ss * (LENS.x + LENS.w - 0.002), LENS.y + 0.008, LENS_Z[ss] - 0.004];
    const pA = [ss * 0.079, LENS.y + 0.009, 0.082];
    const pB = [ss * 0.0975, LENS.y + 0.01, 0.042];
    const p1 = [ss * (Math.abs(ear[0]) + 0.006), LENS.y + 0.011, ear[2] + 0.014];
    const p2 = [ss * (Math.abs(ear[0]) + 0.001), ear[1] + 0.01, ear[2] - 0.018];
    d = Math.min(
      d,
      sdCone(x, y, z, p0, pA, 0.0022, 0.0021),
      sdCone(x, y, z, pA, pB, 0.0021, 0.002),
      sdCone(x, y, z, pB, p1, 0.002, 0.0019),
      sdCone(x, y, z, p1, p2, 0.0019, 0.0017)
    );
  }
  void sstep;
  return d;
}
void lensShape;

/* ── chain ───────────────────────────────────────────────────────────────── */

/** Moves p along a surface field's normal until it sits `off` above it. */
function onField(f, p, off) {
  let [x, y, z] = p;
  for (let i = 0; i < 8; i++) {
    const d = f(x, y, z);
    const e = 0.0005;
    const g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)];
    const n = Math.hypot(...g) || 1;
    x += (g[0] / n) * (off - d);
    y += (g[1] / n) * (off - d);
    z += (g[2] / n) * (off - d);
  }
  return [x, y, z];
}
const onBody = (p, off) => onField(bodyD, p, off);
const drapedBodyD = (x, y, z) => smin(bodyD(x, y, z), drapeD(x, y, z), 0.01);
/** Sits cleanly on top of tees/jerseys across the chest while hugging the bare neck above the collar. */
export const CHAIN_OFF = L.top + 0.0072;
const chainOffsetAt = (y) => lerp(CHAIN_OFF, 0.0115, sstep(1.40, 1.47, y));
const onChainSurface = (p, extra = 0) => onField(p[1] < 1.42 ? drapedBodyD : bodyD, p, chainOffsetAt(p[1]) + extra);
export function chainPath() {
  const half = [
    [0, 1.466, -0.068],
    [0.048, 1.46, -0.042],
    [0.07, 1.438, 0.0],
    [0.068, 1.404, 0.056],
    [0.05, 1.362, 0.098],
    [0.025, 1.334, 0.118],
    [0, 1.324, 0.124],
  ];
  return [...half.map(([x, y, z]) => [-x, y, z]).reverse(), ...half.slice(1)].map((p) => onChainSurface(p));
}
/*
 * Link styles. A link is an oval ring, its long axis along the chain; `phi`
 * turns it about the chain (0 = lying flat on the chest), `tilt` leans it
 * (a rope's twist). Steps shorter than a link make neighbours pass through
 * each other, the way real links hang.
 */
// Cable: small oval links, every other one standing up.
const LINK = { R: 0.0041, Rz: 0.0031, r: 0.00118, step: 0.0058, seg: 6, tubeSeg: 3, phi: (i) => (i % 2 ? Math.PI / 2 : 0) };
// Cuban: heavy flat curb links, nested tight, each twisted a little against the last.
const CUBAN = { R: 0.0056, Rz: 0.004, r: 0.0023, step: 0.0064, seg: 6, tubeSeg: 3, lift: 0.0012, phi: (i) => (i % 2 ? 0.32 : -0.32) };
// Rope: many small leaning links turning round the chain, so it reads as a twisted cord.
const ROPE = { R: 0.0037, Rz: 0.0029, r: 0.00145, step: 0.0046, seg: 5, tubeSeg: 3, lift: 0.0008, tilt: 0.5, phi: (i) => i * 0.62 };

/** Points every `step` along the chain, with the chain's tangent and the surface normal there. */
function chainStations(step) {
  const pts = chainPath();
  const seg = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    seg.push(l);
    total += l;
  }
  const at = (s) => {
    let i = 0;
    while (i < seg.length - 1 && s > seg[i]) s -= seg[i++];
    const t = Math.min(1, s / seg[i]);
    const a = pts[i], c = pts[i + 1];
    return [[a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
  };
  const out = [];
  const n = Math.floor(total / step);
  for (let i = 0; i < n; i++) {
    const [mid, dir] = at(i * step + step / 2);
    const f = mid[1] < 1.42 ? drapedBodyD : bodyD;
    const e = 0.0006;
    const g = [f(mid[0] + e, mid[1], mid[2]) - f(mid[0] - e, mid[1], mid[2]), f(mid[0], mid[1] + e, mid[2]) - f(mid[0], mid[1] - e, mid[2]), f(mid[0], mid[1], mid[2] + e) - f(mid[0], mid[1], mid[2] - e)];
    const t = new THREE.Vector3(...dir).normalize();
    const nrm = new THREE.Vector3(...g).normalize();
    nrm.addScaledVector(t, -nrm.dot(t)).normalize();
    out.push({ mid, t, n: nrm });
  }
  return out;
}

/** Euler (XYZ) for a link: its long axis (+X) on the tangent, ring normal (+Y) on the surface normal, then turned. */
function linkRotation(t, n, phi, tilt = 0) {
  const b = new THREE.Vector3().crossVectors(t, n);
  const frame = new THREE.Matrix4().makeBasis(t, n, b);
  const q = new THREE.Quaternion().setFromRotationMatrix(frame);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), phi));
  if (tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt));
  const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
  return [e.x, e.y, e.z];
}

function chainLinks(b, L = LINK) {
  chainStations(L.step).forEach(({ mid }, i, all) => {
    const { t, n } = all[i];
    // Every link back on the offset surface so it rests smoothly on top of shirts and along the neck.
    const c = onChainSurface(mid, L.lift ?? 0);
    torus(b, { c, R: L.R, Rz: L.Rz, r: L.r, rot: linkRotation(t, n, L.phi(i), L.tilt ?? 0), seg: L.seg, tubeSeg: L.tubeSeg });
  });
}

/** Tennis chain: a row of stones in metal cups, touching edge to edge. */
const TENNIS = { step: 0.0072, cup: 0.0031, stone: 0.0027 };
function tennisCups(b) {
  chainStations(TENNIS.step).forEach(({ mid, t, n }) => {
    const c = onChainSurface(mid, 0.0006);
    torus(b, { c, R: TENNIS.cup, Rz: TENNIS.cup, r: 0.001, rot: linkRotation(t, n, 0), seg: 6, tubeSeg: 2 });
  });
}
function tennisStones(b) {
  chainStations(TENNIS.step).forEach(({ mid, t, n }) => {
    const c = onChainSurface(mid, 0.0006 + 0.0011);
    ellipsoid(b, { c, r: [TENNIS.stone, TENNIS.stone * 0.62, TENNIS.stone], rows: 2, cols: 6, e1: 0.7, rot: linkRotation(t, n, 0) });
  });
}

/* ── pendants ─────────────────────────────────────────────────────────────
 * Each is a 2D outline extruded (or a small solid) in the plane of the chest,
 * centred under the chain's lowest point, with a bail ring to hang from. */

/** Signed distance to a closed 2D polygon (Inigo Quilez). */
function sdPoly(px, py, V) {
  let d = (px - V[0][0]) ** 2 + (py - V[0][1]) ** 2;
  let s = 1;
  for (let i = 0, j = V.length - 1; i < V.length; j = i, i++) {
    const ex = V[j][0] - V[i][0], ey = V[j][1] - V[i][1];
    const wx = px - V[i][0], wy = py - V[i][1];
    const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const bx = wx - ex * h, by = wy - ey * h;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= V[i][1], c2 = py < V[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
/** A 2D distance extruded to half-thickness h along w, with rounded edges. */
function extrude(d2, w, h, r = 0.0007) {
  const ax = d2 + r, ay = Math.abs(w) - h + r;
  return Math.min(Math.max(ax, ay), 0) + Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) - r;
}
const circle = (u, v, r) => Math.hypot(u, v) - r;
function starPts(n, R, r, rot = 0) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const rr = i % 2 ? r : R;
    pts.push([Math.sin(a) * rr, Math.cos(a) * rr]);
  }
  return pts;
}
const STAR = starPts(5, 0.0195, 0.0082);
const BOLT = [[-0.0035, 0.0195], [0.0095, 0.0195], [0.0025, 0.004], [0.0105, 0.004], [-0.0075, -0.0215], [-0.0012, -0.0025], [-0.0095, -0.0025]];
const CROWN_P = [[-0.0165, -0.0105], [0.0165, -0.0105], [0.0175, 0.0125], [0.0085, 0.002], [0, 0.0165], [-0.0085, 0.002], [-0.0175, 0.0125]];
const ONE = [[-0.0028, 0.0185], [0.0042, 0.0185], [0.0042, -0.0125], [0.0095, -0.0125], [0.0095, -0.0185], [-0.0095, -0.0185], [-0.0095, -0.0125], [-0.0035, -0.0125], [-0.0035, 0.0095], [-0.0085, 0.0065], [-0.0085, 0.0125]];
const GEM = [[0, -0.0195], [0.0145, 0.0035], [0.0095, 0.0115], [-0.0095, 0.0115], [-0.0145, 0.0035]];
/** Inigo Quilez's 2D heart, scaled. */
function heart2(u, v, s) {
  let x = Math.abs(u / s), y = v / s + 0.6;
  const q = x + y > 1 ? Math.hypot(x - 0.25, y - 0.75) - Math.SQRT2 / 4 : Math.sqrt(Math.min((x) ** 2 + (y - 1) ** 2, (x - 0.5 * Math.max(x + y, 0)) ** 2 + (y - 0.5 * Math.max(x + y, 0)) ** 2)) * Math.sign(x - y);
  return q * s;
}

/** Half-thickness of the flat pendants, and the gap from the cloth to their back. */
const PT = 0.0024;
/** Where a pendant hangs: its centre, resting flat on top of the shirt chest right below the chain. */
const PC = onField(drapedBodyD, [0, 1.298, 0.128], CHAIN_OFF);

/** Each pendant's shape in its own frame (u right, v up, w out of the chest) and the top of it, for the bail. */
const PENDANTS = {
  medallion: {
    top: 0.0175,
    d: (u, v, w) => {
      const r = Math.hypot(u, v);
      let d = extrude(circle(u, v, 0.0175), w, PT, 0.0009);
      // Raised rim, a recessed field and a star struck in the middle.
      d += 0.0007 * sstep(0.0135, 0.0125, r) * sstep(0, PT, w);
      d = Math.min(d, extrude(sdPoly(u, v, starPts(5, 0.0095, 0.004)), w - 0.0008, PT, 0.0005));
      return d;
    },
  },
  star: {
    top: 0.0195,
    d: (u, v, w) => {
      // Bevelled: thickest along the spokes' ridge.
      const e = sdPoly(u, v, STAR);
      return extrude(e, w, PT + 0.0012 * clamp(-e / 0.006, 0, 1), 0.0006);
    },
  },
  bolt: { top: 0.0195, d: (u, v, w) => extrude(sdPoly(u, v, BOLT), w, PT, 0.0006) },
  crown: {
    top: 0.0185,
    d: (u, v, w) => {
      let d = extrude(sdPoly(u, v, CROWN_P), w, PT, 0.0006);
      // Balls on the three points and a band of jewels.
      for (const [bu, bv] of [[-0.0175, 0.0135], [0, 0.0175], [0.0175, 0.0135]]) d = Math.min(d, Math.hypot(u - bu, v - bv, w) - 0.0026);
      for (const bu of [-0.009, 0, 0.009]) d = Math.min(d, Math.hypot(u - bu, v + 0.0055, w - PT) - 0.0021);
      return d;
    },
  },
  heart: {
    top: 0.016,
    d: (u, v, w) => {
      const e = heart2(u, v + 0.002, 0.021);
      return extrude(e, w, PT + 0.001 * clamp(-e / 0.005, 0, 1), 0.0008);
    },
  },
  ball: {
    top: 0.015,
    d: (u, v, w) => {
      const R = 0.015;
      const ww = w - 0.0055;
      let d = Math.hypot(u, v, ww) - R;
      // Basketball seams: a cross and two curves, grooved.
      const seam = Math.min(Math.abs(u), Math.abs(v), Math.abs(Math.hypot(u - 0.019, v) - 0.0135), Math.abs(Math.hypot(u + 0.019, v) - 0.0135));
      d += 0.0007 * sstep(0.0009, 0.0002, seam);
      return Math.max(d, -(w + PT)); // flat back against the chest
    },
  },
  football: {
    top: 0.012,
    d: (u, v, w) => {
      const ww = w - 0.004;
      let d = sdEllipsoid(u, v, ww, 0.0205, 0.0122, 0.0105);
      // Laces along the top, and stripes near the tips.
      const lace = Math.max(Math.abs(v) - 0.0012, Math.abs(u) - 0.0075, -(ww - 0.0085));
      const rung = Math.max(Math.abs(((u + 0.0075) % 0.0037) - 0.0018) - 0.0006, Math.abs(v) - 0.0034, Math.abs(u) - 0.0075, -(ww - 0.0082));
      d = Math.min(d, Math.max(Math.min(lace, rung), ww - 0.0115));
      d += 0.0006 * sstep(0.0009, 0.0003, Math.abs(Math.abs(u) - 0.0145));
      return Math.max(d, -(w + PT));
    },
  },
  trophy: {
    top: 0.0195,
    d: (u, v, w) => {
      const ww = w - 0.002;
      // Cup: a bowl over a flat rim, two handles, a stem and a stepped base.
      let d = Math.max(sdEllipsoid(u, v - 0.0095, ww, 0.0105, 0.0115, 0.0055), v - 0.019);
      d = Math.min(d, Math.max(Math.abs(Math.hypot(Math.abs(u) - 0.0105, v - 0.012) - 0.0042) - 0.0012, Math.abs(ww) - 0.0016, 0.0085 - Math.abs(u)));
      d = Math.min(d, sdRoundBox(u, v + 0.0035, ww, 0.0018, 0.0055, 0.0018, 0.0006));
      d = Math.min(d, sdRoundBox(u, v + 0.0115, ww, 0.0065, 0.0028, 0.0028, 0.0008));
      d = Math.min(d, sdRoundBox(u, v + 0.0168, ww, 0.0095, 0.0028, 0.0032, 0.0008));
      return d;
    },
  },
  number: {
    top: 0.0185,
    d: (u, v, w) => extrude(sdPoly(u, v, ONE), w, PT + 0.0004, 0.0006),
  },
  diamond: {
    top: 0.0115,
    d: (u, v, w) => {
      // A faceted gem: the outline, a flat back and a pointed crown.
      const e = sdPoly(u, v, GEM);
      const crown = w - (0.0055 - 0.24 * Math.abs(u) - 0.16 * Math.abs(v - 0.003));
      const table = w - 0.0042;
      return Math.max(e, crown, table, -(w + PT));
    },
  },
  // A casino chip: notched edge spots, a ring and a raised centre.
  chip: {
    top: 0.0175,
    d: (u, v, w) => {
      const r = Math.hypot(u, v), a = Math.atan2(v, u);
      let d = extrude(circle(u, v, 0.0175), w, PT, 0.0008);
      const spot = sstep(0.55, 0.75, Math.cos(a * 8)) * sstep(0.0128, 0.0138, r);
      d += 0.0008 * spot * sstep(0, PT, w);
      d += 0.0006 * sstep(0.0007, 0.0002, Math.abs(r - 0.0112)) * sstep(0, PT, w);
      return Math.min(d, extrude(circle(u, v, 0.0072), w - 0.0007, PT, 0.0006));
    },
  },
  // A die, turned a little, five pips on its face.
  dice: {
    top: 0.0135,
    d: (u, v, w) => {
      const a = 0.22, c = Math.cos(a), sn = Math.sin(a);
      const x = u * c + v * sn, y = -u * sn + v * c, z = w - 0.0075;
      let d = sdRoundBox(x, y, z, 0.0098, 0.0098, 0.0098, 0.0026);
      for (const [px, py] of [[0, 0], [-0.0052, -0.0052], [0.0052, 0.0052], [-0.0052, 0.0052], [0.0052, -0.0052]]) d = Math.max(d, -(Math.hypot(x - px, y - py, z - 0.0108) - 0.0021));
      return Math.max(d, -(w + PT));
    },
  },
  // A horseshoe, open at the top to hold the luck, with nail holes.
  horseshoe: {
    top: 0.0165,
    d: (u, v, w) => {
      const r = Math.hypot(u * 0.92, v + 0.0015);
      let e = Math.abs(r - 0.0128) - 0.0042;
      // The gap at the top, between the heels.
      if (v > 0.002) e = Math.max(e, 0.0058 - Math.abs(u));
      let d = extrude(e, w, PT, 0.0007);
      for (const k of [-2.0, -1.2, -0.4, 0.4, 1.2, 2.0]) d = Math.max(d, -(Math.hypot(u - (0.0128 * Math.sin(k)) / 0.92, v + 0.0015 + 0.0128 * Math.cos(k)) - 0.0011));
      return d;
    },
  },
  // A four-leaf clover: four round leaves, a vein down each, a short stem.
  clover: {
    top: 0.0142,
    d: (u, v, w) => {
      const y = v - 0.0025;
      let e = 1;
      for (let k = 0; k < 4; k++) {
        const ang = Math.PI / 4 + (k * Math.PI) / 2;
        e = Math.min(e, circle(u - Math.cos(ang) * 0.0066, y - Math.sin(ang) * 0.0066, 0.0061));
      }
      // The stem, curling off to one side.
      const sx = u - 0.0012, sy = v + 0.006;
      const t = clamp(-sy / 0.011, 0, 1);
      e = Math.min(e, Math.hypot(sx - 0.0045 * t * t, sy + 0.011 * t) - 0.0013);
      let d = extrude(e, w, PT + 0.0008 * clamp(-e / 0.004, 0, 1), 0.0007);
      // Veins: a groove from the middle out along each leaf.
      const vein = Math.min(Math.abs(u - y), Math.abs(u + y)) / Math.SQRT2;
      d += 0.0005 * sstep(0.0007, 0.0002, vein) * sstep(0.0115, 0.009, Math.hypot(u, y)) * sstep(0, PT, w);
      return d;
    },
  },
  dogtag: {
    top: 0.0195,
    d: (u, v, w) => {
      let d = extrude(sdRoundBox(u, v, 0, 0.0105, 0.0175, 1, 0.005), w, 0.0011, 0.0004);
      // Stamped lines and a raised rim.
      const r = sdRoundBox(u, v, 0, 0.0105, 0.0175, 1, 0.005);
      d -= 0.0005 * sstep(-0.0016, -0.0008, r) * sstep(0, 0.001, w);
      for (const lv of [0.006, 0.0015, -0.003, -0.0075]) d += 0.0004 * sstep(0.0007, 0.0002, Math.abs(v - lv)) * sstep(0.0072, 0.0068, Math.abs(u)) * sstep(0, 0.001, w);
      // The hole for the ring.
      return Math.max(d, -(Math.hypot(u, v - 0.0135) - 0.0015));
    },
  },
};

/** Pendants hang a fifth larger than drawn: big enough to read at phone size. */
const PENDANT_SCALE = 1.2;
function pendantField(shape) {
  const P0 = PENDANTS[shape];
  const k = PENDANT_SCALE;
  const P = { top: P0.top * k, d: (u, v, w) => P0.d(u / k, v / k, (w + PT) / k - PT) * k };
  // Tilt ~14 deg around X so the pendant lies flush with the chest slope instead of sticking out.
  const ca = Math.cos(0.24), sa = Math.sin(0.24);
  return (x, y, z) => {
    const u = x - PC[0];
    const dy = y - PC[1], dz = z - PC[2] - PT;
    const v = dy * ca - dz * sa;
    const w = dy * sa + dz * ca;
    const body = P.d(u, v, w);
    // Bail: a ring at the top, in the plane facing sideways, that the chain runs through.
    const by = P.top + 0.0028;
    const ring = Math.hypot(Math.hypot(v - by, w) - 0.0034, u) - 0.0012;
    return Math.min(body, ring);
  };
}
const PENDANT_BOX = [[PC[0] - 0.036, PC[1] - 0.036, PC[2] - 0.012], [PC[0] + 0.036, PC[1] + 0.036, PC[2] + 0.034]];

function chainTemplate(shape) {
  return {
    slot: "accessory",
    socket: "Neck",
    // The links take ~3.6k; the pendant gets the rest to keep its outline round.
    tris: 4950,
    parts: [
      built("metal", (b) => chainLinks(b)),
      rigid("secondary", pendantField(shape), PENDANT_BOX, { h: 0.0004, tris: 1300, error: 0.0001 }),
    ],
  };
}

/* ── watch ───────────────────────────────────────────────────────────────── */

function wristFrame() {
  const s = arm("L")(0.935);
  return { c: s.c, t: s.tan.clone().normalize(), rx: s.rx, rz: s.rz };
}
const WF = wristFrame();
function wristLocal(x, y, z) {
  const q = [x - WF.c.x, y - WF.c.y, z - WF.c.z];
  const along = q[0] * WF.t.x + q[1] * WF.t.y + q[2] * WF.t.z;
  const px = q[0] - along * WF.t.x, py = q[1] - along * WF.t.y, pz = q[2] - along * WF.t.z;
  return { along, radial: Math.hypot(px / (WF.rx + 0.004), pz / (WF.rz + 0.004)), p: [px, py, pz] };
}
function watchStrapD(x, y, z) {
  const { along, radial } = wristLocal(x, y, z);
  const r = Math.min(WF.rx, WF.rz) + 0.004;
  return Math.max(Math.abs(radial - 1) * r - 0.003, Math.abs(along) - 0.0105);
}
function watchCaseD(x, y, z) {
  // On the back of the wrist (outer side, +X for the left arm).
  const c = [WF.c.x + WF.rx + 0.006, WF.c.y, WF.c.z];
  return sdRoundBox(x - c[0], y - c[1], z - c[2], 0.0045, 0.0165, 0.0155, 0.004);
}
function watchFaceD(x, y, z) {
  const c = [WF.c.x + WF.rx + 0.0108, WF.c.y, WF.c.z];
  return sdRoundBox(x - c[0], y - c[1], z - c[2], 0.0009, 0.0125, 0.0118, 0.0009);
}

/* ── headphones ──────────────────────────────────────────────────────────── */

const BAND = HAT_FIT.banded;
function headbandD(x, y, z) {
  // A padded band over the crown from ear to ear, its inside resting at the banded gap.
  const inner = scalpD(x, y, z) - BAND.hatGap();
  let d = Math.max(inner - 0.009, -inner);
  d = smax(d, Math.abs(z + 0.002) - 0.016, 0.004);
  d = smax(d, 1.63 - y, 0.004);
  return d;
}
function cupsD(x, y, z) {
  let d = 1;
  for (const s of [1, -1]) {
    const c = cupCentre(s); // inner face on the side of the head, the ear inside the cup (fit.mjs CUP)
    const lx = (x - c[0]) * s;
    const cyl = Math.max(Math.hypot(y - c[1], z - c[2]) - CUP.r, Math.abs(lx) - 0.014);
    d = Math.min(d, smin(sdRoundBox(lx, y - c[1], z - c[2], 0.014, CUP.r, CUP.r, 0.012), cyl + 0.004, 0.002));
    // Yoke from cup to band.
    d = Math.min(d, sdCone(x, y, z, [c[0], c[1] + 0.035, c[2]], [c[0] - 0.006 * s, 1.655, c[2] + 0.002], 0.006, 0.0055));
  }
  return d;
}

/** The point on the outermost draped cloth for a template's layer — used by built parts like hoodie drawstrings. */
function onCloth(p, off) {
  return onField(drapedBodyD, p, off);
}

void [lerp, gauss, coverage, hatInnerD, EYE, headD, sstep, legBand];

/* Chains are added last: their pendants are defined above, after TEMPLATES. */
Object.assign(TEMPLATES, {
  // One chain, a different pendant each: the catalog picks the template.
  acc_chain: chainTemplate("medallion"),
  acc_chain_star: chainTemplate("star"),
  acc_chain_bolt: chainTemplate("bolt"),
  acc_chain_crown: chainTemplate("crown"),
  acc_chain_heart: chainTemplate("heart"),
  acc_chain_ball: chainTemplate("ball"),
  acc_chain_football: chainTemplate("football"),
  acc_chain_trophy: chainTemplate("trophy"),
  acc_chain_number: chainTemplate("number"),
  acc_chain_diamond: chainTemplate("diamond"),
  acc_chain_dogtag: chainTemplate("dogtag"),
  acc_chain_chip: chainTemplate("chip"),
  acc_chain_dice: chainTemplate("dice"),
  acc_chain_horseshoe: chainTemplate("horseshoe"),
  acc_chain_clover: chainTemplate("clover"),
  // No pendant: heavy flat links.
  acc_chain_cuban: {
    slot: "accessory",
    socket: "Neck",
    tris: 3000,
    parts: [built("metal", (b) => chainLinks(b, CUBAN))],
  },
  // No pendant: a twisted rope.
  acc_chain_rope: {
    slot: "accessory",
    socket: "Neck",
    tris: 4900,
    parts: [built("metal", (b) => chainLinks(b, ROPE))],
  },
  // No pendant: stones set in a line of cups (secondary = the stones).
  acc_chain_tennis: {
    slot: "accessory",
    socket: "Neck",
    tris: 4800,
    parts: [built("metal", (b) => tennisCups(b)), built("secondary", (b) => tennisStones(b))],
  },
});

/* ── more eyewear: five frame styles on the shades' lens plane ───────────── */

const sdBox2 = (u, v, w, h, r) => {
  const qx = Math.abs(u) - w + r, qy = Math.abs(v) - h + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdEll2 = (u, v, a, b) => (Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
const rot2 = (u, v, deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [u * c + v * s, -u * s + v * c];
};

/**
 * Lens outlines per side, in metres around the shades' lens centre
 * (u: outward toward the temple, v: up). Negative inside.
 */
const LENS_SHAPES = {
  // Teardrop: a wide top, the lower inner corner dropping toward the cheek.
  aviator: (u, v) => smax(smin(sdEll2(u - 0.001, v - 0.001, 0.0255, 0.0172), sdEll2(u + 0.004, v + 0.005, 0.0205, 0.0182), 0.004), v - 0.0162, 0.003),
  round: (u, v) => Math.hypot(u + 0.001, v + 0.0005) - 0.0192,
  // Slightly trapezoid, wider at the brow.
  wayfarer: (u, v) => sdBox2(u + 0.0005, v + 0.0005, 0.0232 + 0.0024 * clamp(v / 0.017, -1, 1), 0.0168, 0.0062),
  // Narrow almond, the outer top corner swept up into a wing.
  cateye: (u, v) => {
    const [ru, rv] = rot2(u - 0.0145, v - 0.0075, 32);
    return smin(sdEll2(u, v + 0.0012, 0.0242, 0.0152), sdEll2(ru, rv, 0.0135, 0.0062), 0.0045);
  },
};

/** How far the outline reaches from the lens centre, toward the nose (-1) or the temple (+1), at height v. */
function lensReach(outline, v, dir) {
  let u = 0;
  while (Math.abs(u) < 0.05 && outline(u + dir * 0.0002, v) <= 0) u += dir * 0.0002;
  return u;
}
/** The lens surface's depth at (x, y). */
const lensSurfZ = (s, x, y) => (LENS_Z[s] - 0.25 * ((x - LENS.x * s) * s) * 0.2 - 0.9 * (x - LENS.x * s) ** 2 - 0.6 * (y - LENS.y) ** 2);

/** Arms from the hinge, hugging the side of the face, hooked behind the ears (the shades' path). */
function templesD(x, y, z, hingeX, r = 0.0021, hingeZ = null) {
  let d = 1;
  for (const ss of [1, -1]) {
    const ear = EAR_C[ss === 1 ? "L" : "R"];
    const p0 = [ss * hingeX, LENS.y + 0.008, (hingeZ ?? LENS_Z[ss]) - 0.004];
    const pA = [ss * Math.max(0.079, hingeX + 0.008), LENS.y + 0.009, 0.082];
    const pB = [ss * 0.0975, LENS.y + 0.01, 0.042];
    const p1 = [ss * (Math.abs(ear[0]) + 0.006), LENS.y + 0.011, ear[2] + 0.014];
    const p2 = [ss * (Math.abs(ear[0]) + 0.001), ear[1] + 0.01, ear[2] - 0.018];
    d = Math.min(d, sdCone(x, y, z, p0, pA, r, r * 0.97), sdCone(x, y, z, pA, pB, r * 0.97, r * 0.95), sdCone(x, y, z, pB, p1, r * 0.95, r * 0.9), sdCone(x, y, z, p1, p2, r * 0.9, r * 0.8));
  }
  return d;
}

/**
 * A pair of glasses from a lens outline: lenses, the rims round them, the
 * bridges between them and the temples. `rim` is the rim's half width in the
 * lens plane, `depth` its half thickness through it.
 */
function glasses(shape, { rim, depth, inset = 0.0005, bridges, temple = 0.0021, frameLook = null, accents = null }) {
  const outline = LENS_SHAPES[shape];
  const side = (x) => (x >= 0 ? 1 : -1);
  const uv = (s, x, y) => [(x - LENS.x * s) * s, y - LENS.y];
  const hingeX = LENS.x + lensReach(outline, 0.008, 1) - 0.0015;
  const bridgeEnds = bridges.map((b) => LENS.x + lensReach(outline, b.y, -1) + 0.0012);
  const bz = LENS_Z[1] + 0.001;
  const lensD = (x, y, z) => {
    const s = side(x);
    const [u, v] = uv(s, x, y);
    return smax(Math.abs(lensPlane(s, x, y, z)) - 0.0014, outline(u, v), 0.0008);
  };
  const frontD = (x, y, z) => {
    const s = side(x);
    const [u, v] = uv(s, x, y);
    let d = smax(Math.abs(lensPlane(s, x, y, z)) - depth, Math.abs(outline(u, v) + inset) - rim, 0.0006);
    bridges.forEach((b, i) => {
      const r = b.r ?? rim * 0.9;
      d = smin(d, sdCone(Math.abs(x), y, z, [0, LENS.y + b.y + (b.arch ?? 0), bz + 0.002], [bridgeEnds[i], LENS.y + b.y, bz - 0.002], r, r), 0.0008);
    });
    // Hinge blocks where the temples meet the front.
    d = smin(d, sdRoundBox(Math.abs(x) - hingeX - 0.0008, y - (LENS.y + 0.008), z - (LENS_Z[1] - 0.002), 0.0016, Math.max(temple, 0.0022) + 0.0006, 0.0032, 0.0008), 0.0006);
    return d;
  };
  const parts = [
    rigid("lens", lensD, [[-0.075, 1.6, 0.08], [0.075, 1.685, 0.16]], { h: 0.0006, ao: false, tris: 360 }),
    rigid("primary", frontD, [[-0.08, 1.6, 0.075], [0.08, 1.69, 0.16]], { h: 0.0005, look: frameLook, tris: 760 }),
    rigid("primary", (x, y, z) => templesD(x, y, z, hingeX, temple), [[-0.135, 1.6, -0.06], [0.135, 1.69, 0.13]], { h: 0.0008, look: frameLook, tris: 380 }),
  ];
  if (accents) {
    const pts = accents(outline).flatMap(([u, v]) => [1, -1].map((s) => [s * (LENS.x + u), LENS.y + v, lensSurfZ(s, s * (LENS.x + u), LENS.y + v) + depth * 0.7]));
    parts.push(rigid("secondary", (x, y, z) => Math.min(...pts.map((p) => Math.hypot(x - p[0], y - p[1], z - p[2]) - 0.0017)), [[-0.08, 1.6, 0.075], [0.08, 1.69, 0.16]], { h: 0.0004, tris: 160 }));
  }
  return { slot: "eyewear", look: "plastic", socket: "Face", tris: 1700, parts };
}

const METAL_FRAME = { roughness: 0.24, metalness: 0.85 };

/** One visor lens across both eyes, a brow bar along its top. */
const SHIELD = { y: LENS.y - 0.0015, w: 0.0712, h: 0.0232, top: LENS.y + 0.0158 };
const shieldZ = (x, y) => LENS_Z[1] + 0.0062 - 0.85 * x * x - 0.5 * (y - LENS.y) ** 2;
function shieldOutline(x, y) {
  let d = smax(sdEll2(x, y - SHIELD.y, SHIELD.w, SHIELD.h), y - SHIELD.top, 0.004);
  // Room for the nose.
  return smax(d, -sdEll2(x, y - (LENS.y - 0.027), 0.0125, 0.017), 0.003);
}
function shieldTemplate() {
  const hingeX = SHIELD.w - 0.0055;
  const hingeZ = shieldZ(hingeX, LENS.y + 0.008) + 0.002;
  return {
    slot: "eyewear",
    look: "plastic",
    socket: "Face",
    tris: 1600,
    parts: [
      rigid("lens", (x, y, z) => smax(Math.abs(z - shieldZ(x, y)) - 0.0016, shieldOutline(x, y), 0.0008), [[-0.08, 1.6, 0.08], [0.08, 1.68, 0.17]], { h: 0.0006, ao: false, tris: 360 }),
      rigid("primary", (x, y, z) => {
        // Brow bar: a band along the top edge, thicker than the lens, fading out down the sides.
        const band = Math.max(Math.abs(shieldOutline(x, y) + 0.001) - 0.0019, LENS.y + 0.004 - y + 0.01 * (Math.abs(x) / SHIELD.w) ** 4);
        let d = smax(Math.abs(z - shieldZ(x, y) - 0.0008) - 0.0028, band, 0.0008);
        // Nose pads.
        for (const s of [1, -1]) d = Math.min(d, sdEllipsoid(x - s * 0.0105, y - (LENS.y - 0.012), z - (shieldZ(0, LENS.y) - 0.0035), 0.0028, 0.0055, 0.0024));
        d = Math.min(d, sdRoundBox(Math.abs(x) - hingeX, y - (LENS.y + 0.008), z - (hingeZ - 0.002), 0.003, 0.0034, 0.004, 0.0012));
        return d;
      }, [[-0.085, 1.6, 0.075], [0.085, 1.69, 0.17]], { h: 0.0005, tris: 700 }),
      rigid("primary", (x, y, z) => templesD(x, y, z, hingeX, 0.0026, hingeZ), [[-0.135, 1.6, -0.06], [0.135, 1.69, 0.14]], { h: 0.0008, tris: 380 }),
    ],
  };
}

/* ── more watches: five cases on the same wrist ──────────────────────────── */

/** The wrist's own frame: a along the forearm, h out of the back of the wrist, w across it. */
const WN = (() => {
  const t = WF.t, k = t.x;
  const n = [1 - k * t.x, -k * t.y, -k * t.z];
  const l = Math.hypot(...n);
  return n.map((v) => v / l);
})();
const WB = [WF.t.y * WN[2] - WF.t.z * WN[1], WF.t.z * WN[0] - WF.t.x * WN[2], WF.t.x * WN[1] - WF.t.y * WN[0]];
function wl(x, y, z) {
  const q = [x - WF.c.x, y - WF.c.y, z - WF.c.z];
  return {
    a: q[0] * WF.t.x + q[1] * WF.t.y + q[2] * WF.t.z,
    h: q[0] * WN[0] + q[1] * WN[1] + q[2] * WN[2] - WF.rx,
    w: q[0] * WB[0] + q[1] * WB[1] + q[2] * WB[2],
  };
}
const H0 = 0.0015; // case back, above the skin on the back of the wrist
/** Rounded cylinder facing out of the wrist. */
const wCyl = (a, w, h, r, h0, half, round) => {
  const dr = Math.hypot(a, w) - r + round, dh = Math.abs(h - h0) - half + round;
  return Math.min(Math.max(dr, dh), 0) + Math.hypot(Math.max(dr, 0), Math.max(dh, 0)) - round;
};
const wCap = (a, w, h, p, q, r) => {
  const b = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const v = [a - p[0], w - p[1], h - p[2]];
  const t = clamp((v[0] * b[0] + v[1] * b[1] + v[2] * b[2]) / (b[0] ** 2 + b[1] ** 2 + b[2] ** 2), 0, 1);
  return Math.hypot(v[0] - b[0] * t, v[1] - b[1] * t, v[2] - b[2] * t) - r;
};
const strapOf = (half, thick) => (x, y, z) => {
  const { along, radial } = wristLocal(x, y, z);
  const r = Math.min(WF.rx, WF.rz) + 0.004;
  return Math.max(Math.abs(radial - 1) * r - thick, Math.abs(along) - half);
};
const WBOX = (() => {
  const c = [0, 1, 2].map((i) => [WF.c.x, WF.c.y, WF.c.z][i] + WN[i] * (WF.rx + 0.008));
  return [c.map((v) => v - 0.03), c.map((v) => v + 0.03)];
})();
const STRAP_BOX = [[0.29, 0.86, -0.05], [0.42, 0.98, 0.07]];
const local = (f) => (x, y, z) => {
  const { a, h, w } = wl(x, y, z);
  return f(a, w, h);
};
function watch(look, strap, parts) {
  return {
    slot: "accessory",
    look,
    socket: "Wrist_L",
    tris: 2600,
    // The strap is a plain band: a small share, so the case and dial keep their detail.
    parts: [rigid("primary", strap, STRAP_BOX, { h: 0.0008, tris: 560 }), ...parts.map(([mat, f, h, extra]) => rigid(mat, local(f), WBOX, { h, tris: 640, ...(extra ?? {}) }))],
  };
}

const WATCHES = {
  // Square sports digital: a coloured case, a big screen, two steel pushers a side.
  acc_watch_digital: watch("rubber", strapOf(0.0115, 0.0031), [
    ["secondary", (a, w, h) => sdRoundBox(h - (H0 + 0.0053), a, w, 0.0053, 0.0175, 0.016, 0.005), 0.0005],
    ["lens", (a, w, h) => sdRoundBox(h - (H0 + 0.0106), a, w, 0.0008, 0.0118, 0.011, 0.0022), 0.0004, { ao: false }],
    ["metal", (a, w, h) => Math.min(...[-1, 1].flatMap((sa) => [-1, 1].map((sw) => wCap(a, w, h, [sa * 0.009, sw * 0.0155, H0 + 0.0053], [sa * 0.009, sw * 0.0182, H0 + 0.0053], 0.0016)))), 0.0004],
  ]),
  // Diver: a big round steel case, a notched coloured bezel, a crown at three.
  acc_watch_diver: watch("rubber", strapOf(0.011, 0.0034), [
    ["metal", (a, w, h) => Math.min(wCyl(a, w, h, 0.0172, H0 + 0.0046, 0.0046, 0.0022), wCap(a, w, h, [0, 0.016, H0 + 0.005], [0, 0.0205, H0 + 0.005], 0.0024)), 0.0004],
    ["secondary", (a, w, h) => {
      const r = Math.hypot(a, w);
      let d = Math.max(Math.abs(r - 0.0151) - 0.0023, Math.abs(h - (H0 + 0.0102)) - 0.0014);
      const ang = Math.atan2(w, a);
      return d + 0.0005 * Math.max(0, Math.sin(ang * 60)) * sstep(0.0165, 0.0174, r);
    }, 0.0004],
    ["lens", (a, w, h) => wCyl(a, w, h, 0.013, H0 + 0.0098, 0.0009, 0.0004), 0.0004, { ao: false }],
  ]),
  // Chronograph: steel case, three coloured sub-dials, pushers either side of the crown.
  acc_watch_chrono: watch("leather", strapOf(0.0105, 0.003), [
    ["metal", (a, w, h) => {
      let d = wCyl(a, w, h, 0.0165, H0 + 0.0042, 0.0042, 0.002);
      d = Math.min(d, wCap(a, w, h, [0, 0.0155, H0 + 0.0045], [0, 0.0198, H0 + 0.0045], 0.0021));
      for (const s of [1, -1]) d = Math.min(d, wCap(a, w, h, [s * 0.0085, 0.0135, H0 + 0.0045], [s * 0.0108, 0.0175, H0 + 0.0045], 0.0015));
      // Hands from the centre.
      d = Math.min(d, wCap(a, w, h, [0, 0, H0 + 0.0094], [-0.0105, 0, H0 + 0.0094], 0.00055), wCap(a, w, h, [0, 0, H0 + 0.0094], [0, -0.0075, H0 + 0.0094], 0.00065));
      return d;
    }, 0.0004],
    ["secondary", (a, w, h) => Math.min(...[[0.0065, 0], [0, 0.0065], [0, -0.0065]].map(([ca, cw]) => Math.max(Math.abs(Math.hypot(a - ca, w - cw) - 0.0031) - 0.0008, Math.abs(h - (H0 + 0.009)) - 0.0004))), 0.00035],
    ["lens", (a, w, h) => wCyl(a, w, h, 0.0146, H0 + 0.0082, 0.0007, 0.0003), 0.0004, { ao: false }],
  ]),
  // Dress: slim steel case, a coloured dial, two hands, a thin strap.
  acc_watch_dress: watch("leather", strapOf(0.0078, 0.0025), [
    ["metal", (a, w, h) => {
      let d = wCyl(a, w, h, 0.0138, H0 + 0.0032, 0.0032, 0.0016);
      d = Math.min(d, wCap(a, w, h, [0, 0.013, H0 + 0.0034], [0, 0.0162, H0 + 0.0034], 0.0016));
      d = Math.min(d, wCap(a, w, h, [0, 0, H0 + 0.0075], [-0.0062, 0.0025, H0 + 0.0075], 0.00075), wCap(a, w, h, [0, 0, H0 + 0.0075], [0.0035, -0.0088, H0 + 0.0075], 0.0006));
      return d;
    }, 0.00035],
    ["secondary", (a, w, h) => wCyl(a, w, h, 0.0123, H0 + 0.0063, 0.0006, 0.0003), 0.00035],
  ]),
  // Rugged: a chunky octagonal case in the strap's colour, a ring bezel, steel studs.
  acc_watch_rugged: watch("rubber", strapOf(0.0135, 0.0039), [
    ["primary", (a, w, h) => {
      const box = sdRoundBox(h - (H0 + 0.006), a, w, 0.006, 0.0195, 0.0195, 0.0055);
      return smax(box, (Math.abs(a) + Math.abs(w)) * 0.7071 - 0.0235, 0.002);
    }, 0.0005],
    ["secondary", (a, w, h) => Math.max(Math.abs(Math.hypot(a, w) - 0.0142) - 0.0017, Math.abs(h - (H0 + 0.0124)) - 0.0008), 0.0004],
    ["lens", (a, w, h) => sdRoundBox(h - (H0 + 0.0122), a, w, 0.0007, 0.0088, 0.0088, 0.0015), 0.0004, { ao: false }],
    ["metal", (a, w, h) => Math.min(...[-1, 1].flatMap((sa) => [-1, 1].map((sw) => wCap(a, w, h, [sa * 0.0105, sw * 0.0185, H0 + 0.006], [sa * 0.0105, sw * 0.0215, H0 + 0.006], 0.0017)))), 0.0004],
  ]),
};

Object.assign(TEMPLATES, {
  eyewear_aviator: glasses("aviator", {
    rim: 0.0009,
    depth: 0.0017,
    bridges: [{ y: 0.0148, r: 0.001 }, { y: 0.0045, r: 0.0012, arch: 0.0035 }],
    temple: 0.0016,
    frameLook: METAL_FRAME,
  }),
  eyewear_round: glasses("round", { rim: 0.0011, depth: 0.0019, bridges: [{ y: 0.006, r: 0.0012, arch: 0.004 }], temple: 0.0016, frameLook: METAL_FRAME }),
  eyewear_wayfarer: glasses("wayfarer", {
    rim: 0.0029,
    depth: 0.0034,
    inset: 0.0012,
    bridges: [{ y: 0.007, r: 0.0026 }],
    temple: 0.0028,
    // Two rivets at each outer top corner.
    accents: () => [[0.021, 0.0132], [0.0245, 0.0105]],
  }),
  eyewear_shield: shieldTemplate(),
  eyewear_cateye: glasses("cateye", {
    rim: 0.0024,
    depth: 0.0031,
    inset: 0.001,
    bridges: [{ y: 0.006, r: 0.0022 }],
    temple: 0.0024,
    // Studs along the wing.
    accents: () => [[0.0215, 0.0118], [0.0262, 0.0155], [0.0168, 0.0128]],
  }),
  ...WATCHES,
});
