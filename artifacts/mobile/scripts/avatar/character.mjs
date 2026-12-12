/**
 * The base character, `sd_base_v3`: a stylised game avatar modelled as signed
 * distance fields and meshed by sdf.mjs.
 *
 * Everything else is built from this file:
 *  - the body field `bodyD` is the surface every skinned garment is offset
 *    from (templates.mjs), so clothing follows the real silhouette;
 *  - `bodyRegions` gives each region's skin weights, used for the body and
 *    for every garment vertex, so body and clothes deform together;
 *  - the cranium is exactly rig.HEAD, shared by every face shape, so hair,
 *    hats and eyewear fit all of them.
 *
 * Proportions (rest pose, metres): 1.80 tall, head 0.285 chin-to-crown,
 * shoulders 0.50 across the deltoids, waist 0.25, hips 0.30.
 */
import * as THREE from "three";
import { HEAD, REST, sideBone as B } from "./rig.mjs";
import { arm, leg, sgn, torsoWeights } from "./anatomy.mjs";
import { mix } from "./geometry.mjs";
import { clamp, gauss, rotation, sdCone, sdEllipsoid, sdRoundBox, smax, smin, sstep, Sweep, toLocal } from "./sdf.mjs";

const SIDES = ["L", "R"];

/**
 * Body build, -1 (slim) … 0 (base) … +1 (broad). The generator meshes the
 * body at 0 and samples the ±1 fields to bake the `buildSlim` / `buildBroad`
 * blendshapes; nothing else should change it.
 */
let BUILD = 0;
export function setBuild(b) {
  BUILD = b;
}
export const getBuild = () => BUILD;
const bk = (k) => 1 + k * BUILD; // scale factor for a body measurement

/**
 * Body frame, 0 (masculine) … 1 (feminine). Like BUILD, the generator meshes
 * at 0 and samples the field at 1 to bake the `frameFem` blendshape:
 * narrower shoulders and ribs, a higher waist pinch, fuller chest, wider
 * hips, slimmer neck and limbs.
 */
let FRAME = 0;
export function setFrame(f) {
  FRAME = f;
}
export const getFrame = () => FRAME;
const fk = (k) => 1 + k * FRAME;
/**
 * Feminine hips: built round and full (the original feminine pelvis, hip and
 * thigh tops), then the torso and legs narrowed together by this smooth
 * horizontal scale — so the hip stays one soft curve from waist to thigh
 * instead of separate bumps. Fraction by which x is scaled in, by height.
 */
export const hipIn = (y) =>
  0.17 * gauss(y, 0.9, 0.142) - 0.1 * gauss(y, 0.9, 0.092) + 0.0765 * gauss(y, 0.728, 0.092) + 0.2 * gauss(y, 1.04, 0.103) + 0.035 * gauss(y, 0.97, 0.09) + 0.05 * gauss(y, 1.0, 0.1) + 0.025 * gauss(y, 0.95, 0.04) - 0.06 * gauss(y, 0.875, 0.05);

/* ── limbs as swept tubes ────────────────────────────────────────────────── */

function frameOf(tan) {
  const t = new THREE.Vector3(...tan).normalize();
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), t);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const front = new THREE.Vector3().crossVectors(t, side).normalize();
  if (front.z < 0) front.negate();
  return { side: side.toArray(), front: front.toArray() };
}

function limbSweep(sampler, n) {
  const samples = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = sampler(t);
    samples.push({ c: s.c.toArray(), rx: s.rx, rz: s.rz, t, ...frameOf(s.tan.toArray()) });
  }
  return new Sweep(samples);
}

const SWEEPS = new Map();
/** The arm and leg sweeps for the current build. */
function sweeps() {
  let v = SWEEPS.get(`${BUILD}|${FRAME}`);
  if (!v) {
    v = {
      ARM: Object.fromEntries(SIDES.map((s) => [s, limbSweep(arm(s, BUILD, FRAME), 64)])),
      LEG: Object.fromEntries(SIDES.map((s) => [s, limbSweep(leg(s, BUILD, FRAME), 72)])),
      MUSCLES: Object.fromEntries(SIDES.map((s) => [s, limbMuscles(s, BUILD, FRAME)])),
    };
    SWEEPS.set(`${BUILD}|${FRAME}`, v);
  }
  return v;
}

/** A point on a limb: centre at t, pushed `f` along its front and `o` outward (away from the body midline). */
function onLimb(sampler, t, f = 0, o = 0) {
  const s = sampler(t);
  const { side, front } = frameOf(s.tan.toArray());
  const out = Math.sign(s.c.x) || 1;
  return [0, 1, 2].map((k) => s.c.getComponent(k) + front[k] * f + side[k] * o * out);
}

/** Muscle bellies on the limbs, as ellipsoids along the limb axis. */
function limbMuscles(side, build, frame = 0) {
  const A = arm(side, build, frame);
  const L = leg(side, build, frame);
  const tE = A.tJoint;
  const tK = L.tJoint;
  const m = (1 + 0.16 * build) * (1 - 0.16 * frame) * 0.92;
  const out = [];
  const axisRot = (sampler, t) => {
    const tan = sampler(t).tan;
    // Rotation that maps +Y to the limb tangent (limbs are close to vertical).
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan.clone().negate());
    const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
    return rotation(e.x, e.y, e.z);
  };
  const r = (a, b, c) => [a * m, b, c * m];
  // Sculpted athletic biceps, triceps, and brachioradialis bellies with smooth transitions
  out.push({ c: onLimb(A, tE * 0.54, 0.023 * m, 0.001), r: r(0.042, 0.078, 0.041), R: axisRot(A, tE * 0.54), k: 0.011 });
  out.push({ c: onLimb(A, tE * 0.44, -0.023 * m, 0.010), r: r(0.045, 0.082, 0.042), R: axisRot(A, tE * 0.44), k: 0.011 });
  out.push({ c: onLimb(A, tE + (1 - tE) * 0.28, 0.011, 0.006), r: r(0.036, 0.096, 0.034), R: axisRot(A, tE + (1 - tE) * 0.28), k: 0.013 });
  // Sculpted quads, VMO teardrop, hamstrings, patella, and organically tapered two-headed calf
  out.push({ c: onLimb(L, tK * 0.44, 0.026 * m, 0.017), r: r(0.060, 0.146, 0.054), R: axisRot(L, tK * 0.44), k: 0.013 });
  out.push({ c: onLimb(L, tK * 0.79, 0.024 * m, -0.018), r: r(0.038, 0.074, 0.036), R: axisRot(L, tK * 0.79), k: 0.012 });
  out.push({ c: onLimb(L, tK * 0.48, -0.022 * m, 0), r: r(0.059, 0.142, 0.050), R: axisRot(L, tK * 0.48), k: 0.014 });
  out.push({ c: onLimb(L, tK + (1 - tK) * 0.24, -0.015 * m, 0.010 * m), r: r(0.031, 0.094, 0.039), R: axisRot(L, tK + (1 - tK) * 0.24), k: 0.022 });
  out.push({ c: onLimb(L, tK + (1 - tK) * 0.29, -0.018 * m, -0.010 * m), r: r(0.033, 0.104, 0.041), R: axisRot(L, tK + (1 - tK) * 0.29), k: 0.023 });
  out.push({ c: onLimb(L, tK - 0.008, 0.032, 0), r: [0.025, 0.027, 0.019], R: axisRot(L, tK), k: 0.009 });
  out.push({ c: onLimb(L, tK + 0.042, 0.025, 0), r: [0.015, 0.026, 0.014], R: axisRot(L, tK + 0.042), k: 0.010 });
  out.push({ c: onLimb(L, tK + (1 - tK) * 0.28, 0.018 * m, 0.008), r: r(0.027, 0.088, 0.029), R: axisRot(L, tK + (1 - tK) * 0.28), k: 0.012 });
  return out;
}
const muscleD = (m, x, y, z) => {
  const l = toLocal(m.R, m.c, x, y, z);
  return sdEllipsoid(l[0], l[1], l[2], m.r[0], m.r[1], m.r[2]);
};

