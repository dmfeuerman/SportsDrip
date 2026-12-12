"""
Silky-smooth Pixar face resculpt + clean GLB export in one pass.
Fixes:
  1. Wipes out forehead/cheek/mouth lumps & wrinkles with targeted multi-pass
     Laplacian smoothing (preserving eye-socket fit).
  2. Smooths & tapers the boxy jaw / shelf chin into a clean Pixar oval jawline,
     fills gaunt cheek hollows, refines nose & symmetrical Cupid's-bow lips.
  3. Rebuilds clean jawOpen + mouthSmileLeft/Right shape keys and centered
     single-material vertex-colored Teeth (teeth + dark mouth cavity + tongue).
  4. Fixes Brows_* bone-parent transform so sculpted eyebrows appear in-app.
  5. Strips the old mismatched low-poly normal map from the head skin material
     so the app renders smooth Pixar skin matching Blender.
  6. Saves _avatar_lookdev/sd_base_v3.blend and exports
     artifacts/mobile/assets/avatar/sd_base_v3.glb.
"""
import os
import math
import shutil
import bpy
import bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
BLEND_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.blend")
GLB_PATH = os.path.join(REPO, "artifacts/mobile/assets/avatar/sd_base_v3.glb")
BACKUP_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.backup.glb")

rig = bpy.data.objects.get("BaseAvatar_Rig")
head = bpy.data.objects.get("Head_oval.002")
ears = bpy.data.objects.get("Head_Ears_Sculpted")
brows = bpy.data.objects.get("Brows_Sculpted")
teeth = bpy.data.objects.get("Teeth.002")

if not (rig and head):
    raise RuntimeError("Open _avatar_lookdev/sd_base_v3.blend first (missing BaseAvatar_Rig or Head_oval.002).")

pb = rig.pose.bones["Head"]
rb = rig.data.bones["Head"]
head_to_world = rig.matrix_world @ pb.matrix @ rb.matrix_local.inverted()
world_to_head = head_to_world.inverted()

sk = head.data.shape_keys
basis = sk.key_blocks["Basis"]
n_verts = len(basis.data)

# Build vertex adjacency on Head_oval.002
adj = [[] for _ in range(n_verts)]
for e in head.data.edges:
    a, b = e.vertices[0], e.vertices[1]
    adj[a].append(b)
    adj[b].append(a)

# Identify open boundary vertices (neck seam) so we never move the neck seam
bm_tmp = bmesh.new()
bm_tmp.from_mesh(head.data)
bm_tmp.verts.ensure_lookup_table()
is_boundary = [v.is_boundary for v in bm_tmp.verts]
bm_tmp.free()

# World positions of Basis
wpts = [head_to_world @ basis.data[i].co for i in range(n_verts)]
orig_wpts = [p.copy() for p in wpts]

# Eye centers (approximate world space) to protect eye-socket inner rim
EYE_L = Vector((0.0315, -0.106, 1.622))
EYE_R = Vector((-0.0315, -0.106, 1.622))

def eye_protect(p):
    """Returns 1.0 right on the eyelid rim (protected), 0.0 outside the socket."""
    d_l = math.hypot((p.x - EYE_L.x) / 0.020, (p.z - EYE_L.z) / 0.013)
    d_r = math.hypot((p.x - EYE_R.x) / 0.020, (p.z - EYE_R.z) / 0.013)
    d = min(d_l, d_r)
    if p.y > -0.075:
        return 0.0
    return math.exp(-((max(0.0, d - 0.55) / 0.45) ** 2))

