"""
Fix face smoothness/symmetry AND rebuild clean stylized Pixar ears matching
after/head_front.png and after/head_side.png.
Also strips the old low-poly Normal Map & dark Attribute stain from skin.041.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler
from mathutils.kdtree import KDTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
BLEND_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.blend")

rig = bpy.data.objects.get("BaseAvatar_Rig")
head = bpy.data.objects.get("Head_oval.002")
ears = bpy.data.objects.get("Head_Ears_Sculpted")

if not (rig and head):
    raise RuntimeError("Missing BaseAvatar_Rig or Head_oval.002")

# ==============================================================================
# 1. CLEAN UNIFORM PIXAR SKIN MATERIAL (Strip old Normal Map & dark Attribute!)
# ==============================================================================
skin_mat = bpy.data.materials.get("skin.041")
if skin_mat:
    skin_mat.use_nodes = True
    nt = skin_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.83, 0.63, 0.50, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.50
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.34
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.08
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

# ==============================================================================
# 2. SYMMETRIZE + DEEP TAUBIN SMOOTH + CLEAN PIXAR FACE RESCULPT
# ==============================================================================
pb = rig.pose.bones["Head"]
rb = rig.data.bones["Head"]
head_to_world = rig.matrix_world @ pb.matrix @ rb.matrix_local.inverted()
world_to_head = head_to_world.inverted()

sk = head.data.shape_keys
basis = sk.key_blocks["Basis"]
n_verts = len(basis.data)

# Adjacency & boundary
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

# Eye-socket protection
EYE_L = Vector((0.0315, -0.106, 1.622))
EYE_R = Vector((-0.0315, -0.106, 1.622))

def eye_protect(p):
    if p.y > -0.070:
        return 0.0
    d_l = math.hypot((p.x - EYE_L.x) / 0.022, (p.z - EYE_L.z) / 0.015)
    d_r = math.hypot((p.x - EYE_R.x) / 0.022, (p.z - EYE_R.z) / 0.015)
    d = min(d_l, d_r)
    return math.exp(-((max(0.0, d - 0.55) / 0.42) ** 2))

# 2a. Enforce clean left-right symmetry on the face (eliminates crooked nose/mouth/cheeks)
kd = KDTree(n_verts)
for i, p in enumerate(wpts):
    kd.insert(p, i)
kd.balance()

sym_wpts = [p.copy() for p in wpts]
for i, p in enumerate(wpts):
    if is_boundary[i] or p.z < 1.500:
        continue
    neck_fade = max(0.0, min(1.0, (p.z - 1.500) / 0.025))
    mirror_q = Vector((-p.x, p.y, p.z))
    co, idx, dist = kd.find(mirror_q)
    if dist < 0.014:
        mirrored = Vector((-co.x, co.y, co.z))
        sym_wpts[i] = p.lerp(mirrored, 0.5 * neck_fade)
wpts = sym_wpts

# 2b. 70-pass Taubin volume-preserving smoothing (actually smooths 42k-vert medium-scale lumps!)
for it in range(70):
    lam = 0.50 if (it % 2 == 0) else -0.36
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.025))
        ep = eye_protect(p)
        # Keep nose tip & lip center lightly protected on later passes
        nose_p = math.exp(-((p.x / 0.014) ** 2 + ((p.z - 1.590) / 0.013) ** 2)) if p.y < -0.11 else 0.0
        w_s = neck_fade * (1.0 - 0.92 * ep) * (1.0 - 0.25 * nose_p)
        if w_s < 0.02:
            continue
        avg = Vector((0.0, 0.0, 0.0))
        for j in adj[i]:
            avg += wpts[j]
        avg /= len(adj[i])
        next_w[i] = p + (avg - p) * (lam * w_s)
    wpts = next_w

# 2c. Clean Pixar facial structure (soft oval jaw, rounded chin, full cheeks, clean nose & lips)
for i in range(n_verts):
    if is_boundary[i]:
        continue
    p = wpts[i]
    x, y, z = p.x, p.y, p.z
    if z < 1.495:
        continue
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    front = max(0.0, min(1.0, (-0.030 - y) / 0.075))
    neck_fade = max(0.0, min(1.0, (z - 1.495) / 0.025))

    # Soften boxy jaw corners & taper into smooth oval jawline
    if 1.500 <= z <= 1.585 and ax > 0.036:
        jaw_z = math.exp(-((z - 1.536) / 0.030) ** 2)
        jaw_x = max(0.0, min(1.0, (ax - 0.036) / 0.034))
        jaw_y = max(0.0, min(1.0, (-0.005 - y) / 0.070))
        p.x -= sx * 0.0050 * jaw_z * jaw_x * jaw_y * neck_fade
        p.z += 0.0020 * jaw_z * jaw_x * jaw_y * neck_fade

    # Round out flat bottom chin shelf into soft curved Pixar chin
    if 1.498 <= z <= 1.545 and ax < 0.048 and y < -0.04:
        chin_x = math.exp(-((ax / 0.022) ** 2))
        chin_edge_x = math.exp(-(((ax - 0.026) / 0.014) ** 2))
        chin_z = math.exp(-((z - 1.516) / 0.016) ** 2)
        # Round center chin slightly down/forward and pull boxy chin corners up/in
        p.y -= 0.0020 * chin_x * chin_z * front
        p.z += 0.0032 * chin_edge_x * chin_z * neck_fade
        p.x -= sx * 0.0025 * chin_edge_x * chin_z * neck_fade

    # Fill gaunt cheek hollows so cheeks are youthful and smooth
    if 1.535 <= z <= 1.615 and 0.018 <= ax <= 0.078 and y < -0.025:
        cheek_x = math.exp(-((ax - 0.046) / 0.020) ** 2)
        cheek_z = math.exp(-((z - 1.572) / 0.026) ** 2)
        p.y -= 0.0048 * cheek_x * cheek_z * front
        p.x += sx * 0.0018 * cheek_x * cheek_z * front

    # Clean, smooth Pixar nose (straight bridge, rounded tip)
    if 1.578 <= z <= 1.644 and ax < 0.028 and y < -0.092:
        br_z = math.exp(-((z - 1.612) / 0.022) ** 2)
        br_x = math.exp(-((ax / 0.009) ** 2))
        p.y -= 0.0024 * br_z * br_x
        tip_z = math.exp(-((z - 1.590) / 0.010) ** 2)
        tip_x = math.exp(-((ax / 0.0115) ** 2))
        p.y -= 0.0030 * tip_z * tip_x
        p.z += 0.0010 * tip_z * tip_x

    # Clean, symmetrical Pixar lips
    if 1.540 <= z <= 1.578 and ax < 0.032 and y < -0.095:
        wx = max(0.0, 1.0 - (ax / 0.0265) ** 2)
        z_seam = 1.5585 + 0.0018 * min(1.0, (ax / 0.026) ** 2)
        dz = z - z_seam
        cupid = 0.88 + 0.18 * math.exp(-(((ax - 0.0062) / 0.0052) ** 2))
        ul_v = math.exp(-(((dz - 0.0044) / 0.0038) ** 2))
        p.y -= 0.0036 * ul_v * (wx ** 0.7) * cupid
        ll_v = math.exp(-(((dz + 0.0050) / 0.0044) ** 2))
        p.y -= 0.0042 * ll_v * (wx ** 0.75)
        seam_v = math.exp(-((dz / 0.0016) ** 2))
        p.y += 0.0022 * seam_v * (wx ** 0.7)

# 8 final gentle smoothing passes for silky-smooth Pixar shading
for _ in range(8):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.025))
        ep = eye_protect(p)
        avg = Vector((0.0, 0.0, 0.0))
        for j in adj[i]:
            avg += wpts[j]
        avg /= len(adj[i])
        next_w[i] = p.lerp(avg, 0.30 * neck_fade * (1.0 - 0.90 * ep))
    wpts = next_w

# Apply new Basis & propagate delta to proportion shape keys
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

# Rebuild clean jawOpen + mouthSmileLeft/Right
kb_jaw = sk.key_blocks["jawOpen"]
kb_smile_l = sk.key_blocks["mouthSmileLeft"]
kb_smile_r = sk.key_blocks["mouthSmileRight"]

lip_z_center = 1.5585
mouth_half_w = 0.0255

def lip_seam_z(x):
    t = min(1.0, abs(x) / mouth_half_w)
    return lip_z_center + 0.0018 * (t ** 2)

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

    # jawOpen
    p_jaw = p.copy()
    if front_mask > 0.0:
        if wx > 0.01 and abs(dz) < 0.0080:
            cav_z = math.exp(-((abs(dz) / 0.0046) ** 2.6))
            cav_x = wx ** 0.50
            p_jaw.y += 0.056 * cav_z * cav_x * front_mask
            p_jaw.z -= 0.007 * cav_z * cav_x * front_mask
        if dz >= 0.0010 and dz < 0.018:
            ul_v = math.exp(-((dz - 0.0055) / 0.0060) ** 2)
            p_jaw.z += 0.0032 * ul_v * (wx ** 0.8) * front_mask
            p_jaw.y -= 0.0020 * ul_v * (wx ** 0.8) * front_mask
        if dz < 0.0012:
            below_seam = max(0.0, min(1.0, (0.0012 - dz) / 0.0045))
            below_seam = below_seam * below_seam * (3.0 - 2.0 * below_seam)
            jaw_x = math.exp(-((ax / 0.056) ** 2.2))
            jaw_y = max(0.0, min(1.0, (-0.035 - y) / 0.065))
            jaw_z_fade = max(0.0, min(1.0, (z - 1.488) / 0.028))
            jaw_w = below_seam * jaw_x * jaw_y * jaw_z_fade
            ll_extra = math.exp(-((dz + 0.0065) / 0.0075) ** 2) * (wx ** 0.75) * front_mask
            p_jaw.z -= 0.021 * jaw_w + 0.007 * ll_extra
            p_jaw.y += 0.0045 * jaw_w
        if abs(dz) < 0.015 and ax > 0.014:
            corner_t = math.exp(-((ax - mouth_half_w) / 0.010) ** 2) * math.exp(-(dz / 0.009) ** 2) * front_mask
            sx = 1.0 if x >= 0 else -1.0
            p_jaw.x -= sx * 0.0018 * corner_t
            p_jaw.z -= 0.0025 * corner_t
    kb_jaw.data[i].co = world_to_head @ p_jaw

    # mouthSmileLeft / mouthSmileRight
    for is_left, kb_sm in ((True, kb_smile_l), (False, kb_smile_r)):
        p_sm = p.copy()
        side_sign = 1.0 if is_left else -1.0
        if x * side_sign > -0.008 and front_mask > 0.0:
            side_fade = max(0.0, min(1.0, (x * side_sign + 0.008) / 0.018))
            corner_x = math.exp(-((abs(x) - mouth_half_w) / 0.016) ** 2)
            corner_z = math.exp(-((dz) / 0.013) ** 2)
            w_sm = side_fade * corner_x * corner_z * front_mask
            p_sm.x += side_sign * 0.0065 * w_sm
            p_sm.z += 0.0078 * w_sm
            p_sm.y += 0.0050 * w_sm
            cheek_w = side_fade * math.exp(-((abs(x) - 0.036) / 0.018) ** 2) * math.exp(-((z - 1.582) / 0.014) ** 2) * front_mask
            p_sm.z += 0.0025 * cheek_w
            p_sm.y -= 0.0020 * cheek_w
        kb_sm.data[i].co = world_to_head @ p_sm

kb_jaw.value = 0.0
kb_smile_l.value = 0.0
kb_smile_r.value = 0.0
head.data.update()
for poly in head.data.polygons:
    poly.use_smooth = True

# ==============================================================================
# 3. REBUILD CLEAN STYLIZED PIXAR EARS (Matching after/head_front.png & head_side.png)
# ==============================================================================
# Sample actual head side surface X around ear zone so ear roots cleanly with zero gap
ear_z_center = 1.610
ear_y_center = -0.006   # right over the jaw-neck line (matches after/head_side.png!)
side_xs = [p.x for p in wpts if p.x > 0 and abs(p.y - ear_y_center) < 0.020 and abs(p.z - ear_z_center) < 0.025]
head_side_x = max(side_xs) if side_xs else 0.104

def build_pixar_ear_bmesh(side_sign=1.0):
    """
    Build a smooth, thick, stylized Pixar ear matching after/head_front.png & head_side.png:
      - Ear-local coords before placement:
          u: front(-1) to back(+1) along ear width  (total ~0.040m)
          v: bottom(-1) to top(+1) along ear height (total ~0.064m)
          w: inner(toward skull, -1) to outer(away from skull, +1)
      - Sculpted with:
          * Thick rounded C-shaped outer helix rim (prominent top & back)
          * Soft inner concha bowl (depressed smoothly on outer face)
          * Gentle antihelix ridge + subtle tragus bump in front
          * Plump rounded earlobe at bottom
          * Deep root stem extending slightly inside skull so zero seam gap
    """
    bm = bmesh.new()
    # Start from a subdivided UV sphere for clean manifold topology & smooth normals
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=24, radius=1.0)

    # Ear dimensions (meters)
    half_y = 0.0205   # ~4.1 cm front-to-back
    half_z = 0.0325   # ~6.5 cm top-to-bottom
    half_x = 0.0115   # ~2.3 cm thick

    for vert in bm.verts:
        # Unit sphere coordinates: x_s = thickness (outer +), y_s = front(-)/back(+), z_s = bottom(-)/top(+)
        xs, ys, zs = vert.co.x, vert.co.y, vert.co.z

        # Shape silhouette into natural human/Pixar ear outline (wider at top, tapered at bottom lobe)
        # Top half wider, bottom lobe narrower & slightly forward
        width_scale = 1.0 + 0.16 * max(0.0, zs) - 0.24 * max(0.0, -zs)
        y_local = ys * half_y * width_scale
        # Shift lobe slightly forward and upper helix slightly back
        y_local += 0.0035 * zs
        z_local = zs * half_z

        # Normalized radial coords on the ear face (y_n in [-1,1], z_n in [-1,1])
        yn = ys
        zn = zs
        r_face = math.hypot(yn, zn)

        # Base thickness profile
        x_local = xs * half_x

        if xs > 0:
            # Outer face of the ear:
            # 1. Outer helix rim (thick rounded C-ridge along top, back, and lower-back)
            #    Strongest where r_face ~ 0.72..0.95 and (yn > -0.35 or zn > 0.25)
            helix_ang = max(0.0, min(1.0, (yn + 0.45) / 0.65))
            helix_top = max(0.0, min(1.0, (zn + 0.35) / 0.55))
            helix_mask = max(helix_ang, helix_top * 0.85)
            helix_ring = math.exp(-(((r_face - 0.78) / 0.19) ** 2))
            x_local += 0.0048 * helix_ring * helix_mask * xs

            # 2. Inner concha bowl (clean smooth concave hollow inside the rim)
            concha_d = math.hypot((yn - 0.02) / 0.52, (zn - 0.02) / 0.55)
            concha_mask = math.exp(-(concha_d ** 2.4))
            x_local -= 0.0072 * concha_mask * (xs ** 0.7)

            # 3. Soft antihelix inner curve (gentle Y-ridge between concha and helix)
            anti_d = math.hypot((yn - 0.24) / 0.22, (zn - 0.12) / 0.40)
            x_local += 0.0028 * math.exp(-(anti_d ** 2)) * xs

            # 4. Subtle tragus bump at front-center-bottom of ear opening
            tragus_d = math.hypot((yn + 0.58) / 0.22, (zn + 0.12) / 0.24)
            x_local += 0.0034 * math.exp(-(tragus_d ** 2)) * xs

            # 5. Soft plump earlobe at bottom (zn < -0.55)
            lobe_d = math.hypot((yn + 0.08) / 0.42, (zn + 0.78) / 0.26)
            x_local += 0.0030 * math.exp(-(lobe_d ** 2)) * xs
        else:
            # Back/inner side of the ear: gently tapered toward head attachment
            attach_t = max(0.0, min(1.0, (0.25 - yn) / 0.85))
            x_local -= 0.0065 * attach_t * abs(xs)

        # Flare ear naturally outward toward the back (so it's clearly visible from front view!)
        # Front edge (yn ~ -1) sits flush against the side of the head; back edge (yn ~ +1) flares out!
        flare_out = 0.0115 * max(0.0, (yn + 0.65) / 1.65) ** 1.15
        # Slight upward-outward curve at top of helix
        top_flare = 0.0025 * max(0.0, zn) * max(0.0, (yn + 0.5) / 1.5)
        x_local += flare_out + top_flare

        # Slight anatomical backward tilt (~9 deg in Y-Z plane)
        tilt = math.radians(-9.0)
        yt = y_local * math.cos(tilt) - z_local * math.sin(tilt)
        zt = y_local * math.sin(tilt) + z_local * math.cos(tilt)

        # Place on left (+1) or right (-1) side of head, rooted cleanly into head_side_x
        # Root sits ~0.006m inside head_side_x so front/back/top/lobe blend with ZERO gap
        base_x = head_side_x - 0.0045
        world_p = Vector((
            side_sign * (base_x + x_local),
            ear_y_center + yt,
            ear_z_center + zt,
        ))
        vert.co = world_to_head @ world_p

    # If right ear (side_sign < 0), flip normals because X was mirrored
    if side_sign < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Smooth 2 gentle passes
    bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.35, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

bm_ears = build_pixar_ear_bmesh(1.0)
bm_right = build_pixar_ear_bmesh(-1.0)

# Merge right ear into bm_ears
tmp_me = bpy.data.meshes.new("_tmp_ear_r")
bm_right.to_mesh(tmp_me)
bm_right.free()
bm_ears.from_mesh(tmp_me)
bpy.data.meshes.remove(tmp_me)

if ears is None:
    ear_me = bpy.data.meshes.new("Head_Ears_Sculpted")
    ears = bpy.data.objects.new("Head_Ears_Sculpted", ear_me)
    bpy.context.scene.collection.objects.link(ears)
    ears.parent = rig
    ears.parent_type = 'OBJECT'
    am = ears.modifiers.new("Armature", 'ARMATURE')
    am.object = rig

# Clear any old vertex color attributes on ears that caused dark brown tint
while len(ears.data.color_attributes) > 0:
    ears.data.color_attributes.remove(ears.data.color_attributes[0])

bm_ears.to_mesh(ears.data)
bm_ears.free()

ears.data.materials.clear()
if skin_mat:
    ears.data.materials.append(skin_mat)
for poly in ears.data.polygons:
    poly.use_smooth = True
    poly.material_index = 0

# Ensure Head vertex group weights = 1.0 on all ear verts
ears.vertex_groups.clear()
vg_h = ears.vertex_groups.new(name="Head")
vg_h.add(list(range(len(ears.data.vertices))), 1.0, 'REPLACE')
ears.data.update()

bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print("[fix_face_and_ears] Saved smooth face + rebuilt Pixar ears to", BLEND_PATH)
