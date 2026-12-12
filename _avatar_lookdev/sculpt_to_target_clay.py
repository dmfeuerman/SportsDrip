"""
Master anatomical sculpt pass converting Head_oval.002, Head_Ears_Sculpted,
Brows_Sculpted, Body_neck.002, and Teeth.002 to match the target gray-clay
8-angle turnaround sculpt.

Runs in rest pose (zeroed Spine/Spine1/Spine2/Neck/Head) for exact bilateral
X-symmetry, preserves all neck seam boundary vertices (0.0 mm gap), and
rebuilds jawOpen / mouthSmileLeft / mouthSmileRight cleanly on the final head.
"""
import os
import sys
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
LOOKDEV = os.path.join(REPO, "_avatar_lookdev")
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, bump, ellip

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]
ears = bpy.data.objects["Head_Ears_Sculpted"]
brows = bpy.data.objects["Brows_Sculpted"]
neck = bpy.data.objects["Body_neck.002"]
teeth = bpy.data.objects["Teeth.002"]
lids = bpy.data.objects["Lids_almond.002"]

# 0. Zero upper body pose rotations for exact symmetry
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# ==============================================================================
# 1. SCULPT HEAD_OVAL.002 IN REST-POSE LOCAL SPACE
# ==============================================================================
S = Sculpt("Head_oval.002")
P_orig = S.P0.copy()
P = S.P

x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)

# Neck seam protection: lock z <= 0.658, fade smoothly up to 0.678
neck_fade = sstep(0.658, 0.678, z)
neck_fade[S.boundary] = 0.0

# Eye socket rim protection (keep eyelid opening snug around Lids_almond.002)
# Left eye center in rest pose: [0.0410, -0.0840, 0.8012]
d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_rim_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.72) ** 2 / (0.28 ** 2)), 0.0)

# Nose tip slight protection during initial heavy smooth so we don't collapse topology
nose_prot = np.where(y < -0.105, np.exp(-((ax / 0.018) ** 2 + ((z - 0.766) / 0.018) ** 2)), 0.0)

# --- 1A. Strong pre-smoothing to eliminate all bumps, creases, cheek/jaw/occiput lumps ---
w_pre = neck_fade * (1.0 - 0.92 * eye_rim_prot) * (1.0 - 0.30 * nose_prot)
S.smooth(w_pre, iters=18, lam=0.45, mu=-0.46, keep_boundary=True)
S.smooth_normal_only(w_pre, iters=10, lam=0.45)
S.relax_tangent(w_pre * 0.7, iters=4, lam=0.30)

# Enforce strict bilateral X-symmetry before anatomical sculpting
w_sym = neck_fade.copy()
S.symmetrize(w=w_sym, iters=3, f=0.5)

# Refresh coordinate aliases
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
neck_fade = sstep(0.658, 0.678, z)
neck_fade[S.boundary] = 0.0
d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_rim_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.72) ** 2 / (0.28 ** 2)), 0.0)
front_mask = sstep(-0.020, -0.085, y)

# --- 1B. CRANIUM, FOREHEAD & TEMPORAL PLANES ---
# Lower very top of cranium slightly & broaden upper parietal dome for balanced silhouette
w_crown = ellip(np.column_stack([ax, y, z]), [0.0, 0.015, 0.935], [0.075, 0.110, 0.045])
P[:, 2] -= 0.0030 * w_crown * neck_fade

w_parietal = ellip(np.column_stack([ax, y, z]), [0.082, 0.020, 0.878], [0.036, 0.085, 0.048])
P[:, 0] += sx * 0.0028 * w_parietal * neck_fade

# Bring upper forehead slightly forward for a clean, noble profile
w_forehead = ellip(np.column_stack([ax, y, z]), [0.0, -0.105, 0.862], [0.062, 0.055, 0.038])
P[:, 1] -= 0.0032 * w_forehead * front_mask * neck_fade

