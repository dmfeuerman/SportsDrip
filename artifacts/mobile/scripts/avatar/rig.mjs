/**
 * House Money avatar rig — `sd_rig_v3`.
 *
 * The single contract every avatar asset is authored against. The base
 * character and every garment carry this exact skeleton (same bone names, same
 * rest pose), which is what lets a garment authored once deform with any
 * avatar, whatever its height or build.
 *
 * v3 is the stylised game proportion: about 6.3 heads tall, a larger head on a
 * short, strong neck, broad shoulders tapering to a narrow waist, and arms
 * relaxed ~20° off the body. Bone names and hierarchy are unchanged from v2,
 * so code that addresses bones by name keeps working.
 *
 * Conventions
 *  - metres, +Y up, character faces +Z, character's left is +X
 *  - every bone's rest rotation is identity (world-aligned), so a bone's local
 *    offset is simply the difference of rest positions
 *  - bone names contain no "." (three's PropertyBinding splits on it)
 */

export const RIG_ID = "sd_rig_v3";

/**
 * [name, parent, world rest position] — parents always precede children.
 * Names follow Mixamo's humanoid convention (without the "mixamorig:" prefix),
 * so Mixamo-named clips and garments bind by name; a "mixamorig:" or
 * "mixamorig" prefix on incoming bone or track names is stripped at load.
 */
export const BONES = [
  ["Hips", null, [0, 0.94, 0]],
  ["Spine", "Hips", [0, 1.04, 0]],
  ["Spine1", "Spine", [0, 1.14, 0]],
  ["Spine2", "Spine1", [0, 1.26, 0]],
  ["Neck", "Spine2", [0, 1.445, -0.012]],
  ["Head", "Neck", [0, 1.535, -0.008]],
  ["LeftShoulder", "Spine2", [0.055, 1.425, -0.012]],
  ["LeftArm", "LeftShoulder", [0.188, 1.404, -0.012]],
  ["LeftForeArm", "LeftArm", [0.284, 1.134, -0.024]],
  ["LeftHand", "LeftForeArm", [0.354, 0.891, 0.012]],
  ["RightShoulder", "Spine2", [-0.055, 1.425, -0.012]],
  ["RightArm", "RightShoulder", [-0.188, 1.404, -0.012]],
  ["RightForeArm", "RightArm", [-0.284, 1.134, -0.024]],
  ["RightHand", "RightForeArm", [-0.354, 0.891, 0.012]],
  ["LeftUpLeg", "Hips", [0.092, 0.905, 0]],
  ["LeftLeg", "LeftUpLeg", [0.106, 0.5, 0.014]],
  ["LeftFoot", "LeftLeg", [0.114, 0.088, -0.012]],
  ["LeftToeBase", "LeftFoot", [0.118, 0.024, 0.112]],
  ["RightUpLeg", "Hips", [-0.092, 0.905, 0]],
  ["RightLeg", "RightUpLeg", [-0.106, 0.5, 0.014]],
  ["RightFoot", "RightLeg", [-0.114, 0.088, -0.012]],
  ["RightToeBase", "RightFoot", [-0.118, 0.024, 0.112]],
];

/**
 * Extended fluidity bones carried by the base avatar (`sd_base_v3.glb`) for
 * expressive hands (pointing, fists, open claps, relaxed curl) and smooth
 * forearm pronation/supination during dances and reactions.
 *
 * Kept separate from `BONES` so existing garments remain 100% compatible with
 * the 22-bone core contract while the base character and runtime dances gain
 * full wrist/finger articulation. All rest rotations are identity (world-aligned).
 */
export const EXTRA_BONES = [
  ["LeftForeArmRoll", "LeftForeArm", [0.319, 1.0125, -0.006]],
  ["LeftHandThumb1", "LeftHand", [0.362, 0.858, 0.044]],
  ["LeftHandThumb2", "LeftHandThumb1", [0.366, 0.832, 0.052]],
  ["LeftHandThumb3", "LeftHandThumb2", [0.358, 0.808, 0.064]],
  ["LeftHandIndex1", "LeftHand", [0.380, 0.806, 0.038]],
  ["LeftHandIndex2", "LeftHandIndex1", [0.388, 0.778, 0.040]],
  ["LeftHandIndex3", "LeftHandIndex2", [0.394, 0.752, 0.038]],
  ["LeftHandMiddle1", "LeftHand", [0.382, 0.804, 0.016]],
  ["LeftHandMiddle2", "LeftHandMiddle1", [0.392, 0.774, 0.016]],
  ["LeftHandMiddle3", "LeftHandMiddle2", [0.398, 0.746, 0.014]],
  ["LeftHandRing1", "LeftHand", [0.376, 0.808, -0.004]],
  ["LeftHandRing2", "LeftHandRing1", [0.386, 0.782, -0.006]],
  ["LeftHandRing3", "LeftHandRing2", [0.392, 0.754, -0.008]],
  ["LeftHandPinky1", "LeftHand", [0.366, 0.812, -0.024]],
  ["LeftHandPinky2", "LeftHandPinky1", [0.376, 0.790, -0.028]],
  ["LeftHandPinky3", "LeftHandPinky2", [0.382, 0.770, -0.030]],
  ["RightForeArmRoll", "RightForeArm", [-0.319, 1.0125, -0.006]],
  ["RightHandThumb1", "RightHand", [-0.362, 0.858, 0.044]],
  ["RightHandThumb2", "RightHandThumb1", [-0.366, 0.832, 0.052]],
  ["RightHandThumb3", "RightHandThumb2", [-0.358, 0.808, 0.064]],
  ["RightHandIndex1", "RightHand", [-0.380, 0.806, 0.038]],
  ["RightHandIndex2", "RightHandIndex1", [-0.388, 0.778, 0.040]],
  ["RightHandIndex3", "RightHandIndex2", [-0.394, 0.752, 0.038]],
  ["RightHandMiddle1", "RightHand", [-0.382, 0.804, 0.016]],
  ["RightHandMiddle2", "RightHandMiddle1", [-0.392, 0.774, 0.016]],
  ["RightHandMiddle3", "RightHandMiddle2", [-0.398, 0.746, 0.014]],
  ["RightHandRing1", "RightHand", [-0.376, 0.808, -0.004]],
  ["RightHandRing2", "RightHandRing1", [-0.386, 0.782, -0.006]],
  ["RightHandRing3", "RightHandRing2", [-0.392, 0.754, -0.008]],
  ["RightHandPinky1", "RightHand", [-0.366, 0.812, -0.024]],
  ["RightHandPinky2", "RightHandPinky1", [-0.376, 0.790, -0.028]],
  ["RightHandPinky3", "RightHandPinky2", [-0.382, 0.770, -0.030]],
];

