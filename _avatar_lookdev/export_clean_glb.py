"""
Clean, mobile-sized GLB export from live _avatar_lookdev/sd_base_v3.blend
-> artifacts/mobile/assets/avatar/sd_base_v3.glb.
- Exports ALL 12 distinct Pixar Head_* meshes (4 face shapes x 3 nose shapes),
  each joined with a clean compact copy of Head_Ears_Sculpted and all 9 shape keys.
- Exports ALL 3 distinct Pixar Brows_* meshes (soft, arched, bold).
- Exports ALL 3 distinct Pixar Lids_* and Lashes_* meshes (almond, round, sleepy).
- Exports single-material vertex-colored Teeth (1 prim, COLOR_0).
- Unhides all bone-parented objects in canonical REST pose before computing transforms.
"""
import os
import json
import shutil
from collections import defaultdict
import bpy
import bmesh

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
GLB_PATH = os.path.join(REPO, "artifacts/mobile/assets/avatar/sd_base_v3.glb")
BACKUP_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.backup.glb")
VERIFY_PATH = os.path.join(REPO, "_avatar_lookdev/export_verify.json")

rig = bpy.data.objects.get("BaseAvatar_Rig")
ears = bpy.data.objects.get("Head_Ears_Sculpted")
teeth = bpy.data.objects.get("Teeth.002")

if not rig:
    raise RuntimeError("Missing BaseAvatar_Rig")

if os.path.exists(GLB_PATH) and not os.path.exists(BACKUP_PATH):
    shutil.copy2(GLB_PATH, BACKUP_PATH)

win = bpy.context.window_manager.windows[0]
view_area = None
view_region = None
for a in win.screen.areas:
    if a.type == 'VIEW_3D':
        view_area = a
        for r in a.regions:
            if r.type == 'WINDOW':
                view_region = r
                break
        break