# ==============================================================================
# STEP 1: STRONG TAUBIN-STYLE SMOOTHING ACROSS FACE, FOREHEAD, CHEEKS, JAW, CHIN
#   (Wipes out all lumps, wrinkles, under-eye creases, and crooked mouth lines
#    without shrinking overall head volume!)
# ==============================================================================
for it in range(18):
    # Alternating positive (smooth) and tiny negative (inflate/volume-preserve) Taubin pass
    lam = 0.48 if (it % 2 == 0) else -0.30
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        # Keep neck seam pinned cleanly (z < 1.495)
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.022))
        ep = eye_protect(p)
        # Protect nasal tip slightly less on negative pass so nose stays crisp
        nose_tip = math.exp(-((p.x / 0.014) ** 2 + ((p.z - 1.588) / 0.012) ** 2)) if p.y < -0.11 else 0.0
        w_smooth = neck_fade * (1.0 - 0.88 * ep) * (1.0 - 0.35 * nose_tip)
        if w_smooth < 0.02:
            continue
        avg = Vector((0, 0, 0))
        for j in adj[i]:
            avg += wpts[j]
        avg /= len(adj[i])
        next_w[i] = p + (avg - p) * (lam * w_smooth)
    wpts = next_w

# ==============================================================================
# STEP 2: CLEAN PIXAR ANATOMY RESCULPT (Matching 038EE13E AFTER Reference)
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
    neck_fade = max(0.0, min(1.0, (z - 1.495) / 0.025))

    # A. TAPER BOXY JAW CORNERS & SOFTEN SHARP CHIN SHELF -> Clean Pixar Oval Jawline
    #    Pull overly wide square jaw corners (|x| ~ 0.055..0.085, z ~ 1.515..1.565) smoothly inward
    if 1.505 <= z <= 1.580 and ax > 0.038:
        jaw_z = math.exp(-((z - 1.535) / 0.028) ** 2)
        jaw_x = max(0.0, min(1.0, (ax - 0.038) / 0.032))
        jaw_y = max(0.0, min(1.0, (-0.010 - y) / 0.065))
        p.x -= sx * 0.0055 * jaw_z * jaw_x * jaw_y * neck_fade
        p.z += 0.0022 * jaw_z * jaw_x * jaw_y * neck_fade

    #    Round out the sharp flat bottom chin shelf (|x| < 0.032, z ~ 1.502..1.535)
    if 1.500 <= z <= 1.542 and ax < 0.042 and y < -0.05:
        chin_x = math.exp(-((ax / 0.024) ** 2))
        chin_z = math.exp(-((z - 1.518) / 0.014) ** 2)
        # Gently lift sharp bottom-front corner & round chin slightly forward/softer
        p.z += 0.0022 * chin_x * chin_z * neck_fade
        p.y -= 0.0018 * chin_x * chin_z * front

    # B. FILL GAUNT CHEEK HOLLOWS & SOFTEN HARSH UNDER-EYE RIDGE
    #    Youthful rounded Pixar cheeks (|x| in [0.024, 0.064], z in [1.545, 1.608])
    if 1.540 <= z <= 1.615 and 0.018 <= ax <= 0.072 and y < -0.04:
        cheek_x = math.exp(-((ax - 0.044) / 0.018) ** 2)
        cheek_z = math.exp(-((z - 1.576) / 0.024) ** 2)
        p.y -= 0.0042 * cheek_x * cheek_z * front
        p.x += sx * 0.0016 * cheek_x * cheek_z * front

    #    Smooth out any hollow under-eye crease (z ~ 1.602..1.612, |x| ~ 0.022..0.048)
    if 1.595 <= z <= 1.616 and 0.015 <= ax <= 0.055 and y < -0.07:
        ue_x = math.exp(-((ax - 0.034) / 0.015) ** 2)
        ue_z = math.exp(-((z - 1.604) / 0.008) ** 2)
        p.y -= 0.0022 * ue_x * ue_z * front

    # C. CLEAN, FULLER PIXAR NOSE (Straight bridge, soft rounded tip, smooth wings)
    if 1.580 <= z <= 1.642 and ax < 0.026 and y < -0.095:
        # Smooth straight bridge
        br_z = math.exp(-((z - 1.612) / 0.020) ** 2)
        br_x = math.exp(-((ax / 0.009) ** 2))
        p.y -= 0.0022 * br_z * br_x
        # Soft rounded tip
        tip_z = math.exp(-((z - 1.590) / 0.009) ** 2)
        tip_x = math.exp(-((ax / 0.011) ** 2))
        p.y -= 0.0028 * tip_z * tip_x
        p.z += 0.0010 * tip_z * tip_x

    # D. CLEAN, SYMMETRICAL PIXAR LIPS (Cupid's bow upper lip + fuller lower lip)
    if 1.540 <= z <= 1.578 and ax < 0.032 and y < -0.095:
        wx = max(0.0, 1.0 - (ax / 0.027) ** 2)
        z_seam = 1.5585 + 0.0018 * min(1.0, (ax / 0.026) ** 2)
        dz = z - z_seam
        # Upper lip pillow with subtle Cupid's bow peaks at |x| ~ 0.0065
        cupid = 0.88 + 0.18 * math.exp(-(((ax - 0.0065) / 0.0055) ** 2))
        ul_v = math.exp(-(((dz - 0.0046) / 0.0038) ** 2))
        p.y -= 0.0036 * ul_v * (wx ** 0.7) * cupid
        # Lower lip soft rounded pillow
        ll_v = math.exp(-(((dz + 0.0052) / 0.0044) ** 2))
        p.y -= 0.0042 * ll_v * (wx ** 0.75)
        # Subtle clean lip parting line
        seam_v = math.exp(-((dz / 0.0016) ** 2))
        p.y += 0.0022 * seam_v * (wx ** 0.7)
        # Gentle mentolabial (under-lip) contour above chin
        ml_v = math.exp(-(((dz + 0.0125) / 0.0045) ** 2))
        p.y += 0.0016 * ml_v * (wx ** 0.8)

