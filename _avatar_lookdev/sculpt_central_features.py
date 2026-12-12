"""
Pass 3 — Clean, zero-artifact refinement of central facial features on
Head_oval.002, Lids_almond.002, Lashes_almond.002, and Brows_Sculpted
with strict X-axis symmetry:
  1. Eyes & Eyelids: Relaxed almond eye openings, thicker upper/lower lids &
     orbital folds so eyeballs sit naturally recessed inside sockets.
  2. Eyebrows: Flush on the brow ridge (zero overhang in profile), slightly
     thicker with a smooth, gentle natural arch peaking above the outer third.
  3. Nose: Slender softly rounded bridge, smooth slightly upturned stylized tip,
     refined clean nostrils/alar wings.
  4. Lips & Mouth: Spatial (non-normal-gated) Y-pullback so the entire lip
     volume moves smoothly back in profile with zero seam poking; fuller upper
     & lower lips with defined Cupid's bow, softer philtrum, and relaxed corners.
"""
import os
import sys
import math
import json
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

LOOKDEV = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
SNAP = os.path.join(LOOKDEV, "snapshots")
os.makedirs(SNAP, exist_ok=True)
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip
from render_turnaround_8 import render_turnaround

BACKUP_NPY = os.path.join(SNAP, "head_pre_features_basis.npy")

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]

old_pp = rig.data.pose_position
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()

S = Sculpt("Head_oval.002")

# Restore exact pre-features Basis (post-jawline sculpt) so re-runs never compound
orig_P = np.load(BACKUP_NPY)
if orig_P.shape == S.P.shape and np.max(np.abs(orig_P - S.P0)) > 1e-7:
    S.P = orig_P.copy()
    S.commit()
    S = Sculpt("Head_oval.002")

P_ref = S.P.copy()
P = S.P

# ============================================================================
# 1. ORBITAL SOCKET & EYELID FOLDS ON Head_oval.002
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]
ax = np.abs(x)

# 1a. Upper orbital / brow-fold advancement (-Y) & subtle drape (-Z)
w_upper_hood = (
    ellip(np.column_stack([ax, y, z]), [0.042, -0.098, 0.8160], [0.026, 0.028, 0.0115])
    * sstep(-0.076, -0.090, y)
)
P[:, 1] -= 0.0026 * w_upper_hood
P[:, 2] -= 0.0010 * w_upper_hood

# 1b. Crisp upper eyelid crease indentation (+Y)
t_eye = np.clip((ax - 0.022) / (0.062 - 0.022), 0.0, 1.0)
z_crease = 0.8105 + 0.0036 * np.sin(np.pi * t_eye) ** 0.85 + 0.0012 * t_eye
w_crease = (
    np.exp(-(((z - z_crease) / 0.0024) ** 2))
    * sstep(0.020, 0.028, ax)
    * (1.0 - sstep(0.056, 0.064, ax))
    * sstep(-0.080, -0.092, y)
)
P[:, 1] += 0.0016 * w_crease

# 1c. Lower eyelid / infraorbital support roll (-Y)
z_lower_rim = 0.7900 - 0.0022 * np.sin(np.pi * t_eye) ** 0.9 + 0.0012 * t_eye
w_lower_rim = (
    np.exp(-(((z - z_lower_rim) / 0.0042) ** 2))
    * sstep(0.020, 0.028, ax)
    * (1.0 - sstep(0.056, 0.064, ax))
    * sstep(-0.080, -0.092, y)
)
P[:, 1] -= 0.0018 * w_lower_rim
P[:, 2] += 0.0006 * w_lower_rim

# ============================================================================
# 2. NOSE REFINEMENT ON Head_oval.002 (Slender rounded bridge, smooth upturned tip)
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)

w_bridge_x = (
    sstep(0.768, 0.778, z)
    * (1.0 - sstep(0.802, 0.816, z))
    * sstep(0.0025, 0.0075, ax)
    * (1.0 - sstep(0.017, 0.026, ax))
    * sstep(-0.092, -0.106, y)
)
P[:, 0] *= (1.0 - 0.24 * w_bridge_x)

