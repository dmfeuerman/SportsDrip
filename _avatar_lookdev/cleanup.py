import bpy, numpy as np
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
REG = globals().get("REG", None)
SHARP_DEG = globals().get("SHARP_DEG", 40.0)
ROUNDS = globals().get("ROUNDS", 6)
log = {}
lv = S.loops_v; fs = S.fstart


def face_data(P):
    a = P[lv[fs]]; b = P[lv[fs + 1]]; c = P[lv[fs + 2]]; d = P[lv[fs + 3]]
    fn = np.cross(c - a, d - b)
    area = np.linalg.norm(fn, axis=1) * 0.5
    fnu = fn / (np.linalg.norm(fn, axis=1)[:, None] + 1e-15)
    return fnu, area


def edge_faces():
    me = S.me
    ek = {}
    for fi, p in enumerate(me.polygons):
        for k in p.edge_keys:
            ek.setdefault(k, []).append(fi)
    pairs = np.array([v for v in ek.values() if len(v) == 2])
    keys = np.array([k for k, v in ek.items() if len(v) == 2])
    return pairs, keys


pairs, ekeys = edge_faces()
P = S.P
if REG is None:
    reg = (P[:, 1] < -0.045) & (P[:, 2] > 0.66) & (P[:, 2] < 0.87)
else:
    reg = REG
hist = []
for r in range(ROUNDS):
    fnu, area = face_data(S.P)
    N = S.normals()
    vn = N[lv[fs]] + N[lv[fs + 1]] + N[lv[fs + 2]] + N[lv[fs + 3]]
    vn /= np.linalg.norm(vn, axis=1)[:, None] + 1e-12
    bad_f = ((fnu * vn).sum(1) < 0.3) | (area < 2e-8)
    dots = (fnu[pairs[:, 0]] * fnu[pairs[:, 1]]).sum(1)
    sharp = dots < np.cos(np.radians(SHARP_DEG))
    m = np.zeros(S.n, bool)
    for k in range(4):
        m[lv[fs[bad_f] + k]] = True
    m[ekeys[sharp].ravel()] = True
    m &= reg
    hist.append(int(m.sum()))
    if m.sum() == 0:
        break
    for _ in range(2):
        mm = m.copy(); mm[S.E[:, 0][m[S.E[:, 1]]]] = True; mm[S.E[:, 1][m[S.E[:, 0]]]] = True; m = mm & reg
    S.smooth(m.astype(float), iters=6, lam=0.5, mu=0)
    S.relax_tangent(m.astype(float), iters=3, lam=0.5)
log["bad_vert_hist"] = hist
S.commit()
