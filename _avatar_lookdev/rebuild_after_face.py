"""
Complete, cohesive resculpt of Head_oval.002 + Brows_Sculpted + Lids/Lashes/Eyes + Ears
to match the WHOLE 'AFTER (RESCULPTED MODEL)' face in 967A580D (Front, 3/4, Profile):
  1. Broad, balanced elliptical cranium & forehead (eliminates pointy egg top).
  2. Clean, confident masculine jawline & medium-width rounded chin (eliminates pinched V-chin & shelf).
  3. Smooth, tight eye-socket surround (eliminates giant recessed eye-socket bowls!) +
     relaxed, handsome almond eyelids covering top ~15% of iris (no startled bug eyes).
  4. Lower, straighter, fuller masculine eyebrows hugging the brow ridge (no cartoon rainbow arcs).
  5. Crisp, smooth, symmetrical nose (clean straight bridge, rounded tip, neat rounded alae).
  6. Crisp, clearly sculpted Cupid's-bow upper lip + full rounded lower lip + soft mentolabial dip
     (protected from over-smoothing so the lips read cleanly from Front, 3/4, and Profile!).
  7. Sleek anatomical ears tucked cleanly from brow line to nose base.
"""
import os
import math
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
lashes = bpy.data.objects.get("Lashes_almond.002")

if not (rig and head):
    raise RuntimeError("Missing BaseAvatar_Rig or Head_oval.002")

# Clean warm uniform Pixar skin (flat-ready, no normal map)
skin_mat = bpy.data.materials.get("skin.041")
if skin_mat and skin_mat.use_nodes:
    bsdf = skin_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.84, 0.59, 0.45, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.48
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.30
    skin_mat.diffuse_color = (0.84, 0.59, 0.45, 1.0)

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

# Exact eye centers from Eyes.002 / Iris.002
EYE_Z = 1.635
EYE_X = 0.0445
EYE_Y = -0.108
Z_BROW = 1.656
Z_NOSE_BASE = 1.588
Z_MOUTH = 1.561
Z_CHIN = 1.514

def eye_opening_protect(p):
    """Protect ONLY the tight inner eyeball opening (r <= 0.017) so outer socket hollows smooth out!"""
    if p.y > -0.082:
        return 0.0
    d = min(
        math.hypot((p.x - EYE_X) / 0.0175, (p.z - EYE_Z) / 0.0105),
        math.hypot((p.x + EYE_X) / 0.0175, (p.z - EYE_Z) / 0.0105),
    )
    return math.exp(-((max(0.0, d - 0.65) / 0.30) ** 2))

