"""Stage 1: Superhero_Male_FullBody.blend -> rigged base meshes on a Mixamo-named (sd_rig_v3 topology) skeleton
at the hero's own joints. Writes out/base_raw.glb + out/hero_body.npz + out/hero_joints.json.
Run: Blender --background Superhero_Male_FullBody.blend --python build_base.py"""
import bpy, json, os, sys, math
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev/hero_rig"
sys.path.insert(0, HERE)
import importlib, gltfio, retarget
importlib.reload(gltfio); importlib.reload(retarget)
from gltfio import GLB
from retarget import HIER, NAMES, PARENT, joints_of, bone_mats, skinned_meshes, lbs

REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "out"); os.makedirs(OUT, exist_ok=True)
OLD_BASE = os.path.join(REPO, "_avatar_lookdev", "sd_base_v3.backup.glb")
TARGET_H = 1.776

def bl2gl(v): return np.array([v[0], v[2], -v[1]])
def gl2bl(v): return Vector((v[0], -v[2], v[1]))

old = GLB(OLD_BASE)
Jold = joints_of(old)

arm = bpy.data.objects["Armature"]
hero = bpy.data.objects["SuperHero_Male"]

# ---- 1. pose the T-pose into the app's relaxed A-pose (limb directions of sd_rig_v3) ---------------
def phead(n): return arm.matrix_world @ arm.pose.bones[n].head
def mid(a, b): return (phead(a) + phead(b)) / 2
PAIRS = []
for s, S in (("l", "Left"), ("r", "Right")):
    PAIRS += [
        (f"upperarm_{s}", lambda s=s: phead(f"lowerarm_{s}"), f"{S}Arm", f"{S}ForeArm"),
        (f"lowerarm_{s}", lambda s=s: phead(f"hand_{s}"), f"{S}ForeArm", f"{S}Hand"),
        (f"hand_{s}", lambda s=s: mid(f"index_01_{s}", f"ring_01_{s}"), f"{S}Hand", None),
        (f"thigh_{s}", lambda s=s: phead(f"calf_{s}"), f"{S}UpLeg", f"{S}Leg"),
        (f"calf_{s}", lambda s=s: phead(f"foot_{s}"), f"{S}Leg", f"{S}Foot"),
        (f"foot_{s}", lambda s=s: phead(f"ball_{s}"), f"{S}Foot", f"{S}ToeBase"),
    ]
for bone, tip, a, b in PAIRS:
    bpy.context.view_layer.update()
    pb = arm.pose.bones[bone]
    cur = (tip() - phead(bone)).normalized()
    tb = (Jold[a + "Index1"] + Jold[a + "Ring1"]) / 2 if b is None else Jold[b]
    tgt = gl2bl(tb - Jold[a]).normalized()
    dq = cur.rotation_difference(tgt)
    pivot = pb.head.copy()
    R = dq.to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(pivot) @ R @ Matrix.Translation(-pivot) @ pb.matrix
bpy.context.view_layer.update()

# ---- 2. scale / offset ----------------------------------------------------------------------------
dg = bpy.context.evaluated_depsgraph_get()
def evaluated(obj):
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(obj.matrix_world)
    return me
hme = evaluated(hero)
zs = [v.co.z for v in hme.vertices]
zmin, zmax = min(zs), max(zs)
s = TARGET_H / (zmax - zmin)
pel, hd = phead("pelvis"), phead("Head")
ymid = (pel.y + hd.y) / 2
XF = Matrix.Translation((0, -ymid * s, -zmin * s)) @ Matrix.Scale(s, 4)
hme.transform(XF)

SRC = {"Hips": "pelvis", "Spine": "spine_01", "Spine1": "spine_02", "Spine2": "spine_03", "Neck": "neck_01", "Head": "Head"}
for sd, S in (("l", "Left"), ("r", "Right")):
    SRC.update({f"{S}Shoulder": f"clavicle_{sd}", f"{S}Arm": f"upperarm_{sd}", f"{S}ForeArm": f"lowerarm_{sd}", f"{S}Hand": f"hand_{sd}",
                f"{S}HandThumb1": f"thumb_01_{sd}", f"{S}HandIndex1": f"index_01_{sd}", f"{S}HandRing1": f"ring_01_{sd}",
                f"{S}UpLeg": f"thigh_{sd}", f"{S}Leg": f"calf_{sd}", f"{S}Foot": f"foot_{sd}", f"{S}ToeBase": f"ball_{sd}"})