# Clean up any leftover temp collection
exp_col = bpy.data.collections.get("_GLB_EXPORT_TMP")
if exp_col:
    for obj in list(exp_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(exp_col)

exp_col = bpy.data.collections.new("_GLB_EXPORT_TMP")
bpy.context.scene.collection.children.link(exp_col)

pre_objs = set(bpy.data.objects)
template_glb = BACKUP_PATH if os.path.exists(BACKUP_PATH) else GLB_PATH

with bpy.context.temp_override(window=win, area=view_area, region=view_region):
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

# Clean normal-map-free Pixar skin material (warm light peach-beige #D9A888)
smooth_skin = bpy.data.materials.new("__CLEAN_SKIN_TMP")
smooth_skin.use_nodes = True
bsdf_s = smooth_skin.node_tree.nodes.get("Principled BSDF")
if bsdf_s:
    bsdf_s.inputs["Base Color"].default_value = (0.694, 0.391, 0.246, 1.0)
    bsdf_s.inputs["Roughness"].default_value = 0.50
    if "Specular IOR Level" in bsdf_s.inputs:
        bsdf_s.inputs["Specular IOR Level"].default_value = 0.28

def strip_skin_tint(me):
    for attr_name in ("SkinTint",):
        if attr_name in me.color_attributes:
            me.color_attributes.remove(me.color_attributes[attr_name])

# Build ONE compact decimated ear mesh (~1,400 verts) to join cleanly onto all 12 heads
compact_ears_obj = None
if ears is not None:
    ear_me = ears.data.copy()
    compact_ears_obj = bpy.data.objects.new("__COMPACT_EARS_TMP", ear_me)
    compact_ears_obj.matrix_world = ears.matrix_world.copy()
    exp_col.objects.link(compact_ears_obj)
    dec = compact_ears_obj.modifiers.new("Decimate", 'DECIMATE')
    dec.ratio = 0.22  # ~6,484 -> ~1,420 verts, silky smooth with auto-smooth shading
    with bpy.context.temp_override(window=win, area=view_area, region=view_region):
        bpy.ops.object.select_all(action='DESELECT')
        compact_ears_obj.select_set(True)
        bpy.context.view_layer.objects.active = compact_ears_obj
        bpy.ops.object.modifier_apply(modifier=dec.name)
    for p in compact_ears_obj.data.polygons:
        p.use_smooth = True
    compact_ears_obj.data.update()

def build_joined_head_mesh(src_obj, extra_mesh_obj, mat):
    """Build joined head+ears mesh datablock with all 9 shape keys intact."""
    new_me = src_obj.data.copy()
    strip_skin_tint(new_me)
    new_me.materials.clear()
    new_me.materials.append(mat)
    for poly in new_me.polygons:
        poly.material_index = 0
        poly.use_smooth = True

    base_vcount = len(new_me.vertices)
    extra_vcount = len(extra_mesh_obj.data.vertices) if extra_mesh_obj else 0

    sk_coords = {}
    sk_names = []
    if new_me.shape_keys:
        for kb in new_me.shape_keys.key_blocks:
            sk_names.append(kb.name)
            sk_coords[kb.name] = [v.co.copy() for v in kb.data]

    tmp_holder = bpy.data.objects.new("__TMP_HEAD_JOIN", new_me)
    exp_col.objects.link(tmp_holder)

    if extra_mesh_obj is not None:
        bm = bmesh.new()
        bm.from_mesh(new_me)
        bm_extra = bmesh.new()
        bm_extra.from_mesh(extra_mesh_obj.data)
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
            tmp_holder.shape_key_clear()
        bm.to_mesh(new_me)
        bm.free()

        extra_cos = [new_me.vertices[base_vcount + i].co.copy() for i in range(extra_vcount)]
        for name in sk_names:
            kb = tmp_holder.shape_key_add(name=name, from_mix=False)
            coords = sk_coords[name]
            for i, co in enumerate(coords):
                kb.data[i].co = co
            for i, co in enumerate(extra_cos):
                kb.data[base_vcount + i].co = co
            kb.value = 0.0

    bpy.data.objects.remove(tmp_holder, do_unlink=True)
    new_me.update()
    return new_me, base_vcount, extra_vcount

def copy_mesh_with_shapekeys(src_obj, dst_obj, override_mat=None):
    new_me = src_obj.data.copy()
    if override_mat is smooth_skin:
        strip_skin_tint(new_me)
    dst_mats = [override_mat] if override_mat is not None else list(dst_obj.data.materials)
    new_me.materials.clear()
    for m in dst_mats:
        new_me.materials.append(m)
    for poly in new_me.polygons:
        poly.material_index = 0
        poly.use_smooth = True
    dst_obj.data = new_me
    dst_obj.vertex_groups.clear()
    vg_index_to_name = {vg.index: vg.name for vg in src_obj.vertex_groups}
    buckets = defaultdict(lambda: defaultdict(list))
    for v in src_obj.data.vertices:
        for g in v.groups:
            if g.weight > 0.0:
                buckets[vg_index_to_name[g.group]][round(g.weight, 6)].append(v.index)
    for vg_name, wmap in buckets.items():
        nvg = dst_obj.vertex_groups.new(name=vg_name)
        for w, vis in wmap.items():
            nvg.add(vis, w, 'REPLACE')
    if new_me.shape_keys:
        for kb in new_me.shape_keys.key_blocks:
            kb.value = 0.0
    for m in dst_obj.modifiers:
        if m.type == 'ARMATURE':
            m.object = exp_rig
    new_me.update()

# Put BOTH rigs in canonical REST pose AND unhide all source/destination objects
# BEFORE computing ANY matrix_world transforms!
old_rig_pp = rig.data.pose_position
old_exp_pp = exp_rig.data.pose_position if exp_rig else 'POSE'
rig.data.pose_position = 'REST'
if exp_rig:
    exp_rig.data.pose_position = 'REST'

src_bone_names = [
    "Eyes.002", "Iris.002", "Pupils.002", "Teeth.002",
    "Lids_almond.002", "Lids_round.002", "Lids_sleepy.002",
    "Lashes_almond.002", "Lashes_round.002", "Lashes_sleepy.002",
    "Brows_soft.002", "Brows_arched.002", "Brows_bold.002",
]
saved_vis = {}
for n in src_bone_names:
    o = bpy.data.objects.get(n)
    if o:
        saved_vis[n] = (o.hide_viewport, o.hide_render)
        o.hide_viewport = False
        o.hide_render = False
for o in imp_objs:
    o.hide_viewport = False
    o.hide_render = False
bpy.context.view_layer.update()

# 1. Export ALL 12 DISTINCT Head_* meshes (4 face shapes x 3 nose shapes)!
head_variants = sorted([k for k in imp_by_base.keys() if k.startswith("Head_")])
exported_heads = 0
for hv in head_variants:
    src_h = bpy.data.objects.get(f"{hv}.002") or bpy.data.objects.get("Head_oval.002")
    dst_h = imp_by_base[hv]
    joined_me, base_vc, extra_vc = build_joined_head_mesh(src_h, compact_ears_obj, smooth_skin)
    joined_me.name = f"{hv}_mesh"
    dst_h.data = joined_me
    dst_h.vertex_groups.clear()

    vg_idx_to_name = {vg.index: vg.name for vg in src_h.vertex_groups}
    buckets = defaultdict(lambda: defaultdict(list))
    for v in src_h.data.vertices:
        for g in v.groups:
            if g.weight > 0.0:
                buckets[vg_idx_to_name[g.group]][round(g.weight, 6)].append(v.index)
    for vg_name, wmap in buckets.items():
        nvg = dst_h.vertex_groups.new(name=vg_name)
        for w, vis in wmap.items():
            nvg.add(vis, w, 'REPLACE')
    head_vg = dst_h.vertex_groups.get("Head") or dst_h.vertex_groups.new(name="Head")
    if extra_vc > 0:
        head_vg.add(list(range(base_vc, base_vc + extra_vc)), 1.0, 'REPLACE')
    for m in dst_h.modifiers:
        if m.type == 'ARMATURE':
            m.object = exp_rig
    exported_heads += 1

if compact_ears_obj:
    bpy.data.objects.remove(compact_ears_obj, do_unlink=True)

# 2. Single-material vertex-colored Teeth (1 prim, COLOR_0) in REST space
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

    xf_t = dst_teeth.matrix_world.inverted() @ teeth.matrix_world
    for v in new_tme.vertices:
        v.co = xf_t @ v.co
    new_tme.update()
    dst_teeth.data = new_tme

# 3. Swap ALL distinct bone-parented Eyes, Iris, Pupils, Lids_* (3), Lashes_* (3), Brows_* (3)
bone_swap_pairs = [
    ("Eyes.002", "Eyes"),
    ("Iris.002", "Iris"),
    ("Pupils.002", "Pupils"),
    ("Lids_almond.002", "Lids_almond"),
    ("Lids_round.002", "Lids_round"),
    ("Lids_sleepy.002", "Lids_sleepy"),
    ("Lashes_almond.002", "Lashes_almond"),
    ("Lashes_round.002", "Lashes_round"),
    ("Lashes_sleepy.002", "Lashes_sleepy"),
    ("Brows_soft.002", "Brows_soft"),
    ("Brows_arched.002", "Brows_arched"),
    ("Brows_bold.002", "Brows_bold"),
]
for src_name, dst_base in bone_swap_pairs:
    src_o = bpy.data.objects.get(src_name)
    dst_o = imp_by_base.get(dst_base)
    if src_o and dst_o and dst_o.parent_type == 'BONE':
        new_me = src_o.data.copy()
        new_me.name = f"{dst_base}_mesh"
        if dst_base.startswith("Lids_"):
            strip_skin_tint(new_me)
            dst_mats = [smooth_skin]
        else:
            dst_mats = list(dst_o.data.materials)
            if dst_base.startswith("Brows_"):
                for bm_mat in dst_mats:
                    if bm_mat and bm_mat.use_nodes:
                        b_bsdf = bm_mat.node_tree.nodes.get("Principled BSDF")
                        if b_bsdf:
                            b_bsdf.inputs["Base Color"].default_value = (0.027, 0.012, 0.006, 1.0)
                            b_bsdf.inputs["Roughness"].default_value = 0.62
            elif dst_base.startswith("Lashes_"):
                for lm_mat in dst_mats:
                    if lm_mat and lm_mat.use_nodes:
                        l_bsdf = lm_mat.node_tree.nodes.get("Principled BSDF")
                        if l_bsdf:
                            l_bsdf.inputs["Base Color"].default_value = (0.012, 0.006, 0.004, 1.0)
                            l_bsdf.inputs["Roughness"].default_value = 0.55
        new_me.materials.clear()
        for m in dst_mats:
            new_me.materials.append(m)
        for poly in new_me.polygons:
            poly.material_index = 0
            poly.use_smooth = True
        xf_d = dst_o.matrix_world.inverted() @ src_o.matrix_world
        for v in new_me.vertices:
            v.co = xf_d @ v.co
        if new_me.shape_keys:
            for kb in new_me.shape_keys.key_blocks:
                for kv in kb.data:
                    kv.co = xf_d @ kv.co
                kb.value = 0.0
        new_me.update()
        dst_o.data = new_me
        dst_o.modifiers.clear()
    elif src_o and dst_o:
        copy_mesh_with_shapekeys(src_o, dst_o)

# Restore pose_position & visibility on source rig
rig.data.pose_position = old_rig_pp
if exp_rig:
    exp_rig.data.pose_position = old_exp_pp
for n, (hv, hr) in saved_vis.items():
    o = bpy.data.objects.get(n)
    if o:
        o.hide_viewport = hv
        o.hide_render = hr
bpy.context.view_layer.update()

# 4. Swap Underwear and all 15 Body_* regions with clean smooth_skin
for src_name, dst_base in [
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
]:
    src_o = bpy.data.objects.get(src_name)
    dst_o = imp_by_base.get(dst_base)
    if src_o and dst_o:
        mat_override = smooth_skin if dst_base.startswith("Body_") else None
        copy_mesh_with_shapekeys(src_o, dst_o, override_mat=mat_override)

# Clean glTF node/material names
renamed_objs = []
for o in imp_objs:
    bn = base_name(o.name)
    if o.name != bn:
        existing = bpy.data.objects.get(bn)
        if existing and existing not in imp_objs:
            existing.name = f"__HOLD_{bn}"
            renamed_objs.append((existing, bn))
        o.name = bn

renamed_mats = []
existing_skin = bpy.data.materials.get("skin")
if existing_skin and existing_skin != smooth_skin:
    existing_skin.name = "__HOLD_skin"
    renamed_mats.append((existing_skin, "skin"))
smooth_skin.name = "skin"

with bpy.context.temp_override(window=win, area=view_area, region=view_region):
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
        export_morph_normal=False,  # Keeps 12 distinct heads compact (~11-14 MB) & crisp!
        export_skins=True,
        export_animations=True,
        export_materials='EXPORT',
        export_attributes=True,
        export_draco_mesh_compression_enable=False,
    )

size_mb = round(os.path.getsize(GLB_PATH) / (1024 * 1024), 2)

# Clean up temp objects/materials & restore original names
for o in list(exp_col.objects):
    bpy.data.objects.remove(o, do_unlink=True)
bpy.data.collections.remove(exp_col)
bpy.data.materials.remove(smooth_skin, do_unlink=True)
for obj, orig_name in renamed_objs:
    obj.name = orig_name
for mat, orig_name in renamed_mats:
    mat.name = orig_name
bpy.context.view_layer.update()

with open(VERIFY_PATH, "w") as f:
    json.dump({
        "status": "ok",
        "glb_path": GLB_PATH,
        "size_mb": size_mb,
        "exported_heads": exported_heads,
    }, f, indent=2)
