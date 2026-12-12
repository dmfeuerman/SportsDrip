import bpy, numpy as np, sys, importlib
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
me = S.me
isnew = np.zeros(S.n, np.int32); me.attributes["refpass_new"].data.foreach_get("value", isnew); new = isnew == 1
log = {}
P = S.P.copy()
Ei = S.E
for side in (1, -1):
    C = E.C_NEW * np.array([side, 1, 1])
    patch = new & (P[:, 0] * side > 0)
    inner = patch & S.boundary
    adj_old = np.zeros(S.n, bool)
    m1 = patch[Ei[:, 0]] & ~new[Ei[:, 1]]; adj_old[Ei[m1, 1]] = True
    m2 = patch[Ei[:, 1]] & ~new[Ei[:, 0]]; adj_old[Ei[m2, 0]] = True
    free = patch & ~inner
    fixed = inner | adj_old
    use = patch | adj_old
    eu = use[Ei[:, 0]] & use[Ei[:, 1]]
    Eu = Ei[eu]
    d = P - C; rho = np.linalg.norm(d, axis=1)
    u = d / rho[:, None] * np.array([side, 1, 1])
    al, be = E.dir_to_angles(u)
    X = np.c_[al, be, rho, np.where(adj_old, 1.0, 0.0)]
    deg = np.bincount(Eu.ravel(), minlength=S.n).astype(float); deg[deg == 0] = 1
    for it in range(globals().get("ITERS", 3000)):
        A = np.zeros_like(X)
        np.add.at(A, Eu[:, 0], X[Eu[:, 1]]); np.add.at(A, Eu[:, 1], X[Eu[:, 0]])
        A /= deg[:, None]
        X[free] = X[free] + 0.9 * (A[free] - X[free])
    a2, b2, r2, t = X[:, 0], X[:, 1], X[:, 2], X[:, 3]
    r_, ph = E.polar(a2, b2)
    up = E.upness(ph)
    amp = 0.0026 * up + 0.0008 * (1 - up)
    r2 = r2 + amp * np.sin(np.pi * np.clip(t, 0, 1)) ** 1.2 * (1 - 0.3 * t)
    dirs = E.omega(a2, b2); dirs[:, 0] *= side
    newpos = C + dirs * r2[:, None]
    P[free] = newpos[free]
    log[f"side{side}"] = dict(free=int(free.sum()), inner=int(inner.sum()), outer=int(adj_old.sum()))
S.P = P
# light smoothing across the seam to the old mesh
def rings_from(mask, maxk):
    dist = np.full(S.n, 99); dist[mask] = 0; frontier = mask.copy()
    for k in range(1, maxk + 1):
        nb = np.zeros(S.n, bool); nb[Ei[:, 0][frontier[Ei[:, 1]]]] = True; nb[Ei[:, 1][frontier[Ei[:, 0]]]] = True
        nb &= (dist == 99); dist[nb] = k; frontier = nb
    return dist
d_old = rings_from(new, 6); d_in = rings_from(new & S.boundary, 6)
w = np.zeros(S.n); w[~new] = 1 - sstep(1, 5, d_old[~new]); w[new] = sstep(1, 4, d_in[new])
S.smooth(w, iters=10, lam=0.5, mu=-0.53)
S.commit()