w_bridge_side = (
    sstep(0.770, 0.780, z)
    * (1.0 - sstep(0.802, 0.814, z))
    * np.exp(-(((ax - 0.0115) / 0.0055) ** 2))
    * sstep(-0.092, -0.106, y)
)
P[:, 1] += 0.0014 * w_bridge_side

w_supratip = (
    ellip(np.column_stack([ax, y, z]), [0.0, -0.123, 0.779], [0.011, 0.018, 0.009])
    * sstep(-0.104, -0.114, y)
)
P[:, 1] += 0.0012 * w_supratip

x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_tip = (
    ellip(np.column_stack([ax, y, z]), [0.0, -0.126, 0.764], [0.017, 0.020, 0.014])
    * sstep(-0.106, -0.116, y)
)
P[:, 2] += 0.0022 * w_tip
P[:, 0] *= (1.0 - 0.14 * w_tip * sstep(0.003, 0.009, ax))

w_tip_apex = ellip(np.column_stack([ax, y, z]), [0.0, -0.127, 0.768], [0.009, 0.012, 0.008])
P[:, 1] -= 0.0007 * w_tip_apex

# Refine alar wings & nostrils smoothly
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_ala = (
    ellip(np.column_stack([ax, y, z]), [0.0155, -0.114, 0.757], [0.010, 0.015, 0.009])
    * sstep(-0.100, -0.108, y)
)
P[:, 0] *= (1.0 - 0.11 * w_ala)
P[:, 2] += 0.0007 * w_ala

N = S.normals()
acx, acz = 0.0138, 0.7585
rr = np.sqrt(((ax - acx) / 0.0060) ** 2 + ((z - acz) / 0.0058) ** 2)
w_alar_groove = (
    np.exp(-(((rr - 1.0) / 0.20) ** 2))
    * sstep(acx - 0.001, acx + 0.002, ax)
    * sstep(-0.098, -0.108, y)
)
P -= N * (0.0007 * w_alar_groove[:, None])

under = sstep(0.25, 0.60, -N[:, 2])
ang = math.radians(22.0)
ncx, ncy = 0.0068, -0.1180
nu = (ax - ncx) * math.cos(ang) - (y - ncy) * math.sin(ang)
nv = (ax - ncx) * math.sin(ang) + (y - ncy) * math.cos(ang)
nr2 = (nu / 0.0028) ** 2 + (nv / 0.0045) ** 2
w_nostril = np.clip(1.0 - nr2, 0.0, 1.0) ** 0.75 * sstep(0.746, 0.750, z) * (1.0 - sstep(0.759, 0.764, z)) * under
P[:, 2] += 0.0012 * w_nostril

# ============================================================================
# 3. LIPS & MOUTH REFINEMENT ON Head_oval.002
#    - Purely spatial Y-pullback (no normal gating!) so inner lip seam & outer
#      lip surfaces translate smoothly back together -> ZERO seam poking!
#    - Fuller upper & lower lips with defined Cupid's bow, softer philtrum,
#      and relaxed mouth corners.
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
spatial_mouth = sstep(-0.080, -0.095, y)

# 3a. Smooth spatial pullback of the protruding lip mound (+3.8mm upper, +5.2mm lower)
w_mouth_recess = (
    (1.0 - sstep(0.020, 0.044, ax))
    * sstep(0.706, 0.716, z)
    * (1.0 - sstep(0.740, 0.752, z))
    * spatial_mouth
)
recess_y = 0.0038 + 0.0015 * (1.0 - sstep(0.725, 0.735, z))
P[:, 1] += recess_y * w_mouth_recess

# 3b. Sculpt fuller, plush stylized lips with defined Cupid's bow & relaxed corners
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
spatial_mouth = sstep(-0.080, -0.095, y)

W_LIP = 0.0280
# Relaxed mouth fissure: gently curves upward (+1.1mm) toward relaxed mouth corners
z_seam = 0.7295 + 0.0011 * np.clip(ax / W_LIP, 0.0, 1.15) ** 2.0

