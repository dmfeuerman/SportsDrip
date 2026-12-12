import bpy, numpy as np
RT = bpy.app.driver_namespace['RT']; sstep = RT['sstep']; ellip = RT['ellip']
S = RT['Sculpt']("Head_oval.002"); bpy.app.driver_namespace['S_head'] = S
log = {}
lv = S.loops_v; fs = S.fstart


def folds(P):
    a = P[lv[fs]]; b = P[lv[fs + 1]]; c = P[lv[fs + 2]]; d = P[lv[fs + 3]]
    fn = np.cross(c - a, d - b); fn /= np.linalg.norm(fn, axis=1)[:, None] + 1e-12
    N = S.normals(P); vn = N[lv[fs]] + N[lv[fs + 1]] + N[lv[fs + 2]] + N[lv[fs + 3]]; vn /= np.linalg.norm(vn, axis=1)[:, None] + 1e-12
    return (fn * vn).sum(1) < 0.2


def region_w(P):
    ax = np.abs(P[:, 0])
    return (1 - sstep(0.035, 0.05, ax)) * sstep(0.69, 0.70, P[:, 2]) * (1 - sstep(0.83, 0.845, P[:, 2])) * sstep(-0.07, -0.085, P[:, 1])


# a) speck / fold cleanup in nose + mouth
for it in range(4):
    f = folds(S.P)
    m = np.zeros(S.n, bool)
    for k in range(4): m[lv[fs[f] + k]] = True
    # dilate once
    mm = m.copy(); mm[S.E[:, 0][m[S.E[:, 1]]]] = True; mm[S.E[:, 1][m[S.E[:, 0]]]] = True
    S.smooth(mm * region_w(S.P), iters=8, lam=0.5, mu=0)
log["folds_left"] = int((folds(S.P) & (region_w(S.P)[lv[fs]] > 0)).sum())

P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
N = S.normals()
front = sstep(0.1, 0.45, -N[:, 1])

# b) straight dorsum: sellion -> supratip
zs, ys = 0.809, -0.1000
zt, yt = 0.770, -0.1288
slope = (yt - ys) / (zt - zs)
yline = ys + (z - zs) * slope
in_z = sstep(zs + 0.004, zs - 0.006, z) * sstep(zt - 0.006, zt + 0.004, z)
wb = 0.0060 + (0.0105 - 0.0060) * np.clip((zs - z) / (zs - zt), 0, 1)
cross = np.clip(1 - (ax / (wb * 1.9)) ** 2, 0, 1) ** 1.6
# midline current depth per z (interpolate)
mid = ax < 0.0015
zz = np.arange(0.76, 0.82, 0.002)
ymid = np.array([P[mid & (np.abs(z - q) < 0.0015) & (y < -0.09), 1].min() if (mid & (np.abs(z - q) < 0.0015) & (y < -0.09)).any() else np.nan for q in zz])
ok = ~np.isnan(ymid)
ymid_v = np.interp(z, zz[ok], ymid[ok])
need = np.clip(ymid_v - yline, 0, None)     # how far midline sits behind the line
dy = -need * cross * in_z * front * (y < -0.085)
S.P[:, 1] += dy
log["dorsum_fill_max_mm"] = round(float(-dy.min() * 1000), 2)

# c) tip: back 1.8 mm and narrow ~12 %
P = S.P; x = P[:, 0]; ax = np.abs(x); y = P[:, 1]; z = P[:, 2]
wtip = ellip(np.c_[ax, y, z], (0, -0.128, 0.762), (0.030, 0.022, 0.020))
S.P[:, 1] += 0.0018 * wtip * (y < -0.11)
wn = ellip(np.c_[ax, y, z], (0, -0.122, 0.764), (0.032, 0.03, 0.018)) * (y < -0.105)
S.P[:, 0] -= x * 0.12 * wn * sstep(0.004, 0.012, ax)

# d) nasal sidewalls / patch-seam cleanup
P = S.P; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
wside = sstep(0.003, 0.009, ax) * (1 - sstep(0.026, 0.034, ax)) * sstep(0.764, 0.772, z) * (1 - sstep(0.80, 0.812, z)) * (y < -0.08)
S.smooth(wside, iters=20, lam=0.5, mu=-0.53)
S.smooth_normal_only(wside, iters=15, lam=0.5)

# e) nostrils: elliptical pockets in the underside, long axes splayed outward
P = S.P; x = P[:, 0]; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
N = S.normals()
under = sstep(0.25, 0.6, -N[:, 2])
ang = np.radians(22.0)
cx, cy = 0.0072, -0.1185
u = (ax - cx) * np.cos(ang) - (y - cy) * np.sin(ang)   # rotate: front ends converge to the tip
v = (ax - cx) * np.sin(ang) + (y - cy) * np.cos(ang)
r2 = (u / 0.0030) ** 2 + (v / 0.0052) ** 2
pocket = np.clip(1 - r2, 0, 1) ** 0.6
band = sstep(0.742, 0.746, z) * (1 - sstep(0.758, 0.762, z))
S.P[:, 2] += 0.0034 * pocket * under * band
log["nostril_verts"] = int(((pocket * under * band) > 0.05).sum())

# f) alar crease: soft groove around the wing
P = S.P; ax = np.abs(P[:, 0]); y = P[:, 1]; z = P[:, 2]
# crease curve in x-z (front view): ellipse arc around ala centre
acx, acz = 0.0150, 0.7555
rr = np.sqrt(((ax - acx) / 0.0072) ** 2 + ((z - acz) / 0.0068) ** 2)
groove = np.exp(-((rr - 1.0) / 0.16) ** 2) * (ax > acx - 0.002) * sstep(-0.095, -0.105, y)
N = S.normals()
S.P -= N * (0.0010 * groove)[:, None]

# g) symmetrize nose region & gentle final smoothing
w = region_w(S.P) * (1 - sstep(0.03, 0.04, np.abs(S.P[:, 0])))
S.smooth_normal_only(w * 0.4, iters=4, lam=0.5)
S.symmetrize(w=np.where(w > 0, 1.0, 0.0), iters=2, f=0.5)
log["folds_end"] = int((folds(S.P) & (region_w(S.P)[lv[fs]] > 0)).sum())
S.commit()
log["profile"] = RT['front_profile'](S.P, xw=0.002, z0=0.74, z1=0.83, dz=0.006)
