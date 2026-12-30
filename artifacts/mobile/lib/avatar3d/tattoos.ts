/**
 * Tattoos: line-art designs inked onto the skin by the skin shader.
 *
 * Each spot is a fixed patch of the rest-pose body (metres, rig space, from
 * scripts/avatar/anatomy.mjs). Every skin vertex carries its rest-pose
 * position (the `sdTatPos` attribute, once per geometry), so tattoos ride the
 * skin through every pose; the saved look only picks a design and an ink per
 * spot, so changing a tattoo is a uniform update, never new geometry. Designs
 * are 2D distance fields drawn in the fragment shader with anti-aliased edges.
 *
 * Spot and design ids are shared with the server (avatarRules.ts).
 */
import * as THREE from "three";

import { TATTOO_DESIGN_IDS, TATTOO_SPOT_IDS, type Tattoos } from "./avatarRules";

export { TATTOO_DESIGN_IDS, TATTOO_INKS, TATTOO_LIMB_SPOTS, TATTOO_SPOT_IDS, TATTOO_WRAP_DESIGNS } from "./avatarRules";

type V3 = [number, number, number];
interface Spot {
  /** Centre on the skin, outward normal, and "up" across the skin. */
  c: V3;
  n: V3;
  u: V3;
  /** Half the design's size, metres. */
  size: number;
  /** Limbs: a point on the limb's centre line and its radius (wrap-around designs). */
  axis?: V3;
  r?: number;
}

const SPOTS: Record<string, Spot> = {
  forearmL: { c: [0.3346, 1.0767, 0.0043], n: [0.3174, 0.2277, 0.9205], u: [-0.2743, 0.9513, -0.1407], size: 0.036, axis: [0.3196, 1.0919, -0.0285], r: 0.0474 },
  forearmR: { c: [-0.3346, 1.0767, 0.0043], n: [-0.3174, 0.2277, 0.9205], u: [0.2743, 0.9513, -0.1407], size: 0.036, axis: [-0.3196, 1.0919, -0.0285], r: 0.0474 },
  upperArmL: { c: [0.2778, 1.313, -0.0078], n: [0.8803, 0.2967, 0.3702], u: [-0.3348, 0.9414, 0.0417], size: 0.045, axis: [0.2491, 1.3108, -0.0396], r: 0.0759 },
  upperArmR: { c: [-0.2778, 1.313, -0.0078], n: [-0.8803, 0.2967, 0.3702], u: [0.3348, 0.9414, 0.0417], size: 0.045, axis: [-0.2491, 1.3108, -0.0396], r: 0.0759 },
  chest: { c: [0.0745, 1.3661, 0.1412], n: [0.1855, 0.3204, 0.9289], u: [-0.0627, 0.9473, -0.3142], size: 0.055 },
  neck: { c: [0.0618, 1.5179, 0.0186], n: [0.449, 0.4851, 0.7504], u: [-0.2491, 0.8745, -0.4163], size: 0.026 },
  calfL: { c: [0.1314, 0.3805, 0.0432], n: [-0.2758, -0.066, 0.9589], u: [-0.0192, 0.9978, 0.0631], size: 0.042, axis: [0.1291, 0.372, -0.0019], r: 0.0676 },
  calfR: { c: [-0.1314, 0.3805, 0.0432], n: [0.2758, -0.066, 0.9589], u: [0.0192, 0.9978, 0.0631], size: 0.042, axis: [-0.1291, 0.372, -0.0019], r: 0.0676 },
};

