"""
Pass 4 — Final surgical polish of ONLY the head silhouette, jawline, chin,
and cheeks of Head_oval.002:
  1. Jawline & Chin: Smooth, convex-to-straight V-shaped contour from cheekbone
     to a softly rounded, narrower chin (eliminating the mid-cheek hourglass dip
     and removing all boxy square jaw / jowl volume).
  2. Cheekbones & Planes: Subtle, clean planar definition under the cheekbones
     tapering toward the mouth corners, kept anterior so the outer silhouette
     stays sleek and continuous.
  3. Symmetry: Strict X-axis mirror symmetry across all edits.

Does NOT modify shoulders, body, neck, ears, brows, or eye meshes.
Freezes neck seam boundary vertices (z ~ 0.655) and preserves all shape keys.
"""
import os
import sys
import json
import bpy
import numpy as np

LOOKDEV = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
SNAP = os.path.join(LOOKDEV, "snapshots")
os.makedirs(SNAP, exist_ok=True)
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip
from render_turnaround_8 import render_turnaround

BACKUP_NPY = os.path.join(SNAP, "head_pre_jaw_v_basis.npy")

head = bpy.data.objects["Head_oval.002"]
S = Sculpt("Head_oval.002")

# Restore exact pre-edit Basis so every run is clean and non-compounding
orig_P = np.load(BACKUP_NPY)
if orig_P.shape == S.P.shape and np.max(np.abs(orig_P - S.P0)) > 1e-7:
    S.P = orig_P.copy()
    S.commit()
    S = Sculpt("Head_oval.002")

P_ref = S.P.copy()
P = S.P
x = P[:, 0]
y = P[:, 1]
z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# --- Protection masks ---
neck_seam_fade = sstep(0.660, 0.676, z)
neck_seam_fade[S.boundary] = 0.0

r_neck = np.sqrt(x ** 2 + (y - 0.025) ** 2)
in_neck_core = (
    sstep(-0.026, -0.002, y)
    * (1.0 - sstep(0.052, 0.068, r_neck))
    * (1.0 - sstep(0.708, 0.728, z))
)
jaw_not_neck = 1.0 - in_neck_core

lips_mask = ellip(np.column_stack([ax, y, z]), [0.0, -0.114, 0.731], [0.032, 0.026, 0.016])
lips_protect = 1.0 - lips_mask
upper_protect = 1.0 - sstep(0.762, 0.788, z)

# --- 1. SMOOTH V-SHAPED JAWLINE TAPER (Strong at boxy lower jaw, gentle at mid-cheek -> zero hourglass dip) ---
u_z = np.clip((0.774 - z) / (0.774 - 0.680), 0.0, 1.0)
# Higher exponent (2.15) keeps mid-cheek sleek and concentrates taper on boxy lower jaw/jowls
taper_curve = 0.165 * (u_z ** 2.15)

y_front_env = 1.0 - sstep(-0.012, 0.032, y)
mouth_x_protect = 1.0 - 0.85 * ellip(np.column_stack([ax, y, z]), [0.0, -0.114, 0.731], [0.030, 0.024, 0.015])

taper_w = taper_curve * y_front_env * jaw_not_neck * neck_seam_fade * mouth_x_protect
P[:, 0] *= (1.0 - taper_w)

# Smoothly fill the slight pre-existing lateral hollow at z=0.726..0.742 so the outer
# front silhouette flows in one continuous, graceful V-curve from cheekbone to chin
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x); sx = np.where(x >= 0.0, 1.0, -1.0)
w_lat_bridge = (
    ellip(np.column_stack([ax, y, z]), [0.076, -0.026, 0.734], [0.022, 0.036, 0.017])
    * sstep(0.056, 0.070, ax)
    * jaw_not_neck
    * neck_seam_fade
)
P[:, 0] += sx * 0.0022 * w_lat_bridge

# --- 2. GENTLE, BROAD JAW-BORDER LIFT (Clean upward jaw slope in profile, removes jowl sag) ---
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x); sx = np.where(x >= 0.0, 1.0, -1.0)

t_lat = np.clip((ax - 0.015) / 0.058, 0.0, 1.0)
t_back = np.clip((y - (-0.100)) / 0.105, 0.0, 1.0)
lift_amp = 0.0082 * (t_lat ** 1.25) + 0.0032 * (t_back ** 1.2) * sstep(0.016, 0.042, ax)

w_lift = (
    sstep(0.672, 0.684, z)
    * (1.0 - sstep(0.715, 0.768, z))
    * (1.0 - sstep(-0.010, 0.025, y))
    * jaw_not_neck
    * neck_seam_fade
    * lips_protect
)
P[:, 2] += lift_amp * w_lift

# Smooth, taut submental (under-chin) sweep into neck
w_submental = (
    sstep(0.672, 0.680, z)
    * (1.0 - sstep(0.692, 0.712, z))
    * sstep(-0.088, -0.064, y)
    * (1.0 - sstep(-0.030, -0.010, y))
    * (1.0 - sstep(0.038, 0.062, ax))
    * jaw_not_neck
    * neck_seam_fade
)
P[:, 2] += 0.0026 * w_submental