Jbl = {n: XF @ phead(b) for n, b in SRC.items()}
for S in ("Left", "Right"):
    Jbl[f"{S}ForeArmRoll"] = (Jbl[f"{S}ForeArm"] + Jbl[f"{S}Hand"]) / 2
J = {n: np.round(bl2gl(v), 4) for n, v in Jbl.items()}
# exact left/right mirror (the hero is symmetric; keeps the rig tidy)
for n in NAMES:
    if n.startswith("Left"):
        r = "Right" + n[4:]
        avg = (J[n] + J[r] * np.array([-1, 1, 1])) / 2
        J[n] = np.round(avg, 4); J[r] = np.round(avg * np.array([-1, 1, 1]), 4)
    elif not n.startswith("Right"):
        J[n][0] = 0.0
Jbl = {n: gl2bl(v) for n, v in J.items()}

# ---- 3. weights: UE 65 bones -> rig bones -----------------------------------------------------------
UE = {"root": "Hips", "pelvis": "Hips", "spine_01": "Spine", "spine_02": "Spine1", "spine_03": "Spine2", "neck_01": "Neck", "Head": "Head"}
for sd, S in (("l", "Left"), ("r", "Right")):
    UE.update({f"clavicle_{sd}": f"{S}Shoulder", f"upperarm_{sd}": f"{S}Arm", f"lowerarm_{sd}": f"{S}ForeArm", f"hand_{sd}": f"{S}Hand",
               f"thigh_{sd}": f"{S}UpLeg", f"calf_{sd}": f"{S}Leg", f"foot_{sd}": f"{S}Foot", f"ball_{sd}": f"{S}ToeBase", f"ball_leaf_{sd}": f"{S}ToeBase"})
    for k in range(1, 5):
        sfx = "_leaf" if k == 4 else ""
        UE[f"thumb_0{k}{sfx}_{sd}" if k < 4 else f"thumb_04_leaf_{sd}"] = f"{S}HandThumb1"
        for f, tgt in (("index", "Index1"), ("middle", "Index1"), ("ring", "Ring1"), ("pinky", "Ring1")):
            UE[f"{f}_0{k}_{sd}" if k < 4 else f"{f}_04_leaf_{sd}"] = f"{S}Hand{tgt}"

def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def rig_weights(obj, me):
    names = {vg.index: vg.name for vg in obj.vertex_groups}
    out = []
    for i, v in enumerate(obj.data.vertices):
        acc = {}
        for g in v.groups:
            if g.weight <= 1e-5: continue
            b = UE.get(names.get(g.group, ""), "Hips")
            acc[b] = acc.get(b, 0.0) + g.weight
        for S in ("Left", "Right"):
            w = acc.get(f"{S}ForeArm", 0.0)
            if w > 0:
                a, b = Jbl[f"{S}ForeArm"], Jbl[f"{S}Hand"]
                t = (me.vertices[i].co - a).dot(b - a) / (b - a).length_squared
                f = 0.85 * smooth(0.25, 0.95, t)
                acc[f"{S}ForeArm"] = w * (1 - f); acc[f"{S}ForeArmRoll"] = acc.get(f"{S}ForeArmRoll", 0.0) + w * f
        if not acc: acc = {"Hips": 1.0}
        items = sorted(acc.items(), key=lambda x: -x[1])[:4]
        tot = sum(w for _, w in items) or 1.0
        out.append([(b, w / tot) for b, w in items])
    return out

hero_w = rig_weights(hero, hme)

# ---- 4. regions ---------------------------------------------------------------------------------------
G = lambda n: J[n]
def tparam(p, a, b):
    d = G(b) - G(a); return float(np.dot(p - G(a), d) / np.dot(d, d))
