"""
Resculpt Head_oval.002, Head_Ears_Sculpted, and Brows_Sculpted to closely match
ALL FIVE panels of the AFTER (RESCULPTED MODEL) sheet (967A580D):
  1. FULL HEAD: Smooth oval jaw, full youthful cheeks, rounded chin (no shelf).
  2. EYE & EYEBROW: Sleek tapered eyebrows sitting cleanly along brow ridge.
  3. NOSE: Straight refined bridge, pulled-back gently rounded/upturned tip (no beak), neat alae.
  4. MOUTH & LIPS: Fuller Cupid's-bow upper lip, plump rounded lower lip, clean parting line & mentolabial curve.
  5. EAR: Sleeker in front view, crisp rolled C-helix + Y-antihelix + deep concha + tragus in profile.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Euler
from mathutils.kdtree import KDTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
BLEND_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.blend")

# Clean up any leftover temp objects from prior interrupted export
for stray in ("Icosphere.001", "Icosphere.002", "Avatar.003"):
    obj = bpy.data.objects.get(stray)
    if obj:
        bpy.data.objects.remove(obj, do_unlink=True)

rig = bpy.data.objects.get("BaseAvatar_Rig")
head = bpy.data.objects.get("Head_oval.002")
ears = bpy.data.objects.get("Head_Ears_Sculpted")
brows = bpy.data.objects.get("Brows_Sculpted")

if not (rig and head):
    raise RuntimeError("Missing BaseAvatar_Rig or Head_oval.002")

# Warm uniform Pixar skin (clean, no normal map)
skin_mat = bpy.data.materials.get("skin.041")
if skin_mat and skin_mat.use_nodes:
    bsdf = skin_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.85, 0.59, 0.44, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.46

pb = rig.pose.bones["Head"]
rb = rig.data.bones["Head"]
head_to_world = rig.matrix_world @ pb.matrix @ rb.matrix_local.inverted()
world_to_head = head_to_world.inverted()

sk = head.data.shape_keys
basis = sk.key_blocks["Basis"]
n_verts = len(basis.data)

adj = [[] for _ in range(n_verts)]
for e in head.data.edges:
    a, b = e.vertices[0], e.vertices[1]
    adj[a].append(b)
    adj[b].append(a)

bm_tmp = bmesh.new()
bm_tmp.from_mesh(head.data)
bm_tmp.verts.ensure_lookup_table()
is_boundary = [v.is_boundary for v in bm_tmp.verts]
bm_tmp.free()

wpts = [head_to_world @ basis.data[i].co for i in range(n_verts)]

EYE_L = Vector((0.0315, -0.106, 1.622))
EYE_R = Vector((-0.0315, -0.106, 1.622))

def eye_protect(p):
    if p.y > -0.070:
        return 0.0
    d = min(
        math.hypot((p.x - EYE_L.x) / 0.022, (p.z - EYE_L.z) / 0.015),
        math.hypot((p.x - EYE_R.x) / 0.022, (p.z - EYE_R.z) / 0.015),
    )
    return math.exp(-((max(0.0, d - 0.55) / 0.40) ** 2))

# ==============================================================================
# 1. FEATURE RESCULPT MATCHING AFTER SHEET (Nose, Lips, Chin, Jaw, Cheeks)
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    if z < 1.495:
        continue
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    front = max(0.0, min(1.0, (-0.035 - y) / 0.075))
    neck_fade = max(0.0, min(1.0, (z - 1.495) / 0.022))

    # A. NOSE (Pull back overly protruding/beaked tip + lift slightly + clean straight bridge + neat alae)
    if 1.576 <= z <= 1.644 and ax < 0.030 and y < -0.100:
        # Pull overly protruding nose tip BACK (+Y) and slightly UP (+Z) to eliminate beak look
        tip_w = math.exp(-((ax / 0.014) ** 2)) * math.exp(-(((z - 1.590) / 0.013) ** 2)) * max(0.0, min(1.0, (-0.118 - y) / 0.025))
        p.y += 0.0085 * tip_w
        p.z += 0.0028 * tip_w

        # Refine & straighten nasal bridge (smooth gentle slope from glabella to tip)
        br_w = math.exp(-((ax / 0.0095) ** 2)) * math.exp(-(((z - 1.615) / 0.018) ** 2)) * max(0.0, min(1.0, (-0.110 - y) / 0.020))
        p.y += 0.0020 * br_w

        # Neat symmetrical nostril wings (alae) at |x| ~ 0.013, z ~ 1.588
        ala_w = math.exp(-(((ax - 0.0135) / 0.0055) ** 2)) * math.exp(-(((z - 1.588) / 0.0055) ** 2)) * front
        p.x += sx * 0.0014 * ala_w
        p.y -= 0.0018 * ala_w

    # B. MOUTH & LIPS (Fuller, sculpted Cupid's-bow upper lip + plump lower lip + clean mentolabial dip)
    if 1.534 <= z <= 1.582 and ax < 0.036 and y < -0.095:
        mouth_hw = 0.0275
        wx = max(0.0, 1.0 - (ax / mouth_hw) ** 2)
        # Subtle pleasant horizontal smile curve at corners
        z_seam = 1.5585 + 0.0022 * min(1.0, (ax / mouth_hw) ** 2.2)
        dz = z - z_seam

        # Philtrum soft vertical dimple above Cupid's bow
        phil_w = math.exp(-((ax / 0.0045) ** 2)) * math.exp(-(((dz - 0.0115) / 0.0055) ** 2)) * front
        p.y += 0.0014 * phil_w

        # Upper lip: fuller projection with crisp Cupid's bow peaks at |x| ~ 0.0065
        cupid = 0.86 + 0.24 * math.exp(-(((ax - 0.0065) / 0.0048) ** 2))
        ul_v = math.exp(-(((dz - 0.0048) / 0.0038) ** 2))
        p.y -= 0.0058 * ul_v * (wx ** 0.65) * cupid * front
        p.z += 0.0008 * ul_v * (wx ** 0.70) * front

        # Lower lip: plump, smooth rounded pillow projecting cleanly in profile
        ll_v = math.exp(-(((dz + 0.0056) / 0.0046) ** 2))
        p.y -= 0.0064 * ll_v * (wx ** 0.70) * front
        p.z -= 0.0006 * ll_v * (wx ** 0.75) * front

        # Clean horizontal parting line between lips
        seam_v = math.exp(-((dz / 0.0016) ** 2))
        p.y += 0.0026 * seam_v * (wx ** 0.65) * front

        # Soft mentolabial hollow below lower lip (creates clean profile S-curve into chin!)
        ml_v = math.exp(-(((dz + 0.0140) / 0.0050) ** 2))
        p.y += 0.0030 * ml_v * (wx ** 0.75) * front

    # C. CHIN & JAWLINE (Smooth rounded chin in front & profile, clean handsome jaw angle)
    if 1.498 <= z <= 1.546 and ax < 0.050 and y < -0.045:
        # Round chin front cleanly & lift any flat drooping bottom shelf
        chin_c = math.exp(-((ax / 0.022) ** 2)) * math.exp(-(((z - 1.522) / 0.014) ** 2)) * front
        p.y -= 0.0022 * chin_c
        # Smooth out bottom-front sharp corner
        chin_bot = math.exp(-((ax / 0.030) ** 2)) * math.exp(-(((z - 1.509) / 0.009) ** 2)) * neck_fade
        p.z += 0.0030 * chin_bot
        p.y += 0.0025 * chin_bot

    # Soft full cheeks & smooth jawline transition (eliminates gaunt sub-cheek shadows)
    if 1.530 <= z <= 1.610 and 0.022 <= ax <= 0.082 and y < -0.020:
        ck_w = math.exp(-(((ax - 0.048) / 0.022) ** 2)) * math.exp(-(((z - 1.568) / 0.028) ** 2)) * front
        p.y -= 0.0036 * ck_w
        p.x += sx * 0.0020 * ck_w

# 10 smooth polishing passes + exact bilateral symmetry pass
for _ in range(10):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.020))
        ep = eye_protect(p)
        # Keep lip ridge crisp while smoothing everything else silky-smooth
        lip_p = math.exp(-((p.x / 0.025) ** 2 + ((p.z - 1.5585) / 0.009) ** 2)) if p.y < -0.105 else 0.0
        w_s = 0.28 * neck_fade * (1.0 - 0.92 * ep) * (1.0 - 0.45 * lip_p)
        avg = sum((wpts[j] for j in adj[i]), Vector((0, 0, 0))) / len(adj[i])
        next_w[i] = p.lerp(avg, w_s)
    wpts = next_w

kd = KDTree(n_verts)
for i, p in enumerate(wpts):
    kd.insert(p, i)
kd.balance()
sym_wpts = [p.copy() for p in wpts]
for i, p in enumerate(wpts):
    if is_boundary[i] or p.z < 1.498:
        continue
    neck_fade = max(0.0, min(1.0, (p.z - 1.498) / 0.022))
    co, idx, dist = kd.find(Vector((-p.x, p.y, p.z)))
    if dist < 0.018:
        sym_wpts[i] = p.lerp(Vector((-co.x, co.y, co.z)), 0.5 * neck_fade)
wpts = sym_wpts

# Write Basis + propagate to buildSlim/buildBroad/frameFem + rebuild jawOpen/smile
deltas_local = []
for i in range(n_verts):
    new_co = world_to_head @ wpts[i]
    deltas_local.append(new_co - basis.data[i].co)
    basis.data[i].co = new_co

for kb_name in ("buildSlim", "buildBroad", "frameFem", "lipsFull", "mouthWide"):
    kb = sk.key_blocks.get(kb_name)
    if kb:
        for i in range(n_verts):
            kb.data[i].co = kb.data[i].co + deltas_local[i]

kb_jaw = sk.key_blocks["jawOpen"]
kb_smile_l = sk.key_blocks["mouthSmileLeft"]
kb_smile_r = sk.key_blocks["mouthSmileRight"]
lip_z_center = 1.5585
mouth_half_w = 0.0270

def lip_seam_z(x):
    t = min(1.0, abs(x) / mouth_half_w)
    return lip_z_center + 0.0022 * (t ** 2.2)

for i in range(n_verts):
    p = wpts[i].copy()
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    if y > -0.02 or z < 1.485 or z > 1.595:
        kb_jaw.data[i].co = basis.data[i].co.copy()
        kb_smile_l.data[i].co = basis.data[i].co.copy()
        kb_smile_r.data[i].co = basis.data[i].co.copy()
        continue
    z_seam = lip_seam_z(x)
    dz = z - z_seam
    wx = max(0.0, 1.0 - (ax / mouth_half_w) ** 2)
    front_mask = max(0.0, min(1.0, (-0.065 - y) / 0.045))
    p_jaw = p.copy()
    if front_mask > 0.0:
        if wx > 0.01 and abs(dz) < 0.0080:
            cav_z = math.exp(-((abs(dz) / 0.0046) ** 2.6))
            p_jaw.y += 0.056 * cav_z * (wx ** 0.50) * front_mask
            p_jaw.z -= 0.007 * cav_z * (wx ** 0.50) * front_mask
        if 0.0010 <= dz < 0.018:
            ul_v = math.exp(-((dz - 0.0055) / 0.0060) ** 2)
            p_jaw.z += 0.0032 * ul_v * (wx ** 0.8) * front_mask
            p_jaw.y -= 0.0020 * ul_v * (wx ** 0.8) * front_mask
        if dz < 0.0012:
            below_seam = max(0.0, min(1.0, (0.0012 - dz) / 0.0045))
            below_seam = below_seam * below_seam * (3.0 - 2.0 * below_seam)
            jaw_w = below_seam * math.exp(-((ax / 0.056) ** 2.2)) * max(0.0, min(1.0, (-0.035 - y) / 0.065)) * max(0.0, min(1.0, (z - 1.488) / 0.028))
            ll_extra = math.exp(-((dz + 0.0065) / 0.0075) ** 2) * (wx ** 0.75) * front_mask
            p_jaw.z -= 0.021 * jaw_w + 0.007 * ll_extra
            p_jaw.y += 0.0045 * jaw_w
        if abs(dz) < 0.015 and ax > 0.014:
            corner_t = math.exp(-((ax - mouth_half_w) / 0.010) ** 2) * math.exp(-(dz / 0.009) ** 2) * front_mask
            sx = 1.0 if x >= 0 else -1.0
            p_jaw.x -= sx * 0.0018 * corner_t
            p_jaw.z -= 0.0025 * corner_t
    kb_jaw.data[i].co = world_to_head @ p_jaw

    for is_left, kb_sm in ((True, kb_smile_l), (False, kb_smile_r)):
        p_sm = p.copy()
        side_sign = 1.0 if is_left else -1.0
        if x * side_sign > -0.008 and front_mask > 0.0:
            side_fade = max(0.0, min(1.0, (x * side_sign + 0.008) / 0.018))
            w_sm = side_fade * math.exp(-((abs(x) - mouth_half_w) / 0.016) ** 2) * math.exp(-(dz / 0.013) ** 2) * front_mask
            p_sm.x += side_sign * 0.0065 * w_sm
            p_sm.z += 0.0078 * w_sm
            p_sm.y += 0.0050 * w_sm
        kb_sm.data[i].co = world_to_head @ p_sm

kb_jaw.value = 0.0
kb_smile_l.value = 0.0
kb_smile_r.value = 0.0
head.data.update()

# ==============================================================================
# 2. REFINE EYEBROWS (Sleek tapered Pixar brows hugging the brow ridge)
# ==============================================================================
if brows and brows.type == 'MESH':
    # Build clean sleek tapered brows projected right onto the forehead/brow surface
    bm_b = bmesh.new()
    for side_sign in (1.0, -1.0):
        # 14 stations along brow arc from inner (x=0.013) to outer tail (x=0.060)
        n_seg = 14
        ring_n = 8
        rings = []
        for s in range(n_seg + 1):
            t = s / n_seg
            # X from inner brow to outer tail
            bx = side_sign * (0.0135 + 0.0475 * t)
            # Gentle handsome arch peaking at t ~ 0.65 then tapering slightly down
            bz = 1.6535 + 0.0075 * math.sin(math.pi * (t ** 0.85)) - 0.0025 * (t ** 2)
            # Sample forehead surface Y right behind (bx, bz) so brow hugs skull cleanly!
            near_f = [p.y for p in wpts if abs(p.x - bx) < 0.008 and abs(p.z - bz) < 0.008 and p.y < -0.05]
            by = (min(near_f) - 0.0012) if near_f else (-0.118 + 0.025 * (t ** 1.8))

            # Cross-section height & thickness: fuller inner-to-mid, sleek taper at outer tail
            h_rad = 0.0046 * (1.0 - 0.62 * (t ** 1.6)) * (0.82 + 0.18 * math.sin(math.pi * t))
            y_rad = 0.0022 * (1.0 - 0.55 * (t ** 1.5))
            if s == 0 or s == n_seg:
                h_rad *= 0.35
                y_rad *= 0.45

            ring = []
            for k in range(ring_n):
                ang = (2.0 * math.pi * k) / ring_n
                dz_r = h_rad * math.sin(ang)
                dy_r = y_rad * math.cos(ang)
                wp = Vector((bx, by + dy_r, bz + dz_r))
                ring.append(bm_b.verts.new(world_to_head @ wp))
            rings.append(ring)

        for s in range(n_seg):
            r0, r1 = rings[s], rings[s + 1]
            for k in range(ring_n):
                kn = (k + 1) % ring_n
                verts_f = [r0[k], r0[kn], r1[kn], r1[k]]
                if side_sign < 0:
                    verts_f.reverse()
                bm_b.faces.new(verts_f)
        # Cap ends
        f0 = list(rings[0])
        f1 = list(rings[-1])
        if side_sign > 0:
            f0.reverse()
        else:
            f1.reverse()
        bm_b.faces.new(f0)
        bm_b.faces.new(f1)

    bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)
    bm_b.to_mesh(brows.data)
    bm_b.free()
    for poly in brows.data.polygons:
        poly.use_smooth = True
    brows.vertex_groups.clear()
    vg_b = brows.vertex_groups.new(name="Head")
    vg_b.add(list(range(len(brows.data.vertices))), 1.0, 'REPLACE')
    brows.data.update()

# ==============================================================================
# 3. CRISP ANATOMICAL PIXAR EARS (Matching AFTER EAR Front & Profile!)
# ==============================================================================
ear_z_center = 1.615
ear_y_center = -0.003
side_xs = [p.x for p in wpts if p.x > 0 and abs(p.y - ear_y_center) < 0.020 and abs(p.z - ear_z_center) < 0.025]
head_side_x = max(side_xs) if side_xs else 0.104

def build_after_sheet_ear(side_sign=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=56, v_segments=40, radius=1.0)

    half_y = 0.0185   # ~3.7 cm front-to-back
    half_z = 0.0300   # ~6.0 cm top-to-bottom
    half_x = 0.0072   # sleek thickness (matches AFTER front view!)

    for vert in bm.verts:
        xs, ys, zs = vert.co.x, vert.co.y, vert.co.z

        width_scale = 1.0 + 0.14 * max(0.0, zs) - 0.34 * max(0.0, -zs)
        y_local = ys * half_y * width_scale + 0.0030 * zs
        z_local = zs * half_z
        r_face = math.hypot(ys, zs)

        x_local = xs * half_x

        if xs > 0:
            # 1. Crisp rolled outer C-helix rim (thin, defined, wraps top + back + lower back)
            helix_ang = max(0.0, min(1.0, (ys + 0.38) / 0.45))
            helix_top = max(0.0, min(1.0, (zs + 0.15) / 0.45))
            helix_mask = max(helix_ang, helix_top * 0.90)
            helix_ring = math.exp(-(((r_face - 0.83) / 0.11) ** 2))
            x_local += 0.0076 * helix_ring * helix_mask * (xs ** 0.65)

            # 2. Deep recessed concha bowl & scapha groove
            concha_d = math.hypot((ys + 0.02) / 0.48, (zs - 0.03) / 0.50)
            x_local -= 0.0145 * math.exp(-(concha_d ** 2.6)) * (xs ** 0.55)

            # Deep scapha groove between helix and antihelix
            scapha_d = math.hypot((ys - 0.34) / 0.14, (zs - 0.18) / 0.42)
            x_local -= 0.0055 * math.exp(-(scapha_d ** 2.2)) * (xs ** 0.65)

            # 3. Crisp curved Y-shaped antihelix ridge (matches AFTER EAR panel!)
            anti_main = math.hypot((ys - 0.16) / 0.15, (zs - 0.02) / 0.36)
            anti_top = math.hypot((ys - 0.06) / 0.24, (zs - 0.34) / 0.14)
            x_local += (0.0072 * math.exp(-(anti_main ** 2.0)) + 0.0045 * math.exp(-(anti_top ** 2.0))) * (xs ** 0.65)

            # 4. Crisp small tragus bump at front-lower opening
            tragus_d = math.hypot((ys + 0.58) / 0.15, (zs + 0.15) / 0.18)
            x_local += 0.0054 * math.exp(-(tragus_d ** 2.0)) * (xs ** 0.65)

            # 5. Neat rounded earlobe
            lobe_d = math.hypot((ys + 0.02) / 0.32, (zs + 0.78) / 0.20)
            x_local += 0.0024 * math.exp(-(lobe_d ** 2.0)) * (xs ** 0.8)
        else:
            attach_t = max(0.0, min(1.0, (0.20 - ys) / 0.85))
            x_local -= 0.0050 * attach_t * abs(xs)

        # Sleek closer-to-head front-view flare (matches AFTER FULL HEAD front!)
        vertical_tuck = 0.28 + 0.72 * max(0.0, min(1.0, (zs + 0.85) / 1.35))
        back_flare = max(0.0, (ys + 0.60) / 1.60) ** 1.15
        x_local += 0.0085 * back_flare * vertical_tuck
        lobe_in = max(0.0, (-zs - 0.30) / 0.70)
        x_local -= 0.0056 * (lobe_in ** 1.25)

        tilt = math.radians(-8.0)
        yt = y_local * math.cos(tilt) - z_local * math.sin(tilt)
        zt = y_local * math.sin(tilt) + z_local * math.cos(tilt)

        base_x = head_side_x - 0.0062
        world_p = Vector((
            side_sign * (base_x + x_local),
            ear_y_center + yt,
            ear_z_center + zt,
        ))
        vert.co = world_to_head @ world_p

    if side_sign < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.18, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

bm_ears = build_after_sheet_ear(1.0)
bm_right = build_after_sheet_ear(-1.0)
tmp_me = bpy.data.meshes.new("_tmp_ear_r")
bm_right.to_mesh(tmp_me)
bm_right.free()
bm_ears.from_mesh(tmp_me)
bpy.data.meshes.remove(tmp_me)

bm_ears.to_mesh(ears.data)
bm_ears.free()
for poly in ears.data.polygons:
    poly.use_smooth = True
    poly.material_index = 0
ears.vertex_groups.clear()
vg_h = ears.vertex_groups.new(name="Head")
vg_h.add(list(range(len(ears.data.vertices))), 1.0, 'REPLACE')
ears.data.update()

bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

# Frame Front View
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        r3d = area.spaces[0].region_3d
        r3d.view_perspective = 'PERSP'
        r3d.view_location = Vector((0.0, -0.02, 1.60))
        r3d.view_distance = 0.40
        r3d.view_rotation = Euler((math.radians(90), 0.0, 0.0), 'XYZ').to_quaternion()
        r3d.update()
        break
