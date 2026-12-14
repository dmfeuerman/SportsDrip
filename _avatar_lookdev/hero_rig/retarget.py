"""Old sd_rig_v3 -> hero skeleton retarget helpers (glTF coords: +Y up, +Z forward, metres)."""
import numpy as np
from gltfio import GLB

HIER = [
    ("Hips", None), ("Spine", "Hips"), ("Spine1", "Spine"), ("Spine2", "Spine1"), ("Neck", "Spine2"), ("Head", "Neck"),
    ("LeftShoulder", "Spine2"), ("LeftArm", "LeftShoulder"), ("LeftForeArm", "LeftArm"), ("LeftHand", "LeftForeArm"),
    ("RightShoulder", "Spine2"), ("RightArm", "RightShoulder"), ("RightForeArm", "RightArm"), ("RightHand", "RightForeArm"),
    ("LeftUpLeg", "Hips"), ("LeftLeg", "LeftUpLeg"), ("LeftFoot", "LeftLeg"), ("LeftToeBase", "LeftFoot"),
    ("RightUpLeg", "Hips"), ("RightLeg", "RightUpLeg"), ("RightFoot", "RightLeg"), ("RightToeBase", "RightFoot"),
    ("LeftForeArmRoll", "LeftForeArm"), ("LeftHandThumb1", "LeftHand"), ("LeftHandIndex1", "LeftHand"), ("LeftHandRing1", "LeftHand"),
    ("RightForeArmRoll", "RightForeArm"), ("RightHandThumb1", "RightHand"), ("RightHandIndex1", "RightHand"), ("RightHandRing1", "RightHand"),
]
PARENT = dict(HIER)
NAMES = [n for n, _ in HIER]

# How each bone's region of a garment moves: along its segment to a child (scaled + rotated), or rigidly with another bone.
SEG = {"Spine": "Spine1", "Spine1": "Spine2", "Spine2": "Neck", "Neck": "Head"}
for s in ("Left", "Right"):
    SEG.update({f"{s}Shoulder": f"{s}Arm", f"{s}Arm": f"{s}ForeArm", f"{s}ForeArm": f"{s}Hand",
                f"{s}UpLeg": f"{s}Leg", f"{s}Leg": f"{s}Foot", f"{s}Foot": f"{s}ToeBase"})
SAME_AS = {}
for s in ("Left", "Right"):
    SAME_AS[f"{s}ForeArmRoll"] = f"{s}ForeArm"
    for f in ("Thumb1", "Index1", "Ring1"):
        SAME_AS[f"{s}Hand{f}"] = f"{s}Hand"


def _end(J, name):
    if name.endswith("Hand"):
        return (J[name + "Index1"] + J[name + "Ring1"]) / 2
    return J[SEG[name]]


def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = float(np.dot(a, b)); s = np.linalg.norm(v)
    if s < 1e-9:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * ((1 - c) / (s * s))


def bone_mats(Jold, Jnew):
    M = {}
    for n in NAMES:
        if n in SAME_AS:
            continue
        a, a2 = np.asarray(Jold[n], float), np.asarray(Jnew[n], float)
        T = np.eye(4)
        if n in SEG or n.endswith("Hand"):
            d, d2 = _end(Jold, n) - a, _end(Jnew, n) - a2
            R = rot_between(d, d2)
            u = d / np.linalg.norm(d)
            k = np.linalg.norm(d2) / np.linalg.norm(d)
            S = np.eye(3) + (k - 1) * np.outer(u, u)
            L = R @ S
            T[:3, :3] = L
            T[:3, 3] = a2 - L @ a
        else:
            T[:3, 3] = a2 - a
        M[n] = T
    for n, m in SAME_AS.items():
        M[n] = M[m]
    return M


def lbs(pos, joints, weights, names, M):
    """pos (N,3), joints (N,4) indices into names, weights (N,4) -> (pos', blended 3x3 linear part)."""
    N = len(pos)
    stack = np.stack([M[n] for n in names])  # (J,4,4)
    W = np.zeros((N, 4, 4))
    for k in range(joints.shape[1]):
        W += weights[:, k, None, None] * stack[joints[:, k].astype(int)]
    p = np.einsum("nij,nj->ni", W[:, :3, :3], pos) + W[:, :3, 3]
    return p, W[:, :3, :3]


def joints_of(g: GLB, names=NAMES):
    W = g.world()
    out = {}
    for i, n in enumerate(g.json["nodes"]):
        if n.get("name") in names:
            out[n["name"]] = W[i][:3, 3].copy()
    return out


def skinned_meshes(g: GLB, want=lambda name: True):
    """Rest-pose data of every skinned mesh node: list of dicts with pos, nrm, joints(names), weights, idx, morphs, uv..."""
    W = g.world()
    res = []
    for ni, node in enumerate(g.json["nodes"]):
        if "mesh" not in node or "skin" not in node or not want(node.get("name", "")):
            continue
        skin = g.json["skins"][node["skin"]]
        jn = [g.json["nodes"][j]["name"] for j in skin["joints"]]
        ibm = g.acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        D = W[skin["joints"][0]] @ ibm[0]
        mesh = g.json["meshes"][node["mesh"]]
        names = (mesh.get("extras") or {}).get("targetNames", [])
        for pi, pr in enumerate(mesh["primitives"]):
            at = pr["attributes"]
            pos = g.acc(at["POSITION"])
            P = pos @ D[:3, :3].T + D[:3, 3]
            nrm = None
            if "NORMAL" in at:
                Ninv = np.linalg.inv(D[:3, :3]).T
                nrm = g.acc(at["NORMAL"]) @ Ninv.T
                nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
            idx = g.acc(pr["indices"], raw=True).reshape(-1, 3).astype(np.int64) if "indices" in pr else np.arange(len(P)).reshape(-1, 3)
            morphs = {}
            for k, t in enumerate(pr.get("targets", [])):
                if "POSITION" in t:
                    morphs[names[k] if k < len(names) else f"m{k}"] = g.acc(t["POSITION"]) @ D[:3, :3].T
            res.append(dict(node=ni, name=node.get("name"), prim=pi, D=D, pos=P, nrm=nrm, idx=idx,
                            joints=g.acc(at["JOINTS_0"], raw=True).astype(np.int64), weights=g.acc(at["WEIGHTS_0"]),
                            jnames=jn, morphs=morphs))
    return res