def region_of(c, bone):
    side = "Left" if c[0] >= 0 else "Right"
    if bone == "Head": return "HEAD"
    if bone == "Neck": return "neck"
    if bone.endswith("Shoulder"): return "shoulders"
    if bone.endswith("ForeArm") or bone.endswith("ForeArmRoll"):
        return "elbows" if tparam(c, side + "ForeArm", side + "Hand") < 0.18 else "forearms"
    if bone.endswith("Arm"):
        t = tparam(c, side + "Arm", side + "ForeArm")
        return "shoulders" if t < 0.22 else ("elbows" if t > 0.82 else "upperArms")
    if "Hand" in bone: return "hands"
    if bone == "Spine2":
        up = (c[1] - G("Spine2")[1]) / (G("Neck")[1] - G("Spine2")[1])
        return "shoulders" if abs(c[0]) > 0.77 * G("LeftArm")[0] and up > 0.38 else "chest"
    if bone == "Spine1":
        return "chest" if (c[1] - G("Spine1")[1]) / (G("Spine2")[1] - G("Spine1")[1]) > 0.75 else "abdomen"
    if bone == "Spine":
        return "abdomen" if (c[1] - G("Spine")[1]) / (G("Spine1")[1] - G("Spine")[1]) > 0.2 else "waist"
    if bone == "Hips":
        return "waist" if c[1] > G("Hips")[1] + 0.06 else "hips"
    if bone.endswith("UpLeg"):
        t = tparam(c, side + "UpLeg", side + "Leg")
        return "hips" if t < 0.136 else ("knees" if t > 0.85 else "thighs")
    if bone.endswith("Leg"):
        t = tparam(c, side + "Leg", side + "Foot")
        return "knees" if t < 0.12 else ("ankles" if t > 0.874 else "shins")
    return "ankles" if c[1] > G(side + "Foot")[1] else "feet"

REGIONS = ["neck", "shoulders", "chest", "abdomen", "waist", "hips", "upperArms", "elbows", "forearms", "hands", "thighs", "knees", "shins", "ankles", "feet"]
poly_region = []
for poly in hme.polygons:
    tot = {}
    for vi in poly.vertices:
        for b, w in hero_w[vi]:
            tot[b] = tot.get(b, 0) + w
    dom = max(tot.items(), key=lambda x: x[1])[0]
    poly_region.append(region_of(bl2gl(poly.center), dom))

# ---- 5. corner normals of the whole body (seam-free normals after the split) + body arrays for later stages
nv = len(hme.vertices)
P = np.array([bl2gl(v.co) for v in hme.vertices])
VN = np.array([bl2gl(v.normal) for v in hme.vertices])
faces = []
for poly in hme.polygons:
    vs = list(poly.vertices)
    for k in range(1, len(vs) - 1): faces.append((vs[0], vs[k], vs[k + 1]))
faces = np.array(faces, dtype=np.int64)
tri_region = []
for pi, poly in enumerate(hme.polygons):
    tri_region += [poly_region[pi]] * (len(poly.vertices) - 2)
CN_pos = np.array([bl2gl(hme.vertices[l.vertex_index].co) for l in hme.loops])
CN_nrm = np.array([bl2gl(cn.vector) for cn in hme.corner_normals])
rig_names = NAMES
wj = np.zeros((nv, 4), np.int64); ww = np.zeros((nv, 4))
for i, lst in enumerate(hero_w):
    for k, (b, w) in enumerate(lst):
        wj[i, k] = rig_names.index(b); ww[i, k] = w

# ---- 6. build objects -------------------------------------------------------------------------------
for o in list(bpy.data.objects):
    if o.type in ("MESH", "ARMATURE") and o.name not in ("Armature",):
        pass
ad = bpy.data.armatures.new("AvatarRig")
av = bpy.data.objects.new("Avatar", ad)
bpy.context.scene.collection.objects.link(av)
bpy.context.view_layer.objects.active = av
bpy.ops.object.mode_set(mode="EDIT")
eb = {}
for n, p in HIER:
    b = ad.edit_bones.new(n)
    b.head = Jbl[n]; b.tail = Jbl[n] + Vector((0, 0, 0.04)); b.roll = 0
    eb[n] = b
for n, p in HIER:
    if p: eb[n].parent = eb[p]
