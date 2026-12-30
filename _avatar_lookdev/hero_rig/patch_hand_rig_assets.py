"""After patch_hand_rig.py: move the hand / finger bones of every other hero asset (garments, hair, beards,
tattoos) to the base's new pivots so they keep matching the rig. Each skin's inverse bind matrix for a moved
joint is shifted by the same amount, so every asset's rest pose is unchanged. Originals go to out/pre_hand_rig_assets/."""
import os, sys, glob, json, shutil
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gltfio import GLB

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.abspath(os.path.join(HERE, "..", "..", "artifacts", "mobile", "assets", "avatar"))
BACK = os.path.join(HERE, "out", "pre_hand_rig_assets")
os.makedirs(BACK, exist_ok=True)
J = {k: np.array(v, float) for k, v in GLB(os.path.join(ASSETS, "superhero_male.glb")).json["scenes"][0]["extras"]["sdAvatar"]["joints"].items()}
FINGER = lambda n: "Hand" in n and n not in ("LeftHand", "RightHand")
report = {}
for f in sorted(glob.glob(os.path.join(ASSETS, "*.glb"))):
    if os.path.basename(f) == "superhero_male.glb":
        continue
    g = GLB(f)
    md = (g.json.get("scenes") or [{}])[0].get("extras", {}).get("sdAvatar", {})
    if md.get("rig") != "sd_rig_hero":
        continue
    nodes = g.json["nodes"]
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    def world(i):
        w = np.zeros(3)
        while i is not None and nodes[i].get("name") in J:
            w += np.array(nodes[i].get("translation", [0, 0, 0]), float)
            i = parent.get(i)
        return w
    shift = {}
    for i, n in enumerate(nodes):
        name = n.get("name", "")
        if FINGER(name) and name in J:
            old = world(i)
            if np.linalg.norm(old - J[name]) > 1e-5:
                p = parent.get(i)
                pw = world(p) if p is not None else np.zeros(3)
                n["translation"] = [float(x) for x in J[name] - pw]
                shift[i] = old - J[name]
    if not shift:
        continue
    for sk in g.json.get("skins", []):
        if "inverseBindMatrices" not in sk:
            continue
        ibm = g.acc(sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        for k, j in enumerate(sk["joints"]):
            if j in shift:
                T = np.eye(4); T[:3, 3] = shift[j]
                ibm[k] = T @ ibm[k]
        sk["inverseBindMatrices"] = g.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")
    shutil.copy(f, os.path.join(BACK, os.path.basename(f)))
    g.save(f)
    report[os.path.basename(f)] = len(shift)
print(json.dumps(report))
