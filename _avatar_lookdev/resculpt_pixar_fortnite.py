"""
Toy Story / Fortnite stylized-heroic resculpt pass on Head_oval.002 & Body_neck.002
matching the target gray-clay 8-angle turnaround (F2812E07-8B45-450D-9DD5-50A449B4D00C.png):
  1. Adds extra local quad/tri density specifically on the nose (tip/nostrils) and lips
     so the rounded tip, alar crease, and Cupid's bow are ultra-crisp.
  2. Resculpts the nose into a stylized-heroic Pixar/Fortnite shape: concave sellion,
     straight full bridge, softly rounded bulbous tip (zero sharp beak!), sculpted
     alar wings with clean alar crease, and dipping columella.
  3. Sculpts heroic brow ridge, clean supratarsal upper-lid plane, chiseled zygomatic
     cheekbones, and smooth diagonal cheek taper.
  4. Sculpts crisp Cupid's bow upper lip, fuller rounded lower lip, subtle mouth-corner
     dimples, and clear mentolabial crease.
  5. Sculpts strong forward rounded chin, taut submental under-chin plane, and crisp
     continuous mandibular jawline rising to a defined gonial angle.
  6. Adds subtle sternocleidomastoid definition on Body_neck.002 while keeping neck seam locked.
  7. Rebuilds jawOpen, mouthSmileLeft, mouthSmileRight and re-projects C2 Brows_Sculpted.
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
neck = bpy.data.objects["Body_neck.002"]
brows = bpy.data.objects["Brows_Sculpted"]

for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# ==============================================================================
# 1. ADD LOCAL DENSITY ON NOSE & LIPS ONLY (IDEMPOTENT IF ALREADY >= 48K VERTS)
# ==============================================================================
me = head.data
if len(me.vertices) < 48000:
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    detail_edges = []
    for e in bm.edges:
        v0, v1 = e.verts[0], e.verts[1]
        if v0.is_boundary or v1.is_boundary:
            continue
        c = 0.5 * (v0.co + v1.co)
        in_nose = (abs(c.x) < 0.024 and c.y < -0.095 and 0.748 < c.z < 0.805)
        in_lips = (abs(c.x) < 0.036 and c.y < -0.092 and 0.712 < c.z < 0.746)
        if in_nose or in_lips:
            detail_edges.append(e)

    if detail_edges:
        bmesh.ops.subdivide_edges(
            bm,
            edges=detail_edges,
            cuts=1,
            smooth=0.25,
            smooth_falloff='SMOOTH',
            use_grid_fill=True,
            use_single_edge=False,
        )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
    me.update()
    print(f"[pixar_resculpt] Subdivided nose+lips -> {len(me.vertices)} verts, {len(me.polygons)} polys")

# ==============================================================================
# 2. HEROIC STYLIZED RESCULPT (NOSE, BROW, CHEEKBONES, LIPS, JAWLINE & CHIN)
# ==============================================================================
S = Sculpt("Head_oval.002")
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

neck_fade = sstep(0.662, 0.678, z)
neck_fade[S.boundary] = 0.0

d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.70) ** 2 / (0.25 ** 2)), 0.0)
front = sstep(-0.020, -0.085, y)

# --- 2A. NOSE: Toy Story / Fortnite Rounded Tip, Straight Bridge, Sculpted Alar Wings ---
nose_mask = (
    sstep(0.746, 0.753, z)
    * (1.0 - sstep(0.806, 0.816, z))
    * (1.0 - sstep(0.019, 0.028, ax))
    * sstep(-0.094, -0.106, y)
    * (1.0 - eye_prot)
)
nose_mask[S.boundary] = 0.0

# Relax any sharp beak pinch first
w_nrel = ellip(np.column_stack([ax, y, z]), [0.0, -0.122, 0.767], [0.020, 0.020, 0.016]) * nose_mask
S.relax_tangent(w_nrel, iters=10, lam=0.45)
S.smooth(w_nrel, iters=12, lam=0.40, mu=-0.38, keep_boundary=True)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

# Target midline profile matching F2812E07 clay profile:
# - Distinct concave sellion at z=0.804 (y=-0.1100)
# - Straight, confident dorsal bridge from 0.804 to 0.774 (y=-0.1246)
# - Softly rounded bulbous tip dome from 0.774 down to 0.759 peaking at z=0.7665 (y=-0.1272)
# - Clean rounded columella/subnasale returning smoothly to upper lip at z=0.753 (y=-0.1105)
z_pts = np.array([0.748, 0.752, 0.756, 0.759, 0.762, 0.765, 0.768, 0.771, 0.775, 0.782, 0.790, 0.798, 0.804, 0.810, 0.816])
y_pts = np.array([-0.1095, -0.1105, -0.1145, -0.1205, -0.1252, -0.1270, -0.1272, -0.1260, -0.1238, -0.1202, -0.1164, -0.1124, -0.1100, -0.1112, -0.1135])
y_prof = np.interp(z, z_pts, y_pts)

# Rounded dome cross-section (generous rounded ball at tip, clean tapered dorsum above)
tip_bulb = np.exp(-(((z - 0.766) / 0.0085) ** 2))
half_w = 0.0076 + 0.0052 * tip_bulb
lat_t = np.clip(ax / half_w, 0.0, 1.0)
# Smooth cosine-like dome in X so the tip is round from every angle (front, 3/4, profile)
y_cross = y_prof + 0.0095 * (1.0 - np.cos(0.5 * math.pi * lat_t))

w_dorsum = (
    sstep(0.752, 0.757, z)
    * (1.0 - sstep(0.806, 0.814, z))
    * np.exp(-((ax / (half_w * 1.18)) ** 2.2))
    * sstep(-0.098, -0.110, y)
    * (1.0 - eye_prot)
)
P[:, 1] = P[:, 1] * (1.0 - 0.88 * w_dorsum) + y_cross * (0.88 * w_dorsum)

# Sculpt full, rounded alar wings (nostril lobes) beside the lower tip
w_ala = ellip(np.column_stack([ax, y, z]), [0.0132, -0.1165, 0.7625], [0.0072, 0.0105, 0.0062]) * nose_mask
P[:, 0] += sx * 0.0022 * w_ala
P[:, 1] -= 0.0024 * w_ala

# Subtle alar groove curving around outer nostril edge (gives stylized Pixar definition!)
d_groove = np.sqrt(((ax - 0.0172) / 0.0032) ** 2 + ((z - 0.7655) / 0.0065) ** 2)
w_groove = np.exp(-(d_groove ** 2)) * sstep(-0.104, -0.114, y) * nose_mask
P[:, 1] += 0.0012 * w_groove

# Subtle nostril underside arch (clean, never folded)
w_nost = ellip(np.column_stack([ax, y, z]), [0.0088, -0.1165, 0.7575], [0.0040, 0.0055, 0.0026]) * nose_mask
P[:, 2] += 0.0014 * w_nost

# Gently dip columella at midline below nostrils
w_col = ellip(np.column_stack([ax, y, z]), [0.0, -0.119, 0.7595], [0.0042, 0.0070, 0.0035]) * nose_mask
P[:, 2] -= 0.0010 * w_col

# --- 2B. HEROIC BROW RIDGE & CHISELED ZYGOMATIC CHEEKBONES (Fortnite/Pixar Planes) ---
# Confident overhanging supraorbital brow ridge (glabella + lateral brow)
w_brow = ellip(np.column_stack([ax, y, z]), [0.032, -0.104, 0.822], [0.044, 0.030, 0.011]) * front * (1.0 - 0.85 * eye_prot)
P[:, 1] -= 0.0024 * w_brow

# Clean zygomatic cheekbone plane (catches highlight in front & 3/4 views like target clay)
w_cheek = ellip(np.column_stack([ax, y, z]), [0.056, -0.068, 0.774], [0.022, 0.034, 0.017]) * neck_fade * (1.0 - 0.85 * eye_prot)
P[:, 0] += sx * 0.0020 * w_cheek
P[:, 1] -= 0.0016 * w_cheek

# Smooth, subtle sub-malar hollow beneath cheekbone (chiseled heroic taper, never lumpy)
w_submalar = ellip(np.column_stack([ax, y, z]), [0.054, -0.058, 0.742], [0.018, 0.028, 0.016]) * neck_fade
P[:, 0] -= sx * 0.0014 * w_submalar

# --- 2C. CRISP STYLIZED LIPS & CHIN (Cupid's Bow, Pillowy Lower Lip, Mentolabial Fold) ---
mouth_half_w = 0.0285
z_seam = 0.7295 + 0.0014 * np.minimum(1.0, (ax / mouth_half_w) ** 2)
dz_lip = z - z_seam
wx_lip = np.maximum(0.0, 1.0 - (ax / mouth_half_w) ** 2)
lip_front = sstep(-0.088, -0.106, y)

# Upper lip Cupid's bow ridge
cupid = 0.82 + 0.28 * np.exp(-(((ax - 0.0068) / 0.0044) ** 2))
ul_v = np.exp(-(((dz_lip - 0.0044) / 0.0033) ** 2))
P[:, 1] -= 0.0024 * ul_v * (wx_lip ** 0.55) * cupid * lip_front

# Fuller, rounded lower lip
ll_v = np.exp(-(((dz_lip + 0.0052) / 0.0042) ** 2))
P[:, 1] -= 0.0028 * ll_v * (wx_lip ** 0.65) * lip_front

# Crisp lip parting line
seam_v = np.exp(-((dz_lip / 0.0014) ** 2))
P[:, 1] += 0.0016 * seam_v * (wx_lip ** 0.55) * lip_front

# Subtle mouth-corner dimples (modiolus)
w_corner = ellip(np.column_stack([ax, y, z]), [0.030, -0.100, 0.730], [0.0065, 0.012, 0.0065]) * lip_front
P[:, 1] += 0.0014 * w_corner

# Defined mentolabial crease above chin
ml_v = np.exp(-(((dz_lip + 0.0145) / 0.0045) ** 2)) * np.exp(-((ax / 0.022) ** 2)) * lip_front
P[:, 1] += 0.0018 * ml_v

# Strong, slightly more forward rounded chin (aligned vertically with lower lip in profile)
w_chin = ellip(np.column_stack([ax, y, z]), [0.0, -0.109, 0.698], [0.022, 0.020, 0.012]) * neck_fade
P[:, 1] -= 0.0026 * w_chin

# --- 2D. CRISP MASCULINE JAWLINE & TAUT SUBMENTAL PLANE ---
# Defined gonial jaw angle below the ear (catches the clean rim light in 3/4 & profile)
w_gonial = ellip(np.column_stack([ax, y, z]), [0.062, -0.014, 0.718], [0.018, 0.026, 0.014]) * neck_fade
P[:, 0] += sx * 0.0020 * w_gonial

# Taut, flat submental under-chin plane (lift any remaining under-chin sag cleanly upward)
w_sub_lift = (
    sstep(0.674, 0.684, z)
    * (1.0 - sstep(0.694, 0.704, z))
    * sstep(-0.020, -0.060, y)
    * (1.0 - sstep(0.036, 0.056, ax))
    * neck_fade
)
P[:, 2] += 0.0018 * w_sub_lift

# --- 2E. FINAL SILKY POLISH & STRICT BILATERAL X-SYMMETRY ---
w_pol_nose = nose_mask * 0.85
S.relax_tangent(w_pol_nose, iters=6, lam=0.35)
S.smooth_normal_only(w_pol_nose, iters=8, lam=0.36)

w_pol_face = sstep(-0.010, -0.045, y) * neck_fade * (1.0 - 0.92 * eye_prot)
S.smooth_normal_only(w_pol_face * 0.65, iters=5, lam=0.30)
S.symmetrize(w=neck_fade, iters=3, f=0.5)
S.commit()

sym_err = S.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ==============================================================================
# 3. SUBTLE STERNOCLEIDOMASTOID & CLAVICLE SCULPT ON Body_neck.002 (SEAM LOCKED)
# ==============================================================================
SN = Sculpt("Body_neck.002")
PN = SN.P
nx = PN[:, 0]; ny = PN[:, 1]; nz = PN[:, 2]
nax = np.abs(nx)
nsx = np.where(nx >= 0.0, 1.0, -1.0)
n_lock = sstep(0.545, 0.565, nz) * (1.0 - sstep(0.635, 0.650, nz))
n_lock[SN.boundary] = 0.0

# SCM diagonal tendon from behind ear (ax=0.052, y=0.015, z=0.64) to sternum (ax=0.014, y=-0.048, z=0.555)
t_scm = np.clip((nz - 0.555) / 0.085, 0.0, 1.0)
x_scm = 0.016 + 0.036 * t_scm
y_scm = -0.048 + 0.062 * t_scm
d_scm = np.sqrt(((nax - x_scm) / 0.011) ** 2 + ((ny - y_scm) / 0.016) ** 2)
w_scm = np.exp(-(d_scm ** 2)) * n_lock
PN[:, 0] += nsx * 0.0016 * w_scm
PN[:, 1] -= 0.0014 * w_scm

# Subtle suprasternal hollow between the two SCM bases
w_hollow_n = ellip(np.column_stack([nax, ny, nz]), [0.0, -0.048, 0.562], [0.014, 0.016, 0.014]) * n_lock
PN[:, 1] += 0.0022 * w_hollow_n

SN.smooth_normal_only(n_lock * 0.70, iters=4, lam=0.30)
SN.symmetrize(w=n_lock, iters=2, f=0.5)
SN.commit()
neck.data.polygons.foreach_set("use_smooth", np.ones(len(neck.data.polygons), dtype=bool))
neck.data.update()

# ==============================================================================
# 4. REBUILD jawOpen, mouthSmileLeft, mouthSmileRight ON UPDATED BASIS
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

# ==============================================================================
# 5. RE-PROJECT C2 BROWS_SCULPTED ONTO HEROIC BROW RIDGE
# ==============================================================================
old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

NU, NV = 72, 11
def brow_curve_c2(u):
    x_b = 0.0140 + 0.0540 * u
    z_b = 0.8186 + 0.0046 * np.sin(math.pi * (u ** 0.85)) - 0.0026 * (u ** 1.8)
    h_b = 0.0072 * (1.0 - 0.72 * (u ** 2.2)) + 0.0008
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

me_b = bpy.data.meshes.new("Brows_Sculpted_pixar")
me_b.from_pydata([tuple(p) for p in VB_loc], [], FB)
brow_mat = bpy.data.materials.get("brow_sculpted") or bpy.data.materials.get("brow.008")
if brow_mat:
    me_b.materials.append(brow_mat)
me_b.polygons.foreach_set("use_smooth", np.ones(len(me_b.polygons), dtype=bool))
me_b.update()
brows.data = me_b
g_head = brows.vertex_groups.get("Head") or brows.vertex_groups.new(name="Head")
g_head.add(list(range(len(me_b.vertices))), 1.0, 'REPLACE')

rig.data.pose_position = old_pp
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

print(f"[pixar_resculpt] Complete! verts={len(head.data.vertices)}, sym={sym_err}")