# Clean subtle temporal plane flattening (between brow tail and upper ear)
w_temple = ellip(np.column_stack([ax, y, z]), [0.084, -0.048, 0.842], [0.026, 0.042, 0.038])
P[:, 0] -= sx * 0.0026 * w_temple * neck_fade

# Subtle masculine brow ridge (glabella + superciliary arch)
w_brow_ridge = ellip(np.column_stack([ax, y, z]), [0.032, -0.105, 0.826], [0.046, 0.040, 0.014])
P[:, 1] -= 0.0034 * w_brow_ridge * front_mask * (1.0 - 0.8 * eye_rim_prot)

# Clean supraorbital recess directly under the brow ridge (defines upper eye socket)
w_supra_orbit = ellip(np.column_stack([ax, y, z]), [0.038, -0.098, 0.813], [0.026, 0.030, 0.009])
P[:, 1] += 0.0028 * w_supra_orbit * front_mask * (1.0 - 0.85 * eye_rim_prot)

# --- 1C. CHEEKBONES (ZYGOMATIC ARCH) & BUCCAL HOLLOW ---
# High, sculpted masculine cheekbone prominence curving back toward ear
w_zygo = ellip(np.column_stack([ax, y, z]), [0.066, -0.066, 0.778], [0.030, 0.048, 0.024])
P[:, 0] += sx * 0.0038 * w_zygo * neck_fade
P[:, 1] -= 0.0028 * w_zygo * front_mask * neck_fade

# Zygomatic arch extending toward tragus
w_arch = ellip(np.column_stack([ax, y, z]), [0.086, -0.022, 0.782], [0.024, 0.036, 0.018])
P[:, 0] += sx * 0.0022 * w_arch * neck_fade

# Clean buccal hollow below cheekbone (eliminates puffy cheeks, gives chiseled 3/4 & front plane)
w_buccal = ellip(np.column_stack([ax, y, z]), [0.056, -0.055, 0.742], [0.028, 0.045, 0.028])
P[:, 0] -= sx * 0.0046 * w_buccal * neck_fade
P[:, 1] += 0.0022 * w_buccal * front_mask * neck_fade

# Smooth out infraorbital (under-eye) hollow so lower lid blends cleanly into cheek
w_infra = ellip(np.column_stack([ax, y, z]), [0.036, -0.100, 0.784], [0.024, 0.026, 0.011])
P[:, 1] -= 0.0022 * w_infra * front_mask * (1.0 - 0.85 * eye_rim_prot)

# --- 1D. JAWLINE, GONIAL ANGLE, SUBMENTAL PLANE & CHIN ---
# Clean submental lift: eliminate double-chin / under-jaw sag in profile & 3/4!
# Target submental plane slopes cleanly from chin bottom (y=-0.102, z=0.684) back to neck (y=-0.030, z=0.694)
subm_region = ellip(np.column_stack([ax, y, z]), [0.030, -0.058, 0.684], [0.065, 0.055, 0.024])
# Stronger lift further back under jaw so chin stays distinct while under-jaw is taut
subm_back = sstep(-0.098, -0.042, y)
P[:, 2] += (0.0045 + 0.0045 * subm_back) * subm_region * neck_fade
P[:, 1] += 0.0030 * subm_region * subm_back * neck_fade

# Taper lower cheeks / jowls inward cleanly along mandibular line
w_jowl = ellip(np.column_stack([ax, y, z]), [0.054, -0.052, 0.706], [0.030, 0.042, 0.024])
P[:, 0] -= sx * 0.0042 * w_jowl * neck_fade
P[:, 2] += 0.0020 * w_jowl * neck_fade

# Define clean masculine gonial angle (jaw corner below ear)
w_gonion = ellip(np.column_stack([ax, y, z]), [0.068, 0.002, 0.716], [0.022, 0.028, 0.020])
P[:, 0] += sx * 0.0028 * w_gonion * neck_fade
P[:, 2] -= 0.0018 * w_gonion * neck_fade

