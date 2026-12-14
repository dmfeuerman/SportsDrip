"""Stage 4: skinned garments -> hero skeleton and body.
Per vertex: (1) linear-blend retarget through per-bone segment maps (legacy joints -> hero joints),
(2) keep the vertex's clearance off the body: legacy signed distance h0 is re-imposed off the hero body
(per limb/torso part, so sleeves never snap to the torso), blended out for loose cloth far from the body,
(3) displacement smoothed over the garment surface, (4) final push-out, (5) `hides` re-measured on the hero.
Runs inside Blender (BVH). Usage: GARMENTS = [...] in globals, else every skinned garment."""
import os, sys, json, glob
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else "."
sys.path.insert(0, HERE)
import importlib, gltfio, retarget, common
for m in (gltfio, retarget, common): importlib.reload(m)
from gltfio import GLB
from retarget import NAMES, PARENT, bone_mats, lbs, joints_of, skinned_meshes, rot_between
from common import *
from mathutils import Vector
from mathutils.bvhtree import BVHTree

REGIONS = ["neck", "shoulders", "chest", "abdomen", "waist", "hips", "upperArms", "elbows", "forearms", "hands", "thighs", "knees", "shins", "ankles", "feet"]
GROUP = {}
for n in NAMES:
    side = "L" if n.startswith("Left") else ("R" if n.startswith("Right") else "")
    if any(k in n for k in ("Arm", "Hand")): GROUP[n] = "arm" + side
    elif any(k in n for k in ("UpLeg", "Leg", "Foot", "ToeBase")): GROUP[n] = "leg" + side
    else: GROUP[n] = "torso"
GROUPS = ["torso", "armL", "armR", "legL", "legR"]

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def dominant(joints, weights, names):
    k = np.argmax(weights, 1)
    return np.array([GROUP[names[joints[i, k[i]]]] for i in range(len(k))])

def group_sdfs(P, F, tri_group):
    out = {}
    for gname in GROUPS:
        sel = F[tri_group == gname]
        out[gname] = SDF(P, sel) if len(sel) else None
    return out

# ---- legacy body ----
old = GLB(OLD_BASE)
Jold = joints_of(old)
J = hero_joints()
M = bone_mats(Jold, J)
ob = skinned_meshes(old, lambda n: n.startswith("Body_") or n == "Head_oval")
oP, oF, oG, off = [], [], [], 0
for m in ob:
    w = m["weights"]; d = dominant(m["joints"], w, m["jnames"])
    oP.append(m["pos"]); oF.append(m["idx"] + off)
    tg = np.array([d[t[0]] if (d[t[0]] == d[t[1]] or d[t[0]] == d[t[2]]) else d[t[1]] for t in m["idx"]])
    oG.append(tg); off += len(m["pos"])
oP, oF, oG = np.concatenate(oP), np.concatenate(oF), np.concatenate(oG)
old_all = SDF(oP, oF); old_g = group_sdfs(oP, oF, oG)

# ---- hero body ----
hb = hero_body()
hP, hF, hVN = hb["P"], hb["F"], hb["VN"]
hdom = np.array([GROUP[NAMES[hb["WJ"][i, np.argmax(hb["WW"][i])]]] for i in range(len(hP))])
hG = np.array([hdom[t[0]] for t in hF])
hero_all = SDF(hP, hF); hero_g = group_sdfs(hP, hF, hG)
vreg = np.empty(len(hP), dtype=object)
for t, r in zip(hF, hb["R"]):
    for v in t: vreg[v] = r

LAYER_MIN = {"top": 0.007, "outerwear": 0.012, "bottom": 0.005, "shoes": 0.004}

def proj(full, tgroup, groups, pts, vgroup):
    """Closest body point, preferring the vertex's own part when it is nearly as close (armpits, inner thighs)."""
    d, q, n, f = full.query(pts, 0.5)
    fg = np.where(f >= 0, tgroup[np.maximum(f, 0)], "")
    for gname in GROUPS:
        sel = np.where((vgroup == gname) & (fg != gname) & np.isfinite(d))[0]
        if not len(sel) or groups[gname] is None: continue
        dg, qg, ng, _ = groups[gname].query(pts[sel], 0.5)
        use = np.isfinite(dg) & (np.abs(dg) < np.abs(d[sel]) + 0.02)
        i = sel[use]
        d[i], q[i], n[i] = dg[use], qg[use], ng[use]
    return d, q, n

