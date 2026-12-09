/**
 * Rigid face parts on the Head bone: eyeballs, irises, pupils, eyelids and
 * lashes for each eye shape, brows for each brow style, and the mouth line.
 *
 * Eye shapes are separate lid meshes over one pair of eyeballs, so changing
 * the eye shape never multiplies the head meshes, and the lids can later be
 * animated (blinks) without touching the head.
 */
import { EYE, headD, MOUTH } from "./character.mjs";
import { tube } from "./geometry.mjs";
import { gauss, smax, sstep } from "./sdf.mjs";

/**
 * Eye openings in the eye's front plane (u: outward from the nose, v: up),
 * metres. Upper and lower lid curves meet at the corners u = ±w; `tilt` lifts
 * the outer corner.
 */
export const EYE_SHAPE = {
  round: { w: 0.0216, top: 0.0118, bot: 0.0098, p: 0.56, q: 0.64, tilt: 0.03, lash: 1.05 },
  almond: { w: 0.0220, top: 0.0104, bot: 0.0086, p: 0.62, q: 0.70, tilt: 0.06, lash: 1.12 },
  sleepy: { w: 0.0212, top: 0.0078, bot: 0.0086, p: 0.76, q: 0.70, tilt: -0.02, lash: 0.90 },
};

const upper = (e, u) => e.top * Math.pow(Math.max(0, 1 - (u / e.w) ** 2), e.p) + e.tilt * u;
const lower = (e, u) => -e.bot * Math.pow(Math.max(0, 1 - (u / e.w) ** 2), e.q) + e.tilt * u;

/** Signed distance (approx.) to the eye opening in the (u, v) plane; negative inside. */
export function openingD(shape, u, v) {
  const e = EYE_SHAPE[shape];
  return Math.max(v - upper(e, u), lower(e, u) - v, Math.abs(u) - e.w);
}

/** One eye's lid field, in head space, for the eye whose centre has sign s (+1 left, -1 right). */
export function lidD(shape, s, x, y, z) {
  const cx = EYE.x * s;
  const dx = x - cx, dy = y - EYE.y, dz = z - EYE.z;
  const r = Math.hypot(dx, dy, dz);
  // Sleeker lid shell hugging the eyeball cleanly with a softer, less puffy lower lid.
  const shell = Math.abs(r - (EYE.r + 0.0012)) - 0.00075;
  const u = dx * s;
  const open = openingD(shape, u, dy);
  // Only the front of the eye; past the socket rim the shell is buried in the head anyway.
  const front = -(dz + 0.005);
  const extent = Math.hypot(u * 0.80, dy * (dy < 0 ? 1.32 : 0.96)) - 0.0305;
  return smax(smax(smax(shell, -open, 0.0012), front, 0.0018), extent, 0.0018);
}

export function lidBox(s) {
  const cx = EYE.x * s;
  return [[cx - 0.042, EYE.y - 0.038, EYE.z - 0.014], [cx + 0.042, EYE.y + 0.038, EYE.z + 0.034]];
}

/** Iris tint per vertex: crisp limbal ring, lower caustic bounce, fine radial fibres. */
export function irisShade(rho, ang) {
  const ring = sstep(0.7, 1.0, rho);
  const fibres = 0.08 * Math.sin(ang * 11) * sstep(0.32, 0.6, rho) * (1 - ring);
  // Subtle lower-hemisphere light catch (caustic bounce opposite the overhead key light).
  const caustic = 0.22 * Math.max(0, -Math.sin(ang)) * sstep(0.24, 0.58, rho) * (1 - ring);
  const k = 1.08 - 0.62 * ring - 0.16 * gauss(rho, 0.42, 0.12) + fibres + caustic;
  return Math.max(0.22, Math.min(1.28, k));
}

/** A spherical cap on a sphere of radius R about the eye centre, out to angular radius `alpha`. */
function cap(b, c, R, alpha, rows, cols) {
  for (let i = 0; i <= rows; i++) {
    const a = (alpha * Math.max(i, 0.02)) / rows;
    for (let j = 0; j < cols; j++) {
      const ph = (j / cols) * Math.PI * 2;
      b.vertex([c[0] + R * Math.sin(a) * Math.cos(ph), c[1] + R * Math.sin(a) * Math.sin(ph), c[2] + R * Math.cos(a)]);
    }
  }
  b.grid(rows + 1, cols, true);
}

export const IRIS_R = 0.0136;
export const PUPIL_R = 0.0064;

export function eyeballs(b) {
  // Only the front shows through the lids; bake a soft upper-lid shadow and warm corner tint on the sclera.
  for (const s of [1, -1]) {
    const c = [EYE.x * s, EYE.y, EYE.z];
    const start = b.count;
    cap(b, c, EYE.r, 1.95, 6, 24);
    for (let v = start; v < b.count; v++) {
      const dx = (b.pos[v * 3] - c[0]) / EYE.r;
      const dy = (b.pos[v * 3 + 1] - c[1]) / EYE.r;
      const upper = sstep(0.1, 0.72, dy);
      const corner = sstep(0.52, 0.96, Math.abs(dx));
      b.color(v, [
        (1 - 0.22 * upper) * (1 - 0.05 * corner),
        (1 - 0.2 * upper) * (1 - 0.1 * corner),
        (1 - 0.16 * upper) * (1 - 0.1 * corner),
      ]);
    }
  }
}

