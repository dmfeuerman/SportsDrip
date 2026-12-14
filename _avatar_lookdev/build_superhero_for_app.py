"""
Build script: Retargets Universal Base Characters (Superhero_Male_FullBody + Hairstyles)
onto House Money / SportsDrip's `sd_rig_v3` contract and exports:
  - artifacts/mobile/assets/avatar/sd_base_v3.glb
  - artifacts/mobile/assets/avatar/hair_buzz.glb
  - artifacts/mobile/assets/avatar/hair_short_crop.glb
  - artifacts/mobile/assets/avatar/hair_long.glb
  - artifacts/mobile/assets/avatar/hair_ponytail.glb
  - artifacts/mobile/assets/avatar/beard_beard.glb

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python _avatar_lookdev/build_superhero_for_app.py
"""
import os
import json
import math
import struct
import shutil
from collections import defaultdict
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
UBC_DIR = os.path.join(REPO, "artifacts/mobile/scripts/avatar/art/universal_base_characters")
ASSETS_DIR = os.path.join(REPO, "artifacts/mobile/assets/avatar")
TEMPLATE_BASE = os.path.join(REPO, "_avatar_lookdev/sd_base_v3.backup.glb")
OUT_BASE = os.path.join(ASSETS_DIR, "sd_base_v3.glb")

# UE/Godot 65-bone -> sd_rig_v3 30-bone mapping
BONE_MAP = {
    "root": "Hips",
    "pelvis": "Hips",
    "spine_01": "Spine",
    "spine_02": "Spine1",
    "spine_03": "Spine2",
    "neck_01": "Neck",
    "Head": "Head",
    "clavicle_l": "LeftShoulder",
    "upperarm_l": "LeftArm",
    "lowerarm_l": "LeftForeArm",
    "hand_l": "LeftHand",
    "thumb_01_l": "LeftHandThumb1",
    "thumb_02_l": "LeftHandThumb1",
    "thumb_03_l": "LeftHandThumb1",
    "thumb_04_leaf_l": "LeftHandThumb1",
    "index_01_l": "LeftHandIndex1",
    "index_02_l": "LeftHandIndex1",
    "index_03_l": "LeftHandIndex1",
    "index_04_leaf_l": "LeftHandIndex1",
    "middle_01_l": "LeftHandIndex1",
    "middle_02_l": "LeftHandIndex1",
    "middle_03_l": "LeftHandIndex1",
    "middle_04_leaf_l": "LeftHandIndex1",
    "ring_01_l": "LeftHandRing1",
    "ring_02_l": "LeftHandRing1",
    "ring_03_l": "LeftHandRing1",
    "ring_04_leaf_l": "LeftHandRing1",
    "pinky_01_l": "LeftHand",
    "pinky_02_l": "LeftHand",
    "pinky_03_l": "LeftHand",
    "pinky_04_leaf_l": "LeftHand",
    "clavicle_r": "RightShoulder",
    "upperarm_r": "RightArm",
    "lowerarm_r": "RightForeArm",
    "hand_r": "RightHand",
    "thumb_01_r": "RightHandThumb1",
    "thumb_02_r": "RightHandThumb1",
    "thumb_03_r": "RightHandThumb1",
    "thumb_04_leaf_r": "RightHandThumb1",
    "index_01_r": "RightHandIndex1",
    "index_02_r": "RightHandIndex1",
    "index_03_r": "RightHandIndex1",
    "index_04_leaf_r": "RightHandIndex1",
    "middle_01_r": "RightHandIndex1",
    "middle_02_r": "RightHandIndex1",
    "middle_03_r": "RightHandIndex1",
    "middle_04_leaf_r": "RightHandIndex1",
    "ring_01_r": "RightHandRing1",
    "ring_02_r": "RightHandRing1",
    "ring_03_r": "RightHandRing1",
    "ring_04_leaf_r": "RightHandRing1",
    "pinky_01_r": "RightHand",
    "pinky_02_r": "RightHand",
    "pinky_03_r": "RightHand",
    "pinky_04_leaf_r": "RightHand",
    "thigh_l": "LeftUpLeg",
    "calf_l": "LeftLeg",
    "foot_l": "LeftFoot",
    "ball_l": "LeftToeBase",
    "ball_leaf_l": "LeftToeBase",
    "thigh_r": "RightUpLeg",
    "calf_r": "RightLeg",
    "foot_r": "RightFoot",
    "ball_r": "RightToeBase",
    "ball_leaf_r": "RightToeBase",
}

BODY_REGIONS = [
    "neck", "shoulders", "chest", "abdomen", "waist", "hips",
    "upperArms", "elbows", "forearms", "hands",
    "thighs", "knees", "shins", "ankles", "feet",
]
FACE_SHAPES = ["oval", "round", "square", "heart"]
NOSE_SHAPES = ["button", "straight", "broad"]
BUILD_MORPHS = ["buildSlim", "buildBroad", "frameFem"]
HEAD_MORPHS = ["buildSlim", "buildBroad", "frameFem", "lipsFull", "mouthWide", "mouthSmileLeft", "mouthSmileRight", "jawOpen"]


def read_glb_raw(path):
    with open(path, "rb") as f:
        magic, version, total_len = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        json_len, json_type = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(json_len).decode("utf-8"))
        bin_len, bin_type = struct.unpack("<I4s", f.read(8))
        bin_data = f.read(bin_len)
    return gltf, bin_data


def write_glb_raw(path, gltf, bin_data):
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_pad = b"\x00" * ((4 - len(bin_data) % 4) % 4)
    bin_out = bin_data + bin_pad
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_out)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
        f.write(json_bytes)
        f.write(struct.pack("<I4s", len(bin_out), b"BIN\x00"))
        f.write(bin_out)


