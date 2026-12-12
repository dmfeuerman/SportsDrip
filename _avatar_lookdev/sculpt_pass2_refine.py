"""
Pass 2 surgical refinement on Head_oval.002, Head_Ears_Sculpted,
Brows_Sculpted, and Body_neck.002 to match the target gray-clay turnaround:
  1. Eliminates gonial-angle lump -> razor-smooth sweeping masculine jawline & tapered lower jaw.
  2. Smooths nasal side walls, refines & slightly lifts nasal tip, widens/cleans alar wings.
  3. Enhances fuller sculpted Cupid's-bow upper lip, rounded lower lip, philtrum & mentolabial crease.
  4. Deepens clean upper eyelid supratarsal crease & brow-socket shadow; makes brows fuller & slightly lower.
  5. Widens ear Y-depth ~10% for crisp anatomical profile while keeping tucked front/back silhouette.
  6. Fixes back-of-neck midline seam on Body_neck.002 so there is zero vertical slit.
  7. Rebuilds jawOpen, mouthSmileLeft, mouthSmileRight cleanly on the refined Basis.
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

# --- 1A. Wipe out the gonial-angle bump & make jawline razor-smooth ---
# Strong targeted smooth over the entire lower jaw / gonial / masseter / submental zone
w_jaw_smooth = ellip(np.column_stack([ax, y, z]), [0.058, -0.020, 0.715], [0.042, 0.072, 0.038]) * neck_fade
S.smooth(w_jaw_smooth, iters=18, lam=0.45, mu=-0.46, keep_boundary=True)
S.smooth_normal_only(w_jaw_smooth, iters=12, lam=0.45)

# Refresh refs
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Gently taper the lower jaw sides slightly inward so front silhouette matches target's sleek V-taper
w_jaw_taper = ellip(np.column_stack([ax, y, z]), [0.062, -0.032, 0.714], [0.030, 0.060, 0.028]) * neck_fade
P[:, 0] -= sx * 0.0032 * w_jaw_taper

# Subtle clean chin projection & crisp bottom contour
w_chin2 = ellip(np.column_stack([ax, y, z]), [0.0, -0.110, 0.694], [0.026, 0.030, 0.015]) * front_mask * neck_fade
P[:, 1] -= 0.0022 * w_chin2

# --- 1B. Smooth nasal side walls & refine nose tip + alar wings ---
# Smooth away any pinch along the sides of the nose
w_nose_side = ellip(np.column_stack([ax, y, z]), [0.016, -0.108, 0.778], [0.014, 0.022, 0.024]) * (1.0 - 0.85 * eye_rim_prot)
S.smooth(w_nose_side, iters=12, lam=0.42, mu=-0.43, keep_boundary=True)
S.smooth_normal_only(w_nose_side, iters=8, lam=0.40)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Lift & refine nose tip slightly (less droopy, cleaner stylized-realistic tip like target)
w_tip2 = ellip(np.column_stack([ax, y, z]), [0.0, -0.125, 0.761], [0.014, 0.020, 0.011]) * front_mask
P[:, 2] += 0.0026 * w_tip2
P[:, 1] += 0.0018 * w_tip2

# Broaden upper/mid nasal bridge slightly so it flows cleanly into brow without pinching
w_br_broad = ellip(np.column_stack([ax, y, z]), [0.008, -0.112, 0.790], [0.008, 0.018, 0.018]) * front_mask
P[:, 1] -= 0.0016 * w_br_broad

# Clean symmetrical alar wings slightly wider and fuller
w_ala2 = ellip(np.column_stack([ax, y, z]), [0.0155, -0.115, 0.762], [0.0080, 0.014, 0.0070]) * front_mask
P[:, 0] += sx * 0.0016 * w_ala2
P[:, 1] -= 0.0014 * w_ala2

# --- 1C. Fuller sculpted lips (Cupid's bow upper lip, pillowy lower lip, crisp mentolabial) ---
mouth_half_w = 0.0275
z_seam = 0.7295 + 0.0012 * np.minimum(1.0, (ax / mouth_half_w) ** 2)
dz_lip = z - z_seam
wx_lip = np.maximum(0.0, 1.0 - (ax / mouth_half_w) ** 2)
lip_front = sstep(-0.088, -0.106, y)

# Upper lip vermilion fullness + Cupid's bow
cupid2 = 0.84 + 0.24 * np.exp(-(((ax - 0.0068) / 0.0046) ** 2))
ul_v2 = np.exp(-(((dz_lip - 0.0048) / 0.0036) ** 2))
P[:, 1] -= 0.0030 * ul_v2 * (wx_lip ** 0.60) * cupid2 * lip_front
P[:, 2] += 0.0006 * ul_v2 * (wx_lip ** 0.65) * lip_front

# Lower lip fuller rounded pillow
ll_v2 = np.exp(-(((dz_lip + 0.0056) / 0.0044) ** 2))
P[:, 1] -= 0.0034 * ll_v2 * (wx_lip ** 0.70) * lip_front
P[:, 2] -= 0.0005 * ll_v2 * (wx_lip ** 0.70) * lip_front

# Crisp lip parting line
seam_v2 = np.exp(-((dz_lip / 0.0014) ** 2))
P[:, 1] += 0.0016 * seam_v2 * (wx_lip ** 0.55) * lip_front

# Clearer mentolabial crease
ml_v2 = np.exp(-(((dz_lip + 0.0148) / 0.0050) ** 2)) * np.exp(-((ax / 0.022) ** 2)) * lip_front
P[:, 1] += 0.0022 * ml_v2

# --- 1D. Crisp upper eyelid supratarsal crease & eye socket shadow ---
# Subtle concave crease right above upper eyelid (z ~ 0.8135, |x| ~ 0.024..0.056)
u_eye = np.clip((ax - 0.022) / 0.036, 0.0, 1.0)
z_crease = 0.8115 + 0.0045 * np.sin(math.pi * u_eye)
w_crease = (
    np.exp(-(((z - z_crease) / 0.0028) ** 2))
    * sstep(0.018, 0.025, ax)
    * (1.0 - sstep(0.054, 0.062, ax))
    * sstep(-0.078, -0.094, y)
    * (1.0 - 0.70 * eye_rim_prot)
)
P[:, 1] += 0.0024 * w_crease

# Subtle brow-bone projection right above crease so upper socket catches clean clay shadow
z_brow_bone = z_crease + 0.0085
w_bbone = (
    np.exp(-(((z - z_brow_bone) / 0.0055) ** 2))
    * sstep(0.010, 0.022, ax)
    * (1.0 - sstep(0.058, 0.072, ax))
    * sstep(-0.078, -0.096, y)
)
P[:, 1] -= 0.0018 * w_bbone

# --- 1E. Final silky smooth & strict X-symmetry ---
lip_prot = np.exp(-((dz_lip / 0.009) ** 2)) * (wx_lip ** 0.5) * lip_front
w_pol = neck_fade * (1.0 - 0.90 * eye_rim_prot) * (1.0 - 0.70 * lip_prot) * (1.0 - 0.50 * w_crease)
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
bz_seam = 0.7295 + 0.0012 * np.minimum(1.0, (bax / mouth_half_w) ** 2)
bdz = bz - bz_seam
bwx = np.maximum(0.0, 1.0 - (bax / mouth_half_w) ** 2)
bfront = sstep(-0.060, -0.105, by)
bneck_fade = sstep(0.658, 0.682, bz)
bneck_fade[S.boundary] = 0.0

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
# 3. FIX BACK-OF-NECK MIDLINE SLIT ON BODY_NECK.002
# ==============================================================================
SN = Sculpt("Body_neck.002")
PN = SN.P
# Any boundary vertex along the back midline (|x| < 0.003, y > 0.02) snap x -> 0 and average paired (y, z)
mid_back = np.where((np.abs(PN[:, 0]) < 0.003) & (PN[:, 1] > 0.02))[0]
if len(mid_back) > 0:
    PN[mid_back, 0] = 0.0
    # Pair overlapping split-seam verts by closest Z and average Y, Z so slit closes 100%
    for i in mid_back:
        dzs = np.abs(PN[mid_back, 2] - PN[i, 2])
        close = mid_back[dzs < 0.0025]
        if len(close) >= 2:
            avg_yz = PN[close, 1:3].mean(0)
            PN[close, 1] = avg_yz[0]
            PN[close, 2] = avg_yz[1]
SN.commit()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# ==============================================================================
# 4. REFINE EARS Y-DEPTH (+10%) & RE-EMBED SNUGLY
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

# Widen front-to-back Y depth by 10% around center Y for fuller anatomical profile
yc_e = 0.5 * (L[:, 1].min() + L[:, 1].max())
L[:, 1] = yc_e + (L[:, 1] - yc_e) * 1.10
# Slightly adjust Z to [0.750, 0.822]
k_z = (0.822 - 0.750) / max(1e-6, (L[:, 2].max() - L[:, 2].min()))
L[:, 2] = 0.750 + (L[:, 2] - L[:, 2].min()) * k_z

# Re-embed medial root snugly against refined head
root_e = L[np.argsort(L[:, 0])[:max(10, len(L) // 10)]]
rc = root_e.mean(0)
hit = bvh_head.ray_cast(Vector((0.3, rc[1], rc[2])), Vector((-1, 0, 0)), 1.0)
xs = hit[0].x if hit[0] is not None else 0.092
L[:, 0] += (xs - 0.0045) - rc[0]

VE_new = VE.copy()
VE_new[Li] = L
if len(Li) == len(Ri):
    VE_new[Ri] = L * np.array([-1.0, 1.0, 1.0])
me_e.vertices.foreach_set("co", VE_new.ravel())
me_e.polygons.foreach_set("use_smooth", np.ones(len(me_e.polygons), dtype=bool))
me_e.update()

# ==============================================================================
# 5. REBUILD FULLER, LOWER, CLEANLY TAPERED BROWS_SCULPTED
# ==============================================================================
NU, NV = 48, 7
APEX_U = 0.66

def brow_curve2(u):
    x_b = 0.0130 + 0.0545 * u
    z_base = 0.8198
    arch = 0.0038
    z_b = np.where(
        u <= APEX_U,
        z_base + arch * np.sin(0.5 * np.pi * u / APEX_U),
        z_base + arch - 0.0072 * np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.30,
    )
    h_b = np.where(
        u <= APEX_U,
        0.0104 - 0.0012 * (u / APEX_U),
        0.0092 * (1.0 - np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.20) + 0.0014,
    )
    h_b = h_b * (0.68 + 0.32 * np.clip(u / 0.08, 0.0, 1.0) ** 0.5)
    return x_b, z_b, h_b

us = np.linspace(0.0, 1.0, NU)
vs = np.linspace(0.0, 1.0, NV)
VB = []
for side in (1, -1):
    for u in us:
        xb, zc, hh = brow_curve2(u)
        for v in vs:
            zb = zc - hh * 0.5 + hh * v
            orig = Vector((side * xb, -0.30, zb))
            loc, nrm, idx, dist = bvh_head.ray_cast(orig, Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * xb, -0.105, zb))
                nrm = Vector((0.25 * side, -1.0, 0.15)).normalized()
            dome = -0.0002 + 0.0019 * (math.sin(math.pi * v) ** 0.52) * (0.45 + 0.55 * min(1.0, hh / 0.005))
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

me_b = bpy.data.meshes.new("Brows_Sculpted_pass2")
me_b.from_pydata([tuple(p) for p in VB_loc], [], FB)
brow_mat = bpy.data.materials.get("brow_sculpted") or bpy.data.materials.get("brow.008")
if brow_mat:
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

print(f"[sculpt_pass2_refine] Done! Head sym: {head_sym}")
