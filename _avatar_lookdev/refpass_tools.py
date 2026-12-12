import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def bump(x, c, r):
    """smooth compact bump: 1 at c, 0 at |x-c|>=r"""
    t = np.clip(1.0 - ((x - c) / r) ** 2, 0.0, 1.0)
    return t * t


def ellip(P, c, r):
    """compact ellipsoidal falloff, c,r are 3-vectors (use |x| for symmetric ops)"""
    d = ((P - np.asarray(c)) / np.asarray(r)) ** 2
    t = np.clip(1.0 - d.sum(1), 0.0, 1.0)
    return t * t


class Sculpt:
    def __init__(self, name):
        self.o = bpy.data.objects[name]
        me = self.me = self.o.data
        self.n = len(me.vertices)
        self.has_keys = me.shape_keys is not None
        self.P0 = self._get_basis()
        self.P = self.P0.copy()
        e = np.zeros(len(me.edges) * 2, dtype=np.int64)
        me.edges.foreach_get("vertices", e)
        self.E = e.reshape(-1, 2)
        self.deg = np.bincount(self.E.ravel(), minlength=self.n).astype(float)
        self.deg[self.deg == 0] = 1
        # faces (quads/tris generic)
        self.loops_v = np.zeros(len(me.loops), dtype=np.int64)
        me.loops.foreach_get("vertex_index", self.loops_v)
        self.fstart = np.zeros(len(me.polygons), dtype=np.int64)
        me.polygons.foreach_get("loop_start", self.fstart)
        self.ftot = np.zeros(len(me.polygons), dtype=np.int64)
        me.polygons.foreach_get("loop_total", self.ftot)
        bm = bmesh.new(); bm.from_mesh(me)
        self.boundary = np.zeros(self.n, bool)
        for ed in bm.edges:
            if ed.is_boundary:
                for v in ed.verts:
                    self.boundary[v.index] = True
        bm.free()

    # ---------- io
    def _get_basis(self):
        a = np.zeros(self.n * 3)
        if self.has_keys:
            self.me.shape_keys.key_blocks[0].data.foreach_get("co", a)
        else:
            self.me.vertices.foreach_get("co", a)
        return a.reshape(-1, 3)

    def commit(self):
        d = (self.P - self.P0)
        if self.has_keys:
            for kb in self.me.shape_keys.key_blocks:
                a = np.zeros(self.n * 3); kb.data.foreach_get("co", a)
                a = a.reshape(-1, 3) + d
                kb.data.foreach_set("co", a.ravel())
        self.me.vertices.foreach_set("co", self.P.ravel())
        self.me.update()
        self.P0 = self.P.copy()

    # ---------- geometry
    def nbr_avg(self, P=None):
        P = self.P if P is None else P
        S = np.zeros_like(P)
        np.add.at(S, self.E[:, 0], P[self.E[:, 1]])
        np.add.at(S, self.E[:, 1], P[self.E[:, 0]])
        return S / self.deg[:, None]

    def normals(self, P=None):
        P = self.P if P is None else P
        N = np.zeros_like(P)
        lv = self.loops_v
        # use first three loop verts per poly (fine for planar-ish quads) + diagonal for quads
        for k in range(4):
            pass
        a = P[lv[self.fstart]]
        b = P[lv[self.fstart + 1]]
        c = P[lv[self.fstart + 2]]
        quad = self.ftot >= 4
        d = c.copy()
        d[quad] = P[lv[self.fstart[quad] + 3]]
        fn = np.cross(c - a, d - b) * 0.5
        fn[~quad] = np.cross(b - a, c - a)[~quad]
        for k in range(4):
            m = self.ftot > k
            np.add.at(N, lv[self.fstart[m] + k], fn[m])
        L = np.linalg.norm(N, axis=1); L[L == 0] = 1
        return N / L[:, None]

    def smooth(self, w, iters=10, lam=0.5, mu=-0.53, keep_boundary=True):
        w = np.asarray(w, float).copy()
        if keep_boundary:
            w[self.boundary] = 0
        w = w[:, None]
        for _ in range(iters):
            A = self.nbr_avg(); self.P += w * lam * (A - self.P)
            if mu:
                A = self.nbr_avg(); self.P += w * mu * (A - self.P)

    def smooth_normal_only(self, w, iters=10, lam=0.5):
        """laplacian smoothing projected on normal (removes bumps without sliding/shrinking tangentially much)"""
        w = np.asarray(w, float).copy(); w[self.boundary] = 0; w = w[:, None]
        for _ in range(iters):
            N = self.normals(); A = self.nbr_avg(); d = A - self.P
            dn = (d * N).sum(1)[:, None] * N
            self.P += w * lam * dn

    def relax_tangent(self, w, iters=5, lam=0.5):
        """even out spacing without changing shape (tangential only)"""
        w = np.asarray(w, float).copy(); w[self.boundary] = 0; w = w[:, None]
        for _ in range(iters):
            N = self.normals(); A = self.nbr_avg(); d = A - self.P
            dt = d - (d * N).sum(1)[:, None] * N
            self.P += w * lam * dt

    def symmetrize(self, w=None, iters=2, f=0.5):
        """make surface mirror-symmetric in X without matching topology"""
        for _ in range(iters):
            verts = [Vector(p) for p in self.P]
            polys = [list(self.loops_v[s:s + t]) for s, t in zip(self.fstart, self.ftot)]
            bvh = BVHTree.FromPolygons(verts, polys)
            N = self.normals()
            D = np.zeros_like(self.P)
            for i, p in enumerate(self.P):
                if w is not None and w[i] <= 0:
                    continue
                hit = bvh.find_nearest(Vector((-p[0], p[1], p[2])))
                if hit[0] is None:
                    continue
                q = np.array((-hit[0][0], hit[0][1], hit[0][2]))
                D[i] = q - p
            ww = f if w is None else f * np.asarray(w)[:, None]
            # move along normal only (avoid tangential drift) + small tangential
            dn = (D * N).sum(1)[:, None] * N
            self.P += ww * dn
            # x of midline verts -> 0
        mid = np.abs(self.P[:, 0]) < 0.0006
        self.P[mid, 0] *= 0.0

    def sym_error(self):
        verts = [Vector(p) for p in self.P]
        polys = [list(self.loops_v[s:s + t]) for s, t in zip(self.fstart, self.ftot)]
        bvh = BVHTree.FromPolygons(verts, polys)
        d = []
        for p in self.P[::5]:
            hit = bvh.find_nearest(Vector((-p[0], p[1], p[2])))
            d.append(hit[3])
        d = np.array(d) * 1000
        return dict(median_mm=round(float(np.median(d)), 3), p95_mm=round(float(np.percentile(d, 95)), 3), max_mm=round(float(d.max()), 3))

    def grab(self, center, radius, offset, sym=True):
        """symmetric grab brush; center/offset given for +x side"""
        c = np.asarray(center, float); r = np.asarray(radius, float); off = np.asarray(offset, float)
        Q = self.P.copy()
        if sym:
            Q[:, 0] = np.abs(Q[:, 0])
        w = ellip(Q, c, r)
        sx = np.where(self.P[:, 0] < 0, -1.0, 1.0) if sym else np.ones(self.n)
        D = np.tile(off, (self.n, 1)) * w[:, None]
        D[:, 0] *= sx
        if sym and abs(c[0]) < 1e-9:
            # centered brush: x offset must be antisymmetric -> already via sx
            pass
        self.P += D
        return w

    def inflate(self, w, amount):
        N = self.normals()
        self.P += N * (np.asarray(w)[:, None] * amount)

    def stats(self):
        N = self.normals()
        # edge length stats
        el = np.linalg.norm(self.P[self.E[:, 0]] - self.P[self.E[:, 1]], axis=1) * 1000
        return dict(edge_mm_p1=round(float(np.percentile(el, 1)), 3), edge_mm_med=round(float(np.median(el)), 3), edge_mm_p99=round(float(np.percentile(el, 99)), 3))

    def flipped_faces(self, Pref):
        """count faces whose normal flipped vs reference positions"""
        def fn(P):
            lv = self.loops_v
            a = P[lv[self.fstart]]; b = P[lv[self.fstart + 1]]; c = P[lv[self.fstart + 2]]
            return np.cross(b - a, c - a)
        n0 = fn(Pref); n1 = fn(self.P)
        return int(((n0 * n1).sum(1) < 0).sum())


def front_profile(P, xw=0.003, z0=0.64, z1=0.945, dz=0.004):
    mid = P[np.abs(P[:, 0]) < xw]
    out = []
    for z in np.arange(z0, z1, dz):
        s = mid[np.abs(mid[:, 2] - z) < dz / 2]
        if len(s):
            out.append((round(float(z), 3), round(float(s[:, 1].min()), 4), round(float(s[:, 1].max()), 4)))
    return out


def eval_world(name):
    o = bpy.data.objects[name]
    dg = bpy.context.evaluated_depsgraph_get()
    oe = o.evaluated_get(dg); m = oe.to_mesh()
    v = np.zeros(len(m.vertices) * 3); m.vertices.foreach_get("co", v); v = v.reshape(-1, 3)
    oe.to_mesh_clear()
    M = np.array(o.matrix_world)
    return v @ M[:3, :3].T + M[:3, 3]