# Crisp mandibular edge ridge sweeping from chin to gonial angle
t_jaw = np.clip((ax - 0.022) / 0.048, 0.0, 1.0)
z_mand = 0.688 + 0.026 * (t_jaw ** 1.15)
y_mand = -0.104 + 0.104 * (t_jaw ** 1.15)
d_mand = np.sqrt(((z - z_mand) / 0.011) ** 2 + ((y - y_mand) / 0.024) ** 2)
w_mand = np.exp(-(d_mand ** 2)) * sstep(0.014, 0.028, ax) * (1.0 - sstep(0.068, 0.082, ax)) * neck_fade
P[:, 0] += sx * 0.0024 * w_mand

# Strong, forward-aligned rounded masculine chin (aligned vertically with lower lip in profile!)
w_chin_fwd = ellip(np.column_stack([ax, y, z]), [0.0, -0.106, 0.696], [0.028, 0.034, 0.016])
P[:, 1] -= 0.0052 * w_chin_fwd * front_mask * neck_fade
P[:, 2] -= 0.0015 * w_chin_fwd * front_mask * neck_fade

# Narrow chin sides slightly for clean taper
w_chin_side = ellip(np.column_stack([ax, y, z]), [0.034, -0.090, 0.696], [0.020, 0.028, 0.018])
P[:, 0] -= sx * 0.0038 * w_chin_side * neck_fade

# --- 1E. NOSE (Clean straight bridge, refined rounded tip, symmetrical alar wings) ---
# Pull overly protruding bulbous nose tip gently back & slightly up
w_tip_refine = ellip(np.column_stack([ax, y, z]), [0.0, -0.128, 0.764], [0.016, 0.024, 0.014])
P[:, 1] += 0.0048 * w_tip_refine * front_mask
P[:, 2] += 0.0014 * w_tip_refine * front_mask

# Straighten & subtly define clean nasal bridge from sellion (0.806) to tip (0.768)
bridge_t = np.clip((0.806 - z) / 0.038, 0.0, 1.0)
in_bridge_z = sstep(0.760, 0.768, z) * (1.0 - sstep(0.804, 0.814, z))
w_bridge_x = np.exp(-((ax / 0.0085) ** 2))
# Target straight bridge Y from -0.111 at sellion to -0.1285 at tip
y_bridge_target = -0.1110 - 0.0175 * bridge_t
w_bridge = in_bridge_z * w_bridge_x * sstep(-0.095, -0.112, y)
P[:, 1] = P[:, 1] * (1.0 - 0.55 * w_bridge) + y_bridge_target * (0.55 * w_bridge)

# Clean symmetrical alar wings (nostrils)
w_ala = ellip(np.column_stack([ax, y, z]), [0.0145, -0.116, 0.761], [0.0075, 0.014, 0.0075])
P[:, 0] += sx * 0.0014 * w_ala * front_mask
P[:, 1] -= 0.0014 * w_ala * front_mask

# Crisp subtle alar crease separating nostril wing from cheek
w_alar_groove = ellip(np.column_stack([ax, y, z]), [0.0195, -0.110, 0.763], [0.0048, 0.012, 0.0075])
P[:, 1] += 0.0016 * w_alar_groove * front_mask

# Clean nostril underside recess
w_nostril_under = ellip(np.column_stack([ax, y, z]), [0.0085, -0.118, 0.7555], [0.0050, 0.009, 0.0040])
P[:, 2] += 0.0018 * w_nostril_under * front_mask

# --- 1F. MOUTH, LIPS, PHILTRUM & MENTOLABIAL CREASE ---
mouth_half_w = 0.0265
z_seam = 0.7295 + 0.0014 * np.minimum(1.0, (ax / mouth_half_w) ** 2)
dz_lip = z - z_seam
wx_lip = np.maximum(0.0, 1.0 - (ax / mouth_half_w) ** 2)
lip_front = sstep(-0.088, -0.105, y)

