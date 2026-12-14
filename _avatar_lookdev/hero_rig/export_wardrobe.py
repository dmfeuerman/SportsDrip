"""Exports every fitted asset in Superhero_Male_Wardrobe.blend onto the hero rig (same A-pose, frame and skeleton as
superhero_male.glb): skinned garments/tattoos, socket-hung rigid wearables, Head-parented hair/beards.
Run in Blender with the wardrobe file open."""
import os, sys, json, re
import numpy as np
import bpy
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else "."
sys.path.insert(0, HERE)
import importlib, gltfio, retarget, common, hero_pose
for m in (gltfio, retarget, common, hero_pose): importlib.reload(m)
from gltfio import GLB
from retarget import HIER, NAMES, PARENT, joints_of
from common import *
from hero_pose import pose_and_frame, bl2gl, UE
from mathutils import Vector
from mathutils.bvhtree import BVHTree

J = hero_joints()
old = GLB(OLD_BASE)
for _o in bpy.data.objects: _o.hide_viewport = False  # hidden objects (the Armature here) are not evaluated
for _c in bpy.data.collections: _c.hide_viewport = False
for _o in bpy.data.objects:
    for _m in _o.modifiers:
        if _m.type == "SUBSURF":  # mobile budget: one level on everything (the source files use more for look-dev)
            cloth = any(c.name in ("Tops", "Outerwear", "Bottoms", "Footwear") for c in _o.users_collection)
            _m.levels = 0 if cloth else min(_m.levels, 1)
bpy.context.view_layer.update()

def transfer_weights_from_body(objs):
    """Re-skins fitted cloth from the body it was fitted on (rest/T-pose): nearest surface point, barycentric weights."""
    hero = bpy.data.objects["SuperHero_Male"]; hm = hero.data
    hm.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in hm.loop_triangles]
    bvh = BVHTree.FromPolygons([v.co.copy() for v in hm.vertices], tris)
    hn = {g.index: g.name for g in hero.vertex_groups}
    VW = [{hn[g.group]: g.weight for g in v.groups if g.weight > 1e-4} for v in hm.vertices]
    from mathutils.geometry import barycentric_transform, intersect_point_tri
    for o in objs:
        for vg in list(o.vertex_groups): o.vertex_groups.remove(vg)
        groups = {}
        for v in o.data.vertices:
            loc, n, fi, d = bvh.find_nearest(o.matrix_world @ v.co)
            a, b, c = tris[fi]
            A, B, C = hm.vertices[a].co, hm.vertices[b].co, hm.vertices[c].co
            # barycentric weights of loc in ABC
            v0, v1, v2 = B - A, C - A, loc - A
            d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
            den = (d00 * d11 - d01 * d01) or 1e-12
            bb = (d11 * d20 - d01 * d21) / den; cc = (d00 * d21 - d01 * d20) / den; aa = 1 - bb - cc
            acc = {}
            for vi, f in ((a, aa), (b, bb), (c, cc)):
                for gname, w in VW[vi].items(): acc[gname] = acc.get(gname, 0) + w * max(f, 0)
            tot = sum(acc.values()) or 1
            for gname, w in acc.items():
                if w / tot < 1e-3: continue
                if gname not in groups: groups[gname] = o.vertex_groups.new(name=gname)
                groups[gname].add([v.index], w / tot, "REPLACE")

transfer_weights_from_body([o for cn in ("Tops", "Outerwear", "Bottoms", "Footwear", "Tattoos") for o in bpy.data.collections[cn].objects if o.type == "MESH"])
arm = bpy.data.objects["Armature"]
XF, Jp, Jbl, _ = pose_and_frame(arm, bpy.data.objects["SuperHero_Male"], joints_of(old), NAMES)
drift = max(float(np.abs(Jp[n] - J[n]).max()) for n in NAMES)
assert drift < 2e-3, f"pose drift {drift}"
dg = bpy.context.evaluated_depsgraph_get()
heroG = GLB(HERO_BASE); HW = heroG.world()
SOCK = {n["name"][7:]: HW[i] for i, n in enumerate(heroG.json["nodes"]) if n.get("name", "").startswith("Socket_")}

def ue_name(n):
    return UE.get(re.sub(r"\.\d+$", "", n), re.sub(r"\.\d+$", "", n))

