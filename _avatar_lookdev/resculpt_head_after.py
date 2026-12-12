"""
Master High-Res Head Resculpt Script (Front & Side Profile AFTER Reference)
Matches 038EE13E-B365-4B41-9404-7BB1FA62CF4E.png / 28EB1CD1-9D62-4F05-A694-8E7A85FAD4DB.png:
  1. Full Head (Front & Profile): Smooth convex cranium/temples (ZERO divot by ear), upright forehead,
     youthful smooth cheeks, clean oval chin & crisp horizontal jawline + gonial angle.
  2. Eye & Eyebrow: Sculpted beveled warm-brown brows close to brow ridge, crisp almond upper-lid crease,
     smooth lower-lid transition, detailed fibrous radial blue iris with dark limbal ring.
  3. Nose: Clean straight bridge, sleek rounded tip, sculpted alar nostril wings & crisp alar creases.
  4. Mouth & Lips: Defined Cupid's-bow upper lip, crisp upturned smile line, plush lower lip,
     clear mentolabial crease, natural rose-terracotta vermilion coloration.
  5. Ear: Seamless convex skull behind ear + true anatomical sculpted ear (helix curling into crus,
     Y-forked antihelix, deep concha bowl, tragus, antitragus, intertragic notch, soft earlobe).
"""
import bpy
import bmesh
import math
from mathutils import Vector

scene = bpy.context.scene
vl = bpy.context.view_layer

def set_col_exclude(lc, visible_names):
    if lc.collection.name in visible_names:
        lc.exclude = False
        lc.hide_viewport = False
    elif lc.collection != scene.collection:
        lc.exclude = True
    for child in lc.children:
        set_col_exclude(child, visible_names)

set_col_exclude(vl.layer_collection, {"ITERATION", "LOOKDEV"})

iter_col = bpy.data.collections.get("ITERATION")
assert iter_col is not None, "ITERATION collection not found"

def find_in_iter(prefix):
    for o in iter_col.objects:
        if o.name == prefix or o.name.startswith(prefix + "."):
            return o
    return None

rig = find_in_iter("BaseAvatar_Rig")
head = find_in_iter("Head_oval")
brows = find_in_iter("Brows_soft")
lids = find_in_iter("Lids_almond")
lashes = find_in_iter("Lashes_almond")
iris = find_in_iter("Iris")
eyes = find_in_iter("Eyes")

# 1. Reload untouched meshes from sd_base_v3.glb so every pass starts clean
for o in (head, brows, lids, lashes, iris):
    if o:
        for m in list(o.modifiers):
            if m.type == 'SUBSURF':
                o.modifiers.remove(m)

glb_path = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/artifacts/mobile/assets/avatar/sd_base_v3.glb"
before_objs = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=glb_path)
new_objs = [o for o in bpy.data.objects if o not in before_objs]

refresh_map = {
    "Head_oval": head,
    "Brows_soft": brows,
    "Lids_almond": lids,
    "Lashes_almond": lashes,
    "Iris": iris,
}
for src_prefix, dst_obj in refresh_map.items():
    if dst_obj is None:
        continue
    src_obj = next(
        (o for o in new_objs if o.type == 'MESH' and (o.name == src_prefix or o.name.startswith(src_prefix + "."))),
        None,
    )
    if src_obj:
        old_mats = list(dst_obj.data.materials)
        dst_obj.data = src_obj.data.copy()
        if old_mats:
            dst_obj.data.materials.clear()
            for mat in old_mats:
                dst_obj.data.materials.append(mat)

for o in new_objs:
    bpy.data.objects.remove(o, do_unlink=True)

set_col_exclude(vl.layer_collection, {"ITERATION", "LOOKDEV"})

def weld_vertices_preserve_shapekeys(obj, dist=0.0002):
    if obj is None or obj.type != 'MESH':
        return
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    vl.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=dist)
    bpy.ops.object.mode_set(mode='OBJECT')

weld_vertices_preserve_shapekeys(head, dist=0.0002)
weld_vertices_preserve_shapekeys(brows, dist=0.0001)
weld_vertices_preserve_shapekeys(lids, dist=0.0001)
weld_vertices_preserve_shapekeys(lashes, dist=0.0001)
weld_vertices_preserve_shapekeys(iris, dist=0.0001)