# Subtle philtrum dimple & columns
w_philtrum = np.exp(-((ax / 0.0042) ** 2)) * np.exp(-(((z - 0.744) / 0.0075) ** 2)) * lip_front
P[:, 1] += 0.0014 * w_philtrum
w_phil_col = np.exp(-(((ax - 0.0060) / 0.0032) ** 2)) * np.exp(-(((z - 0.743) / 0.0070) ** 2)) * lip_front
P[:, 1] -= 0.0009 * w_phil_col

# Crisp upper lip with Cupid's bow peaks at |x| = 0.0068 (slightly overhanging lower lip)
cupid = 0.85 + 0.22 * np.exp(-(((ax - 0.0068) / 0.0048) ** 2))
ul_v = np.exp(-(((dz_lip - 0.0046) / 0.0034) ** 2))
P[:, 1] -= 0.0044 * ul_v * (wx_lip ** 0.65) * cupid * lip_front

# Fuller rounded lower lip
ll_v = np.exp(-(((dz_lip + 0.0054) / 0.0042) ** 2))
P[:, 1] -= 0.0046 * ll_v * (wx_lip ** 0.72) * lip_front

# Crisp horizontal lip parting crease
seam_v = np.exp(-((dz_lip / 0.0015) ** 2))
P[:, 1] += 0.0028 * seam_v * (wx_lip ** 0.60) * lip_front

# Subtle mouth corner tuck (modiolus)
w_corner = np.exp(-(((ax - mouth_half_w) / 0.0055) ** 2)) * np.exp(-((dz_lip / 0.0048) ** 2)) * lip_front
P[:, 1] += 0.0020 * w_corner

# Clear mentolabial crease between lower lip and chin
ml_v = np.exp(-(((dz_lip + 0.0150) / 0.0052) ** 2)) * np.exp(-((ax / 0.022) ** 2)) * lip_front
P[:, 1] += 0.0032 * ml_v

# --- 1G. FINAL POLISHING SMOOTH + STRICT SYMMETRY ---
# Protect lips, nose tip, and eye rim from over-smoothing while making all broad planes silky
lip_prot = np.exp(-((dz_lip / 0.009) ** 2)) * (wx_lip ** 0.5) * lip_front
w_polish = neck_fade * (1.0 - 0.90 * eye_rim_prot) * (1.0 - 0.65 * lip_prot) * (1.0 - 0.45 * w_ala)
S.smooth(w_polish, iters=6, lam=0.40, mu=-0.41, keep_boundary=True)
S.smooth_normal_only(w_polish, iters=4, lam=0.35)
S.symmetrize(w=neck_fade, iters=3, f=0.5)

# Commit Basis & propagate delta to all shape keys
S.commit()
head_sym = S.sym_error()

# ==============================================================================
# 2. REBUILD CLEAN jawOpen + mouthSmileLeft/Right ON FINAL SCULPTED HEAD
# ==============================================================================
sk = head.data.shape_keys
basis = sk.key_blocks["Basis"]
kb_jaw = sk.key_blocks["jawOpen"]
kb_smile_l = sk.key_blocks["mouthSmileLeft"]
kb_smile_r = sk.key_blocks["mouthSmileRight"]

n_verts = len(basis.data)
B = np.zeros(n_verts * 3)
basis.data.foreach_get("co", B)
B = B.reshape(-1, 3)

J = B.copy()
SL = B.copy()
SR = B.copy()

bx = B[:, 0]; by = B[:, 1]; bz = B[:, 2]
bax = np.abs(bx)
bsx = np.where(bx >= 0.0, 1.0, -1.0)
bz_seam = 0.7295 + 0.0014 * np.minimum(1.0, (bax / mouth_half_w) ** 2)
bdz = bz - bz_seam
bwx = np.maximum(0.0, 1.0 - (bax / mouth_half_w) ** 2)
bfront = sstep(-0.060, -0.105, by)
bneck_fade = sstep(0.658, 0.682, bz)
bneck_fade[S.boundary] = 0.0

