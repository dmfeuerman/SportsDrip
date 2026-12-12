import numpy as np, math

DEG = math.pi / 180
R_OLD = 0.01879
C_OLD = np.array([0.03797, -0.07322, 0.80116])
K_EYE = 1.09
R = R_OLD * K_EYE                      # 0.02048
C_NEW = np.array([0.0410, C_OLD[1] - R_OLD + R - 0.004, 0.8012])   # keep cornea front plane
THICK_U = 0.0014
THICK_L = 0.0009
RHO_M = R + 0.0011                     # sphere used to lay out the almond

# almond in eye-local front-view coords (x lateral, z up), metres
XI, XO = -0.0212, 0.0212
ZI, ZO = -0.0010, 0.0010               # inner canthus lower -> ~2.8 deg upward cant
Z_TOP, Z_BOT = 0.0097, -0.0095
KU, KL = 0.20, -0.25                   # peak skew (upper peak medial, lower peak lateral)


def zb(t):
    return ZI + (ZO - ZI) * t


def tau(t, k):
    return t + k * t * (1 - t)


def _peak(k):
    ts = np.linspace(0, 1, 2001)
    return ts[np.argmin(np.abs(tau(ts, k) - 0.5))]


HU = Z_TOP - zb(_peak(KU))
HL = Z_BOT - zb(_peak(KL))


def z_up(t):
    return zb(t) + HU * np.sin(np.pi * tau(t, KU)) ** 0.9


def z_lo(t):
    return zb(t) + HL * np.sin(np.pi * tau(t, KL)) ** 1.1


def x_of(t):
    return XI + (XO - XI) * t


def to_angles(x, z, rho=RHO_M):
    """front-view local (x,z) on sphere rho -> (alpha, beta)"""
    x = np.asarray(x, float); z = np.asarray(z, float)
    yy = np.sqrt(np.clip(rho * rho - x * x - z * z, 1e-12, None))
    alpha = np.arctan2(x, yy)
    beta = np.arcsin(np.clip(z / rho, -1, 1))
    return alpha, beta


def omega(alpha, beta):
    """direction for +x eye (world, front=-y, lateral=+x)"""
    ca = np.cos(alpha); sa = np.sin(alpha); cb = np.cos(beta); sb = np.sin(beta)
    return np.stack([sa * cb, -ca * cb, sb], -1)


def dir_to_angles(d):
    """unit dirs (+x-eye frame) -> alpha,beta"""
    alpha = np.arctan2(d[..., 0], -d[..., 1])
    beta = np.arcsin(np.clip(d[..., 2], -1, 1))
    return alpha, beta


# almond polygon in angle space
NT = 400
_t = np.linspace(0, 1, NT)
AU = np.stack(to_angles(x_of(_t), z_up(_t)), -1)
AL = np.stack(to_angles(x_of(_t), z_lo(_t)), -1)
Q = np.array([0.5 * (AU[0, 0] + AU[-1, 0]), 0.5 * (AU[NT // 2 - 20, 1] + AL[NT // 2 + 20, 1])])
_poly = np.concatenate([AU, AL[::-1][1:-1]])
_phi = np.arctan2(_poly[:, 1] - Q[1], _poly[:, 0] - Q[0])
_rad = np.hypot(_poly[:, 1] - Q[1], _poly[:, 0] - Q[0])
_o = np.argsort(_phi)
_phi_s = np.concatenate([_phi[_o] - 2 * np.pi, _phi[_o], _phi[_o] + 2 * np.pi])
_rad_s = np.concatenate([_rad[_o]] * 3)


def almond_r(phi):
    return np.interp(phi, _phi_s, _rad_s)


def zone_D(phi, up, dn, med, lat):
    c = np.cos(phi); s = np.sin(phi)
    return (lat * np.clip(c, 0, None) ** 2 + med * np.clip(-c, 0, None) ** 2 +
            up * np.clip(s, 0, None) ** 2 + dn * np.clip(-s, 0, None) ** 2)


# lid zone (margin -> crease) in radians of angle-space distance
LID_D = dict(up=17.5 * DEG, dn=17.5 * DEG, med=5 * DEG, lat=7 * DEG)
BIG_D = dict(up=17.5 * DEG, dn=17.5 * DEG, med=13 * DEG, lat=22 * DEG)


def polar(alpha, beta):
    da = alpha - Q[0]; db = beta - Q[1]
    phi = np.arctan2(db, da); r = np.hypot(da, db)
    return r, phi


def s_param(alpha, beta, D):
    r, phi = polar(alpha, beta)
    a = almond_r(phi)
    return (r - a) / zone_D(phi, **D), phi


def upness(phi):
    """1 for upper-lid columns, 0 for lower, smooth through canthi"""
    return 0.5 + 0.5 * np.tanh(np.sin(phi) * 6)


def thick(phi):
    u = upness(phi)
    return THICK_L + (THICK_U - THICK_L) * u


def rho_lid(s, phi):
    """lid outer-surface radius as function of s in [0,1]"""
    s = np.asarray(s, float)
    th = thick(phi)
    # margin roll
    roll = np.clip(s / 0.08, 0, 1)
    roll = 1 - (1 - roll) ** 2
    rho = R + 0.0003 + (th - 0.0003) * roll
    # slight swelling of tarsal plate mid-way, then curl in at crease edge
    rho = rho + 0.00025 * np.sin(np.pi * np.clip(s, 0, 1)) * upness(phi)
    curl = np.clip((s - 0.85) / 0.15, 0, 1)
    rho = rho - 0.0006 * curl ** 2
    return rho
