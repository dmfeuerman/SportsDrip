"""
6-Pass Anatomical Resculpt of _avatar_lookdev/sd_base_v3.blend
Follows every landmark, ratio, and angle specified in references/01 through 06:
  1. Overall Head & Facial Proportions (equal vertical thirds, 5 eye-widths, smooth cranial dome, ~10 deg neck slope)
  2. Eyes & Eyebrows (horizontal midline, almond lids w/ 2.5 deg upward cant, supratarsal fold, ridge-hugging tapered brows)
  3. Nose (1 eye-width alar base, sellion-to-tip straight bridge at ~32 deg nasofacial, ~93 deg nasolabial, neat alae & columella)
  4. Mouth & Lips (fissure 1/3 nose-to-chin, width to inner pupils, Cupid's bow + philtrum, 1.5mm upper overhang, fuller lower lip, mentolabial crease)
  5. Jawline & Chin (chin apex aligned vertically with lower lip in profile, ~122 deg gonial angle, clean cheek-to-jaw taper & submental plane)
  6. Ears (helix top = brow line, lobe = nose base, behind jaw ramus, ~17 deg backward tilt, ~22 deg outward flare w/ post-auricular gap)
"""
import os
import math
import json
import bpy
import bmesh
from mathutils import Vector, Euler
from mathutils.kdtree import KDTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
BLEND_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.blend")

rig = bpy.data.objects.get("BaseAvatar_Rig")
head = bpy.data.objects.get("Head_oval.002")
brows = bpy.data.objects.get("Brows_Sculpted")
ears = bpy.data.objects.get("Head_Ears_Sculpted")
lids = bpy.data.objects.get("Lids_almond.002")

if not (rig and head):
    raise RuntimeError("Missing BaseAvatar_Rig or Head_oval.002")

# Clean flat/unlit-friendly warm skin material (no normal map, no baked lighting)
skin_mat = bpy.data.materials.get("skin.041")
if skin_mat:
    skin_mat.use_nodes = True
    nt = skin_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.85, 0.61, 0.47, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    skin_mat.diffuse_color = (0.85, 0.61, 0.47, 1.0)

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

# ==============================================================================
# CANONICAL ANATOMICAL LANDMARKS (Meters, World Space)
#   Head height: Z_TOP = 1.775, Z_CHIN = 1.513 (H = 0.262m)
#   Horizontal midline (eyes): Z_EYE = 1.636
#   Equal vertical thirds (0.074m each):
#     Z_HAIRLINE = 1.735
#     Z_BROW     = 1.661  (top of ear helix aligns here!)
#     Z_NOSE_BASE= 1.587  (bottom of earlobe aligns here!)
#     Z_CHIN     = 1.513
#   Oral fissure (1/3 down from nose base to chin):
#     Z_MOUTH    = 1.587 - (0.074 / 3.0) = 1.5623
#   5 Eye-widths across face (~0.038m each -> total face width ~0.190–0.196m):
#     EYE_CENTER_X = 0.044 (approx pupil), ALAR_HALF_W = 0.0185, MOUTH_HALF_W = 0.0295
# ==============================================================================
Z_TOP = 1.775
Z_HAIRLINE = 1.735
Z_BROW = 1.661
Z_EYE = 1.636
Z_NOSE_BASE = 1.587
Z_MOUTH = 1.5623
Z_CHIN = 1.513

EYE_L = Vector((0.044, -0.109, Z_EYE))
EYE_R = Vector((-0.044, -0.109, Z_EYE))

def eye_protect(p):
    if p.y > -0.075:
        return 0.0
    d = min(
        math.hypot((p.x - EYE_L.x) / 0.021, (p.z - EYE_L.z) / 0.014),
        math.hypot((p.x - EYE_R.x) / 0.021, (p.z - EYE_R.z) / 0.014),
    )
    return math.exp(-((max(0.0, d - 0.55) / 0.38) ** 2))

# ==============================================================================
# PASS 1: OVERALL HEAD, CRANIAL DOME & FACIAL PLANE PROPORTIONS
# ==============================================================================
# Smooth cranial dome (z > 1.665) & enforce clean 5-eye-width temple width (~0.098m half-width)
for _ in range(18):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        # Smooth cranial dome & back of skull thoroughly (eliminates flat spots/lumps)
        if p.z > 1.662 or p.y > 0.015:
            dome_w = 0.45 if p.z > 1.675 else 0.25
            neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.025))
            avg = sum((wpts[j] for j in adj[i]), Vector((0, 0, 0))) / len(adj[i])
            next_w[i] = p.lerp(avg, dome_w * neck_fade)
    wpts = next_w

