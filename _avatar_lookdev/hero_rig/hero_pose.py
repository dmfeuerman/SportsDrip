"""Shared by build_base / export_wardrobe: poses the UE T-pose armature into the app's A-pose and returns XF, J."""
import numpy as np
from mathutils import Vector, Matrix
import bpy
TARGET_H = 1.776
def bl2gl(v): return np.array([v[0], v[2], -v[1]])
def gl2bl(v): return Vector((v[0], -v[2], v[1]))
def pose_and_frame(arm, hero, Jold, NAMES):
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
    
    return XF, J, Jbl, hme
def evaluated(obj, dg):
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(obj.matrix_world)
    return me
UE = {"root": "Hips", "pelvis": "Hips", "spine_01": "Spine", "spine_02": "Spine1", "spine_03": "Spine2", "neck_01": "Neck", "Head": "Head"}
for sd, S in (("l", "Left"), ("r", "Right")):
    UE.update({f"clavicle_{sd}": f"{S}Shoulder", f"upperarm_{sd}": f"{S}Arm", f"lowerarm_{sd}": f"{S}ForeArm", f"hand_{sd}": f"{S}Hand",
               f"thigh_{sd}": f"{S}UpLeg", f"calf_{sd}": f"{S}Leg", f"foot_{sd}": f"{S}Foot", f"ball_{sd}": f"{S}ToeBase", f"ball_leaf_{sd}": f"{S}ToeBase"})
    for k in range(1, 5):
        sfx = "_leaf" if k == 4 else ""
        UE[f"thumb_0{k}{sfx}_{sd}" if k < 4 else f"thumb_04_leaf_{sd}"] = f"{S}HandThumb1"
        for f, tgt in (("index", "Index1"), ("middle", "Index1"), ("ring", "Ring1"), ("pinky", "Ring1")):
            UE[f"{f}_0{k}_{sd}" if k < 4 else f"{f}_04_leaf_{sd}"] = f"{S}Hand{tgt}"