def mesh_data(obj):
    """Evaluated (posed, modifiers applied) mesh in app space, split per material, with rig weights."""
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(XF @ obj.matrix_world)
    me.calc_loop_triangles()
    gn = {vg.index: vg.name for vg in obj.vertex_groups}
    W = []
    for v in me.vertices:
        acc = {}
        for g in v.groups:
            if g.weight > 1e-5:
                b = ue_name(gn.get(g.group, ""))
                if b in NAMES: acc[b] = acc.get(b, 0) + g.weight
        it = sorted(acc.items(), key=lambda x: -x[1])[:4]
        t = sum(w for _, w in it) or 1
        W.append([(b, w / t) for b, w in it])
    uv = me.uv_layers.active.data if me.uv_layers.active else None
    cn = me.corner_normals
    prims = {}
    for tri in me.loop_triangles:
        P = prims.setdefault(tri.material_index, {"key": {}, "pos": [], "nrm": [], "uv": [], "w": [], "idx": []})
        for li in tri.loops:
            vi = me.loops[li].vertex_index
            n = tuple(round(x, 4) for x in cn[li].vector)
            u = tuple(round(x, 5) for x in uv[li].uv) if uv else (0, 0)
            k = (vi, n, u)
            if k not in P["key"]:
                P["key"][k] = len(P["pos"])
                P["pos"].append(bl2gl(me.vertices[vi].co)); P["nrm"].append(bl2gl(cn[li].vector))
                P["uv"].append((u[0], 1 - u[1])); P["w"].append(W[vi])
            P["idx"].append(P["key"][k])
    mats = [m.name if m else "" for m in obj.data.materials]
    out = []
    for mi, P in sorted(prims.items()):
        out.append(dict(mat=mats[mi] if mi < len(mats) else "", pos=np.array(P["pos"]), nrm=np.array(P["nrm"]), uv=np.array(P["uv"]),
                        w=P["w"], idx=np.array(P["idx"], np.uint32).reshape(-1, 3), has_uv=uv is not None))
    bpy.data.meshes.remove(me)
    return out

def mat_json(src_name, tint):
    m = bpy.data.materials.get(src_name)
    col, rough, metal = [0.91, 0.91, 0.91, 1], 0.7, 0.0
    if m and m.use_nodes and m.node_tree.nodes.get("Principled BSDF"):
        b = m.node_tree.nodes["Principled BSDF"]
        col = list(b.inputs["Base Color"].default_value); rough = b.inputs["Roughness"].default_value; metal = b.inputs["Metallic"].default_value
    if tint in ("primary", "secondary", "hair", "beard", "brow"):
        col = [0.91, 0.91, 0.91, 1]  # tinted at runtime from the item / appearance colour
    return {"name": tint, "pbrMetallicRoughness": {"baseColorFactor": [float(c) for c in col[:3]] + [1.0], "roughnessFactor": float(rough), "metallicFactor": float(metal)}}

def tint_for(src, kind, i):
    s = src.lower()
    if kind in ("hair",): return "hair"
    if kind == "facialHair": return "stubble" if "stubble" in s else "beard"
    if kind == "tattoo": return "ink"
    if "sole" in s: return "sole"
    if "metal" in s: return "metal"
    if "lens" in s or "glass" in s: return "lens"
    return "primary" if i == 0 else "secondary"

def skeleton_nodes(g, extra=None):
    nodes = g.json["nodes"]; idx = {}
    for n, p in HIER:
        nodes.append({"name": n, "translation": [float(x) for x in (J[n] - (J[p] if p else 0))]}); idx[n] = len(nodes) - 1
    for n, p in HIER:
        if p: nodes[idx[p]].setdefault("children", []).append(idx[n])
    nodes.append({"name": "Avatar", "children": [idx["Hips"]]})
    g.json["scenes"][0]["nodes"].append(len(nodes) - 1)
    return idx