function armD(s, x, y, z) {
  const { ARM, MUSCLES } = sweeps();
  if (!ARM[s].near(x, y, z, 0.08)) return 1;
  const ev = ARM[s].eval(x, y, z);
  let d = ev.d;
  const [bi, tri, fore] = MUSCLES[s];
  d = smin(d, muscleD(bi, x, y, z), bi.k);
  d = smin(d, muscleD(tri, x, y, z), tri.k);
  d = smin(d, muscleD(fore, x, y, z), fore.k);
  // Clean stylized athletic arm grooves matching torso definition.
  const masc = 1 - 0.8 * FRAME;
  if (masc > 0.05 && ev.t > 0.14 && ev.t < 0.86) {
    const U = REST[B("Arm", s)], E = REST[B("ForeArm", s)], W = REST[B("Hand", s)];
    const ax = ev.t < 0.52 ? U[0] + (E[0] - U[0]) * (ev.t / 0.52) : E[0] + (W[0] - E[0]) * ((ev.t - 0.52) / 0.48);
    const az = ev.t < 0.52 ? U[2] + (E[2] - U[2]) * (ev.t / 0.52) : E[2] + (W[2] - E[2]) * ((ev.t - 0.52) / 0.48);
    const outX = (x - ax) * sgn(s); // + = outer side of arm
    const fwdZ = z - az; // + = front of arm
    // Clean deltoid-insertion V-groove (outer/front/back cap separation)
    d += 0.0044 * masc * sstep(-0.005, 0.022, outX) * gauss(ev.t, 0.23, 0.032) * gauss(fwdZ, 0.0, 0.034);
    // Smooth lateral biceps-triceps sulcus running down the outer upper arm
    d += 0.0042 * masc * sstep(0.005, 0.028, outX) * sstep(0.19, 0.27, ev.t) * sstep(0.50, 0.41, ev.t) * gauss(fwdZ, -0.004, 0.015);
    // Front-inner biceps/cubital crease at the elbow
    d += 0.0038 * masc * sstep(0.008, 0.028, fwdZ) * gauss(ev.t, 0.50, 0.025) * gauss(outX, -0.004, 0.026);
    // Smooth posterior triceps horseshoe cleft on the back of the upper arm
    d += 0.0038 * masc * sstep(-0.010, -0.030, fwdZ) * sstep(0.22, 0.30, ev.t) * sstep(0.48, 0.40, ev.t) * gauss(outX, 0.004, 0.014);
    // Clean forearm brachioradialis longitudinal line
    d += 0.0032 * masc * sstep(0.004, 0.022, fwdZ) * sstep(0.55, 0.62, ev.t) * sstep(0.84, 0.74, ev.t) * gauss(outX, 0.006, 0.012);
  }
  return d;
}

function legD(s, x, y, z) {
  if (FRAME) x *= 1 + FRAME * hipIn(y);
  const { LEG, MUSCLES } = sweeps();
  if (!LEG[s].near(x, y, z, 0.08)) return 1;
  const ev = LEG[s].eval(x, y, z);
  let d = ev.d;
  const [, , , quad, vmo, ham, calfLat, calfMed, knee, patTendon, shin] = MUSCLES[s];
  d = smin(d, muscleD(quad, x, y, z), quad.k);
  d = smin(d, muscleD(vmo, x, y, z), vmo.k);
  d = smin(d, muscleD(ham, x, y, z), ham.k);
  d = smin(d, muscleD(calfLat, x, y, z), calfLat.k);
  d = smin(d, muscleD(calfMed, x, y, z), calfMed.k);
  d = smin(d, muscleD(knee, x, y, z), knee.k);
  d = smin(d, muscleD(patTendon, x, y, z), patTendon.k);
  d = smin(d, muscleD(shin, x, y, z), shin.k);
  // Clean stylized athletic leg grooves: quads, VMO, patella framing, shin ridge, and subtle calf contour.
  const masc = 1 - 0.8 * FRAME;
  if (masc > 0.05 && ev.t > 0.14 && ev.t < 0.88) {
    const H = REST[B("UpLeg", s)], K = REST[B("Leg", s)], A = REST[B("Foot", s)];
    const lx = ev.t < 0.52 ? H[0] + (K[0] - H[0]) * (ev.t / 0.52) : K[0] + (A[0] - K[0]) * ((ev.t - 0.52) / 0.48);
    const lz = ev.t < 0.52 ? H[2] + (K[2] - H[2]) * (ev.t / 0.52) : K[2] + (A[2] - K[2]) * ((ev.t - 0.52) / 0.48);
    const outX = (x - lx) * sgn(s); // + = outer side of leg
    const fwdZ = z - lz; // + = front of leg
    const front = sstep(0.015, 0.042, fwdZ);
    const back = sstep(-0.015, -0.040, fwdZ);
    // Outer quad (rectus femoris / vastus lateralis) separation
    d += 0.0046 * masc * front * sstep(0.16, 0.24, ev.t) * sstep(0.47, 0.40, ev.t) * gauss(outX, 0.025, 0.014);
    // Inner VMO teardrop groove above the knee
    d += 0.0048 * masc * front * sstep(0.28, 0.35, ev.t) * sstep(0.49, 0.43, ev.t) * gauss(outX, -0.022, 0.013);
    // Soft patella side & infrapatellar framing
    d += 0.0032 * masc * front * gauss(ev.t, 0.522, 0.030) * (gauss(outX, 0.024, 0.012) + gauss(outX, -0.023, 0.012));
    d += 0.0020 * masc * front * gauss(ev.t, 0.552, 0.018) * (gauss(outX, 0.015, 0.011) + gauss(outX, -0.015, 0.011));
    // Front-outer shin / tibialis anterior ridge groove
    d += 0.0034 * masc * front * sstep(0.58, 0.64, ev.t) * sstep(0.86, 0.78, ev.t) * gauss(outX, 0.015, 0.012);
    // Subtle back of calf: gentle gastrocnemius cleft + smooth taper into Achilles (no harsh lump/notch)
    d += 0.0022 * masc * back * sstep(0.56, 0.62, ev.t) * sstep(0.76, 0.70, ev.t) * gauss(outX, 0, 0.014);
    d += 0.0018 * masc * back * gauss(ev.t, 0.755 - 0.25 * Math.abs(outX), 0.022) * gauss(outX, 0, 0.040);
  }
  return d;
}

/* ── torso, neck and shoulders ───────────────────────────────────────────── */

const DELT_R = Object.fromEntries(SIDES.map((s) => [s, rotation(0, 0, sgn(s) * 0.42)]));
const PEC_R = Object.fromEntries(SIDES.map((s) => [s, rotation(0.05, sgn(s) * 0.16, sgn(s) * -0.07)]));

function deltoidD(s, x, y, z) {
  const k = bk(0.13) * fk(-0.48);
  const l = toLocal(DELT_R[s], [(0.174 + 0.006 * BUILD - 0.042 * FRAME) * sgn(s), 1.360 - 0.02 * FRAME, -0.008], x, y, z);
  return sdEllipsoid(l[0], l[1], l[2], 0.047 * k, 0.063 * bk(0.05) * fk(-0.25), 0.049 * k);
}

/** The feminine frame's horizontal scale-in of the torso by height (x is multiplied by it): waist cinch plus hipIn. */
export const femTorsoIn = (y) => 1 + 0.11 * gauss(y, 1.15, 0.07) + 0.07 * gauss(y, 1.07, 0.06) + hipIn(y);