# jawOpen
cav_mask = (bwx > 0.01) & (np.abs(bdz) < 0.0085) & (bfront > 0.0)
cav_z = np.exp(-((np.abs(bdz) / 0.0046) ** 2.6))
cav_x = bwx ** 0.50
J[:, 1] += np.where(cav_mask, 0.056 * cav_z * cav_x * bfront, 0.0)
J[:, 2] -= np.where(cav_mask, 0.007 * cav_z * cav_x * bfront, 0.0)

ul_mask = (bdz >= 0.0010) & (bdz < 0.018) & (bfront > 0.0)
ul_open = np.exp(-(((bdz - 0.0055) / 0.0060) ** 2)) * (bwx ** 0.8) * bfront
J[:, 2] += np.where(ul_mask, 0.0030 * ul_open, 0.0)
J[:, 1] -= np.where(ul_mask, 0.0018 * ul_open, 0.0)

below_seam = sstep(0.0015, -0.0035, bdz)
jaw_x = np.exp(-((bax / 0.056) ** 2.2))
jaw_y = sstep(-0.025, -0.095, by)
jaw_w = below_seam * jaw_x * jaw_y * bneck_fade
ll_extra = np.exp(-(((bdz + 0.0065) / 0.0075) ** 2)) * (bwx ** 0.75) * bfront * (bdz < 0.0015)
J[:, 2] -= 0.021 * jaw_w + 0.0065 * ll_extra
J[:, 1] += 0.0045 * jaw_w

corner_t = np.exp(-(((bax - mouth_half_w) / 0.010) ** 2)) * np.exp(-((bdz / 0.009) ** 2)) * bfront * (bax > 0.014)
J[:, 0] -= bsx * 0.0018 * corner_t
J[:, 2] -= 0.0025 * corner_t

# mouthSmileLeft (+X) and mouthSmileRight (-X)
for side_sign, arr in ((1.0, SL), (-1.0, SR)):
    side_fade = sstep(-0.008, 0.010, bx * side_sign)
    corner_x = np.exp(-(((bax - mouth_half_w) / 0.016) ** 2))
    corner_z = np.exp(-((bdz / 0.013) ** 2))
    w_sm = side_fade * corner_x * corner_z * bfront
    arr[:, 0] += side_sign * 0.0065 * w_sm
    arr[:, 2] += 0.0075 * w_sm
    arr[:, 1] += 0.0048 * w_sm
    cheek_w = side_fade * np.exp(-(((bax - 0.038) / 0.018) ** 2)) * np.exp(-(((bz - 0.755) / 0.015) ** 2)) * bfront
    arr[:, 2] += 0.0024 * cheek_w
    arr[:, 1] -= 0.0018 * cheek_w

kb_jaw.data.foreach_set("co", J.ravel())
kb_smile_l.data.foreach_set("co", SL.ravel())
kb_smile_r.data.foreach_set("co", SR.ravel())
kb_jaw.value = 0.0
kb_smile_l.value = 0.0
kb_smile_r.value = 0.0
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ==============================================================================
# 3. SCULPT BODY_NECK.002 (Subtle SCM + Clavicle Definition, Locked Seams)
# ==============================================================================
SN = Sculpt("Body_neck.002")
PN = SN.P
nx = PN[:, 0]; ny = PN[:, 1]; nz = PN[:, 2]
nax = np.abs(nx)
nsx = np.where(nx >= 0.0, 1.0, -1.0)
# Protect both top seam (with Head_oval.002 at z~0.655) and bottom seam (with shoulders/chest)
neck_inner = sstep(0.525, 0.548, nz) * (1.0 - sstep(0.635, 0.652, nz))
neck_inner[SN.boundary] = 0.0

# Smooth any lumpiness on neck first
SN.smooth(neck_inner, iters=6, lam=0.40, mu=-0.42, keep_boundary=True)

