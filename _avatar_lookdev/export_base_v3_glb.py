"""
Export the sculpted base avatar from _avatar_lookdev/sd_base_v3.blend
into artifacts/mobile/assets/avatar/sd_base_v3.glb, preserving all
sockets, bones, animations, hide regions, shape keys, and exact
mesh/material names expected by artifacts/mobile/lib/avatar3d/avatarRig.ts.

Run in Blender (or via `@Blender run export_base_v3_glb.py`).
"""
import os
import shutil
import bpy
import bmesh
from mathutils import Vector

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
GLB_PATH = os.path.join(REPO, "artifacts/mobile/assets/avatar/sd_base_v3.glb")
BACKUP_PATH = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.backup.glb")

# 1. Back up the current GLB once if no backup exists
if os.path.exists(GLB_PATH) and not os.path.exists(BACKUP_PATH):
    shutil.copy2(GLB_PATH, BACKUP_PATH)
    print(f"[export] Backed up original GLB to {BACKUP_PATH}")

# 2. Import original GLB into a dedicated temporary collection so we keep
#    100% of original sockets, animations (idle/cheer), Bra, Lids_*, Lashes_*, etc.
exp_col = bpy.data.collections.get("_GLB_EXPORT_TMP")
if exp_col:
    for obj in list(exp_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(exp_col)

exp_col = bpy.data.collections.new("_GLB_EXPORT_TMP")
bpy.context.scene.collection.children.link(exp_col)

pre_objs = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=GLB_PATH)
imp_objs = [o for o in bpy.data.objects if o not in pre_objs]

# Move all imported objects exclusively into _GLB_EXPORT_TMP
for o in imp_objs:
    for c in list(o.users_collection):
        c.objects.unlink(o)
    exp_col.objects.link(o)

# Build lookup of imported objects by base name (stripping Blender .00x suffix)
def base_name(name):
    parts = name.rsplit(".", 1)
    return parts[0] if len(parts) == 2 and parts[1].isdigit() else name

imp_by_base = {}
exp_rig = None
for o in imp_objs:
    if o.type == 'ARMATURE':
        exp_rig = o
    imp_by_base[base_name(o.name)] = o

print(f"[export] Imported {len(imp_objs)} template objects, rig={exp_rig.name if exp_rig else None}")

# Helper: build a merged copy of Head_oval.002 + Head_Ears_Sculpted preserving ALL shape keys!
src_head = bpy.data.objects.get("Head_oval.002")
src_ears = bpy.data.objects.get("Head_Ears_Sculpted")
src_rig = bpy.data.objects.get("BaseAvatar_Rig")

def copy_mesh_with_shapekeys(src_obj, dst_obj, extra_mesh_obj=None, keep_dst_mat=True):
    """Copies mesh geometry + vertex groups + shape keys from src_obj (and optional static extra_mesh_obj) into dst_obj."""
    src_data = src_obj.data
    dst_mats = list(dst_obj.data.materials) if keep_dst_mat else list(src_data.materials)

    # Create fresh mesh datablock
    new_me = src_data.copy()
    new_me.materials.clear()
    for m in dst_mats:
        new_me.materials.append(m)
    for poly in new_me.polygons:
        poly.material_index = 0

    # If we need to merge ears into the head mesh, append extra_mesh_obj verts/polys & extend all shape keys
    if extra_mesh_obj is not None:
        ed = extra_mesh_obj.data
        base_vcount = len(new_me.vertices)
        extra_vcount = len(ed.vertices)

        # Capture existing shape key coordinates BEFORE bmesh edit
        sk_coords = {}
        sk_names = []
        if new_me.shape_keys:
            for kb in new_me.shape_keys.key_blocks:
                sk_names.append(kb.name)
                sk_coords[kb.name] = [v.co.copy() for v in kb.data]

        # Append extra_mesh_obj geometry using bmesh
        bm = bmesh.new()
        bm.from_mesh(new_me)
        bm_extra = bmesh.new()
        bm_extra.from_mesh(ed)
        # Convert extra verts from extra_mesh_obj local -> src_obj local
        xf = src_obj.matrix_world.inverted() @ extra_mesh_obj.matrix_world
        vmap = []
        for v in bm_extra.verts:
            vmap.append(bm.verts.new(xf @ v.co))
        for f in bm_extra.faces:
            try:
                nf = bm.faces.new([vmap[v.index] for v in f.verts])
                nf.smooth = True
                nf.material_index = 0
            except ValueError:
                pass
        bm_extra.free()

        # Clear old shape keys on new_me before writing combined mesh
        if new_me.shape_keys:
            dst_obj.data = new_me
            dst_obj.shape_key_clear()
        bm.to_mesh(new_me)
        bm.free()

        dst_obj.data = new_me
        # Rebuild shape keys: original head verts keep exact displacements, extra ear verts stay at Basis
        extra_cos = [new_me.vertices[base_vcount + i].co.copy() for i in range(extra_vcount)]
        for name in sk_names:
            kb = dst_obj.shape_key_add(name=name, from_mix=False)
            coords = sk_coords[name]
            for i, co in enumerate(coords):
                kb.data[i].co = co
            for i, co in enumerate(extra_cos):
                kb.data[base_vcount + i].co = co
            kb.value = 0.0

        # Copy vertex groups from src_obj, and weight extra ear verts 100% to Head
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
        # Copy vertex groups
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

    # Ensure Armature modifier points to exp_rig
    for m in dst_obj.modifiers:
        if m.type == 'ARMATURE':
            m.object = exp_rig
    new_me.update()