def subdivide_preserve_shapekeys(obj, levels=1):
    if obj is None or obj.type != 'MESH':
        return
    arm_states = []
    for m in obj.modifiers:
        if m.type == 'ARMATURE':
            arm_states.append((m, m.show_viewport, m.show_render))
            m.show_viewport = False
            m.show_render = False

    sub = obj.modifiers.new(name="__TEMP_SUBSURF", type='SUBSURF')
    sub.subdivision_type = 'CATMULL_CLARK'
    sub.levels = levels
    sub.render_levels = levels
    sub.boundary_smooth = 'PRESERVE_CORNERS'

    has_sk = obj.data.shape_keys is not None and len(obj.data.shape_keys.key_blocks) > 0
    sk_data = []
    saved_vals = []
    if has_sk:
        kbs = obj.data.shape_keys.key_blocks
        saved_vals = [kb.value for kb in kbs]
        for kb in kbs:
            kb.value = 0.0

    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    new_mesh = bpy.data.meshes.new_from_object(
        eval_obj,
        preserve_all_data_layers=True,
        depsgraph=depsgraph,
    )
    new_mesh.name = obj.name + "_hi"

    if has_sk:
        kbs = obj.data.shape_keys.key_blocks
        for i, kb in enumerate(kbs):
            if i == 0:
                continue
            for k2 in kbs:
                k2.value = 0.0
            kb.value = 1.0
            bpy.context.view_layer.update()
            depsgraph = bpy.context.evaluated_depsgraph_get()
            ev = obj.evaluated_get(depsgraph)
            em = ev.to_mesh()
            coords = [0.0] * (len(em.vertices) * 3)
            em.vertices.foreach_get("co", coords)
            ev.to_mesh_clear()
            sk_data.append((kb.name, coords, kb.slider_min, kb.slider_max, saved_vals[i]))

    obj.modifiers.remove(sub)
    obj.data = new_mesh

    if has_sk:
        obj.shape_key_add(name="Basis", from_mix=False)
        for name, coords, smin, smax, val in sk_data:
            nk = obj.shape_key_add(name=name, from_mix=False)
            nk.data.foreach_set("co", coords)
            nk.slider_min = smin
            nk.slider_max = smax
            nk.value = val

    for m, sv, sr in arm_states:
        m.show_viewport = sv
        m.show_render = sr

    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()

# 2 levels on Head_oval (~35k verts) for genuinely crisp lips, nostrils, eyelid creases & jawline
# (we can decimate/bake back to mobile budget once approved!)
subdivide_preserve_shapekeys(head, levels=2)
subdivide_preserve_shapekeys(brows, levels=1)
subdivide_preserve_shapekeys(lids, levels=1)
subdivide_preserve_shapekeys(lashes, levels=1)
subdivide_preserve_shapekeys(iris, levels=1)

def gauss(d, s):
    return math.exp(-0.5 * (d / s) ** 2)

def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)

def build_adj(me):
    adj = [[] for _ in range(len(me.vertices))]
    for e in me.edges:
        a, b = e.vertices[0], e.vertices[1]
        adj[a].append(b)
        adj[b].append(a)
    return adj

def apply_deltas_to_mesh(obj, deltas):
    if obj.data.shape_keys:
        for kb in obj.data.shape_keys.key_blocks:
            for i, d in enumerate(deltas):
                if d.length_squared > 0.0:
                    kb.data[i].co += d
    else:
        for i, d in enumerate(deltas):
            if d.length_squared > 0.0:
                obj.data.vertices[i].co += d
    obj.data.update()

def get_eval_wpts(obj):
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(depsgraph)
    em = ev.to_mesh()
    mw = ev.matrix_world
    pts = [mw @ v.co for v in em.vertices]
    ev.to_mesh_clear()
    return pts

# 2. PASS 1: Smoothly flatten ONLY the old ear pinna via iterative Laplacian relaxation -> 100% convex skull, ZERO divot
adj = build_adj(head.data)
wpts = get_eval_wpts(head)

ear_patch_weights = []
for p in wpts:
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    w = (
        smoothstep(0.078, 0.088, ax)
        * smoothstep(-0.022, -0.004, y)
        * smoothstep(0.048, 0.030, y)
        * smoothstep(1.568, 1.584, z)
        * smoothstep(1.658, 1.640, z)
    )
    ear_patch_weights.append(w)

cur_pts = [p.copy() for p in wpts]
for _ in range(36):
    next_pts = [p.copy() for p in cur_pts]
    for i, w in enumerate(ear_patch_weights):
        if w <= 0.001 or not adj[i]:
            continue
        avg = sum((cur_pts[nb] for nb in adj[i]), Vector()) / len(adj[i])
        next_pts[i] = cur_pts[i].lerp(avg, 0.65 * w)
    cur_pts = next_pts

apply_deltas_to_mesh(head, [cur_pts[i] - wpts[i] for i in range(len(wpts))])

# 3. PASS 2: High-Resolution Anatomical Resculpt Matching AFTER Front & Profile Breakdown
wpts = get_eval_wpts(head)
deltas = [Vector((0.0, 0.0, 0.0)) for _ in range(len(wpts))]

