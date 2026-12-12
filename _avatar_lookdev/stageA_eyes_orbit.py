import bpy, numpy as np, math, sys, importlib
from mathutils import Vector
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
log = {}

# ---------------------------------------------------------------- A1 eyeballs
def remap_eye_obj(name):
    o = bpy.data.objects[name]
    M = np.array(o.matrix_world); Mi = np.linalg.inv(M)
    for kb in o.data.shape_keys.key_blocks:
        n = len(kb.data)
        a = np.zeros(n * 3); kb.data.foreach_get("co", a); a = a.reshape(-1, 3)
        w = a @ M[:3, :3].T + M[:3, 3]
        sx = np.where(w[:, 0] >= 0, 1.0, -1.0)[:, None]
        c0 = np.tile(E.C_OLD, (n, 1)) * np.c_[sx, np.ones(n), np.ones(n)]
        c1 = np.tile(E.C_NEW, (n, 1)) * np.c_[sx, np.ones(n), np.ones(n)]
        w2 = c1 + E.K_EYE * (w - c0)
        a2 = w2 @ Mi[:3, :3].T + Mi[:3, 3]
        kb.data.foreach_set("co", a2.ravel())
    # sync mesh verts to basis
    b = np.zeros(len(o.data.vertices) * 3); o.data.shape_keys.key_blocks[0].data.foreach_get("co", b)
    o.data.vertices.foreach_set("co", b); o.data.update()

if not bpy.app.driver_namespace.get("eyes_remapped"):
    for nm in ("Eyes.002", "Iris.002", "Pupils.002"):
        remap_eye_obj(nm)
    bpy.app.driver_namespace["eyes_remapped"] = True
log["eyes_bb"] = [RT['eval_world']("Eyes.002").min(0).round(4).tolist(), RT['eval_world']("Eyes.002").max(0).round(4).tolist()]

# ---------------------------------------------------------------- A2 orbit remap on head
S = RT['Sculpt']("Head_oval.002")
P = S.P
n = S.n
nbr = [[] for _ in range(n)]
for a, b in S.E:
    nbr[a].append(b); nbr[b].append(a)


def eye_frame(P, side):
    C = E.C_NEW * np.array([side, 1, 1])
    d = P - C
    rho = np.linalg.norm(d, axis=1)
    u = d / rho[:, None]
    u = u * np.array([side, 1, 1])       # mirror into +x eye frame
    al, be = E.dir_to_angles(u)
    return C, rho, al, be


def cg(apply_A, b, x0, mask, iters=800, tol=1e-10):
    x = x0.copy(); r = b - apply_A(x); r[~mask] = 0
    p = r.copy(); rs = (r * r).sum(0)
    for _ in range(iters):
        Ap = apply_A(p); Ap[~mask] = 0
        al = rs / np.maximum((p * Ap).sum(0), 1e-30)
        x += p * al; r -= Ap * al
        rn = (r * r).sum(0)
        if np.all(rn < tol): break
        p = r + p * (rn / np.maximum(rs, 1e-30)); rs = rn
    return x