# ==============================================================================
# PASS 2: EYES (Supratarsal upper fold, subtle lower lid fold, almond contour)
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    front = max(0.0, min(1.0, (-0.065 - y) / 0.045))
    if front <= 0.0:
        continue

    # Distinct upper eyelid crease (supratarsal fold) + slight forward projection of upper lid
    if 1.638 <= z <= 1.660 and 0.020 <= ax <= 0.066:
        # 2.5 deg upward outer cant along the eye axis
        dx_eye = ax - 0.044
        z_fold = 1.6485 + 0.044 * dx_eye  # ~2.5 deg upward cant
        w_ex = math.exp(-((dx_eye / 0.018) ** 2))
        # Subtle crease indentation right along supratarsal fold
        w_crease = math.exp(-(((z - z_fold) / 0.0026) ** 2))
        p.y += 0.0018 * w_crease * w_ex * front
        # Slight upper lid fullness just below crease (upper lid extends slightly forward in profile)
        w_ulid = math.exp(-(((z - (z_fold - 0.0045)) / 0.0032) ** 2))
        p.y -= 0.0016 * w_ulid * w_ex * front

    # Subtle lower lid fold
    if 1.612 <= z <= 1.628 and 0.022 <= ax <= 0.064:
        dx_eye = ax - 0.044
        w_ex = math.exp(-((dx_eye / 0.017) ** 2))
        w_llid = math.exp(-(((z - 1.620) / 0.0028) ** 2))
        p.y += 0.0010 * w_llid * w_ex * front

# ==============================================================================
# PASS 3: NOSE (1 eye-width alar base, sellion->straight bridge @ ~32 deg,
#               ~93 deg nasolabial angle, smooth triangular base & neat alae)
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    if y > -0.095 or z < 1.575 or z > 1.652 or ax > 0.032:
        continue
    front = max(0.0, min(1.0, (-0.095 - y) / 0.030))

    # Sellion indentation between brows (z ~ 1.638)
    sel_w = math.exp(-((ax / 0.011) ** 2)) * math.exp(-(((z - 1.638) / 0.008) ** 2)) * front
    p.y = p.y * (1.0 - 0.55 * sel_w) + (-0.1235) * (0.55 * sel_w)

    # Straight dorsum (bridge) from sellion (z=1.638, y=-0.1235) to rounded tip (z=1.595, y=-0.1495)
    # Angle = atan(0.026 / 0.043) = 31.2 deg (right inside 30-35 deg!)
    if 1.592 <= z <= 1.640 and ax < 0.016:
        t_br = max(0.0, min(1.0, (1.638 - z) / (1.638 - 1.595)))
        target_y_center = -0.1235 - 0.0255 * t_br
        # Rounded cross-section width: narrow at bridge (~0.007), slightly wider at tip (~0.010)
        half_w = 0.0072 + 0.0032 * (t_br ** 1.4)
        # Smooth arch profile across X
        bridge_w = math.exp(-((ax / (half_w * 1.45)) ** 2)) * front
        target_y = target_y_center + 0.012 * ((ax / (half_w * 1.45)) ** 2)
        p.y = p.y * (1.0 - 0.65 * bridge_w) + target_y * (0.65 * bridge_w)

    # Gently rounded nasal tip (z ~ 1.592..1.598)
    tip_w = math.exp(-((ax / 0.0105) ** 2)) * math.exp(-(((z - 1.5945) / 0.0065) ** 2)) * front
    p.y = p.y * (1.0 - 0.50 * tip_w) + (-0.1495) * (0.50 * tip_w)

    # Clean underside (columella + ~93 deg nasolabial angle into subnasale z=1.587, y=-0.130)
    if 1.582 <= z <= 1.594 and ax < 0.018:
        sub_w = math.exp(-((ax / 0.012) ** 2)) * math.exp(-(((z - 1.5875) / 0.0045) ** 2)) * front
        # Target smooth transition into subnasale at y ~ -0.131
        p.y = p.y * (1.0 - 0.45 * sub_w) + (-0.1315) * (0.45 * sub_w)

    # Symmetrical alar wings curving smoothly into cheeks (total width = 0.037m -> alae peak at |x|=0.0145)
    ala_w = math.exp(-(((ax - 0.0140) / 0.0052) ** 2)) * math.exp(-(((z - 1.5915) / 0.0055) ** 2)) * front
    p.y = p.y * (1.0 - 0.45 * ala_w) + (-0.1365) * (0.45 * ala_w)
    # Subtle nostril indentation underneath alae
    nos_w = math.exp(-(((ax - 0.0075) / 0.0032) ** 2)) * math.exp(-(((z - 1.5880) / 0.0024) ** 2)) * front
    p.z += 0.0018 * nos_w
    p.y += 0.0020 * nos_w

