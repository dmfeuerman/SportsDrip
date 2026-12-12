"""
Surgical turnaround sculpt pass matching 7673004C-8F8F-4CF1-9CA6-5F0E0B21FA4F.png
starting cleanly from the saved sd_base_v3.blend state:
  1. Centerline & Seam Cleanup (merge X=0 doubles + gentle normal-only smoothing)
  2. Head, Jawline & Chin (subtle V-contour taper + smooth jaw underside)
  3. Eyes & Eyebrows (relaxed almond upper/lower lids, socket depth, soft arched brows)
  4. Nose (subtle bridge narrowing & alar refinement)
  5. Lips & Mouth (gentle +0.7mm/+0.3mm +Y alignment, closed lip seal, subtle Cupid's bow)
  6. Neck Seam Cleanup (smooth back-of-neck pleats & seamless head-neck overlap)
"""
import os
import sys
import json
import bpy
import bmesh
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

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]
neck = bpy.data.objects["Body_neck.002"]
lids = bpy.data.objects["Lids_almond.002"]
lashes = bpy.data.objects["Lashes_almond.002"]
brows = bpy.data.objects["Brows_Sculpted"]

rig.data.pose_position = 'REST'
bpy.context.view_layer.update()

# ============================================================================
# 1. CENTERLINE & SEAM CLEANUP (MERGE DUPLICATES NEAR X=0)
# ============================================================================
def merge_midline_doubles(obj, x_band=0.0012, thresh=0.00025):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    for v in bm.verts:
        v.select = abs(v.co.x) < x_band
    bmesh.update_edit_mesh(obj.data)
    res = bpy.ops.mesh.remove_doubles(threshold=thresh)
    bpy.ops.object.mode_set(mode='OBJECT')
    return res

merge_midline_doubles(head, x_band=0.0012, thresh=0.00025)
merge_midline_doubles(neck, x_band=0.0015, thresh=0.0003)

BK_HEAD = os.path.join(SNAP, "head_pre_match_basis.npy")
BK_NECK = os.path.join(SNAP, "neck_pre_match_basis.npy")
BK_LIDS = os.path.join(SNAP, "lids_pre_match_basis.npy")
BK_LASH = os.path.join(SNAP, "lashes_pre_match_basis.npy")
BK_BROW = os.path.join(SNAP, "brows_pre_match_basis.npy")

def load_or_save(obj_name, bk_path):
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

Sh = load_or_save("Head_oval.002", BK_HEAD)
Sn = load_or_save("Body_neck.002", BK_NECK)
Sl = load_or_save("Lids_almond.002", BK_LIDS)
Sla = load_or_save("Lashes_almond.002", BK_LASH)
Sb = load_or_save("Brows_Sculpted", BK_BROW)

# ============================================================================
# 2. HEAD, JAWLINE & CHIN (Head_oval.002)
# ============================================================================
P = Sh.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)

# 2a. Subtle V-contour jaw taper (no gaunt cheek hollowing)
w_jaw_v = (
    sstep(0.678, 0.692, z)
    * (1.0 - sstep(0.728, 0.748, z))
    * sstep(0.025, 0.048, ax)
    * (1.0 - sstep(-0.010, 0.022, y))
)
t_jaw_z = 1.0 - np.clip((z - 0.684) / (0.740 - 0.684), 0.0, 1.0)
P[:, 0] -= np.sign(x) * (0.0008 * (0.4 + 0.6 * t_jaw_z) * w_jaw_v)

# 2b. Clean underside jaw slope (normal-only smoothing, no Taubin blowup)
r_neck = np.sqrt(x ** 2 + (y - 0.025) ** 2)
in_neck = sstep(-0.022, -0.002, y) * (1.0 - sstep(0.052, 0.068, r_neck)) * (1.0 - sstep(0.706, 0.724, z))
w_jaw_under = (
    sstep(0.672, 0.680, z)
    * (1.0 - sstep(0.704, 0.718, z))
    * sstep(-0.100, -0.082, y)
    * (1.0 - sstep(-0.008, 0.016, y))
    * (1.0 - in_neck)
)
Sh.smooth_normal_only(w_jaw_under, iters=8, lam=0.30)

