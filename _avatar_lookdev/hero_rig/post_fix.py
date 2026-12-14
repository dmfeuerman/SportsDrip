import os, sys, glob, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gltfio import GLB
from common import *
# 1. hoodie: drop the stray sheet that hangs to y=-1 in the source file
g = GLB(os.path.join(ASSETS, "top_hoodie.glb"))
for m in g.json["meshes"]:
    for pr in m["primitives"]:
        P = g.acc(pr["attributes"]["POSITION"]); I = g.acc(pr["indices"], raw=True).reshape(-1, 3)
        keep = (P[I][:, :, 1].min(1) > 0.85) & (np.abs(P[I][:, :, 0]).max(1) < 0.75) & (P[I][:, :, 2].min(1) > -0.25)
        print("hoodie tris", len(I), "->", int(keep.sum()))
        pr["indices"] = g.add_acc(I[keep].astype(np.uint32).ravel(), "SCALAR", ct=5125, target=34963)
g.save(os.path.join(ASSETS, "top_hoodie.glb"))
# 2. closed shoes cover the feet (toes otherwise show through the toe box)
for k in ("shoes_sneaker", "shoes_hightop", "shoes_boots"):
    g = GLB(os.path.join(ASSETS, k + ".glb")); md = g.json["scenes"][0]["extras"]["sdAvatar"]
    md["hides"] = sorted(set(md.get("hides", [])) | {"feet"}); g.save(os.path.join(ASSETS, k + ".glb"))
# 3. legacy rigid wearables not in the wardrobe file: geometry unchanged, fitted by the hero base's socket transforms
for f in sorted(glob.glob(os.path.join(ASSETS, "*.glb"))):
    g = GLB(f); md = meta(g)
    if md.get("rig") == "sd_rig_v3" and md.get("attach"):
        md["rig"] = "sd_rig_hero"; g.json["scenes"][0]["extras"]["sdAvatar"] = md; g.save(f); print("socket-fitted", os.path.basename(f))
left = []
for f in sorted(glob.glob(os.path.join(ASSETS, "*.glb"))):
    md = meta(GLB(f))
    if md.get("rig") != "sd_rig_hero": left.append((os.path.basename(f), md.get("rig")))
print("not on hero rig:", left)
# 4. legacy rigid wearables carry the rig's skeleton nodes: put them on the hero's joints (their meshes hang from the base's sockets)
from retarget import PARENT
J = hero_joints()
for f in sorted(glob.glob(os.path.join(ASSETS, "*.glb"))):
    g = GLB(f); md = meta(g)
    if md.get("rig") != "sd_rig_hero" or not md.get("attach") or g.json.get("asset", {}).get("generator", "").startswith("hero_rig"): continue
    for n in g.json["nodes"]:
        nm = n.get("name")
        if nm in PARENT and nm in J:
            p = PARENT[nm]; n["translation"] = [float(x) for x in (J[nm] - (J[p] if p else 0))]
            for k in ("rotation", "scale", "matrix"): n.pop(k, None)
    g.save(f)