lat_u = np.clip(1.0 - np.clip(ax / W_LIP, 0.0, 1.0) ** 2.1, 0.0, 1.0)
H_u = 0.0086 * (lat_u ** 0.56)
H_u = H_u - 0.0014 * np.exp(-((ax / 0.0028) ** 2)) + 0.0009 * np.exp(-(((ax - 0.0058) / 0.0028) ** 2))
H_u = np.maximum(H_u, 0.0005)
z_u_top = z_seam + H_u

lat_l = np.clip(1.0 - np.clip(ax / W_LIP, 0.0, 1.0) ** 1.9, 0.0, 1.0)
H_l = 0.0102 * (lat_l ** 0.54)
H_l = np.maximum(H_l, 0.0005)
z_l_bot = z_seam - H_l

tu = np.clip((z - z_seam) / np.maximum(z_u_top - z_seam, 1e-5), 0.0, 1.0)
tl = np.clip((z_seam - z) / np.maximum(z_seam - z_l_bot, 1e-5), 0.0, 1.0)
in_u = (z >= z_seam) & (z <= z_u_top) & (ax < W_LIP)
in_l = (z < z_seam) & (z >= z_l_bot) & (ax < W_LIP)

lip_delta_y = np.zeros(S.n)
# Plush upper lip fullness + subtle central tubercle
Au = 0.0020 * (lat_u ** 0.70) * (1.0 + 0.14 * np.exp(-((ax / 0.0055) ** 2)))
lip_delta_y -= np.where(in_u, Au * (np.sin(np.pi * (tu ** 0.85)) ** 0.85), 0.0)
# Plush lower lip fullness
Al = 0.0019 * (lat_l ** 0.75) * (1.0 + 0.12 * np.exp(-(((ax - 0.0065) / 0.0060) ** 2)))
lip_delta_y -= np.where(in_l, Al * (np.sin(np.pi * (tl ** 0.88)) ** 0.85), 0.0)

# Defined Cupid's bow vermilion border roll
lip_delta_y -= 0.00048 * (lat_u ** 0.5) * np.exp(-(((z - z_u_top) / 0.0009) ** 2)) * (ax < W_LIP)

# Subtle mouth corner relaxation (soft tuck + gentle lift)
w_corner = np.exp(-(((ax - W_LIP) / 0.0034) ** 2) - (((z - z_seam) / 0.0034) ** 2)) * spatial_mouth
lip_delta_y += 0.0006 * w_corner
P[:, 2] += 0.0010 * w_corner

# Softer, natural philtrum
w_philtrum = (
    (1.0 - sstep(0.008, 0.016, ax))
    * sstep(0.7385, 0.7415, z)
    * (1.0 - sstep(0.748, 0.752, z))
    * spatial_mouth
)
ph_dimple = 0.00035 * np.exp(-((ax / 0.0028) ** 2)) - 0.00025 * np.exp(-(((ax - 0.0052) / 0.0022) ** 2))
lip_delta_y += ph_dimple * w_philtrum

P[:, 1] += lip_delta_y * spatial_mouth

# ============================================================================
# 4. SMOOTHING & STRICT X-AXIS SYMMETRY ON Head_oval.002
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)

w_nose_sm = (
    sstep(0.748, 0.756, z)
    * (1.0 - sstep(0.808, 0.818, z))
    * (1.0 - sstep(0.018, 0.028, ax))
    * sstep(-0.095, -0.108, y)
)
S.smooth_normal_only(w_nose_sm * 0.55, iters=8, lam=0.35)

w_lip_sm = (
    sstep(0.708, 0.716, z)
    * (1.0 - sstep(0.744, 0.752, z))
    * (1.0 - sstep(0.032, 0.044, ax))
    * sstep(-0.088, -0.100, y)
)
S.smooth_normal_only(w_lip_sm * 0.45, iters=5, lam=0.30)

w_orb_sm = (
    sstep(0.782, 0.790, z)
    * (1.0 - sstep(0.822, 0.830, z))
    * sstep(0.016, 0.024, ax)
    * (1.0 - sstep(0.060, 0.070, ax))
    * sstep(-0.078, -0.090, y)
)
S.smooth_normal_only(w_orb_sm * 0.4, iters=5, lam=0.32)