# ============================================================================
# 3. NOSE: SUBTLE BRIDGE NARROWING & ALAR REFINEMENT
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_bridge = (
    sstep(0.768, 0.778, z)
    * (1.0 - sstep(0.802, 0.812, z))
    * (1.0 - sstep(0.006, 0.016, ax))
    * (y < -0.100)
)
P[:, 0] -= np.sign(x) * 0.0007 * w_bridge * sstep(0.002, 0.009, ax)
w_ala = ellip(np.column_stack([ax, y, z]), [0.0145, -0.112, 0.757], [0.006, 0.008, 0.007])
P[:, 0] -= np.sign(x) * 0.0005 * w_ala

# ============================================================================
# 4. LIPS & MOUTH: GENTLE +Y ALIGNMENT & CLEAN CLOSED LIP SEAL
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
# Only affect outer lip surface (y < -0.100) so inner mouth bag is untouched
w_ulip = (
    sstep(0.729, 0.734, z)
    * (1.0 - sstep(0.742, 0.748, z))
    * (1.0 - sstep(0.014, 0.026, ax))
    * sstep(-0.100, -0.108, y)
)
w_llip = (
    sstep(0.715, 0.720, z)
    * (1.0 - sstep(0.726, 0.730, z))
    * (1.0 - sstep(0.013, 0.024, ax))
    * sstep(-0.100, -0.108, y)
)
P[:, 1] += 0.0007 * w_ulip
P[:, 1] += 0.0003 * w_llip

# Gentle lip seal closure on outer lip surface
w_ulip_seam = np.exp(-(((z - 0.731) / 0.003) ** 2)) * (1.0 - sstep(0.014, 0.024, ax)) * sstep(-0.102, -0.108, y)
w_llip_seam = np.exp(-(((z - 0.725) / 0.003) ** 2)) * (1.0 - sstep(0.013, 0.022, ax)) * sstep(-0.102, -0.108, y)
P[:, 2] -= 0.0004 * w_ulip_seam
P[:, 2] += 0.0004 * w_llip_seam

# ============================================================================
# 5. CENTERLINE NORMAL SMOOTHING (ELIMINATE X=0 PINCH)
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
# Exclude the lip crease (z in [0.722, 0.736], y < -0.095) so lip line stays crisp
not_lip_crease = 1.0 - (sstep(0.720, 0.724, z) * (1.0 - sstep(0.734, 0.738, z)) * (y < -0.095))
w_mid_band = np.exp(-((ax / 0.0032) ** 2)) * not_lip_crease
z_head_bdy = Sh.P[Sh.boundary, 2].copy()
Sh.smooth_normal_only(w_mid_band * 0.65, iters=6, lam=0.28)
Sh.P[Sh.boundary, 2] = z_head_bdy

sym_mask = (np.abs(Sh.P[:, 0]) > 0.0008).astype(float)
sym_mask[Sh.boundary] = 0.0
Sh.symmetrize(w=sym_mask, iters=2, f=0.5)

Sh.commit()
head_sym_err = Sh.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ============================================================================
# 6. EYES & EYEBROWS: RELAXED ALMOND LIDS & SOFT ARCHED BROWS
# ============================================================================
def get_world(S_obj, obj):
    M = np.array(obj.matrix_world)
    return (M[:3, :3] @ S_obj.P.T).T + M[:3, 3], M

def set_world(S_obj, Pw, M):
    Minv = np.linalg.inv(M)
    S_obj.P = (Minv[:3, :3] @ Pw.T).T + Minv[:3, 3]
    S_obj.commit()

Pwl, Ml = get_world(Sl, lids)
axl = np.abs(Pwl[:, 0])
zl = Pwl[:, 2]

u_mask = sstep(0.8015, 0.8045, zl) * (1.0 - sstep(0.8105, 0.8145, zl))
x_eye_norm = np.clip((axl - 0.025) / (0.058 - 0.025), 0.0, 1.0)
almond_arch = np.sin(np.pi * x_eye_norm) ** 0.85
Pwl[:, 2] -= 0.0012 * u_mask * almond_arch
margin_mask = np.exp(-(((zl - 0.806) / 0.004) ** 2)) + np.exp(-(((zl - 0.791) / 0.0035) ** 2))
Pwl[:, 1] -= 0.0010 * np.clip(margin_mask, 0.0, 1.0)