for i, p in enumerate(wpts):
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    sx = 1.0 if x >= 0 else -1.0
    dx, dy, dz = 0.0, 0.0, 0.0

    # --- A. CRANIUM, FOREHEAD & FULL SMOOTH TEMPLES ---
    if y < 0.02 and z > 1.638:
        w_fh = gauss(ax, 0.078) * gauss(z - 1.698, 0.038) * smoothstep(-0.04, -0.095, y)
        dy -= 0.0095 * w_fh
        dz += 0.0018 * w_fh

        w_temple = gauss(ax - 0.068, 0.025) * gauss(z - 1.676, 0.032) * gauss(y + 0.055, 0.042)
        dx += sx * 0.0042 * w_temple
        dy -= 0.0022 * w_temple

        # Soften harsh glabella/brow ridge overhang
        w_brow_bump = gauss(ax, 0.046) * gauss(z - 1.658, 0.015) * smoothstep(-0.110, -0.128, y)
        dy += 0.0056 * w_brow_bump

    # --- B. EYE SOCKET: Smooth lower-lid transition + crisp upper-lid crease fold ---
    if y < -0.085 and 1.608 <= z <= 1.652 and 0.014 <= ax <= 0.058:
        # Soften deep lower-lid trench
        w_undereye = gauss(ax - 0.035, 0.015) * gauss(z - 1.617, 0.008) * smoothstep(-0.095, -0.115, y)
        dy -= 0.0028 * w_undereye

        # Subtle sculpted upper-eyelid crease fold above eye (z ~ 1.646)
        w_crease_lid = gauss(ax - 0.034, 0.014) * gauss(z - 1.6465, 0.0028) * smoothstep(-0.105, -0.120, y)
        dy += 0.0018 * w_crease_lid

    # --- C. NOSE (Front & Profile AFTER: straight bridge, sleek rounded tip, sculpted alae & crisp alar creases) ---
    if y < -0.090 and 1.568 <= z <= 1.648 and ax < 0.040:
        w_nasion = gauss(ax, 0.015) * gauss(z - 1.632, 0.014)
        dy -= 0.0034 * w_nasion

        w_bridge = gauss(ax, 0.012) * gauss(z - 1.614, 0.014)
        dy -= 0.0030 * w_bridge

        # Clean rounded tip
        w_tip = gauss(ax, 0.012) * gauss(z - 1.594, 0.0095) * smoothstep(-0.124, -0.145, y)
        dy -= 0.0028 * w_tip
        dz -= 0.0018 * w_tip

        # Rounded alar nostril wings
        w_ala = gauss(ax - 0.0155, 0.0068) * gauss(z - 1.588, 0.0075) * smoothstep(-0.110, -0.128, y)
        dx += sx * 0.0028 * w_ala
        dy -= 0.0026 * w_ala

        # Crisp alar groove right above/outside each nostril wing
        w_alar_groove = gauss(ax - 0.0195, 0.0035) * gauss(z - 1.592, 0.0055) * smoothstep(-0.108, -0.122, y)
        dy += 0.0018 * w_alar_groove

    # --- D. MOUTH & LIPS (Front & Profile AFTER: crisp Cupid's bow, lush lower lip, wider gentle smile, mentolabial crease) ---
    if y < -0.082 and 1.518 <= z <= 1.585 and ax < 0.054:
        # Smooth philtrum with subtle central philtral dimple
        w_phil = gauss(ax, 0.018) * gauss(z - 1.571, 0.0075)
        dy -= 0.0020 * w_phil
        w_phil_dimple = gauss(ax, 0.0045) * gauss(z - 1.567, 0.0050)
        dy += 0.0014 * w_phil_dimple

        # Crisp Cupid's-bow upper lip vermilion roll
        cupid_z = 1.5565 + 0.0014 * gauss(ax - 0.0065, 0.0042) - 0.0008 * gauss(ax, 0.0032)
        w_ulip = gauss(ax, 0.023) * gauss(z - cupid_z, 0.0050)
        dy -= 0.0072 * w_ulip
        dz += 0.0008 * w_ulip

        # Crisp vermilion upper border ridge
        w_uborder = gauss(ax, 0.020) * gauss(z - (cupid_z + 0.0036), 0.0018)
        dy -= 0.0018 * w_uborder

        # Clean mouth parting line curving gently up at corners
        part_z = 1.5495 + 0.0020 * smoothstep(0.016, 0.027, ax)
        w_part = gauss(ax, 0.027) * gauss(z - part_z, 0.0022)
        dy += 0.0032 * w_part

        # Subtle dimpled mouth corners
        w_corner = gauss(ax - 0.027, 0.0055) * gauss(z - 1.5512, 0.0045)
        dy += 0.0020 * w_corner

        # Plush rounded lower lip
        w_llip = gauss(ax, 0.020) * gauss(z - 1.5420, 0.0056)
        dy -= 0.0068 * w_llip
        dz -= 0.0006 * w_llip

        # Crisp mentolabial sulcus under lower lip
        w_sulcus = gauss(ax, 0.022) * gauss(z - 1.5310, 0.0058)
        dy += 0.0034 * w_sulcus

    # --- E. YOUTHFUL CHEEKS, ATHLETIC CHIN & CRISP JAWLINE ---
    w_buccal = gauss(ax - 0.052, 0.022) * gauss(z - 1.568, 0.024) * gauss(y + 0.068, 0.032)
    dx += sx * 0.0034 * w_buccal
    dy -= 0.0022 * w_buccal

    w_cheek = gauss(ax - 0.058, 0.020) * gauss(z - 1.602, 0.018) * gauss(y + 0.072, 0.028)
    dx += sx * 0.0022 * w_cheek
    dy -= 0.0015 * w_cheek

    if z <= 1.555:
        w_chin_front = gauss(ax, 0.027) * gauss(z - 1.515, 0.012) * smoothstep(-0.082, -0.105, y)
        dy -= 0.0062 * w_chin_front
        dz += 0.0030 * w_chin_front

        w_submental = gauss(ax, 0.046) * gauss(z - 1.499, 0.014) * smoothstep(-0.112, -0.055, y) * smoothstep(0.015, -0.045, y)
        dz += 0.0092 * w_submental

        w_jaw_front = gauss(ax - 0.038, 0.016) * gauss(z - 1.516, 0.014) * smoothstep(-0.055, -0.095, y)
        dx -= sx * 0.0026 * w_jaw_front
        dz += 0.0018 * w_jaw_front

        jaw_z = 1.513 + 0.30 * max(0.0, min(0.11, y + 0.10))
        w_jaw_ridge = gauss(z - jaw_z, 0.012) * smoothstep(0.030, 0.058, ax) * smoothstep(-0.090, -0.035, y) * smoothstep(0.030, 0.005, y)
        dx += sx * 0.0042 * w_jaw_ridge
        dz -= 0.0020 * w_jaw_ridge

        w_jaw_under = gauss(z - (jaw_z - 0.015), 0.011) * smoothstep(0.025, 0.055, ax) * smoothstep(-0.070, -0.020, y) * smoothstep(0.035, 0.005, y)
        dx -= sx * 0.0046 * w_jaw_under
        dz += 0.0036 * w_jaw_under

    deltas[i] = Vector((dx, dy, dz))

