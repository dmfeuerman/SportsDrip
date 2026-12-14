"""Blender: compose the hero + chosen assets at rest (as the app places them) and render views with Workbench.
SPEC = {"out": "name", "items": [["path.glb", [r,g,b], "variant-or-null"]], "views": ["front","side","back","head", ...]}"""
import os, sys, json, math
import numpy as np
import bpy
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else "."
sys.path.insert(0, HERE)
import importlib, gltfio, retarget, common
for m in (gltfio, retarget, common): importlib.reload(m)
from gltfio import GLB
from retarget import skinned_meshes
from common import *

def gl2bl(P): return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)

def reset():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)

def add(name, P, F, color):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in gl2bl(P)], [], [tuple(int(i) for i in f) for f in F])
    me.update()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.color = (*color, 1.0)
    return o

def hero_sockets():
    g = GLB(HERO_BASE); W = g.world()
    return {n["name"][7:]: W[i] for i, n in enumerate(g.json["nodes"]) if n.get("name", "").startswith("Socket_")}

def rigid_world(path, socks):
    g = GLB(path); md = common.meta(g); spec = md.get("attach") or {}; sock = spec.get("socket")
    W = g.world(); si = g.node_index("Socket_" + sock); par = g.parents(); res = []
    import fit_rigid_helpers as H
    for ni, n in enumerate(g.json["nodes"]):
        if "mesh" not in n: continue
        a = ni; inside = False
        while a in par:
            a = par[a]
            if a == si: inside = True; break
        if not inside: continue
        for pr in g.json["meshes"][n["mesh"]]["primitives"]:
            p = g.acc(pr["attributes"]["POSITION"])
            L = p @ W[ni][:3, :3].T + W[ni][:3, 3] - W[si][:3, 3]
            L = H.holder(L, spec)
            S = socks[sock]
            res.append((n["name"], L @ S[:3, :3].T + S[:3, 3], g.acc(pr["indices"], raw=True).reshape(-1, 3)))
    return res

def part_world(path, variant, J):
    g = GLB(path); W = g.world(); hi = g.node_index("Head"); res = []
    for ni, n in enumerate(g.json["nodes"]):
        if "mesh" not in n: continue
        if variant and n["name"] not in variant: continue
        for pr in g.json["meshes"][n["mesh"]]["primitives"]:
            p = g.acc(pr["attributes"]["POSITION"])
            L = p @ W[ni][:3, :3].T + W[ni][:3, 3] - W[hi][:3, 3]
            res.append((n["name"], L + J["Head"], g.acc(pr["indices"], raw=True).reshape(-1, 3)))
    return res

def compose(spec):
    reset()
    J = hero_joints(); socks = hero_sockets()
    hidden = set(spec.get("hide", []))
    for path, color, variant in spec["items"]:
        g = GLB(path); md = common.meta(g)
        if md.get("kind") == "base":
            for m in skinned_meshes(g):
                nm = m["name"]
                if nm.startswith("Brows_") and nm != "Brows_soft": continue
                if nm.startswith("Body_") and nm[5:] in hidden: continue
                if nm == "Underwear" and "hips" in hidden: continue
                add(nm, m["pos"], m["idx"], (0.1, 0.1, 0.12) if nm.startswith(("Brows", "Eyes")) else color)
        elif md.get("kind") in ("hair", "facialHair"):
            for nm, P, F in part_world(path, variant, J): add(nm, P, F, color)
        elif md.get("attach"):
            for nm, P, F in rigid_world(path, socks): add(nm, P, F, color)
        else:
            for m in skinned_meshes(g): add(m["name"], m["pos"], m["idx"], color)

VIEWS = {
    "front": ((0, -4.2, 0.95), (0, 0, 0.92), 0.6), "side": ((4.2, 0, 0.95), (0, 0, 0.92), 0.6), "back": ((0, 4.2, 0.95), (0, 0, 0.92), 0.6),
    "q": ((2.9, -2.9, 1.2), (0, 0, 0.95), 0.6),
    "head": ((0.35, -1.1, 1.72), (0, 0, 1.68), 0.28), "headside": ((1.15, -0.05, 1.7), (0, 0, 1.68), 0.28), "headback": ((-0.4, 1.1, 1.75), (0, 0, 1.68), 0.28),
    "torso": ((0.8, -2.0, 1.3), (0, 0, 1.25), 0.45), "legs": ((0.6, -2.2, 0.5), (0, 0, 0.5), 0.5), "feet": ((0.6, -1.1, 0.25), (0, 0, 0.08), 0.3),
    "wrist": ((0.9, -0.8, 1.1), (0.34, 0, 1.0), 0.2),
}

def render(spec):
    compose(spec)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "OBJECT"
    sc.display.shading.show_shadows = False; sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = spec.get("res", (520, 780))
    cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
    cam_d.lens = 50
    outs = []
    for v in spec["views"]:
        loc, tgt, _ = VIEWS[v]
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam_d.lens = 50 if v in ("front", "side", "back", "q") else 85
        path = os.path.join(HERE, "renders", f"{spec['out']}_{v}.png")
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        outs.append(path)
    return outs