newP = P.copy()
for side in (1, -1):
    C, rho, al, be = eye_frame(P, side)
    sb, phi = E.s_param(al, be, E.BIG_D)
    fwd = (-(P[:, 1] - C[1])) / np.maximum(rho, 1e-9)
    ok = ((rho < 0.0285) | ((sb < 1.0) & (rho < 0.066) & (fwd > -0.6))) & (P[:, 0] * side > 0.0)
    # flood fill from vertex behind eye centre
    seed = int(np.argmin(np.linalg.norm(P - (C + np.array([0, 0.0185, 0])), axis=1)))
    reg = np.zeros(n, bool); stack = [seed]
    while stack:
        v = stack.pop()
        if reg[v] or not ok[v]: continue
        reg[v] = True
        stack.extend(nbr[v])
    # fill holes: complement components that don't reach the far skull are holes
    far = int(np.argmax(P[:, 2]))
    comp = np.full(n, -1); cid = 0
    for v0 in range(n):
        if reg[v0] or comp[v0] >= 0: continue
        st = [v0]; comp[v0] = cid
        while st:
            v = st.pop()
            for w in nbr[v]:
                if not reg[w] and comp[w] < 0:
                    comp[w] = cid; st.append(w)
        cid += 1
    keep = comp[far]
    holes = (~reg) & (comp != keep)
    reg |= holes
    log.setdefault("holes", {})[side] = int(holes.sum())
    # boundary = region verts with a neighbour outside
    bnd = np.zeros(n, bool)
    for a, b in S.E:
        if reg[a] != reg[b]:
            bnd[a if reg[a] else b] = True
    inner = reg & ~bnd
    # topology check: Euler characteristic of region faces
    lv = S.loops_v; fs = S.fstart; ft = S.ftot
    fin = np.array([reg[lv[s:s + t]].all() for s, t in zip(fs, ft)])
    Vn = reg.sum(); Fn = fin.sum()
    edges_in = reg[S.E[:, 0]] & reg[S.E[:, 1]]
    En = edges_in.sum()
    log[f"side{side}"] = dict(region=int(Vn), boundary=int(bnd.sum()), euler=int(Vn - En + Fn), seed=seed)

    # Tutte map of (alpha,beta) and rho with boundary fixed
    Ein = S.E[edges_in]
    deg = np.bincount(Ein.ravel(), minlength=n).astype(float)

    def apply_A(X):
        Y = X * deg[:, None]
        np.add.at(Y, Ein[:, 0], -X[Ein[:, 1]])
        np.add.at(Y, Ein[:, 1], -X[Ein[:, 0]])
        return Y

    X = np.zeros((n, 3))
    X[:, 0] = al; X[:, 1] = be; X[:, 2] = rho
    Xb = X.copy(); Xb[~bnd] = 0
    b = -apply_A(Xb); b[~inner] = 0
    X0 = X.copy(); X0[inner] = 0
    Xi = cg(apply_A, b, np.zeros((n, 3)), inner)
    Xs = X.copy(); Xs[inner] = Xi[inner]
    a2, b2, rh = Xs[:, 0], Xs[:, 1], Xs[:, 2]
    s2, ph2 = E.s_param(a2, b2, E.LID_D)
    sB, _ = E.s_param(a2, b2, E.BIG_D)
    # radius target
    rl = E.rho_lid(np.clip(s2, 0, 1), ph2)
    tgt = np.where(s2 < 0, E.R - 0.0012, rl - 0.0007)
    # transition: from lid edge outwards to harmonic radius at boundary
    sl1 = E.rho_lid(1.0, ph2) - 0.00045
    D_l = E.zone_D(ph2, **E.LID_D); D_b = E.zone_D(ph2, **E.BIG_D)
    r_, _p = E.polar(a2, b2); aa = E.almond_r(_p)
    u = np.clip((r_ - aa - D_l) / np.maximum(D_b - D_l, 1e-6), 0, 1)
    rise = 1 - (1 - u) ** 2.2
    trans = sl1 + (rh - sl1) * rise
    tgt = np.where(s2 >= 1, trans, tgt)
    dirs = E.omega(a2, b2) * np.array([side, 1, 1])
    pos = C + dirs * tgt[:, None]
    newP[inner] = pos[inner]
    log[f"side{side}"]["s_hist"] = np.histogram(s2[inner], bins=[-5, -0.5, 0, 0.5, 1, 1.5, 2, 3, 10])[0].tolist()

S.P = newP
lv = S.loops_v; fs = S.fstart
a_ = newP[lv[fs]]; b_ = newP[lv[fs + 1]]; c_ = newP[lv[fs + 2]]; d_ = newP[lv[fs + 3]]
fnrm = np.cross(c_ - a_, d_ - b_)
cen = (a_ + b_ + c_ + d_) / 4
bad = {}
for side in (1, -1):
    C = E.C_NEW * np.array([side, 1, 1])
    near = np.linalg.norm(cen - C, axis=1) < 0.05
    bad[side] = int((((fnrm * (cen - C)).sum(1) <= 0) & near).sum())
log["inward_faces_near_eye"] = bad
bpy.app.driver_namespace["S_head"] = S
bpy.app.driver_namespace["orbit_prevP"] = P
