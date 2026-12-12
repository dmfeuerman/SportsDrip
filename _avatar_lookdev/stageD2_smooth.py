import bpy, numpy as np
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
me = S.me
me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
isnew = np.zeros(S.n, np.int32); me.attributes["refpass_new"].data.foreach_get("value", isnew); new = isnew == 1
def rings_from(mask, maxk):
    dist = np.full(S.n, 99); dist[mask] = 0; frontier = mask.copy(); E_ = S.E
    for k in range(1, maxk + 1):
        nb = np.zeros(S.n, bool); nb[E_[:, 0][frontier[E_[:, 1]]]] = True; nb[E_[:, 1][frontier[E_[:, 0]]]] = True
        nb &= (dist == 99); dist[nb] = k; frontier = nb
    return dist
bm_bnd = S.boundary & new
d_out = rings_from(new, 8); d_lid = rings_from(bm_bnd, 12)
lv = S.loops_v; fs = S.fstart
def folds(P):
    a = P[lv[fs]]; b = P[lv[fs + 1]]; c = P[lv[fs + 2]]; d = P[lv[fs + 3]]
    fn = np.cross(c - a, d - b); fn /= np.linalg.norm(fn, axis=1)[:, None] + 1e-12
    N = S.normals(P); vn = N[lv[fs]] + N[lv[fs + 1]] + N[lv[fs + 2]] + N[lv[fs + 3]]; vn /= np.linalg.norm(vn, axis=1)[:, None] + 1e-12
    return (fn * vn).sum(1) < 0.3
fnew = new[lv[fs]] | new[lv[fs + 1]] | new[lv[fs + 2]] | new[lv[fs + 3]]
log = {"folds_before": int((folds(S.P) & fnew).sum())}
w = np.zeros(S.n); w[~new] = 1 - sstep(3, 8, d_out[~new]); w[new] = sstep(0, 2.5, d_lid[new])
for it in range(8):
    S.relax_tangent(w, iters=5, lam=0.5)
    S.smooth(w, iters=8, lam=0.5, mu=-0.53)
    f = folds(S.P) & fnew
    m = np.zeros(S.n, bool)
    for k in range(4): m[lv[fs[f] + k]] = True
    S.smooth(np.where(m, 1.0, 0.0) * np.maximum(w, 0), iters=6, lam=0.5, mu=0)
log["folds_after"] = int((folds(S.P) & fnew).sum())
S.commit()