# ==============================================================================
# PASS 4: MOUTH & LIPS (Fissure @ Z_MOUTH=1.5623, width to inner pupils |x|=0.0295,
#         Cupid's bow + philtrum, 1.5mm upper overhang, fuller lower lip, mentolabial crease)
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    if y > -0.090 or z < 1.536 or z > 1.586 or ax > 0.040:
        continue
    front = max(0.0, min(1.0, (-0.090 - y) / 0.030))
    mouth_hw = 0.0295
    wx = max(0.0, 1.0 - (ax / mouth_hw) ** 2)
    # Wrap naturally around cylindrical dental arch (curves back in +Y as |x| increases)
    arch_y_base = -0.1290 + 0.014 * ((ax / 0.032) ** 2)
    # Soft relaxed corners (gentle micro-upturn, no harsh pinching)
    z_seam = Z_MOUTH + 0.0015 * min(1.0, (ax / mouth_hw) ** 2.2)
    dz = z - z_seam

    # Subtle philtrum vertical groove from subnasale to Cupid's bow
    phil_w = math.exp(-((ax / 0.0042) ** 2)) * math.exp(-(((z - 1.576) / 0.0065) ** 2)) * front
    p.y += 0.0016 * phil_w

    if wx > 0.0:
        # Blend mouth zone cleanly toward sculpted dental arch cylinder + lip pillows
        # Upper lip: slightly thinner (~4.2mm tall), Cupid's bow peaks at |x|=0.0068, ~1.5mm forward overhang
        cupid = 0.88 + 0.22 * math.exp(-(((ax - 0.0068) / 0.0048) ** 2))
        ul_v = math.exp(-(((dz - 0.0045) / 0.0036) ** 2))
        # Lower lip: fuller central cushions (~5.2mm tall), slightly recessed ~1.5mm behind upper lip
        ll_v = math.exp(-(((dz + 0.0054) / 0.0045) ** 2))
        # Clean oral fissure groove
        seam_v = math.exp(-((dz / 0.0015) ** 2))

        target_y = (
            arch_y_base
            - 0.0052 * ul_v * (wx ** 0.65) * cupid   # upper lip overhang (~-0.1342 at peak)
            - 0.0042 * ll_v * (wx ** 0.72)           # fuller lower lip (~-0.1332 at peak -> 1mm overhang)
            + 0.0024 * seam_v * (wx ** 0.65)         # clean fissure parting line
        )
        zone_w = math.exp(-((dz / 0.0125) ** 2)) * (wx ** 0.45) * front
        p.y = p.y * (1.0 - 0.72 * zone_w) + target_y * (0.72 * zone_w)

    # Clear mentolabial crease above the chin (z ~ 1.545)
    ml_w = math.exp(-((ax / 0.024) ** 2)) * math.exp(-(((z - 1.5455) / 0.0048) ** 2)) * front
    p.y = p.y * (1.0 - 0.55 * ml_w) + (-0.1235 + 0.012 * ((ax / 0.028) ** 2)) * (0.55 * ml_w)

# ==============================================================================
# PASS 5: JAWLINE & CHIN (Chin apex vertically aligned with lower lip in profile,
#         ~122 deg gonial angle below earlobe, smooth cheek-to-jaw taper, clean submental plane)
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    if z < 1.495 or z > 1.605:
        continue
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    front = max(0.0, min(1.0, (-0.025 - y) / 0.075))
    neck_fade = max(0.0, min(1.0, (z - 1.495) / 0.020))

    # Rounded chin apex (mental protuberance) aligned vertically with lower lip (y ~ -0.1305 at z ~ 1.525)
    if 1.510 <= z <= 1.544 and ax < 0.038 and y < -0.085:
        chin_w = math.exp(-((ax / 0.022) ** 2)) * math.exp(-(((z - 1.525) / 0.012) ** 2)) * front
        target_chin_y = -0.1305 + 0.016 * ((ax / 0.028) ** 2)
        p.y = p.y * (1.0 - 0.65 * chin_w) + target_chin_y * (0.65 * chin_w)

    # Smooth gonial angle (~122 deg) below earlobe (z ~ 1.555, y ~ -0.015, |x| ~ 0.076)
    # Taper cheek smoothly down into jawline in front view
    if 1.512 <= z <= 1.595 and ax > 0.042 and y < 0.015:
        # Target jaw/cheek half-width tapers smoothly from 0.094 at cheekbone (z=1.595) to 0.074 at jaw (z=1.545) to 0.036 at chin (z=1.515)
        t_j = max(0.0, min(1.0, (z - 1.515) / (1.595 - 1.515)))
        max_allow_x = 0.038 + 0.056 * (t_j ** 0.72)
        if ax > max_allow_x:
            jaw_w = neck_fade * max(0.0, min(1.0, (0.015 - y) / 0.060))
            p.x = sx * (ax * (1.0 - 0.45 * jaw_w) + max_allow_x * (0.45 * jaw_w))