def refit(path):
    g = GLB(path); md = meta(g)
    prims = skinned_meshes(g)
    allP0 = []
    res = []
    for m in prims:
        w = m["weights"] / np.maximum(m["weights"].sum(1, keepdims=True), 1e-9)
        P0 = m["pos"]
        P1, L = lbs(P0, m["joints"], w, m["jnames"], M)
        grp = dominant(m["joints"], w, m["jnames"])
        lmin = LAYER_MIN.get(md.get("slot"), 0.004)
        d0, _, _ = proj(old_all, oG, old_g, P0, grp)
        d1, q1, n1 = proj(hero_all, hG, hero_g, P1, grp)
        ok = np.isfinite(d0) & np.isfinite(d1)
        ht = np.maximum(d0, lmin)
        a = (1 - smooth(0.045, 0.10, d0)) * ok
        tgt = q1 + n1 * ht[:, None]
        disp = np.where(ok[:, None], tgt - P1, 0) * a[:, None]
        h0 = np.where(ok, d0, 1)
        res.append(dict(m=m, P0=P0, P1=P1, L=L, disp=disp, h0=h0, w=w))
    # smooth displacement over the welded garment surface (all pieces together)
    allP = np.concatenate([r["P0"] for r in res]); allD = np.concatenate([r["disp"] for r in res])
    key = np.round(allP / 2e-4).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True); weld = weld.ravel()
    nW = weld.max() + 1
    edges = []
    off = 0
    for r in res:
        I = r["m"]["idx"] + off; off += len(r["P0"])
        for a, b in ((0, 1), (1, 2), (2, 0)):
            edges.append(np.stack([weld[I[:, a]], weld[I[:, b]]], 1))
    E = np.unique(np.sort(np.concatenate(edges), 1), axis=0)
    Dw = np.zeros((nW, 3)); cnt = np.zeros(nW)
    np.add.at(Dw, weld, allD); np.add.at(cnt, weld, 1); Dw /= cnt[:, None]
    deg = np.bincount(E.ravel(), minlength=nW).astype(float)
    for _ in range(12):
        acc = np.zeros_like(Dw)
        np.add.at(acc, E[:, 0], Dw[E[:, 1]]); np.add.at(acc, E[:, 1], Dw[E[:, 0]])
        avg = np.where(deg[:, None] > 0, acc / np.maximum(deg, 1)[:, None], Dw)
        Dw = 0.5 * Dw + 0.5 * avg
    allD = Dw[weld]
    off = 0
    out = []
    for r in res:
        n = len(r["P0"]); P2 = r["P1"] + allD[off:off + n]; off += n
        # final push-out: never closer than the layer minimum to the hero body
        grp = dominant(r["m"]["joints"], r["w"], r["m"]["jnames"])
        lmin = LAYER_MIN.get(md.get("slot"), 0.004)
        for _ in range(2):
            d, q, nn = proj(hero_all, hG, hero_g, P2, grp)
            fix = np.isfinite(d) & (d < lmin) & (d > -0.05)
            P2[fix] += nn[fix] * (lmin - d[fix])[:, None]
        r["P2"] = P2; out.append(r)
    return g, md, out

