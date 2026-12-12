"""
Pass 2 — Final surgical polish of profile silhouette, ears, occipital curve,
and neck across Head_oval.002, Head_Ears_Sculpted, and Body_neck.002:
  1. Forehead & Profile: Silky-smooth gentle vertical forehead curve (no brow bump),
     clean forward chin projection, and smooth upward jaw slope toward the ear.
  2. Ears: Aligned top-to-brow (0.8245) and bottom-to-nose-base (0.7515),
     sharpened helix/antihelix/earlobe detail, and subtle natural outward flare (+3.2 deg).
  3. Occipital & Neck Cleanup: Smooth occipital-to-neck transition, consistent neck
     taper on Head_oval.002 & Body_neck.002, subtle SCM/trapezius flow, and complete
     elimination of the back-of-neck vertical center-line seam artifact.
"""
import os
import sys
import math
import json
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

LOOKDEV = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
SNAP = os.path.join(LOOKDEV, "snapshots")
os.makedirs(SNAP, exist_ok=True)
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip
from render_turnaround_8 import render_turnaround

BK_HEAD = os.path.join(SNAP, "head_pre_profile_basis.npy")
BK_EARS = os.path.join(SNAP, "ears_pre_profile_basis.npy")
BK_NECK = os.path.join(SNAP, "neck_pre_profile_basis.npy")

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]
ears = bpy.data.objects["Head_Ears_Sculpted"]
neck = bpy.data.objects["Body_neck.002"]

old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()

def load_or_backup(obj_name, bk_path):
    S = Sculpt(obj_name)
    if not os.path.exists(bk_path):
        np.save(bk_path, S.P0.copy())
    else:
        orig = np.load(bk_path)
        if orig.shape == S.P.shape and np.max(np.abs(orig - S.P0)) > 1e-7:
            S.P = orig.copy()
            S.commit()
            S = Sculpt(obj_name)
    return S

Sh = load_or_backup("Head_oval.002", BK_HEAD)
Se = load_or_backup("Head_Ears_Sculpted", BK_EARS)
Sn = load_or_backup("Body_neck.002", BK_NECK)

def neck_taper_scale(x, y, z):
    wz = sstep(0.602, 0.635, z) * (1.0 - sstep(0.668, 0.715, z))
    wy = sstep(-0.032, -0.012, y)
    return 0.075 * wz * wy

# ============================================================================
# 1. HEAD_OVAL.002: FOREHEAD CURVE, CHIN/JAW SLOPE, OCCIPITAL & UPPER NECK
# ============================================================================
P = Sh.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)

# 1a. Silky, gentle vertical forehead curve (broad smooth bell from z=0.820..0.935)
w_forehead = (
    sstep(0.820, 0.858, z)
    * (1.0 - sstep(0.896, 0.935, z))
    * (1.0 - sstep(0.048, 0.090, ax))
    * (1.0 - sstep(-0.045, 0.015, y))
)
fh_bell = np.sin(np.pi * np.clip((z - 0.820) / (0.935 - 0.820), 0.0, 1.0)) ** 1.15
P[:, 1] -= 0.0034 * fh_bell * w_forehead

# 1b. Clean Chin Projection & Smooth Upward Jaw Underside Slope
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_chin_proj = (
    ellip(np.column_stack([ax, y, z]), [0.0, -0.107, 0.692], [0.028, 0.026, 0.016])
    * sstep(0.674, 0.684, z)
)
P[:, 1] -= 0.0024 * w_chin_proj

t_jaw_y = np.clip((y - (-0.095)) / (0.005 - (-0.095)), 0.0, 1.0)
r_neck_h = np.sqrt(x ** 2 + (y - 0.025) ** 2)
in_neck_h = sstep(-0.024, -0.002, y) * (1.0 - sstep(0.052, 0.068, r_neck_h)) * (1.0 - sstep(0.708, 0.726, z))
w_jaw_slope = (
    sstep(0.672, 0.680, z)
    * (1.0 - sstep(0.706, 0.734, z))
    * sstep(-0.095, -0.072, y)
    * (1.0 - sstep(-0.008, 0.018, y))
    * (1.0 - in_neck_h)
)
P[:, 2] += 0.0038 * (t_jaw_y ** 1.1) * w_jaw_slope

w_sub_clean = (
    sstep(0.670, 0.678, z)
    * (1.0 - sstep(0.706, 0.722, z))
    * sstep(-0.104, -0.088, y)
    * (1.0 - sstep(-0.005, 0.018, y))
    * (1.0 - in_neck_h)
)
Sh.smooth(w_sub_clean, iters=12, lam=0.38, mu=-0.39, keep_boundary=True)
Sh.smooth_normal_only(w_sub_clean, iters=10, lam=0.35)