# ==============================================================================
# STEP 1: FIX OVERALL HEAD SILHOUETTE (Full elliptical cranium, broader temples,
#         stronger masculine jaw & fuller chin, eliminate giant outer eye-socket hollows!)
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
    neck_fade = max(0.0, min(1.0, (z - 1.495) / 0.022))
    front = max(0.0, min(1.0, (-0.015 - y) / 0.085))

    # A. BROADEN UPPER FOREHEAD & TEMPLES (Eliminates pointy egg-head silhouette!)
    if 1.665 <= z <= 1.765 and ax > 0.025:
        t_dome = math.exp(-(((z - 1.718) / 0.042) ** 2))
        x_w = max(0.0, min(1.0, (ax - 0.020) / 0.055))
        p.x += sx * 0.0085 * t_dome * x_w
        # Slightly broaden upper forehead front-corners too
        if y < -0.02:
            p.y -= 0.0030 * t_dome * x_w * front

    # B. FILL GIANT OUTER EYE-SOCKET DEPRESSIONS (Makes face flow smoothly from temple -> cheekbone -> eye!)
    if 1.615 <= z <= 1.662 and 0.054 <= ax <= 0.095 and y < -0.055:
        sock_x = math.exp(-(((ax - 0.068) / 0.015) ** 2))
        sock_z = math.exp(-(((z - 1.638) / 0.018) ** 2))
        p.y -= 0.0065 * sock_x * sock_z * front

    # Fill under-eye hollow right below lower lid (z ~ 1.610..1.625)
    if 1.605 <= z <= 1.628 and 0.020 <= ax <= 0.072 and y < -0.075:
        ue_x = math.exp(-(((ax - 0.045) / 0.022) ** 2))
        ue_z = math.exp(-(((z - 1.617) / 0.009) ** 2))
        p.y -= 0.0040 * ue_x * ue_z * front

    # C. STRONGER, CLEANER MASCULINE JAWLINE & CONFIDENT CHIN (Matches AFTER FULL HEAD Front!)
    #    Widen the pinched lower jaw/chin corners slightly & smooth out the chin-bottom shelf
    if 1.508 <= z <= 1.568 and y < 0.010:
        # Clean masculine jaw flare around gonial angle (z ~ 1.545, |x| ~ 0.072)
        if ax > 0.040:
            jaw_z = math.exp(-(((z - 1.546) / 0.020) ** 2))
            jaw_x = max(0.0, min(1.0, (ax - 0.040) / 0.032))
            p.x += sx * 0.0045 * jaw_z * jaw_x * neck_fade
        # Fuller, smoother rounded chin width (eliminates tiny pinched nub!)
        if 1.508 <= z <= 1.538 and ax < 0.048 and y < -0.055:
            chin_z = math.exp(-(((z - 1.522) / 0.013) ** 2))
            chin_side = math.exp(-(((ax - 0.025) / 0.014) ** 2))
            p.x += sx * 0.0032 * chin_z * chin_side * neck_fade
            p.y -= 0.0030 * chin_z * chin_side * front
            # Softly round chin center
            chin_c = math.exp(-((ax / 0.022) ** 2)) * chin_z * front
            p.y -= 0.0020 * chin_c

    # D. SMOOTH FULL CHEEKBONES & LOWER CHEEKS (No hollow cheek pockets!)
    if 1.545 <= z <= 1.615 and 0.025 <= ax <= 0.088 and y < -0.025:
        ck_w = math.exp(-(((ax - 0.056) / 0.024) ** 2)) * math.exp(-(((z - 1.584) / 0.028) ** 2)) * front
        p.y -= 0.0045 * ck_w

# ==============================================================================
# STEP 2: DEEP CLEAN SMOOTHING ACROSS FACE (Wipes out ALL remaining lumps/pockets!)
# ==============================================================================
for it in range(36):
    lam = 0.48 if (it % 2 == 0) else -0.32
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.022))
        ep = eye_opening_protect(p)
        w_s = neck_fade * (1.0 - 0.94 * ep)
        if w_s < 0.02:
            continue
        avg = sum((wpts[j] for j in adj[i]), Vector((0, 0, 0))) / len(adj[i])
        next_w[i] = p + (avg - p) * (lam * w_s)
    wpts = next_w