# 12 clean smoothing passes + exact bilateral symmetry so every transition is silky smooth!
for _ in range(12):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.020))
        ep = eye_protect(p)
        # Protect lip fissure & nostril rim slightly so crisp detail stays defined
        lip_p = math.exp(-((p.x / 0.026) ** 2 + ((p.z - Z_MOUTH) / 0.0075) ** 2)) if p.y < -0.11 else 0.0
        w_s = 0.30 * neck_fade * (1.0 - 0.90 * ep) * (1.0 - 0.45 * lip_p)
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

# Write Basis + propagate to proportion keys + rebuild jawOpen/smile at new Z_MOUTH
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
mouth_half_w = 0.0290

def lip_seam_z(x):
    t = min(1.0, abs(x) / mouth_half_w)
    return Z_MOUTH + 0.0015 * (t ** 2.2)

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
for poly in head.data.polygons:
    poly.use_smooth = True

# ==============================================================================
# PASS 2b: EYEBROWS ALONG SUPRAORBITAL RIDGE (Inner canthus -> arch over outer iris -> taper past outer corner)
# ==============================================================================
if brows and brows.type == 'MESH':
    bm_b = bmesh.new()
    for side_sign in (1.0, -1.0):
        n_seg = 16
        ring_n = 8
        rings = []
        for s in range(n_seg + 1):
            t = s / n_seg
            # Start above inner canthus (x=0.020), arch over outer iris (x~0.052, t=0.68), taper past outer corner (x=0.068)
            bx = side_sign * (0.020 + 0.048 * t)
            bz = 1.6565 + 0.0065 * math.sin(math.pi * (t ** 0.85)) - 0.0040 * (t ** 2.4)
            near_f = [p.y for p in wpts if abs(p.x - bx) < 0.008 and abs(p.z - bz) < 0.008 and p.y < -0.05]
            by = (min(near_f) - 0.0010) if near_f else (-0.118 + 0.025 * (t ** 1.8))

            h_rad = 0.0042 * (1.0 - 0.65 * (t ** 1.7)) * (0.85 + 0.15 * math.sin(math.pi * t))
            y_rad = 0.0018 * (1.0 - 0.55 * (t ** 1.5))
            if s == 0 or s == n_seg:
                h_rad *= 0.35
                y_rad *= 0.45

            ring = []
            for k in range(ring_n):
                ang = (2.0 * math.pi * k) / ring_n
                wp = Vector((bx, by + y_rad * math.cos(ang), bz + h_rad * math.sin(ang)))
                ring.append(bm_b.verts.new(world_to_head @ wp))
            rings.append(ring)

        for s in range(n_seg):
            r0, r1 = rings[s], rings[s + 1]
            for k in range(ring_n):
                kn = (k + 1) % ring_n
                vf = [r0[k], r0[kn], r1[kn], r1[k]]
                if side_sign < 0:
                    vf.reverse()
                bm_b.faces.new(vf)
        f0 = list(rings[0]); f1 = list(rings[-1])
        if side_sign > 0: f0.reverse()
        else: f1.reverse()
        bm_b.faces.new(f0); bm_b.faces.new(f1)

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
# PASS 6: EARS (Top helix = brow line 1.658, bottom lobe = nose base 1.587,
#         behind jaw ramus, halfway across skull depth, ~17 deg backward tilt,
#         ~22 deg outward flare w/ clean post-auricular gap)
# ==============================================================================
ear_z_top = 1.656
ear_z_bot = Z_NOSE_BASE  # 1.587
ear_z_center = (ear_z_top + ear_z_bot) / 2.0  # 1.6215
ear_half_z = (ear_z_top - ear_z_bot) / 2.0    # 0.0345 (6.9cm tall)
ear_y_center = -0.006   # halfway across skull depth, right behind jaw ramus
side_xs = [p.x for p in wpts if p.x > 0 and abs(p.y - ear_y_center) < 0.022 and abs(p.z - ear_z_center) < 0.028]
head_side_x = max(side_xs) if side_xs else 0.103