def geo_normals(P, I):
    N = np.zeros_like(P)
    fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for k in range(3): np.add.at(N, I[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)

def hides_for(out):
    PP = np.concatenate([r["P2"] for r in out]); off = 0; FF = []
    for r in out: FF.append(r["m"]["idx"] + off); off += len(r["P2"])
    bvh = BVHTree.FromPolygons([Vector(p) for p in PP], [tuple(int(i) for i in f) for f in np.concatenate(FF)])
    cov = np.zeros(len(hP), bool)
    for i, (p, n) in enumerate(zip(hP, hVN)):
        if bvh.ray_cast(Vector(p + n * 1e-4), Vector(n), 0.09)[0] is not None: cov[i] = True
    unc = hP[~cov]
    from mathutils.kdtree import KDTree
    kd = KDTree(len(unc))
    for i, p in enumerate(unc): kd.insert(Vector(p), i)
    kd.balance()
    hides, detail = [], {}
    for r in REGIONS:
        vs = np.where(vreg == r)[0]
        c = cov[vs].mean()
        near = np.mean([kd.find(Vector(hP[v]))[2] < 0.015 for v in vs]) if len(unc) else 0.0
        detail[r] = (round(float(c), 4), round(float(near), 4))
        if c >= 0.995 and near <= 0.12: hides.append(r)
    return hides, detail

def write(g, md, out, hides, dst):
    nodes = g.json["nodes"]
    for i, n in enumerate(nodes):
        nm = n.get("name")
        if nm in PARENT and nm in J:
            for k in ("rotation", "scale", "matrix"): n.pop(k, None)
            par = PARENT[nm]
            n["translation"] = [float(x) for x in (J[nm] - (J[par] if par else 0))]
    for sk in g.json["skins"]:
        names = [nodes[j]["name"] for j in sk["joints"]]
        ibm = np.stack([np.eye(4)] * len(names))
        for k, nm in enumerate(names): ibm[k][:3, 3] = -J[nm]
        sk["inverseBindMatrices"] = g.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")
    for r in out:
        m = r["m"]; pr = g.json["meshes"][nodes[m["node"]]["mesh"]]["primitives"][m["prim"]]
        I = m["idx"]
        G0, G2 = geo_normals(r["P0"], I), geo_normals(r["P2"], I)
        N0 = m["nrm"] if m["nrm"] is not None else G0
        N2 = np.array([rot_between(a, b) @ n if np.dot(a, a) > 0.5 and np.dot(b, b) > 0.5 else n for a, b, n in zip(G0, G2, N0)])
        N2 /= np.linalg.norm(N2, axis=1, keepdims=True) + 1e-12
        pr["attributes"]["POSITION"] = g.add_acc(r["P2"].astype(np.float32), "VEC3", target=34962, minmax=True)
        pr["attributes"]["NORMAL"] = g.add_acc(N2.astype(np.float32), "VEC3", target=34962)
        names = list(m["morphs"].keys())
        for k, t in enumerate(pr.get("targets", [])):
            if "POSITION" in t:
                dlt = np.einsum("nij,nj->ni", r["L"], m["morphs"][names[k]])
                t["POSITION"] = g.add_acc(dlt.astype(np.float32), "VEC3", target=34962, minmax=True)
            t.pop("NORMAL", None)
    md = dict(md); md["rig"] = "sd_rig_hero"; md["hides"] = hides
    g.json["scenes"][0].setdefault("extras", {})["sdAvatar"] = md
    return g.save(dst)

names = globals().get("GARMENTS") or sorted(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(SRC_ASSETS, "*.glb"))
                                         if os.path.basename(f).startswith(("top_", "outerwear_", "bottom_", "shoes_")))
report = {}
for k in names:
    g, md, out = refit(os.path.join(SRC_ASSETS, k + ".glb"))
    hides, detail = hides_for(out)
    size = write(g, md, out, hides, os.path.join(ASSETS, k + ".glb"))
    mv = np.concatenate([np.linalg.norm(r["P2"] - r["P1"], axis=1) for r in out])
    report[k] = {"hides": hides, "oldHides": md.get("hides"), "bytes": size, "dispMean": round(float(mv.mean()), 4), "dispMax": round(float(mv.max()), 4),
                 "coverage": {r: v for r, v in detail.items() if v[0] > 0.5}}
json.dump(report, open(os.path.join(OUT, "garments_report.json"), "w"), indent=1)
result = {k: {"hides": v["hides"], "old": v["oldHides"], "disp": [v["dispMean"], v["dispMax"]]} for k, v in report.items()}