# Strict X-axis mirror symmetry across the edited central face
sym_w = (
    sstep(0.695, 0.705, z)
    * (1.0 - sstep(0.835, 0.848, z))
    * (1.0 - sstep(0.074, 0.086, ax))
    * sstep(-0.065, -0.080, y)
)
sym_w[S.boundary] = 0.0
S.symmetrize(w=sym_w, iters=4, f=0.5)

boundary_drift_mm = float(np.linalg.norm(S.P[S.boundary] - P_ref[S.boundary], axis=1).max() * 1000)
S.commit()
sym_err = S.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# ============================================================================
# 5. REBUILD Lids_almond.002 & Lashes_almond.002 (Relaxed Almond + Crisp Lashline)
# ============================================================================
DEG = math.pi / 180.0
R_OLD = 0.01879
C_OLD = np.array([0.03797, -0.07322, 0.80116])
K_EYE = 1.09
R_EYE = R_OLD * K_EYE
C_EYE = np.array([0.0410, C_OLD[1] - R_OLD + R_EYE - 0.004, 0.8012])

THICK_U = 0.0024
THICK_L = 0.0017
RHO_M = R_EYE + 0.0012

XI, XO = -0.0206, 0.0218
ZI, ZO = -0.0014, 0.0016
Z_TOP, Z_BOT = 0.0076, -0.0078
KU, KL = 0.22, -0.25

def _zb(t): return ZI + (ZO - ZI) * t
def _tau(t, k): return t + k * t * (1.0 - t)
_ts = np.linspace(0, 1, 2001)
_HU = Z_TOP - _zb(_ts[np.argmin(np.abs(_tau(_ts, KU) - 0.5))])
_HL = Z_BOT - _zb(_ts[np.argmin(np.abs(_tau(_ts, KL) - 0.5))])
def _z_up(t): return _zb(t) + _HU * np.sin(np.pi * _tau(t, KU)) ** 0.92
def _z_lo(t): return _zb(t) + _HL * np.sin(np.pi * _tau(t, KL)) ** 1.08
def _x_of(t): return XI + (XO - XI) * t

def _to_angles(xv, zv, rho=RHO_M):
    xv = np.asarray(xv, float); zv = np.asarray(zv, float)
    yy = np.sqrt(np.clip(rho * rho - xv * xv - zv * zv, 1e-12, None))
    return np.arctan2(xv, yy), np.arcsin(np.clip(zv / rho, -1.0, 1.0))

def _omega(a, b):
    ca, sa, cb, sb = np.cos(a), np.sin(a), np.cos(b), np.sin(b)
    return np.stack([sa * cb, -ca * cb, sb], -1)

_t_arr = np.linspace(0, 1, 400)
_AU = np.stack(_to_angles(_x_of(_t_arr), _z_up(_t_arr)), -1)
_AL = np.stack(_to_angles(_x_of(_t_arr), _z_lo(_t_arr)), -1)
_Q = np.array([0.5 * (_AU[0, 0] + _AU[-1, 0]), 0.5 * (_AU[180, 1] + _AL[220, 1])])

def _polar(a, b):
    da, db = a - _Q[0], b - _Q[1]
    return np.hypot(da, db), np.arctan2(db, da)

def _zone_D(phi, up=18.5 * DEG, dn=17.0 * DEG, med=5.5 * DEG, lat=7.5 * DEG):
    c, s = np.cos(phi), np.sin(phi)
    return (lat * np.clip(c, 0, None) ** 2 + med * np.clip(-c, 0, None) ** 2 +
            up * np.clip(s, 0, None) ** 2 + dn * np.clip(-s, 0, None) ** 2)

def _upness(phi):
    return 0.5 + 0.5 * np.tanh(np.sin(phi) * 6.0)

def _rho_lid(s, phi):
    s = np.asarray(s, float)
    u = _upness(phi)
    th = THICK_L + (THICK_U - THICK_L) * u
    roll = np.clip(s / 0.10, 0.0, 1.0)
    roll = 1.0 - (1.0 - roll) ** 2.2
    rho = R_EYE + 0.00035 + (th - 0.00035) * roll
    rho += 0.00055 * np.sin(np.pi * np.clip(s, 0, 1)) * u
    rho += 0.00025 * np.sin(np.pi * np.clip(s, 0, 1)) * (1.0 - u)
    curl = np.clip((s - 0.78) / 0.22, 0.0, 1.0)
    rho -= (0.0012 * u + 0.0005 * (1.0 - u)) * (curl ** 1.8)
    return rho