apply_deltas_to_mesh(head, deltas)

# 4. PASS 3: Clay-polish smoothing pass (keeps lips, nostrils, eye rims crisp; makes cranium/cheeks/temple glass-smooth)
wpts = get_eval_wpts(head)
cur_pts = [p.copy() for p in wpts]
smooth_weights = []
for p in wpts:
    x, y, z = p.x, p.y, p.z
    ax = abs(x)
    protect_mouth = gauss(ax, 0.030) * gauss(z - 1.5495, 0.013) * smoothstep(-0.095, -0.115, y)
    protect_nose = gauss(ax, 0.024) * gauss(z - 1.592, 0.016) * smoothstep(-0.110, -0.130, y)
    protect_eye = gauss(ax - 0.034, 0.024) * gauss(z - 1.635, 0.016) * smoothstep(-0.095, -0.115, y)
    protect_neck_seam = smoothstep(1.488, 1.476, z)
    w = max(0.0, 1.0 - max(protect_mouth, protect_nose, protect_eye, protect_neck_seam))
    smooth_weights.append(0.35 * w)

for _ in range(5):
    next_pts = [p.copy() for p in cur_pts]
    for i, w in enumerate(smooth_weights):
        if w <= 0.01 or not adj[i]:
            continue
        avg = sum((cur_pts[nb] for nb in adj[i]), Vector()) / len(adj[i])
        next_pts[i] = cur_pts[i].lerp(avg, w)
    cur_pts = next_pts

apply_deltas_to_mesh(head, [cur_pts[i] - wpts[i] for i in range(len(wpts))])

# 5. Build True Anatomical Pixar Ear (Helix + Crus of Helix + Y-Antihelix + Concha + Tragus + Antitragus + Earlobe)
old_ears = find_in_iter("Head_Ears_Sculpted")
if old_ears:
    bpy.data.objects.remove(old_ears, do_unlink=True)

bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()
ev_h = head.evaluated_get(depsgraph)
em_h = ev_h.to_mesh()