export function irises(b) {
  for (const s of [1, -1]) {
    const c = [EYE.x * s, EYE.y, EYE.z];
    const alpha = Math.asin(IRIS_R / (EYE.r + 0.0003));
    const start = b.count;
    cap(b, c, EYE.r + 0.0003, alpha, 4, 24);
    for (let v = start; v < b.count; v++) {
      const [x, y] = [b.pos[v * 3] - c[0], b.pos[v * 3 + 1] - c[1]];
      const k = irisShade(Math.hypot(x, y) / IRIS_R, Math.atan2(y, x));
      b.color(v, [k, k, k]);
    }
  }
}

export function pupils(b) {
  for (const s of [1, -1]) {
    const c = [EYE.x * s, EYE.y, EYE.z];
    cap(b, c, EYE.r + 0.00055, Math.asin(PUPIL_R / (EYE.r + 0.00055)), 2, 16);
  }
}

/** Upper lash line seated flush along the upper lid rim. */
export function lashes(b, shape) {
  const e = EYE_SHAPE[shape];
  for (const s of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const u = -e.w * 0.88 + (2 * e.w * 0.90 * i) / 14; // inner → outer
      const v = upper(e, u) + 0.0002;
      const rr = EYE.r + 0.0019;
      const z = EYE.z + Math.sqrt(Math.max(0, rr * rr - u * u - v * v));
      const out = Math.max(0, u / e.w - 0.55) / 0.45; // 0 inside → 1 at the outer corner
      const flick = out * out * 0.0012 * e.lash;
      const r = (0.0011 + 0.0006 * out + 0.0004 * Math.sin((i / 14) * Math.PI)) * e.lash;
      pts.push({ c: [EYE.x * s + s * (u + flick * 0.6), EYE.y + v + flick * 0.3, z - flick * 0.2], rx: r, rz: r * 0.72, w: {} });
    }
    tube(b, pts, { steps: 1, radial: 4, capStart: true, capEnd: true });
  }
}

/* ── brows ───────────────────────────────────────────────────────────────── */

/** Brow strokes in face space: x along the brow (inner → outer), arch, thickness and taper. */
export const BROW_STYLE = {
  soft: { x0: 0.011, x1: 0.062, y: 1.6592, arch: 0.0038, th: 0.0134, tail: 0.36, slope: 0.0012 },
  arched: { x0: 0.012, x1: 0.062, y: 1.6602, arch: 0.0062, th: 0.0124, tail: 0.34, slope: 0.0018 },
  bold: { x0: 0.010, x1: 0.064, y: 1.6588, arch: 0.0030, th: 0.0152, tail: 0.42, slope: 0.0005 },
};

/** Brow as a field: organically rounded, tapered 3D brow seated flush against the brow ridge. */
export function browD(style, x, y, z) {
  const st = BROW_STYLE[style];
  const ax = Math.abs(x);
  if (ax < st.x0 - 0.008 || ax > st.x1 + 0.008 || Math.abs(y - st.y) > 0.026 || z < 0.06) return 1;
  const t = (ax - st.x0) / (st.x1 - st.x0); // 0 inner → 1 outer
  const tc = Math.max(0, Math.min(1, t));
  const centre = st.y + st.arch * Math.sin(Math.PI * Math.min(1, tc * 1.15)) + st.slope * tc - 0.0024 * tc * tc;
  const innerTaper = 0.86 + 0.14 * sstep(0.0, 0.22, tc);
  const half = (st.th * (1 - (1 - st.tail) * tc ** 1.35)) / 2 * innerTaper * (0.94 + 0.06 * Math.sin(Math.PI * Math.min(1, tc * 2)));
  const clampedX = Math.max(st.x0 + half * 0.85, Math.min(st.x1 - half * 0.65, ax));
  const stroke = Math.hypot(ax - clampedX, y - centre) - half;
  const skin = headD("oval", x, y, z);
  const layer = Math.abs(skin - 0.0008) - 0.0013;
  return smax(layer, stroke, 0.0014);
}

export function browBox() {
  return [[-0.08, 1.645, 0.065], [0.08, 1.705, 0.142]];
}

/**
 * Upper teeth: a short arc of white just inside the upper lip — hidden at
 * rest, showing when the jaw opens.
 */
export function teethD(x, y, z) {
  const zc = MOUTH.z - 0.026;
  const R = 0.0205;
  const radial = Math.hypot(x, (z - zc) * 1.05);
  const a = Math.atan2(x, z - zc);
  let d = Math.max(Math.abs(radial - R) - 0.0019, Math.abs(y - (MOUTH.y + 0.0026)) - 0.0028, Math.abs(a) - 0.95);
  // A hint of separate teeth.
  d += 0.0003 * Math.abs(Math.sin(a * 11));
  return smax(d, -1, 0) ;
}
export const TEETH_BOX = [[-0.03, MOUTH.y - 0.004, MOUTH.z - 0.03], [0.03, MOUTH.y + 0.008, MOUTH.z]];