def new_glb():
    g = GLB.__new__(GLB)
    g.json = {"asset": {"version": "2.0", "generator": "hero_rig/export_wardrobe.py"}, "scenes": [{"nodes": []}], "scene": 0,
              "nodes": [], "meshes": [], "materials": [], "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}]}
    g.bin = bytearray()
    return g

def add_mesh(g, name, prims, kind, skin=None, xf=None):
    mesh = {"name": name, "primitives": []}
    for i, p in enumerate(prims):
        tint = tint_for(p["mat"], kind, i)
        mi = next((k for k, m in enumerate(g.json["materials"]) if m["name"] == tint), None)
        if mi is None:
            g.json["materials"].append(mat_json(p["mat"], tint)); mi = len(g.json["materials"]) - 1
        pos = p["pos"] if xf is None else xf(p["pos"])
        nrm = p["nrm"] / (np.linalg.norm(p["nrm"], axis=1, keepdims=True) + 1e-12)
        at = {"POSITION": g.add_acc(pos.astype(np.float32), "VEC3", target=34962, minmax=True),
              "NORMAL": g.add_acc(nrm.astype(np.float32), "VEC3", target=34962)}
        if p["has_uv"]: at["TEXCOORD_0"] = g.add_acc(p["uv"].astype(np.float32), "VEC2", target=34962)
        if skin is not None:
            jn = skin
            Jt = np.zeros((len(pos), 4), np.uint8); Wt = np.zeros((len(pos), 4), np.float32)
            for v, lst in enumerate(p["w"]):
                if not lst: lst = [("Head" if kind in ("hair", "facialHair") else "Hips", 1.0)]
                for k, (b, w) in enumerate(lst): Jt[v, k] = jn.index(b); Wt[v, k] = w
            at["JOINTS_0"] = g.add_acc(Jt, "VEC4", ct=5121, target=34962)
            at["WEIGHTS_0"] = g.add_acc(Wt, "VEC4", target=34962)
        mesh["primitives"].append({"attributes": at, "indices": g.add_acc(p["idx"].ravel(), "SCALAR", ct=5125, target=34963), "material": mi})
    g.json["meshes"].append(mesh)
    return len(g.json["meshes"]) - 1

def export_skinned(name, obj, meta_):
    g = new_glb(); idx = skeleton_nodes(g)
    names = [n for n, _ in HIER]
    ibm = np.stack([np.eye(4)] * len(names))
    for k, n in enumerate(names): ibm[k][:3, 3] = -J[n]
    g.json["skins"] = [{"joints": [idx[n] for n in names], "skeleton": idx["Hips"], "inverseBindMatrices": g.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")}]
    prims = mesh_data(obj)
    mi = add_mesh(g, name, prims, meta_["kind"] if meta_["kind"] == "tattoo" else "garment", skin=names)
    g.json["nodes"].append({"name": name, "mesh": mi, "skin": 0}); g.json["scenes"][0]["nodes"].append(len(g.json["nodes"]) - 1)
    g.json["scenes"][0]["extras"] = {"sdAvatar": meta_}
    return g, prims

def export_rigid(name, obj, meta_, sock):
    g = new_glb(); idx = skeleton_nodes(g)
    bone = {"HeadTop": "Head", "Face": "Head", "Neck": "Spine2", "Wrist_L": "LeftForeArm", "Wrist_R": "RightForeArm"}[sock]
    S = SOCK[sock]
    g.json["nodes"].append({"name": "Socket_" + sock, "translation": [float(x) for x in S[:3, 3] - J[bone]]})
    si = len(g.json["nodes"]) - 1; g.json["nodes"][idx[bone]].setdefault("children", []).append(si)
    prims = mesh_data(obj)
    inv = np.linalg.inv(S)
    mi = add_mesh(g, name, prims, "rigid", xf=lambda P: P @ inv[:3, :3].T + inv[:3, 3])  # socket space (the base's socket carries its scale)
    g.json["nodes"].append({"name": name + "_mesh", "mesh": mi}); g.json["nodes"][si]["children"] = [len(g.json["nodes"]) - 1]
    meta_["attach"] = {"socket": sock, "bone": bone, "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": 1}
    g.json["scenes"][0]["extras"] = {"sdAvatar": meta_}
    return g, prims

def export_part(name, variants, meta_):
    g = new_glb(); idx = skeleton_nodes(g)
    hi = idx["Head"]
    for node_name, obj in variants:
        prims = mesh_data(obj)
        mi = add_mesh(g, node_name, prims, meta_["kind"], xf=lambda P: P - J["Head"])
        g.json["nodes"].append({"name": node_name, "mesh": mi}); g.json["nodes"][hi].setdefault("children", []).append(len(g.json["nodes"]) - 1)
    g.json["scenes"][0]["extras"] = {"sdAvatar": meta_}
    return g

# ---- hides measured on the hero body ----
hb = hero_body(); hP, hVN, hF = hb["P"], hb["VN"], hb["F"]
vreg = np.empty(len(hP), dtype=object)
for t, r in zip(hF, hb["R"]):
    for v in t: vreg[v] = r
REGIONS = ["neck", "shoulders", "chest", "abdomen", "waist", "hips", "upperArms", "elbows", "forearms", "hands", "thighs", "knees", "shins", "ankles", "feet"]
def hides_for(prims):
    PP, FF, off = [], [], 0
    for p in prims: PP.append(p["pos"]); FF.append(p["idx"].astype(np.int64) + off); off += len(p["pos"])
    PP = np.concatenate(PP); FF = np.concatenate(FF)
    bvh = BVHTree.FromPolygons([Vector(p) for p in PP], [tuple(int(i) for i in f) for f in FF])
    cov = np.array([bvh.ray_cast(Vector(p + n * 1e-4), Vector(n), 0.09)[0] is not None for p, n in zip(hP, hVN)])
    from mathutils.kdtree import KDTree
    unc = hP[~cov]; kd = KDTree(max(1, len(unc)))
    for i, p in enumerate(unc): kd.insert(Vector(p), i)
    kd.balance()
    out, det = [], {}
    for r in REGIONS:
        vs = np.where(vreg == r)[0]; c = float(cov[vs].mean())
        near = float(np.mean([kd.find(Vector(hP[v]))[2] < 0.015 for v in vs])) if len(unc) else 0.0
        det[r] = (round(c, 3), round(near, 3))
        if c >= 0.995 and near <= 0.12: out.append(r)
    return out, det

SLOT = {"top": "top", "outerwear": "outerwear", "bottom": "bottom", "shoes": "shoes"}
LAYER = {"top": 3, "outerwear": 4, "bottom": 2, "shoes": 1, "hat": 5, "eyewear": 5, "accessory": 5, "tattoo": 0}
HAIRMODE = {"hat_cap": "capped", "hat_beanie": "covered", "hat_bucket": "covered", "hat_helmet": "helmet", "hat_headband": "banded", "hat_crown": None}
report = {}
def save(g, key):
    size = g.save(os.path.join(ASSETS, key + ".glb")); report.setdefault(key, {})["bytes"] = size

C = bpy.data.collections
for coll, slot in (("Tops", "top"), ("Outerwear", "outerwear"), ("Bottoms", "bottom"), ("Footwear", "shoes"), ("Tattoos", "tattoo")):
    for obj in C[coll].objects:
        if obj.type != "MESH": continue
        key = obj.name
        md = {"rig": "sd_rig_hero", "version": 1, "kind": "tattoo" if slot == "tattoo" else "garment", "template": key, "slot": slot,
              "hairMode": None, "excludes": [], "hides": [], "layer": LAYER[slot]}
        g, prims = export_skinned(key, obj, md)
        if slot != "tattoo":
            md["hides"], det = hides_for(prims); report.setdefault(key, {})["coverage"] = {k: v for k, v in det.items() if v[0] > 0.3}
        save(g, key); report[key]["hides"] = md["hides"]
for coll, slot in (("Headwear", "hat"), ("Eyewear", "eyewear"), ("Accessories", "accessory")):
    for obj in C[coll].objects:
        if obj.type != "MESH": continue
        key = obj.name
        sock = {"hat": "HeadTop", "eyewear": "Face"}.get(slot) or {"acc_chain": "Neck", "acc_watch": "Wrist_L", "acc_bracelet": "Wrist_R", "acc_headphones": "HeadTop"}[key]
        md = {"rig": "sd_rig_hero", "version": 1, "kind": "garment", "template": key, "slot": slot, "hairMode": HAIRMODE.get(key) if slot == "hat" else ("banded" if key == "acc_headphones" else None),
              "excludes": ["hat"] if key == "acc_headphones" else [], "hides": [], "layer": 5}
        g, _ = export_rigid(key, obj, md, sock); save(g, key)
MODES = ["capped", "covered", "helmet", "banded"]
for obj in C["Hairstyles_New"].objects:
    key = obj.name; facial = key.startswith("beard_")
    if facial:
        g = export_part(key, [("Beard_oval", obj)], {"rig": "sd_rig_hero", "version": 1, "kind": "facialHair", "part": key, "style": key[6:]})
    else:
        hat = C["Hairstyles_HatFitted"].objects.get(key + "_hat")
        vs = [("Hair", obj)] + ([(f"Hair_{m}", hat) for m in MODES] if hat else [])
        g = export_part(key, vs, {"rig": "sd_rig_hero", "version": 1, "kind": "hair", "part": key, "style": key[5:], "modes": MODES if hat else []})
    save(g, key)
# hairstyles that come with the character (the short crop = SimpleParted has a hat-fitted variant here)
sp = bpy.data.objects.get("Hair_SimpleParted"); sph = bpy.data.objects.get("Hair_SimpleParted_hat")
if sp:
    g = export_part("hair_short_crop", [("Hair", sp)] + ([(f"Hair_{m}", sph) for m in MODES] if sph else []),
                    {"rig": "sd_rig_hero", "version": 1, "kind": "hair", "part": "hair_short_crop", "style": "short_crop", "modes": MODES if sph else []})
    save(g, "hair_short_crop")
json.dump(report, open(os.path.join(OUT, "wardrobe_report.json"), "w"), indent=1)
result = {k: v.get("hides") for k, v in report.items()} | {"drift": drift}