ear_mount_xs = []
offsets = []
cheek_uvs = []
uv_layer_head = head.data.uv_layers.active.data if head.data.uv_layers.active else None
vert_to_uv = {}
if uv_layer_head:
    for poly in head.data.polygons:
        for li in poly.loop_indices:
            vi = head.data.loops[li].vertex_index
            if vi not in vert_to_uv:
                vert_to_uv[vi] = uv_layer_head[li].uv.copy()

for i, v in enumerate(em_h.vertices):
    wco = ev_h.matrix_world @ v.co
    if wco.z > 1.68:
        offsets.append(wco - head.data.vertices[i].co)
    if -0.010 < wco.y < 0.020 and 1.595 < wco.z < 1.630 and abs(wco.x) > 0.065:
        ear_mount_xs.append(abs(wco.x))
    if 0.045 < abs(wco.x) < 0.075 and -0.08 < wco.y < -0.02 and 1.59 < wco.z < 1.63:
        if i in vert_to_uv:
            cheek_uvs.append(vert_to_uv[i])

ev_h.to_mesh_clear()
eval_offset = sum(offsets, Vector((0, 0, 0))) / max(1, len(offsets))
skull_ear_x = sum(ear_mount_xs) / max(1, len(ear_mount_xs))
skin_uv = (
    (sum(u.x for u in cheek_uvs) / len(cheek_uvs), sum(u.y for u in cheek_uvs) / len(cheek_uvs))
    if cheek_uvs
    else (0.5, 0.5)
)

bm = bmesh.new()