/** Female-base tattoo spot coordinates measured directly from superhero_female.glb. */
const SPOTS_FEM: Record<string, Spot> = {
  forearmL: { c: [0.2871, 1.0845, 0.0093], n: [0.6265, 0.0617, 0.7769], u: [-0.0387, 0.9981, -0.048], size: 0.032, axis: [0.2599, 1.0834, -0.0199], r: 0.0365 },
  forearmR: { c: [-0.2871, 1.0845, 0.0093], n: [-0.6265, 0.0617, 0.7769], u: [0.0387, 0.9981, -0.048], size: 0.032, axis: [-0.2599, 1.0834, -0.0199], r: 0.0365 },
  upperArmL: { c: [0.2308, 1.2981, -0.0175], n: [0.9244, 0.3428, 0.1672], u: [-0.3373, 0.9394, -0.061], size: 0.038, axis: [0.1782, 1.298, -0.0323], r: 0.044 },
  upperArmR: { c: [-0.2308, 1.2981, -0.0175], n: [-0.9244, 0.3428, 0.1672], u: [0.3373, 0.9394, -0.061], size: 0.038, axis: [-0.1782, 1.298, -0.0323], r: 0.044 },
  chest: { c: [0.0656, 1.3829, 0.1385], n: [-0.101, 0.7742, 0.6248], u: [0.1235, 0.6329, -0.7643], size: 0.048 },
  neck: { c: [0.0419, 1.5223, 0.0106], n: [0.9341, -0.0454, 0.354], u: [0.0425, 0.999, 0.0161], size: 0.022 },
  calfL: { c: [0.1449, 0.3676, 0.0018], n: [-0.0034, -0.075, 0.9972], u: [-0.0003, 0.9972, 0.075], size: 0.038, axis: [0.1326, 0.365, -0.0572], r: 0.0652 },
  calfR: { c: [-0.1449, 0.3676, 0.0018], n: [0.0034, -0.075, 0.9972], u: [0.0003, 0.9972, 0.075], size: 0.038, axis: [-0.1326, 0.365, -0.0572], r: 0.0652 },
};

export const TATTOO_SPOTS: Array<{ id: string; label: string }> = [
  { id: "forearmL", label: "Left Forearm" },
  { id: "forearmR", label: "Right Forearm" },
  { id: "upperArmL", label: "Left Bicep" },
  { id: "upperArmR", label: "Right Bicep" },
  { id: "chest", label: "Chest" },
  { id: "neck", label: "Neck" },
  { id: "calfL", label: "Left Calf" },
  { id: "calfR", label: "Right Calf" },
];
export const TATTOO_DESIGNS: Array<{ id: string; label: string }> = [
  { id: "star", label: "Star" },
  { id: "heart", label: "Heart" },
  { id: "bolt", label: "Bolt" },
  { id: "crown", label: "Crown" },
  { id: "flame", label: "Flames" },
  { id: "paw", label: "Paw" },
  { id: "ball", label: "Ball" },
  { id: "band", label: "Armband" },
  { id: "tribal", label: "Tribal Band" },
];

/** Rest-pose position in rig metres (xyz) and the mesh's file-units-to-metres scale (w). */
export const TAT_ATTR = "sdTatPos4";
const MAX = 8;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The `sdTatPos` attribute for a skin mesh: each vertex's rest-pose position
 * in rig space (`place`). The shader projects it into every inked spot, so
 * the coordinates stay continuous across the mesh (no seams at a spot's edge).
 */
export function tattooAttribute(count: number, place: (i: number, out: THREE.Vector3) => THREE.Vector3, scale: number): THREE.BufferAttribute {
  const out = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    place(i, p);
    out[i * 4] = p.x;
    out[i * 4 + 1] = p.y;
    out[i * 4 + 2] = p.z;
    // File units → rig metres, so the shader can add the blendshape offsets (build, body frame) on top.
    out[i * 4 + 3] = scale;
  }
  return new THREE.BufferAttribute(out, 4);
}

const f = (n: number) => n.toFixed(5);
const v3 = (v: V3) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;
/**
 * One spot's pass, with its frame baked in as constants: design coordinates
 * (across, along) in half-sizes, and for limbs the turn round the limb.
 */
function spotGLSL(k: number, id: string, spots: Record<string, Spot>): string {
  const s = spots[id]!;
  const v = cross(s.u, s.n);
  const head = `if (uTatD[${k}] > 0.5) {
    vec3 q = p - ${v3(s.c)};
    float along = dot(q, ${v3(s.u)}) / ${f(s.size)};
    float depth = dot(q, ${v3(s.n)});
    float across = dot(q, ${v3(v)}) / ${f(s.size)};
    float turn = 0.0;
    bool on = abs(along) < 2.0;`;
  const body = s.axis && s.r
    ? `
    // Wrapped round the limb like a decal, not projected flat: across is arc length from the
    // spot's centre line, so the design keeps its shape as the skin curves away.
    vec3 qa = p - ${v3(s.axis)};
    vec3 rv = qa - dot(qa, ${v3(s.u)}) * ${v3(s.u)};
    float rad = length(rv);
    on = on && rad < ${f(1.55 * s.r)};
    float ang = atan(dot(rv, ${v3(v)}), dot(rv, ${v3(s.n)}) );
    turn = ang / PI;
    across = ang * rad / ${f(s.size)};`
    : `
    on = on && abs(across) < 2.0 && depth > -0.045 && depth < 0.045;`;
  return `${head}${body}
    // Coverage outside the branch: fwidth needs every pixel of the quad.
    float a = tatCover(uTatD[${k}], vec2(across, along), turn) * (on ? 1.0 : 0.0);
    ink = mix(ink, vec4(uTatInk[${k}], 1.0), a);
  }`;
}