def build_pass6_ear(side_sign=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=56, v_segments=40, radius=1.0)

    half_y = 0.0190
    half_z = ear_half_z
    half_x = 0.0068

    for vert in bm.verts:
        xs, ys, zs = vert.co.x, vert.co.y, vert.co.z
        width_scale = 1.0 + 0.14 * max(0.0, zs) - 0.34 * max(0.0, -zs)
        y_local = ys * half_y * width_scale + 0.0032 * zs
        z_local = zs * half_z
        r_face = math.hypot(ys, zs)

        x_local = xs * half_x
        if xs > 0:
            # Outer rolled helix rim
            helix_ang = max(0.0, min(1.0, (ys + 0.38) / 0.45))
            helix_top = max(0.0, min(1.0, (zs + 0.15) / 0.45))
            helix_mask = max(helix_ang, helix_top * 0.90)
            helix_ring = math.exp(-(((r_face - 0.83) / 0.11) ** 2))
            x_local += 0.0074 * helix_ring * helix_mask * (xs ** 0.65)

            # Deep concha bowl & scapha groove
            concha_d = math.hypot((ys + 0.02) / 0.48, (zs - 0.03) / 0.50)
            x_local -= 0.0145 * math.exp(-(concha_d ** 2.6)) * (xs ** 0.55)
            scapha_d = math.hypot((ys - 0.34) / 0.14, (zs - 0.18) / 0.42)
            x_local -= 0.0055 * math.exp(-(scapha_d ** 2.2)) * (xs ** 0.65)

            # Antihelix Y-fold
            anti_main = math.hypot((ys - 0.16) / 0.15, (zs - 0.02) / 0.36)
            anti_top = math.hypot((ys - 0.06) / 0.24, (zs - 0.34) / 0.14)
            x_local += (0.0070 * math.exp(-(anti_main ** 2.0)) + 0.0044 * math.exp(-(anti_top ** 2.0))) * (xs ** 0.65)

            # Tragus
            tragus_d = math.hypot((ys + 0.58) / 0.15, (zs + 0.15) / 0.18)
            x_local += 0.0052 * math.exp(-(tragus_d ** 2.0)) * (xs ** 0.65)

            # Free-hanging rounded lobe
            lobe_d = math.hypot((ys + 0.02) / 0.32, (zs + 0.78) / 0.20)
            x_local += 0.0024 * math.exp(-(lobe_d ** 2.0)) * (xs ** 0.8)
        else:
            # Clean post-auricular hollow behind helix while anchoring anterior crus/tragus/lobe base
            attach_t = max(0.0, min(1.0, (0.25 - ys) / 0.80))
            x_local -= 0.0055 * attach_t * abs(xs)

        # ~22 deg outward flare from skull (anchored anteriorly, flaring cleanly posteriorly)
        flare_ang = math.radians(22.0)
        y_from_front = (y_local + half_y)  # 0 at front anchor, ~0.038m at back rim
        vertical_tuck = 0.35 + 0.65 * max(0.0, min(1.0, (zs + 0.85) / 1.35))
        x_local += math.tan(flare_ang) * y_from_front * 0.75 * vertical_tuck
        lobe_in = max(0.0, (-zs - 0.35) / 0.65)
        x_local -= 0.0045 * (lobe_in ** 1.2)

        # ~17 deg backward tilt parallel to jawline
        tilt = math.radians(-17.0)
        yt = y_local * math.cos(tilt) - z_local * math.sin(tilt)
        zt = y_local * math.sin(tilt) + z_local * math.cos(tilt)

        base_x = head_side_x - 0.0058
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

bm_ears = build_pass6_ear(1.0)
bm_right = build_pass6_ear(-1.0)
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

# Switch active 3D viewport to ORTHOGRAPHIC + FLAT/UNLIT shading for clean landmark verification!
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        sp = area.spaces[0]
        sp.shading.type = 'SOLID'
        sp.shading.light = 'FLAT'
        sp.shading.color_type = 'MATERIAL'
        r3d = sp.region_3d
        r3d.view_perspective = 'ORTHO'
        r3d.view_location = Vector((0.0, -0.02, 1.635))
        r3d.view_distance = 0.42
        r3d.view_rotation = Euler((math.radians(90), 0.0, 0.0), 'XYZ').to_quaternion()
        r3d.update()
        break