function torsoD(x, y, z) {
  if (y < 0.72 || y > 1.72 || Math.abs(x) > 0.38) return Math.max(0.09, Math.abs(y - 1.2) - 0.52);
  const x0 = x, ax0 = Math.abs(x);
  if (FRAME) x *= 1 + FRAME * (femTorsoIn(y) - 1);
  const ax = Math.abs(x);
  const w = bk(0.085) * fk(-0.14), dp = bk(0.07) * fk(-0.04);
  // Athletic male V-taper flowing smoothly into sturdy obliques (no hourglass pinch).
  let d = sdEllipsoid(x, y - 1.272, z - 0.006, 0.143 * w, 0.158, 0.104 * dp);
  d = smin(d, sdEllipsoid(x, y - 1.348, z - 0.002, 0.152 * bk(0.1) * fk(-0.26), 0.068, 0.092 * dp), 0.036 + 0.025 * FRAME);
  const side = x >= 0 ? "L" : "R";
  {
    const pk = bk(0.16) * fk(0.16);
    const l = toLocal(PEC_R[side], [0.063 * sgn(side) * w, 1.326 - 0.016 * FRAME, (0.064 + 0.010 * FRAME) * dp], x, y, z);
    d = smin(d, sdEllipsoid(l[0], l[1], l[2], 0.086 * pk * fk(-0.1), 0.054 * pk * fk(0.08), 0.045 * pk * fk(0.42)), 0.023 + 0.016 * FRAME);
    // Smooth anterior-axillary bridge sweeping the outer pec into the front deltoid.
    d = smin(d, sdCone(ax, y, z, [0.082 * w, 1.318 - 0.014 * FRAME, 0.054 * dp], [(0.168 - 0.036 * FRAME) * bk(0.06), 1.352 - 0.016 * FRAME, 0.008], 0.033 * bk(0.1) * fk(-0.2), 0.029 * bk(0.1) * fk(-0.25)), 0.028);
  }
  d = smin(d, sdEllipsoid(ax - 0.098 * w, y - 1.258, z + 0.018, 0.061 * bk(0.16) * fk(-0.42), 0.132, 0.066), 0.024 + 0.018 * FRAME); // sculpted lats
  // Broad, smoothly blended upper-back scapulae (no center-back pinch).
  d = smin(d, sdEllipsoid(ax - 0.072 * w, y - 1.324, z + 0.034 * dp, 0.052 * bk(0.12) * fk(-0.28), 0.070, 0.034 * dp), 0.028); // scapulae
  // Athletic male waist & oblique flank bridge (clean V-taper without hourglass pinch or boxy cylinder).
  d = smin(d, sdEllipsoid(x, y - 1.082, z - 0.004, 0.122 * bk(0.11) * fk(-0.34), 0.148, 0.088 * bk(0.13) * fk(-0.14)), 0.066);
  d = smin(d, sdEllipsoid(ax - 0.090 * w, y - 1.072, z - 0.002, 0.032 * bk(0.10) * fk(-0.45), 0.118, 0.062 * dp), 0.046); // lower oblique bridge
  d = smin(d, sdEllipsoid(x, y - 0.948, z + 0.004, (0.112 + 0.047 * FRAME) * bk(0.07), 0.10 - 0.004 * FRAME, 0.096 * bk(0.07)), 0.082 + 0.028 * FRAME); // compact masculine pelvis
  d = smin(d, sdEllipsoid(ax - 0.061 * bk(0.05), y - 0.914, z + 0.046 * bk(0.08), 0.072 * bk(0.08) * fk(0.1), 0.079, 0.063 * bk(0.08) * fk(0.16)), 0.032 + 0.024 * FRAME); // sculpted athletic glutes
  d = smin(d, sdEllipsoid(ax - ((0.082 + 0.030 * FRAME) * bk(0.06) + 0.011 * FRAME), y - (0.935 + 0.005 * FRAME), z + 0.004, 0.018 + 0.044 * FRAME, 0.074 - 0.004 * FRAME, 0.064 + 0.006 * FRAME), 0.044 + 0.03 * FRAME);
  // Trapezius: clean continuous diagonal slope from neck base into crisp deltoid cap (below y=1.50 neck seam).
  d = smin(d, sdCone(ax, y, z, [0.026, 1.458 + 0.004 * BUILD, -0.022], [(0.160 - 0.032 * FRAME) * bk(0.04), 1.388 - 0.016 * FRAME, -0.014], 0.030 * bk(0.16) * fk(-0.35), 0.028 * bk(0.12) * fk(-0.3)), 0.040);
  d = smin(d, deltoidD(side, x, y, z), 0.026 + 0.024 * FRAME);

  // Surface detail (inward is positive, outward is negative) — clean stylized athletic muscle relief.
  const front = sstep(0.0, 0.05, z);
  const back = sstep(0.0, -0.05, z);
  const masc = 1 - 0.82 * FRAME;
  let dent = 0;
  // Smooth sternum & clean under-pec plane
  dent += 0.0036 * masc * front * gauss(x0, 0, 0.016) * gauss(y, 1.320, 0.034) * sstep(0.05, 0.085, z); // sternum cleft
  dent += (0.0048 - 0.0024 * FRAME) * front * gauss(y, 1.268, 0.015) * gauss(ax0, 0.064, 0.042); // under-pec plane
  // Subtle male nipples seated cleanly above under-pec shadow
  dent -= 0.0018 * masc * front * gauss(ax0, 0.074, 0.0048) * gauss(y, 1.298, 0.0048) * sstep(0.05, 0.08, z);
  // Clean athletic abdominal planes, obliques & V-cut
  dent += 0.0036 * masc * front * gauss(x0, 0, 0.013) * sstep(0.99, 1.05, y) * sstep(1.27, 1.21, y); // linea alba
  dent += 0.0032 * masc * front * gauss(ax0, 0.064, 0.016) * sstep(1.01, 1.06, y) * sstep(1.25, 1.19, y) * sstep(0.04, 0.075, z); // semilunaris
  dent += 0.0024 * masc * front * gauss(ax0, 0.034, 0.026) * (gauss(y, 1.186, 0.011) + gauss(y, 1.132, 0.011) + gauss(y, 1.078, 0.011)) * sstep(0.04, 0.075, z); // horizontal ab bands
  dent += 0.0032 * masc * sstep(-0.02, 0.05, z) * gauss(ax0, 0.108, 0.020) * sstep(1.04, 1.11, y) * sstep(1.26, 1.19, y); // oblique/serratus cut
  dent += 0.0026 * masc * front * gauss(ax0 - (y - 0.96) * 0.55, 0.042, 0.014) * sstep(0.955, 0.985, y) * sstep(1.065, 1.025, y) * sstep(0.04, 0.075, z); // lower iliac V-cut
  dent += 0.0020 * masc * front * gauss(ax0 - (1.40 - y) * 0.42, 0.114, 0.018) * sstep(1.30, 1.34, y) * sstep(1.41, 1.37, y); // subtle deltopectoral groove
  dent += 0.0048 * front * gauss(x0, 0, 0.006) * gauss(y, 1.024, 0.006); // navel
  // Back: smooth central spine furrow, organic scapulae framing & balanced lumbar curve
  dent += 0.0044 * back * gauss(x0, 0, 0.018) * sstep(0.95, 1.04, y) * sstep(1.42, 1.33, y); // spine groove
  dent += 0.0042 * back * gauss(y, 1.048, 0.056) * sstep(0.12, 0.04, ax0); // lumbar curve
  dent += 0.0024 * masc * back * gauss(ax0, 0.060, 0.018) * sstep(1.25, 1.29, y) * sstep(1.40, 1.35, y); // medial scapula line
  dent += 0.0024 * masc * back * gauss(y, 1.260, 0.022) * gauss(ax0, 0.086, 0.042); // lower-scapula contour
  dent += 0.0028 * masc * back * gauss(ax0, 0.134, 0.018) * sstep(1.27, 1.31, y) * sstep(1.39, 1.35, y); // rear-deltoid / lat crease
  // Pronounced sculpted collarbones & jugular notch
  dent -= 0.0056 * front * gauss(y, 1.415, 0.0065) * gauss(ax0, 0.074, 0.038); // prominent collarbones
  dent += 0.0040 * front * gauss(y, 1.432, 0.008) * gauss(ax0, 0.068, 0.032); // crisp supraclavicular hollow
  dent += 0.0048 * front * gauss(x0, 0, 0.011) * gauss(y, 1.428, 0.011); // crisp jugular notch
  return d + dent;
}

/** Neck: a thicker, athletic column from the trapezius up inside the head, with the jaw crease done by the head mesh. */
function neckD(x, y, z) {
  if (y < 1.33 || y > 1.7 || Math.abs(x) > 0.12) return 1;
  const k = bk(0.08) * fk(-0.24);
  let d = sdCone(x, y, z, [0, 1.38, -0.018], [0, 1.62, -0.004], 0.062 * k, 0.054 * bk(0.05) * fk(-0.2));
  // Sternocleidomastoid: two cords from behind the ears to the collarbones.
  for (const s of [1, -1]) d = smin(d, sdCone(x, y, z, [0.050 * s, 1.56, -0.016], [0.017 * s * k, 1.43, 0.043 * k], 0.015, 0.012), 0.02);
  return d;
}

/* ── hands ───────────────────────────────────────────────────────────────── */

const HAND = Object.fromEntries(
  SIDES.map((side) => {
    const s = arm(side)(1);
    const dir = s.tan.clone().normalize();
    const inward = new THREE.Vector3(-sgn(side), 0, 0);
    inward.addScaledVector(dir, -inward.dot(dir)).normalize();
    // Palms face the thighs, turned a little toward the front.
    inward.applyAxisAngle(dir, sgn(side) * -0.32);
    const front = new THREE.Vector3().crossVectors(dir, inward).normalize();
    if (front.z < 0) front.negate();
    return [side, { o: s.c.clone().addScaledVector(dir, -0.004), dir, inward, front }];
  })
);

const HS = 1.03; // sculpted athletic hand scale
/**
 * Fingers: [knuckleA, widthPos (+ = toward thumb), proximal, middle, distal
 * lengths, baseRadius, splay (rad), curl (rad)].
 * Arched knuckle line (middle furthest, pinky stepped back) and fuller
 * tapered digits for a clean stylized hand.
 */
const FINGERS = [
  [0.086, 0.0245, 0.040, 0.025, 0.020, 0.0100, 0.012, 0.19],
  [0.090, 0.0080, 0.044, 0.027, 0.021, 0.0104, 0.000, 0.23],
  [0.085, -0.0085, 0.041, 0.026, 0.020, 0.0098, -0.010, 0.28],
  [0.077, -0.0245, 0.034, 0.021, 0.017, 0.0088, -0.020, 0.33],
];

function handLocal(side, x, y, z) {
  const H = HAND[side];
  const qx = x - H.o.x, qy = y - H.o.y, qz = z - H.o.z;
  return [
    (qx * H.dir.x + qy * H.dir.y + qz * H.dir.z) / HS, // a: wrist -> fingertips
    (qx * H.front.x + qy * H.front.y + qz * H.front.z) / HS, // b: pinky (-) -> thumb (+)
    (qx * H.inward.x + qy * H.inward.y + qz * H.inward.z) / HS, // c: back (-) -> palm (+)
  ];
}

