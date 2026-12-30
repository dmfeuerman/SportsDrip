import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AvatarConfig } from "../../types/avatar";
import { mergeAttach, resolveAttach, type AttachSpec } from "./attach";
import { BODY_REGIONS, DEFAULT_AVATAR, SLOT_LAYER, type BodyRegion } from "./avatarRules";
import { pieceLook, type OutfitPiece, type ResolvedOutfit } from "./outfit";
import { applyPattern, PATTERN_MATERIALS, withPatternSpace, type PatternUniforms } from "./patterns";
import { applyTattoos, makeTattooUniforms, setTattooUniforms, TAT_ATTR, tattooAttribute, type TattooUniforms } from "./tattoos";
import { buildDanceClip, IDLE_FIDGETS, isDanceId, LOOPING, prewarmDances, type DanceFace } from "./dances";
import { buildReactionClips, type ReactionKind } from "./reactions";
import { TATTOO_OVERLAY, type HairMode } from "./spec";

/** Garment material names that take the item's colours; everything else keeps its authored look. */
const TINTS: Record<string, (p: THREE.Color, s: THREE.Color) => THREE.Color> = {
  primary: (p) => p.clone(),
  primary_dark: (p) => p.clone().multiplyScalar(0.72),
  secondary: (_p, s) => s.clone(),
  secondary_dark: (_p, s) => s.clone().multiplyScalar(0.72),
};

/**
 * Feminine frame shoulders: the shoulder joints sit FEM_ARM_IN closer to the
 * body and FEM_ARM_DOWN lower (m, each side), and each arm turns out by
 * FEM_ARM_SPLAY (rad), so the shoulders narrow and slope while the arm itself —
 * its shape and where the hand hangs — stays as it was.
 */
const FEM_ARM_IN = 0.05;
/** True shoulder-width offset of Superhero_Female_FullBody vs Superhero_Male_FullBody (matches build_female_base.py). */
const FEM_BASE_ARM_IN = 0.055;
const FEM_ARM_DOWN = 0.012;
const FEM_ARM_SPLAY = 0.075;
const _splayAxis = new THREE.Vector3(0, 0, 1);
/** Normal-map strength on the feminine frame's chest, abdomen and waist (softens the six-pack). */
const FEM_ABS_NORMAL = 0.12;

const smooth01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/**
 * A copy of a body region's geometry with the abs' grooves evened out over
 * the front of the abdomen: the baked shading (vertex colours) is smoothed
 * across neighbouring vertices there, and the vertex alpha turns the normal
 * map down (the navel keeps both). `place` gives a vertex's position on
 * the body (metres, y up, z forward).
 */
function smoothAbsShading(src: THREE.BufferGeometry, place: (i: number, out: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const g = src.clone();
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  if (!g.index) return g;
  const n = pos.count;
  const mask = new Float32Array(n);
  const p = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    place(v, p);
    // The model is in rig units: the root's height scale is outside it, so these are metres at rest.
    const x = Math.abs(p.x), y = p.y, z = p.z;
    // Not the navel: it keeps its shading.
    const navel = Math.exp(-((x / 0.013) ** 2 + ((y - 1.024) / 0.009) ** 2));
    mask[v] = smooth01(-0.02, 0.04, z) * (1 - smooth01(0.15, 0.19, x)) * smooth01(0.96, 1.0, y) * (1 - smooth01(1.22, 1.27, y)) * (1 - navel);
  }
  const nbrs: number[][] = Array.from({ length: n }, () => []);
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    nbrs[a].push(b, c);
    nbrs[b].push(a, c);
    nbrs[c].push(a, b);
  }
  const smoothAttr = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, renormalize = false) => {
    if (!attr) return;
    const k = attr.itemSize;
    const m = Math.min(3, k);
    let cur = Float32Array.from({ length: n * k }, (_, i) => attr.getComponent(Math.floor(i / k), i % k));
    for (let it = 0; it < 12; it++) {
      const next = cur.slice();
      for (let v = 0; v < n; v++) {
        if (!mask[v] || !nbrs[v].length) continue;
        for (let ch = 0; ch < m; ch++) {
          let sum = 0;
          for (const u of nbrs[v]) sum += cur[u * k + ch];
          next[v * k + ch] = cur[v * k + ch] + mask[v] * (sum / nbrs[v].length - cur[v * k + ch]);
        }
        if (renormalize) {
          const l = Math.hypot(next[v * k], next[v * k + 1], next[v * k + 2]) || 1;
          for (let ch = 0; ch < 3; ch++) next[v * k + ch] /= l;
        }
      }
      cur = next;
    }
    for (let v = 0; v < n; v++) for (let ch = 0; ch < m; ch++) attr.setComponent(v, ch, cur[v * k + ch]);
    attr.needsUpdate = true;
  };
  smoothAttr(g.getAttribute("color") as THREE.BufferAttribute | undefined);
  // Alpha: how much of the normal map shows (1 = all). Low over the abs, full at the navel and elsewhere.
  const col = g.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (col && col.itemSize === 4) {
    for (let v = 0; v < n; v++) col.setW(v, 1 - mask[v] * (1 - FEM_ABS_NORMAL));
    col.needsUpdate = true;
  }
  return g;
}

/** ARKit-named face blendshapes on the heads, lids, lashes and facial hair. */
export const EXPRESSIONS = ["eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight", "jawOpen"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/**
 * Face-option blendshapes, per AvatarConfig field and value (the first value of each is the neutral head).
 * The heads are meshed once per nose shape, so only facial hair carries the nose blendshapes.
 */
const FACE_OPTIONS: Record<"noseShape" | "mouthShape", Record<string, string>> = {
  noseShape: { straight: "noseStraight", broad: "noseBroad" },
  mouthShape: { full: "lipsFull", wide: "mouthWide" },
};

/** Resting face: subtle closed-lip smile so happy dance grins pop clearly. */
const NEUTRAL: Record<Expression, number> = { eyeBlinkLeft: 0, eyeBlinkRight: 0, mouthSmileLeft: 0.12, mouthSmileRight: 0.12, jawOpen: 0 };

/** Matches single- or multi-primitive mouth meshes (GLTFLoader splits multi-prim meshes into *_1, *_2). */
const isMouthMesh = (name: string) =>
  name === "Teeth" || name.startsWith("Teeth_") || name === "Mouth_Interior" || name.startsWith("Mouth_Interior_");

export interface GarmentSource {
  piece: OutfitPiece;
  gltf: GLTF;
}

/** The appearance parts a look needs besides the base: one hairstyle and one facial-hair style (either may be none). */
export interface AppearanceParts {
  hair: GLTF | null;
  facialHair: GLTF | null;
  /** Tattoo overlays by asset key (hero rig: skinned decals fitted to the body, see spec.TATTOO_OVERLAY). */
  tattoos: Record<string, GLTF>;
}

interface RigidHolder {
  holder: THREE.Object3D;
  spec: AttachSpec | null;
}

interface BoundGarment {
  sig: string;
  piece: OutfitPiece;
  meshes: THREE.Object3D[];
  mats: THREE.Material[];
  /** Per-instance geometry copies (patterned meshes carry their rest-pose coordinates). */
  geos: THREE.BufferGeometry[];
  rigid: RigidHolder[];
  hides: BodyRegion[];
}

interface BoundPart {
  gltf: GLTF;
  meshes: THREE.Mesh[];
}

interface GarmentMeta {
  attach?: AttachSpec;
  hides?: string[];
  layer?: number;
}

const SOCKET_PREFIX = "Socket_";
const hasMorphs = (m: THREE.Mesh) => !!m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).length > 0;

/**
 * Stylized-realistic subsurface scattering (Fortnite-style warm wrap lighting)
 * injected into the skin fragment shader: warms the shadow terminator and adds
 * soft grazing translucency without washing out dark skin tones.
 */
function applySkinSSS(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_fragment_end>",
    `#include <lights_fragment_end>
    {
      float sssNdotV = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
      float sssRim = pow( 1.0 - sssNdotV, 2.0 ) * 0.22;
      float sssLum = dot( reflectedLight.directDiffuse, vec3( 0.299, 0.587, 0.114 ) );
      float sssTerm = smoothstep( 0.0, 0.38, sssLum ) * ( 1.0 - smoothstep( 0.22, 0.78, sssLum ) );
      vec3 sssTint = diffuseColor.rgb * vec3( 1.0, 0.44, 0.28 );
      reflectedLight.indirectDiffuse += sssTint * ( sssTerm * 0.28 + sssRim * 0.34 );
    }`
  );
}

/**
 * Natural stylized lip tint + subtle studio lip sheen derived from rest-pose
 * head coordinates (vSdTatPos). Adapts proportionally to every skin tone and
 * tracks mouth morphs (jawOpen / mouthSmile) seamlessly without UV seams.
 */
function applyLipTint(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float sdLipMask = 0.0;
      {
        float lx = abs( vSdTatPos.x );
        float ly = vSdTatPos.y;
        float lz = vSdTatPos.z;
        float lipFront = smoothstep( 0.090, 0.104, lz );
        float lipHalfW = 0.0288;
        float u = clamp( lx / lipHalfW, 0.0, 1.0 );
        float arch = max( 0.0, 1.0 - u * u );
        float lipSeam = 0.7295 + 0.0014 * u * u;
        float cupid = 0.0066 + 0.0018 * exp( -pow( ( lx - 0.0068 ) / 0.0046, 2.0 ) );
        float upperTop = lipSeam + cupid * pow( arch, 0.60 );
        float lowerBot = lipSeam - 0.0086 * pow( arch, 0.68 );
        float inX = 1.0 - smoothstep( lipHalfW * 0.86, lipHalfW * 1.04, lx );
        float inY = smoothstep( lowerBot - 0.0018, lowerBot + 0.0014, ly )
                  * ( 1.0 - smoothstep( upperTop - 0.0014, upperTop + 0.0018, ly ) );
        sdLipMask = lipFront * inX * inY;
        float seamLine = exp( -pow( ( ly - lipSeam ) / 0.0015, 2.0 ) ) * sdLipMask;
        // Rosy-terracotta lip tone scaled to the avatar's skin luminance so it looks natural across all skin tones.
        vec3 lipColor = diffuseColor.rgb * vec3( 0.90, 0.62, 0.60 ) + vec3( 0.065, 0.008, 0.012 );
        // Upper lip sits slightly deeper in shadow than lower lip (Pixar/Fortnite stylized appeal).
        float upperShade = mix( 1.0, 0.91, smoothstep( lipSeam - 0.0005, lipSeam + 0.0015, ly ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, lipColor * upperShade, sdLipMask * 0.78 );
        diffuseColor.rgb *= ( 1.0 - 0.18 * seamLine );
      }`
    )
    .replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      roughnessFactor = mix( roughnessFactor, 0.34, sdLipMask * 0.65 );`
    );
}