def build_anatomical_ear(bm, sign_x, eval_offset, base_x):
    n_ang = 48
    n_rad = 18
    tilt = math.radians(-11.5)

    def contour_uv(theta):
        cu = math.cos(theta)
        cv = math.sin(theta)
        ru = 0.0195 * (1.0 + 0.16 * cv + 0.08 * cu - 0.12 * max(0.0, -cv) * max(0.0, cu))
        rv = 0.0340 * (1.0 + 0.04 * cu)
        return ru * cu + 0.0045 * cv, rv * cv

    def ear_relief(u, v, r, theta):
        un = u / 0.020
        vn = v / 0.034
        attach = smoothstep(-0.98, 0.42, un)
        lobe_tuck = 1.0 - 0.45 * smoothstep(0.0, -0.95, vn)
        base_out = 0.0018 + 0.0110 * attach * lobe_tuck * (0.78 + 0.22 * smoothstep(-0.7, 0.6, vn))

        # 1. Outer Helix rim (wraps from front-top root around back down to lobe)
        is_helix_arc = 1.0 - smoothstep(-0.40, -0.82, un) * smoothstep(0.32, -0.12, vn) * smoothstep(-0.68, -0.28, vn)
        helix = 0.0062 * gauss(r - 0.88, 0.095) * is_helix_arc

        # 2. Crus of Helix (horizontal curl extending from front-upper helix inward into upper concha)
        crus_d = math.hypot((un + 0.32) / 0.45, (vn - 0.14) / 0.14)
        crus = 0.0042 * gauss(crus_d, 0.55)

        # 3. Scaphoid fossa groove inside helix
        scapha = -0.0038 * gauss(r - 0.69, 0.085) * smoothstep(-0.25, 0.65, un) * smoothstep(-0.45, 0.78, vn)

        # 4. Antihelix main curved stem + superior/inferior Y-crura
        anti_r = math.hypot((un - 0.16) / 0.48, (vn + 0.02) / 0.56)
        anti_stem = 0.0048 * gauss(anti_r - 0.70, 0.13) * smoothstep(-0.25, 0.50, un) * smoothstep(-0.52, 0.48, vn)
        sup_crus_d = math.hypot((un - 0.05) / 0.38, (vn - 0.46) / 0.18)
        sup_crus = 0.0032 * gauss(sup_crus_d, 0.55)
        inf_crus_d = math.hypot((un + 0.15) / 0.34, (vn - 0.28) / 0.14)
        inf_crus = 0.0030 * gauss(inf_crus_d, 0.55)

        # 5. Triangular fossa (small hollow between superior & inferior antihelix crura)
        tri_d = math.hypot((un + 0.08) / 0.22, (vn - 0.44) / 0.16)
        tri_fossa = -0.0032 * gauss(tri_d, 0.55)

        # 6. Deep Concha bowl (centered at front-mid)
        concha_d = math.hypot((un + 0.22) / 0.36, (vn + 0.08) / 0.36)
        concha = -0.0062 * gauss(concha_d, 0.50)

        # 7. Tragus tab (crisp cartilage bump at front opening) + Antitragus + Intertragic notch
        tragus_d = math.hypot((un + 0.70) / 0.20, (vn + 0.16) / 0.20)
        tragus = 0.0046 * gauss(tragus_d, 0.52)
        antitragus_d = math.hypot((un + 0.18) / 0.22, (vn + 0.48) / 0.16)
        antitragus = 0.0034 * gauss(antitragus_d, 0.55)
        notch_d = math.hypot((un + 0.46) / 0.16, (vn + 0.44) / 0.16)
        notch = -0.0030 * gauss(notch_d, 0.55)

        # 8. Soft rounded Earlobe
        lobe_d = math.hypot((un + 0.08) / 0.52, (vn + 0.80) / 0.32)
        lobe = 0.0036 * gauss(lobe_d, 0.58)

        front_w = max(
            0.0010,
            base_out + helix + crus + scapha + anti_stem + sup_crus + inf_crus + tri_fossa + concha + tragus + antitragus + notch + lobe,
        )
        back_w = max(-0.007, base_out * 0.35 - 0.0045 * (1.0 - r * r))
        return front_w, back_w

    def to_raw_pos(u, v, w):
        ut = u * math.cos(tilt) - v * math.sin(tilt)
        vt = u * math.sin(tilt) + v * math.cos(tilt)
        wx = sign_x * (base_x - 0.0012 + w)
        wy = 0.0055 + ut
        wz = 1.613 + vt
        return Vector((wx, wy, wz)) - eval_offset

    front_center = bm.verts.new(to_raw_pos(0.0, 0.0, ear_relief(0.0, 0.0, 0.0, 0.0)[0]))
    back_center = bm.verts.new(to_raw_pos(0.0, 0.0, ear_relief(0.0, 0.0, 0.0, 0.0)[1]))

    front_rings = []
    for ir in range(1, n_rad + 1):
        r = ir / n_rad
        ring = []
        for ia in range(n_ang):
            theta = (2.0 * math.pi * ia) / n_ang
            cu, cv = contour_uv(theta)
            u, v = cu * r, cv * r
            fw, bw = ear_relief(u, v, r, theta)
            w = 0.5 * (fw + bw) if ir == n_rad else fw
            ring.append(bm.verts.new(to_raw_pos(u, v, w)))
        front_rings.append(ring)

    back_rings = []
    n_back = 6
    for ir in range(n_back - 1, 0, -1):
        r = (ir / n_back) * 0.92
        ring = []
        for ia in range(n_ang):
            theta = (2.0 * math.pi * ia) / n_ang
            cu, cv = contour_uv(theta)
            u, v = cu * r, cv * r
            fw, bw = ear_relief(u, v, r, theta)
            ring.append(bm.verts.new(to_raw_pos(u, v, bw)))
        back_rings.append(ring)

    def add_face(verts):
        if sign_x < 0:
            verts = list(reversed(verts))
        try:
            bm.faces.new(verts)
        except ValueError:
            pass

    for ia in range(n_ang):
        ia2 = (ia + 1) % n_ang
        add_face([front_center, front_rings[0][ia], front_rings[0][ia2]])
    for ir in range(len(front_rings) - 1):
        r1, r2 = front_rings[ir], front_rings[ir + 1]
        for ia in range(n_ang):
            ia2 = (ia + 1) % n_ang
            add_face([r1[ia], r2[ia], r2[ia2], r1[ia2]])
    rim, b0 = front_rings[-1], back_rings[0]
    for ia in range(n_ang):
        ia2 = (ia + 1) % n_ang
        add_face([rim[ia], b0[ia], b0[ia2], rim[ia2]])
    for ir in range(len(back_rings) - 1):
        r1, r2 = back_rings[ir], back_rings[ir + 1]
        for ia in range(n_ang):
            ia2 = (ia + 1) % n_ang
            add_face([r1[ia], r2[ia], r2[ia2], r1[ia2]])
    blast = back_rings[-1]
    for ia in range(n_ang):
        ia2 = (ia + 1) % n_ang
        add_face([blast[ia], back_center, blast[ia2]])

build_anatomical_ear(bm, 1.0, eval_offset, skull_ear_x)
build_anatomical_ear(bm, -1.0, eval_offset, skull_ear_x)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

ears_mesh = bpy.data.meshes.new("Head_Ears_Sculpted_Mesh")
bm.to_mesh(ears_mesh)
bm.free()

uv_name = head.data.uv_layers[0].name if head.data.uv_layers else "UVMap"
uv_layer = ears_mesh.uv_layers.new(name=uv_name)
for loop in uv_layer.data:
    loop.uv = skin_uv

ears_mesh.polygons.foreach_set("use_smooth", [True] * len(ears_mesh.polygons))
ears_mesh.update()

ears_obj = bpy.data.objects.new("Head_Ears_Sculpted", ears_mesh)
iter_col.objects.link(ears_obj)
ears_obj.parent = rig
ears_obj.matrix_parent_inverse = head.matrix_parent_inverse.copy()