def compact_and_stamp_glb(path, sd_avatar_meta, keep_anims=None):
    """Prunes duplicate animations, strips Blender .001 suffixes from material names, stamps scene.extras.sdAvatar, and repacks BIN."""
    gltf, bin_data = read_glb_raw(path)
    if gltf.get("scenes"):
        gltf["scenes"][0].setdefault("extras", {})["sdAvatar"] = sd_avatar_meta
    for m in gltf.get("materials", []):
        nm = m.get("name", "")
        parts = nm.rsplit(".", 1)
        if len(parts) == 2 and parts[1].isdigit():
            m["name"] = parts[0]

    if keep_anims is not None and "animations" in gltf:
        kept = []
        seen = set()
        for target in keep_anims:
            for a in gltf["animations"]:
                nm = a.get("name", "")
                if (nm == target or nm.startswith(target + ".")) and target not in seen:
                    a["name"] = target
                    kept.append(a)
                    seen.add(target)
                    break
        gltf["animations"] = kept
    elif keep_anims == [] and "animations" in gltf:
        del gltf["animations"]

    # Prune unreferenced meshes/accessors/bufferViews
    nodes = gltf.get("nodes", [])
    used_meshes = sorted(set(n["mesh"] for n in nodes if "mesh" in n))
    if used_meshes:
        m_remap = {o: i for i, o in enumerate(used_meshes)}
        gltf["meshes"] = [gltf["meshes"][o] for o in used_meshes]
        for n in nodes:
            if "mesh" in n:
                n["mesh"] = m_remap[n["mesh"]]

    used_acc = set()
    for m in gltf.get("meshes", []):
        for p in m.get("primitives", []):
            if "indices" in p:
                used_acc.add(p["indices"])
            for acc in p.get("attributes", {}).values():
                used_acc.add(acc)
            for tgt in p.get("targets", []):
                for acc in tgt.values():
                    used_acc.add(acc)
    for s in gltf.get("skins", []):
        if "inverseBindMatrices" in s:
            used_acc.add(s["inverseBindMatrices"])
    for a in gltf.get("animations", []):
        for samp in a.get("samplers", []):
            if "input" in samp:
                used_acc.add(samp["input"])
            if "output" in samp:
                used_acc.add(samp["output"])

    used_acc = sorted(used_acc)
    a_remap = {o: i for i, o in enumerate(used_acc)}
    gltf["accessors"] = [gltf["accessors"][o] for o in used_acc]
    for m in gltf.get("meshes", []):
        for p in m.get("primitives", []):
            if "indices" in p:
                p["indices"] = a_remap[p["indices"]]
            for k, v in list(p.get("attributes", {}).items()):
                p["attributes"][k] = a_remap[v]
            for tgt in p.get("targets", []):
                for k, v in list(tgt.items()):
                    tgt[k] = a_remap[v]
    for s in gltf.get("skins", []):
        if "inverseBindMatrices" in s:
            s["inverseBindMatrices"] = a_remap[s["inverseBindMatrices"]]
    for a in gltf.get("animations", []):
        for samp in a.get("samplers", []):
            if "input" in samp:
                samp["input"] = a_remap[samp["input"]]
            if "output" in samp:
                samp["output"] = a_remap[samp["output"]]

    used_bvs = set()
    for acc in gltf.get("accessors", []):
        if "bufferView" in acc:
            used_bvs.add(acc["bufferView"])
        sp = acc.get("sparse")
        if sp:
            if "indices" in sp and "bufferView" in sp["indices"]:
                used_bvs.add(sp["indices"]["bufferView"])
            if "values" in sp and "bufferView" in sp["values"]:
                used_bvs.add(sp["values"]["bufferView"])
    for img in gltf.get("images", []):
        if "bufferView" in img:
            used_bvs.add(img["bufferView"])

    used_bvs = sorted(used_bvs)
    bv_remap = {o: i for i, o in enumerate(used_bvs)}
    old_bvs = gltf.get("bufferViews", [])
    new_bvs = []
    parts = []
    cur = 0
    for o in used_bvs:
        bv = dict(old_bvs[o])
        off = bv.get("byteOffset", 0)
        blen = bv["byteLength"]
        pad = (4 - cur % 4) % 4
        if pad:
            parts.append(b"\x00" * pad)
            cur += pad
        bv["byteOffset"] = cur
        bv["buffer"] = 0
        new_bvs.append(bv)
        parts.append(bin_data[off:off + blen])
        cur += blen
    new_bin = b"".join(parts)
    gltf["bufferViews"] = new_bvs
    gltf["buffers"] = [{"byteLength": len(new_bin)}]
    for acc in gltf.get("accessors", []):
        if "bufferView" in acc:
            acc["bufferView"] = bv_remap[acc["bufferView"]]
        sp = acc.get("sparse")
        if sp:
            if "indices" in sp and "bufferView" in sp["indices"]:
                sp["indices"]["bufferView"] = bv_remap[sp["indices"]["bufferView"]]
            if "values" in sp and "bufferView" in sp["values"]:
                sp["values"]["bufferView"] = bv_remap[sp["values"]["bufferView"]]
    for img in gltf.get("images", []):
        if "bufferView" in img:
            img["bufferView"] = bv_remap[img["bufferView"]]

    write_glb_raw(path, gltf, new_bin)
    return os.path.getsize(path)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=False)
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)


def get_view3d_override():
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == 'VIEW_3D':
                for region in area.regions:
                    if region.type == 'WINDOW':
                        return {'window': window, 'screen': window.screen, 'area': area, 'region': region}
    return {}


def import_gltf(filepath):
    ov = get_view3d_override()
    if ov:
        with bpy.context.temp_override(**ov):
            bpy.ops.import_scene.gltf(filepath=filepath)
    else:
        bpy.ops.import_scene.gltf(filepath=filepath)