export interface TattooUniforms {
  uTatD: { value: number[] };
  uTatInk: { value: THREE.Color[] };
}

export function makeTattooUniforms(): TattooUniforms {
  return {
    uTatD: { value: new Array(MAX).fill(0) },
    uTatInk: { value: Array.from({ length: MAX }, () => new THREE.Color("#1b1b1b")) },
  };
}

/** Points the uniforms at a look's tattoos (design index + 1 per spot, 0 for none). */
export function setTattooUniforms(u: TattooUniforms, tattoos: Tattoos | undefined) {
  TATTOO_SPOT_IDS.forEach((spot, i) => {
    const t = tattoos?.[spot];
    const d = t ? TATTOO_DESIGN_IDS.indexOf(t.design) : -1;
    u.uTatD.value[i] = d + 1;
    if (t) u.uTatInk.value[i]!.set(t.ink);
  });
}

/** Every design, as coverage 0…1 at design coordinates p (−1…1) and turn `w` round the limb. */
const GLSL = /* glsl */ `
varying vec3 vSdTatPos;
uniform float uTatD[${MAX}];
uniform vec3 uTatInk[${MAX}];

float tatSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float tatStar(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float tatHeart(vec2 p) {
  p = p * 0.95 + vec2(0.0, 0.52);
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.35355;
  vec2 a = p - vec2(0.0, 1.0);
  vec2 b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}
float tatBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
/* Polygon distance (iq), up to 10 points. */
float tatPoly(vec2 p, vec2 v0, vec2 v1, vec2 v2, vec2 v3, vec2 v4, vec2 v5, vec2 v6) {
  vec2 v[7];
  v[0] = v0; v[1] = v1; v[2] = v2; v[3] = v3; v[4] = v4; v[5] = v5; v[6] = v6;
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  for (int i = 0; i < 7; i++) {
    int j = i == 0 ? 6 : i - 1;
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
  }
  return s * sqrt(d);
}
float tatUneven(vec2 p, float r1, float r2, float h) {
  p.x = abs(p.x);
  float b = (r1 - r2) / h;
  float a = sqrt(1.0 - b * b);
  float k = dot(p, vec2(-b, a));
  if (k < 0.0) return length(p) - r1;
  if (k > a * h) return length(p - vec2(0.0, h)) - r2;
  return dot(p, vec2(a, b)) - r1;
}
/* Signed distance of design d (1-based), negative where inked. */
float tatSd(float d, vec2 p, float w) {
  if (d < 1.5) return tatStar(p + vec2(0.0, 0.08), 0.95, 0.42);
  if (d < 2.5) {
    // Heart, outlined, with a solid core.
    float h = tatHeart(p);
    return min(abs(h) - 0.07, h + 0.22);
  }
  if (d < 3.5) return tatPoly(p, vec2(0.18, 1.0), vec2(-0.5, -0.08), vec2(-0.02, -0.08), vec2(-0.22, -1.0), vec2(0.55, 0.16), vec2(0.06, 0.16), vec2(0.36, 1.0));
  if (d < 4.5) {
    // Crown: a band, three points, a ball on each.
    float c = tatBox(p - vec2(0.0, -0.55), vec2(0.72, 0.17));
    c = min(c, tatPoly(p, vec2(-0.72, -0.4), vec2(-0.82, 0.55), vec2(-0.32, 0.05), vec2(0.0, 0.7), vec2(0.32, 0.05), vec2(0.82, 0.55), vec2(0.72, -0.4)));
    c = min(c, min(length(p - vec2(-0.84, 0.66)), min(length(p - vec2(0.0, 0.82)), length(p - vec2(0.84, 0.66)))) - 0.13);
    // A cut-out gem in the band.
    return max(c, -(length(p - vec2(0.0, -0.55)) - 0.09));
  }
  if (d < 5.5) {
    // Flames: three licks, bending as they rise.
    vec2 q = p;
    q.x += 0.12 * sin(q.y * 3.2);
    float f = tatUneven(q - vec2(0.0, -0.75), 0.36, 0.02, 1.7);
    f = min(f, tatUneven(q - vec2(-0.42, -0.72), 0.25, 0.02, 1.1));
    f = min(f, tatUneven(q - vec2(0.42, -0.72), 0.25, 0.02, 1.2));
    // Hollow inside, like line work.
    return max(f, -(f + 0.13));
  }
  if (d < 6.5) {
    float f = length((p - vec2(0.0, -0.35)) * vec2(1.0, 1.25)) - 0.42;
    f = min(f, length(p - vec2(-0.6, 0.22)) - 0.19);
    f = min(f, length(p - vec2(-0.22, 0.56)) - 0.2);
    f = min(f, length(p - vec2(0.22, 0.56)) - 0.2);
    f = min(f, length(p - vec2(0.6, 0.22)) - 0.19);
    return f;
  }
  if (d < 7.5) {
    // Ball: outline and seams.
    float r = length(p);
    float o = abs(r - 0.86) - 0.07;
    float s = min(abs(p.x), abs(p.y)) - 0.05;
    s = min(s, abs(length(p - vec2(1.35, 0.0)) - 0.95) - 0.05);
    s = min(s, abs(length(p + vec2(1.35, 0.0)) - 0.95) - 0.05);
    return min(o, max(s, r - 0.86));
  }
  if (d < 8.5) {
    // Armband: a solid band between two thin rings.
    float a = abs(p.y);
    return min(a - 0.2, abs(a - 0.48) - 0.06);
  }
  // Tribal: spikes up and down all round the limb.
  float t = abs(fract(w * 4.0) - 0.5) * 2.0;
  float up = mod(floor(w * 4.0), 2.0) * 2.0 - 1.0;
  float y = p.y * up;
  return max(-y - 0.16, y - (0.16 + 0.75 * pow(1.0 - t, 2.4)));
}
float tatCover(float d, vec2 p, float w) {
  float sd = tatSd(d, p, w);
  float aa = max(fwidth(sd), 1e-4);
  return 1.0 - smoothstep(-aa, aa, sd);
}
`;

