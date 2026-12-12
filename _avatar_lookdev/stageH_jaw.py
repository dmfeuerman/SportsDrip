import bpy, numpy as np
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']; ellip = RT['ellip']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
log = {}
P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
N = S.normals()

# 1) chin forward and slightly rounder (apex under lower lip)
CH_DY = globals().get("CH_DY", -0.0085)
w = ellip(np.c_[ax, y, z], (0, -0.098, 0.684), (0.030, 0.030, 0.021))
S.P[:, 1] += CH_DY * w
# keep sulcus depth: pull sulcus band back a little where the chin grab bled into it
P = S.P; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
sul = np.exp(-((z - 0.7005) / 0.0030) ** 2) * (1 - sstep(0.016, 0.028, ax)) * (y < -0.08)
S.P[:, 1] += 0.0012 * sul

# 2) jaw border lift -> V/U taper in front, ~122 deg gonial angle in profile
P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
N = S.normals()
zb = 0.665 + 0.038 * np.clip((ax - 0.022) / 0.050, 0, 1.0) ** 1.1
L = np.clip(zb - 0.666, 0, None)
f = 1 - sstep(0.672, zb + 0.026, z)
f *= sstep(0.012, 0.026, ax)
neckfront = sstep(-0.042, -0.016, y) * (1 - sstep(0.044, 0.060, ax))
f *= 1 - neckfront
f *= 1 - ((np.abs(N[:, 0]) > 0.8) & (z < 0.668))
f *= (1 - sstep(-0.012, 0.028, y)) * sstep(0.652, 0.662, z)
f *= 1 - (N[:, 1] > 0.35)
S.P[:, 2] += L * f
log["lift_max_mm"] = round(float((L * f).max() * 1000), 2)

# 3) taper lower cheeks into the jaw (front view), keep cheekbones
P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
tap = 0.0045 * np.exp(-((z - 0.705) / 0.018) ** 2) * sstep(0.045, 0.075, ax) * (y < 0.03) * sstep(0.66, 0.675, z)
S.P[:, 0] -= np.sign(x) * tap

# 4) clean the submental plane / neck transition and the jaw border
P = S.P; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
wj = sstep(0.655, 0.665, z) * (1 - sstep(0.71, 0.73, z)) * (y < 0.04) * (1 - sstep(0.085, 0.095, ax))
wj *= 1 - np.exp(-((z - 0.7005) / 0.004) ** 2) * (ax < 0.03)      # protect sulcus
S.smooth(wj, iters=20, lam=0.5, mu=-0.53)
S.smooth_normal_only(wj, iters=10, lam=0.5)
S.relax_tangent(wj, iters=8, lam=0.5)
S.symmetrize(w=np.where(wj > 0, 1.0, 0.0), iters=2, f=0.5)
S.commit()
log["profile"] = RT['front_profile'](S.P, xw=0.0015, z0=0.655, z1=0.73, dz=0.005)