l_mask = sstep(0.7885, 0.7910, zl) * (1.0 - sstep(0.7945, 0.7975, zl))
Pwl[:, 2] += 0.0007 * l_mask * almond_arch

crease_mask = np.exp(-(((zl - 0.8105) / 0.0018) ** 2)) * almond_arch
Pwl[:, 1] += 0.0006 * crease_mask

set_world(Sl, Pwl, Ml)
lids.data.polygons.foreach_set("use_smooth", np.ones(len(lids.data.polygons), dtype=bool))
lids.data.update()

Pwla, Mla = get_world(Sla, lashes)
axla = np.abs(Pwla[:, 0])
x_la_norm = np.clip((axla - 0.025) / (0.058 - 0.025), 0.0, 1.0)
la_arch = np.sin(np.pi * x_la_norm) ** 0.85
Pwla[:, 2] -= 0.0011 * la_arch
Pwla[:, 1] -= 0.0009
set_world(Sla, Pwla, Mla)

Pwb, Mb = get_world(Sb, brows)
axb = np.abs(Pwb[:, 0])
arch_peak = np.exp(-(((axb - 0.048) / 0.020) ** 2))
Pwb[:, 2] += 0.0004 * arch_peak
zb_mean = Pwb[:, 2].mean()
Pwb[:, 2] += 0.08 * (Pwb[:, 2] - zb_mean)
set_world(Sb, Pwb, Mb)
brows.data.polygons.foreach_set("use_smooth", np.ones(len(brows.data.polygons), dtype=bool))
brows.data.update()

# ============================================================================
# 7. BODY_NECK.002: SMOOTH BACK-OF-NECK PLEATS & SEAMLESS OVERLAP
# ============================================================================
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

Pn_ref = Sn.P.copy()
Pn = Sn.P
xn = Pn[:, 0]; yn = Pn[:, 1]; zn = Pn[:, 2]
bot_boundary = Sn.boundary & (zn < 0.635)
top_rim = zn >= 0.654

for i in np.where(top_rim)[0]:
    p = Vector(Pn[i])
    loc, nrm, idx, dist = bvh_head.find_nearest(p)
    if loc is not None:
        target = loc - nrm * 0.0006
        w_t = sstep(0.654, 0.662, Pn[i, 2])
        Pn[i] = np.array(p.lerp(target, 0.80 * w_t))

xn = Pn[:, 0]; yn = Pn[:, 1]; zn = Pn[:, 2]
w_back_neck = (
    sstep(0.020, 0.050, yn)
    * sstep(0.570, 0.595, zn)
    * (1.0 - sstep(0.650, 0.660, zn))
)
w_back_neck[bot_boundary] = 0.0
Sn.smooth_normal_only(w_back_neck, iters=14, lam=0.35)
Sn.P[bot_boundary] = Pn_ref[bot_boundary]

Sn.commit()
neck_sym_err = Sn.sym_error()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# Restore POSE mode & render 8-angle turnarounds
rig.data.pose_position = 'POSE'
bpy.context.view_layer.update()

out_skin = os.path.join(SNAP, "turnaround_final_match_skin.png")
out_clay = os.path.join(SNAP, "turnaround_final_match_clay.png")
render_turnaround(out_skin, clay_mode=False, res=384)
render_turnaround(out_clay, clay_mode=True, res=384)

Vh_final = np.array([v.co[:] for v in head.data.vertices])
nh_final = np.array([v.normal[:] for v in head.data.vertices])
mid_idx = np.where(np.abs(Vh_final[:, 0]) < 0.001)[0]
bad_nx = int(np.sum(np.abs(nh_final[mid_idx, 0]) > 0.85)) if len(mid_idx) else 0

report = {
    "head_verts": len(head.data.vertices),
    "head_shape_keys": [k.name for k in head.data.shape_keys.key_blocks],
    "head_sym_err": head_sym_err,
    "neck_sym_err": neck_sym_err,
    "head_midline_bad_nx_verts": bad_nx,
    "after_skin": out_skin,
    "after_clay": out_clay,
}
with open(os.path.join(LOOKDEV, "turnaround_match_report.json"), "w") as f:
    json.dump(report, f, indent=2)
