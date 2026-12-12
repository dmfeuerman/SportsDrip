"""
Resculpts the nose of Head_oval.002 (42,465 verts) to eliminate the sharp,
pinched beak tip and lateral alar crease, replacing it with a straight dorsal
bridge, softly rounded stylized tip, smooth columella/subnasale curve, and
full rounded alar wings matching the Target gray-clay turnaround.
"""
import os
import sys
import bpy
import numpy as np

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
LOOKDEV = os.path.join(REPO, "_avatar_lookdev")
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]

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

# Protect eyes strictly
d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.70) ** 2 / (0.25 ** 2)), 0.0)

# Nose-only mask (from sellion 0.812 down to subnasale 0.748, width up to 0.024)
nose_mask = (
    sstep(0.748, 0.755, z)
    * (1.0 - sstep(0.806, 0.816, z))
    * (1.0 - sstep(0.017, 0.025, ax))
    * sstep(-0.094, -0.106, y)
    * (1.0 - eye_prot)
)
nose_mask[S.boundary] = 0.0

# 1. Relax & smooth out the pinched beak tip and lateral alar crease first
w_tip_relax = ellip(np.column_stack([ax, y, z]), [0.0, -0.125, 0.766], [0.018, 0.018, 0.014]) * nose_mask
S.relax_tangent(w_tip_relax, iters=12, lam=0.45)
S.smooth(w_tip_relax, iters=14, lam=0.42, mu=-0.40, keep_boundary=True)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# 2. Construct exact target midline nose profile y_target(z):
#    - Soft sellion concavity at z=0.805 (y=-0.1112)
#    - Clean straight bridge from z=0.805 to z=0.772 (y=-0.1255)
#    - Softly rounded, blunt tip dome from z=0.772 to z=0.760 peaking at z=0.767 (y=-0.1278)
#    - Smooth curved columella/subnasale from z=0.760 to z=0.752 (y=-0.1108)
z_pts = np.array([0.750, 0.754, 0.758, 0.761, 0.764, 0.767, 0.770, 0.774, 0.782, 0.790, 0.798, 0.805, 0.812])
y_pts = np.array([-0.1095, -0.1110, -0.1165, -0.1225, -0.1265, -0.1278, -0.1268, -0.1244, -0.1204, -0.1166, -0.1130, -0.1112, -0.1125])
y_prof = np.interp(z, z_pts, y_pts)

# Lateral cross-section: rounded dorsum and fuller rounded tip dome
# Tip is slightly wider & rounder than the upper bridge
tip_zone = np.exp(-(((z - 0.766) / 0.009) ** 2))
half_w = 0.0082 + 0.0048 * tip_zone
# Parabolic cross-section falloff in X
lat_t = np.clip(ax / half_w, 0.0, 1.0)
y_cross = y_prof + 0.0085 * (lat_t ** 2.0)

w_dorsum = (
    sstep(0.753, 0.758, z)
    * (1.0 - sstep(0.805, 0.813, z))
    * np.exp(-((ax / (half_w * 1.15)) ** 2.2))
    * sstep(-0.100, -0.112, y)
    * (1.0 - eye_prot)
)
P[:, 1] = P[:, 1] * (1.0 - 0.85 * w_dorsum) + y_cross * (0.85 * w_dorsum)

# 3. Fill & round the alar wings (nostril sides) smoothly beside the lower tip
#    Eliminates the pinched gap/notch between the tip and cheek in side profile!
w_ala_fill = ellip(np.column_stack([ax, y, z]), [0.0125, -0.117, 0.7635], [0.0085, 0.0125, 0.0072]) * nose_mask
P[:, 1] -= 0.0028 * w_ala_fill
P[:, 0] += sx * 0.0018 * w_ala_fill

# Fill the narrow pinch right behind the tip (ax ~ 0.006..0.012, z ~ 0.764..0.774)
w_supratip = ellip(np.column_stack([ax, y, z]), [0.0085, -0.120, 0.7685], [0.0065, 0.010, 0.0070]) * nose_mask
P[:, 1] -= 0.0022 * w_supratip
P[:, 0] += sx * 0.0010 * w_supratip

# Subtle rounded underside nostril indentation (clean, never folded)
w_nost = ellip(np.column_stack([ax, y, z]), [0.0085, -0.117, 0.7585], [0.0042, 0.0065, 0.0028]) * nose_mask
P[:, 2] += 0.0012 * w_nost

# 4. Polish nose surface smoothly & enforce exact X-symmetry
S.relax_tangent(nose_mask * 0.85, iters=6, lam=0.35)
S.smooth_normal_only(nose_mask * 0.90, iters=10, lam=0.38)
S.symmetrize(w=nose_mask, iters=3, f=0.5)
S.commit()

head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# Verify midline profile after resculpt
P2 = np.zeros(len(head.data.vertices) * 3)
head.data.vertices.foreach_get("co", P2)
P2 = P2.reshape(-1, 3)
tip_idx = np.argmin(P2[:, 1])
print(f"[fix_nose_profile] New tip: {np.round(P2[tip_idx], 4)}, sym={S.sym_error()}")
