"""Stage 2: fits the five sockets (position + per-axis scale) so every rigid wearable keeps the clearance it had
off the legacy body, now off the hero body. Writes out/sockets.json. Runs inside Blender (BVH)."""
import os, sys, json, glob, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else "."
sys.path.insert(0, HERE)
import importlib, gltfio, retarget, common
for m in (gltfio, retarget, common): importlib.reload(m)
from gltfio import GLB
from retarget import skinned_meshes, joints_of
from common import *

old = GLB(OLD_BASE)
Wold = old.world()
old_sock = {n["name"][7:]: Wold[i][:3, 3].copy() for i, n in enumerate(old.json["nodes"]) if n.get("name", "").startswith("Socket_")}
Jold = joints_of(old)
J = hero_joints()
ob = skinned_meshes(old, lambda n: n.startswith("Body_") or n == "Head_oval")
oP, oF, off = [], [], 0
for m in ob:
    oP.append(m["pos"]); oF.append(m["idx"] + off); off += len(m["pos"])
sdf_old = SDF(np.concatenate(oP), np.concatenate(oF))
hb = hero_body()
_eyes = [m for m in skinned_meshes(GLB(HERO_BASE), lambda n: n == "Eyes")][0]
sdf_hero = SDF(np.concatenate([hb["P"], _eyes["pos"]]), np.concatenate([hb["F"], _eyes["idx"] + len(hb["P"])]))  # eyeballs close the sockets

def euler_deg(r):
    x, y, z = [math.radians(a) for a in r]
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz

def item_local(path):
    g = GLB(path); md = common.meta(g); spec = md.get("attach") or {}
    sock = spec.get("socket")
    if not sock: return None, None
    W = g.world(); si = g.node_index("Socket_" + sock)
    if si is None: return None, None
    par = g.parents(); pts = []
    for ni, n in enumerate(g.json["nodes"]):
        if "mesh" not in n: continue
        a = ni; inside = False
        while a in par:
            a = par[a]
            if a == si: inside = True; break
        if not inside: continue
        for pr in g.json["meshes"][n["mesh"]]["primitives"]:
            p = g.acc(pr["attributes"]["POSITION"])
            pts.append(p @ W[ni][:3, :3].T + W[ni][:3, 3] - W[si][:3, 3])
    P = np.concatenate(pts)
    s = spec.get("scale", 1); s = np.array([s, s, s] if isinstance(s, (int, float)) else s, float)
    P = (P * s) @ euler_deg(spec.get("rotation", [0, 0, 0])).T + np.array(spec.get("position", [0, 0, 0]))
    return sock, P

groups = {}
for f in sorted(glob.glob(os.path.join(SRC_ASSETS, "*.glb"))):
    k = os.path.basename(f)[:-4]
    if k.startswith(("hair_", "beard_", "sd_base", "superhero")): continue
    sock, P = item_local(f)
    if sock is None: continue
    groups.setdefault(sock, {})[k] = P

rng = np.random.default_rng(7)
def sample(P, n):
    return P if len(P) <= n else P[rng.choice(len(P), n, replace=False)]