vg = ears_obj.vertex_groups.new(name="Head")
vg.add(list(range(len(ears_mesh.vertices))), 1.0, 'REPLACE')
arm_mod = ears_obj.modifiers.new(name="Armature", type='ARMATURE')
arm_mod.object = rig

if head.data.materials:
    ears_obj.data.materials.append(head.data.materials[0])

# Ensure outward ear normals
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()
ev_e = ears_obj.evaluated_get(depsgraph)
em_e = ev_e.to_mesh()
dots = [p.normal.x for p in em_e.polygons if (ev_e.matrix_world @ p.center).x > skull_ear_x + 0.006]
ev_e.to_mesh_clear()
if dots and (sum(dots) / len(dots)) < 0:
    bm2 = bmesh.new()
    bm2.from_mesh(ears_mesh)
    bmesh.ops.reverse_faces(bm2, faces=bm2.faces)
    bm2.to_mesh(ears_mesh)
    bm2.free()
    ears_mesh.polygons.foreach_set("use_smooth", [True] * len(ears_mesh.polygons))
    ears_mesh.update()

for cattr in head.data.color_attributes:
    if cattr.name == "FaceWarmth":
        continue
    eattr = ears_mesh.color_attributes.new(name=cattr.name, type=cattr.data_type, domain=cattr.domain)
    c0 = tuple(cattr.data[0].color) if len(cattr.data) else (1, 1, 1, 1)
    for d in eattr.data:
        d.color = c0

# 6. Paint FaceWarmth (crisp rose-terracotta lips, warm cheek blush, nostril & ear concha shading)
def paint_face_warmth(obj, is_ears=False):
    me = obj.data
    col_attr = (
        me.color_attributes["FaceWarmth"]
        if "FaceWarmth" in me.color_attributes
        else me.color_attributes.new(name="FaceWarmth", type='BYTE_COLOR', domain='CORNER')
    )
    wpts = get_eval_wpts(obj)
    v_cols = []
    for p in wpts:
        x, y, z = p.x, p.y, p.z
        ax = abs(x)
        r, g, b = 1.0, 1.0, 1.0
        if is_ears:
            depth = smoothstep(skull_ear_x + 0.011, skull_ear_x + 0.001, ax)
            s = 0.30 * depth * gauss(y - 0.002, 0.013) * gauss(z - 1.612, 0.016)
            r = 1.0 - 0.12 * s
            g = 1.0 - 0.26 * s
            b = 1.0 - 0.28 * s
        else:
            if y < -0.10 and 1.533 <= z <= 1.566 and ax < 0.034:
                cupid_z = 1.5565 + 0.0014 * gauss(ax - 0.0065, 0.0042) - 0.0008 * gauss(ax, 0.0032)
                w_ul = gauss(ax, 0.021) * gauss(z - cupid_z, 0.0042)
                w_ll = gauss(ax, 0.019) * gauss(z - 1.5425, 0.0048)
                w_lip = min(1.0, max(w_ul, w_ll) * 1.20)
                part_z = 1.5495 + 0.0020 * smoothstep(0.016, 0.027, ax)
                w_line = gauss(ax, 0.025) * gauss(z - part_z, 0.0016)
                r = 1.0 - 0.06 * w_lip - 0.16 * w_line
                g = 1.0 - 0.23 * w_lip - 0.28 * w_line
                b = 1.0 - 0.25 * w_lip - 0.28 * w_line

            w_cheek = gauss(ax - 0.048, 0.022) * gauss(z - 1.600, 0.018) * smoothstep(-0.075, -0.105, y)
            w_nose = gauss(ax, 0.014) * gauss(z - 1.594, 0.012) * smoothstep(-0.125, -0.145, y)
            blush = min(1.0, 0.07 * w_cheek + 0.05 * w_nose)
            g -= blush * 0.7
            b -= blush * 0.8

            w_nostril = gauss(ax - 0.0092, 0.0038) * gauss(z - 1.584, 0.0036) * smoothstep(-0.120, -0.132, y)
            r -= 0.16 * w_nostril
            g -= 0.22 * w_nostril
            b -= 0.22 * w_nostril

        v_cols.append((max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)), 1.0))

    for poly in me.polygons:
        for li in poly.loop_indices:
            col_attr.data[li].color = v_cols[me.loops[li].vertex_index]
    me.update()

paint_face_warmth(head, is_ears=False)
paint_face_warmth(ears_obj, is_ears=True)

