import bpy, numpy as np
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
log = {}
W = 0.0335
ZF0 = 0.7213


def core_w(P):
    ax = np.abs(P[:, 0]); z = P[:, 2]
    return (1 - sstep(0.036, 0.052, ax)) * sstep(0.690, 0.699, z) * (1 - sstep(0.742, 0.7475, z)) * (P[:, 1] < -0.07)


# 1) flatten existing lips
P = S.P; N = S.normals()
w0 = core_w(P) * sstep(0.15, 0.4, -N[:, 1])
for k in range(3):
    S.smooth(w0, iters=25, lam=0.5, mu=-0.53)
    S.smooth_normal_only(w0, iters=10, lam=0.5)

# 2) envelope + arch + reliefs as a y height field
P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
N = S.normals()
kz = np.array([0.686, 0.694, 0.700, 0.708, 0.716, 0.7213, 0.728, 0.736, 0.742, 0.748])
ky = np.array([-0.1010, -0.1026, -0.1032, -0.1046, -0.1060, -0.1068, -0.1077, -0.1082, -0.1076, -0.1062])
env = np.interp(z, kz, ky) + x * x / (2 * 0.050)

xr = np.clip(ax / W, 0, 1.6)
zf = ZF0 - 0.0010 * np.clip(ax / W, 0, 1.2) ** 2
# upper lip height incl. cupid's bow
Hu = 0.0072 * np.clip(1 - np.clip(ax / W, 0, 1) ** 2.2, 0, 1) ** 0.6
Hu = Hu - 0.0011 * np.exp(-(x / 0.0030) ** 2) + 0.0005 * np.exp(-((ax - 0.0065) / 0.0030) ** 2)
Hu = np.maximum(Hu, 0.0004)
zu = zf + Hu
Hl = 0.0094 * np.clip(1 - np.clip(ax / W, 0, 1) ** 2, 0, 1) ** 0.55
Hl = np.maximum(Hl, 0.0004)
zl = zf - Hl
lat = np.clip(1 - (ax / W) ** 2, 0, 1)
Au = 0.0033 * lat ** 0.8
Al = 0.0027 * lat ** 0.9 * (1 + 0.15 * np.exp(-((ax - 0.007) / 0.006) ** 2))
tu = np.clip((z - zf) / np.maximum(zu - zf, 1e-5), 0, 1)
tl = np.clip((zf - z) / np.maximum(zf - zl, 1e-5), 0, 1)
inU = (z >= zf) & (z <= zu)
inL = (z < zf) & (z >= zl)
relief = np.zeros(S.n)
relief -= np.where(inU, Au * np.sin(np.pi * tu ** 0.8) ** 0.9, 0)
relief -= np.where(inL, Al * np.sin(np.pi * tl ** 0.9) ** 0.85, 0)
# vermilion border roll (white roll) on the upper lip
relief -= 0.00035 * lat ** 0.5 * np.exp(-((z - zu) / 0.0007) ** 2)
# fissure
fade_lat = 1 - sstep(W - 0.002, W + 0.004, ax)
relief += 0.0013 * np.exp(-((z - zf) / 0.0008) ** 2) * fade_lat
# soft commissures (no pinch)
relief += 0.0007 * np.exp(-((ax - W) / 0.0022) ** 2 - ((z - zf) / 0.0022) ** 2)
# philtrum: columns + dimple between upper border and subnasale
zph0 = zu; zph1 = 0.7465
tph = np.clip((z - zph0) / np.maximum(zph1 - zph0, 1e-4), 0, 1)
inph = (z > zph0) & (z < zph1)
colx = 0.0047 + 0.0014 * (1 - tph)
ph = 0.00055 * np.exp(-((ax - colx) / 0.0016) ** 2) - 0.00035 * np.exp(-(x / 0.0022) ** 2)
relief -= np.where(inph, ph * np.sin(np.pi * np.clip(tph * 0.9 + 0.1, 0, 1)) ** 0.5, 0)
# mentolabial sulcus
zs = 0.7005 + 0.003 * np.clip(ax / 0.024, 0, 1.3) ** 2
relief += 0.0019 * np.exp(-((z - zs) / 0.0029) ** 2) * (1 - sstep(0.018, 0.030, ax))

front = sstep(0.1, 0.35, -N[:, 1]) * (y < -0.07)
c_env = (1 - sstep(0.016, 0.050, ax)) * sstep(0.684, 0.702, z) * (1 - sstep(0.738, 0.7485, z))
c_rel = (1 - sstep(0.040, 0.052, ax)) * sstep(0.686, 0.694, z) * (1 - sstep(0.744, 0.7485, z))
target = y + c_env * (env - y) + relief * c_rel
wt = front
S.P[:, 1] = y + (target - y) * wt
log["moved_max_mm"] = round(float(np.abs((target - y) * wt).max() * 1000), 2)
# light relax for even spacing, then symmetrize
S.relax_tangent(wt * c_rel, iters=6, lam=0.4)
S.symmetrize(w=np.where(wt * np.maximum(c_env, c_rel) > 0, 1.0, 0.0), iters=2, f=0.5)
S.commit()
log["profile"] = RT['front_profile'](S.P, xw=0.0015, z0=0.684, z1=0.75, dz=0.003)