/**
 * Stylized 3-band cel ramp + soft Fresnel studio rim light injected at
 * lights_fragment_end. Normalizing by albedo luminance keeps dark skin tones
 * and dark fabrics crisp while smoothing out noisy procedural mesh bumps.
 */
function applyStylizedCel(
  shader: THREE.WebGLProgramParametersWithUniforms,
  { blend = 0.76, specDamp = 0.3, rim = 0.22 }: { blend?: number; specDamp?: number; rim?: number } = {}
) {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_fragment_end>",
    `#include <lights_fragment_end>
    {
      float celLum = dot( reflectedLight.directDiffuse, vec3( 0.299, 0.587, 0.114 ) );
      float celBase = max( dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ), 0.04 );
      float celN = clamp( celLum / celBase, 0.0, 2.0 );
      float celBand = 0.24
        + 0.34 * smoothstep( 0.14, 0.27, celN )
        + 0.34 * smoothstep( 0.52, 0.67, celN )
        + 0.16 * smoothstep( 1.05, 1.28, celN );
      float celRatio = clamp( celBand / max( celN, 0.001 ), 0.48, 1.42 );
      reflectedLight.directDiffuse *= mix( 1.0, celRatio, ${blend.toFixed(2)} );
      reflectedLight.directSpecular *= ${specDamp.toFixed(2)};
      reflectedLight.indirectSpecular *= ${specDamp.toFixed(2)};
      float celNdotV = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
      float celRim = smoothstep( 0.56, 0.88, 1.0 - celNdotV ) * smoothstep( -0.15, 0.45, normal.y + 0.3 );
      vec3 celRimCol = mix( diffuseColor.rgb, vec3( 1.0, 0.96, 0.90 ), 0.52 );
      reflectedLight.indirectDiffuse += celRimCol * celRim * ${rim.toFixed(2)};
    }`
  );
}