function handD(side, x, y, z) {
  const [a, b, c] = handLocal(side, x, y, z);
  if (a < -0.05 || a > 0.21 || Math.abs(b) > 0.095 || Math.abs(c) > 0.08) return 1;
  // Fuller athletic palm with relaxed, naturally held fingers and tucked thumb.
  let d = sdEllipsoid(a - 0.014, b, c + 0.001, 0.027, 0.028, 0.0175); // wrist heel
  d = smin(d, sdEllipsoid(a - 0.052, b - 0.001, c - 0.001, 0.044, 0.038, 0.0175), 0.018); // central metacarpal body
  d = smin(d, sdCone(a, b, c, [0.079, 0.022, 0.0015], [0.073, -0.024, 0.0015], 0.0105, 0.0100), 0.016);
  d = smin(d, sdEllipsoid(a - 0.034, b - 0.023, c - 0.009, 0.029, 0.019, 0.0155), 0.015); // thenar pad
  d = smin(d, sdEllipsoid(a - 0.042, b + 0.024, c - 0.006, 0.032, 0.014, 0.015), 0.014); // hypothenar pad
  d += 0.0028 * gauss(a, 0.054, 0.018) * gauss(b, -0.002, 0.018) * sstep(0.0, 0.014, c);
  // Gentle, natural athletic curl with fingers held closer together.
  for (const [ka, w, l1, l2, l3, r, splay, curl] of FINGERS) {
    const k0 = [ka, w, 0.001];
    const sx = Math.sin(splay);
    const seg = (p, l, th) => [p[0] + l * Math.cos(th), p[1] + l * sx, p[2] + l * Math.sin(th)];
    const k1 = seg(k0, l1, curl);
    const k2 = seg(k1, l2, curl * 1.85);
    const k3 = seg(k2, l3, curl * 2.35);
    const f = Math.min(
      sdCone(a, b, c, k0, k1, r, r * 0.92),
      sdCone(a, b, c, k1, k2, r * 0.92, r * 0.85),
      sdCone(a, b, c, k2, k3, r * 0.85, r * 0.74)
    );
    d = smin(d, f, 0.0040);
  }
  // Natural tucked thumb posture (no awkward outward jut).
  const t0 = [0.020, 0.024, 0.007];
  const t1 = [0.046, 0.043, 0.020];
  const t2 = [0.071, 0.047, 0.032];
  const thumb = Math.min(sdCone(a, b, c, t0, t1, 0.0140, 0.0116), sdCone(a, b, c, t1, t2, 0.0112, 0.0092));
  d = smin(d, thumb, 0.0105);
  d -= 0.0007 * gauss(a, 0.082, 0.008) * sstep(0, -0.012, c) * sstep(0.028, 0.016, Math.abs(b));
  return d * HS;
}

/** Skin weights for the hand: uses extended finger bones on the base body, core Hand bone on garments. */
function handWeights(side, x, y, z, detailBones) {
  if (!detailBones) return { [B("Hand", side)]: 1 };
  const [a, b, c] = handLocal(side, x, y, z);
  const hand = B("Hand", side);
  // Thumb region: high +b and moderate a, plus palm-forward +c.
  const thumbK = sstep(0.030, 0.044, b) * sstep(0.010, 0.032, a) * sstep(0.088, 0.068, a) * sstep(-0.004, 0.012, c);
  if (thumbK > 0.01) return mix({ [hand]: 1 }, { [B("HandThumb1", side)]: 1 }, thumbK);
  // Fingers past the knuckle arch: split smoothly between Index/Middle and Ring/Pinky for pointing & curls.
  const fingerK = sstep(0.074, 0.094, a);
  if (fingerK > 0.01) {
    const ringShare = sstep(0.004, -0.006, b);
    const fWeights = mix({ [B("HandIndex1", side)]: 1 }, { [B("HandRing1", side)]: 1 }, ringShare);
    return mix({ [hand]: 1 }, fWeights, fingerK);
  }
  return { [hand]: 1 };
}

/* ── feet ────────────────────────────────────────────────────────────────── */

function footD(side, x, y, z) {
  const s = sgn(side);
  const cx = REST[B("Foot", side)][0];
  if (Math.abs(x - cx) > 0.088 || y > 0.17 || z < -0.10 || z > 0.22) return 1;
  const lx = (x - cx) * s; // + = outer side
  // Sleek athletic foot: curved ankle-to-instep transition (no steep doorstop ramp), tapered heel, flat forefoot, and longer toes.
  let d = sdEllipsoid(lx + 0.001, y - 0.026, z + 0.014, 0.027, 0.026, 0.029); // sleeker sculpted heel
  // Trim anterior ankle-to-instep tendon & sleek Achilles-to-heel sweep (no swollen ankle cuff)
  d = smin(d, sdCone(lx, y, z, [0.0, 0.094, -0.001], [-0.002, 0.034, 0.044], 0.019, 0.021), 0.013);
  d = smin(d, sdCone(lx, y, z, [0.0, 0.095, -0.013], [0.001, 0.027, -0.020], 0.015, 0.023), 0.012);
  // Delicate medial (higher) & lateral (lower) malleolus ankle bones
  d = smin(d, sdEllipsoid(lx + 0.020, y - 0.079, z + 0.003, 0.0075, 0.0095, 0.0085), 0.006);
  d = smin(d, sdEllipsoid(lx - 0.020, y - 0.072, z + 0.005, 0.0075, 0.0090, 0.0085), 0.006);
  // Lower, sleeker midfoot arch & flatter forefoot ball (pulled back so toes read long and distinct)
  d = smin(d, sdEllipsoid(lx - 0.002, y - 0.024, z - 0.042, 0.034, 0.021, 0.056), 0.020);
  d = smin(d, sdEllipsoid(lx - 0.003, y - 0.016, z - 0.090, 0.039, 0.015, 0.026), 0.016);
  // Five longer, sleeker, closely nestled cascading toes (dominant big toe, cleanly inside shoe sole & hide bounds).
  const toes = [
    [-0.023, 0.098, 0.150, 0.0122, 0.0110], // dominant big toe
    [-0.005, 0.102, 0.148, 0.0085, 0.0074], // 2nd toe
    [0.009, 0.101, 0.143, 0.0078, 0.0068],  // 3rd toe
    [0.022, 0.098, 0.136, 0.0072, 0.0062],  // 4th toe
    [0.033, 0.094, 0.127, 0.0066, 0.0056],  // pinky toe
  ];
  for (const [tx, z0, z1, r0, r1] of toes) {
    const t = sdCone(lx, y, z, [tx, 0.0145, z0], [tx, 0.014, z1], r0, r1);
    d = smin(d, t, 0.0034);
  }
  // Defined inner arch.
  d += 0.0070 * gauss(y, 0.008, 0.012) * gauss(z, 0.036, 0.038) * sstep(0, 0.03, -lx);
  // Crisp flat sole grounded cleanly on the floor (matching shoe sole clearance).
  return smax(d, 0.004 - y, 0.004);
}

/* ── the body field ──────────────────────────────────────────────────────── */

const footWeights = (s, x, y, z) => {
  let w = mix({ [B("Foot", s)]: 1 }, { [B("Leg", s)]: 1 }, sstep(0.075, 0.105, y) * sstep(0.03, -0.03, z) * 0.6);
  // Toes bend at the ball of the foot.
  w = mix(w, { [B("ToeBase", s)]: 1 }, sstep(0.095, 0.13, z));
  return w;
};

/** Distance to every body region, with its skin weights. */
export function bodyRegions(x, y, z, { detailBones = false } = {}) {
  const { ARM, LEG } = sweeps();
  const r = [];
  r.push({ d: torsoD(x, y, z), w: torsoWeights({ x, y, z }), name: "torso" });
  const n = neckD(x, y, z);
  let nw = mix({ Spine2: 0.55, Neck: 0.45 }, { Neck: 1 }, sstep(1.41, 1.47, y));
  nw = mix(nw, { Head: 1 }, sstep(1.48, 1.54, y));
  r.push({ d: n, w: nw, name: "neck" });
  for (const s of SIDES) {
    const a = ARM[s].near(x, y, z, 0.05) ? ARM[s].eval(x, y, z) : { d: 1, t: 0 };
    let aw = arm(s)(a.t).w;
    if (detailBones && a.t > 0.55) {
      const rollK = sstep(0.58, 0.88, a.t) * (1 - sstep(0.95, 1.0, a.t) * 0.4);
      aw = mix(aw, { [B("ForeArmRoll", s)]: 1 }, rollK);
    }
    r.push({ d: armD(s, x, y, z), w: aw, name: "arm", side: s, t: a.t });
    r.push({ d: deltoidD(s, x, y, z), w: { [B("Shoulder", s)]: 0.35, [B("Arm", s)]: 0.65 }, name: "deltoid", side: s });
    r.push({ d: handD(s, x, y, z), w: handWeights(s, x, y, z, detailBones), name: "hand", side: s });
    const l = LEG[s].near(x, y, z, 0.05) ? LEG[s].eval(x, y, z) : { d: 1, t: 0 };
    r.push({ d: legD(s, x, y, z), w: leg(s)(l.t).w, name: "leg", side: s, t: l.t });
    r.push({ d: footD(s, x, y, z), w: footWeights(s, x, y, z), name: "foot", side: s });
  }
  return r;
}

