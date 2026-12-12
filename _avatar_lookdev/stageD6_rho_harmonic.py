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
Ei = S.E
P = S.P.copy()
AMP_UP = globals().get("AMP_UP", 0.0022)
AMP_DN = globals().get("AMP_DN", 0.0006)
for side in (1, -1):
    C = E.C_NEW * np.array([side, 1, 1])
    patch = new & (P[:, 0] * side > 0)
    inner = patch & S.boundary
    adj_old = np.zeros(S.n, bool)
    m1 = patch[Ei[:, 0]] & ~new[Ei[:, 1]]; adj_old[Ei[m1, 1]] = True
    m2 = patch[Ei[:, 1]] & ~new[Ei[:, 0]]; adj_old[Ei[m2, 0]] = True
    free = patch & ~inner
    use = patch | adj_old
    Eu = Ei[use[Ei[:, 0]] & use[Ei[:, 1]]]
    d = P - C; rho = np.linalg.norm(d, axis=1); dirs = d / rho[:, None]
    X = np.c_[rho, np.where(adj_old, 1.0, 0.0)]
    deg = np.bincount(Eu.ravel(), minlength=S.n).astype(float); deg[deg == 0] = 1
    for it in range(5000):
        A = np.zeros_like(X)
        np.add.at(A, Eu[:, 0], X[Eu[:, 1]]); np.add.at(A, Eu[:, 1], X[Eu[:, 0]])
        A /= deg[:, None]
        X[free] += 0.95 * (A[free] - X[free])
    r2, t = X[:, 0], np.clip(X[:, 1], 0, 1)
    u = dirs * np.array([side, 1, 1]); al, be = E.dir_to_angles(u)
    _, ph = E.polar(al, be); up = E.upness(ph)
    amp = AMP_UP * up + AMP_DN * (1 - up)
    r2 = r2 + amp * np.sin(np.pi * t) ** 1.2 * (1 - 0.3 * t)
    P[free] = (C + dirs * r2[:, None])[free]
S.P = P
def rings_from(mask, maxk):
    dist = np.full(S.n, 99); dist[mask] = 0; frontier = mask.copy()
    for k in range(1, maxk + 1):
        nb = np.zeros(S.n, bool); nb[Ei[:, 0][frontier[Ei[:, 1]]]] = True; nb[Ei[:, 1][frontier[Ei[:, 0]]]] = True
        nb &= (dist == 99); dist[nb] = k; frontier = nb
    return dist
d_old = rings_from(new, 6); d_in = rings_from(new & S.boundary, 6)
ws = np.zeros(S.n); ws[~new] = 1 - sstep(1, 6, d_old[~new]); ws[new] = sstep(1, 4, d_in[new])
S.smooth(ws, iters=12, lam=0.5, mu=-0.53)
S.commit()
