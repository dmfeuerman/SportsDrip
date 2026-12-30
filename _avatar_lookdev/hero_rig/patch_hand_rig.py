"""Hand / finger pivots from the Blender rig (Avatar.003 in Superhero_Male_Wardrobe.blend) -> assets/avatar/superhero_male.glb.

Input: out/hand_rig_from_blender.json (bone heads + parents, and Body_hands / Body_forearms skin weights,
exported from Blender in glTF axes). Moves every hand/finger joint to its new pivot, adds the metacarpal
(…Meta) bones, rebinds the hand and forearm skin to the new weights, and recomputes inverse bind
matrices. Everything else in the GLB (meshes, morphs, materials, sockets, clips, metadata) is kept.
Rest rotations stay identity (the rig convention the app relies on)."""
import os, sys, json, shutil
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gltfio import GLB

HERE = os.path.dirname(os.path.abspath(__file__))
ASSET = os.path.abspath(os.path.join(HERE, "..", "..", "artifacts", "mobile", "assets", "avatar", "superhero_male.glb"))
SRC = os.path.join(HERE, "out", "hand_rig_from_blender.json")

data = json.load(open(SRC))
shutil.copy(ASSET, os.path.join(HERE, "out", "superhero_male_before_hand_rig.glb"))
g = GLB(ASSET)
nodes = g.json["nodes"]
idx = {n.get("name"): i for i, n in enumerate(nodes)}
parent_of = {}
for i, n in enumerate(nodes):
    for c in n.get("children", []):
        parent_of[c] = i

head = {name: np.array(h, float) for name, par, h in data["bones"]}
par = {name: p for name, p, h in data["bones"]}
skin = g.json["skins"][0]
added, moved = [], []
for name, p, h in data["bones"]:
    if name not in idx:
        nodes.append({"name": name})
        idx[name] = len(nodes) - 1
        skin["joints"].append(idx[name])
        added.append(name)
    i = idx[name]
    # Reparent if the Blender hierarchy differs (fingers now hang off their …Meta bone).
    if p is not None:
        pi = idx[p] if p in idx else None
        old = parent_of.get(i)
        if pi is None:
            continue
        if old != pi:
            if old is not None:
                nodes[old]["children"] = [c for c in nodes[old].get("children", []) if c != i]
            nodes[pi].setdefault("children", []).append(i)
            parent_of[i] = pi
    # Only the hand / finger pivots are taken from Blender; the rest of the skeleton is unchanged.
    if "Hand" in name:
        t = head[name] - (head[p] if p else 0)
        old_t = np.array(nodes[i].get("translation", [0, 0, 0]))
        if np.linalg.norm(old_t - t) > 1e-5:
            moved.append(name)
        nodes[i]["translation"] = [float(x) for x in t]
    for k in ("rotation", "scale", "matrix"):
        nodes[i].pop(k, None)

# The new bones must be added after their parents so the second pass above found them: re-run parenting for adds.
for name in added:
    i, p = idx[name], par[name]
    pi = idx[p]
    if parent_of.get(i) != pi:
        nodes[pi].setdefault("children", []).append(i)
        parent_of[i] = pi
    nodes[i]["translation"] = [float(x) for x in head[name] - head[p]]
for name, p, h in data["bones"]:
    if p and "Hand" in name and parent_of.get(idx[name]) != idx[p]:
        old = parent_of.get(idx[name])
        if old is not None:
            nodes[old]["children"] = [c for c in nodes[old]["children"] if c != idx[name]]
        nodes[idx[p]].setdefault("children", []).append(idx[name])
        parent_of[idx[name]] = idx[p]

# World rest positions (identity rotations: sum of translations), IBMs = translate(-world).
def world(i):
    t = np.array(nodes[i].get("translation", [0, 0, 0]), float)
    p = parent_of.get(i)
    return t + (world(p) if p is not None and p in [*skin["joints"]] else 0)
joint_names = [nodes[j]["name"] for j in skin["joints"]]
W = {n: world(idx[n]) for n in joint_names}
ibm = np.stack([np.eye(4) for _ in joint_names])
for k, n in enumerate(joint_names):
    ibm[k][:3, 3] = -W[n]
skin["inverseBindMatrices"] = g.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")
jindex = {n: k for k, n in enumerate(joint_names)}

# Rebind the hand / forearm skin to the Blender weights, matching vertices by position.
report = {}
for mesh_name in ("Body_hands", "Body_forearms"):
    src = data[mesh_name]
    SP = np.array(src["P"])
    mi = nodes[idx[mesh_name]]["mesh"]
    for pr in g.json["meshes"][mi]["primitives"]:
        P = g.acc(pr["attributes"]["POSITION"])
        d = np.linalg.norm(P[:, None, :] - SP[None, :, :], axis=2)
        near = d.argmin(1)
        J = np.zeros((len(P), 4), np.uint16)
        Wt = np.zeros((len(P), 4), np.float32)
        for vi, si in enumerate(near):
            for k, (bn, w) in enumerate(zip(src["J"][si], src["W"][si])):
                J[vi, k] = jindex[bn]
                Wt[vi, k] = w
        Wt /= Wt.sum(1, keepdims=True)
        pr["attributes"]["JOINTS_0"] = g.add_acc(J, "VEC4", ct=5123)
        pr["attributes"]["WEIGHTS_0"] = g.add_acc(Wt, "VEC4")
        report[mesh_name] = {"verts": len(P), "max_match_dist": float(d[np.arange(len(P)), near].max())}

md = g.json["scenes"][0].get("extras", {}).get("sdAvatar")
if md and "joints" in md:
    for n in joint_names:
        md["joints"][n] = [round(float(x), 4) for x in W[n]]
g.save(ASSET)
print(json.dumps({"added": added, "moved": moved, "joints": len(joint_names), "rebind": report}, indent=1))