NU_L, NL_L = 44, 40
S_RINGS = np.array([0.0, 0.03, 0.08, 0.15, 0.24, 0.35, 0.47, 0.60, 0.72, 0.83, 0.91, 0.97, 1.0, 1.07])
tu_c = np.linspace(0, 1, NU_L + 1)
tl_c = np.linspace(1, 0, NL_L + 1)[1:-1]
col_t = np.concatenate([tu_c, tl_c])
col_up = np.concatenate([np.ones(NU_L + 1, bool), np.zeros(NL_L - 1, bool)])
xm = _x_of(col_t)
zm = np.where(col_up, _z_up(col_t), _z_lo(col_t))
am, bm = _to_angles(xm, zm)
rm, phm = _polar(am, bm)
Dm = _zone_D(phm)
M_C = len(col_t)
K_C = len(S_RINGS)

z_meet = _z_lo(col_t) + 0.22 * (_z_up(col_t) - _z_lo(col_t))
_, b_meet = _to_angles(xm, z_meet)
_, b_u = _to_angles(xm, _z_up(col_t))
_, b_l = _to_angles(xm, _z_lo(col_t))
dB = np.where(col_up, b_meet - b_u, b_meet - b_l)

def _build_lid_side(side, closed=False):
    r = rm[None, :] + S_RINGS[:, None] * Dm[None, :]
    a = _Q[0] + r * np.cos(phm)[None, :]
    b = _Q[1] + r * np.sin(phm)[None, :]
    S2 = np.repeat(S_RINGS[:, None], M_C, 1)
    PH = np.repeat(phm[None, :], K_C, 0)
    rho = _rho_lid(np.clip(S2, 0, 1), PH) - 0.0005 * np.clip((S2 - 1.0) / 0.07, 0, 1)
    if closed:
        b = b + ((1.0 - sstep(0.5, 1.0, S_RINGS))[:, None] * dB[None, :])
    C = C_EYE * np.array([side, 1.0, 1.0])
    w = _omega(a, b) * rho[..., None]
    w[..., 0] *= side
    return C + w

def _lid_faces(offset, side):
    F = []
    for k in range(K_C - 1):
        for j in range(M_C):
            j2 = (j + 1) % M_C
            q = [offset + k * M_C + j, offset + k * M_C + j2, offset + (k + 1) * M_C + j2, offset + (k + 1) * M_C + j]
            F.append(q if side > 0 else q[::-1])
    return F

def _caruncle(side, nu=10, nv=8):
    a0, b0 = _to_angles(XI + 0.0012, ZI - 0.0004)
    d = _omega(np.array(a0), np.array(b0))
    ta = _omega(np.array(a0 + 0.01), np.array(b0)) - d; ta /= np.linalg.norm(ta)
    tb = np.cross(d, ta); tb /= np.linalg.norm(tb)
    cen = d * (R_EYE + 0.00025)
    V = []
    for i in range(1, nv):
        th = math.pi * i / nv
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            p = cen + ta * (0.0018 * math.sin(th) * math.cos(ph)) + tb * (0.0014 * math.sin(th) * math.sin(ph)) + d * (0.0007 * math.cos(th))
            V.append(p)
    V.append(cen + d * 0.0007); V.append(cen - d * 0.0007)
    V = np.array(V)
    V[:, 0] *= side
    V += C_EYE * np.array([side, 1.0, 1.0])
    F = []
    for i in range(nv - 2):
        for j in range(nu):
            j2 = (j + 1) % nu
            F.append([i * nu + j, i * nu + j2, (i + 1) * nu + j2, (i + 1) * nu + j])
    top = len(V) - 2; bot = len(V) - 1
    for j in range(nu):
        F.append([top, (j + 1) % nu, j])
        F.append([bot, (nv - 2) * nu + j, (nv - 2) * nu + (j + 1) % nu])
    if side < 0:
        F = [f[::-1] for f in F]
    return V, F

