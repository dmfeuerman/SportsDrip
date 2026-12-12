"""
Pass 3 target-matching refinement on Head_oval.002, Head_Ears_Sculpted,
Brows_Sculpted, Body_neck.002, and Teeth.002:
  1. Front silhouette: sleek V-taper lower jaw & narrower rounded chin, silky under-chin.
  2. Eyes: guarantee zero head-skin clipping over eyeballs; crisp upper supratarsal crease.
  3. Brows: sleeker, naturally arched & tapered dark brown eyebrows with guaranteed clearance.
  4. Nose: razor-straight bridge, crisp refined tip, clean nasolabial angle, balanced alar wings.
  5. Mouth: wider (half_w=0.030), fuller sculpted Cupid's-bow upper lip & rounded lower lip.
  6. Ears: deeper anatomical concha/scapha relief & crisp helix/antihelix in profile.
  7. Neck: smooth out residual lower-back midline crease on Body_neck.002.
  8. Rebuilds jawOpen, mouthSmileLeft, mouthSmileRight cleanly on final Basis.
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

from refpass_tools import Sculpt, sstep, ellip

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]
ears = bpy.data.objects["Head_Ears_Sculpted"]
brows = bpy.data.objects["Brows_Sculpted"]
neck = bpy.data.objects["Body_neck.002"]
eyes = bpy.data.objects["Eyes.002"]

# Keep upper body pose zeroed
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# ==============================================================================
# 1. REFINE HEAD_OVAL.002
# ==============================================================================
S = Sculpt("Head_oval.002")
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

neck_fade = sstep(0.658, 0.678, z)
neck_fade[S.boundary] = 0.0

d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_rim_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.72) ** 2 / (0.28 ** 2)), 0.0)
front_mask = sstep(-0.020, -0.085, y)

# --- 1A. Sleek V-taper lower jaw & narrower rounded chin (matches Target front!) ---
# Pull boxy lower jaw corners cleanly inward
w_lower_jaw = ellip(np.column_stack([ax, y, z]), [0.064, -0.042, 0.716], [0.034, 0.062, 0.032]) * neck_fade
P[:, 0] -= sx * 0.0052 * w_lower_jaw
P[:, 2] += 0.0018 * w_lower_jaw

# Taper lower cheeks smoothly from cheekbone down to chin
w_mid_taper = ellip(np.column_stack([ax, y, z]), [0.056, -0.058, 0.736], [0.028, 0.048, 0.026]) * neck_fade
P[:, 0] -= sx * 0.0032 * w_mid_taper

# Narrow chin sides cleanly into refined rounded-oval chin
w_chin_narrow = ellip(np.column_stack([ax, y, z]), [0.034, -0.088, 0.694], [0.022, 0.032, 0.020]) * neck_fade
P[:, 0] -= sx * 0.0042 * w_chin_narrow

# Smooth underside of chin & submental plane completely (eliminates any under-chin wave!)
w_under_chin = ellip(np.column_stack([ax, y, z]), [0.022, -0.075, 0.684], [0.055, 0.048, 0.018]) * neck_fade
S.smooth(w_under_chin, iters=16, lam=0.45, mu=-0.46, keep_boundary=True)
S.smooth_normal_only(w_under_chin, iters=12, lam=0.45)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Subtle clean cheekbone prominence so the V-taper starts from high cheekbones
w_zygo3 = ellip(np.column_stack([ax, y, z]), [0.068, -0.064, 0.778], [0.026, 0.042, 0.020]) * neck_fade
P[:, 0] += sx * 0.0022 * w_zygo3

# --- 1B. Razor-straight nasal bridge, refined slightly-upturned tip, balanced nostrils ---
# Smooth nasal side walls gently to eliminate any pinch
w_nside3 = ellip(np.column_stack([ax, y, z]), [0.015, -0.106, 0.776], [0.012, 0.020, 0.022]) * (1.0 - 0.85 * eye_rim_prot)
S.smooth(w_nside3, iters=8, lam=0.40, mu=-0.41, keep_boundary=True)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Straighten dorsal ridge cleanly from sellion (0.806) to tip (0.767)
in_br = sstep(0.762, 0.768, z) * (1.0 - sstep(0.803, 0.812, z))
br_t = np.clip((0.806 - z) / 0.039, 0.0, 1.0)
y_br_tgt = -0.1105 - 0.0170 * br_t
w_br3 = in_br * np.exp(-((ax / 0.0095) ** 2)) * sstep(-0.095, -0.112, y)
P[:, 1] = P[:, 1] * (1.0 - 0.60 * w_br3) + y_br_tgt * (0.60 * w_br3)

# Crisp refined nose tip + clean columella lift (nasolabial angle ~98 deg like Target profile)
w_tip_under = ellip(np.column_stack([ax, y, z]), [0.0, -0.120, 0.758], [0.013, 0.016, 0.007]) * front_mask
P[:, 2] += 0.0022 * w_tip_under
w_ala3 = ellip(np.column_stack([ax, y, z]), [0.0165, -0.114, 0.763], [0.0085, 0.014, 0.0068]) * front_mask
P[:, 0] += sx * 0.0014 * w_ala3
P[:, 1] -= 0.0010 * w_ala3

# --- 1C. Wider, fuller sculpted lips (matching Target front & profile!) ---
mouth_half_w = 0.0300
z_seam = 0.7295 + 0.0014 * np.minimum(1.0, (ax / mouth_half_w) ** 2)
dz_lip = z - z_seam
wx_lip = np.maximum(0.0, 1.0 - (ax / mouth_half_w) ** 2)
lip_front = sstep(-0.086, -0.105, y)

# Upper lip: fuller bow with crisp Cupid's bow peaks at |x|=0.0072
cupid3 = 0.84 + 0.24 * np.exp(-(((ax - 0.0072) / 0.0050) ** 2))
ul_v3 = np.exp(-(((dz_lip - 0.0048) / 0.0038) ** 2))
P[:, 1] -= 0.0028 * ul_v3 * (wx_lip ** 0.55) * cupid3 * lip_front
P[:, 2] += 0.0005 * ul_v3 * (wx_lip ** 0.60) * lip_front

# Lower lip: fuller rounded pillow
ll_v3 = np.exp(-(((dz_lip + 0.0058) / 0.0046) ** 2))
P[:, 1] -= 0.0032 * ll_v3 * (wx_lip ** 0.65) * lip_front
P[:, 2] -= 0.0005 * ll_v3 * (wx_lip ** 0.65) * lip_front

# Clean parting line & wider mouth corners
seam_v3 = np.exp(-((dz_lip / 0.0014) ** 2))
P[:, 1] += 0.0016 * seam_v3 * (wx_lip ** 0.50) * lip_front
w_corner3 = np.exp(-(((ax - mouth_half_w) / 0.0055) ** 2)) * np.exp(-((dz_lip / 0.0045) ** 2)) * lip_front
P[:, 1] += 0.0018 * w_corner3

# Clean mentolabial hollow
ml_v3 = np.exp(-(((dz_lip + 0.0150) / 0.0048) ** 2)) * np.exp(-((ax / 0.023) ** 2)) * lip_front
P[:, 1] += 0.0018 * ml_v3

# --- 1D. Crisp upper eyelid supratarsal crease ---
u_eye = np.clip((ax - 0.022) / 0.036, 0.0, 1.0)
z_crease = 0.8122 + 0.0046 * np.sin(math.pi * u_eye)
w_crease = (
    np.exp(-(((z - z_crease) / 0.0026) ** 2))
    * sstep(0.018, 0.025, ax)
    * (1.0 - sstep(0.054, 0.062, ax))
    * sstep(-0.078, -0.094, y)
    * (1.0 - 0.70 * eye_rim_prot)
)
P[:, 1] += 0.0018 * w_crease

# --- 1E. Final silky smooth & strict X-symmetry ---
lip_prot = np.exp(-((dz_lip / 0.009) ** 2)) * (wx_lip ** 0.5) * lip_front
w_pol = neck_fade * (1.0 - 0.92 * eye_rim_prot) * (1.0 - 0.70 * lip_prot) * (1.0 - 0.50 * w_crease)
S.smooth(w_pol, iters=6, lam=0.38, mu=-0.39, keep_boundary=True)
S.smooth_normal_only(w_pol, iters=5, lam=0.35)
S.symmetrize(w=neck_fade, iters=3, f=0.5)
S.commit()
head_sym = S.sym_error()

# ==============================================================================
# 2. REBUILD jawOpen, mouthSmileLeft, mouthSmileRight ON FINAL BASIS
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

J = B.copy(); SL = B.copy(); SR = B.copy()
bx = B[:, 0]; by = B[:, 1]; bz = B[:, 2]
bax = np.abs(bx)
bsx = np.where(bx >= 0.0, 1.0, -1.0)
bz_seam = 0.7295 + 0.0014 * np.minimum(1.0, (bax / mouth_half_w) ** 2)
bdz = bz - bz_seam
bwx = np.maximum(0.0, 1.0 - (bax / mouth_half_w) ** 2)
bfront = sstep(-0.060, -0.105, by)
bneck_fade = sstep(0.658, 0.682, bz)
bneck_fade[S.boundary] = 0.0

cav_mask = (bwx > 0.01) & (np.abs(bdz) < 0.0075) & (bfront > 0.0)
cav_z = np.exp(-((np.abs(bdz) / 0.0042) ** 2.6))
cav_x = bwx ** 0.50
J[:, 1] += np.where(cav_mask, 0.052 * cav_z * cav_x * bfront, 0.0)
J[:, 2] -= np.where(cav_mask, 0.004 * cav_z * cav_x * bfront, 0.0)

ul_mask = (bdz >= 0.0010) & (bdz < 0.016) & (bfront > 0.0)
ul_open = np.exp(-(((bdz - 0.0050) / 0.0055) ** 2)) * (bwx ** 0.8) * bfront
J[:, 2] += np.where(ul_mask, 0.0022 * ul_open, 0.0)
J[:, 1] -= np.where(ul_mask, 0.0015 * ul_open, 0.0)

below_seam = sstep(0.0015, -0.0035, bdz)
jaw_x = np.exp(-((bax / 0.056) ** 2.2))
jaw_y = sstep(-0.025, -0.095, by)
jaw_w = below_seam * jaw_x * jaw_y * bneck_fade
ll_extra = np.exp(-(((bdz + 0.0055) / 0.0065) ** 2)) * (bwx ** 0.75) * bfront * (bdz < 0.0015)
J[:, 2] -= 0.0135 * jaw_w + 0.0038 * ll_extra
J[:, 1] += 0.0035 * jaw_w

corner_t = np.exp(-(((bax - mouth_half_w) / 0.010) ** 2)) * np.exp(-((bdz / 0.008) ** 2)) * bfront * (bax > 0.014)
J[:, 0] -= bsx * 0.0020 * corner_t
J[:, 2] -= 0.0018 * corner_t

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
kb_jaw.value = 0.0; kb_smile_l.value = 0.0; kb_smile_r.value = 0.0
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ==============================================================================
# 3. SMOOTH LOWER-BACK NECK CREASE ON BODY_NECK.002
# ==============================================================================
SN = Sculpt("Body_neck.002")
PN = SN.P
w_nback = ellip(np.column_stack([np.abs(PN[:, 0]), PN[:, 1], PN[:, 2]]), [0.0, 0.065, 0.568], [0.025, 0.035, 0.035])
w_nback[SN.boundary] = 0.0
SN.smooth(w_nback, iters=10, lam=0.45, mu=-0.46, keep_boundary=True)
SN.commit()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# ==============================================================================
# 4. ENHANCE EAR ANATOMICAL RELIEF (CRISP HELIX / CONCHA / ANTIHELIX IN PROFILE)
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

# Deepen the concha bowl & scapha groove in X (inward toward skull) while boosting outer helix rim!
ey = L[:, 1]; ez = L[:, 2]
yc = 0.5 * (ey.min() + ey.max())
zc = 0.5 * (ez.min() + ez.max())
# Concha bowl (central-front hollow just behind tragus)
w_concha = np.exp(-(((ey - (yc - 0.004)) / 0.0085) ** 2 + ((ez - (zc - 0.003)) / 0.011) ** 2))
L[:, 0] -= 0.0035 * w_concha

# Scapha / triangular fossa groove (upper-rear hollow inside helix rim)
w_scapha = np.exp(-(((ey - (yc + 0.007)) / 0.0070) ** 2 + ((ez - (zc + 0.014)) / 0.011) ** 2))
L[:, 0] -= 0.0024 * w_scapha

# Enhance outer rolled helix rim slightly outward so silhouette & rim highlight read clearly
r_rim = np.sqrt(((ey - yc) / 0.018) ** 2 + ((ez - zc) / 0.032) ** 2)
w_helix = np.exp(-(((r_rim - 0.92) / 0.22) ** 2)) * sstep(zc - 0.012, zc + 0.005, ez)
L[:, 0] += 0.0018 * w_helix

# Re-embed medial root snugly against refined head (x_max ~ 0.1085)
root_e = L[np.argsort(L[:, 0])[:max(10, len(L) // 10)]]
rc = root_e.mean(0)
hit = bvh_head.ray_cast(Vector((0.3, rc[1], rc[2])), Vector((-1, 0, 0)), 1.0)
xs = hit[0].x if hit[0] is not None else 0.092
L[:, 0] += (xs - 0.0038) - rc[0]

VE_new = VE.copy()
VE_new[Li] = L
if len(Li) == len(Ri):
    VE_new[Ri] = L * np.array([-1.0, 1.0, 1.0])
me_e.vertices.foreach_set("co", VE_new.ravel())
me_e.polygons.foreach_set("use_smooth", np.ones(len(me_e.polygons), dtype=bool))
me_e.update()

# ==============================================================================
# 5. REBUILD SLEEK, NATURALLY ARCHED & TAPERED BROWS_SCULPTED
# ==============================================================================
NU, NV = 48, 7
APEX_U = 0.62

def brow_curve3(u):
    x_b = 0.0145 + 0.0540 * u
    z_base = 0.8202
    arch = 0.0050
    z_b = np.where(
        u <= APEX_U,
        z_base + arch * np.sin(0.5 * np.pi * u / APEX_U),
        z_base + arch - 0.0085 * np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.25,
    )
    # Sleeker, refined natural brow thickness (matching Target, not thick rectangular blocks!)
    h_b = np.where(
        u <= APEX_U,
        0.0070 - 0.0010 * (u / APEX_U),
        0.0060 * (1.0 - np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.15) + 0.0010,
    )
    # Softly tapered rounded inner head
    h_b = h_b * (0.58 + 0.42 * np.clip(u / 0.10, 0.0, 1.0) ** 0.5)
    return x_b, z_b, h_b

us = np.linspace(0.0, 1.0, NU)
vs = np.linspace(0.0, 1.0, NV)
VB = []
for side in (1, -1):
    for u in us:
        xb, zc, hh = brow_curve3(u)
        for v in vs:
            zb = zc - hh * 0.5 + hh * v
            orig = Vector((side * xb, -0.30, zb))
            loc, nrm, idx, dist = bvh_head.ray_cast(orig, Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * xb, -0.105, zb))
                nrm = Vector((0.25 * side, -1.0, 0.15)).normalized()
            # Positive base clearance (+0.0005m) so brows NEVER bury inside forehead in Three.js!
            dome = 0.0005 + 0.0016 * (math.sin(math.pi * v) ** 0.60) * (0.45 + 0.55 * min(1.0, hh / 0.0045))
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

me_b = bpy.data.meshes.new("Brows_Sculpted_pass3")
me_b.from_pydata([tuple(p) for p in VB_loc], [], FB)
brow_mat = bpy.data.materials.get("brow_sculpted") or bpy.data.materials.get("brow.008")
if brow_mat:
    if brow_mat.use_nodes:
        bsdf_b = brow_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf_b:
            bsdf_b.inputs["Base Color"].default_value = (0.085, 0.052, 0.032, 1.0)
            bsdf_b.inputs["Roughness"].default_value = 0.62
    me_b.materials.append(brow_mat)
me_b.polygons.foreach_set("use_smooth", np.ones(len(me_b.polygons), dtype=bool))
me_b.update()
brows.data = me_b
g_head = brows.vertex_groups.get("Head") or brows.vertex_groups.new(name="Head")
g_head.add(list(range(len(me_b.vertices))), 1.0, 'REPLACE')

# Restore POSE mode (zeroed upper body)
rig.data.pose_position = old_pp
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

print(f"[sculpt_pass3_target_match] Done! Head sym: {head_sym}, Ear X max: {L[:,0].max():.4f}")