# 2 final gentle smoothing passes so every transition is silky Pixar-smooth
for _ in range(3):
    next_w = [p.copy() for p in wpts]
    for i in range(n_verts):
        if is_boundary[i] or not adj[i]:
            continue
        p = wpts[i]
        if p.z < 1.495:
            continue
        neck_fade = max(0.0, min(1.0, (p.z - 1.495) / 0.022))
        ep = eye_protect(p)
        avg = Vector((0, 0, 0))
        for j in adj[i]:
            avg += wpts[j]
        avg /= len(adj[i])
        next_w[i] = p.lerp(avg, 0.25 * neck_fade * (1.0 - 0.85 * ep))
    wpts = next_w

# Write updated Basis & propagate delta to buildSlim / buildBroad / frameFem / lipsFull / mouthWide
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

# ==============================================================================
# STEP 3: REBUILD CLEAN jawOpen + mouthSmileLeft/Right ON SMOOTH NEW BASIS
# ==============================================================================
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

# Tuck ears slightly closer & smoother
if ears and ears.type == 'MESH':
    bm_e = bmesh.new()
    bm_e.from_mesh(ears.data)
    bm_e.verts.ensure_lookup_table()
    ew = [head_to_world @ v.co for v in bm_e.verts]
    for _ in range(3):
        nw = []
        for i, v in enumerate(bm_e.verts):
            if not v.link_edges:
                nw.append(ew[i].copy())
                continue
            avg = sum((ew[e.other_vert(v).index] for e in v.link_edges), Vector((0, 0, 0))) / len(v.link_edges)
            nw.append(ew[i].lerp(avg, 0.28))
        ew = nw
    for i, p in enumerate(ew):
        sx = 1.0 if p.x >= 0 else -1.0
        if abs(p.x) > 0.074:
            p.x -= sx * 0.0022
        bm_e.verts[i].co = world_to_head @ p
    bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
    bm_e.to_mesh(ears.data)
    bm_e.free()
    ears.data.update()

bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print(f"[resculpt] Saved smooth Pixar head to {BLEND_PATH}")

# ==============================================================================
# STEP 4: EXPORT CLEAN sd_base_v3.glb (Fixing Brows transform + Smooth Head Skin)
# ==============================================================================
if os.path.exists(GLB_PATH) and not os.path.exists(BACKUP_PATH):
    shutil.copy2(GLB_PATH, BACKUP_PATH)