def _lash_geo(side, closed=False):
    tt = np.linspace(0.03, 1.05, 46)
    beyond = tt > 1.0
    xv = np.where(beyond, XO + (tt - 1.0) * 0.011, _x_of(np.clip(tt, 0, 1)))
    zv = np.where(beyond, ZO + (tt - 1.0) * 0.006, _z_up(np.clip(tt, 0, 1)))
    a_m, b_m = _to_angles(np.clip(xv, -0.0215, 0.0215), zv)
    r_m, ph = _polar(a_m, b_m)
    D = _zone_D(ph)
    width = 0.16 + 0.28 * np.clip(tt, 0, 1) ** 1.30
    lift = 0.0012 + 0.0014 * np.clip(tt, 0, 1) ** 1.15
    rows = []
    for sfrac, dl in ((0.004, 0.00018), (0.0, None), (1.0, 0.00018)):
        s = width if sfrac == 1.0 else np.full_like(tt, sfrac)
        r = r_m + s * D
        aa = _Q[0] + r * np.cos(ph); bb = _Q[1] + r * np.sin(ph)
        if closed:
            zmt = _z_lo(np.clip(tt, 0, 1)) + 0.22 * (_z_up(np.clip(tt, 0, 1)) - _z_lo(np.clip(tt, 0, 1)))
            _, bmt = _to_angles(_x_of(np.clip(tt, 0, 1)), zmt)
            _, bup = _to_angles(_x_of(np.clip(tt, 0, 1)), _z_up(np.clip(tt, 0, 1)))
            bb = bb + (bmt - bup)
        rho = _rho_lid(np.clip(s, 0, 1), ph) + (dl if dl is not None else lift)
        rho = np.where(beyond, R_EYE + THICK_U + (dl if dl is not None else lift), rho)
        rows.append(_omega(aa, bb) * rho[:, None])
    V = np.concatenate(rows)
    V[:, 0] *= side
    V += C_EYE * np.array([side, 1.0, 1.0])
    n = len(tt)
    F = []
    for r0, r1 in ((0, 1), (1, 2), (2, 0)):
        for j in range(n - 1):
            F.append([r0 * n + j, r0 * n + j + 1, r1 * n + j + 1, r1 * n + j])
    F.append([0, n, 2 * n]); F.append([n - 1, 3 * n - 1, 2 * n - 1])
    return V, F

def _orient_out(V, F, centre):
    sc = 0.0
    for f in F:
        p = V[f]
        sc += np.sign(np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p.mean(0) - centre))
    return F if sc >= 0 else [f[::-1] for f in F]

def _eye_ff_affine(side):
    o = bpy.data.objects["Eyes.002"]; kb = o.data.shape_keys.key_blocks
    n = len(kb[0].data); Mw = np.array(o.matrix_world)
    B = np.zeros(n * 3); kb[0].data.foreach_get("co", B); B = B.reshape(-1, 3)
    Fk = np.zeros(n * 3); kb["frameFem"].data.foreach_get("co", Fk); Fk = Fk.reshape(-1, 3)
    Bw = B @ Mw[:3, :3].T + Mw[:3, 3]; Fw = Fk @ Mw[:3, :3].T + Mw[:3, 3]
    s = Bw[:, 0] * side > 0
    return np.linalg.lstsq(np.c_[Bw[s], np.ones(s.sum())], Fw[s], rcond=None)[0]

