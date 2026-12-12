"""
Adds clean local mesh density to the facial region (brow, eyes, nose, cheeks,
mouth, jawline) of Head_oval.002 using bmesh.ops.subdivide_edges (which
natively interpolates all shape keys and bone vertex weights) while keeping
the neck seam boundary (z <= 0.665) 100% untouched.

Then performs a high-resolution silky-smooth resculpt of:
  1. Brow line & supraorbital/under-eye transitions
  2. Nose bridge, tip, and seamless alar-to-cheek/lip connection
  3. Smooth Cupid's-bow upper lip, rounded lower lip, and mentolabial crease
  4. Clean, continuous masculine jawline & chin with zero bottom-edge waves
  5. Rebuilds jawOpen, mouthSmileLeft, mouthSmileRight on the denser Basis.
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
# 1. ADD CLEAN FACIAL MESH DENSITY (PRESERVING SHAPE KEYS, WEIGHTS & NECK SEAM)
# ==============================================================================
me = head.data
# Only subdivide once if vert count is still < 30,000 so repeated runs stay idempotent
if len(me.vertices) < 30000:
    # Record all shape key names & relative offsets before bmesh subdivide
    sk = me.shape_keys
    sk_names = [kb.name for kb in sk.key_blocks] if sk else []

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    # Select edges in the facial/jaw/brow region (y < -0.012, z > 0.675),
    # strictly excluding any edge near the neck boundary (z <= 0.675) or eye rim boundary
    face_edges = []
    for e in bm.edges:
        v0, v1 = e.verts[0], e.verts[1]
        if v0.is_boundary or v1.is_boundary:
            continue
        c = 0.5 * (v0.co + v1.co)
        if c.y < -0.010 and c.z > 0.676:
            face_edges.append(e)

    bmesh.ops.subdivide_edges(
        bm,
        edges=face_edges,
        cuts=1,
        smooth=0.35,
        smooth_falloff='SMOOTH',
        use_grid_fill=True,
        use_single_edge=False,
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Write back to mesh (bmesh preserves shape layers & deform weights!)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
    me.update()
    print(f"[resculpt_dense] Subdivided facial mesh -> {len(me.vertices)} verts, {len(me.polygons)} polys")

# ==============================================================================
# 2. HIGH-RES SILKY-SMOOTH RESCULPT OF BROW LINE, NOSE, LIPS & JAWLINE
# ==============================================================================
S = Sculpt("Head_oval.002")
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)

neck_fade = sstep(0.660, 0.680, z)
neck_fade[S.boundary] = 0.0

d_eye = np.sqrt(((ax - 0.0410) / 0.0225) ** 2 + ((z - 0.8012) / 0.0145) ** 2)
eye_rim_prot = np.where(y < -0.068, np.exp(-np.maximum(0.0, d_eye - 0.72) ** 2 / (0.28 ** 2)), 0.0)
front = sstep(-0.020, -0.085, y)

# --- 2A. Strong volume-preserving smooth across newly subdivided face ---
# Eliminates all old triangulation ripples, lip-edge micro-dimples, cheek dents, and jaw waves
w_face_smooth = sstep(-0.005, -0.045, y) * neck_fade * (1.0 - 0.90 * eye_rim_prot)
S.relax_tangent(w_face_smooth, iters=6, lam=0.35)
S.smooth(w_face_smooth, iters=12, lam=0.42, mu=-0.43, keep_boundary=True)
S.smooth_normal_only(w_face_smooth, iters=8, lam=0.40)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
front = sstep(-0.020, -0.085, y)

# --- 2B. BROW LINE: Clean Supraorbital Brow Ridge & Smooth Socket Blend ---
w_brow_ridge = ellip(np.column_stack([ax, y, z]), [0.035, -0.102, 0.822], [0.042, 0.032, 0.011]) * front
P[:, 1] -= 0.0018 * w_brow_ridge * (1.0 - 0.85 * eye_rim_prot)

# Smooth under-eye transition into upper cheek
w_ue = ellip(np.column_stack([ax, y, z]), [0.038, -0.100, 0.785], [0.026, 0.026, 0.011]) * front
P[:, 1] -= 0.0012 * w_ue * (1.0 - 0.88 * eye_rim_prot)

# --- 2C. NOSE & SEAMLESS NOSE-TO-FACE CONNECTION ---
# Straighten dorsal bridge cleanly from sellion (0.805) to tip (0.768)
in_br = sstep(0.765, 0.770, z) * (1.0 - sstep(0.803, 0.812, z))
br_t = np.clip((0.805 - z) / 0.037, 0.0, 1.0)
y_dorsum = -0.1112 - 0.0170 * br_t
w_br = in_br * np.exp(-((ax / 0.0085) ** 2)) * sstep(-0.100, -0.114, y)
P[:, 1] = P[:, 1] * (1.0 - 0.75 * w_br) + y_dorsum * (0.75 * w_br)

# Crisp rounded tip
w_tip = ellip(np.column_stack([ax, y, z]), [0.0, -0.126, 0.7675], [0.0105, 0.014, 0.0075]) * front
P[:, 1] -= 0.0020 * w_tip

# Symmetrical, cleanly rounded alar wings blending smoothly into cheek & upper lip
w_ala = ellip(np.column_stack([ax, y, z]), [0.0155, -0.114, 0.7630], [0.0075, 0.012, 0.0062]) * front
P[:, 0] += sx * 0.0016 * w_ala
P[:, 1] -= 0.0018 * w_ala

# Gentle nostril underside recess
w_nost = ellip(np.column_stack([ax, y, z]), [0.0085, -0.116, 0.7590], [0.0045, 0.0075, 0.0030]) * front
P[:, 2] += 0.0012 * w_nost

# --- 2D. SILKY-SMOOTH LIPS (Cupid's Bow Upper Lip, Rounded Lower Lip) ---
mouth_half_w = 0.0290
z_seam = 0.7295 + 0.0014 * np.minimum(1.0, (ax / mouth_half_w) ** 2)
dz_lip = z - z_seam
wx_lip = np.maximum(0.0, 1.0 - (ax / mouth_half_w) ** 2)
lip_front = sstep(-0.088, -0.106, y)

# Philtrum subtle depression & columns
w_phil = np.exp(-((ax / 0.0040) ** 2)) * np.exp(-(((z - 0.744) / 0.0075) ** 2)) * lip_front
P[:, 1] += 0.0012 * w_phil

# Upper lip bow with crisp Cupid's bow peaks
cupid = 0.85 + 0.22 * np.exp(-(((ax - 0.0070) / 0.0048) ** 2))
ul_v = np.exp(-(((dz_lip - 0.0046) / 0.0036) ** 2))
P[:, 1] -= 0.0030 * ul_v * (wx_lip ** 0.60) * cupid * lip_front

# Lower lip rounded pillow
ll_v = np.exp(-(((dz_lip + 0.0054) / 0.0044) ** 2))
P[:, 1] -= 0.0034 * ll_v * (wx_lip ** 0.68) * lip_front

# Clean horizontal lip parting crease
seam_v = np.exp(-((dz_lip / 0.0015) ** 2))
P[:, 1] += 0.0020 * seam_v * (wx_lip ** 0.55) * lip_front

# Clear mentolabial crease above chin
ml_v = np.exp(-(((dz_lip + 0.0148) / 0.0048) ** 2)) * np.exp(-((ax / 0.022) ** 2)) * lip_front
P[:, 1] += 0.0022 * ml_v

# --- 2E. CLEAN, CONTINUOUS MASCULINE JAWLINE & CHIN ---
# Taper lower cheeks / jaw corners cleanly inward so front silhouette is sleek
w_jtaper = ellip(np.column_stack([ax, y, z]), [0.056, -0.048, 0.710], [0.026, 0.050, 0.024]) * neck_fade
P[:, 0] -= sx * 0.0028 * w_jtaper

# Smooth continuous mandibular ridge from gonial angle to chin
t_j = np.clip((ax - 0.015) / 0.048, 0.0, 1.0)
z_jcurve = 0.691 + 0.024 * (t_j ** 1.25)
y_jcurve = -0.106 + 0.098 * (t_j ** 1.15)
d_j = np.sqrt(((z - z_jcurve) / 0.014) ** 2 + ((y - y_jcurve) / 0.030) ** 2)
w_jline = np.exp(-(d_j ** 2)) * sstep(0.016, 0.032, ax) * (1.0 - sstep(0.064, 0.078, ax)) * neck_fade
P[:, 0] += sx * 0.0014 * w_jline

# Final light polish & strict bilateral symmetry
w_pol = neck_fade * (1.0 - 0.92 * eye_rim_prot)
S.smooth_normal_only(w_pol * 0.65, iters=5, lam=0.32)
S.symmetrize(w=neck_fade, iters=3, f=0.5)
S.commit()
head_sym = S.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ==============================================================================
# 3. REBUILD jawOpen, mouthSmileLeft, mouthSmileRight ON DENSE BASIS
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
# 4. RE-PROJECT C2 BROWS_SCULPTED ONTO DENSE FOREHEAD
# ==============================================================================
old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

NU, NV = 72, 11

def brow_curve_c2(u):
    x_b = 0.0145 + 0.0535 * u
    z_b = 0.8184 + 0.0044 * np.sin(math.pi * (u ** 0.85)) - 0.0028 * (u ** 1.8)
    h_b = 0.0068 * (1.0 - 0.72 * (u ** 2.2)) + 0.0008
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

me_b = bpy.data.meshes.new("Brows_Sculpted_c2_dense")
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

print(f"[resculpt_dense_face] Done! Head verts: {len(head.data.vertices)}, sym: {head_sym}")