bpy.ops.object.mode_set(mode="OBJECT")

col = bpy.context.scene.collection
export_objs = [av]

def make_obj(name, me, weights, mat):
    me.materials.clear(); me.materials.append(mat)
    for p in me.polygons: p.material_index = 0
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    o.parent = av
    m = o.modifiers.new("Armature", "ARMATURE"); m.object = av
    groups = {}
    for vi, lst in enumerate(weights):
        for b, w in lst:
            if b not in groups: groups[b] = o.vertex_groups.new(name=b)
            groups[b].add([vi], w, "REPLACE")
    export_objs.append(o)
    return o

def submesh(src, poly_idx, name):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(src)
    keep = set(poly_idx)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
    # remember source vertex index
    lay = bm.verts.layers.int.get("src") 
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    return me

# keep the original vertex index through bmesh deletes
src_attr = hme.attributes.new("src", "INT", "POINT")
src_attr.data.foreach_set("value", list(range(nv)))

def mat_principled(name, base=None, normal=None, rough=None, color=(1, 1, 1, 1), roughness=0.5, size=1024):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    def tex(img, cs):
        im = img.copy(); im.name = f"{name}_{img.name}"[:60]
        if im.size[0] > size: im.scale(size, size)
        im.colorspace_settings.name = cs
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = im; return t
    if base: nt.links.new(tex(base, "sRGB").outputs["Color"], bsdf.inputs["Base Color"])
    if normal:
        t = tex(normal, "Non-Color"); nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if rough:
        t = tex(rough, "Non-Color"); sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"]); nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    return m

I = bpy.data.images
skin_mat = mat_principled("skin", I["T_Superhero_Male_Ligh.png"], I["T_Superhero_Male_Normal"], I["T_Superhero_Male_Roughness"], size=1024)
brow_mat = mat_principled("brow", I["T_Hair_1_BaseColor"], None, None, roughness=0.6, size=256)
eye_mat = mat_principled("eye_white", I["T_Eye_Brown"], None, None, roughness=0.1, size=256)
base_layer = mat_principled("base_layer", color=(0.14, 0.16, 0.22, 1.0), roughness=0.72)

by_region = {}
for pi, r in enumerate(poly_region): by_region.setdefault(r, []).append(pi)
for r in REGIONS:
    if not by_region.get(r): raise RuntimeError(f"empty region {r}")
region_src = {}
for r in REGIONS + ["HEAD"]:
    name = "Head_oval" if r == "HEAD" else f"Body_{r}"
    me = submesh(hme, by_region[r], name)
    srcv = [0] * len(me.vertices); me.attributes["src"].data.foreach_get("value", srcv)
    region_src[name] = srcv
    make_obj(name, me, [hero_w[i] for i in srcv], skin_mat)

# underwear: the hips band, pushed out a little
uw_polys = [pi for pi in by_region["hips"] if bl2gl(hme.polygons[pi].center)[1] > J["Hips"][1] - 0.16]
me = submesh(hme, uw_polys, "Underwear")
srcv = [0] * len(me.vertices); me.attributes["src"].data.foreach_get("value", srcv)
for v, si in zip(me.vertices, srcv): v.co = hme.vertices[si].co + hme.vertices[si].normal * 0.0028
region_src["Underwear"] = srcv
make_obj("Underwear", me, [hero_w[i] for i in srcv], base_layer)

# eyes and brows ride the head
def rigid_from(obj, name, mat, lift=None):
    me = evaluated(obj); me.transform(XF)
    if lift:
        for v in me.vertices: lift(v)
    make_obj(name, me, [[("Head", 1.0)]] * len(me.vertices), mat)
rigid_from(bpy.data.objects["Eyes"], "Eyes", eye_mat)
br = bpy.data.objects["Eyebrows"]
_bz = sum((XF @ v.co).z for v in br.data.vertices) / len(br.data.vertices)
rigid_from(br, "Brows_soft", brow_mat)
rigid_from(br, "Brows_bold", brow_mat, lambda v: setattr(v, "co", Vector((v.co.x, v.co.y - 0.0005, _bz + (v.co.z - _bz) * 1.3))))
rigid_from(br, "Brows_arched", brow_mat, lambda v: setattr(v, "co", v.co + Vector((0, 0, 0.0028 * min(1.0, max(0.0, abs(v.co.x) - 0.012) / 0.03)))))