# 7. Refine Brows, Eyelids, Lashes, and Fibrous Radial Blue Iris
if brows:
    b_wpts = get_eval_wpts(brows)
    inv_rot = brows.matrix_world.to_3x3().inverted()
    mean_z = sum(p.z for p in b_wpts) / max(1, len(b_wpts))
    b_deltas = []
    for p in b_wpts:
        ax = abs(p.x)
        # Closer to brow ridge, flatter/fuller athletic inner 2/3, crisp tapered outer arch
        dz = -0.0028 + 0.0014 * smoothstep(0.032, 0.014, ax) - 0.0020 * smoothstep(0.038, 0.056, ax)
        dz += (p.z - mean_z) * 0.28
        dy = -0.0008 + 0.0015 * smoothstep(0.038, 0.058, ax)
        b_deltas.append(inv_rot @ Vector((0.0, dy, dz)))
    apply_deltas_to_mesh(brows, b_deltas)

    if brows.data.materials:
        bmat = brows.data.materials[0]
        bmat.use_nodes = True
        bsdf = next((n for n in bmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.058, 0.032, 0.018, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.68

if lids:
    l_wpts = get_eval_wpts(lids)
    inv_rot = lids.matrix_world.to_3x3().inverted()
    l_deltas = []
    for p in l_wpts:
        w_rim = gauss(p.z - 1.639, 0.0035) * smoothstep(-0.114, -0.122, p.y)
        l_deltas.append(inv_rot @ Vector((0.0, 0.0, -0.0016 * w_rim)))
    apply_deltas_to_mesh(lids, l_deltas)

if lashes:
    la_wpts = get_eval_wpts(lashes)
    inv_rot = lashes.matrix_world.to_3x3().inverted()
    la_deltas = [inv_rot @ Vector((0.0, 0.0, -0.0014 * smoothstep(1.633, 1.644, p.z))) for p in la_wpts]
    apply_deltas_to_mesh(lashes, la_deltas)

# Fibrous radial blue iris (subtle radial striations + dark limbal ring matching AFTER Eye row!)
if iris and iris.data.materials:
    ime = iris.data
    icol = (
        ime.color_attributes["IrisRadial"]
        if "IrisRadial" in ime.color_attributes
        else ime.color_attributes.new(name="IrisRadial", type='BYTE_COLOR', domain='CORNER')
    )
    l_pts = [v.co for v in ime.vertices if v.co.x >= 0]
    r_pts = [v.co for v in ime.vertices if v.co.x < 0]
    l_ctr = sum(l_pts, Vector()) / max(1, len(l_pts))
    r_ctr = sum(r_pts, Vector()) / max(1, len(r_pts))
    l_max = max([(p - l_ctr).length for p in l_pts] + [1e-5])
    r_max = max([(p - r_ctr).length for p in r_pts] + [1e-5])

    iv_cols = []
    for v in ime.vertices:
        ctr, rmax = (l_ctr, l_max) if v.co.x >= 0 else (r_ctr, r_max)
        rel = v.co - ctr
        t = min(1.0, rel.length / rmax)
        ang = math.atan2(rel.z, rel.x)
        # Subtle fibrous radial streaks
        fiber = 0.88 + 0.12 * math.sin(ang * 18.0 + t * 4.0) * math.cos(ang * 11.0)
        if t < 0.48:
            f = t / 0.48
            col = (0.16 * (1 - f) + 0.06 * f, 0.52 * (1 - f) + 0.30 * f, 0.76 * (1 - f) + 0.64 * f)
        elif t < 0.82:
            f = (t - 0.48) / 0.34
            col = (0.06 * (1 - f) + 0.02 * f, 0.30 * (1 - f) + 0.14 * f, 0.64 * (1 - f) + 0.42 * f)
        else:
            f = (t - 0.82) / 0.18
            col = (0.02 * (1 - f) + 0.008 * f, 0.14 * (1 - f) + 0.025 * f, 0.42 * (1 - f) + 0.075 * f)
        iv_cols.append((col[0] * fiber, col[1] * fiber, col[2] * fiber, 1.0))

    for poly in ime.polygons:
        for li in poly.loop_indices:
            icol.data[li].color = iv_cols[ime.loops[li].vertex_index]
    ime.update()

bpy.ops.wm.save_mainfile()

cam = bpy.data.objects.get("LD_Cam")
if cam:
    cam.data.lens = 85.0
    cam.location = Vector((0.50, -0.78, 1.615))
    direction = Vector((0.0, -0.01, 1.610)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam

for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        sp = area.spaces.active
        sp.shading.type = 'RENDERED'
        sp.shading.render_pass = 'COMBINED'
        sp.region_3d.view_perspective = 'CAMERA'
        area.tag_redraw()

bpy.context.view_layer.update()
print(f"RESCULPT COMPLETE: Head verts={len(head.data.vertices)}, skull_ear_x={skull_ear_x:.4f}")