def _install_eye_mesh(objname, Vb, keys, F, mats, mat_idx=None):
    o = bpy.data.objects[objname]
    Mw = np.array(o.matrix_world); Mi = np.linalg.inv(Mw)
    loc = lambda W: W @ Mi[:3, :3].T + Mi[:3, 3]
    me = bpy.data.meshes.new(objname + "_almond_v4")
    me.from_pydata([tuple(v) for v in loc(Vb)], [], [list(map(int, f)) for f in F])
    for m in mats:
        me.materials.append(bpy.data.materials[m])
    if mat_idx is not None:
        me.polygons.foreach_set("material_index", np.asarray(mat_idx, np.int32))
    me.uv_layers.new(name="UVMap")
    me.uv_layers[0].data.foreach_set("uv", np.full(len(me.loops) * 2, 0.5))
    ca = me.color_attributes.new("Color", 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set("color", np.ones(len(me.loops) * 4))
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
    me.update()
    o.data = me
    o.shape_key_add(name="Basis", from_mix=False)
    for kname, W in keys:
        kb = o.shape_key_add(name=kname, from_mix=False)
        kb.data.foreach_set("co", loc(W).ravel())
        kb.value = 0.0

parts = []
off = 0
for side in (1, -1):
    Vo = _build_lid_side(side).reshape(-1, 3)
    Vc = _build_lid_side(side, closed=True).reshape(-1, 3)
    F = _orient_out(Vo, _lid_faces(0, side), C_EYE * np.array([side, 1.0, 1.0]))
    F = [[i + off for i in f] for f in F]
    parts.append(("lid", side, off, Vo, Vc, F))
    off += len(Vo)
for side in (1, -1):
    V, F = _caruncle(side)
    F = _orient_out(V, F, V.mean(0))
    F = [[i + off for i in f] for f in F]
    parts.append(("car", side, off, V, V.copy(), F))
    off += len(V)

Vb = np.concatenate([p[3] for p in parts])
Vclosed = {1: Vb.copy(), -1: Vb.copy()}
for kind, side, o_, Vo, Vc, F in parts:
    if kind == "lid":
        Vclosed[side][o_:o_ + len(Vo)] = Vc
F_all = [f for p in parts for f in p[5]]
mi = [0 if p[0] == "lid" else 1 for p in parts for _ in p[5]]
Vff = Vb.copy()
for side in (1, -1):
    T = _eye_ff_affine(side)
    m = Vb[:, 0] * side > 0
    Vff[m] = np.c_[Vb[m], np.ones(m.sum())] @ T

_install_eye_mesh("Lids_almond.002", Vb, [("eyeBlinkLeft", Vclosed[1]), ("eyeBlinkRight", Vclosed[-1]), ("frameFem", Vff)], F_all, ["skin.041", "caruncle"], mi)

LV = []; LF = []; segs = []; off = 0
for side in (1, -1):
    V, F = _lash_geo(side); Vc, _ = _lash_geo(side, closed=True)
    n_ = len(V) // 3
    spine = (V[:n_] + V[n_:2 * n_] + V[2 * n_:]) / 3.0
    sc = sum(np.sign(np.dot(np.cross(V[f][1] - V[f][0], V[f][2] - V[f][0]), V[f].mean(0) - spine[f[0] % n_])) for f in F[:3 * (n_ - 1)])
    if sc < 0:
        F = [f[::-1] for f in F]
    segs.append((side, off, V, Vc))
    LV.append(V); LF += [[i + off for i in f] for f in F]; off += len(V)
LVb = np.concatenate(LV)
LVcl = {1: LVb.copy(), -1: LVb.copy()}
for side, o_, V, Vc in segs:
    LVcl[side][o_:o_ + len(V)] = Vc
LVff = LVb.copy()
for side in (1, -1):
    T = _eye_ff_affine(side); m = LVb[:, 0] * side > 0
    LVff[m] = np.c_[LVb[m], np.ones(m.sum())] @ T
_install_eye_mesh("Lashes_almond.002", LVb, [("eyeBlinkLeft", LVcl[1]), ("eyeBlinkRight", LVcl[-1]), ("frameFem", LVff)], LF, ["lash.008"])

# ============================================================================
# 6. REBUILD Brows_Sculpted (100% Flush on Brow Ridge, Thicker, Smooth Natural Arch)
# ============================================================================
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
bvh_head = BVHTree.FromObject(head, dg)

brow_obj = bpy.data.objects["Brows_Sculpted"]
Mw_b = np.array(brow_obj.matrix_world); Mi_b = np.linalg.inv(Mw_b)

NU_B, NV_B = 48, 7
APEX_U = 0.64   # Smoothly peaks above outer third of each eye (|x| ~ 0.051)

def brow_curve(u):
    # Starts at |x|=0.0190 (flush on brow ridge, no glabella overhang!) -> tail at 0.0695
    xb = 0.0190 + 0.0505 * u
    # Smooth, gentle natural arch seated directly on brow ridge
    arch = 0.0052
    zb = np.where(
        u <= APEX_U,
        0.8180 + arch * (np.sin(0.5 * np.pi * u / APEX_U) ** 1.15),
        0.8180 + arch - 0.0058 * (np.sin(0.5 * np.pi * np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0)) ** 1.35),
    )
    # Slightly thicker fuller brow tapering smoothly to a refined outer tail
    hb = np.where(
        u <= APEX_U,
        0.0094 - 0.0018 * (u / APEX_U),
        0.0076 * (1.0 - np.clip((u - APEX_U) / (1.0 - APEX_U), 0.0, 1.0) ** 1.25) + 0.0012,
    )
    hb = hb * (0.64 + 0.36 * np.clip(u / 0.08, 0.0, 1.0) ** 0.5)
    return xb, zb, hb