# Subtle sternocleidomastoid (SCM) diagonal V-muscles from mastoid to sternal notch
t_scm = np.clip((nz - 0.562) / 0.088, 0.0, 1.0)
x_scm = 0.015 + 0.044 * t_scm
y_scm = -0.056 + 0.068 * t_scm
d_scm = np.sqrt(((nax - x_scm) / 0.011) ** 2 + ((ny - y_scm) / 0.014) ** 2)
w_scm = np.exp(-(d_scm ** 2)) * sstep(0.556, 0.572, nz) * (1.0 - sstep(0.632, 0.648, nz)) * neck_inner
SN.inflate(w_scm, 0.0028)

# Subtle suprasternal hollow at center throat base
w_notch = ellip(np.column_stack([nax, ny, nz]), [0.0, -0.058, 0.562], [0.016, 0.022, 0.014]) * neck_inner
PN[:, 1] += 0.0032 * w_notch

# Subtle clavicle ridges sweeping outward at neck/shoulder base
t_cl = np.clip((nax - 0.018) / 0.095, 0.0, 1.0)
z_cl = 0.555 + 0.016 * t_cl
y_cl = -0.060 + 0.028 * (t_cl ** 1.2)
d_cl = np.sqrt(((nz - z_cl) / 0.010) ** 2 + ((ny - y_cl) / 0.016) ** 2)
w_cl = np.exp(-(d_cl ** 2)) * sstep(0.012, 0.026, nax) * (1.0 - sstep(0.105, 0.125, nax)) * neck_inner
PN[:, 1] -= 0.0028 * w_cl
PN[:, 2] += 0.0010 * w_cl

SN.smooth(neck_inner * 0.5, iters=3, lam=0.35, mu=-0.36, keep_boundary=True)
SN.symmetrize(w=neck_inner, iters=2, f=0.5)
SN.commit()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# ==============================================================================
# 4. RESHAPE & TUCK HEAD_EARS_SCULPTED (Clean Silhouette, Tucked Lobe, Exact Sym)
# ==============================================================================
old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()

dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

me_e = ears.data
ne = len(me_e.vertices)
VE = np.zeros(ne * 3)
me_e.vertices.foreach_get("co", VE)
VE = VE.reshape(-1, 3)

Li = np.where(VE[:, 0] > 0)[0]
Ri = np.where(VE[:, 0] < 0)[0]
L = VE[Li].copy()

# Gentle Laplacian smooth on L ear to eliminate any lumpiness while keeping helix/antihelix/concha
bm_e = bmesh.new(); bm_e.from_mesh(me_e); bm_e.verts.ensure_lookup_table()
adj_e = [[] for _ in range(ne)]
for ed in bm_e.edges:
    a, b = ed.verts[0].index, ed.verts[1].index
    adj_e[a].append(b); adj_e[b].append(a)
bm_e.free()

for _ in range(4):
    VE_next = VE.copy()
    for i in Li:
        if adj_e[i]:
            avg = VE[adj_e[i]].mean(0)
            VE_next[i] = VE[i] + 0.25 * (avg - VE[i])
    VE = VE_next
L = VE[Li].copy()

# Align orientation to match target clay turnaround:
# Top aligned with brow (~0.824), lobe aligned with nose base (~0.752),
# tilted back ~15 deg, gentle outward lean ~10 deg (NOT 22 deg wing-flare!),
# and tucked closer in X (especially lower half/lobe!)
TILT_T = 15.0
LEAN_T = 10.0
TOP_Z, BOT_Z = 0.824, 0.752
YC = 0.017
EMBED = 0.0045

c = L.mean(0)
U, sv, Vt = np.linalg.svd(L - c)
ax_long = Vt[0] if Vt[0][2] > 0 else -Vt[0]
tilt = math.degrees(math.atan2(ax_long[1], ax_long[2]))
lean = math.degrees(math.atan2(ax_long[0], ax_long[2]))

def rot_x(a):
    a = math.radians(a)
    return np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])

def rot_y(a):
    a = math.radians(a)
    return np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])

