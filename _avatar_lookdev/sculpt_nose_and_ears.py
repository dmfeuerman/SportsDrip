"""
Pass 2 of dedicated NOSE + ANATOMICAL EARS refinement:
  - Nose: keeps the clean straight profile & upward columella from Pass 1,
    gently rounds the front tip and softly defines symmetrical alar wings.
  - Ears: widens front-to-back proportion (+18% in Y) to match Target profile,
    eliminates the lateral antihelix spike completely with smooth radial falloff
    and Taubin polish, and keeps crisp rolled helix, crus of helix, scapha,
    antihelix Y-fold, triangular fossa, concha bowl, tragus, antitragus, and
    tucked earlobe with a 100% smooth oval Front & Back silhouette.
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

# Keep upper body pose zeroed
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

# ==============================================================================
# 1. GENTLE FRONT-VIEW NOSE TIP ROUNDING & ALAR WING BALANCE
# ==============================================================================
S = Sculpt("Head_oval.002")
P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
front = sstep(-0.095, -0.110, y)

# Softly round the sharp bottom corners of the nose tip in front view
w_tip_round = ellip(np.column_stack([ax, y, z]), [0.0, -0.123, 0.766], [0.013, 0.014, 0.0085]) * front
S.smooth_normal_only(w_tip_round, iters=5, lam=0.35)

P = S.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)
sx = np.where(x >= 0.0, 1.0, -1.0)
front = sstep(-0.095, -0.110, y)

# Gently fuller rounded alar wings (nostrils) for clean balanced front view
w_ala2 = ellip(np.column_stack([ax, y, z]), [0.0160, -0.114, 0.7630], [0.0072, 0.011, 0.0058]) * front
P[:, 0] += sx * 0.0014 * w_ala2
P[:, 1] -= 0.0015 * w_ala2

# Symmetrize nose region
w_nsym = ellip(np.column_stack([ax, y, z]), [0.0, -0.116, 0.772], [0.028, 0.028, 0.032]) * front
S.symmetrize(w=w_nsym, iters=2, f=0.5)
S.commit()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ==============================================================================
# 2. BUILD SPIKE-FREE, PROPORTIONALLY EXACT ANATOMICAL 3D EAR
# ==============================================================================
old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

def dist_to_polyline(U, V, pts):
    dmin = np.full_like(U, 1e9, dtype=np.float64)
    for k in range(len(pts) - 1):
        x0, y0 = pts[k]
        x1, y1 = pts[k + 1]
        dx, dy = x1 - x0, y1 - y0
        l2 = dx * dx + dy * dy + 1e-12
        t = np.clip(((U - x0) * dx + (V - y0) * dy) / l2, 0.0, 1.0)
        px = x0 + t * dx
        py = y0 + t * dy
        d = np.sqrt((U - px) ** 2 + (V - py) ** 2)
        dmin = np.minimum(dmin, d)
    return dmin

def gauss_ridge(d, w):
    return np.exp(-((d / w) ** 2))

def build_anatomical_ear_left():
    N_ANG = 72
    N_RAD = 24

    def ang_diff(t, c):
        return np.arctan2(np.sin(t - c), np.cos(t - c))

    def ear_outline(theta):
        cu = np.cos(theta)
        sv = np.sin(theta)
        # Clean C-infinity periodic anatomical ear contour (zero discontinuity at theta=0!)
        u = 0.68 * cu
        v = 1.00 * sv
        # Gentle upper-back sweep (helix dome)
        u += 0.12 * np.exp(-(ang_diff(theta, 0.85) ** 2) / 0.65)
        v += 0.04 * np.exp(-(ang_diff(theta, 1.35) ** 2) / 0.50)
        # Softly narrower tucked earlobe at bottom
        lobe_w = np.exp(-(ang_diff(theta, -1.57) ** 2) / 0.42)
        u *= (1.0 - 0.24 * lobe_w)
        u -= 0.06 * lobe_w
        # Gentle front tuck toward cheek
        u += 0.08 * np.exp(-(ang_diff(theta, math.pi) ** 2) / 0.45)
        return u, v

    thetas = np.linspace(0.0, 2.0 * math.pi, N_ANG, endpoint=False)
    r_fracs = np.linspace(0.0, 1.0, N_RAD)
    eu, ev = ear_outline(thetas)

    def ear_heights(U, V, R):
        # Smooth radial envelope: 1.0 in interior, smoothly 0.0 at R=1.0 rim so ZERO spikes ever poke out!
        env = np.clip(1.0 - (R ** 2.6), 0.0, 1.0) ** 0.65

        # 1. Rolled Outer Helix + Crus of Helix
        helix_pts = [
            (-0.12, 0.05),   # crus of helix inside concha
            (-0.32, 0.15),
            (-0.46, 0.36),
            (-0.44, 0.66),
            (-0.24, 0.86),
            (0.04, 0.93),
            (0.32, 0.85),
            (0.54, 0.62),
            (0.62, 0.28),
            (0.58, -0.08),
            (0.46, -0.42),
            (0.28, -0.70),
        ]
        d_helix = dist_to_polyline(U, V, helix_pts)
        # Helix sits slightly inside rim with smooth rounded roll
        helix_h = 0.0052 * gauss_ridge(d_helix, 0.145) * (0.35 + 0.65 * env)

        # 2. Scapha (clean groove inside upper & rear helix)
        scapha_pts = [
            (-0.20, 0.64),
            (0.04, 0.72),
            (0.28, 0.62),
            (0.42, 0.34),
            (0.42, -0.04),
            (0.32, -0.36),
        ]
        d_scapha = dist_to_polyline(U, V, scapha_pts)
        scapha_h = -0.0034 * gauss_ridge(d_scapha, 0.125) * env

        # 3. Antihelix + Y-Split (kept cleanly lower than helix so it NEVER pokes out in Front/Back!)
        anti_main = [
            (0.00, -0.44),
            (0.18, -0.26),
            (0.26, 0.00),
            (0.22, 0.26),
        ]
        anti_sup = [
            (0.22, 0.26),
            (0.14, 0.50),
            (0.00, 0.65),
        ]
        anti_inf = [
            (0.22, 0.26),
            (0.02, 0.34),
            (-0.22, 0.34),
        ]
        anti_h = (
            0.0038 * gauss_ridge(dist_to_polyline(U, V, anti_main), 0.145)
            + 0.0028 * gauss_ridge(dist_to_polyline(U, V, anti_sup), 0.135)
            + 0.0032 * gauss_ridge(dist_to_polyline(U, V, anti_inf), 0.125)
        ) * env

        # 4. Triangular Fossa
        tri_h = -0.0030 * np.exp(-(((U + 0.08) / 0.16) ** 2 + ((V - 0.48) / 0.13) ** 2)) * env

        # 5. Deep Concha Bowl (Cavum + Cymba)
        cavum_h = -0.0068 * np.exp(-(((U + 0.12) / 0.23) ** 2 + ((V + 0.14) / 0.23) ** 2)) * env
        cymba_h = -0.0044 * np.exp(-(((U + 0.12) / 0.19) ** 2 + ((V - 0.22) / 0.12) ** 2)) * env

        # 6. Tragus, Antitragus & Intertragic Notch
        tragus_h = 0.0046 * np.exp(-(((U + 0.44) / 0.13) ** 2 + ((V + 0.16) / 0.18) ** 2)) * env
        antitrag_h = 0.0032 * np.exp(-(((U + 0.04) / 0.14) ** 2 + ((V + 0.48) / 0.12) ** 2)) * env
        notch_h = -0.0038 * np.exp(-(((U + 0.25) / 0.11) ** 2 + ((V + 0.44) / 0.13) ** 2)) * env

        # 7. Soft fleshy Earlobe (Lobule)
        lobe_h = 0.0034 * np.exp(-(((U + 0.02) / 0.34) ** 2 + ((V + 0.76) / 0.24) ** 2)) * (0.4 + 0.6 * env)

        # Gentle anatomical outward cup (tucked at front & lobe, softly open at upper-rear helix)
        flare = 0.0045 + 0.0085 * sstep(-0.55, 0.68, U) * (0.48 + 0.52 * sstep(-0.85, 0.45, V))

        relief = helix_h + scapha_h + anti_h + tri_h + cavum_h + cymba_h + tragus_h + antitrag_h + notch_h + lobe_h
        h_lat = flare + relief

        # Smooth convex rear surface + front medial root embedded into skull
        rim_pill = np.sqrt(np.clip(1.0 - (R ** 4), 0.0, 1.0))
        back_thick = (0.0036 + 0.0020 * (1.0 - R ** 2)) * rim_pill
        root_embed = 0.0080 * sstep(0.12, -0.45, U) * (1.0 - 0.35 * np.abs(V))
        h_med = flare - back_thick - root_embed
        h_med = np.minimum(h_med, h_lat - 0.0014 * rim_pill)
        return h_lat, h_med

    verts = []
    h_l0, h_m0 = ear_heights(np.array([0.0]), np.array([0.0]), np.array([0.0]))
    verts.append((float(h_l0[0]), 0.0, 0.0))

    for ir in range(1, N_RAD - 1):
        rf = r_fracs[ir]
        U = rf * eu; V = rf * ev; R = np.full(N_ANG, rf)
        hl, _ = ear_heights(U, V, R)
        for ia in range(N_ANG):
            verts.append((float(hl[ia]), float(U[ia]), float(V[ia])))

    rim_start = len(verts)
    hl_rim, hm_rim = ear_heights(eu, ev, np.ones(N_ANG))
    h_rim = 0.5 * (hl_rim + hm_rim)
    for ia in range(N_ANG):
        verts.append((float(h_rim[ia]), float(eu[ia]), float(ev[ia])))

    back_start = len(verts)
    for ir in range(N_RAD - 2, 0, -1):
        rf = r_fracs[ir]
        U = rf * eu; V = rf * ev; R = np.full(N_ANG, rf)
        _, hm = ear_heights(U, V, R)
        for ia in range(N_ANG):
            verts.append((float(hm[ia]), float(U[ia]), float(V[ia])))

    back_center = len(verts)
    verts.append((float(h_m0[0]), 0.0, 0.0))

    faces = []
    for ia in range(N_ANG):
        ib = (ia + 1) % N_ANG
        faces.append([0, 1 + ia, 1 + ib])

    n_front_rings = N_RAD - 2
    for r in range(n_front_rings):
        ring_a = 1 + r * N_ANG
        ring_b = rim_start if (r == n_front_rings - 1) else (1 + (r + 1) * N_ANG)
        for ia in range(N_ANG):
            ib = (ia + 1) % N_ANG
            faces.append([ring_a + ia, ring_b + ia, ring_b + ib, ring_a + ib])

    for r in range(n_front_rings):
        ring_a = rim_start if (r == 0) else (back_start + (r - 1) * N_ANG)
        ring_b = back_start + r * N_ANG
        for ia in range(N_ANG):
            ib = (ia + 1) % N_ANG
            faces.append([ring_a + ia, ring_b + ia, ring_b + ib, ring_a + ib])

    last_back_ring = back_start + (n_front_rings - 1) * N_ANG
    for ia in range(N_ANG):
        ib = (ia + 1) % N_ANG
        faces.append([last_back_ring + ia, back_center, last_back_ring + ib])

    V_arr = np.array(verts, dtype=np.float64)

    # Scale to Target anatomical proportions:
    # Height ~72 mm (z in [0.750, 0.822]), width front-to-back ~47 mm (fuller natural profile!)
    V_arr[:, 1] *= 0.0305
    V_arr[:, 2] *= 0.0365

    # Tilt top of ear gently back by 14 deg
    ang_x = math.radians(-14.0)
    cx, sx_r = math.cos(ang_x), math.sin(ang_x)
    y_old = V_arr[:, 1].copy()
    z_old = V_arr[:, 2].copy()
    V_arr[:, 1] = cx * y_old - sx_r * z_old
    V_arr[:, 2] = sx_r * y_old + cx * z_old

    # Place Z (bottom lobe 0.750, top helix ~0.822) and Y (0.015)
    V_arr[:, 2] += 0.750 - V_arr[:, 2].min()
    V_arr[:, 1] += 0.015 - 0.5 * (V_arr[:, 1].min() + V_arr[:, 1].max())

    # Light Laplacian polish on V_arr via adjacency to make every fold silky smooth
    adj = [set() for _ in range(len(V_arr))]
    for f in faces:
        nf = len(f)
        for k in range(nf):
            a, b = f[k], f[(k + 1) % nf]
            adj[a].add(b); adj[b].add(a)
    adj_list = [list(s) for s in adj]
    for it in range(4):
        lam = 0.35 if (it % 2 == 0) else -0.32
        V_next = V_arr.copy()
        for i in range(len(V_arr)):
            if adj_list[i]:
                V_next[i] = V_arr[i] + lam * (V_arr[adj_list[i]].mean(0) - V_arr[i])
        V_arr = V_next

    # Anchor X snugly against sculpted head surface
    hit = bvh_head.ray_cast(Vector((0.30, 0.008, 0.786)), Vector((-1, 0, 0)), 1.0)
    x_head = hit[0].x if hit[0] is not None else 0.091
    V_arr[:, 0] += (x_head - 0.0015)

    return V_arr, faces

VL, FL = build_anatomical_ear_left()
VR = VL * np.array([-1.0, 1.0, 1.0])
nL = len(VL)
FR = [[idx + nL for idx in f[::-1]] for f in FL]

V_both = np.vstack([VL, VR])
F_both = FL + FR

me_new = bpy.data.meshes.new("Head_Ears_Anatomical_v2")
me_new.from_pydata([tuple(p) for p in V_both], [], F_both)
bm_e = bmesh.new()
bm_e.from_mesh(me_new)
bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
bm_e.to_mesh(me_new)
bm_e.free()

skin_mat = bpy.data.materials.get("skin.041")
if skin_mat:
    me_new.materials.append(skin_mat)
me_new.polygons.foreach_set("use_smooth", np.ones(len(me_new.polygons), dtype=bool))
if "Color" not in me_new.color_attributes:
    ca = me_new.color_attributes.new("Color", 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set("color", np.ones(len(me_new.loops) * 4, dtype=np.float32))
me_new.update()

ears.data = me_new
g_head = ears.vertex_groups.get("Head") or ears.vertex_groups.new(name="Head")
g_head.add(list(range(len(me_new.vertices))), 1.0, 'REPLACE')

rig.data.pose_position = old_pp
for bname in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
    pb = rig.pose.bones.get(bname)
    if pb:
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
bpy.context.view_layer.update()

print(f"[sculpt_nose_and_ears v2] Done! L ear X: [{VL[:,0].min():.4f}, {VL[:,0].max():.4f}], Y: [{VL[:,1].min():.4f}, {VL[:,1].max():.4f}]")