/** The nearest region and its limb parameter — garments use this to cut sleeves and legs. */
export function bodyPart(x, y, z) {
  let best = null;
  for (const r of bodyRegions(x, y, z)) if (!best || r.d < best.d) best = r;
  return best;
}

/**
 * Which hide region (rig.BODY_REGIONS) a point on the skin belongs to. The
 * boundaries are chosen so each standard garment covers whole regions with
 * a margin — e.g. short sleeves end inside "elbows", shorts inside "knees".
 */
export function regionOf(x, y, z) {
  const p = bodyPart(x, y, z);
  const radialNeck = Math.hypot(x, (z + 0.012) * 0.92);
  switch (p.name) {
    case "neck":
      return "neck";
    case "hand":
      return "hands";
    case "foot":
      return "feet";
    case "deltoid":
      return "shoulders";
    case "arm":
      return p.t < 0.25 ? "upperArms" : p.t < 0.5 ? "elbows" : p.t < 0.88 ? "forearms" : "hands";
    case "leg": {
      if (p.t < 0.12) return y > 1.0 ? "abdomen" : y > 0.93 ? "waist" : "hips";
      if (p.t < 0.42) return "thighs";
      if (p.t < 0.62) return "knees";
      if (y > 0.165) return "shins";
      return y > 0.095 ? "ankles" : "feet";
    }
    default: {
      // torso
      // The neck reaches down to where any neckline might sit, so the shoulders below it can be hidden by a crew neck.
      if (y > 1.36 && radialNeck < 0.125) return "neck";
      if (y > 1.3 || Math.abs(x) > 0.12 * (y > 1.18 ? 1 : 10)) return "shoulders";
      if (y > 1.18) return "chest";
      if (y > 1.0) return "abdomen";
      // Where tops end and bottoms begin: covered by both together, neither alone, so never hidden.
      if (y > 0.93) return "waist";
      return "hips";
    }
  }
}

/** Limb parameter (0 at the shoulder/hip → 1 at wrist/ankle) for a point near that limb. */
export function limbT(kind, side, x, y, z) {
  const { ARM, LEG } = sweeps();
  const S = kind === "arm" ? ARM[side] : LEG[side];
  return S.eval(x, y, z).t;
}

/** Distance to a limb's centre-line tube and the parameter of the nearest point (cheap: no muscles). */
export function limbParam(kind, side, x, y, z) {
  const { ARM, LEG } = sweeps();
  const S = kind === "arm" ? ARM[side] : LEG[side];
  if (!S.near(x, y, z, 0.09)) return { d: 1, t: -1 };
  return S.eval(x, y, z);
}

/**
 * A smooth hull over the trunk that cloth hangs from: chest to hips without
 * the abs, navel, spine groove or the dip under the pecs. Garments inflate
 * the union of this and the body, so fabric bridges hollows instead of
 * shrink-wrapping every muscle.
 */
export function drapeD(x, y, z) {
  if (y < 0.78 || y > 1.5 || Math.abs(x) > 0.24) return 0.1;
  // Tailored athletic drape matching the widened male waist & V-taper silhouette.
  let d = sdEllipsoid(x, y - 1.305, z - 0.005, 0.148, 0.168, 0.106);
  d = smin(d, sdEllipsoid(x, y - 1.082, z - 0.003, 0.132, 0.162, 0.093), 0.11);
  d = smin(d, sdEllipsoid(x, y - 0.942, z + 0.004, 0.123, 0.098, 0.098), 0.095);
  return d + 0.004;
}

/** The body's parts, for garments that follow one region. */
export const PARTS = { torsoD, neckD, armD, legD, footD, handD, deltoidD };

export function bodyD(x, y, z, { hands = true, feet = true } = {}) {
  let d = torsoD(x, y, z);
  if (y > 1.3) d = smin(d, neckD(x, y, z), 0.04);
  let legs = 1;
  for (const s of SIDES) {
    const sx = sgn(s) * x;
    if (sx > 0.05 && y > 0.6) {
      // Tight blend in the armpit, soft over the deltoid.
      const kArm = 0.008 + 0.038 * sstep(1.28, 1.4, y);
      let a = armD(s, x, y, z);
      if (hands && y < 0.97) a = smin(a, handD(s, x, y, z), 0.012);
      d = smin(d, a, kArm);
    }
    if (sx > -0.04 && y < 1.1) {
      let l = legD(s, x, y, z);
      if (feet && y < 0.19) l = smin(l, footD(s, x, y, z), 0.016);
      legs = Math.min(legs, l); // no blend between the thighs
    }
  }
  // Hips into thighs: soft at the sides, tight in the crotch.
  const kLeg = (0.004 + 0.05 * sstep(0.8, 0.93, y)) * (0.3 + 0.7 * sstep(0.02, 0.09, Math.abs(x)));
  d = smin(d, legs, kLeg);
  return d;
}

/* ── head ────────────────────────────────────────────────────────────────── */

const [CX, CY, CZ] = HEAD.center;
const [RX, RY, RZ] = HEAD.radii;

/**
 * Face shapes only change the face below the cheekbones (jaw, chin, cheeks),
 * so the cranium — and everything that sits on it — is shared.
 *   jawX   how far out the jaw angle sits (half-width, m)
 *   jawY   height of the jaw angle
 *   chin   chin width factor; chinY its centre height
 *   cheek  fullness of the cheeks (lower face mass width factor)
 */
export const FACE_SHAPE = {
  oval: { jawX: 0.061, jawY: 1.565, chin: 1.0, chinY: 1.526, cheek: 1.0 },
  round: { jawX: 0.065, jawY: 1.568, chin: 1.25, chinY: 1.53, cheek: 1.1 },
  square: { jawX: 0.071, jawY: 1.554, chin: 1.53, chinY: 1.525, cheek: 1.02 },
  heart: { jawX: 0.054, jawY: 1.574, chin: 0.72, chinY: 1.523, cheek: 0.96 },
};

/** Eyeball centre and radius (left eye; mirror x for the right). Expressive, slightly wider-spaced Pixar hero eyes. */
export const EYE = { x: 0.0380, y: 1.638, z: 0.094, r: 0.0192 };
/** How much larger the eyes (balls, lids, lashes) are on the feminine frame, about each eye's centre. */
export const EYE_FEM_SCALE = 1.08;
const EAR_R = Object.fromEntries(SIDES.map((s) => [s, rotation(0.10, sgn(s) * 0.42, sgn(s) * -0.06)]));
export const EAR_C = Object.fromEntries(SIDES.map((s) => [s, [0.0945 * sgn(s), 1.616, -0.008]]));
const LIP_U = rotation(-0.26, 0, 0);
const LIP_L = rotation(0.24, 0, 0);
/** The mouth line (neutral mouth): wider, softer, smoothly sculpted lips with a warm closed-mouth grin. */
export const MOUTH = { y: 1.5595, z: 0.1112, w: 0.0332 };
/** The resting smile: how far the mouth line lifts at x (closed-mouth friendly Pixar grin). */
export const smileAt = (x, w = MOUTH.w) => 0.0054 * Math.min(1.12, Math.abs(x) / w) ** 1.85;

/**
 * Nose and mouth options. The base head is meshed with "button" / "neutral";
 * the others are baked as blendshapes (noseStraight, noseBroad, lipsFull,
 * mouthWide) by sampling these fields, so they cost no extra meshes.
 */
export const NOSE = {
  // Organically integrated stylized nasal bridge flowing smoothly from glabella with crisp forward tip & tucked wings.
  button: { bridge: [[0, 1.642, 0.112], [0, 1.601, 0.137]], br: [0.0068, 0.0080], tip: [1.599, 0.138, 0.0102, 0.0098, 0.0114], wing: [0.0114, 1.595, 0.124, 0.0068, 0.0064, 0.0074] },
  // Longer, higher bridge, well-projected tip: reads clearly in profile.
  straight: { bridge: [[0, 1.646, 0.116], [0, 1.597, 0.143]], br: [0.0066, 0.0078], tip: [1.596, 0.1425, 0.0098, 0.0098, 0.0112], wing: [0.0112, 1.593, 0.125, 0.0066, 0.0062, 0.0072] },
  // Fuller bridge, rounded tip, and wider wings with balanced forward depth.
  broad: { bridge: [[0, 1.640, 0.114], [0, 1.600, 0.138]], br: [0.0088, 0.0112], tip: [1.598, 0.139, 0.0144, 0.0114, 0.0122], wing: [0.0168, 1.594, 0.123, 0.0096, 0.0078, 0.0088] },
};
export const MOUTH_SHAPE = {
  neutral: { w: 0.0332, up: [0.0328, 0.0060, 0.0092], lo: [0.0294, 0.0072, 0.0098], fwd: 0 },
  full: { w: 0.0332, up: [0.0328, 0.0072, 0.0102], lo: [0.0300, 0.0082, 0.0108], fwd: 0.0008 },
  wide: { w: 0.0362, up: [0.0358, 0.0060, 0.0092], lo: [0.0322, 0.0072, 0.0098], fwd: 0 },
};
let NOSE_SEL = NOSE.button;
let MOUTH_SEL = MOUTH_SHAPE.neutral;
/** Selects the nose / mouth variant headD evaluates (the generator bakes the others as blendshapes). */
export function setFaceDetail({ nose = "button", mouth = "neutral" } = {}) {
  NOSE_SEL = NOSE[nose];
  MOUTH_SEL = MOUTH_SHAPE[mouth];
}

