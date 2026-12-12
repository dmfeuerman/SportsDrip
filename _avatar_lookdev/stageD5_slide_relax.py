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
ITER = globals().get("ITER", 150)
S_IN = 0.9
inner = new & S.boundary
log = {}


def project_inner(P):
    for side in (1, -1):
        m = inner & (P[:, 0] * side > 0)
        C = E.C_NEW * np.array([side, 1, 1])
        d = P[m] - C; rho = np.linalg.norm(d, axis=1)
        u = d / rho[:, None] * np.array([side, 1, 1])
        al, be = E.dir_to_angles(u)
        _, ph = E.polar(al, be)
        r = E.almond_r(ph) + S_IN * E.zone_D(ph, **E.LID_D)
        a2 = E.Q[0] + r * np.cos(ph); b2 = E.Q[1] + r * np.sin(ph)
        rr = E.rho_lid(np.full(len(ph), S_IN), ph) - 0.0006
        dirs = E.omega(a2, b2); dirs[:, 0] *= side
        P[m] = C + dirs * rr[:, None]
    return P


bnd_save = S.boundary.copy()
S.boundary = S.boundary & ~inner      # let inner ring slide
w = new.astype(float)
for it in range(ITER):
    N = S.normals(); A = S.nbr_avg(); d = A - S.P
    dt = d - (d * N).sum(1)[:, None] * N
    S.P += w[:, None] * 0.5 * dt
    S.P = project_inner(S.P)
S.boundary = bnd_save
# seam blend to old mesh
Ei = S.E
def rings_from(mask, maxk):
    dist = np.full(S.n, 99); dist[mask] = 0; frontier = mask.copy()
    for k in range(1, maxk + 1):
        nb = np.zeros(S.n, bool); nb[Ei[:, 0][frontier[Ei[:, 1]]]] = True; nb[Ei[:, 1][frontier[Ei[:, 0]]]] = True
        nb &= (dist == 99); dist[nb] = k; frontier = nb
    return dist
d_old = rings_from(new, 6); d_in = rings_from(inner, 6)
ws = np.zeros(S.n); ws[~new] = 1 - sstep(1, 6, d_old[~new]); ws[new] = sstep(1, 4, d_in[new])
S.smooth(ws, iters=12, lam=0.5, mu=-0.53)
S.commit()
