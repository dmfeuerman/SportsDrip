"""Stage 3: out/base_raw.glb -> assets/avatar/superhero_male.glb: rig-convention skeleton (identity rest rotations,
IBM = inverse rest), seam-free normals, sockets (out/sockets.json), idle/cheer clips, sdAvatar metadata."""
import os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gltfio import GLB
from retarget import PARENT
from common import *

g = GLB(os.path.join(OUT, "base_raw.glb"))
J = hero_joints()
nodes = g.json["nodes"]

for n in nodes:
    if n.get("name", "").startswith("Eyes"):
        n["name"] = "Eyes"

# skeleton: identity rotations, local = rest offsets
idx = {n.get("name"): i for i, n in enumerate(nodes)}
for name, par in PARENT.items():
    n = nodes[idx[name]]
    for k in ("rotation", "scale", "matrix"): n.pop(k, None)
    n["translation"] = [float(x) for x in (J[name] - (J[par] if par else 0))]
av = nodes[idx["Avatar"]]
for k in ("rotation", "scale", "matrix", "translation"): av.pop(k, None)

# sockets
socks = json.load(open(os.path.join(OUT, "sockets.json")))
for name, s in socks.items():
    sc = list(s["scale"])
    if name.startswith("Wrist"):
        sc = [sc[0] * 1.03, sc[1], sc[2] * 1.03]
    node = {"name": "Socket_" + name, "translation": [float(a - b) for a, b in zip(s["position"], J[s["bone"]])], "scale": [float(v) for v in sc]}
    nodes.append(node)
    nodes[idx[s["bone"]]].setdefault("children", []).append(len(nodes) - 1)

# IBMs
for sk in g.json["skins"]:
    names = [nodes[j]["name"] for j in sk["joints"]]
    ibm = np.stack([np.eye(4) for _ in names])
    for k, n in enumerate(names):
        ibm[k][:3, 3] = -J[n]
    sk["inverseBindMatrices"] = g.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")
    sk["skeleton"] = idx["Hips"]

# seam-free normals from the unsplit body + drop the unused second UV set
hb = hero_body()
from collections import defaultdict
lut = defaultdict(list)
for p, n in zip(np.round(hb["CNp"], 5), hb["CNn"]):
    lut[tuple(p)].append(n)
for mi, m in enumerate(g.json["meshes"]):
    name = next((n["name"] for n in nodes if n.get("mesh") == mi), "")
    for pr in m["primitives"]:
        pr["attributes"].pop("TEXCOORD_1", None)
        if not (name.startswith("Body_") or name == "Head_oval"):
            continue
        P = g.acc(pr["attributes"]["POSITION"]); N = g.acc(pr["attributes"]["NORMAL"])
        fixed = 0
        for i, (p, n) in enumerate(zip(np.round(P, 5), N)):
            c = lut.get(tuple(p))
            if not c: continue
            c = np.array(c); best = c[np.argmax(c @ n)]
            if np.dot(best, n) < 0.999: fixed += 1
            N[i] = best / np.linalg.norm(best)
        pr["attributes"]["NORMAL"] = g.add_acc(N.astype(np.float32), "VEC3")

# idle / cheer from the legacy base (rest rotations are identity on both rigs, so rotation tracks carry over)
old = GLB(OLD_BASE)
onodes = old.json["nodes"]
oidx = {n.get("name"): i for i, n in enumerate(onodes)}
g.json["animations"] = []
for a in old.json.get("animations", []):
    na = {"name": a["name"], "channels": [], "samplers": []}
    for ch in a["channels"]:
        tn = onodes[ch["target"]["node"]]["name"]
        if tn not in idx: continue
        smp = a["samplers"][ch["sampler"]]
        inp = old.acc(smp["input"]).astype(np.float32)
        out = old.acc(smp["output"])
        path = ch["target"]["path"]
        if path == "translation":
            orest = np.array(onodes[oidx[tn]].get("translation", [0, 0, 0]))
            out = out - orest + np.array(nodes[idx[tn]]["translation"])
        typ = {"translation": "VEC3", "rotation": "VEC4", "scale": "VEC3"}[path]
        ia = g.add_acc(inp.reshape(-1, 1), "SCALAR", minmax=True)
        oa = g.add_acc(out.astype(np.float32), typ)
        na["samplers"].append({"input": ia, "output": oa, "interpolation": smp.get("interpolation", "LINEAR")})
        na["channels"].append({"sampler": len(na["samplers"]) - 1, "target": {"node": idx[tn], "path": path}})
    g.json["animations"].append(na)

for m in g.json["materials"]:
    if m["name"] in ("skin", "eye_white", "base_layer"):
        m["doubleSided"] = False
    if m["name"] == "skin":
        m["pbrMetallicRoughness"]["roughnessFactor"] = 1.0

REGIONS = ["neck", "shoulders", "chest", "abdomen", "waist", "hips", "upperArms", "elbows", "forearms", "hands", "thighs", "knees", "shins", "ankles", "feet"]
g.json["scenes"][0]["extras"] = {"sdAvatar": {
    "rig": "sd_rig_hero", "version": 1, "kind": "base", "model": "Superhero_Male_FullBody",
    "faces": ["oval"], "eyes": [], "eyebrows": ["soft", "arched", "bold", "none"], "noses": ["button"], "mouths": ["neutral"],
    "regions": REGIONS, "sockets": list(socks.keys()),
    "morphs": {"build": ["buildSlim", "buildBroad", "frameFem"], "face": [], "facialHair": [], "expressions": []},
    "joints": {k: [round(float(x), 4) for x in v] for k, v in J.items()},
}}
size = g.save(HERO_BASE)
print("wrote", HERO_BASE, size)
