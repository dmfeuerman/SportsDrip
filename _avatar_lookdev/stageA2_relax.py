import bpy, numpy as np, math, sys, importlib
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
log = {}
S = RT['Sculpt']("Head_oval.002")
Pold = bpy.app.driver_namespace["orbit_prevP"]
n = S.n
nbr = [[] for _ in range(n)]
for a, b in S.E:
    nbr[a].append(b); nbr[b].append(a)
ITERS = globals().get("ITERS", 80)


def frame(P, side):
    C = E.C_NEW * np.array([side, 1, 1])
    d = P - C
    rho = np.linalg.norm(d, axis=1)
    u = d / rho[:, None] * np.array([side, 1, 1])
    al, be = E.dir_to_angles(u)
    return C, rho, al, be


def region(P, side):
    C, rho, al, be = frame(P, side)
    sb, phi = E.s_param(al, be, E.BIG_D)
    fwd = (-(P[:, 1] - C[1])) / np.maximum(rho, 1e-9)
    ok = ((rho < 0.0285) | ((sb < 1.0) & (rho < 0.066) & (fwd > -0.6))) & (P[:, 0] * side > 0.0)
    seed = int(np.argmin(np.linalg.norm(P - (C + np.array([0, 0.0185, 0])), axis=1)))
    reg = np.zeros(n, bool); st = [seed]
    while st:
        v = st.pop()
        if reg[v] or not ok[v]: continue
        reg[v] = True; st.extend(nbr[v])
    far = int(np.argmax(P[:, 2]))
    comp = np.full(n, -1); cid = 0
    for v0 in range(n):
        if reg[v0] or comp[v0] >= 0: continue
        s2 = [v0]; comp[v0] = cid
        while s2:
            v = s2.pop()
            for w in nbr[v]:
                if not reg[w] and comp[w] < 0:
                    comp[w] = cid; s2.append(w)
        cid += 1
    reg |= (~reg) & (comp != comp[far])
    bnd = np.zeros(n, bool)
    for a, b in S.E:
        if reg[a] != reg[b]:
            bnd[a if reg[a] else b] = True
    return reg, bnd


def target_fn(side, Pb):
    """returns f(P)->projected positions for given eye; uses boundary radius vs polar angle"""
    C, rho_b, al_b, be_b = frame(Pb, side)
    r_b, ph_b = E.polar(al_b, be_b)
    o = np.argsort(ph_b)
    phs = np.concatenate([ph_b[o] - 2 * np.pi, ph_b[o], ph_b[o] + 2 * np.pi])
    rhs = np.concatenate([rho_b[o]] * 3)
    # smooth boundary radius profile a little
    k = 5
    rhs = np.convolve(np.pad(rhs, k, mode='edge'), np.ones(2 * k + 1) / (2 * k + 1), mode='same')[k:-k]

    def f(P):
        C_, rho, al, be = frame(P, side)
        s2, ph2 = E.s_param(al, be, E.LID_D)
        rl = E.rho_lid(np.clip(s2, 0, 1), ph2)
        tgt = np.where(s2 < 0, E.R - 0.0012, rl - 0.0007)
        sl1 = E.rho_lid(1.0, ph2) - 0.00045
        D_l = E.zone_D(ph2, **E.LID_D); D_b = E.zone_D(ph2, **E.BIG_D)
        r_, _p = E.polar(al, be); aa = E.almond_r(_p)
        u = np.clip((r_ - aa - D_l) / np.maximum(D_b - D_l, 1e-6), 0, 1)
        rise = 1 - (1 - u) ** 2.2
        rout = np.interp(ph2, phs, rhs)
        trans = sl1 + (rout - sl1) * rise
        tgt = np.where(s2 >= 1, trans, tgt)
        dirs = (P - C) / rho[:, None]
        return C + dirs * tgt[:, None], s2
    return f


P = S.P.copy()
masks = {}
for side in (1, -1):
    reg, bnd = region(Pold, side)
    inner = reg & ~bnd
    masks[side] = (reg, bnd)
    f = target_fn(side, Pold[bnd])
    w = inner.astype(float)[:, None]
    for it in range(ITERS):
        A = S.nbr_avg(P)
        P = P + 0.6 * w * (A - P)
        Pp, s2 = f(P)
        P = np.where(inner[:, None], Pp, P)
    log[f"s_hist_{side}"] = np.histogram(s2[inner], bins=[-5, -0.5, 0, 0.5, 1, 1.5, 2, 3, 10])[0].tolist()
S.P = P
bpy.app.driver_namespace["S_head"] = S
bpy.app.driver_namespace["orbit_masks"] = masks
lv = S.loops_v; fs = S.fstart
a_ = P[lv[fs]]; b_ = P[lv[fs + 1]]; c_ = P[lv[fs + 2]]; d_ = P[lv[fs + 3]]
fnrm = np.cross(c_ - a_, d_ - b_); cen = (a_ + b_ + c_ + d_) / 4
for side in (1, -1):
    C = E.C_NEW * np.array([side, 1, 1])
    reg = masks[side][0]
    freg = reg[lv[fs]] & reg[lv[fs + 1]] & reg[lv[fs + 2]] & reg[lv[fs + 3]]
    vis = freg & (np.linalg.norm(cen - C, axis=1) > E.R + 0.001)
    log[f"inward_{side}"] = int((((fnrm * (cen - C)).sum(1) <= 0) & vis).sum())