/**
 * Crown flattening (face pass, Dec 2026): lowers the crown by CROWN_FLAT, easing in from the
 * equator up, so the head reads rounder. Off (0) for now: the headwear .glbs were fitted to the
 * current scalp, and even 4 mm opens the headphones' band gap past hatfit's 7.5 mm limit. Turn it on
 * only together with regenerating the hats and headphones.
 */
export const CROWN_FLAT = 0;
export function craniumD(x, y, z) {
  const dy = y - CY;
  const ry = dy > 0 ? RY - CROWN_FLAT * sstep(0, RY * 0.75, dy) : RY;
  return sdEllipsoid(x - CX, dy, z - CZ, RX, ry, RZ);
}

function lowerFaceD(x, y, z, f) {
  // Youthful, smoothly tapered male jawline, fuller mid-lower cheeks, and firm clean chin.
  const jawX = (f.jawX - 0.002) * fk(-0.12), chin = f.chin * fk(-0.2), chinY = f.chinY + 0.004 * FRAME;
  let d = sdEllipsoid(x, y - 1.594, z - 0.038, 0.068 * f.cheek * fk(0.04), 0.060, 0.080);
  // Clean labiomental bridge between lower lip and chin.
  d = smin(d, sdEllipsoid(x, y - 1.544, z - 0.090, 0.028 * f.cheek, 0.018, 0.021), 0.021);
  // Smooth tapered jaw from under the ear to a firm chin (soft blend eliminates flanking chin creases).
  const jaw = (sx) => sdCone(sx, y, z, [jawX, f.jawY + 0.004 + 0.004 * FRAME, -0.014], [0.017 * chin, chinY + 0.002, 0.084], 0.0165 * fk(-0.13), 0.0155 * fk(-0.15));
  d = smin(d, smin(jaw(x), jaw(-x), 0.021), 0.025 + 0.005 * FRAME);
  // Firm, slightly squared chin sitting cleanly below the lower lip in profile.
  d = smin(d, sdEllipsoid(x, y - chinY, z - 0.086, 0.025 * chin, 0.0175 * fk(-0.12), 0.022 * fk(-0.1)), 0.023);
  return d;
}

function earD(s, x, y, z) {
  const l = toLocal(EAR_R[s], EAR_C[s], x, y, z);
  const ex = sgn(s) * l[0]; // +outward, l[1]: +up, l[2]: +forward / -back
  if (Math.abs(ex) > 0.056 || Math.abs(l[1]) > 0.068 || Math.abs(l[2]) > 0.056) return 1;
  // Stylized C-shaped Pixar ear: thin curved pinna, rounded upper helix arc, tapering cleanly into a soft earlobe.
  let d = sdEllipsoid(ex - 0.005, l[1] - 0.009, l[2] + 0.003, 0.0058, 0.022, 0.019); // thin rounded upper pinna
  d = smin(d, sdEllipsoid(ex - 0.004, l[1] + 0.007, l[2] + 0.001, 0.0052, 0.015, 0.014), 0.009); // tapering mid-ear
  d = smin(d, sdEllipsoid(ex - 0.002, l[1] + 0.023, l[2] - 0.003, 0.0046, 0.0095, 0.0092), 0.007); // soft tapered earlobe
  // Smooth 3-segment curved outer helix C-rim (no sharp boxy corners)
  const rimArch = sdCone(ex, l[1], l[2], [0.002, 0.017, 0.013], [0.007, 0.028, 0.002], 0.0036, 0.0042);
  const rimCrown = sdCone(ex, l[1], l[2], [0.007, 0.028, 0.002], [0.008, 0.020, -0.013], 0.0042, 0.0042);
  const rimBack = sdCone(ex, l[1], l[2], [0.008, 0.020, -0.013], [0.004, -0.016, -0.012], 0.0042, 0.0036);
  const rim = smin(smin(rimArch, rimCrown, 0.008), rimBack, 0.009);
  d = smin(d, rim, 0.005);
  // Clean, deeper concha bowl carved into the front-outer face.
  const concha = sdEllipsoid(ex - 0.0125, l[1] + 0.001, l[2] - 0.001, 0.0095, 0.019, 0.0125);
  d = smax(d, -concha, 0.0022);
  // Delicate inner antihelix ridge + tragus tab.
  const antihelix = sdCone(ex, l[1], l[2], [0.0058, 0.015, -0.005], [0.0048, -0.010, -0.004], 0.0034, 0.0032);
  d = smin(d, antihelix, 0.0028);
  d = smin(d, sdEllipsoid(ex - 0.0055, l[1] + 0.006, l[2] - 0.011, 0.0042, 0.0060, 0.0042), 0.0028); // tragus
  return d;
}

/** The skull's outer form for one face shape, without ears, eyes, nose or mouth. */
export function skullD(shape, x, y, z) {
  const f = FACE_SHAPE[shape];
  let d = craniumD(x, y, z);
  // Upright, gently rounded forehead & broader parietal temples (eliminates residual egg taper without lifting crown).
  d = smin(d, sdEllipsoid(x, y - 1.685, z - 0.035, 0.0875, 0.053, 0.074), 0.028);
  d = smin(d, sdEllipsoid(x, y - 1.690, z - 0.004, 0.095, 0.055, 0.088), 0.032);
  // Fuller rounded occiput at the back of the skull tapering cleanly into the nape.
  d = smin(d, sdEllipsoid(x, y - 1.648, z + 0.044, 0.086, 0.072, 0.072), 0.034);
  d = smin(d, lowerFaceD(x, y, z, f), 0.032);
  d = smin(d, sdEllipsoid(x, y - 1.602, z + 0.024, 0.064, 0.054, 0.048), 0.040);
  d = smin(d, sdEllipsoid(x, y - 1.568, z + 0.014, 0.046, 0.03, 0.024), 0.022);
  return d;
}

/** The outermost skull over every face shape — what hair and hats are fitted to. */
export function scalpUnionD(x, y, z) {
  if (Math.abs(x) > 0.2 || y < 1.4 || y > 1.9 || z < -0.2 || z > 0.22) return 0.1;
  let d = Infinity;
  for (const s of Object.keys(FACE_SHAPE)) d = Math.min(d, skullD(s, x, y, z));
  return d;
}