# 3. Swap all Head_* variants with our sculpted Head_oval + joined sculpted ears + openable mouth!
head_variants = [k for k in imp_by_base.keys() if k.startswith("Head_")]
for hv in head_variants:
    dst = imp_by_base[hv]
    copy_mesh_with_shapekeys(src_head, dst, extra_mesh_obj=src_ears, keep_dst_mat=True)
    print(f"[export] Updated {hv} (verts={len(dst.data.vertices)}, shape_keys={len(dst.data.shape_keys.key_blocks) if dst.data.shape_keys else 0})")

# 4. Build SINGLE-MATERIAL vertex-colored Teeth mesh so GLTFLoader keeps it as ONE mesh named "Teeth"!
#    (avatarRig.ts toggles `m.name === "Teeth"` visibility when `jawOpen > 0.08`)
src_teeth = bpy.data.objects.get("Teeth.002")
dst_teeth = imp_by_base.get("Teeth")
if src_teeth and dst_teeth:
    new_tme = src_teeth.data.copy()
    # Map material indices (0=teeth white, 1=dark maroon cavity, 2=pink tongue) into vertex colors
    mat_colors = {
        0: (0.95, 0.93, 0.89, 1.0),   # bright enamel white teeth
        1: (0.065, 0.010, 0.014, 1.0),# dark maroon mouth interior
        2: (0.52, 0.15, 0.17, 1.0),   # warm pink tongue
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

    # Single clean `teeth` material using Base Color = (1,1,1) * Vertex Color so glTF exports 1 primitive!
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
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.5
    nt.links.new(vcol_n.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

    new_tme.materials.clear()
    new_tme.materials.append(teeth_mat)

    # Match Teeth local coordinates to dst_teeth's bone parent space
    bpy.context.view_layer.update()
    xf_t = dst_teeth.matrix_world.inverted() @ src_teeth.matrix_world
    for v in new_tme.vertices:
        v.co = xf_t @ v.co
    new_tme.update()
    dst_teeth.data = new_tme
    dst_teeth.hide_viewport = False
    dst_teeth.hide_render = False
    print(f"[export] Updated Teeth as single vertex-colored mesh (verts={len(new_tme.vertices)})")

# 5. Swap sculpted Pixar eyebrows into Brows_soft (and Brows_arched, Brows_bold)
src_brows = bpy.data.objects.get("Brows_Sculpted")
if src_brows:
    for bname in ("Brows_soft", "Brows_arched", "Brows_bold"):
        dst_b = imp_by_base.get(bname)
        if dst_b:
            copy_mesh_with_shapekeys(src_brows, dst_b, keep_dst_mat=True)
            print(f"[export] Updated {bname}")

# 6. Swap updated Eyes, Iris, Pupils, Lids_almond, Lashes_almond, Underwear, and all 15 Body_* regions
swap_pairs = [
    ("Eyes.002", "Eyes"),
    ("Iris.002", "Iris"),
    ("Pupils.002", "Pupils"),
    ("Lids_almond.002", "Lids_almond"),
    ("Lashes_almond.002", "Lashes_almond"),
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
for src_name, dst_base in swap_pairs:
    src_o = bpy.data.objects.get(src_name)
    dst_o = imp_by_base.get(dst_base)
    if src_o and dst_o:
        copy_mesh_with_shapekeys(src_o, dst_o, keep_dst_mat=True)

# 7. Temporarily strip Blender .00x suffixes on imported objects so glTF node names are exact
renamed = []
for o in imp_objs:
    bn = base_name(o.name)
    if o.name != bn:
        existing = bpy.data.objects.get(bn)
        if existing and existing not in imp_objs:
            existing.name = f"__HOLD_{bn}"
            renamed.append((existing, bn))
        o.name = bn

# Ensure all exported objects are selected and visible
bpy.ops.object.select_all(action='DESELECT')
for o in imp_objs:
    o.hide_viewport = False
    o.hide_render = False
    o.select_set(True)
if exp_rig:
    bpy.context.view_layer.objects.active = exp_rig

# 8. Export updated sd_base_v3.glb!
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
print(f"[export] SUCCESS -> Exported {GLB_PATH} ({os.path.getsize(GLB_PATH) / (1024*1024):.2f} MB)")

# 9. Clean up temporary export collection & restore any held Lookdev names
for o in list(exp_col.objects):
    bpy.data.objects.remove(o, do_unlink=True)
bpy.data.collections.remove(exp_col)
for obj, orig_name in renamed:
    obj.name = orig_name

bpy.context.view_layer.update()
print("[export] Cleanup complete — live Lookdev scene restored.")