/** Adds the tattoo pass to a skin shader (call from onBeforeCompile). */
export function applyTattoos(shader: THREE.WebGLProgramParametersWithUniforms, u: TattooUniforms, isFemale = false) {
  Object.assign(shader.uniforms, u);
  const passes = isFemale ? SPOT_PASSES_FEM : SPOT_PASSES;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nattribute vec4 ${TAT_ATTR};\nvarying vec3 vSdTatPos;`)
    // Rest position plus this vertex's blendshape offset (build, feminine frame): the design sits on
    // the surface as shaped, not on the base body. Without it, where two body pieces overlap the visible
    // one switched triangle by triangle between two different sets of coordinates and designs broke up.
    .replace("#include <morphtarget_vertex>", `#include <morphtarget_vertex>\nvSdTatPos = ${TAT_ATTR}.xyz + ${TAT_ATTR}.w * (transformed - position);`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${GLSL}\nvec4 tatInk(vec3 p) {\n  vec4 ink = vec4(0.0);\n  ${passes}\n  return ink;\n}`)
    .replace(
      "#include <color_fragment>",
      `{ vec4 sdInk = tatInk(vSdTatPos);
         // Ink sits under the skin: a touch of the skin's own warmth comes through.
         diffuseColor.rgb = mix(diffuseColor.rgb, sdInk.rgb * mix(vec3(1.0), diffuseColor.rgb * 1.4, 0.12), sdInk.a * 0.9); }
#include <color_fragment>`
    );
}

const SPOT_PASSES = TATTOO_SPOT_IDS.map((id, k) => spotGLSL(k, id, SPOTS)).join("\n  ");
const SPOT_PASSES_FEM = TATTOO_SPOT_IDS.map((id, k) => spotGLSL(k, id, SPOTS_FEM)).join("\n  ");