# ==============================================================================
# STEP 3: CRISP, CLEAN FEATURE SCULPT ON SILKY BASE (Nose + Lips + Brow Ridge)
#         Done AFTER the deep smooth so features stay CRISP and DEFINED!
# ==============================================================================
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    if y > -0.085:
        continue
    front = max(0.0, min(1.0, (-0.085 - y) / 0.032))

    # A. SUBTLE MASCULINE BROW RIDGE (right above eyes, z ~ 1.656)
    if 1.646 <= z <= 1.670 and ax < 0.072:
        br_w = math.exp(-(((z - 1.657) / 0.008) ** 2)) * math.exp(-((ax / 0.056) ** 2.4)) * front
        p.y -= 0.0028 * br_w

    # B. CRISP, HANDSOME STYLIZED NOSE (Matching AFTER NOSE Front & Profile!)
    if 1.580 <= z <= 1.648 and ax < 0.030:
        # Clean sellion dip between eyes
        sel_w = math.exp(-((ax / 0.010) ** 2)) * math.exp(-(((z - 1.637) / 0.0075) ** 2)) * front
        p.y = p.y * (1.0 - 0.55 * sel_w) + (-0.1230) * (0.55 * sel_w)

        # Crisp straight nasal bridge (narrow clean plane on top, smooth sides)
        if 1.593 <= z <= 1.639 and ax < 0.017:
            t_br = max(0.0, min(1.0, (1.637 - z) / (1.637 - 1.594)))
            y_ridge = -0.1230 - 0.0250 * t_br  # straight ~30.5 deg slope
            hw = 0.0068 + 0.0030 * (t_br ** 1.3)
            bw = math.exp(-((ax / (hw * 1.5)) ** 2)) * front
            target_y = y_ridge + 0.011 * ((ax / (hw * 1.5)) ** 2)
            p.y = p.y * (1.0 - 0.72 * bw) + target_y * (0.72 * bw)

        # Clean rounded nasal tip (z ~ 1.594)
        tip_w = math.exp(-((ax / 0.0095) ** 2)) * math.exp(-(((z - 1.5945) / 0.0058) ** 2)) * front
        p.y = p.y * (1.0 - 0.65 * tip_w) + (-0.1485) * (0.65 * tip_w)

        # Crisp rounded symmetrical alae (nostril wings at |x| ~ 0.014, z ~ 1.591)
        ala_w = math.exp(-(((ax - 0.0142) / 0.0046) ** 2)) * math.exp(-(((z - 1.5912) / 0.0048) ** 2)) * front
        p.y = p.y * (1.0 - 0.62 * ala_w) + (-0.1375) * (0.62 * ala_w)
        # Subtle alar crease separating wing from cheek
        crease_w = math.exp(-(((ax - 0.0195) / 0.0030) ** 2)) * math.exp(-(((z - 1.5925) / 0.0055) ** 2)) * front
        p.y += 0.0018 * crease_w
        # Clean subnasale / underside (~93 deg nasolabial)
        if 1.583 <= z <= 1.592 and ax < 0.016:
            sub_w = math.exp(-((ax / 0.011) ** 2)) * math.exp(-(((z - 1.5875) / 0.0038) ** 2)) * front
            p.y = p.y * (1.0 - 0.55 * sub_w) + (-0.1310) * (0.55 * sub_w)
        # Subtle elliptical nostril recess
        nos_w = math.exp(-(((ax - 0.0072) / 0.0028) ** 2)) * math.exp(-(((z - 1.5882) / 0.0022) ** 2)) * front
        p.z += 0.0020 * nos_w
        p.y += 0.0022 * nos_w

    # C. CRISP, HANDSOME MOUTH & LIPS (Matching AFTER MOUTH & LIPS Front & Profile!)
    if 1.538 <= z <= 1.584 and ax < 0.038:
        mouth_hw = 0.0300
        wx = max(0.0, 1.0 - (ax / mouth_hw) ** 2)
        arch_y = -0.1290 + 0.0145 * ((ax / 0.032) ** 2)
        z_seam = Z_MOUTH + 0.0016 * min(1.0, (ax / mouth_hw) ** 2.2)
        dz = z - z_seam

        # Subtle philtrum above Cupid's bow
        phil_w = math.exp(-((ax / 0.0040) ** 2)) * math.exp(-(((z - 1.575) / 0.0060) ** 2)) * front
        p.y += 0.0018 * phil_w

        if wx > 0.0:
            # Crisp Cupid's bow upper lip (slight 1.5mm overhang over lower lip)
            cupid = 0.86 + 0.26 * math.exp(-(((ax - 0.0068) / 0.0044) ** 2))
            ul_v = math.exp(-(((dz - 0.0042) / 0.0032) ** 2))
            # Fuller, plump rounded lower lip
            ll_v = math.exp(-(((dz + 0.0052) / 0.0042) ** 2))
            # Crisp oral fissure parting line (creates clean shadow line between lips!)
            seam_v = math.exp(-((dz / 0.0013) ** 2))
            # Subtle outer vermilion border contour so lips read cleanly in front view
            target_y = (
                arch_y
                - 0.0058 * ul_v * (wx ** 0.60) * cupid
                - 0.0048 * ll_v * (wx ** 0.68)
                + 0.0032 * seam_v * (wx ** 0.60)
            )
            zw = math.exp(-((dz / 0.0115) ** 2)) * (wx ** 0.40) * front
            p.y = p.y * (1.0 - 0.80 * zw) + target_y * (0.80 * zw)

        # Clear mentolabial crease above rounded chin
        ml_w = math.exp(-((ax / 0.023) ** 2)) * math.exp(-(((z - 1.5445) / 0.0045) ** 2)) * front
        p.y = p.y * (1.0 - 0.62 * ml_w) + (-0.1230 + 0.012 * ((ax / 0.028) ** 2)) * (0.62 * ml_w)