# 1c. Smooth Occipital Curve -> Upper Neck Transition
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_occip_trans = (
    sstep(0.670, 0.690, z)
    * (1.0 - sstep(0.775, 0.815, z))
    * sstep(0.035, 0.070, y)
    * (1.0 - sstep(0.068, 0.092, ax))
)
Sh.smooth(w_occip_trans, iters=16, lam=0.42, mu=-0.43, keep_boundary=True)
Sh.smooth_normal_only(w_occip_trans, iters=12, lam=0.38)

# 1d. Consistent Neck Taper on lower Head_oval.002
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
P[:, 0] *= (1.0 - neck_taper_scale(x, y, z))

# Light smoothing on forehead for seamless vertical curve
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_fh_sm = sstep(0.822, 0.848, z) * (1.0 - sstep(0.905, 0.935, z)) * (1.0 - sstep(0.055, 0.090, ax)) * (y < -0.015)
Sh.smooth_normal_only(w_fh_sm * 0.55, iters=10, lam=0.35)

# 1e. Symmetrize Head_oval.002 FIRST, then untangle the 15 vertical folded back-neck midline
#     faces at (|x| < 0.006, y > 0.075, z in [0.655, 0.680]) so they never collapse to [1,0,0]!
sym_h = np.ones(Sh.n, float)
sym_h[Sh.boundary] = 0.0
Sh.symmetrize(w=sym_h, iters=3, f=0.5)

x = Sh.P[:, 0]; y = Sh.P[:, 1]; z = Sh.P[:, 2]; ax = np.abs(x)
z_head_bdy = Sh.P[Sh.boundary, 2].copy()
w_head_back_seam = (
    np.exp(-((ax / 0.008) ** 2))
    * sstep(0.070, 0.085, y)
    * (1.0 - sstep(0.672, 0.688, z))
)
Sh.smooth(w_head_back_seam, iters=18, lam=0.45, mu=0.0, keep_boundary=False)
Sh.smooth_normal_only(w_head_back_seam, iters=10, lam=0.40)
Sh.P[Sh.boundary, 2] = z_head_bdy

Sh.commit()
head_sym_err = Sh.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ============================================================================
# 2. BODY_NECK.002: NECK TAPER, SCM / TRAPEZIUS FLOW & COMPLETE SEAM REMOVAL
# ============================================================================
Pn_ref = Sn.P.copy()
Pn = Sn.P
xn = Pn[:, 0]; yn = Pn[:, 1]; zn = Pn[:, 2]
axn = np.abs(xn)

bot_boundary = Sn.boundary & (zn < 0.635)
top_boundary = Sn.boundary & (zn >= 0.635)
z_top_bdy = Pn[top_boundary, 2].copy()
bot_fade = sstep(0.555, 0.595, zn)
bot_fade[bot_boundary] = 0.0

# 2a. Apply exact same neck-width taper as Head_oval.002
taper_n = neck_taper_scale(xn, yn, zn)
taper_n[bot_boundary] = 0.0
Pn[:, 0] *= (1.0 - taper_n)

# 2b. Subtle Sternocleidomastoid (SCM) diagonal bands & Trapezius posterior flow
xn = Pn[:, 0]; yn = Pn[:, 1]; zn = Pn[:, 2]; axn = np.abs(xn)
Nn = Sn.normals()
t_scm = np.clip((zn - 0.585) / (0.660 - 0.585), 0.0, 1.0)
x_scm = 0.018 + 0.032 * t_scm
y_scm = -0.042 + 0.056 * t_scm
d_scm = np.sqrt(((axn - x_scm) / 0.011) ** 2 + ((yn - y_scm) / 0.014) ** 2)
w_scm = (
    np.exp(-(d_scm ** 2))
    * sstep(0.580, 0.600, zn)
    * (1.0 - sstep(0.648, 0.662, zn))
    * bot_fade
)
Pn += Nn * (0.0012 * w_scm[:, None])

w_trap = (
    ellip(np.column_stack([axn, yn, zn]), [0.068, 0.064, 0.604], [0.036, 0.034, 0.026])
    * sstep(0.025, 0.050, yn)
    * bot_fade
)
Pn += Nn * (0.0016 * w_trap[:, None])

# 2c. ELIMINATE THE BACK-NECK VERTICAL MIDLINE ARTIFACT COMPLETELY:
#     1) Tuck Body_neck.002's overlapping folded top rim (z > 0.656, y > 0.055) gently
#        inward (-Y by 0.25mm) so it overlaps cleanly behind Head_oval.002 with zero gap.
#     2) Smooth the back-of-neck midline band cleanly and preserve/lift top_boundary Z.
xn = Pn[:, 0]; yn = Pn[:, 1]; zn = Pn[:, 2]; axn = np.abs(xn)
w_top_tuck = sstep(0.656, 0.662, zn) * sstep(0.055, 0.080, yn)
Pn[:, 1] -= 0.00025 * w_top_tuck

