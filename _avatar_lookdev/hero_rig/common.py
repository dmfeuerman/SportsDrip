import os, json, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "out")
ASSETS = os.path.join(REPO, "artifacts", "mobile", "assets", "avatar")
SRC_ASSETS = os.path.join(REPO, "_avatar_lookdev", "pre_hero_assets")  # untouched originals
OLD_BASE = os.path.join(REPO, "_avatar_lookdev", "sd_base_v3.backup.glb")
HERO_BASE = os.path.join(ASSETS, "superhero_male.glb")


def hero_joints():
    return {k: np.array(v) for k, v in json.load(open(os.path.join(OUT, "hero_joints.json")))["joints"].items()}


def hero_body():
    d = np.load(os.path.join(OUT, "hero_body.npz"))
    return {k: d[k] for k in d.files}


def meta(g):
    return (g.json["scenes"][0].get("extras") or {}).get("sdAvatar", {})


class SDF:
    """Signed distance to a closed triangle mesh via Blender's BVH (outward normals)."""
    def __init__(self, P, F):
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
        self.P, self.F = P, F
        self.bvh = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in f) for f in F])
        self.V = Vector

    def query(self, pts, maxd=1.0):
        out_d = np.full(len(pts), np.inf); out_q = np.zeros((len(pts), 3)); out_n = np.zeros((len(pts), 3)); out_f = np.full(len(pts), -1)
        for i, p in enumerate(pts):
            loc, n, fi, d = self.bvh.find_nearest(self.V(p), maxd)
            if fi is None:
                continue
            q = np.array(loc); nn = np.array(n)
            s = 1.0 if np.dot(np.asarray(p) - q, nn) >= 0 else -1.0
            out_d[i] = s * d; out_q[i] = q; out_n[i] = nn; out_f[i] = fi
        return out_d, out_q, out_n, out_f

    def ray(self, origins, dirs, maxd=1.0):
        hits = np.full(len(origins), np.inf)
        for i, (o, d) in enumerate(zip(origins, dirs)):
            loc, n, fi, dist = self.bvh.ray_cast(self.V(o), self.V(d), maxd)
            if fi is not None:
                hits[i] = dist
        return hits


def nelder_mead(f, x0, step, iters=300, tol=1e-9):
    x0 = np.asarray(x0, float); n = len(x0)
    pts = [x0] + [x0 + np.eye(n)[i] * step[i] for i in range(n)]
    vals = [f(p) for p in pts]
    for _ in range(iters):
        order = np.argsort(vals); pts = [pts[i] for i in order]; vals = [vals[i] for i in order]
        if abs(vals[-1] - vals[0]) < tol:
            break
        c = np.mean(pts[:-1], axis=0)
        xr = c + (c - pts[-1]); fr = f(xr)
        if fr < vals[0]:
            xe = c + 2 * (c - pts[-1]); fe = f(xe)
            pts[-1], vals[-1] = (xe, fe) if fe < fr else (xr, fr)
        elif fr < vals[-2]:
            pts[-1], vals[-1] = xr, fr
        else:
            xc = c + 0.5 * (pts[-1] - c); fc = f(xc)
            if fc < vals[-1]:
                pts[-1], vals[-1] = xc, fc
            else:
                pts = [pts[0]] + [pts[0] + 0.5 * (p - pts[0]) for p in pts[1:]]
                vals = [vals[0]] + [f(p) for p in pts[1:]]
    i = int(np.argmin(vals))
    return pts[i], vals[i]