def fit_socket(sock, items, bone):
    Pl = np.concatenate([sample(P, 900) for P in items.values()])
    h_old, _, _, _ = sdf_old.query(old_sock[sock] + Pl)
    near = h_old < 0.025
    base0 = old_sock[sock] + (J[bone] - Jold[bone])
    axis = None
    if sock.startswith("Wrist"):
        hand = bone.replace("ForeArm", "Hand")
        base0 = J[bone] + 0.9 * (J[hand] - J[bone])
        Pl = Pl + (old_sock[sock] - (Jold[bone] + 0.9 * (Jold[hand] - Jold[bone])))
        axis = (J[hand] - J[bone]) / np.linalg.norm(J[hand] - J[bone])
    wrist = sock.startswith("Wrist")
    ANISO = {"Neck": 0.004, "Face": 0.0015, "HeadTop": 0.0006}.get(sock, 0.0006)
    face = sock == "Face"
    if face:
        # lenses on the eyes: the socket keeps its height relative to the eye centres (old 1.638, hero 1.6673)
        base0 = np.array([0.0, 1.6673, old_sock[sock][2] + (J[bone][2] - Jold[bone][2])])
    def unpack(x):
        if wrist: return np.array([x[0], x[1], x[2]]), np.array([x[3], x[4], x[5]])
        if face: return np.array([0.0, (old_sock[sock][1] - 1.638) * x[2], x[0]]), np.array([x[1], x[2], x[3]])
        return np.array([0.0, x[0], x[1]]), np.array([x[2], x[3], x[4]])
    def cost(x):
        t, s = unpack(x)
        if np.any(s < 0.3): return 1e3
        pos = base0 + t + Pl * s
        h, _, _, _ = sdf_hero.query(pos, 0.3)
        h = np.where(np.isfinite(h), h, 0.3)
        c = np.mean((h[near] - h_old[near]) ** 2) + 400 * np.mean(np.clip(0.0015 - h, 0, None) ** 2)
        ls = np.log(s)
        if face: c += 2e-3 * (s[0] - 0.866) ** 2
        if axis is not None: c += 0.3 * float(np.dot(t, axis)) ** 2
        return c + ANISO * 0.025 * np.sum((ls - ls.mean()) ** 2) + 2e-5 * np.sum((s - 1) ** 2)
    if face:
        # Landmarks, not clearance alone: lenses level with the eyes, the bridge resting on the nose
        # (legacy: socket 3.5 mm behind the bridge surface; hero bridge 0.1189 vs 0.1245), arms back to the ears.
        best = None
        for sx in (0.80, 0.82, 0.84, 0.86):
            for ty in (0.0, 0.002, 0.004, 0.006):
                for z in np.arange(0.112, 0.136, 0.001):
                    sz = (z - 0.016) / 0.125
                    sc = np.array([sx, sx, sz])
                    pos = np.array([0.0, 1.6673 + 0.002 * sx + ty, z])
                    h, _, _, _ = sdf_hero.query(pos + Pl * sc, 0.3)
                    cx = np.abs(Pl[:, 0] * sx) < 0.012
                    ear = (pos[2] + Pl[:, 2] * sz) < 0.045  # arm tips over the ears (legacy: up to 11 mm in)
                    rest = ~cx & ~ear
                    ok = np.min(h[rest]) > -0.0005 and np.min(h[cx]) > -0.003 and np.min(h[ear]) > -0.011
                    if ok:
                        key = (z + 0.5 * ty, sx)
                        if best is None or key < best[0]:
                            best = (key, pos, sc)
                        break
        _, pos, s = best
        stats = {}
        for k, P in items.items():
            h, _, _, _ = sdf_hero.query(pos + sample(P, 1500) * s, 0.3)
            stats[k] = {"minH": round(float(np.min(h)), 4), "inside": round(float(np.mean(h < 0)), 4)}
        return {"bone": bone, "position": [round(float(v), 5) for v in pos], "scale": [round(float(v), 4) for v in s], "cost": 0.0, "items": stats}
    x0 = [0, 0, 0, 1.0, 1.0, 1.0] if wrist else ([0, 0.85, 0.85, 0.85] if face else [0, 0, 1.0, 1.0, 1.0])
    step = [0.01, 0.01, 0.01, 0.06, 0.06, 0.06] if wrist else ([0.01, 0.06, 0.06, 0.06] if face else [0.01, 0.01, 0.06, 0.06, 0.06])
    x, c = nelder_mead(cost, x0, step, iters=400)
    x, c = nelder_mead(cost, x, [v / 3 for v in step], iters=300)
    t, s = unpack(x)
    pos = base0 + t
    if axis is not None: pos = pos + (old_sock[sock] - (Jold[bone] + 0.9 * (Jold[hand] - Jold[bone]))) * s
    stats = {}
    for k, P in items.items():
        h, _, _, _ = sdf_hero.query(pos + sample(P, 1500) * s, 0.3)
        ho, _, _, _ = sdf_old.query(old_sock[sock] + sample(P, 1500), 0.3)
        stats[k] = {"minH": round(float(np.min(h)), 4), "inside": round(float(np.mean(h < 0)), 4), "oldMinH": round(float(np.min(ho)), 4), "oldInside": round(float(np.mean(ho < 0)), 4)}
    return {"bone": bone, "position": [round(float(v), 5) for v in pos], "scale": [round(float(v), 4) for v in s], "cost": float(c), "items": stats}

BONE = {"HeadTop": "Head", "Face": "Head", "Neck": "Spine2", "Wrist_L": "LeftForeArm", "Wrist_R": "RightForeArm"}
res = {}
for sock in ("HeadTop", "Face", "Neck", "Wrist_L", "Wrist_R"):
    if sock in groups:
        res[sock] = fit_socket(sock, groups[sock], BONE[sock])
if "Wrist_R" not in res:
    wl = res["Wrist_L"]
    res["Wrist_R"] = {"bone": "RightForeArm", "position": [-wl["position"][0], wl["position"][1], wl["position"][2]], "scale": wl["scale"], "items": {}, "mirrorOf": "Wrist_L"}
json.dump(res, open(os.path.join(OUT, "sockets.json"), "w"), indent=1)
result = {k: {kk: v[kk] for kk in ("position", "scale")} | {"worst": sorted(v["items"].items(), key=lambda kv: kv[1]["minH"])[:4]} for k, v in res.items()}