# --- 3. SOFTLY ROUNDED, NARROWER CHIN ---
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x); sx = np.where(x >= 0.0, 1.0, -1.0)

w_chin_round = (
    sstep(0.016, 0.030, ax)
    * (1.0 - sstep(0.048, 0.066, ax))
    * sstep(-0.062, -0.090, y)
    * sstep(0.676, 0.688, z)
    * (1.0 - sstep(0.708, 0.726, z))
    * neck_seam_fade
    * lips_protect
)
P[:, 1] += 0.0020 * w_chin_round

w_chin_apex = (
    ellip(np.column_stack([ax, y, z]), [0.0, -0.106, 0.689], [0.024, 0.024, 0.016])
    * neck_seam_fade
    * lips_protect
)
P[:, 2] -= 0.0012 * w_chin_apex

# --- 4. SUBTLE, CLEAN CHEEKBONE & SUB-MALAR PLANAR DEFINITION ---
# Kept on the anterior-3/4 cheek plane (ax in [0.030, 0.064], y < -0.042) tapering toward
# the mouth corners so it creates subtle sculpted cheekbone planes without denting the silhouette
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x); sx = np.where(x >= 0.0, 1.0, -1.0)
N = S.normals()

t_plane = np.clip((ax - 0.032) / (0.064 - 0.032), 0.0, 1.0)
z_sub = 0.727 + 0.019 * t_plane
y_sub = -0.095 + 0.042 * t_plane
d_sub = np.sqrt(((z - z_sub) / 0.016) ** 2 + ((y - y_sub) / 0.028) ** 2)
w_submalar = (
    np.exp(-(d_sub ** 2))
    * sstep(0.028, 0.038, ax)
    * (1.0 - sstep(0.058, 0.072, ax))
    * (1.0 - sstep(-0.048, -0.028, y))
    * lips_protect
    * upper_protect
)
P -= N * (0.0011 * w_submalar[:, None])

# Subtle cheekbone highlight ridge directly above the sub-malar plane
z_malar = 0.753 + 0.013 * t_plane
y_malar = -0.093 + 0.040 * t_plane
d_malar = np.sqrt(((z - z_malar) / 0.015) ** 2 + ((y - y_malar) / 0.028) ** 2)
w_malar = (
    np.exp(-(d_malar ** 2))
    * sstep(0.036, 0.048, ax)
    * (1.0 - sstep(0.064, 0.078, ax))
    * (1.0 - sstep(-0.046, -0.026, y))
    * upper_protect
)
P += N * (0.0008 * w_malar[:, None])

# --- 5. SILKY SMOOTHING, JOWL-LUMP REMOVAL & STRICT X-SYMMETRY ---
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
jaw_smooth = (
    sstep(0.668, 0.680, z)
    * (1.0 - sstep(0.750, 0.774, z))
    * (1.0 - sstep(-0.002, 0.035, y))
    * jaw_not_neck
    * neck_seam_fade
    * lips_protect
)
S.smooth(jaw_smooth, iters=16, lam=0.38, mu=-0.39, keep_boundary=True)
S.smooth_normal_only(jaw_smooth, iters=14, lam=0.36)

# Extra light normal-only smoothing under the chin so profile under-chin is completely clean
sub_smooth = (
    sstep(0.672, 0.680, z)
    * (1.0 - sstep(0.694, 0.706, z))
    * sstep(-0.105, -0.088, y)
    * (1.0 - sstep(-0.025, -0.008, y))
    * jaw_not_neck
    * neck_seam_fade
)
S.smooth_normal_only(sub_smooth, iters=10, lam=0.35)

# Strict X-axis mirror symmetry across the edited region
sym_mask = sstep(0.664, 0.676, z) * (1.0 - sstep(0.778, 0.798, z))
sym_mask[S.boundary] = 0.0
S.symmetrize(w=sym_mask, iters=3, f=0.5)

boundary_drift_mm = float(np.linalg.norm(S.P[S.boundary] - P_ref[S.boundary], axis=1).max() * 1000)
flipped = S.flipped_faces(P_ref)

S.commit()
sym_err = S.sym_error()

head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# Measure updated front silhouette
P = S.P; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
front_sil = []
for z0 in np.arange(0.675, 0.785, 0.008):
    m = (z >= z0 - 0.004) & (z < z0 + 0.004) & (y < -0.015)
    if np.any(m):
        front_sil.append({"z": round(float(z0), 4), "max_ax": round(float(ax[m].max()), 4)})

out_skin = os.path.join(SNAP, "jaw_v_after_skin.png")
out_clay = os.path.join(SNAP, "jaw_v_after_clay.png")
render_turnaround(out_skin, clay_mode=False, res=384)
render_turnaround(out_clay, clay_mode=True, res=384)

report = {
    "flipped_faces": flipped,
    "boundary_drift_mm": round(boundary_drift_mm, 6),
    "sym_err": sym_err,
    "front_sil": front_sil,
    "after_skin": out_skin,
    "after_clay": out_clay,
}
with open(os.path.join(LOOKDEV, "jaw_v_after_report.json"), "w") as f:
    json.dump(report, f, indent=2)
