"""
Targeted surgical refinement of:
  1. Brow line: smooth C2-continuous arched Brows_Sculpted (72x11, zero
     piecewise apex kink, rounded inner head, clean tapered tail) + smooth
     supraorbital brow-ridge & under-eye transition on Head_oval.002.
  2. Nose connection: eliminates alar-base dimples/pinches and mid-bridge dip,
     smoothing the nostril-to-cheek and columella-to-philtrum junctions.
  3. Jaw line & lips: eliminates mandibular bottom-edge waves, square jaw-corner
     step, cheek dent, and lip-edge micro-dimples; sculpts a clean, continuous
     masculine jawline tapering smoothly into the chin.
  4. Rebuilds jawOpen, mouthSmileLeft, mouthSmileRight cleanly on final Basis.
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
brows = bpy.data.objects["Brows_Sculpted"]

# Keep upper body pose zeroed
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# ==============================================================================
# 1. REFINE HEAD_OVAL.002: BROW RIDGE, NOSE CONNECTION, JAW LINE & LIPS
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
front = sstep(-0.020, -0.085, y)

# --- 1A. Smooth Supraorbital Brow Ridge & Under-Eye Blend ---
w_brow_zone = ellip(np.column_stack([ax, y, z]), [0.036, -0.098, 0.822], [0.046, 0.036, 0.018]) * (1.0 - 0.85 * eye_rim_prot)
S.smooth_normal_only(w_brow_zone, iters=6, lam=0.38)

w_undereye = ellip(np.column_stack([ax, y, z]), [0.038, -0.098, 0.785], [0.028, 0.028, 0.012]) * (1.0 - 0.88 * eye_rim_prot)
S.smooth_normal_only(w_undereye, iters=6, lam=0.38)

# --- 1B. Seamless Nose Connection & Straight Bridge ---
# Smooth out the tiny dimples/pinches around alar base & upper-lip/cheek junction
w_alar_junc = ellip(np.column_stack([ax, y, z]), [0.017, -0.111, 0.758], [0.013, 0.015, 0.010]) * front
S.relax_tangent(w_alar_junc, iters=8, lam=0.38)
S.smooth_normal_only(w_alar_junc, iters=10, lam=0.40)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
front = sstep(-0.090, -0.108, y)

# Fill the slight mid-bridge concave dip at z ~ 0.785 for a clean straight dorsum
in_br = sstep(0.765, 0.770, z) * (1.0 - sstep(0.802, 0.812, z))
br_t = np.clip((0.805 - z) / 0.038, 0.0, 1.0)
y_dorsum = -0.1110 - 0.0172 * br_t
w_br = in_br * np.exp(-((ax / 0.0085) ** 2)) * sstep(-0.100, -0.114, y)
P[:, 1] = P[:, 1] * (1.0 - 0.72 * w_br) + y_dorsum * (0.72 * w_br)

# Gently fill any sub-alar dimple right at |x|=0.018, z=0.757
w_dimple_fill = ellip(np.column_stack([ax, y, z]), [0.017, -0.110, 0.757], [0.009, 0.010, 0.006]) * front
P[:, 1] -= 0.0014 * w_dimple_fill

# --- 1C. Razor-Clean, Continuous Jaw Line & Smooth Cheek/Lips ---
# Heavy Taubin + normal-only smoothing across the entire lower jaw, gonial corner,
# cheek dent, and under-chin border (eliminates waves, dents, and square step!)
w_jaw_all = ellip(np.column_stack([ax, y, z]), [0.045, -0.045, 0.712], [0.055, 0.075, 0.038]) * neck_fade
S.relax_tangent(w_jaw_all, iters=6, lam=0.35)
S.smooth(w_jaw_all, iters=14, lam=0.45, mu=-0.46, keep_boundary=True)
S.smooth_normal_only(w_jaw_all, iters=12, lam=0.45)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
front = sstep(-0.020, -0.085, y)

# Smooth lip-edge micro-dimples gently
w_lip_clean = ellip(np.column_stack([ax, y, z]), [0.0, -0.112, 0.730], [0.034, 0.020, 0.014]) * sstep(-0.095, -0.108, y)
S.smooth_normal_only(w_lip_clean, iters=6, lam=0.36)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Sculpt one smooth, continuous V-taper jawline sweeping from gonial corner
# (|x|=0.062, y=-0.005, z=0.716) cleanly down to chin (|x|=0, y=-0.109, z=0.691):
# Gently pull out-of-line lower jaw corners inward along a smooth curve
t_j = np.clip((ax - 0.015) / 0.048, 0.0, 1.0)
z_jcurve = 0.691 + 0.024 * (t_j ** 1.25)
y_jcurve = -0.106 + 0.098 * (t_j ** 1.15)
d_j = np.sqrt(((z - z_jcurve) / 0.014) ** 2 + ((y - y_jcurve) / 0.030) ** 2)
w_jline = np.exp(-(d_j ** 2)) * sstep(0.016, 0.032, ax) * (1.0 - sstep(0.064, 0.078, ax)) * neck_fade

# Taper front-side jaw corner slightly inward so front view has a sleek, continuous V-taper
w_jcorner_taper = ellip(np.column_stack([ax, y, z]), [0.056, -0.052, 0.706], [0.024, 0.042, 0.020]) * neck_fade
P[:, 0] -= sx * 0.0032 * w_jcorner_taper

# Clean crisp mandibular edge definition (subtle, smooth, no waviness)
P[:, 0] += sx * 0.0014 * w_jline

# Final polishing smooth & strict bilateral X-symmetry
w_pol = neck_fade * (1.0 - 0.92 * eye_rim_prot)
S.smooth_normal_only(w_pol * 0.65, iters=4, lam=0.32)
S.symmetrize(w=neck_fade, iters=3, f=0.5)
S.commit()
head_sym = S.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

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
mouth_half_w = 0.0300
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
head.data.update()

# ==============================================================================
# 3. REBUILD C2-SMOOTH, ZERO-KINK BROWS_SCULPTED ON BROW RIDGE
# ==============================================================================
old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

NU, NV = 72, 11

def brow_curve_c2(u):
    # Smooth C2 arch with NO piecewise kink!
    x_b = 0.0145 + 0.0535 * u
    # Smooth arch peaking softly around u ~ 0.60, descending cleanly to tail
    z_b = 0.8184 + 0.0044 * np.sin(math.pi * (u ** 0.85)) - 0.0028 * (u ** 1.8)
    # Fuller natural inner/mid brow tapering smoothly to a fine outer tip
    h_b = 0.0068 * (1.0 - 0.72 * (u ** 2.2)) + 0.0008
    # Softly rounded inner head (u in [0, 0.12])
    inner_round = np.sqrt(np.clip(u / 0.10, 0.04, 1.0))
    h_b = h_b * (0.55 + 0.45 * inner_round)
    return x_b, z_b, h_b

us = np.linspace(0.0, 1.0, NU)
vs = np.linspace(0.0, 1.0, NV)
VB = []
for side in (1, -1):
    for u in us:
        xb, zc, hh = brow_curve_c2(u)
        for v in vs:
            zb = zc - hh * 0.5 + hh * v
            orig = Vector((side * xb, -0.30, zb))
            loc, nrm, idx, dist = bvh_head.ray_cast(orig, Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * xb, -0.105, zb))
                nrm = Vector((0.25 * side, -1.0, 0.15)).normalized()
            # Smooth pillowed profile that tucks cleanly into the forehead at top/bottom/ends
            end_fade = math.sin(math.pi * min(1.0, max(0.0, u))) ** 0.30
            dome = 0.0003 + 0.0014 * (math.sin(math.pi * v) ** 0.70) * end_fade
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

me_b = bpy.data.meshes.new("Brows_Sculpted_c2")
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

print(f"[refine_brow_nose_jaw] Done! Head sym: {head_sym}, Brow verts: {len(me_b.vertices)}")