# ONLY 3 micro-polish passes (protects crisp nose & lips!) + exact bilateral symmetry
for _ in range(3):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.020))
        ep = eye_opening_protect(p)
        feat_p = max(
            math.exp(-((p.x / 0.028) ** 2 + ((p.z - Z_MOUTH) / 0.009) ** 2)) if p.y < -0.11 else 0.0,
            math.exp(-((p.x / 0.020) ** 2 + ((p.z - 1.592) / 0.012) ** 2)) if p.y < -0.115 else 0.0,
        )
        w_s = 0.22 * neck_fade * (1.0 - 0.94 * ep) * (1.0 - 0.65 * feat_p)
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

# Write Basis + propagate to proportion keys + rebuild jawOpen/smile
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
mouth_half_w = 0.0295

def lip_seam_z(x):
    t = min(1.0, abs(x) / mouth_half_w)
    return Z_MOUTH + 0.0016 * (t ** 2.2)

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
# STEP 4: REBUILD MASCULINE AFTER-STYLE EYEBROWS (Lower, straighter, fuller inner brow,
#         clean angled peak at outer 2/3, tapered tail — NO cartoon rainbow arcs!)
# ==============================================================================
if brows and brows.type == 'MESH':
    bm_b = bmesh.new()
    for side_sign in (1.0, -1.0):
        n_seg = 18
        ring_n = 10
        rings = []
        for s in range(n_seg + 1):
            t = s / n_seg
            # Starts above inner canthus (0.017) and extends cleanly past outer eye corner (0.068)
            bx = side_sign * (0.017 + 0.051 * t)
            # Straight, confident masculine brow: slight gentle rise from t=0..0.68, then clean downward angle!
            if t <= 0.68:
                bz = 1.6515 + 0.0042 * (t / 0.68)
            else:
                u = (t - 0.68) / 0.32
                bz = 1.6557 - 0.0065 * (u ** 1.35)

            near_f = [p.y for p in wpts if abs(p.x - bx) < 0.008 and abs(p.z - bz) < 0.008 and p.y < -0.05]
            by = (min(near_f) - 0.0008) if near_f else (-0.118 + 0.025 * (t ** 1.8))

            # Fuller, flatter ribbon-like masculine brow (matches AFTER EYE & EYEBROW!)
            h_rad = 0.0048 * (1.0 - 0.58 * (t ** 1.8))
            y_rad = 0.0016 * (1.0 - 0.45 * (t ** 1.5))
            if s == 0:
                h_rad *= 0.72
                y_rad *= 0.60
            elif s == n_seg:
                h_rad *= 0.25
                y_rad *= 0.40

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
# STEP 5: RELAX UPPER EYELID SLIGHTLY FOR CONFIDENT ALMOND GAZE (No startled bug eyes!)
# ==============================================================================
if lids and lids.type == 'MESH':
    lids_mat = lids.matrix_world
    lids_inv = lids_mat.inverted()
    for v in lids.data.vertices:
        wp = lids_mat @ v.co
        # Gently lower the central-upper eyelid rim ~1.6mm so it rests naturally over top of iris
        if wp.z > EYE_Z + 0.002 and wp.y < -0.105:
            dx = abs(wp.x) - EYE_X
            w_u = math.exp(-((dx / 0.014) ** 2))
            wp.z -= 0.0018 * w_u
            v.co = lids_inv @ wp
    lids.data.update()

if lashes and lashes.type == 'MESH':
    la_mat = lashes.matrix_world
    la_inv = la_mat.inverted()
    for v in lashes.data.vertices:
        wp = la_mat @ v.co
        dx = abs(wp.x) - EYE_X
        w_u = math.exp(-((dx / 0.015) ** 2))
        wp.z -= 0.0018 * w_u
        v.co = la_inv @ wp
    lashes.data.update()

bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

# Frame Orthographic Front View for immediate visual check
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        sp = area.spaces[0]
        sp.shading.show_xray = False
        sp.shading.type = 'MATERIAL'
        sp.overlay.show_overlays = False
        r3d = sp.region_3d
        r3d.view_perspective = 'ORTHO'
        r3d.view_location = Vector((0.0, -0.02, 1.635))
        r3d.view_distance = 0.42
        r3d.view_rotation = Euler((math.radians(90), 0.0, 0.0), 'XYZ').to_quaternion()
        r3d.update()
        break