exp_col = bpy.data.collections.get("_GLB_EXPORT_TMP")
if exp_col:
    for obj in list(exp_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(exp_col)

exp_col = bpy.data.collections.new("_GLB_EXPORT_TMP")
bpy.context.scene.collection.children.link(exp_col)

pre_objs = set(bpy.data.objects)
# Import from backup (original clean template) if available, else current GLB
template_glb = BACKUP_PATH if os.path.exists(BACKUP_PATH) else GLB_PATH
bpy.ops.import_scene.gltf(filepath=template_glb)
imp_objs = [o for o in bpy.data.objects if o not in pre_objs]

for o in imp_objs:
    for c in list(o.users_collection):
        c.objects.unlink(o)
    exp_col.objects.link(o)

def base_name(name):
    parts = name.rsplit(".", 1)
    return parts[0] if len(parts) == 2 and parts[1].isdigit() else name

imp_by_base = {}
exp_rig = None
for o in imp_objs:
    if o.type == 'ARMATURE':
        exp_rig = o
    imp_by_base[base_name(o.name)] = o

# Create a clean smooth head `skin` material WITHOUT the old low-poly normal map
smooth_head_skin = bpy.data.materials.new("skin")
smooth_head_skin.use_nodes = True
bsdf_s = smooth_head_skin.node_tree.nodes.get("Principled BSDF")
if bsdf_s:
    bsdf_s.inputs["Base Color"].default_value = (0.83, 0.63, 0.50, 1.0)
    bsdf_s.inputs["Roughness"].default_value = 0.50
    if "Specular IOR Level" in bsdf_s.inputs:
        bsdf_s.inputs["Specular IOR Level"].default_value = 0.34

def copy_mesh_with_shapekeys(src_obj, dst_obj, extra_mesh_obj=None, override_mat=None):
    src_data = src_obj.data
    dst_mats = [override_mat] if override_mat is not None else list(dst_obj.data.materials)

    new_me = src_data.copy()
    new_me.materials.clear()
    for m in dst_mats:
        new_me.materials.append(m)
    for poly in new_me.polygons:
        poly.material_index = 0
        poly.use_smooth = True

    if extra_mesh_obj is not None:
        ed = extra_mesh_obj.data
        base_vcount = len(new_me.vertices)
        extra_vcount = len(ed.vertices)
        sk_coords = {}
        sk_names = []
        if new_me.shape_keys:
            for kb in new_me.shape_keys.key_blocks:
                sk_names.append(kb.name)
                sk_coords[kb.name] = [v.co.copy() for v in kb.data]

        bm = bmesh.new()
        bm.from_mesh(new_me)
        bm_extra = bmesh.new()
        bm_extra.from_mesh(ed)
        xf = src_obj.matrix_world.inverted() @ extra_mesh_obj.matrix_world
        vmap = [bm.verts.new(xf @ v.co) for v in bm_extra.verts]
        for f in bm_extra.faces:
            try:
                nf = bm.faces.new([vmap[v.index] for v in f.verts])
                nf.smooth = True
                nf.material_index = 0
            except ValueError:
                pass
        bm_extra.free()

        if new_me.shape_keys:
            dst_obj.data = new_me
            dst_obj.shape_key_clear()
        bm.to_mesh(new_me)
        bm.free()

        dst_obj.data = new_me
        extra_cos = [new_me.vertices[base_vcount + i].co.copy() for i in range(extra_vcount)]
        for name in sk_names:
            kb = dst_obj.shape_key_add(name=name, from_mix=False)
            coords = sk_coords[name]
            for i, co in enumerate(coords):
                kb.data[i].co = co
            for i, co in enumerate(extra_cos):
                kb.data[base_vcount + i].co = co
            kb.value = 0.0

        dst_obj.vertex_groups.clear()
        for vg in src_obj.vertex_groups:
            nvg = dst_obj.vertex_groups.new(name=vg.name)
            for vi in range(base_vcount):
                try:
                    w = vg.weight(vi)
                    if w > 0.0:
                        nvg.add([vi], w, 'REPLACE')
                except RuntimeError:
                    pass
        head_vg = dst_obj.vertex_groups.get("Head") or dst_obj.vertex_groups.new(name="Head")
        head_vg.add(list(range(base_vcount, base_vcount + extra_vcount)), 1.0, 'REPLACE')
    else:
        dst_obj.data = new_me
        dst_obj.vertex_groups.clear()
        for vg in src_obj.vertex_groups:
            nvg = dst_obj.vertex_groups.new(name=vg.name)
            for vi in range(len(new_me.vertices)):
                try:
                    w = vg.weight(vi)
                    if w > 0.0:
                        nvg.add([vi], w, 'REPLACE')
                except RuntimeError:
                    pass
        if new_me.shape_keys:
            for kb in new_me.shape_keys.key_blocks:
                kb.value = 0.0

    for m in dst_obj.modifiers:
        if m.type == 'ARMATURE':
            m.object = exp_rig
    new_me.update()

# 4a. Update all Head_* variants with smooth new head + ears + clean normal-map-free skin!
for hv in [k for k in imp_by_base.keys() if k.startswith("Head_")]:
    copy_mesh_with_shapekeys(head, imp_by_base[hv], extra_mesh_obj=ears, override_mat=smooth_head_skin)

# 4b. Single-material vertex-colored Teeth (teeth + dark mouth cavity + tongue)
dst_teeth = imp_by_base.get("Teeth")
if teeth and dst_teeth:
    new_tme = teeth.data.copy()
    mat_colors = {
        0: (0.95, 0.93, 0.89, 1.0),
        1: (0.065, 0.010, 0.014, 1.0),
        2: (0.52, 0.15, 0.17, 1.0),
    }
    if "Col" in new_tme.color_attributes:
        new_tme.color_attributes.remove(new_tme.color_attributes["Col"])
    vcol = new_tme.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    for poly in new_tme.polygons:
        col = mat_colors.get(poly.material_index, (0.95, 0.93, 0.89, 1.0))
        for li in poly.loop_indices:
            vcol.data[li].color = col
        poly.material_index = 0
        poly.use_smooth = True

    teeth_mat = dst_teeth.data.materials[0] if dst_teeth.data.materials else bpy.data.materials.new("teeth")
    teeth_mat.name = "teeth"
    teeth_mat.use_nodes = True
    nt = teeth_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    vcol_n = nt.nodes.new("ShaderNodeVertexColor")
    vcol_n.layer_name = "Col"
    bsdf.inputs["Roughness"].default_value = 0.28
    nt.links.new(vcol_n.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    new_tme.materials.clear()
    new_tme.materials.append(teeth_mat)

    bpy.context.view_layer.update()
    xf_t = dst_teeth.matrix_world.inverted() @ teeth.matrix_world
    for v in new_tme.vertices:
        v.co = xf_t @ v.co
    new_tme.update()
    dst_teeth.data = new_tme
    dst_teeth.hide_viewport = False
    dst_teeth.hide_render = False

# 4c. Fix Brows_* bone-parented placement! (Convert from world space into dst_b local space!)
if brows:
    deps = bpy.context.evaluated_depsgraph_get()
    be = brows.evaluated_get(deps)
    bm_eval = be.to_mesh()
    brow_world_cos = [brows.matrix_world @ v.co for v in bm_eval.vertices]
    be.to_mesh_clear()

    bpy.context.view_layer.update()
    for bname in ("Brows_soft", "Brows_arched", "Brows_bold"):
        dst_b = imp_by_base.get(bname)
        if dst_b:
            new_bme = brows.data.copy()
            dst_mats = list(dst_b.data.materials)
            new_bme.materials.clear()
            for m in dst_mats:
                new_bme.materials.append(m)
            for poly in new_bme.polygons:
                poly.material_index = 0
                poly.use_smooth = True
            inv_b = dst_b.matrix_world.inverted()
            for vi, wco in enumerate(brow_world_cos):
                new_bme.vertices[vi].co = inv_b @ wco
            new_bme.update()
            dst_b.data = new_bme
            dst_b.modifiers.clear()
            print(f"[export] Fixed bone-parented {bname}")

# 4d. Swap Eyes, Iris, Pupils, Lids_almond, Lashes_almond, Underwear, and all 15 Body_* regions
#     Note: Eyes/Iris/Pupils/Lids/Lashes are bone-parented to Head -> transform in world space!
bone_parent_pairs = [
    ("Eyes.002", "Eyes"),
    ("Iris.002", "Iris"),
    ("Pupils.002", "Pupils"),
    ("Lids_almond.002", "Lids_almond"),
    ("Lashes_almond.002", "Lashes_almond"),
]
deps = bpy.context.evaluated_depsgraph_get()
for src_name, dst_base in bone_parent_pairs:
    src_o = bpy.data.objects.get(src_name)
    dst_o = imp_by_base.get(dst_base)
    if src_o and dst_o and dst_o.parent_type == 'BONE':
        oe = src_o.evaluated_get(deps)
        om = oe.to_mesh()
        wcos = [src_o.matrix_world @ v.co for v in om.vertices]
        oe.to_mesh_clear()
        new_me = src_o.data.copy()
        dst_mats = list(dst_o.data.materials)
        new_me.materials.clear()
        for m in dst_mats:
            new_me.materials.append(m)
        inv_d = dst_o.matrix_world.inverted()
        if not new_me.shape_keys:
            for vi, wco in enumerate(wcos):
                new_me.vertices[vi].co = inv_d @ wco
            new_me.update()
            dst_o.data = new_me
            dst_o.modifiers.clear()
    elif src_o and dst_o:
        copy_mesh_with_shapekeys(src_o, dst_o)

skinned_pairs = [
    ("Underwear.002", "Underwear"),
    ("Body_neck.002", "Body_neck"),
    ("Body_shoulders.002", "Body_shoulders"),
    ("Body_chest.002", "Body_chest"),
    ("Body_abdomen.002", "Body_abdomen"),
    ("Body_waist.002", "Body_waist"),
    ("Body_hips.002", "Body_hips"),
    ("Body_upperArms.002", "Body_upperArms"),
    ("Body_elbows.002", "Body_elbows"),
    ("Body_forearms.002", "Body_forearms"),
    ("Body_hands.002", "Body_hands"),
    ("Body_thighs.002", "Body_thighs"),
    ("Body_knees.002", "Body_knees"),
    ("Body_shins.002", "Body_shins"),
    ("Body_ankles.002", "Body_ankles"),
    ("Body_feet.002", "Body_feet"),
]
for src_name, dst_base in skinned_pairs:
    src_o = bpy.data.objects.get(src_name)
    dst_o = imp_by_base.get(dst_base)
    if src_o and dst_o:
        copy_mesh_with_shapekeys(src_o, dst_o)

# Strip .00x suffixes for clean glTF node names
renamed = []
for o in imp_objs:
    bn = base_name(o.name)
    if o.name != bn:
        existing = bpy.data.objects.get(bn)
        if existing and existing not in imp_objs:
            existing.name = f"__HOLD_{bn}"
            renamed.append((existing, bn))
        o.name = bn

# Ensure smooth_head_skin is named exactly "skin"
smooth_head_skin.name = "skin"

bpy.ops.object.select_all(action='DESELECT')
for o in imp_objs:
    o.hide_viewport = False
    o.hide_render = False
    o.select_set(True)
if exp_rig:
    bpy.context.view_layer.objects.active = exp_rig

bpy.ops.export_scene.gltf(
    filepath=GLB_PATH,
    export_format='GLB',
    use_selection=True,
    export_apply=False,
    export_morph=True,
    export_morph_normal=True,
    export_skins=True,
    export_animations=True,
    export_materials='EXPORT',
    export_attributes=True,
    export_draco_mesh_compression_enable=False,
)
print(f"[export] SUCCESS -> {GLB_PATH} ({os.path.getsize(GLB_PATH) / (1024*1024):.2f} MB)")

# Clean up temp export collection
for o in list(exp_col.objects):
    bpy.data.objects.remove(o, do_unlink=True)
bpy.data.collections.remove(exp_col)
for obj, orig_name in renamed:
    obj.name = orig_name
bpy.context.view_layer.update()
print("[export] Done!")