# ---- 7. build blendshapes transferred from the legacy body (so every garment's own build/frame morphs still match) --
from mathutils.bvhtree import BVHTree
M = bone_mats(Jold, J)
olds = skinned_meshes(old, lambda n: n.startswith("Body_") or n == "Head_oval")
oP, oI, oD = [], [], {k: [] for k in ("buildSlim", "buildBroad", "frameFem")}
off = 0
for m in olds:
    w = m["weights"] / m["weights"].sum(1, keepdims=True)
    p, L = lbs(m["pos"], m["joints"], w, m["jnames"], M)
    oP.append(p); oI.append(m["idx"] + off); off += len(p)
    for k in oD:
        d = m["morphs"].get(k, np.zeros_like(p))
        oD[k].append(np.einsum("nij,nj->ni", L, d))
oP = np.concatenate(oP); oI = np.concatenate(oI); oD = {k: np.concatenate(v) for k, v in oD.items()}
bvh = BVHTree.FromPolygons([Vector(x) for x in oP], [tuple(t) for t in oI])

def transfer(pgl):
    loc, nrm, fi, dist = bvh.find_nearest(Vector(pgl))
    if fi is None: return {k: np.zeros(3) for k in oD}
    a, b, c = oI[fi]
    A, B, C = oP[a], oP[b], oP[c]
    v0, v1, v2 = B - A, C - A, np.array(loc) - A
    d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
    den = d00 * d11 - d01 * d01 or 1e-12
    bv = (d11 * d20 - d01 * d21) / den; bw = (d00 * d21 - d01 * d20) / den; bu = 1 - bv - bw
    att = 1.0 - smooth(0.025, 0.07, dist)
    return {k: (bu * oD[k][a] + bv * oD[k][b] + bw * oD[k][c]) * att for k in oD}

for name, srcv in region_src.items():
    o = bpy.data.objects[name]
    o.shape_key_add(name="Basis", from_mix=False)
    keys = {k: o.shape_key_add(name=k, from_mix=False) for k in ("buildSlim", "buildBroad", "frameFem")}
    for vi, v in enumerate(o.data.vertices):
        t = transfer(bl2gl(v.co))
        for k, kb in keys.items():
            kb.data[vi].co = v.co + gl2bl(t[k])

# ---- 8. export ----------------------------------------------------------------------------------------
for o in bpy.data.objects: o.select_set(False)
for o in export_objs: o.select_set(True)
bpy.context.view_layer.objects.active = av
props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
opts = dict(filepath=os.path.join(OUT, "base_raw.glb"), export_format="GLB", use_selection=True, export_apply=False,
            export_skins=True, export_morph=True, export_morph_normal=False, export_animations=False, export_yup=True,
            export_materials="EXPORT", export_image_format="JPEG", export_image_quality=86, export_jpeg_quality=86,
            export_def_bones=False, export_extras=False, export_tangents=False, export_attributes=False,
            export_all_influences=False, export_lights=False, export_cameras=False, export_vertex_color="NONE")
bpy.ops.export_scene.gltf(**{k: v for k, v in opts.items() if k in props or k == "filepath"})

np.savez(os.path.join(OUT, "hero_body.npz"), P=P, VN=VN, F=faces, R=np.array(tri_region), CNp=CN_pos, CNn=CN_nrm, WJ=wj, WW=ww)
json.dump({"joints": {k: [float(x) for x in v] for k, v in J.items()}, "scale": s, "parents": PARENT}, open(os.path.join(OUT, "hero_joints.json"), "w"), indent=1)
result = {"scale": s, "height": (zmax - zmin) * s, "joints": {k: [round(float(x), 4) for x in v] for k, v in J.items()},
          "regions": {r: len(by_region.get(r, [])) for r in REGIONS + ["HEAD"]}, "uw": len(uw_polys), "file": os.path.getsize(os.path.join(OUT, "base_raw.glb"))}
json.dump(result, open(os.path.join(OUT, "build_base_report.json"), "w"), indent=1)