/** The skin of the head for one face shape (everything above the jaw/neck crease). */
export function headD(shape, x, y, z) {
  const ax = Math.abs(x);
  if (ax > 0.165 || y < 1.45 || y > 1.82 || z < -0.15 || z > 0.19) return 0.08;
  let d = skullD(shape, x, y, z);

  // Clear supraorbital brow ridge framing the deeper eye sockets (cleanly below hat brim).
  d = smin(d, sdEllipsoid(ax - 0.033, y - 1.666, z - (0.104 - 0.003 * FRAME), 0.033, 0.012, 0.022), 0.018 + 0.002 * FRAME);
  // Soft keystone arches connecting the glabella into the inner brow line.
  d = smin(d, sdCone(ax, y, z, [0.005, 1.652, 0.113], [0.024, 1.665, 0.108 - 0.002 * FRAME], 0.0085, 0.0098), 0.013);
  // Youthful rounded cheekbones blending smoothly into the mid-cheek and jawline (no harsh gaunt step).
  d = smin(d, sdEllipsoid(ax - 0.052, y - 1.615, z - 0.074, 0.027, 0.019, 0.029), 0.028 + 0.003 * FRAME);

  // Deeper, wider orbital sockets sized for enlarged stylized eyes.
  const ex = ax - EYE.x, ey = y - EYE.y;
  if (Math.abs(ex) < 0.052 && Math.abs(ey) < 0.042 && z > 0.06) {
    const es = 1 + (EYE_FEM_SCALE - 1) * FRAME;
    const socket = sdEllipsoid(ex - 0.001 * es, ey - 0.0020 * es, z - (EYE.z + 0.0105 * es), 0.0260 * es, 0.0172 * es, 0.0185 * es);
    d = smax(d, -socket, 0.0078);
    // A bed for the eyeball so no skin pokes through it.
    d = smax(d, -(Math.hypot(ex, ey, z - EYE.z) - (EYE.r * es + 0.0007)), 0.002);
  }

  // Nose: organically blended straight stylized bridge flowing smoothly out of the glabella (no pinched nasion furrow).
  if (ax < 0.056 && y > 1.560 && y < 1.682 && z > 0.072) {
    const N = NOSE_SEL;
    const ns = fk(-0.14), nw = fk(-0.12);
    let n = sdCone(x, y, z, N.bridge[0], N.bridge[1], N.br[0] * ns, N.br[1] * ns);
    const b0 = N.bridge[0], b1 = N.bridge[1];
    // Solid nasal septum/base connecting the bridge smoothly into the glabella and inner cheeks.
    n = smin(n, sdCone(x, y, z, [b0[0], b0[1] - 0.004, b0[2] - 0.009], [b1[0], b1[1], b1[2] - 0.011], N.br[0] * ns * 1.18, N.br[1] * ns * 1.30), 0.0065);
    n = smin(n, sdCone(x, y, z, [b0[0], b0[1] - 0.006, b0[2] - 0.018], [b1[0], b1[1], b1[2] - 0.020], N.br[0] * ns * 1.32, N.br[1] * ns * 1.44), 0.0075);
    n = smin(n, sdEllipsoid(x, y - N.tip[0], z - N.tip[1] + 0.0015 * FRAME, N.tip[2] * ns, N.tip[3] * ns, N.tip[4] * ns), 0.0066);
    n = smin(n, sdEllipsoid(ax - N.wing[0] * nw, y - N.wing[1], z - N.wing[2], N.wing[3] * nw, N.wing[4] * nw, N.wing[5] * nw), 0.0066);
    // Soft, mesh-friendly underside nostril indentations (avoids razor-thin pinched triangles during decimation).
    n = smax(n, -sdEllipsoid(ax - (N.wing[0] - 0.0044), y - (N.wing[1] - 0.0052), z - (N.wing[2] + 0.0036), 0.0034, 0.0024, 0.0036), 0.0026);
    d = smin(d, n, 0.0105);
  }

  // Wider, softer, smoothly sculpted closed-mouth grin tapering naturally into the cheeks.
  if (ax < 0.062 && y > 1.515 && y < 1.602 && z > 0.055) {
    const M = MOUTH_SEL;
    const sm = smileAt(x, M.w);
    const cx = Math.min(ax, 0.038);
    const archZ = -9.5 * cx * cx;
    const bow = -0.0009 * gauss(x, 0, 0.0044) + 0.0006 * gauss(ax, 0.0074, 0.0046); // subtle Cupid's bow
    const u = toLocal(LIP_U, [0, MOUTH.y + 0.0038 + sm + bow, MOUTH.z - 0.0026 + M.fwd + archZ], x, y, z);
    const l = toLocal(LIP_L, [0, MOUTH.y - 0.0042 + sm * 0.92, MOUTH.z - 0.0032 + M.fwd + archZ], x, y, z);
    const lv = fk(0.08), lz = fk(0.04);
    const lips = smin(
      sdEllipsoid(u[0], u[1], u[2], M.up[0], M.up[1] * lv, M.up[2] * lz),
      sdEllipsoid(l[0], l[1], l[2], M.lo[0], M.lo[1] * lv, M.lo[2] * lz),
      0.0036
    );
    d = smin(d, lips, 0.0078);
    // Soft closed-lip parting line curving cleanly up into a gentle smile tuck at the corners.
    const frontMouth = sstep(0.082, 0.104, z);
    const lipSpan = sstep(M.w * 0.95, M.w * 0.42, ax);
    d += 0.0016 * frontMouth * lipSpan * gauss(y, MOUTH.y + sm, 0.0023);
    d += 0.0011 * frontMouth * gauss(ax, M.w * 0.98, 0.0052) * gauss(y, MOUTH.y + sm, 0.0046); // subtle corner smile tuck
    // Clean labiomental crease above the chin + subtle philtrum.
    d += 0.0022 * frontMouth * gauss(x, 0, 0.016) * gauss(y, MOUTH.y - 0.0120, 0.0046);
    d += 0.0008 * frontMouth * gauss(x, 0, 0.0044) * gauss(y, MOUTH.y + 0.0145, 0.007); // philtrum
  }

  // Ears: smooth organic root transition into the side of the head.
  for (const s of SIDES) if (sgn(s) * x > 0.064 && y > 1.560 && y < 1.700 && z < 0.050) d = smin(d, earD(s, x, y, z), 0.0080);
  return d;
}

/* ── skin tint (multiplied with the user's skin colour at runtime) ───────── */

/** Where the body mesh stops and the head's own neck takes over. */
export const NECK_CUT = 1.5;

/**
 * The head's skin for one face shape, merged crisply into the top of the
 * neck (under the jaw and at the nape). Below NECK_CUT its neck sits just
 * inside the body's, so the body shows there.
 */
export function headSkinD(face, x, y, z) {
  const h = headD(face, x, y, z);
  if (y > 1.62) return h;
  const n = neckD(x, y, z) + 0.0005 * sstep(NECK_CUT + 0.002, NECK_CUT - 0.024, y);
  // Sharp, clean submental (under-chin) angle in front, smooth occipital-to-nape transition in back.
  const k = 0.0045 + 0.002 * FRAME + 0.020 * sstep(0.01, -0.045, z);
  const hh = Math.max(k - Math.abs(h - n), 0) / k;
  return Math.min(h, n) - hh * hh * k * 0.25;
}

export function headTint(x, y, z) {
  const ax = Math.abs(x);
  const front = sstep(0.08, 0.11, z);
  const sm = smileAt(x);
  const bowTint = -0.0009 * gauss(x, 0, 0.0042) + 0.0006 * gauss(ax, 0.0070, 0.0044);
  // Warm natural rosy vermilion mapped onto the sculpted upper bow & fuller lower lip.
  const upTint = gauss(y, MOUTH.y + 0.0038 + sm + bowTint, 0.0040) * sstep(MOUTH.w * 1.02, MOUTH.w * 0.44, ax);
  const loTint = gauss(y, MOUTH.y - 0.0044 + sm * 0.92, 0.0046) * sstep(MOUTH.w * 0.94, MOUTH.w * 0.38, ax);
  const lips = front * Math.min(1, upTint + loTint);
  const mouthLine = front * gauss(y, MOUTH.y + sm, 0.0016) * sstep(MOUTH.w * 0.94, MOUTH.w * 0.40, ax) * 0.24;
  const underLip = front * gauss(y, MOUTH.y - 0.0115, 0.0042) * gauss(x, 0, 0.015) * 0.12;
  // Soft tonal warmth on cheeks, nose tip, ears, and upper lids.
  const cheeks = gauss(ax, 0.052, 0.022) * gauss(y, 1.598, 0.02) * sstep(0.055, 0.09, z) * 0.14;
  const nose = gauss(x, 0, 0.013) * gauss(y, 1.598, 0.014) * sstep(0.105, 0.128, z) * 0.14;
  const ears = sstep(0.080, 0.098, ax) * gauss(y, 1.622, 0.032) * sstep(0.04, -0.01, z) * 0.12;
  const lids = gauss(ax, EYE.x, 0.021) * gauss(y, EYE.y + 0.010, 0.012) * sstep(0.08, 0.1, z) * 0.09;
  const red = Math.min(0.38, cheeks + nose + ears + lids);
  // Subtle inner-ear concha bowl shadow so the outer helix rim and antihelix read crisply.
  let earBowl = 0;
  if (ax > 0.078 && y > 1.580 && y < 1.665 && z < 0.028) {
    const s = x >= 0 ? "L" : "R";
    const l = toLocal(EAR_R[s], EAR_C[s], x, y, z);
    const ex = sgn(s) * l[0];
    earBowl = gauss(l[1] + 0.001, 0, 0.013) * gauss(l[2] - 0.001, 0, 0.009) * sstep(-0.002, 0.006, ex) * sstep(0.013, 0.006, ex) * 0.26;
  }
  // Soft AO in orbital sockets & under chin.
  const eyeAO = front * gauss(ax, EYE.x, 0.022) * gauss(y, EYE.y + 0.004, 0.014) * 0.08;
  const subJaw = sstep(1.542, 1.524, y) * sstep(1.510, 1.520, y) * sstep(0.01, 0.06, z) * 0.065;
  const r = (1 - 0.01 * red - 0.11 * lips) * (1 - subJaw * 0.65 - eyeAO * 0.65 - mouthLine * 0.72 - underLip * 0.65 - earBowl * 0.72);
  const g = (1 - 0.07 * red - 0.24 * lips) * (1 - subJaw * 0.95 - eyeAO * 0.90 - mouthLine * 0.95 - underLip * 0.95 - earBowl * 0.95);
  const b = (1 - 0.06 * red - 0.23 * lips) * (1 - subJaw * 1.05 - eyeAO * 1.00 - mouthLine * 1.05 - underLip * 1.08 - earBowl * 1.08);
  // Inside the mouth: dark and red, so an open mouth reads as a mouth.
  const inside = sstep(MOUTH.z - 0.004, MOUTH.z - 0.009, z) * gauss(x, 0, 0.022) * gauss(y, MOUTH.y - 0.002, 0.014) * sstep(0.04, 0.07, z);
  return [r * (1 - 0.62 * inside), g * (1 - 0.86 * inside), b * (1 - 0.84 * inside)];
}