R1 = rot_y(LEAN_T - lean) @ rot_x(tilt - TILT_T)
root_idx = np.argsort(L[:, 0])[:max(10, len(L) // 10)]
A = L[root_idx].mean(0)
L2 = (L - A) @ R1.T

# Scale height to [BOT_Z, TOP_Z]
k = (TOP_Z - BOT_Z) / (L2[:, 2].max() - L2[:, 2].min())
L2 *= k

# Compress lateral protrusion slightly (make ear sleeker, closer to skull like target)
x_min_e = L2[:, 0].min()
x_rel = L2[:, 0] - x_min_e
z_norm = (L2[:, 2] - L2[:, 2].min()) / max(1e-6, (L2[:, 2].max() - L2[:, 2].min()))
# Tuck lower lobe (z_norm < 0.35) inward more, upper helix gently tucked
tuck_scale = 0.72 + 0.14 * sstep(0.15, 0.75, z_norm)
L2[:, 0] = x_min_e + x_rel * tuck_scale

# Place Z and Y
L2[:, 2] += BOT_Z - L2[:, 2].min()
L2[:, 1] += YC - 0.5 * (L2[:, 1].min() + L2[:, 1].max())

# Anchor medial root EMBED inside sculpted head surface
root2 = L2[np.argsort(L2[:, 0])[:max(10, len(L2) // 10)]]
rc = root2.mean(0)
hit = bvh_head.ray_cast(Vector((0.3, rc[1], rc[2])), Vector((-1, 0, 0)), 1.0)
xs = hit[0].x if hit[0] is not None else 0.092
L2[:, 0] += (xs - EMBED) - rc[0]

# Mirror L2 cleanly onto R
VE_final = VE.copy()
VE_final[Li] = L2
if len(Li) == len(Ri):
    VE_final[Ri] = L2 * np.array([-1.0, 1.0, 1.0])
me_e.vertices.foreach_set("co", VE_final.ravel())
me_e.polygons.foreach_set("use_smooth", np.ones(len(me_e.polygons), dtype=bool))
me_e.update()

# ==============================================================================
# 5. REBUILD BROWS_SCULPTED ON NEW BROW RIDGE (Fuller, Masculine, Tapered)
# ==============================================================================
NU, NV = 48, 7
APEX_U = 0.65

def brow_curve(u):
    # Inner head closer to glabella (0.0135), outer tail at 0.0675
    x_b = 0.0135 + 0.0540 * u
    # Lower, sitting directly along the supraorbital ridge like target clay turnaround
    z_base = 0.8215
    arch = 0.0046
    z_b = np.where(
        u <= APEX_U,
        z_base + arch * np.sin(0.5 * np.pi * u / APEX_U),
        z_base + arch - 0.0080 * np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.35,
    )
    # Fuller inner/mid brow tapering cleanly at outer tail
    h_b = np.where(
        u <= APEX_U,
        0.0094 - 0.0014 * (u / APEX_U),
        0.0080 * (1.0 - np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.20) + 0.0012,
    )
    # Rounded inner head feather
    h_b = h_b * (0.62 + 0.38 * np.clip(u / 0.08, 0.0, 1.0) ** 0.5)
    return x_b, z_b, h_b

us = np.linspace(0.0, 1.0, NU)
vs = np.linspace(0.0, 1.0, NV)
VB = []
for side in (1, -1):
    for u in us:
        xb, zc, hh = brow_curve(u)
        for v in vs:
            zb = zc - hh * 0.5 + hh * v
            orig = Vector((side * xb, -0.30, zb))
            loc, nrm, idx, dist = bvh_head.ray_cast(orig, Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * xb, -0.105, zb))
                nrm = Vector((0.25 * side, -1.0, 0.15)).normalized()
            dome = -0.0002 + 0.0017 * (math.sin(math.pi * v) ** 0.55) * (0.40 + 0.60 * min(1.0, hh / 0.0045))
            p = loc + nrm.normalized() * dome
            VB.append(p[:])
VB = np.array(VB)

FB = []
per = NU * NV
for s_i in range(2):
    off = s_i * per
    for i in range(NU - 1):
        for j in range(NV - 1):
            q = [off + i * NV + j, off + (i + 1) * NV + j, off + (i + 1) * NV + j + 1, off + i * NV + j + 1]
            p = VB[q]
            nrm_f = np.cross(p[1] - p[0], p[2] - p[0])
            side_s = np.sign(p[:, 0].mean())
            out = np.array([0.35 * side_s, -1.0, 0.15])
            FB.append(q if np.dot(nrm_f, out) > 0 else q[::-1])

Mw_b = np.array(brows.matrix_world)
Mi_b = np.linalg.inv(Mw_b)
VB_loc = VB @ Mi_b[:3, :3].T + Mi_b[:3, 3]

me_b = bpy.data.meshes.new("Brows_Sculpted_target")
me_b.from_pydata([tuple(p) for p in VB_loc], [], FB)
brow_mat = bpy.data.materials.get("brow_sculpted") or bpy.data.materials.get("brow.008")
if brow_mat:
    if brow_mat.use_nodes:
        bsdf_b = brow_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf_b:
            bsdf_b.inputs["Base Color"].default_value = (0.040, 0.028, 0.020, 1.0)
            bsdf_b.inputs["Roughness"].default_value = 0.62
    me_b.materials.append(brow_mat)
me_b.polygons.foreach_set("use_smooth", np.ones(len(me_b.polygons), dtype=bool))
me_b.update()
brows.data = me_b
g_head = brows.vertex_groups.get("Head") or brows.vertex_groups.new(name="Head")
g_head.add(list(range(len(me_b.vertices))), 1.0, 'REPLACE')

# ==============================================================================
# 6. CENTER TEETH.002 SYMMETRICALLY BEHIND LIPS
# ==============================================================================
old_thv = teeth.hide_viewport
teeth.hide_viewport = False
bpy.context.view_layer.update()
mt = teeth.data
nt_v = len(mt.vertices)
VT = np.zeros(nt_v * 3)
mt.vertices.foreach_get("co", VT)
VT = VT.reshape(-1, 3)
Mw_t = np.array(teeth.matrix_world)
Mi_t = np.linalg.inv(Mw_t)
VT_w = VT @ Mw_t[:3, :3].T + Mw_t[:3, 3]
# Center X at 0.0, position Y inside mouth behind lips (-0.095..-0.077), Z at lip center (~0.728)
cx_t = 0.5 * (VT_w[:, 0].min() + VT_w[:, 0].max())
cz_t = 0.5 * (VT_w[:, 2].min() + VT_w[:, 2].max())
VT_w[:, 0] -= cx_t
VT_w[:, 2] += (0.728 - cz_t)
VT_new = VT_w @ Mi_t[:3, :3].T + Mi_t[:3, 3]
mt.vertices.foreach_set("co", VT_new.ravel())
mt.update()
teeth.hide_viewport = old_thv

# ==============================================================================
# 7. CLEAN UNIFORM SKIN MATERIAL (NO NORMAL MAP, NO BAKED VERTEX SHADOWS)
# ==============================================================================
for obj in (head, ears, neck):
    if obj and obj.type == 'MESH' and "Color" in obj.data.color_attributes:
        ca = obj.data.color_attributes["Color"]
        ca.data.foreach_set("color", np.ones(len(ca.data) * 4, dtype=np.float32))

skin = bpy.data.materials.get("skin.041")
if skin and skin.use_nodes:
    nt_s = skin.node_tree
    bsdf = nt_s.nodes.get("Principled BSDF")
    if bsdf:
        for link in list(nt_s.links):
            if link.to_node == bsdf and link.to_socket.name in ("Normal", "Base Color"):
                nt_s.links.remove(link)
        bsdf.inputs["Base Color"].default_value = (0.85, 0.59, 0.44, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.46
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.34

# Restore POSE mode (with zeroed upper body rotations)
rig.data.pose_position = old_pp
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

print(f"[sculpt_to_target_clay] Done! Head sym: {head_sym}, Ear X max: {L2[:,0].max():.4f}")