def export_gltf(**kwargs):
    ov = get_view3d_override()
    if ov:
        with bpy.context.temp_override(**ov):
            bpy.ops.export_scene.gltf(**kwargs)
    else:
        bpy.ops.export_scene.gltf(**kwargs)


def make_resized_image(src_path, max_dim=512, colorspace='Non-Color', name=None):
    img = bpy.data.images.load(src_path, check_existing=False)
    if name:
        img.name = name
    img.colorspace_settings.name = colorspace
    if img.size[0] > max_dim or img.size[1] > max_dim:
        img.scale(max_dim, max_dim)
    img.pack()
    return img


def build_skin_material():
    mat = bpy.data.materials.new("skin")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    # Pure white base so avatarRig.ts skinTone tinting works across all 14 Fitzpatrick skin tones!
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.52
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.30
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Attach Superhero's normal map (512x512) for crisp sculpted muscles & facial definition
    norm_path = os.path.join(UBC_DIR, "textures", "T_Superhero_Male_Normal.png")
    if os.path.exists(norm_path):
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = make_resized_image(norm_path, 512, 'Non-Color', "T_Hero_Normal_512")
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.85
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def build_simple_mat(name, rgba, roughness=0.5, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def align_ue_armature_to_sd_rig(ue_arm, sd_arm):
    """Poses UE T-pose arms & legs into sd_rig_v3's exact A-pose."""
    bpy.context.view_layer.update()

    def sd_vec(b1, b2):
        p1 = sd_arm.matrix_world @ sd_arm.data.bones[b1].head_local
        p2 = sd_arm.matrix_world @ sd_arm.data.bones[b2].head_local
        return (p2 - p1).normalized()

    pairs = [
        ("upperarm_l", "lowerarm_l", "LeftArm", "LeftForeArm"),
        ("lowerarm_l", "hand_l", "LeftForeArm", "LeftHand"),
        ("upperarm_r", "lowerarm_r", "RightArm", "RightForeArm"),
        ("lowerarm_r", "hand_r", "RightForeArm", "RightHand"),
        ("thigh_l", "calf_l", "LeftUpLeg", "LeftLeg"),
        ("calf_l", "foot_l", "LeftLeg", "LeftFoot"),
        ("thigh_r", "calf_r", "RightUpLeg", "RightLeg"),
        ("calf_r", "foot_r", "RightLeg", "RightFoot"),
    ]

    for ue_a, ue_b, sd_a, sd_b in pairs:
        bpy.context.view_layer.update()
        pb_a = ue_arm.pose.bones.get(ue_a)
        pb_b = ue_arm.pose.bones.get(ue_b)
        if not pb_a or not pb_b:
            continue
        p1 = ue_arm.matrix_world @ pb_a.head
        p2 = ue_arm.matrix_world @ pb_b.head
        cur_v = (p2 - p1).normalized()
        tgt_v = sd_vec(sd_a, sd_b)
        dq = cur_v.rotation_difference(tgt_v)
        # Apply world-space rotation delta around pb_a.head
        arm_inv = ue_arm.matrix_world.inverted().to_3x3()
        dq_arm = (arm_inv @ dq.to_matrix() @ ue_arm.matrix_world.to_3x3()).to_quaternion()
        rot_mat = dq_arm.to_matrix().to_4x4()
        pivot = pb_a.head.copy()
        pb_a.matrix = Matrix.Translation(pivot) @ rot_mat @ Matrix.Translation(-pivot) @ pb_a.matrix

    bpy.context.view_layer.update()


def eval_mesh_copy(obj, scale_factor, offset_vec):
    """Evaluates deformed mesh with current pose, then applies uniform scale & offset."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    me = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
    xf = Matrix.Translation(offset_vec) @ Matrix.Scale(scale_factor, 4) @ obj.matrix_world
    me.transform(xf)
    me.update()
    return me


def remap_vertex_weights(src_obj, vcount):
    """Returns per-vertex list of (sd_bone_name, normalized_weight) capped to top 4."""
    vg_names = {vg.index: vg.name for vg in src_obj.vertex_groups}
    out = []
    for i in range(vcount):
        v = src_obj.data.vertices[i]
        acc = defaultdict(float)
        for g in v.groups:
            if g.weight <= 1e-6:
                continue
            ue_name = vg_names.get(g.group, "")
            sd_name = BONE_MAP.get(ue_name, "Hips")
            acc[sd_name] += g.weight
        if not acc:
            acc["Hips"] = 1.0
        items = sorted(acc.items(), key=lambda x: -x[1])[:4]
        tot = sum(w for _, w in items) or 1.0
        out.append([(b, w / tot) for b, w in items])
    return out


def classify_poly_region(center, dominant_bone):
    """Maps a body polygon to either 'HEAD' or one of the 15 sd_rig_v3 Body_<region> names."""
    x, y, z = center.x, center.y, center.z
    if dominant_bone == "Head" or z > 1.505:
        return "HEAD"
    if dominant_bone == "Neck" or z > 1.435:
        return "neck"
    if dominant_bone in ("LeftHand", "RightHand", "LeftHandThumb1", "RightHandThumb1", "LeftHandIndex1", "RightHandIndex1", "LeftHandRing1", "RightHandRing1"):
        return "hands"
    if dominant_bone in ("LeftForeArm", "RightForeArm"):
        return "elbows" if z > 1.08 else "forearms"
    if dominant_bone in ("LeftArm", "RightArm"):
        if z < 1.18:
            return "elbows"
        return "shoulders" if abs(x) < 0.21 else "upperArms"
    if dominant_bone in ("LeftShoulder", "RightShoulder"):
        return "shoulders"
    if dominant_bone == "Spine2":
        return "shoulders" if abs(x) > 0.145 and z > 1.33 else "chest"
    if dominant_bone == "Spine1":
        return "chest" if z > 1.23 else "abdomen"
    if dominant_bone == "Spine":
        return "abdomen" if z > 1.06 else "waist"
    if dominant_bone == "Hips":
        return "waist" if z > 1.00 else "hips"
    if dominant_bone in ("LeftUpLeg", "RightUpLeg"):
        if z > 0.85:
            return "hips"
        return "knees" if z < 0.56 else "thighs"
    if dominant_bone in ("LeftLeg", "RightLeg"):
        if z > 0.45:
            return "knees"
        return "ankles" if z < 0.14 else "shins"
    if dominant_bone in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"):
        return "ankles" if z > 0.085 else "feet"
    return "hips"


def extract_submesh(src_me, src_weights, poly_indices, name, mat, sd_arm, col, offset_normal=0.0):
    """Extracts a subset of polygons into a clean skinned Object bound to sd_arm."""
    bm_src = bmesh.new()
    bm_src.from_mesh(src_me)
    bm_src.verts.ensure_lookup_table()
    bm_src.faces.ensure_lookup_table()

    uv_layer_src = bm_src.loops.layers.uv.active
    bm_dst = bmesh.new()
    uv_layer_dst = bm_dst.loops.layers.uv.new("UVMap") if uv_layer_src else None

    v_map = {}
    new_weights = []
    for fi in poly_indices:
        f = bm_src.faces[fi]
        f_verts = []
        for v in f.verts:
            if v.index not in v_map:
                co = v.co + v.normal * offset_normal if offset_normal else v.co.copy()
                nv = bm_dst.verts.new(co)
                v_map[v.index] = nv
                new_weights.append(src_weights[v.index])
            f_verts.append(v_map[v.index])
        try:
            nf = bm_dst.faces.new(f_verts)
            nf.smooth = True
            if uv_layer_src and uv_layer_dst:
                for src_l, dst_l in zip(f.loops, nf.loops):
                    dst_l[uv_layer_dst].uv = src_l[uv_layer_src].uv
        except ValueError:
            pass

    bm_src.free()
    me = bpy.data.meshes.new(name + "_mesh")
    bm_dst.to_mesh(me)
    bm_dst.free()
    me.materials.clear()
    me.materials.append(mat)
    for p in me.polygons:
        p.material_index = 0
        p.use_smooth = True
    me.update()

    obj = bpy.data.objects.new(name, me)
    col.objects.link(obj)
    obj.parent = sd_arm
    mod = obj.modifiers.new("Armature", 'ARMATURE')
    mod.object = sd_arm

    buckets = defaultdict(lambda: defaultdict(list))
    for vi, wlist in enumerate(new_weights):
        for bname, w in wlist:
            buckets[bname][round(w, 5)].append(vi)
    for bname, wmap in buckets.items():
        vg = obj.vertex_groups.new(name=bname)
        for w, vis in wmap.items():
            vg.add(vis, w, 'REPLACE')

    return obj


def add_body_morphs(obj, is_head=False):
    """Adds buildSlim, buildBroad, frameFem (and face/expression morphs on heads)."""
    me = obj.data
    if not me.vertices:
        return
    obj.shape_key_add(name="Basis", from_mix=False)

    def add_key(kname, fn):
        kb = obj.shape_key_add(name=kname, from_mix=False)
        for i, v in enumerate(me.vertices):
            kb.data[i].co = fn(v.co, v.normal)
        kb.value = 0.0

    # Slim / Broad radial expansion along normals (tapered off on head/feet/hands)
    def slim_fn(co, nrm):
        w = 0.0 if co.z > 1.50 or co.z < 0.08 else 1.0
        return co - nrm * (0.008 * w)

    def broad_fn(co, nrm):
        w = 0.0 if co.z > 1.50 or co.z < 0.08 else 1.0
        return co + nrm * (0.011 * w)

    def fem_fn(co, nrm):
        p = co.copy()
        if 0.98 < p.z < 1.18:
            # Narrower waist
            t = 1.0 - abs(p.z - 1.08) / 0.10
            p.x *= (1.0 - 0.10 * t)
            p.y *= (1.0 - 0.06 * t)
        elif 0.78 < p.z <= 0.98:
            # Slightly fuller hips
            t = 1.0 - abs(p.z - 0.88) / 0.10
            p.x *= (1.0 + 0.08 * t)
        elif 1.30 < p.z < 1.48:
            # Slightly narrower shoulders
            t = 1.0 - abs(p.z - 1.40) / 0.10
            p.x *= (1.0 - 0.06 * t)
        return p

    add_key("buildSlim", slim_fn)
    add_key("buildBroad", broad_fn)
    add_key("frameFem", fem_fn)

    if is_head:
        # Compute approximate mouth center from head bbox
        zs = [v.co.z for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        min_z, max_z = min(zs), max(zs)
        front_y = min(ys)  # -Y is front in Blender
        mouth_z = min_z + (max_z - min_z) * 0.30
        mouth_y = front_y + 0.025

        def lips_full(co, nrm):
            d = math.hypot(co.x / 0.032, (co.z - mouth_z) / 0.016)
            if d < 1.0 and co.y < mouth_y + 0.03:
                k = (1.0 - d * d) ** 2
                return co + Vector((0, -0.003 * k, 0))
            return co.copy()

        def mouth_wide(co, nrm):
            d = math.hypot(co.x / 0.042, (co.z - mouth_z) / 0.020)
            if d < 1.0 and co.y < mouth_y + 0.03:
                k = (1.0 - d * d) ** 2
                return co + Vector((math.copysign(0.004 * k, co.x), 0, 0))
            return co.copy()

        def smile(side):
            def fn(co, nrm):
                if side * co.x < 0:
                    return co.copy()
                d = math.hypot((co.x - side * 0.024) / 0.024, (co.z - mouth_z) / 0.020)
                if d < 1.0 and co.y < mouth_y + 0.035:
                    k = (1.0 - d * d) ** 2
                    return co + Vector((side * 0.003 * k, 0.004 * k, 0.006 * k))
                return co.copy()
            return fn

        def jaw_open(co, nrm):
            if co.z < mouth_z and co.y < 0.02:
                k = min(1.0, (mouth_z - co.z) / 0.035) * max(0.0, 1.0 - abs(co.x) / 0.07)
                return co + Vector((0, 0.004 * k, -0.016 * k))
            return co.copy()

        add_key("lipsFull", lips_full)
        add_key("mouthWide", mouth_wide)
        add_key("mouthSmileLeft", smile(1.0))
        add_key("mouthSmileRight", smile(-1.0))
        add_key("jawOpen", jaw_open)


def sculpt_head_variant(obj, face_shape, nose_shape):
    """Applies subtle, clean geometric differentiation for face_shape & nose_shape."""
    me = obj.data
    zs = [v.co.z for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    min_z, max_z = min(zs), max(zs)
    h = max(0.01, max_z - min_z)
    front_y = min(ys)
    jaw_z = min_z + h * 0.25
    nose_z = min_z + h * 0.44

    for v in me.vertices:
        p = v.co
        # Face shape (jaw/cheek contour below eyes)
        if p.z < min_z + h * 0.52 and p.y < 0.03:
            t_jaw = max(0.0, 1.0 - abs(p.z - jaw_z) / (h * 0.25))
            if face_shape == "round":
                p.x *= (1.0 + 0.045 * t_jaw)
            elif face_shape == "square":
                if abs(p.x) > 0.025 and p.z < jaw_z + 0.015:
                    p.x *= (1.0 + 0.055 * t_jaw)
            elif face_shape == "heart":
                if p.z < jaw_z:
                    p.x *= (1.0 - 0.07 * t_jaw)
                else:
                    p.x *= (1.0 + 0.03 * t_jaw)

        # Nose shape
        if nose_shape != "button" and p.y < front_y + 0.04:
            dn = math.hypot(p.x / 0.024, (p.z - nose_z) / 0.028)
            if dn < 1.0:
                kn = (1.0 - dn * dn) ** 2
                if nose_shape == "straight":
                    p.y -= 0.004 * kn
                elif nose_shape == "broad":
                    p.x *= (1.0 + 0.16 * kn)
                    p.y -= 0.002 * kn
    me.update()


def build_base_avatar():
    print("=== Building sd_base_v3.glb from Superhero_Male_FullBody.gltf ===")
    tpl_gltf, _ = read_glb_raw(TEMPLATE_BASE)
    sd_meta = tpl_gltf["scenes"][0]["extras"]["sdAvatar"]

    clear_scene()
    col = bpy.context.scene.collection

    # 1. Import template sd_base_v3.backup.glb to get exact sd_rig_v3 armature, sockets, idle/cheer clips, and helper meshes
    import_gltf(TEMPLATE_BASE)
    tpl_objs = list(bpy.data.objects)
    sd_arm = next(o for o in tpl_objs if o.type == 'ARMATURE')
    sd_arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()

    # Record template objects by name
    tpl_by_name = {o.name: o for o in tpl_objs}

    # 2. Import Superhero_Male_FullBody.gltf
    pre = set(bpy.data.objects)
    hero_gltf_path = os.path.join(UBC_DIR, "base_characters", "Superhero_Male_FullBody.gltf")
    import_gltf(hero_gltf_path)
    ue_objs = [o for o in bpy.data.objects if o not in pre]
    ue_arm = next(o for o in ue_objs if o.type == 'ARMATURE')
    ue_hero = next(o for o in ue_objs if o.name.startswith("SuperHero_Male"))
    ue_eyes = next(o for o in ue_objs if o.name.startswith("Eyes"))
    ue_brows = next(o for o in ue_objs if o.name.startswith("Eyebrows"))

    # 3. Pose UE armature into sd_rig_v3's exact A-pose
    align_ue_armature_to_sd_rig(ue_arm, sd_arm)

    # Compute uniform scale & offset so feet sit at Z=0 and head/hips match sd_rig_v3
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_hero = ue_hero.evaluated_get(depsgraph)
    tmp_me = bpy.data.meshes.new_from_object(eval_hero, depsgraph=depsgraph)
    pts = [ue_hero.matrix_world @ v.co for v in tmp_me.vertices]
    min_z = min(p.z for p in pts)
    max_z = max(p.z for p in pts)
    hero_h = max_z - min_z
    bpy.data.meshes.remove(tmp_me)

    # Target height: sd_rig_v3 HeadTop is at 1.776m
    scale_factor = 1.776 / hero_h
    ue_pelvis_y = (ue_arm.matrix_world @ ue_arm.pose.bones["pelvis"].head).y
    sd_hips_y = (sd_arm.matrix_world @ sd_arm.data.bones["Hips"].head_local).y
    offset_vec = Vector((0.0, sd_hips_y - ue_pelvis_y * scale_factor, -min_z * scale_factor))
    print(f"Hero height={hero_h:.4f} -> scale={scale_factor:.4f}, offset={[round(c, 4) for c in offset_vec]}")

    # Gentle decimation (0.84) keeps Superhero silhouette & UVs crisp while staying under 15,000 drawn tris
    dec = ue_hero.modifiers.new("DecimateBudget", 'DECIMATE')
    dec.ratio = 0.84
    ov = get_view3d_override()
    if ov:
        with bpy.context.temp_override(**ov):
            bpy.ops.object.select_all(action='DESELECT')
            ue_hero.select_set(True)
            bpy.context.view_layer.objects.active = ue_hero
            bpy.ops.object.modifier_apply(modifier=dec.name)
    else:
        bpy.context.view_layer.objects.active = ue_hero
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Evaluate deformed hero mesh in sd_rig_v3 space
    hero_me = eval_mesh_copy(ue_hero, scale_factor, offset_vec)
    hero_weights = remap_vertex_weights(ue_hero, len(hero_me.vertices))

    # Build clean materials
    skin_mat = build_skin_material()
    underwear_mat = build_simple_mat("base_layer", (0.14, 0.16, 0.22, 1.0), roughness=0.72)
    brow_mat = build_simple_mat("brow", (0.04, 0.02, 0.01, 1.0), roughness=0.65)
    eye_white_mat = build_simple_mat("eye_white", (0.96, 0.96, 0.95, 1.0), roughness=0.12)
    iris_mat = build_simple_mat("iris", (0.28, 0.18, 0.10, 1.0), roughness=0.12)
    pupil_mat = build_simple_mat("pupil", (0.02, 0.02, 0.02, 1.0), roughness=0.08)

    # 4. Partition hero polygons into HEAD and 15 Body_* regions
    region_polys = defaultdict(list)
    for poly in hero_me.polygons:
        # Dominant bone across polygon vertices
        b_tot = defaultdict(float)
        for vi in poly.vertices:
            for bn, w in hero_weights[vi]:
                b_tot[bn] += w
        dom_bone = max(b_tot.items(), key=lambda x: x[1])[0]
        reg = classify_poly_region(poly.center, dom_bone)
        region_polys[reg].append(poly.index)

    # Ensure every single Body_<region> has at least 1 polygon (fallback to nearest if empty)
    for r in BODY_REGIONS:
        if not region_polys[r]:
            print(f"WARNING: Body_{r} was empty, assigning fallback from hips")
            region_polys[r] = region_polys["hips"][:4]

    # Remove old template Body_*, Head_*, Underwear, Brows_*, Eyes, Iris, Pupils
    keep_tpl_meshes = set(["Teeth"] + [f"Lids_{e}" for e in ("round", "almond", "sleepy")] + [f"Lashes_{e}" for e in ("round", "almond", "sleepy")])
    for o in list(tpl_objs):
        if o.type == 'MESH' and o.name not in keep_tpl_meshes:
            bpy.data.objects.remove(o, do_unlink=True)

    # Create 15 Body_* meshes
    created_objs = []
    for r in BODY_REGIONS:
        obj = extract_submesh(hero_me, hero_weights, region_polys[r], f"Body_{r}", skin_mat, sd_arm, col)
        add_body_morphs(obj, is_head=False)
        created_objs.append(obj)

    # Create Underwear over hips polygons (offset slightly outward so it never z-fights)
    underwear_polys = [pi for pi in region_polys["hips"] if hero_me.polygons[pi].center.z > 0.78]
    if not underwear_polys:
        underwear_polys = region_polys["hips"]
    uw_obj = extract_submesh(hero_me, hero_weights, underwear_polys, "Underwear", underwear_mat, sd_arm, col, offset_normal=0.0025)
    add_body_morphs(uw_obj, is_head=False)
    created_objs.append(uw_obj)

    # Create all 12 Head_* meshes (4 face shapes x 3 nose shapes)
    head_polys = region_polys["HEAD"]
    for fshape in FACE_SHAPES:
        for nshape in NOSE_SHAPES:
            hname = f"Head_{fshape}" if nshape == "button" else f"Head_{fshape}_{nshape}"
            hobj = extract_submesh(hero_me, hero_weights, head_polys, hname, skin_mat, sd_arm, col)
            sculpt_head_variant(hobj, fshape, nshape)
            add_body_morphs(hobj, is_head=True)
            created_objs.append(hobj)

    # 5. Eyes / Iris / Pupils from Superhero Eyes mesh (bone-parented to Head)
    eyes_me = eval_mesh_copy(ue_eyes, scale_factor, offset_vec)
    head_bone = sd_arm.data.bones["Head"]
    head_world = sd_arm.matrix_world @ head_bone.matrix_local
    head_inv = head_world.inverted()

    # Compute left/right eye centers in world space
    e_pts = [v.co for v in eyes_me.vertices]
    e_min_y = min(p.y for p in e_pts)  # front of eyeballs
    e_center_z = sum(p.z for p in e_pts) / len(e_pts)
    l_eye_pts = [p for p in e_pts if p.x > 0]
    r_eye_pts = [p for p in e_pts if p.x <= 0]
    l_eye_c = sum(l_eye_pts, Vector()) / len(l_eye_pts)
    r_eye_c = sum(r_eye_pts, Vector()) / len(r_eye_pts)

    # Split eyeballs into eye_white, iris (front disk), pupil (center disk) so eyeColor tinting works!
    white_polys, iris_polys, pupil_polys = [], [], []
    for poly in eyes_me.polygons:
        c = poly.center
        ec = l_eye_c if c.x > 0 else r_eye_c
        # Front-facing distance from eye optical axis
        radial = math.hypot(c.x - ec.x, c.z - ec.z)
        if c.y < ec.y - 0.005:
            if radial < 0.0042:
                pupil_polys.append(poly.index)
            elif radial < 0.0085:
                iris_polys.append(poly.index)
            else:
                white_polys.append(poly.index)
        else:
            white_polys.append(poly.index)

    def make_head_rigid(name, src_me, poly_idxs, mat):
        bm_s = bmesh.new()
        bm_s.from_mesh(src_me)
        bm_s.faces.ensure_lookup_table()
        bm_d = bmesh.new()
        vm = {}
        for fi in poly_idxs:
            f = bm_s.faces[fi]
            fv = []
            for v in f.verts:
                if v.index not in vm:
                    vm[v.index] = bm_d.verts.new(head_inv @ v.co)
                fv.append(vm[v.index])
            try:
                nf = bm_d.faces.new(fv)
                nf.smooth = True
            except ValueError:
                pass
        bm_s.free()
        m = bpy.data.meshes.new(name + "_mesh")
        bm_d.to_mesh(m)
        bm_d.free()
        m.materials.append(mat)
        o = bpy.data.objects.new(name, m)
        col.objects.link(o)
        o.parent = sd_arm
        o.parent_type = 'BONE'
        o.parent_bone = "Head"
        # Clear bone-tail offset so local coords match head_inv
        o.matrix_parent_inverse = Matrix.Translation((0, -head_bone.length, 0))
        return o

    created_objs.append(make_head_rigid("Eyes", eyes_me, white_polys or list(range(len(eyes_me.polygons))), eye_white_mat))
    created_objs.append(make_head_rigid("Iris", eyes_me, iris_polys or white_polys[:4], iris_mat))
    created_objs.append(make_head_rigid("Pupils", eyes_me, pupil_polys or white_polys[:2], pupil_mat))

    # 6. Eyebrows (Brows_soft, Brows_arched, Brows_bold) from Superhero Eyebrows
    brows_me = eval_mesh_copy(ue_brows, scale_factor, offset_vec)
    all_brow_polys = list(range(len(brows_me.polygons)))
    for bstyle in ("soft", "arched", "bold"):
        bo = make_head_rigid(f"Brows_{bstyle}", brows_me, all_brow_polys, brow_mat)
        if bstyle == "arched":
            for v in bo.data.vertices:
                if abs(v.co.x) > 0.015:
                    v.co.z += 0.0025 * min(1.0, abs(v.co.x) / 0.03)
        elif bstyle == "bold":
            for v in bo.data.vertices:
                v.co.z += 0.0012 * (1.0 if v.co.z > 0 else -1.0)
        bo.data.update()
        created_objs.append(bo)

    # 7. Align kept template Lids_*, Lashes_*, Teeth directly in world space to Superhero's eyes & mouth
    superhero_eye_center = (l_eye_c + r_eye_c) * 0.5
    superhero_mouth_center = Vector((0.0, e_min_y + 0.015, e_center_z - 0.072))
    bpy.context.view_layer.update()
    for kname in keep_tpl_meshes:
        ko = tpl_by_name.get(kname)
        if not ko or not ko.data.vertices:
            continue
        w_pts = [ko.matrix_world @ v.co for v in ko.data.vertices]
        cur_c = sum(w_pts, Vector()) / len(w_pts)
        tgt_c = superhero_mouth_center if kname == "Teeth" else superhero_eye_center
        delta_local = ko.matrix_world.inverted().to_3x3() @ (tgt_c - cur_c)
        for v in ko.data.vertices:
            v.co += delta_local
        if ko.data.shape_keys:
            for kb in ko.data.shape_keys.key_blocks:
                for kv in kb.data:
                    kv.co += delta_local
        ko.data.update()
        if kname.startswith("Lids_"):
            ko.data.materials.clear()
            ko.data.materials.append(skin_mat)

    # 8. Remove UE import objects & temporary meshes
    for o in ue_objs:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    for extra_col in list(bpy.data.collections):
        if extra_col.name == "glTF_not_exported":
            for o in list(extra_col.objects):
                bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.collections.remove(extra_col)
    bpy.data.meshes.remove(hero_me)
    bpy.data.meshes.remove(eyes_me)
    bpy.data.meshes.remove(brows_me)

    # 9. Export sd_base_v3.glb
    sd_arm.data.pose_position = 'POSE'
    bpy.context.view_layer.update()

    export_gltf(
        filepath=OUT_BASE,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_morph=True,
        export_morph_normal=False,
        export_skins=True,
        export_animations=True,
        export_materials='EXPORT',
        export_image_format='JPEG',
        export_image_quality=82,
        export_draco_mesh_compression_enable=False,
    )

    size_bytes = compact_and_stamp_glb(OUT_BASE, sd_meta, keep_anims=["idle", "cheer"])
    print(f"Exported {OUT_BASE}: {size_bytes / 1024:.1f} KB")
    return scale_factor, offset_vec


def build_hair_assets(scale_factor, offset_vec):
    """Exports UBC hairstyles aligned to Superhero's head on sd_rig_v3."""
    hair_mappings = [
        ("Hair_Buzzed.gltf", "hair_buzz.glb"),
        ("Hair_SimpleParted.gltf", "hair_short_crop.glb"),
        ("Hair_Long.gltf", "hair_long.glb"),
        ("Hair_Buns.gltf", "hair_ponytail.glb"),
    ]

    for src_gltf, out_glb in hair_mappings:
        src_path = os.path.join(UBC_DIR, "hairstyles", src_gltf)
        out_path = os.path.join(ASSETS_DIR, out_glb)
        if not os.path.exists(src_path) or not os.path.exists(out_path):
            continue

        # Read existing sdAvatar metadata from current hair GLB
        old_gltf, _ = read_glb_raw(out_path)
        meta = old_gltf["scenes"][0]["extras"]["sdAvatar"]

        clear_scene()
        col = bpy.context.scene.collection

        # Import existing hair GLB purely for its clean sd_rig_v3 core bone hierarchy (Empty nodes)
        import_gltf(out_path)
        tpl_objs = list(bpy.data.objects)
        head_node = next((o for o in tpl_objs if o.name == "Head"), None)
        if not head_node:
            print(f"Skipping {out_glb}: no Head node found")
            continue
        for o in tpl_objs:
            if o.type == 'MESH':
                bpy.data.objects.remove(o, do_unlink=True)

        # Import UBC hairstyle glTF
        pre = set(bpy.data.objects)
        import_gltf(src_path)
        imp = [o for o in bpy.data.objects if o not in pre]
        hair_mesh_obj = next((o for o in imp if o.type == 'MESH' and not any(c.name == "glTF_not_exported" for c in o.users_collection)), None)
        if not hair_mesh_obj:
            continue

        h_me = eval_mesh_copy(hair_mesh_obj, scale_factor, offset_vec)

        # Build tintable "hair" material (white base so all 12 HAIR_COLORS tint cleanly)
        hair_mat = build_simple_mat("hair", (1.0, 1.0, 1.0, 1.0), roughness=0.52)

        bpy.context.view_layer.update()
        head_inv = head_node.matrix_world.inverted()

        # Transform hair mesh into Head-node local space
        h_me.transform(head_inv)
        h_me.materials.clear()
        h_me.materials.append(hair_mat)
        for p in h_me.polygons:
            p.material_index = 0
            p.use_smooth = True
        h_me.update()

        # Create base Hair + 4 under-hat modes (capped, covered, helmet, banded)
        modes = [
            ("Hair", None),
            ("Hair_capped", 0.90),
            ("Hair_covered", 0.85),
            ("Hair_helmet", 0.80),
            ("Hair_banded", 0.96),
        ]
        for mname, squeeze in modes:
            me_copy = h_me.copy()
            me_copy.name = mname + "_mesh"
            if squeeze is not None:
                # Gently compress upper crown vertices inward so hats don't clip
                for v in me_copy.vertices:
                    if v.co.z > 0.14:
                        t = min(1.0, (v.co.z - 0.14) / 0.10)
                        s = 1.0 - (1.0 - squeeze) * t
                        v.co.x *= s
                        v.co.y *= s
                        v.co.z = 0.14 + (v.co.z - 0.14) * s
                me_copy.update()
            o = bpy.data.objects.new(mname, me_copy)
            col.objects.link(o)
            o.parent = head_node

        # Clean up imported UBC objects
        for o in imp:
            if o.name in bpy.data.objects:
                bpy.data.objects.remove(o, do_unlink=True)
        for extra_col in list(bpy.data.collections):
            if extra_col.name == "glTF_not_exported":
                for o in list(extra_col.objects):
                    bpy.data.objects.remove(o, do_unlink=True)
                bpy.data.collections.remove(extra_col)
        bpy.data.meshes.remove(h_me)

        export_gltf(
            filepath=out_path,
            export_format='GLB',
            use_selection=False,
            export_apply=False,
            export_morph=False,
            export_skins=False,
            export_animations=False,
            export_materials='EXPORT',
            export_draco_mesh_compression_enable=False,
        )
        sz = compact_and_stamp_glb(out_path, meta, keep_anims=[])
        print(f"Exported {out_glb}: {sz / 1024:.1f} KB")

    # Also export Hair_Beard.gltf -> beard_beard.glb
    beard_src = os.path.join(UBC_DIR, "hairstyles", "Hair_Beard.gltf")
    beard_out = os.path.join(ASSETS_DIR, "beard_beard.glb")
    if os.path.exists(beard_src) and os.path.exists(beard_out):
        old_gltf, _ = read_glb_raw(beard_out)
        meta = old_gltf["scenes"][0]["extras"]["sdAvatar"]

        clear_scene()
        col = bpy.context.scene.collection
        import_gltf(beard_out)
        tpl_objs = list(bpy.data.objects)
        head_node = next((o for o in tpl_objs if o.name == "Head"), None)
        if not head_node:
            return
        for o in tpl_objs:
            if o.type == 'MESH':
                bpy.data.objects.remove(o, do_unlink=True)

        pre = set(bpy.data.objects)
        import_gltf(beard_src)
        imp = [o for o in bpy.data.objects if o not in pre]
        b_obj = next((o for o in imp if o.type == 'MESH' and not any(c.name == "glTF_not_exported" for c in o.users_collection)), None)
        if b_obj:
            b_me = eval_mesh_copy(b_obj, scale_factor, offset_vec)
            beard_mat = build_simple_mat("beard", (1.0, 1.0, 1.0, 1.0), roughness=0.60)
            bpy.context.view_layer.update()
            head_inv = head_node.matrix_world.inverted()
            b_me.transform(head_inv)
            b_me.materials.clear()
            b_me.materials.append(beard_mat)
            for p in b_me.polygons:
                p.material_index = 0
                p.use_smooth = True
            b_me.update()

            beard_morphs = ["noseStraight", "noseBroad", "lipsFull", "mouthWide", "mouthSmileLeft", "mouthSmileRight", "jawOpen"]
            for fshape in FACE_SHAPES:
                mc = b_me.copy()
                mc.name = f"Beard_{fshape}_mesh"
                bo = bpy.data.objects.new(f"Beard_{fshape}", mc)
                col.objects.link(bo)
                bo.parent = head_node
                bo.shape_key_add(name="Basis", from_mix=False)
                for km in beard_morphs:
                    kb = bo.shape_key_add(name=km, from_mix=False)
                    if km == "jawOpen":
                        for i, v in enumerate(mc.vertices):
                            kb.data[i].co = v.co + Vector((0, 0, -0.012))
                    kb.value = 0.0

            for o in imp:
                if o.name in bpy.data.objects:
                    bpy.data.objects.remove(o, do_unlink=True)
            for extra_col in list(bpy.data.collections):
                if extra_col.name == "glTF_not_exported":
                    for o in list(extra_col.objects):
                        bpy.data.objects.remove(o, do_unlink=True)
                    bpy.data.collections.remove(extra_col)
            bpy.data.meshes.remove(b_me)

            export_gltf(
                filepath=beard_out,
                export_format='GLB',
                use_selection=False,
                export_apply=False,
                export_morph=True,
                export_morph_normal=False,
                export_skins=False,
                export_animations=False,
                export_materials='EXPORT',
                export_draco_mesh_compression_enable=False,
            )
            sz = compact_and_stamp_glb(beard_out, meta, keep_anims=[])
            print(f"Exported beard_beard.glb: {sz / 1024:.1f} KB")


if __name__ == "__main__":
    sf, off = build_base_avatar()
    build_hair_assets(sf, off)
    print("=== DONE ===")