w_back_seam = (
    np.exp(-((axn / 0.016) ** 2))
    * sstep(0.045, 0.070, yn)
    * sstep(0.560, 0.582, zn)
)
w_back_seam[bot_boundary] = 0.0
Sn.smooth(w_back_seam, iters=28, lam=0.45, mu=0.0, keep_boundary=False)
Sn.P[bot_boundary] = Pn_ref[bot_boundary]
Sn.P[top_boundary, 2] = z_top_bdy + 0.0020
Sn.smooth_normal_only(w_back_seam, iters=16, lam=0.42)
Sn.P[top_boundary, 2] = z_top_bdy + 0.0020

Sn.commit()
neck_sym_err = Sn.sym_error()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# ============================================================================
# 3. HEAD_EARS_SCULPTED: ALIGN TO BROW/NOSE, SHARPEN DETAIL, SUBTLE NATURAL FLARE
# ============================================================================
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

Ve = Se.P.copy()
Li = np.where(Ve[:, 0] > 0)[0]
Ri = np.where(Ve[:, 0] < 0)[0]

# Sharpen helix, antihelix, and earlobe relief along surface normals
nbr_e = Se.nbr_avg(Ve)
detail_e = Ve - nbr_e
Ne = Se.normals(Ve)
detail_n = (detail_e * Ne).sum(axis=1)[:, None] * Ne

ex = np.abs(Ve[:, 0]); ez = Ve[:, 2]
e_z_norm = np.clip((ez - ez.min()) / max(ez.max() - ez.min(), 1e-5), 0.0, 1.0)
e_x_norm = np.clip((ex - 0.085) / 0.022, 0.0, 1.0)
w_sharp = sstep(0.10, 0.35, e_x_norm)
Ve += 0.42 * detail_n * w_sharp[:, None]

w_lobe = (1.0 - sstep(0.14, 0.28, e_z_norm)) * sstep(0.15, 0.45, e_x_norm)
Ve += Ne * (0.00045 * w_lobe[:, None])

L = Ve[Li].copy()

# Subtle, natural outward flare (+3.2 deg around anterior-medial root!)
root_idx = np.argsort(L[:, 0] + 0.5 * L[:, 1])[: max(15, len(L) // 10)]
A_root = L[root_idx].mean(axis=0)

flare_rad = math.radians(3.2)
cf, sf = math.cos(flare_rad), math.sin(flare_rad)
Rz_flare = np.array([[cf, sf, 0.0], [-sf, cf, 0.0], [0.0, 0.0, 1.0]])
L2 = (L - A_root) @ Rz_flare.T + A_root

# Align top with brow ridge (0.8245) and bottom with nose base (0.7515)
TOP_EAR = 0.8245
BOT_EAR = 0.7515
cur_h = L2[:, 2].max() - L2[:, 2].min()
scale_ear = (TOP_EAR - BOT_EAR) / max(cur_h, 1e-5)
c_ear = L2.mean(axis=0)
L2 = (L2 - c_ear) * scale_ear + c_ear
L2[:, 2] += BOT_EAR - L2[:, 2].min()

YC_EAR = 0.0155
L2[:, 1] += YC_EAR - 0.5 * (L2[:, 1].min() + L2[:, 1].max())

# Anchor medial ear root flush (embedded 2.8mm) into Head_oval.002
root_pts = L2[np.argsort(L2[:, 0])[: max(15, len(L2) // 10)]]
rc = root_pts.mean(axis=0)
hit = bvh_head.ray_cast(Vector((0.30, rc[1], rc[2])), Vector((-1.0, 0.0, 0.0)), 1.0)
xs_head = hit[0].x if hit[0] is not None else 0.091
L2[:, 0] += (xs_head - 0.0028) - rc[0]

# Exact X-axis mirror L -> R
Ve_new = Ve.copy()
Ve_new[Li] = L2
if len(Li) == len(Ri):
    Ve_new[Ri] = L2 * np.array([-1.0, 1.0, 1.0])
Se.P = Ve_new
Se.commit()
ear_sym_err = Se.sym_error()
ears.data.polygons.foreach_set("use_smooth", np.ones(len(ears.data.polygons), dtype=bool))
ears.data.update()

rig.data.pose_position = old_pp
bpy.context.view_layer.update()

out_skin = os.path.join(SNAP, "profile_ears_neck_after_skin.png")
out_clay = os.path.join(SNAP, "profile_ears_neck_after_clay.png")
render_turnaround(out_skin, clay_mode=False, res=384)
render_turnaround(out_clay, clay_mode=True, res=384)

report = {
    "head_sym_err": head_sym_err,
    "neck_sym_err": neck_sym_err,
    "ear_sym_err": ear_sym_err,
    "ear_z_range": [round(float(L2[:, 2].min()), 4), round(float(L2[:, 2].max()), 4)],
    "ear_x_max": round(float(L2[:, 0].max()), 4),
    "ear_scale": round(float(scale_ear), 4),
    "after_skin": out_skin,
    "after_clay": out_clay,
}
with open(os.path.join(LOOKDEV, "profile_ears_neck_report.json"), "w") as f:
    json.dump(report, f, indent=2)
