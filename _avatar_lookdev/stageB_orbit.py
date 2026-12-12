import bpy, numpy as np, math, sys, importlib
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
sstep = RT['sstep']
log = {}
S = RT['Sculpt']("Head_oval.002")
P0 = S.P.copy()
RAMP = globals().get("RAMP", 1.6)       # s-range of ramp beyond lid zone
AP_MAX = globals().get("AP_MAX", 0.034)
RHO_LO = globals().get("RHO_LO", 0.033)
RHO_HI = globals().get("RHO_HI", 0.042)  # only rim verts this close get pushed behind eye


def frame(P, side):
    C = E.C_NEW * np.array([side, 1, 1])
    d = P - C
    rho = np.linalg.norm(d, axis=1)
    u = d / rho[:, None] * np.array([side, 1, 1])
    al, be = E.dir_to_angles(u)
    return C, d, rho, al, be


def constrain(P, smooth_band=None):
    P = P.copy()
    for side in (1, -1):
        C, d, rho, al, be = frame(P, side)
        s, ph = E.s_param(al, be, E.LID_D)
        fwd = -d[:, 1] / np.maximum(rho, 1e-9)
        sideok = (P[:, 0] * side > -0.002) & (fwd > -0.2) & (rho < 0.07)
        rl = E.rho_lid(np.clip(s, 0, 1), ph)
        under = rl - 0.0007
        # lid zone: never above the lid
        t_lid = np.minimum(rho, under)
        # crossing near the crease so the lid edge tucks under the skin
        edge = E.rho_lid(1.0, ph) + 0.0001
        xover = sstep(0.88, 1.0, s)
        t_lid = np.where(s > 0.88, np.minimum(rho, under * (1 - xover) + edge * xover), t_lid)
        # aperture: rim lips that intrude go behind the eyeball
        t_ap = np.where(rho < AP_MAX, np.minimum(rho, E.R - 0.0012), rho)
        # ramp outside lid zone: cap rises from the lid edge, fades back to original skin
        u = np.clip((s - 1.0) / RAMP, 0, 1)
        k = np.where(np.sin(ph) > 0, 0.016, 0.012)
        cap = edge + k * np.clip(s - 1.0, 0, None)
        fade = u * u * (3 - 2 * u)
        t_ramp = np.minimum(rho, cap) * (1 - fade) + rho * fade
        tgt = np.where(s < 0, t_ap, np.where(s <= 1, t_lid, t_ramp))
        wr = 1.0 - sstep(RHO_LO, RHO_HI, rho)
        tgt = rho + (tgt - rho) * wr
        tgt = np.where(sideok, tgt, rho)
        P = np.where(sideok[:, None], C + d / rho[:, None] * tgt[:, None], P)
    return P


P1 = constrain(P0)
moved = np.linalg.norm(P1 - P0, axis=1)
S.P = P1
# smooth the visible ramp band, re-constrain, repeat
band = np.zeros(S.n)
for side in (1, -1):
    C, d, rho, al, be = frame(P1, side)
    s, ph = E.s_param(al, be, E.LID_D)
    fwd = -d[:, 1] / np.maximum(rho, 1e-9)
    b = sstep(0.7, 1.1, s) * (1 - sstep(1.0 + RAMP, 1.0 + RAMP * 1.8, s)) * (P1[:, 0] * side > 0) * (fwd > -0.2) * (rho < 0.06)
    band = np.maximum(band, b)
for it in range(4):
    S.smooth_normal_only(band * 0.7, iters=6, lam=0.5)
    S.smooth(band * 0.5, iters=3, lam=0.4, mu=-0.42)
    S.P = constrain(S.P)
log["moved_verts"] = int((moved > 1e-5).sum())
log["moved_max_mm"] = round(float(moved.max() * 1000), 2)
bpy.app.driver_namespace["S_head"] = S