export const ALL_BONES = [...BONES, ...EXTRA_BONES];

/** Bone name for a side ("L" / "R") and a Mixamo part ("Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase", "Shoulder"). */
export const sideBone = (part, side) => `${side === "L" ? "Left" : "Right"}${part}`;

export const BONE_NAMES = BONES.map((b) => b[0]);
export const ALL_BONE_NAMES = ALL_BONES.map((b) => b[0]);
export const REST = Object.fromEntries(ALL_BONES.map(([n, , p]) => [n, p]));

/**
 * Attachment sockets: named points on a bone that rigid wearables hang from.
 * They live in the base GLB as empty nodes under their bone (rest rotation
 * identity, like the bones), so an accessory's attachment transform is
 * relative to a fixed, meaningful point instead of an arbitrary joint.
 *
 *  - HeadTop : on the scalp at the crown — hats, helmets, crowns, headphones
 *  - Face    : between the eyes at the bridge of the nose — eyewear
 *  - Neck    : base of the neck, front — chains, necklaces
 *  - Wrist_L / Wrist_R : centre of the wrist, a little up the forearm — watches, bands
 */
function WRIST(side) {
  // 90% of the way from elbow to wrist joint, on the forearm's axis.
  const E = BONES.find((b) => b[0] === sideBone("ForeArm", side))[2];
  const W = BONES.find((b) => b[0] === sideBone("Hand", side))[2];
  return E.map((v, i) => +(v + (W[i] - v) * 0.9).toFixed(4));
}
export const SOCKETS = {
  HeadTop: { bone: "Head", position: [0, 1.776, 0.004] },
  Face: { bone: "Head", position: [0, 1.64, 0.121] },
  Neck: { bone: "Spine2", position: [0, 1.43, 0.035] },
  Wrist_L: { bone: "LeftForeArm", position: WRIST("L") },
  Wrist_R: { bone: "RightForeArm", position: WRIST("R") },
};

/**
 * Distance from the skin to each garment layer's surface, so stacked layers
 * never touch. Every overlay on a garment (bands, cuffs, prints, pockets,
 * zips) sits at least `trim` over the cloth beneath it — more than the mesh
 * decimation can move either surface. Tops hang `waist` further out over the
 * waist (y < 1.06 m), clear of the bottoms' waistband and belt.
 */
export const LAYER_OFFSET = {
  base: 0.004,
  bottom: 0.006,
  top: 0.015,
  outer: 0.028,
  shoes: 0.012,
  trim: 0.0035,
  waist: 0.006,
};

/**
 * Head cranium — shared by every face shape (face shapes only change the
 * face below the cheekbones), so hair, hats and eyewear fit all of them.
 */
export const HEAD = { center: [0, 1.648, 0.004], radii: [0.099, 0.127, 0.115] };

export const FACE_SHAPES = ["oval", "round", "square", "heart"];
export const EYE_SHAPES = ["round", "almond", "sleepy"];
export const EYEBROWS = ["soft", "arched", "bold", "none"];
export const HAIR_STYLES = ["buzz", "short_crop", "fade", "curls", "afro", "braids", "long", "ponytail", "bald"];
export const FACIAL_HAIR = ["none", "stubble", "goatee", "mustache", "beard", "long"];
/** How head items treat hair (fit.mjs defines the volumes); every hairstyle ships a variant per mode. */
export const HAIR_MODES = ["capped", "covered", "helmet", "banded"];

/**
 * Body regions. The base body ships as one mesh per region (Body_<region>);
 * a garment lists the regions it fully covers (`hides`) and the runtime
 * stops drawing them, so skin can never show through or clip into cloth.
 */
export const BODY_REGIONS = ["neck", "shoulders", "chest", "abdomen", "waist", "hips", "upperArms", "elbows", "forearms", "hands", "thighs", "knees", "shins", "ankles", "feet"];

export const NOSE_SHAPES = ["button", "straight", "broad"];
export const MOUTH_SHAPES = ["neutral", "full", "wide"];
/** Face expression blendshapes (ARKit names) every head, lid and lash mesh carries. */
export const EXPRESSIONS = ["eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight", "jawOpen"];
/** Body shape blendshapes on the body, the head's neck and every skinned garment: build, plus the feminine frame. */
export const BUILD_MORPHS = ["buildSlim", "buildBroad", "frameFem"];