export function bodyTint(x, y, z) {
  const ax = Math.abs(x);
  const front = sstep(0.02, 0.07, z);
  const back = sstep(-0.02, -0.07, z);
  // Knuckles, elbows, knees and the tops of the shoulders warm up a little.
  let red = 0;
  for (const s of SIDES) {
    const E = REST[B("ForeArm", s)], K = REST[B("Leg", s)], Hd = REST[B("Hand", s)];
    red += 0.5 * Math.exp(-((x - E[0]) ** 2 + (y - E[1]) ** 2 + (z - E[2] + 0.04) ** 2) / 0.0012);
    red += 0.5 * Math.exp(-((x - K[0]) ** 2 + (y - K[1]) ** 2 + (z - K[2] - 0.05) ** 2) / 0.0015);
    red += 0.5 * Math.exp(-((x - Hd[0]) ** 2 + (y - Hd[1] + 0.09) ** 2 + (z - Hd[2]) ** 2) / 0.003);
  }
  red += 0.25 * gauss(ax, 0.19, 0.05) * gauss(y, 1.42, 0.03);
  // Subtle warm areola tint on lower-outer pec.
  const areola = front * gauss(ax, 0.074, 0.0095) * gauss(y, 1.298, 0.0095) * (1 - 0.7 * FRAME);
  // Clean stylized anatomical valley AO so athletic definition reads smoothly under soft studio lighting.
  let abShade = 0;
  abShade += 0.090 * front * gauss(x, 0, 0.016) * sstep(1.00, 1.06, y) * sstep(1.27, 1.21, y); // linea alba
  abShade += 0.072 * front * gauss(ax, 0.064, 0.017) * sstep(1.02, 1.08, y) * sstep(1.25, 1.19, y); // outer ab edge
  abShade += 0.058 * front * gauss(ax, 0.034, 0.028) * (gauss(y, 1.186, 0.012) + gauss(y, 1.132, 0.012) + gauss(y, 1.078, 0.012)); // ab bands
  let shade = 0;
  // Torso front (non-ab): pecs, sternum, serratus/obliques, V-cut, collarbones, deltopectoral line
  shade += 0.20 * front * gauss(y, 1.266, 0.016) * gauss(ax, 0.068, 0.046); // under-pec
  shade += 0.14 * front * gauss(x, 0, 0.018) * gauss(y, 1.320, 0.034) * sstep(0.05, 0.085, z); // sternum cleft
  shade += 0.15 * sstep(-0.02, 0.05, z) * gauss(ax, 0.106, 0.020) * sstep(1.04, 1.11, y) * sstep(1.26, 1.19, y); // serratus / oblique
  shade += 0.13 * front * gauss(ax - (y - 0.96) * 0.55, 0.042, 0.015) * sstep(0.955, 0.985, y) * sstep(1.065, 1.025, y); // lower V-cut
  shade += 0.17 * front * gauss(y, 1.430, 0.011) * gauss(ax, 0.064, 0.038); // above clavicle
  shade += 0.10 * front * gauss(ax - (1.40 - y) * 0.42, 0.114, 0.020) * sstep(1.30, 1.34, y) * sstep(1.41, 1.37, y); // deltopectoral line
  // Back: spine valley, medial/lower scapulae, rear-deltoid/lat separation
  shade += 0.18 * back * gauss(x, 0, 0.018) * sstep(0.96, 1.05, y) * sstep(1.42, 1.33, y); // spine valley
  shade += 0.13 * back * gauss(ax, 0.058, 0.018) * sstep(1.25, 1.29, y) * sstep(1.40, 1.35, y); // medial scapula
  shade += 0.13 * back * gauss(y, 1.260, 0.022) * gauss(ax, 0.084, 0.042); // lower scapula
  shade += 0.14 * back * gauss(ax, 0.132, 0.018) * sstep(1.27, 1.31, y) * sstep(1.39, 1.35, y); // rear-deltoid / lat
  // Arms: deltoid insertion, biceps-triceps sulcus, inner elbow crease, triceps cleft, forearm line
  if (ax > 0.16 && y > 0.86 && y < 1.38) {
    const s = x >= 0 ? "L" : "R";
    const U = REST[B("Arm", s)], E = REST[B("ForeArm", s)], W = REST[B("Hand", s)];
    const upper = y >= E[1];
    const t = upper ? clamp((U[1] - y) / Math.max(0.01, U[1] - E[1]), 0, 1) * 0.52 : 0.52 + clamp((E[1] - y) / Math.max(0.01, E[1] - W[1]), 0, 1) * 0.48;
    const cx = upper ? U[0] + (E[0] - U[0]) * (t / 0.52) : E[0] + (W[0] - E[0]) * ((t - 0.52) / 0.48);
    const cz = upper ? U[2] + (E[2] - U[2]) * (t / 0.52) : E[2] + (W[2] - E[2]) * ((t - 0.52) / 0.48);
    const outX = (x - cx) * sgn(s);
    const fwdZ = z - cz;
    shade += 0.18 * sstep(-0.005, 0.022, outX) * gauss(t, 0.23, 0.034) * gauss(fwdZ, 0.0, 0.036); // deltoid insertion
    shade += 0.17 * sstep(0.005, 0.028, outX) * sstep(0.19, 0.27, t) * sstep(0.50, 0.41, t) * gauss(fwdZ, -0.004, 0.018); // lateral sulcus
    shade += 0.15 * sstep(0.008, 0.028, fwdZ) * gauss(t, 0.50, 0.028) * gauss(outX, -0.004, 0.028); // inner elbow crease
    shade += 0.16 * sstep(-0.010, -0.030, fwdZ) * sstep(0.22, 0.30, t) * sstep(0.48, 0.40, t) * gauss(outX, 0.004, 0.016); // triceps cleft
    shade += 0.13 * sstep(0.004, 0.022, fwdZ) * sstep(0.55, 0.62, t) * sstep(0.84, 0.74, t) * gauss(outX, 0.006, 0.015); // forearm line
  }
  // Legs: quad separation, VMO teardrop, knee framing, shin ridge, subtle calf contour
  if (y > 0.14 && y < 0.88 && ax > 0.02 && ax < 0.22) {
    const s = x >= 0 ? "L" : "R";
    const H = REST[B("UpLeg", s)], K = REST[B("Leg", s)], A = REST[B("Foot", s)];
    const upper = y >= K[1];
    const t = upper ? clamp((H[1] - y) / Math.max(0.01, H[1] - K[1]), 0, 1) * 0.52 : 0.52 + clamp((K[1] - y) / Math.max(0.01, K[1] - A[1]), 0, 1) * 0.48;
    const cx = upper ? H[0] + (K[0] - H[0]) * (t / 0.52) : K[0] + (A[0] - K[0]) * ((t - 0.52) / 0.48);
    const cz = upper ? H[2] + (K[2] - H[2]) * (t / 0.52) : K[2] + (A[2] - K[2]) * ((t - 0.52) / 0.48);
    const outX = (x - cx) * sgn(s);
    const fwdZ = z - cz;
    const lFront = sstep(0.015, 0.042, fwdZ);
    const lBack = sstep(-0.015, -0.040, fwdZ);
    shade += 0.19 * lFront * sstep(0.16, 0.24, t) * sstep(0.47, 0.40, t) * gauss(outX, 0.025, 0.016); // outer quad
    shade += 0.20 * lFront * sstep(0.28, 0.35, t) * sstep(0.49, 0.43, t) * gauss(outX, -0.022, 0.015); // VMO teardrop
    shade += 0.18 * lFront * gauss(t, 0.522, 0.028) * (gauss(outX, 0.024, 0.012) + gauss(outX, -0.023, 0.012)); // knee sides
    shade += 0.15 * lFront * gauss(t, 0.552, 0.017) * (gauss(outX, 0.014, 0.011) + gauss(outX, -0.014, 0.011)); // infrapatellar pockets
    shade += 0.15 * lFront * sstep(0.58, 0.64, t) * sstep(0.86, 0.78, t) * gauss(outX, 0.015, 0.014); // shin ridge
    shade += 0.12 * lBack * sstep(0.56, 0.62, t) * sstep(0.76, 0.70, t) * gauss(outX, 0, 0.016); // calf central cleft
    shade += 0.11 * lBack * gauss(t, 0.755 - 0.25 * Math.abs(outX), 0.024) * gauss(outX, 0, 0.042); // lower calf taper
  }
  const totalShade = Math.min(0.38, (Math.min(0.26, abShade) + shade) * (1 - 0.70 * FRAME));
  red = Math.min(1, red + 0.55 * areola);
  const kR = (1 - 0.02 * red - 0.14 * areola) * (1 - totalShade * 0.65);
  const kG = (1 - 0.10 * red - 0.24 * areola) * (1 - totalShade * 0.95);
  const kB = (1 - 0.10 * red - 0.24 * areola) * (1 - totalShade * 1.10);
  return [kR, kG, kB];
}

/** Front surface z of the (oval) face at (x, y), found by ray marching — for decals and eyewear. */
export function faceSurfaceZ(x, y, shape = "oval") {
  let z = 0.22;
  for (let i = 0; i < 160; i++) {
    const d = headD(shape, x, y, z);
    if (d < 0.0002) break;
    z -= Math.max(d * 0.8, 0.0002);
  }
  return z;
}