/** Attaches stylized cel shading on top of any existing onBeforeCompile hook (e.g. garment patterns). */
function stylizeMaterial(
  m: THREE.MeshStandardMaterial,
  opts: { blend?: number; specDamp?: number; rim?: number; normalMult?: number; minRoughness?: number; key: string }
) {
  if (opts.normalMult !== undefined && m.normalMap) {
    m.normalScale = m.normalScale.clone().multiplyScalar(opts.normalMult);
  }
  if (opts.minRoughness !== undefined) {
    m.roughness = Math.max(m.roughness, opts.minRoughness);
  }
  const ph = m as THREE.MeshPhysicalMaterial;
  if (ph.isMeshPhysicalMaterial && ph.clearcoat > 0) {
    ph.clearcoat *= 0.25;
  }
  const prevCompile = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prevCompile?.(shader, renderer);
    applyStylizedCel(shader, opts);
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}:${opts.key}`;
  m.needsUpdate = true;
}

/** Small, cheap upgrades over the exported materials: glossy eyes, stylized cel + warm SSS skin, combed hair. */
function upgradeMaterial(src: THREE.MeshStandardMaterial, opts: { strands?: boolean } = {}): THREE.MeshStandardMaterial {
  if (src.name === "eye_white" || src.name === "iris" || src.name === "pupil" || src.name === "lens") {
    const m = new THREE.MeshPhysicalMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(m, src);
    m.clearcoat = 1;
    m.clearcoatRoughness = src.name === "lens" ? 0.02 : 0.05;
    if (src.name === "iris") {
      // Keep radial iris fibers and hue readable even under brow or hat-brim shadows.
      m.emissiveMap = m.map;
      m.emissiveIntensity = 0.16;
    }
    m.name = src.name;
    return m;
  }
  const m = src.clone();
  if (m.name === "skin") {
    // Studio skin with full normal-map relief and warm terminator SSS.
    m.emissive = new THREE.Color("#3a160a");
    m.emissiveIntensity = 0.025;
    m.roughness = Math.max(m.roughness, 0.48);
    m.onBeforeCompile = (shader) => {
      applySkinSSS(shader);
      applyStylizedCel(shader, { blend: 0.08, specDamp: 0.85, rim: 0.14 });
    };
    m.customProgramCacheKey = () => "skinSSS_pixar_v4";
  }
  if (m.name === "hair") {
    if (opts.strands && (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
      // Silky anisotropic sheen along the hair flow.
      (m as THREE.MeshPhysicalMaterial).anisotropy = 0.4;
    }
    stylizeMaterial(m, { blend: 0.14, specDamp: 0.68, rim: 0.14, normalMult: 0.65, minRoughness: 0.46, key: "celHair_v3" });
  }
  if (m.name === "beard" || m.name === "brow") {
    stylizeMaterial(m, { blend: 0.28, specDamp: 0.55, rim: 0.12, normalMult: 0.7, key: "celBeard_v2" });
  }
  if (m.name === "beard") {
    // A thin shell over the skin at its edges.
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -2;
  }
  if (m.name === "stubble") {
    // Stubble is a thin shell over the skin; keep it in front at a distance.
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -4;
  }
  return m;
}

/**
 * One character instance: the shared base skeleton, its body/face meshes,
 * the hair and facial-hair parts for the current look, and whatever garments
 * are bound to it. Geometry is shared with the loader cache; materials are
 * per-instance so two avatars on one screen can wear the same hoodie in
 * different colours.
 *
 * Skinned garments bind to the base skeleton by bone name (Mixamo names; a
 * "mixamorig" prefix is stripped on load). Rigid wearables hang from sockets
 * (named points on bones: HeadTop, Face, Neck, Wrist_L, Wrist_R) and are
 * placed by their attachment spec — the asset's own, merged with the catalog
 * item's override, resolved for the current hairstyle, face shape, build and
 * whatever else is worn (attach.ts).
 *
 * Body shape, nose and mouth are blendshapes, set from the appearance on the
 * body, head, facial hair and every skinned garment alike; the face also
 * blinks and smiles (ARKit blendshapes) on its own while the rig updates.
 * Body regions a worn garment covers completely are hidden (its `hides`).
 */
const WHITE = new THREE.Color("#ffffff");
/** The light tone painted into the hero's skin texture (T_Superhero_Male_Light): skin tones tint relative to it. */
const HERO_SKIN_BASE = new THREE.Color("#E5B18C");
/** Ink for a tattoo overlay: the first inked spot that shows on it. */
function tattooInk(t: AvatarConfig["tattoos"], overlay: string): string | null {
  for (const [spot, key] of Object.entries(TATTOO_OVERLAY)) if (key === overlay && t?.[spot]?.ink) return t[spot]!.ink;
  return null;
}
/** Warm, reddish forward scatter for skin's sheen lobe, mixed into the skin's own colour. */
const SKIN_SHEEN = new THREE.Color("#ff9a7a");
const liftSheen = (c: THREE.Color, out: THREE.Color) => out.copy(c).lerp(WHITE, 0.3);

const _lifeEuler = new THREE.Euler();
const _lifeQuat = new THREE.Quaternion();

/** Seconds a move or reaction takes to blend in over the idle, and back out. */
const BLEND = 0.4;

export class AvatarRig {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  /**
   * The Superhero_Male base (rig `sd_rig_hero`): textured PBR skin tinted as a multiplier, one head,
   * mesh tattoo overlays instead of the shader tattoos (whose spots are laid out on the legacy body).
   */
  private hero = false;
  /** True when the loaded base is Superhero_Female_FullBody (already sculpted feminine; arms sit FEM_BASE_ARM_IN narrower). */
  private femaleBase = false;
  private tattooParts = new Map<string, BoundPart>();
  private bones = new Map<string, THREE.Bone>();
  private sockets = new Map<string, THREE.Object3D>();
  private baseMeshes: THREE.Mesh[] = [];
  /** Body_chest / Body_abdomen / Body_waist with and without the feminine frame's soft abs (softenAbs). */
  private absSoft = new Map<THREE.Mesh, { geo: THREE.BufferGeometry; mat: THREE.Material; softGeo: THREE.BufferGeometry; softMat: THREE.MeshStandardMaterial }>();
  /** Instance copies of the asset materials, by source material (each mesh may carry its own normal map). */
  private mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private strandMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  /** Tattoo uniforms of every skin material of this instance (tattoos.ts). */
  private tattooU = new Map<THREE.Material, TattooUniforms>();
  private hair: BoundPart | null = null;
  private facialHair: BoundPart | null = null;
  private garments = new Map<string, BoundGarment>();
  private mixer: THREE.AnimationMixer;
  private clips: THREE.AnimationClip[];
  private idle?: THREE.AnimationAction;
  private appearance?: AvatarConfig;
  private hairMode: HairMode | null = null;
  private baseVisible = true;
  private rest = new Map<THREE.Bone, { p: THREE.Vector3; q: THREE.Quaternion }>();
  /** Bind positions as the asset ships them; `rest` is these plus the body frame's offsets. */
  private bindPos = new Map<THREE.Bone, THREE.Vector3>();
  private bindQ = new Map<THREE.Bone, THREE.Quaternion>();
  private frame: "masc" | "fem" | null = null;
  /** Per-arm turn-out for the feminine frame (absent on the masculine one); see FEM_ARM_SPLAY. */
  private splay = new Map<THREE.Bone, THREE.Quaternion>();
  /** Blendshape weights set by the appearance (build, nose, mouth). */
  private shape: Record<string, number> = {};
  /** Live face. */
  private face: Record<Expression, number> = { ...NEUTRAL };
  private faceOverride: Partial<Record<Expression, number>> = {};
  private blink = { next: 2 + Math.random() * 4, t: -1, double: false };
  private reaction: { t: number; dur: number; kind: "cheer" | ReactionKind | "dance"; face?: DanceFace; loop?: boolean } | null = null;
  private cancelPrewarm: (() => void) | null = null;
  private reactionClips?: Record<ReactionKind, THREE.AnimationClip> | null;
  /** Dance clips, built on first use per move (null: this rig can't play it). */
  private danceClips = new Map<string, { clip: THREE.AnimationClip; face: DanceFace } | null>();
  /** The one-shot (cheer, reaction or dance) playing over the idle, if any. */
  private current: THREE.AnimationAction | null = null;
  private tears: THREE.Mesh[] = [];
  /** Procedural life on top of the idle clip: breathing, weight shifts, glances. */
  private life = {
    t: Math.random() * 30,
    rate: 1,
    rateTo: 1,
    amp: 1,
    applied: false,
    base: new Map<THREE.Bone, THREE.Quaternion>(),
    hips: new THREE.Vector3(),
    look: { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, next: 1.5 },
  };

  constructor(base: GLTF) {
    const meta = base.scene.userData?.sdAvatar as { rig?: string; model?: string } | undefined;
    this.hero = (meta?.rig ?? "") === "sd_rig_hero";
    this.femaleBase = (meta?.model ?? "") === "Superhero_Female_FullBody";
    this.model = cloneSkinned(base.scene);
    this.root.add(this.model);
    this.model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone);
      else if (o.name.startsWith(SOCKET_PREFIX)) this.sockets.set(o.name.slice(SOCKET_PREFIX.length), o);
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.material = this.material(m.material as THREE.MeshStandardMaterial);
        m.castShadow = !m.name.startsWith("Brows_") && !m.name.startsWith("Lashes_") && !m.name.startsWith("Lids_") && m.name !== "Eyes" && m.name !== "Iris" && m.name !== "Pupils" && !isMouthMesh(m.name);
        m.receiveShadow = true;
        if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false;
        this.baseMeshes.push(m);
      }
    });
    for (const b of this.bones.values()) {
      this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });
      this.bindPos.set(b, b.position.clone());
      this.bindQ.set(b, b.quaternion.clone());
    }
    this.clips = base.animations;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.addTattooSpace();
  }

  /**
   * Gives every skin mesh its tattoo coordinates (tattoos.ts), from its
   * rest-pose positions. Once per geometry: the geometry is shared by every
   * instance (and by the soft-abs copies made from it later).
   */
  private addTattooSpace() {
    this.model.updateWorldMatrix(true, true);
    const fromWorld = new THREE.Matrix4().copy(this.model.matrixWorld).invert();
    for (const m of this.baseMeshes) {
      if ((m.material as THREE.Material).name !== "skin" || m.geometry.getAttribute(TAT_ATTR)) continue;
      const skinned = m as THREE.SkinnedMesh;
      const posAttr = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      const place = (i: number, out: THREE.Vector3) => {
        out.fromBufferAttribute(posAttr, i);
        if (skinned.isSkinnedMesh) skinned.applyBoneTransform(i, out).applyMatrix4(skinned.bindMatrix);
        else out.applyMatrix4(m.matrixWorld);
        return out.applyMatrix4(fromWorld);
      };
      // File units → rig metres (quantized positions): what a blendshape offset is scaled by in the shader.
      const toRig = new THREE.Matrix4();
      if (skinned.isSkinnedMesh && skinned.skeleton.bones[0]) {
        toRig.multiplyMatrices(skinned.skeleton.bones[0].matrixWorld, skinned.skeleton.boneInverses[0]!).multiply(skinned.bindMatrix).premultiply(fromWorld);
      } else toRig.multiplyMatrices(fromWorld, m.matrixWorld);
      m.geometry.setAttribute(TAT_ATTR, tattooAttribute(posAttr.count, place, toRig.getMaxScaleOnAxis()));
    }
  }

  /** Skin: warm subsurface scattering, soft Pixar-style studio wrap, plus the tattoo pass (and legacy lip tint on non-hero). */
  private skinShader(m: THREE.MeshStandardMaterial, extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void, key = "skinSSS") {
    const u = makeTattooUniforms();
    if (this.appearance) setTattooUniforms(u, this.appearance.tattoos);
    this.tattooU.set(m, u);
    const isHero = this.hero;
    const isFemale = this.femaleBase;
    m.onBeforeCompile = (shader) => {
      applySkinSSS(shader);
      applyStylizedCel(shader, { blend: 0.08, specDamp: 0.85, rim: 0.14 });
      applyTattoos(shader, u, isFemale);
      if (!isHero) applyLipTint(shader);
      extra?.(shader);
    };
    m.customProgramCacheKey = () => `${key}_${isHero ? "hero" : "pixar"}${isFemale ? "_fem" : ""}_v7_tat`;
    m.needsUpdate = true;
  }

  /** The instance's copy of an asset material (shared by every mesh of this instance using it). */
  private material(src: THREE.MeshStandardMaterial, opts: { strands?: boolean } = {}) {
    const cache = opts.strands ? this.strandMats : this.mats;
    let mat = cache.get(src);
    if (!mat) {
      mat = upgradeMaterial(src, opts);
      if (mat.name === "skin") this.skinShader(mat);
      cache.set(src, mat);
    }
    return mat;
  }

  /**
   * Recolours every instance copy of a material. Sheen follows the new colour
   * (a fixed white or pink sheen turns dark hair silver and dark skin ashen at
   * grazing angles): by default the colour lifted a little toward white.
   */
  private tint(name: string, f: (c: THREE.Color) => void, sheen: (c: THREE.Color, out: THREE.Color) => void = liftSheen) {
    for (const cache of [this.mats, this.strandMats])
      for (const m of cache.values()) {
        if (m.name !== name) continue;
        f(m.color);
        const ph = m as THREE.MeshPhysicalMaterial;
        if (ph.isMeshPhysicalMaterial && ph.sheen > 0) sheen(ph.color, ph.sheenColor);
      }
  }

  setAppearance(a: AvatarConfig, parts?: AppearanceParts) {
    this.appearance = a;
    if (parts) {
      this.hair = this.bindPart(this.hair, parts.hair);
      this.facialHair = this.bindPart(this.facialHair, parts.facialHair);
      // Shader tattoos (tattoos.ts) ink directly onto the hero skin — no opaque overlay shells needed.
      this.bindTattoos({});
    }
    const skin = new THREE.Color(a.skinTone);
    const hair = new THREE.Color(a.hairColor);
    const brow = a.eyebrowColor ? new THREE.Color(a.eyebrowColor) : hair.clone().multiplyScalar(0.78);
    const beard = a.facialHairColor ? new THREE.Color(a.facialHairColor) : hair;
    if (this.hero) {
      // The hero's skin colour comes from its texture (painted at HERO_SKIN_BASE): tint by the ratio, so every tone keeps its detail.
      const mult = new THREE.Color(
        Math.min(1.25, Math.max(0.04, skin.r / HERO_SKIN_BASE.r)),
        Math.min(1.25, Math.max(0.04, skin.g / HERO_SKIN_BASE.g)),
        Math.min(1.25, Math.max(0.04, skin.b / HERO_SKIN_BASE.b))
      );
      this.tint("skin", (c) => c.copy(mult), (c, out) => out.copy(skin).lerp(SKIN_SHEEN, 0.4));
      for (const [key, part] of this.tattooParts) {
        const ink = tattooInk(a.tattoos, key);
        for (const m of part.meshes) if (ink) ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).color.set(ink);
      }
    } else this.tint("skin", (c) => c.copy(skin), (c, out) => out.copy(c).lerp(SKIN_SHEEN, 0.4));
    this.tint("hair", (c) => c.copy(hair));
    this.tint("brow", (c) => c.copy(brow));
    this.tint("lash", (c) => c.copy(brow).multiplyScalar(0.45));
    // Stubble reads as shadow on the skin, so it's a blend, not the hair color.
    this.tint("stubble", (c) => c.copy(skin).lerp(beard, 0.55).multiplyScalar(0.85));
    // Facial hair a shade lighter than the head hair: it's finer and catches more light.
    this.tint("beard", (c) => c.copy(beard).lerp(skin, 0.12), (c, out) => out.copy(c));
    const eye = new THREE.Color(a.eyeColor ?? DEFAULT_AVATAR.eyeColor!);
    this.tint("iris", (c) => c.copy(eye));
    for (const cache of [this.mats, this.strandMats])
      for (const m of cache.values()) if (m.name === "iris") m.emissive.copy(eye);
    for (const u of this.tattooU.values()) setTattooUniforms(u, a.tattoos);

    // Build is a blendshape pair on everything skinned; height a uniform scale.
    const b = Math.max(-1, Math.min(1, (a.bodyType - 0.5) * 2));
    this.shape = { buildSlim: Math.max(0, -b), buildBroad: Math.max(0, b), frameFem: a.bodyFrame === "fem" ? 1 : 0 };
    this.applyFrame(a.bodyFrame === "fem" ? "fem" : "masc");
    for (const [field, values] of Object.entries(FACE_OPTIONS)) {
      // Always use the sculpted default mouth; ignore legacy full/wide mouthShape values.
      const chosen = field === "mouthShape" ? "neutral" : a[field as keyof typeof FACE_OPTIONS];
      for (const [value, morph] of Object.entries(values)) this.shape[morph] = chosen === value ? 1 : 0;
    }
    this.root.scale.setScalar(0.93 + a.height * 0.14);
    this.applyShape();
    this.updateVisibility();
    this.placeRigid();
    this.applyFace();
  }

  /**
   * The feminine frame's narrower, sloped shoulders (see FEM_ARM_IN): done on
   * the skeleton, not the frameFem blendshape, so skin, sleeves and anything
   * on a wrist socket move together. Updates the rest pose, and drops clips
   * solved against the old one. Also softens the abs (softenAbs).
   */
  private applyFrame(frame: "masc" | "fem") {
    if (frame === this.frame) return;
    this.frame = frame;
    this.softenAbs(frame === "fem");
    this.splay.clear();
    for (const side of ["Left", "Right"] as const) {
      const bone = this.bones.get(`${side}Arm`);
      const bind = bone && this.bindPos.get(bone);
      const rest = bone && this.rest.get(bone);
      if (!bone || !bind || !rest) continue;
      const s = Math.sign(bind.x || (side === "Left" ? 1 : -1));
      const p = bind.clone();
      const q = rest.q.clone();
      if (this.femaleBase) {
        // Aligns shared-rig garment sleeves & watches to the female model's true shoulders;
        // superhero_female.glb's own arm IBMs cancel this shift at rest.
        p.x -= s * FEM_BASE_ARM_IN;
      } else if (frame === "fem") {
        p.x -= s * FEM_ARM_IN;
        p.y -= FEM_ARM_DOWN;
        const turn = new THREE.Quaternion().setFromAxisAngle(_splayAxis, s * FEM_ARM_SPLAY);
        this.splay.set(bone, turn);
      }
      // Rest rotation: the bind rotation, turned out on the feminine frame.
      const bindQ = this.bindQ.get(bone)!;
      q.copy(bindQ);
      const turn = this.splay.get(bone);
      if (turn) q.multiply(turn);
      rest.p.copy(p);
      rest.q.copy(q);
      bone.position.copy(p);
      bone.quaternion.copy(q);
    }
    this.danceClips.clear();
    this.reactionClips = undefined;
    // Solve every move for this body in the background so presses play instantly.
    this.cancelPrewarm?.();
    const { rest: r, parents } = this.restSkeleton();
    this.cancelPrewarm = prewarmDances(r, parents, ["shiver_loop"]);
  }

  /**
   * The six-pack is carved into the body's shared normal map and baked
   * shading, so the frameFem blendshape alone can't take it out. On the
   * feminine frame the chest, abdomen and waist get their own copy of the skin
   * material with the normal map turned down, and of their geometry with the
   * baked shading over the abs smoothed out. Copies, because every avatar on
   * screen shares the asset's geometry.
   */
  private softenAbs(on: boolean) {
    if (this.hero) return;
    for (const m of this.baseMeshes) {
      if (m.name !== "Body_abdomen" && m.name !== "Body_chest" && m.name !== "Body_waist") continue;
      let s = this.absSoft.get(m);
      if (!s) {
        if (!on) continue;
        // Positions are quantized (KHR_mesh_quantization); for a skinned mesh the skin carries the
        // dequantization, so a vertex's place on the body is where skinning puts it, relative to the model.
        this.model.updateWorldMatrix(true, true);
        const skinned = m as THREE.SkinnedMesh;
        const fromWorld = new THREE.Matrix4().copy(this.model.matrixWorld).invert();
        const posAttr = m.geometry.getAttribute("position") as THREE.BufferAttribute;
        const place = (i: number, out: THREE.Vector3) => {
          out.fromBufferAttribute(posAttr, i);
          // Skinned: bone transforms (world) applied, then the bind matrix's inverse (identity for these meshes).
          if (skinned.isSkinnedMesh) skinned.applyBoneTransform(i, out).applyMatrix4(skinned.bindMatrix);
          else out.applyMatrix4(m.matrixWorld);
          return out.applyMatrix4(fromWorld);
        };
        s = { geo: m.geometry, mat: m.material as THREE.Material, softGeo: smoothAbsShading(m.geometry, place), softMat: (m.material as THREE.MeshStandardMaterial).clone() };
        // The copy's vertex alpha (set by smoothAbsShading) scales the normal map per vertex, keeping skin SSS.
        this.skinShader(
          s.softMat,
          (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <normal_fragment_maps>",
              "#include <normal_fragment_maps>\n#if defined( USE_COLOR_ALPHA ) && defined( USE_NORMALMAP_TANGENTSPACE )\n  normal = normalize( mix( nonPerturbedNormal, normal, vColor.a ) );\n#endif"
            );
          },
          "skinSSS_softAbs"
        );
        // Registered with the instance's materials so skin-tone changes reach it.
        this.mats.set(s.softMat, s.softMat);
        this.absSoft.set(m, s);
      }
      m.geometry = on ? s.softGeo : s.geo;
      m.material = on ? s.softMat : s.mat;
    }
  }

  /** Swaps a hair / facial-hair part: its meshes ride the Head bone like the face does. */
  private bindPart(current: BoundPart | null, gltf: GLTF | null): BoundPart | null {
    if (current?.gltf === gltf) return current;
    if (current) for (const m of current.meshes) m.removeFromParent();
    if (!gltf) return null;
    const meshes: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const bone = src.parent && this.bones.get(src.parent.name);
      if (!bone) return;
      const m = src.clone() as THREE.Mesh;
      const mat = this.material(src.material as THREE.MeshStandardMaterial, { strands: !!src.geometry.attributes.tangent });
      m.material = mat;
      // Stubble and beard edge shadows sit flush on the skin; casting shadows creates floating dark bands.
      m.castShadow = mat.name !== "stubble" && !m.name.startsWith("BeardShadow_");
      m.receiveShadow = true;
      bone.add(m);
      meshes.push(m);
    });
    return { gltf, meshes };
  }

  /** Tattoo overlays (hero rig): skinned decals bound to the skeleton like garments, one per inked overlay. */
  private bindTattoos(wanted: Record<string, GLTF>) {
    for (const [key, part] of [...this.tattooParts]) {
      if (wanted[key] === part.gltf) continue;
      for (const m of part.meshes) {
        m.removeFromParent();
        (m.material as THREE.Material).dispose();
      }
      this.tattooParts.delete(key);
    }
    for (const [key, gltf] of Object.entries(wanted)) {
      if (this.tattooParts.has(key)) continue;
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        const src = o as THREE.SkinnedMesh;
        if (!src.isSkinnedMesh) return;
        const bones = src.skeleton.bones.map((b) => this.bones.get(b.name));
        if (bones.some((b) => !b)) return;
        const m = src.clone() as THREE.SkinnedMesh;
        const mat = (src.material as THREE.MeshStandardMaterial).clone();
        // A thin decal on the skin: drawn over it, never casting a shadow of its own.
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -1;
        mat.polygonOffsetUnits = -4;
        mat.roughness = Math.max(mat.roughness, 0.6);
        m.material = mat;
        m.castShadow = false;
        m.receiveShadow = true;
        m.frustumCulled = false;
        this.model.add(m);
        m.bind(new THREE.Skeleton(bones as THREE.Bone[], src.skeleton.boneInverses), src.bindMatrix);
        meshes.push(m);
      });
      this.tattooParts.set(key, { gltf, meshes });
    }
  }

  /**
   * Binds the given garments, removing ones no longer worn. A garment is
   * rebuilt only when its asset, colours or overrides change.
   */
  setOutfit(outfit: ResolvedOutfit, sources: GarmentSource[]) {
    const wanted = new Set(sources.map((s) => s.piece.slot));
    for (const slot of [...this.garments.keys()]) {
      if (!wanted.has(slot as OutfitPiece["slot"])) this.dropGarment(slot);
    }
    for (const { piece, gltf } of sources) {
      const sig = `${pieceLook(piece)}|${piece.attach ? JSON.stringify(piece.attach) : ""}|${piece.hides?.join("+") ?? "-"}|${piece.layer}`;
      if (this.garments.get(piece.slot)?.sig === sig) continue;
      this.dropGarment(piece.slot);
      this.garments.set(piece.slot, { sig, piece, ...this.bindGarment(gltf, piece) });
    }
    this.hairMode = outfit.hairMode;
    this.applyShape();
    this.updateVisibility();
    this.placeRigid();
  }

  private bindGarment(gltf: GLTF, piece: OutfitPiece) {
    const p = new THREE.Color(piece.primary);
    const s = new THREE.Color(piece.secondary ?? "#ffffff");
    if (!piece.secondary) s.copy(p).lerp(new THREE.Color("#ffffff"), 0.75);
    const meshes: THREE.Object3D[] = [];
    const mats: THREE.Material[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const rigid: RigidHolder[] = [];
    const tinted = new Map<THREE.Material, THREE.Material>();
    const patterned = new Map<THREE.Material, PatternUniforms>();
    const pattern = piece.pattern ?? null;
    const metal = piece.metal ? new THREE.Color(piece.metal) : null;
    // Motif colours: the pattern's own, else the item's secondary; a third falls back to a darker ground.
    const pc1 = pattern?.color ? new THREE.Color(pattern.color) : s.clone();
    const pc2 = pattern?.color2 ? new THREE.Color(pattern.color2) : p.clone().lerp(pc1, 0.5).multiplyScalar(0.55);
    const meta = (gltf.scene.userData?.sdAvatar ?? {}) as GarmentMeta;
    const spec = mergeAttach(meta.attach ?? null, piece.attach ?? null);
    const hides = (piece.hides ?? meta.hides ?? []).filter((r): r is BodyRegion => BODY_REGIONS.includes(r as BodyRegion));
    const layer = piece.layer ?? meta.layer ?? SLOT_LAYER[piece.slot];
    const holders = new Map<THREE.Object3D, THREE.Object3D>();
    gltf.scene.updateMatrixWorld(true);
    const sourceMeshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) sourceMeshes.push(o as THREE.Mesh);
    });
    for (const src of sourceMeshes) {
      const m = src.clone() as THREE.Mesh;
      const skinned = !!(src as THREE.SkinnedMesh).isSkinnedMesh;
      const srcMat = src.material as THREE.MeshStandardMaterial;
      let mat = tinted.get(srcMat);
      if (!mat) {
        const c = srcMat.clone();
        const tint = TINTS[srcMat.name];
        if (tint) {
          (c as THREE.MeshStandardMaterial).color.copy(tint(p, s));
          // Fabric sheen takes the cloth's own colour (a white sheen washes dark cloth out).
          const ph = c as THREE.MeshPhysicalMaterial;
          if (ph.isMeshPhysicalMaterial && ph.sheen > 0) ph.sheenColor.copy(ph.color).lerp(new THREE.Color("#ffffff"), 0.42);
        }
        if (metal && srcMat.name === "metal") (c as THREE.MeshStandardMaterial).color.copy(metal);
        const dark = PATTERN_MATERIALS[srcMat.name];
        if (pattern && dark !== undefined) {
          patterned.set(c, applyPattern(c, pattern, pc1.clone().multiplyScalar(dark), pc2.clone().multiplyScalar(dark)));
        }
        // Apply light stylized rim + subtle cel wrap to cloth/rubber/plastic garments while preserving Blender PBR color vibrancy.
        if (srcMat.name !== "metal" && srcMat.name !== "lens") {
          stylizeMaterial(c as THREE.MeshStandardMaterial, {
            blend: 0.14,
            specDamp: 0.8,
            rim: 0.16,
            normalMult: 0.68,
            minRoughness: 0.48,
            key: "softCloth_v2",
          });
        }
        if (skinned) {
          // Outer layers win ties. Constant bias only: a slope-scaled factor pulls an inner layer's
          // edge-on faces (a waistband's top seen past a tee) millimetres forward, through the layer over it.
          c.polygonOffset = true;
          c.polygonOffsetFactor = 0;
          c.polygonOffsetUnits = -2 * layer;
        }
        tinted.set(srcMat, c);
        mats.push(c);
        mat = c;
      }
      m.material = mat;
      const pu = patterned.get(mat);
      if (pu) {
        // Rest-pose coordinates for the shader, through the mesh's transform in its own file.
        const { geometry, range } = withPatternSpace(src.geometry, src.matrixWorld);
        m.geometry = geometry;
        geos.push(geometry);
        const r = pu.uSdRange.value;
        r.set(Math.min(r.x, range.x), Math.max(r.y, range.y));
      }
      m.castShadow = true;
      m.receiveShadow = true;
      if (skinned) {
        const sm = m as THREE.SkinnedMesh;
        const srcSkel = (src as THREE.SkinnedMesh).skeleton;
        const bones = srcSkel.bones.map((b) => this.bones.get(b.name));
        if (bones.some((b) => !b)) continue; // not on our rig — skip rather than explode
        sm.frustumCulled = false;
        this.model.add(sm);
        sm.bind(new THREE.Skeleton(bones as THREE.Bone[], srcSkel.boneInverses), (src as THREE.SkinnedMesh).bindMatrix);
        meshes.push(sm);
        continue;
      }
      // Rigid: hangs from a socket (or straight from a bone, for older assets),
      // through a holder that carries the attachment transform.
      const anchorSrc = src.parent;
      if (!anchorSrc) continue;
      let holder = holders.get(anchorSrc);
      if (!holder) {
        const anchor = this.anchorFor(anchorSrc);
        if (!anchor) continue;
        holder = new THREE.Group();
        holder.name = `${piece.itemId}@${anchorSrc.name}`;
        anchor.add(holder);
        holders.set(anchorSrc, holder);
        rigid.push({ holder, spec: anchorSrc.name.startsWith(SOCKET_PREFIX) ? spec : null });
        meshes.push(holder);
      }
      holder.add(m);
    }
    return { meshes, mats, geos, rigid, hides };
  }

  /** The rig node a rigid part's parent in its own file corresponds to. */
  private anchorFor(src: THREE.Object3D): THREE.Object3D | null {
    if (src.name.startsWith(SOCKET_PREFIX)) {
      const name = src.name.slice(SOCKET_PREFIX.length);
      const own = this.sockets.get(name);
      if (own) return own;
      // A socket this base doesn't have: recreate it on the same bone, same offset.
      const bone = src.parent && this.bones.get(src.parent.name);
      if (!bone) return null;
      const s = new THREE.Object3D();
      s.name = src.name;
      s.position.copy(src.position);
      bone.add(s);
      this.sockets.set(name, s);
      return s;
    }
    return this.bones.get(src.name) ?? null;
  }

  /** Re-resolves every rigid wearable's placement for the current look. */
  private placeRigid() {
    const a = this.appearance;
    const build = (this.shape.buildBroad ?? 0) - (this.shape.buildSlim ?? 0);
    const worn = [...this.garments.values()].map((g) => ({ template: g.piece.template, slot: g.piece.slot as string }));
    for (const g of this.garments.values()) {
      for (const r of g.rigid) {
        const others = worn.filter((w) => w.slot !== g.piece.slot);
        const t = resolveAttach(r.spec, { hairStyle: a?.hairStyle, faceShape: a?.faceShape, build, worn: others });
        r.holder.position.set(...t.position);
        r.holder.rotation.set(...t.rotation);
        r.holder.scale.set(...t.scale);
        r.holder.visible = !t.hidden;
      }
    }
  }

  private dropGarment(slot: string) {
    const g = this.garments.get(slot);
    if (!g) return;
    for (const m of g.meshes) m.removeFromParent();
    for (const mat of g.mats) mat.dispose();
    for (const geo of g.geos) geo.dispose();
    this.garments.delete(slot);
  }

  /** Every mesh carrying blendshapes: base, hair parts, skinned garments. */
  private *morphMeshes(): Generator<THREE.Mesh> {
    for (const m of this.baseMeshes) if (hasMorphs(m)) yield m;
    for (const part of [this.hair, this.facialHair]) for (const m of part?.meshes ?? []) if (hasMorphs(m)) yield m;
    for (const g of this.garments.values()) for (const o of g.meshes) if ((o as THREE.Mesh).isMesh && hasMorphs(o as THREE.Mesh)) yield o as THREE.Mesh;
  }

  private applyShape() {
    for (const m of this.morphMeshes()) {
      const dict = m.morphTargetDictionary!;
      for (const [name, w] of Object.entries(this.shape)) {
        const i = dict[name];
        if (i !== undefined) m.morphTargetInfluences![i] = w;
      }
    }
  }

  /** Writes the live expression weights to the visible face meshes. */
  private applyFace() {
    const w = { ...this.face };
    for (const [k, v] of Object.entries(this.faceOverride)) w[k as Expression] = v!;
    const apply = (m: THREE.Mesh) => {
      if (isMouthMesh(m.name)) {
        // Show teeth & mouth interior as soon as the jaw opens (happy dances, cheers, wins),
        // then continue below so their jawOpen morph target tracks the head.
        m.visible = this.baseVisible && w.jawOpen > 0.04;
      }
      if (!m.visible || !hasMorphs(m)) return;
      const dict = m.morphTargetDictionary!;
      for (const e of EXPRESSIONS) {
        const i = dict[e];
        if (i !== undefined) m.morphTargetInfluences![i] = w[e];
      }
    };
    for (const m of this.baseMeshes) apply(m);
    for (const m of this.facialHair?.meshes ?? []) apply(m);
  }

  private updateVisibility() {
    const a = this.appearance;
    if (!a) return;
    const face = a.faceShape ?? "oval";
    const eyes = a.eyeShape ?? "round";
    const nose = a.noseShape ?? "button";
    const hidden = new Set<BodyRegion>();
    for (const g of this.garments.values()) for (const r of g.hides) hidden.add(r);
    // One head mesh per face shape × nose shape (button is the plain `Head_<face>`); an older base
    // without that nose falls back to the button head below.
    const headName = nose === "button" ? `Head_${face}` : `Head_${face}_${nose}`;
    const head = this.baseMeshes.some((m) => m.name === headName) ? headName : `Head_${face}`;
    const show = new Set<string>([head, "Eyes", "Iris", "Pupils", "Teeth", "Mouth_Interior", `Lids_${eyes}`, `Lashes_${eyes}`]);
    // The base layer covers the hips (fitcheck.mjs checks it) until bottoms do.
    // superhero_female.glb already has grey underwear painted on its body mesh, so skip extra overlay meshes on femaleBase.
    if (!this.femaleBase) {
      if (!hidden.has("hips")) {
        show.add("Underwear");
        hidden.add("hips");
      }
      // The feminine frame keeps a sports top on until a garment covers the chest.
      if (a.bodyFrame === "fem" && !hidden.has("chest")) show.add("Bra");
    }
    for (const r of BODY_REGIONS) if (!hidden.has(r)) show.add(`Body_${r}`);
    if (a.eyebrows && a.eyebrows !== "none") show.add(`Brows_${a.eyebrows}`);
    let headShown = false;
    let lidsShown = false;
    for (const m of this.baseMeshes) {
      m.visible = this.baseVisible && (show.has(m.name) || isMouthMesh(m.name));
      if (m.visible && m.name.startsWith("Head_")) headShown = true;
      if (m.visible && m.name.startsWith("Lids_")) lidsShown = true;
    }
    // Unknown ids fall back to the defaults rather than a missing head or open eyes.
    if (!headShown && this.baseVisible) for (const m of this.baseMeshes) if (m.name === "Head_oval") m.visible = true;
    if (!lidsShown && this.baseVisible) for (const m of this.baseMeshes) if (m.name === "Lids_round" || m.name === "Lashes_round") m.visible = true;

    // Hair: the variant pressed for the worn headwear's mode, else the free one.
    if (this.hair) {
      const names = new Set(this.hair.meshes.map((m) => m.name));
      const mode = this.hairMode;
      const hairName = mode && names.has(`Hair_${mode}`) ? `Hair_${mode}` : "Hair";
      // A tie the headwear covers has no variant for that mode: none is drawn (the free one would sit on top of the hat).
      const tieName = mode && names.has(`Hair_${mode}`) ? `HairTie_${mode}` : "HairTie";
      for (const m of this.hair.meshes) m.visible = this.baseVisible && (m.name === hairName || m.name === tieName);
    }
    for (const part of this.tattooParts.values()) for (const m of part.meshes) m.visible = this.baseVisible;
    if (this.facialHair) {
      // The beard for this face shape (and the soft shadow round its edge), else the oval one.
      const f = this.facialHair.meshes.some((m) => m.name === `Beard_${face}`) ? face : "oval";
      for (const m of this.facialHair.meshes) m.visible = this.baseVisible && (m.name === `Beard_${f}` || m.name === `BeardShadow_${f}`);
    }
  }

  /** Starts the looping idle. `t` offsets it so a row of avatars doesn't breathe in sync. */
  playIdle(t = 0) {
    this.undoLife();
    const clip = this.clips.find((c) => c.name === "idle");
    if (!clip) return;
    this.idle = this.mixer.clipAction(clip);
    this.idle.play();
    this.mixer.setTime(t);
  }

  /** One-shot celebration with a natural IK cheer and big open-mouth grin, then back to idle. */
  cheer() {
    if (this.reactionClips === undefined) {
      const { rest, parents } = this.restSkeleton();
      this.reactionClips = buildReactionClips(rest, parents);
    }
    const clip = this.reactionClips?.cheer ?? this.clips.find((c) => c.name === "cheer");
    if (!clip) return;
    this.startOneShot(this.mixer.clipAction(this.vary(clip)), 0.18);
    this.reaction = { t: 0, dur: clip.duration, kind: "cheer" };
  }

  /**
   * Plays a move from the player's loadout: "cheer" (the base clip),
   * "fist_pump" (the win reaction, without the result face) or a dance from
   * dances.ts. Unknown ids — a move added server-side that this build has no
   * animation for — fall back to the cheer rather than doing nothing.
   */
  /** Solves a move's clip now (shared across rigs) without playing it. */
  warmMove(id: string) {
    if (!isDanceId(id)) return;
    const { rest, parents } = this.restSkeleton();
    buildDanceClip(id, rest, parents);
  }

  playMove(id: string, loop = false) {
    this.undoLife();
    if (id === "fist_pump") return this.react("win");
    if (!isDanceId(id)) return this.cheer();
    let built = this.danceClips.get(id);
    if (built === undefined) {
      const { rest, parents } = this.restSkeleton();
      built = buildDanceClip(id, rest, parents);
      this.danceClips.set(id, built);
    }
    if (!built) return this.cheer();
    if (loop || LOOPING.has(id)) {
      const a = this.mixer.clipAction(built.clip);
      if (this.current === a && a.isRunning()) return;
      const prev = this.current;
      // Straight into the pose, no blend: the character appears already in the loop.
      if (prev && prev !== a) this.halt(prev);
      if (this.idle) this.halt(this.idle);
      this.clearFade(a);
      a.reset();
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.setEffectiveWeight(1);
      a.play();
      this.current = a;
      this.reaction = { t: 0.3, dur: Infinity, kind: "dance", face: built.face, loop: true };
      return;
    }
    this.startOneShot(this.mixer.clipAction(this.vary(built.clip)), 0.25);
    this.reaction = { t: 0, dur: built.clip.duration, kind: "dance", face: built.face };
  }

  /** Rest pose as local positions and parents by bone name (what the clip builders solve against). */
  private restSkeleton() {
    const rest = new Map<string, THREE.Vector3>();
    const parents = new Map<string, string | null>();
    for (const [name, b] of this.bones) {
      rest.set(name, this.rest.get(b)!.p.clone());
      parents.set(name, b.parent && this.bones.has(b.parent.name) ? b.parent.name : null);
    }
    return { rest, parents };
  }

  /** One retimable copy per clip, so its action is reused rather than piling up in the mixer. */
  private varied = new Map<THREE.AnimationClip, THREE.AnimationClip>();

  /**
   * Retimes a one-shot so no two plays are identical: each bone runs a touch
   * ahead or behind the others, drifting faster then slower through the move
   * (hands and fingers loosest, the hips steadiest). Start and end frames are
   * untouched so it still eases in from and out to the idle.
   */
  private vary(clip: THREE.AnimationClip) {
    let out = this.varied.get(clip);
    if (!out) this.varied.set(clip, (out = clip.clone()));
    const dur = clip.duration;
    // One retime per limb, not per bone: every joint of an arm (shoulder to fingertips) stays in
    // step, so the IK-solved arm keeps its shape and the hand follows the path it was built on
    // instead of drawing loops. The body (hips, spine, legs) shares one so the feet stay planted.
    const group = (bone: string) =>
      /^Left(Shoulder|Arm|ForeArm|Hand)/.test(bone) ? "armL" : /^Right(Shoulder|Arm|ForeArm|Hand)/.test(bone) ? "armR" : /^(Neck|Head)$/.test(bone) ? "head" : "body";
    const warps = new Map<string, (t: number) => number>();
    const warpFor = (g: string) => {
      let w = warps.get(g);
      if (w) return w;
      const A = g === "body" ? 0.025 : g === "head" ? 0.05 : 0.04;
      const P = 1.6 + Math.random() * 1.4;
      const f = Math.random() * Math.PI * 2;
      // A slow drift ahead / behind (never fast enough to run time backwards), zero at both ends.
      w = (t) => t + Math.sin((Math.PI * t) / dur) * A * Math.sin((Math.PI * 2 * t) / P + f);
      warps.set(g, w);
      return w;
    };
    clip.tracks.forEach((src, i) => {
      const w = warpFor(group(src.name.split(".")[0]!));
      const times = out!.tracks[i]!.times;
      for (let j = 0; j < src.times.length; j++) times[j] = Math.min(dur, Math.max(0, w(src.times[j]!)));
    });
    return out;
  }


  /** Live weight blends (see fade): eased, unlike AnimationAction.fadeIn/fadeOut's linear ramps. */
  private fades: Array<{ a: THREE.AnimationAction; from: number; to: number; t: number; dur: number }> = [];

  /**
   * Blends an action's weight to `to` over `dur` seconds along a smoothstep, so a move eases in
   * over the idle and back out with no jolt where the blend starts or ends. At 0 it stops.
   */
  private fade(a: THREE.AnimationAction, to: number, dur: number) {
    this.clearFade(a);
    this.fades.push({ a, from: a.getEffectiveWeight(), to, t: 0, dur });
  }

  private clearFade(a: THREE.AnimationAction) {
    this.fades = this.fades.filter((f) => f.a !== a);
  }

  /** Stops an action at once (no blend). */
  private halt(a: THREE.AnimationAction) {
    this.clearFade(a);
    a.stop();
  }

  private stepFades(dt: number) {
    for (const f of [...this.fades]) {
      f.t += dt;
      const x = Math.min(1, f.t / f.dur);
      f.a.setEffectiveWeight(f.from + (f.to - f.from) * x * x * (3 - 2 * x));
      if (x >= 1) {
        this.clearFade(f.a);
        if (f.to === 0) f.a.stop();
      }
    }
  }

  /** Back into the looping idle from wherever it is, eased in. */
  private resumeIdle() {
    const idle = this.idle;
    if (!idle) return;
    if (!idle.isRunning()) {
      idle.reset();
      idle.setEffectiveWeight(0);
      idle.play();
    }
    this.fade(idle, 1, BLEND);
  }

  /** Cross-fades a one-shot in over the idle (and over whatever one-shot was already playing). */
  private startOneShot(a: THREE.AnimationAction, fade: number) {
    this.undoLife();
    const prev = this.current;
    const blend = Math.max(fade, BLEND);
    if (prev && prev !== a) this.fade(prev, 0, blend);
    this.clearFade(a);
    a.reset();
    // Each play runs a little quicker or slower overall.
    a.timeScale = 0.9 + Math.random() * 0.2;
    a.setLoop(THREE.LoopOnce, 1);
    // Hold the last frame while it blends back into the idle, instead of dropping to the bind pose.
    a.clampWhenFinished = true;
    a.setEffectiveWeight(0);
    a.play();
    this.fade(a, 1, blend);
    if (this.idle) this.fade(this.idle, 0, blend);
    this.current = a;
    this.playOnce(a);
  }

  /**
   * Reacts to a settled bet: a hop and fist pumps with a big grin for a win;
   * a slump, hands to the face and tears for a loss. Back to idle after.
   */
  react(kind: ReactionKind) {
    if (this.reactionClips === undefined) {
      const { rest, parents } = this.restSkeleton();
      this.reactionClips = buildReactionClips(rest, parents);
    }
    const clip = this.reactionClips?.[kind];
    if (!clip) return kind === "win" ? this.cheer() : undefined;
    // A new result interrupts whatever is playing; the idle keeps running underneath.
    this.startOneShot(this.mixer.clipAction(this.vary(clip)), 0.2);
    this.reaction = { t: 0, dur: clip.duration, kind };
  }

  /** Cuts a playing move or reaction short and eases back into the idle. */
  stopMove() {
    this.undoLife();
    const a = this.current;
    if (!a) return;
    this.current = null;
    this.reaction = null;
    this.fade(a, 0, BLEND);
    this.resumeIdle();
  }

  private playOnce(a: THREE.AnimationAction) {
    const done = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== a) return;
      this.mixer.removeEventListener("finished", done as never);
      // Interrupted by a newer one-shot: that one owns the idle now.
      if (this.current !== a) return;
      this.current = null;
      this.fade(a, 0, BLEND);
      this.resumeIdle();
    };
    this.mixer.addEventListener("finished", done as never);
  }

  /**
   * Holds a face blendshape at a weight (0…1) over the automatic blinking and
   * smiling — e.g. for an editor preview. Null releases it.
   */
  setExpression(name: Expression, weight: number | null) {
    if (weight === null) delete this.faceOverride[name];
    else this.faceOverride[name] = Math.max(0, Math.min(1, weight));
    this.applyFace();
  }

  /** Hides the body/head/hair (item icons show the garment alone). */
  setBaseVisible(v: boolean) {
    this.baseVisible = v;
    this.updateVisibility();
  }

  /** Back to the bind pose, animations stopped, resting face. */
  restPose() {
    this.life.applied = false;
    this.fades = [];
    this.mixer.stopAllAction();
    for (const [b, r] of this.rest) {
      b.position.copy(r.p);
      b.quaternion.copy(r.q);
    }
    this.reaction = null;
    this.current = null;
    this.updateTears(-1, 0);
    this.face = { ...NEUTRAL };
    this.applyFace();
  }

  /** World-space bounds of the bound garments, as currently posed. */
  garmentBounds() {
    const box = new THREE.Box3();
    this.root.updateMatrixWorld(true);
    for (const g of this.garments.values()) {
      for (const o of g.meshes) {
        o.traverse((m) => {
          const mesh = m as THREE.Mesh;
          if (!mesh.isMesh || !mesh.visible) return;
          let b: THREE.Box3;
          if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
            // Skinned (and possibly quantized) geometry is only meaningful through its bones.
            const sm = mesh as THREE.SkinnedMesh;
            sm.computeBoundingBox();
            b = sm.boundingBox!.clone();
          } else {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            b = mesh.geometry.boundingBox!.clone();
          }
          box.union(b.applyMatrix4(mesh.matrixWorld));
        });
      }
    }
    return box;
  }

  /** Poses at a fixed time of a clip (for still portraits), with the face to match. */
  pose(name: string, t: number) {
    if (name === "cheer" && this.reactionClips === undefined) {
      const { rest, parents } = this.restSkeleton();
      this.reactionClips = buildReactionClips(rest, parents);
    }
    const clip = (name === "cheer" ? this.reactionClips?.cheer : undefined) ?? this.clips.find((c) => c.name === name);
    this.restPose();
    if (clip) {
      this.mixer.clipAction(clip).play();
      this.mixer.setTime(t);
      if (name === "cheer") this.reaction = { t, dur: clip.duration, kind: "cheer" };
      this.updateFace(0);
    }
  }

  /** Blinks every few seconds (now and then twice, or on gaze shifts), and grins through a cheer. */
  private updateFace(dt: number) {
    const b = this.blink;
    let lid = 0;
    if (b.t < 0) {
      b.next -= dt;
      if (b.next <= 0) b.t = 0;
    }
    if (b.t >= 0) {
      b.t += dt;
      const CLOSE = 0.075, HOLD = 0.045, OPEN = 0.14;
      const u = b.t;
      const raw = u < CLOSE ? u / CLOSE : u < CLOSE + HOLD ? 1 : Math.max(0, 1 - (u - CLOSE - HOLD) / OPEN);
      lid = raw * raw * (3 - 2 * raw);
      if (u >= CLOSE + HOLD + OPEN) {
        const again = !b.double && Math.random() < 0.18;
        b.double = again;
        b.t = -1;
        b.next = again ? 0.12 : 2 + Math.random() * 4;
      }
    }
    let grin = 0;
    let jaw = 0;
    let sad = 0;
    if (this.reaction) {
      const r = this.reaction;
      // Face timing follows the clip's (varied) playback speed.
      r.t += dt * (this.current?.timeScale ?? 1);
      const u = r.t / r.dur;
      const ease = (x: number, a: number, c: number) => {
        const k = Math.min(1, Math.max(0, (x - a) / (c - a)));
        return k * k * (3 - 2 * k);
      };
      const env = r.loop ? Math.min(1, r.t / 0.3) : ease(u, 0.03, 0.2) * (1 - ease(u, 0.8, 1));
      if (r.kind === "loss") {
        sad = env;
        jaw = env * (0.26 + 0.14 * Math.max(0, Math.sin(r.t * Math.PI * 2 * 2.2)));
      } else if (r.kind === "dance" && r.face === "cold") {
        // Teeth chattering, brows pinched.
        sad = env * 0.45;
        jaw = env * (0.16 + 0.14 * Math.max(0, Math.sin(r.t * Math.PI * 2 * 7)));
      } else if (r.kind === "dance") {
        // Grin: big happy toothy smile; smile: warm parted-lip smile; cool: subtle smirk, mouth shut.
        grin = env * (r.face === "grin" ? 0.95 : r.face === "smile" ? 0.82 : 0.2);
        jaw =
          r.face === "grin" ? env * (0.36 + 0.08 * Math.sin(r.t * 8))
          : r.face === "smile" ? env * (0.20 + 0.05 * Math.sin(r.t * 7))
          : 0;
      } else {
        grin = env * 0.95;
        jaw = env * (0.48 + 0.08 * Math.sin(r.t * 12));
      }
      this.updateTears(r.kind === "loss" ? r.t : -1, env);
      if (u >= 1) {
        this.reaction = null;
        this.updateTears(-1, 0);
      }
    }
    // Sad: eyes squeezed half shut, the resting smile gone.
    lid = Math.max(lid, 0.62 * sad);
    const smile = NEUTRAL.mouthSmileLeft * (1 - sad);
    this.face.eyeBlinkLeft = lid;
    this.face.eyeBlinkRight = lid;
    this.face.mouthSmileLeft = smile + (1 - smile) * grin;
    this.face.mouthSmileRight = smile + (1 - smile) * grin;
    this.face.jawOpen = jaw;
    this.applyFace();
  }

  /** Tears running down both cheeks during a loss reaction (`t` < 0 hides them). */
  private updateTears(t: number, strength: number) {
    const head = this.bones.get("Head");
    if (!head) return;
    if (t < 0) {
      for (const m of this.tears) m.visible = false;
      return;
    }
    if (!this.tears.length) {
      const geo = new THREE.SphereGeometry(0.0042, 10, 8);
      geo.scale(1, 1.5, 0.8);
      const mat = new THREE.MeshPhysicalMaterial({ color: "#bfe6ff", roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85, transmission: 0 });
      // Two drops per eye, half a cycle apart. Positions are in the Head bone's frame.
      const headRest = this.rest.get(head)!.p;
      void headRest;
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.userData.side = i % 2 ? -1 : 1;
        m.userData.phase = i < 2 ? 0 : 0.5;
        m.renderOrder = 2;
        head.add(m);
        this.tears.push(m);
      }
    }
    // Head bone origin is at the top of the neck (1.535 m); the lower lid's outer corner is ~0.1 m above.
    for (const m of this.tears) {
      const cycle = ((t - 0.9) / 1.1 + m.userData.phase) % 1;
      const on = t > 0.9 && strength > 0.2;
      m.visible = on;
      if (!on) continue;
      const k = Math.max(0, cycle);
      const sx = m.userData.side as number;
      m.position.set(sx * (0.047 + 0.006 * k), 0.093 - 0.05 * k, 0.112 + 0.006 * Math.sin(k * Math.PI) - 0.01 * k);
      const sc = (0.6 + 0.6 * Math.min(1, k * 4)) * (1 - Math.max(0, k - 0.85) / 0.15);
      m.scale.setScalar(Math.max(0.01, sc));
    }
  }

  /** Seconds until the idle character next drifts into a waiting fidget. */
  private fidgetIn = 6 + Math.random() * 8;
  private lastFidget = -1;

  /** While nothing else plays, now and then roll the shoulders, check a watch, or rest with the hands on the hips. */
  private updateFidget(dt: number) {
    if (this.current || !this.idle?.isRunning()) {
      this.fidgetIn = Math.max(this.fidgetIn, 5 + Math.random() * 5);
      return;
    }
    this.fidgetIn -= dt;
    if (this.fidgetIn > 0) return;
    let i = Math.floor(Math.random() * IDLE_FIDGETS.length);
    if (i === this.lastFidget) i = (i + 1) % IDLE_FIDGETS.length;
    this.lastFidget = i;
    this.fidgetIn = 9 + Math.random() * 10;
    this.playMove(IDLE_FIDGETS[i]!);
  }

  update(dt: number) {
    // Always restore mixer-only bone states before any action starts or stops, so Three.js
    // PropertyMixer.saveOriginalState() never snapshots procedural life offsets onto the bones.
    this.undoLife();
    this.stepFades(Math.min(dt, 0.1));
    this.updateFidget(dt);
    this.mixer.update(dt);
    this.updateFace(dt);
    this.applyLife(dt);
  }

  /** Puts back the bones as the mixer left them, so the life layer never accumulates. */
  private undoLife() {
    const L = this.life;
    if (!L.applied) return;
    for (const [b, q] of L.base) b.quaternion.copy(q);
    L.applied = false;
  }

  /**
   * Small, continuous movement layered over the idle clip so a standing
   * character never reads as frozen: breathing through the chest and
   * shoulders, subtle upper-body posture drift, loose arm sway, and the
   * occasional glance around — keeping Hips and legs planted so the feet
   * stay grounded on the floor. Damped right down while a reaction plays.
   */
  private applyLife(dt: number) {
    const L = this.life;
    // Tempo drifts slowly between ~0.8x and ~1.2x so the idle sway never ticks like a metronome.
    L.rate += (L.rateTo - L.rate) * (1 - Math.exp(-0.6 * dt));
    if (Math.abs(L.rateTo - L.rate) < 0.02) L.rateTo = 0.8 + Math.random() * 0.4;
    L.t += dt * L.rate;
    L.amp += ((this.reaction ? 0.2 : 1) - L.amp) * (1 - Math.exp(-4 * dt));

    const look = L.look;
    look.next -= dt;
    if (look.next <= 0) {
      const glance = Math.random() < 0.35;
      look.toYaw = glance ? (Math.random() * 2 - 1) * 0.32 : (Math.random() * 2 - 1) * 0.1;
      look.toPitch = (Math.random() * 2 - 1) * 0.06 + (glance ? 0.02 : 0);
      look.next = glance ? 1.2 + Math.random() * 1.2 : 2.5 + Math.random() * 3.5;
    }
    const k = 1 - Math.exp(-2.8 * dt);
    look.yaw += (look.toYaw - look.yaw) * k;
    look.pitch += (look.toPitch - look.pitch) * k;

    const a = L.amp;
    const t = L.t;
    const TAU = Math.PI * 2;
    const breath = Math.sin((t * TAU) / 4.4);
    const drift = Math.sin((t * TAU) / 9.5);
    const sway = Math.sin((t * TAU) / 6.1);
    const sway2 = Math.sin((t * TAU) / 5.3 + 1.7);
    // Weight shift: the upper body settles over one foot, then the other.
    const shift = Math.sin((t * TAU) / 12.7 + 0.6);
    // Fingers: a soft resting curl that slowly flexes and relaxes, each hand on its own cycle.
    const fl = (p: number, f: number) => 0.5 + 0.5 * Math.sin((t * TAU) / f + p);

    const touched: Array<[string, number, number, number]> = [
      // bone, x (pitch), y (yaw), z (roll) in radians; rest axes are world axes.
      // Upper body only — Hips and legs remain planted so the feet never float or slide.
      ["Spine", 0.012 * breath, 0.022 * drift, 0.012 * drift + 0.022 * shift],
      ["Spine1", -0.018 * breath, 0.016 * drift, -0.006 * drift - 0.012 * shift],
      ["Spine2", -0.022 * breath, 0.03 * sway, -0.006 * drift - 0.008 * shift],
      ["Neck", 0.4 * look.pitch, 0.4 * look.yaw, 0.01 * drift],
      ["Head", 0.6 * look.pitch - 0.01 * breath, 0.6 * look.yaw, 0.02 * sway2],
      ["LeftShoulder", 0, 0, 0.022 * breath],
      ["RightShoulder", 0, 0, -0.022 * breath],
      ["LeftArm", 0.045 * sway, 0, 0.026 * (0.5 + 0.5 * sway2)],
      ["RightArm", -0.045 * sway2, 0, -0.026 * (0.5 + 0.5 * sway)],
      ["LeftForeArm", -0.07 * (0.5 + 0.5 * sway), 0, 0],
      ["RightForeArm", -0.07 * (0.5 + 0.5 * sway2), 0, 0],
      ["LeftForeArmRoll", 0, 0.025 * drift, 0],
      ["RightForeArmRoll", 0, -0.025 * drift, 0],
      ["LeftHand", 0.024 * sway2, 0.018 * drift, -0.022 * (0.5 + 0.5 * sway)],
      ["RightHand", 0.024 * sway, -0.018 * drift, 0.022 * (0.5 + 0.5 * sway2)],
    ];
    // Fingers keep the exact same relaxed resting shape all the time; subtle idle micro-motion fades out during dances/reactions.
    const fm = Math.max(0, (a - 0.2) / 0.8);
    const fingers: Array<[string, number, number, number]> = [
      ["LeftHandIndex1", 0, 0, -(0.08 + 0.028 * fm * fl(0.0, 5.8))],
      ["LeftHandIndex2", 0, 0, -(0.12 + 0.032 * fm * fl(0.0, 5.8))],
      ["LeftHandIndex3", 0, 0, -(0.08 + 0.024 * fm * fl(0.0, 5.8))],
      ["LeftHandMiddle1", 0, 0, -(0.10 + 0.030 * fm * fl(0.35, 5.8))],
      ["LeftHandMiddle2", 0, 0, -(0.15 + 0.035 * fm * fl(0.35, 5.8))],
      ["LeftHandMiddle3", 0, 0, -(0.10 + 0.026 * fm * fl(0.35, 5.8))],
      ["LeftHandRing1", 0, 0, -(0.13 + 0.032 * fm * fl(0.7, 5.8))],
      ["LeftHandRing2", 0, 0, -(0.18 + 0.036 * fm * fl(0.7, 5.8))],
      ["LeftHandRing3", 0, 0, -(0.12 + 0.028 * fm * fl(0.7, 5.8))],
      ["LeftHandPinky1", 0, 0, -(0.16 + 0.034 * fm * fl(1.05, 5.8))],
      ["LeftHandPinky2", 0, 0, -(0.20 + 0.038 * fm * fl(1.05, 5.8))],
      ["LeftHandPinky3", 0, 0, -(0.14 + 0.028 * fm * fl(1.05, 5.8))],
      ["LeftHandThumb1", 0.06 + 0.018 * fm * fl(1.3, 7.2), 0.04 + 0.015 * fm * fl(1.3, 7.2), 0.04 + 0.015 * fm * fl(1.3, 7.2)],
      ["LeftHandThumb2", 0.08 + 0.020 * fm * fl(1.3, 7.2), 0, 0.02 + 0.010 * fm * fl(1.3, 7.2)],
      ["LeftHandThumb3", 0.06 + 0.016 * fm * fl(1.3, 7.2), 0, 0],
      ["RightHandIndex1", 0, 0, 0.08 + 0.028 * fm * fl(2.1, 6.5)],
      ["RightHandIndex2", 0, 0, 0.12 + 0.032 * fm * fl(2.1, 6.5)],
      ["RightHandIndex3", 0, 0, 0.08 + 0.024 * fm * fl(2.1, 6.5)],
      ["RightHandMiddle1", 0, 0, 0.10 + 0.030 * fm * fl(2.45, 6.5)],
      ["RightHandMiddle2", 0, 0, 0.15 + 0.035 * fm * fl(2.45, 6.5)],
      ["RightHandMiddle3", 0, 0, 0.10 + 0.026 * fm * fl(2.45, 6.5)],
      ["RightHandRing1", 0, 0, 0.13 + 0.032 * fm * fl(2.8, 6.5)],
      ["RightHandRing2", 0, 0, 0.18 + 0.036 * fm * fl(2.8, 6.5)],
      ["RightHandRing3", 0, 0, 0.12 + 0.028 * fm * fl(2.8, 6.5)],
      ["RightHandPinky1", 0, 0, 0.16 + 0.034 * fm * fl(3.15, 6.5)],
      ["RightHandPinky2", 0, 0, 0.20 + 0.038 * fm * fl(3.15, 6.5)],
      ["RightHandPinky3", 0, 0, 0.14 + 0.028 * fm * fl(3.15, 6.5)],
      ["RightHandThumb1", 0.06 + 0.018 * fm * fl(3.4, 8.1), -(0.04 + 0.015 * fm * fl(3.4, 8.1)), -(0.04 + 0.015 * fm * fl(3.4, 8.1))],
      ["RightHandThumb2", 0.08 + 0.020 * fm * fl(3.4, 8.1), 0, -(0.02 + 0.010 * fm * fl(3.4, 8.1))],
      ["RightHandThumb3", 0.06 + 0.016 * fm * fl(3.4, 8.1), 0, 0],
    ];
    // Clips set absolute rotations, so the feminine arms' turn-out (already in the rest pose) goes back on while one plays.
    const animating = !!(this.idle?.isRunning() || this.current?.isRunning());
    for (const [name, x, y, z] of touched) {
      const b = this.bones.get(name);
      if (!b) continue;
      let q = L.base.get(b);
      if (!q) L.base.set(b, (q = new THREE.Quaternion()));
      q.copy(b.quaternion);
      _lifeEuler.set(x * a, y * a, z * a);
      b.quaternion.multiply(_lifeQuat.setFromEuler(_lifeEuler));
      const turn = animating ? this.splay.get(b) : undefined;
      if (turn) b.quaternion.multiply(turn);
    }
    // Fade out procedural resting fingers whenever a dance, reaction, or idle fidget is driving the hands.
    let moveW = this.current?.isRunning() ? this.current.getEffectiveWeight() : 0;
    for (const f of this.fades) {
      if (f.a !== this.idle && f.a !== this.current && f.a.isRunning()) {
        moveW = Math.max(moveW, f.a.getEffectiveWeight());
      }
    }
    const fingerLifeW = Math.max(0, 1 - moveW);
    if (fingerLifeW > 0.001) {
      for (const [name, x, y, z] of fingers) {
        const b = this.bones.get(name);
        if (!b) continue;
        let q = L.base.get(b);
        if (!q) L.base.set(b, (q = new THREE.Quaternion()));
        q.copy(b.quaternion);
        _lifeEuler.set(x * fingerLifeW, y * fingerLifeW, z * fingerLifeW);
        b.quaternion.multiply(_lifeQuat.setFromEuler(_lifeEuler));
      }
    }
    L.applied = true;
  }

  dispose() {
    this.cancelPrewarm?.();
    this.fades = [];
    this.mixer.stopAllAction();
    for (const m of this.tears) {
      m.removeFromParent();
      (m.material as THREE.Material).dispose();
      m.geometry.dispose();
    }
    this.tears = [];
    for (const slot of [...this.garments.keys()]) this.dropGarment(slot);
    this.bindPart(this.hair, null);
    this.bindPart(this.facialHair, null);
    this.bindTattoos({});
    for (const m of [...this.mats.values(), ...this.strandMats.values()]) m.dispose();
    for (const [mesh, soft] of this.absSoft) {
      mesh.geometry = soft.geo;
      soft.softGeo.dispose();
    }
    this.absSoft.clear();
    this.root.removeFromParent();
  }
}

/**
 * Fits the camera's depth range to what it looks at. Cloth layers sit a few
 * millimetres apart; with the near plane at 5 cm, a 16-bit depth buffer (common
 * on Android, and in software GL) resolves only ~6 mm at 4 m, so the waistband
 * under a tee flickered through it. Near at a third of the viewing distance
 * keeps that under 0.2 mm.
 */
export function fitDepthRange(camera: THREE.PerspectiveCamera, target: THREE.Vector3 | [number, number, number]) {
  const t = Array.isArray(target) ? new THREE.Vector3(...target) : target;
  const d = camera.position.distanceTo(t);
  const near = Math.max(0.05, d * 0.35);
  const far = d + 6;
  if (Math.abs(camera.near - near) > 1e-4 || Math.abs(camera.far - far) > 1e-3) {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }
}

/** Soft radial contact shadow under the feet (cheap: one textured quad, no shadow maps). */
export function contactShadow() {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x - n / 2 + 0.5) / (n / 2), ((y - n / 2 + 0.5) / (n / 2)) * 1.0);
      const a = Math.max(0, 1 - r);
      data[(y * n + x) * 4 + 3] = Math.round(255 * Math.pow(a, 1.6) * 0.9);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.62),
    new THREE.MeshBasicMaterial({ map: tex, color: "#000000", transparent: true, depthWrite: false, opacity: 0.6 })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.002;
  m.renderOrder = -1;
  return m;
}

const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture | null>();

/** A soft studio reflection map, made once per renderer. Null where the GPU can't build it. */
function studioEnvironment(gl: THREE.WebGLRenderer | undefined): THREE.Texture | null {
  if (!gl) return null;
  if (envCache.has(gl)) return envCache.get(gl)!;
  let tex: THREE.Texture | null = null;
  try {
    if (gl.capabilities.isWebGL2) {
      const pmrem = new THREE.PMREMGenerator(gl);
      const room = new RoomEnvironment();
      tex = pmrem.fromScene(room, 0.04).texture;
      room.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
      pmrem.dispose();
    }
  } catch (e) {
    console.warn("[avatar] no environment map on this GPU; lights only", e);
    tex = null;
  }
  envCache.set(gl, tex);
  return tex;
}

/**
 * Studio lighting shared by the live stage and the portrait studio: a warm
 * key, a cool fill, two rims (brand amber and a cool edge) to pull the
 * silhouette off the background, a soft sky/ground bounce, and a studio
 * reflection map so glossy eyes, metal and plastic have something to reflect.
 */
export function addStudioLights(scene: THREE.Scene | THREE.Object3D, gl?: THREE.WebGLRenderer, { shadows = false } = {}) {
  if (gl) {
    // Khronos PBR Neutral preserves vibrant Blender/glTF albedos without ACES hue desaturation.
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1.08;
  }
  const g = new THREE.Group();
  // Crisp studio lighting with richer key-to-fill contrast so colors and sculpted forms pop like Blender.
  g.add(new THREE.HemisphereLight("#f8fbff", "#4a4448", 0.65));
  const key = new THREE.DirectionalLight("#fff8f2", 2.25);
  key.position.set(1.9, 2.25, 4.1);
  if (shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const c = key.shadow.camera;
    c.left = -0.8;
    c.right = 0.8;
    c.top = 1.1;
    c.bottom = -1.1;
    c.near = 1;
    c.far = 9;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 4;
    key.target.position.set(0, 0.9, 0);
    g.add(key.target);
  }
  const fill = new THREE.DirectionalLight("#dbe8ff", 0.70);
  fill.position.set(-2.5, 1.55, 3.8);
  const rim = new THREE.DirectionalLight("#ffd28a", 1.15);
  rim.position.set(-2.8, 2.3, -2.8);
  const rim2 = new THREE.DirectionalLight("#b8dcff", 0.95);
  rim2.position.set(2.8, 1.9, -3.0);
  g.add(key, fill, rim, rim2);
  scene.add(g);
  const env = studioEnvironment(gl);
  const s = scene as THREE.Scene;
  if (env && s.isScene) {
    s.environment = env;
    s.environmentIntensity = 0.38;
  }
  return g;
}