us_b = np.linspace(0.0, 1.0, NU_B)
vs_b = np.linspace(0.0, 1.0, NV_B)
VB = []
for side in (1, -1):
    for u in us_b:
        xb, zc, hh = brow_curve(u)
        for v in vs_b:
            zv = zc - 0.5 * hh + hh * v
            loc, nrm, _, _ = bvh_head.ray_cast(Vector((side * xb, -0.30, zv)), Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * xb, -0.105, zv)); nrm = Vector((0, -1, 0))
            # Ultra-flush dome embedded -0.6mm at edges, +0.95mm peak center -> zero profile overhang!
            dome = -0.00060 + 0.00155 * (math.sin(math.pi * v) ** 0.70) * (0.45 + 0.55 * min(1.0, hh / 0.005))
            VB.append((loc + nrm.normalized() * dome)[:])
VB = np.array(VB)

FB = []
per_b = NU_B * NV_B
for s_i in range(2):
    off_b = s_i * per_b
    for i in range(NU_B - 1):
        for j in range(NV_B - 1):
            q = [off_b + i * NV_B + j, off_b + (i + 1) * NV_B + j, off_b + (i + 1) * NV_B + j + 1, off_b + i * NV_B + j + 1]
            p = VB[q]
            n = np.cross(p[1] - p[0], p[2] - p[0])
            side_s = np.sign(p[:, 0].mean())
            out_dir = np.array([0.35 * side_s, -1.0, 0.2])
            FB.append(q if np.dot(n, out_dir) > 0 else q[::-1])

loc_b = VB @ Mi_b[:3, :3].T + Mi_b[:3, 3]
me_b = bpy.data.meshes.new("Brows_Sculpted_arched_v4")
me_b.from_pydata([tuple(p) for p in loc_b], [], FB)
me_b.materials.append(bpy.data.materials["brow_sculpted"])
me_b.polygons.foreach_set("use_smooth", np.ones(len(me_b.polygons), dtype=bool))
me_b.update()
brow_obj.data = me_b
g_head = brow_obj.vertex_groups.get("Head") or brow_obj.vertex_groups.new(name="Head")
g_head.add(list(range(len(me_b.vertices))), 1.0, 'REPLACE')

rig.data.pose_position = old_pp
bpy.context.view_layer.update()

out_skin = os.path.join(SNAP, "features_after_skin.png")
out_clay = os.path.join(SNAP, "features_after_clay.png")
render_turnaround(out_skin, clay_mode=False, res=384)
render_turnaround(out_clay, clay_mode=True, res=384)

report = {
    "boundary_drift_mm": round(boundary_drift_mm, 6),
    "sym_err": sym_err,
    "lid_verts": len(bpy.data.objects["Lids_almond.002"].data.vertices),
    "lash_verts": len(bpy.data.objects["Lashes_almond.002"].data.vertices),
    "brow_verts": len(brow_obj.data.vertices),
    "after_skin": out_skin,
    "after_clay": out_clay,
}
with open(os.path.join(LOOKDEV, "features_after_report.json"), "w") as f:
    json.dump(report, f, indent=2)
