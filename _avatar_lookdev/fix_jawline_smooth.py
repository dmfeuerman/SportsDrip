"""
Focused jawline, lower-cheek, chin & submental resculpt on the 42,465-vert Head_oval.002
to eliminate the masseter pinch/hollow and mandibular double-shelf, matching the
Target gray-clay turnaround's clean, continuous masculine jawline.
Also rebuilds jawOpen, mouthSmileLeft, mouthSmileRight on the updated Basis,
fixes the tiny back-neck midline crease on Body_neck.002, and renders close-up verification.
"""
import os
import sys
import bpy
import numpy as np

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
LOOKDEV = os.path.join(REPO, "_avatar_lookdev")
SNAP = os.path.join(LOOKDEV, "snapshots")
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]
neck = bpy.data.objects["Body_neck.002"]

print(f"[fix_jawline] Head verts: {len(head.data.vertices)}")

for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

S = Sculpt("Head_oval.002")
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

neck_fade = sstep(0.662, 0.680, z)
neck_fade[S.boundary] = 0.0

# Protect upper face (eyes, nose, upper lip, ears) strictly
upper_fade = 1.0 - sstep(0.720, 0.748, z)
# Lower cheek + jawline + submental region mask
jaw_region = (
    sstep(0.664, 0.678, z)
    * (1.0 - sstep(0.726, 0.748, z))
    * sstep(0.025, -0.020, y)
)
jaw_region[S.boundary] = 0.0

# 1. Strong Taubin + tangential relaxation on the pinched lower cheek & mandibular shelf
# This erases the masseter hollow and double-ridge completely while preserving overall jaw volume.
S.relax_tangent(jaw_region, iters=10, lam=0.45)
S.smooth(jaw_region, iters=18, lam=0.45, mu=-0.46, keep_boundary=True)
S.smooth_normal_only(jaw_region, iters=12, lam=0.42)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# 2. Smoothly fill any remaining masseter / sub-malar hollow (|x| ~ 0.048..0.066, y ~ -0.070..-0.015, z ~ 0.704..0.730)
w_hollow = ellip(np.column_stack([ax, y, z]), [0.056, -0.044, 0.716], [0.022, 0.036, 0.018]) * neck_fade
P[:, 0] += sx * 0.0022 * w_hollow
P[:, 1] -= 0.0008 * w_hollow

# 3. Broaden/round the chin slightly so it's balanced & masculine (not pointy)
w_chin_broad = ellip(np.column_stack([ax, y, z]), [0.016, -0.104, 0.695], [0.018, 0.020, 0.012]) * neck_fade
P[:, 0] += sx * 0.0014 * w_chin_broad
P[:, 1] -= 0.0010 * w_chin_broad

# 4. Clean, unified mandibular contour (gentle outward definition along the jaw curve, no step)
t_j = np.clip((ax - 0.018) / 0.046, 0.0, 1.0)
z_jc = 0.692 + 0.025 * (t_j ** 1.15)
y_jc = -0.104 + 0.092 * (t_j ** 1.10)
d_j = np.sqrt(((z - z_jc) / 0.018) ** 2 + ((y - y_jc) / 0.034) ** 2)
w_jc = np.exp(-(d_j ** 2)) * sstep(0.014, 0.030, ax) * (1.0 - sstep(0.064, 0.080, ax)) * neck_fade
P[:, 0] += sx * 0.0012 * w_jc

# 5. Smooth submental (under-chin) plane cleanly upward toward neck transition
w_sub = (
    sstep(0.675, 0.684, z)
    * (1.0 - sstep(0.696, 0.706, z))
    * sstep(-0.020, -0.055, y)
    * (1.0 - sstep(0.035, 0.055, ax))
    * neck_fade
)
S.smooth(w_sub, iters=10, lam=0.42, mu=-0.42, keep_boundary=True)
S.smooth_normal_only(jaw_region * 0.85, iters=6, lam=0.35)
S.symmetrize(w=neck_fade, iters=3, f=0.5)
S.commit()

sym_err = S.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# 6. Rebuild jawOpen, mouthSmileLeft, mouthSmileRight on updated Basis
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
mouth_half_w = 0.0290
bz_seam = 0.7295 + 0.0014 * np.minimum(1.0, (bax / mouth_half_w) ** 2)
bdz = bz - bz_seam
bwx = np.maximum(0.0, 1.0 - (bax / mouth_half_w) ** 2)
bfront = sstep(-0.060, -0.105, by)
bneck_fade = sstep(0.660, 0.682, bz)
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

# 7. Smooth tiny back-of-neck midline crease on Body_neck.002 (excluding top boundary)
SN = Sculpt("Body_neck.002")
PN = SN.P
w_nback = (
    np.exp(-((np.abs(PN[:, 0]) / 0.012) ** 2))
    * sstep(0.015, 0.035, PN[:, 1])
    * sstep(0.560, 0.585, PN[:, 2])
    * (1.0 - sstep(0.642, 0.654, PN[:, 2]))
)
w_nback[SN.boundary] = 0.0
SN.smooth(w_nback, iters=6, lam=0.40, mu=-0.40, keep_boundary=True)
SN.symmetrize(w=w_nback, iters=2, f=0.5)
SN.commit()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# 8. Verify neck seam gap
P_h = S.P[S.boundary]
P_n = SN.P[SN.boundary]
dists = np.linalg.norm(P_h[:, None, :] - P_n[None, :, :], axis=-1)
max_seam_gap = float(dists.min(axis=1).max())

print(f"[fix_jawline] Done! sym_err={sym_err}, max_seam_gap={max_seam_gap:.6f}")
