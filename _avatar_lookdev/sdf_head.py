import numpy as np, json, sys
from skimage import measure

P = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else {}
VOX = P.get("vox", 0.0015)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def ell(X, c, r):
    # approximate ellipsoid SDF
    q = (X - np.array(c)) / np.array(r)
    k0 = np.linalg.norm(q, axis=-1)
    k1 = np.linalg.norm(q / np.array(r), axis=-1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def capsule(X, a, b, r):
    a = np.array(a); b = np.array(b)
    pa = X - a; ba = b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - h[..., None] * ba, axis=-1) - (r[0] + (r[1] - r[0]) * h if isinstance(r, (list, tuple)) else r)


def g(name, default):
    return P.get(name, default)


xs = np.arange(-0.14, 0.14, VOX); ys = np.arange(-0.165, 0.19, VOX); zs = np.arange(0.585, 0.965, VOX)
X = np.stack(np.meshgrid(xs, ys, zs, indexing='ij'), -1).astype(np.float32)
x, y, z = X[..., 0], X[..., 1], X[..., 2]
Xm = X.copy(); Xm[..., 0] = np.abs(x)       # mirrored for symmetric parts

d = ell(X, g("cran_c", [0, 0.020, 0.803]), g("cran_r", [0.099, 0.131, 0.136]))
if "occ_c" in P:
    d = smin(d, ell(X, P["occ_c"], P["occ_r"]), P.get("occ_k", 0.02))
face = ell(X, g("face_c", [0, -0.030, 0.772]), g("face_r", [0.088, 0.073, 0.088]))
d = smin(d, face, 0.02)
jaw = ell(X, g("jaw_c", [0, -0.040, 0.712]), g("jaw_r", [0.070, 0.064, 0.048]))
chin = ell(X, g("chin_c", [0, -0.084, 0.684]), g("chin_r", [0.026, 0.020, 0.019]))
if "jcut" in P:
    y0, z0, sl, kc = P["jcut"]
    pd = ((z0 + sl * (y - y0)) - z) / np.sqrt(1 + sl * sl)
    jaw = smax(jaw, pd, kc); chin = smax(chin, pd, kc)
d = smin(d, jaw, 0.022)
d = smin(d, chin, 0.012)
cheek = ell(Xm, g("cheek_c", [0.057, -0.072, 0.772]), g("cheek_r", [0.030, 0.026, 0.024]))
d = smin(d, cheek, 0.014)
gon = ell(Xm, g("gon_c", [0.060, -0.008, 0.708]), g("gon_r", [0.012, 0.028, 0.020]))
if "jcut" in P:
    gon = smax(gon, pd, kc)
d = smin(d, gon, g("gon_k", 0.016))
Xn = X.copy(); Xn[..., 0] = x / g("neck_sx", 1.08)
neck = capsule(Xn, g("neck_a", [0, 0.036, 0.585]), g("neck_b", [0, 0.018, 0.74]), tuple(g("neck_r", 0.0605)) if isinstance(g("neck_r", 0.0605), list) else g("neck_r", 0.0605))
d = smin(d, neck, g("neck_k", 0.028))
if "nape_a" in P:
    nape = capsule(X, P["nape_a"], P["nape_b"], P["nape_r"])
    d = smin(d, nape, P.get("nape_k", 0.03))
if "col_c" in P:
    col = ell(X, P["col_c"], P["col_r"])
    d = smin(d, col, P.get("col_k", 0.03))
if "muz_c" in P:
    d = smin(d, ell(X, P["muz_c"], P["muz_r"]), P.get("muz_k", 0.012))
brow = capsule(Xm, g("brow_a", [0.0, -0.090, 0.829]), g("brow_b", [0.055, -0.083, 0.829]), g("brow_r", 0.011))
d = smin(d, brow, 0.012)
# nose
nb = capsule(X, g("nose_a", [0, -0.098, 0.809]), g("nose_b", [0, -0.116, 0.766]), g("nose_r", 0.0068))
tip = ell(X, g("tip_c", [0, -0.1155, 0.7615]), g("tip_r", [0.0105, 0.0095, 0.0092]))
ala = ell(Xm, g("ala_c", [0.0120, -0.1055, 0.7535]), g("ala_r", [0.0075, 0.0070, 0.0062]))
nose = smin(smin(nb, tip, g("nose_k1", 0.006)), ala, g("nose_k2", 0.004))
d = smin(d, nose, g("nose_k", 0.006))
# nostrils (small carve under tip)
nos = ell(Xm, g("nos_c", [0.0063, -0.1115, 0.7505]), g("nos_r", [0.0028, 0.0045, 0.0022]))
d = smax(d, -nos, 0.0015)
# lips
Xb = X.copy(); Xb[..., 1] = y - g("lip_bend", 0.0) * x * x
ul = ell(Xb, g("ul_c", [0, -0.1035, 0.7262]), g("ul_r", [0.022, 0.0075, 0.0050]))
ll = ell(Xb, g("ll_c", [0, -0.1015, 0.7155]), g("ll_r", [0.020, 0.0085, 0.0058]))
d = smin(d, ul, g("lip_k", 0.004)); d = smin(d, ll, g("lip_k", 0.004))
fis = np.maximum(np.abs(z - g("fis_z", 0.7213) - g("smile", 0.0009) * (np.abs(x) / 0.025) ** 2) - g("fis_h", 0.00045), np.abs(x) - g("fis_w", 0.025))
fis = np.maximum(fis, (y - g("lip_bend", 0.0) * x * x + g("fis_y", 0.098)))
d = smax(d, -fis, 0.0012)
if "sulc_c" in P:
    d = smax(d, -ell(Xb, P["sulc_c"], P["sulc_r"]), P.get("sulc_k", 0.003))
for it in P.get("adds", []):
    XX = Xm if it.get("mirror") else X
    sh = ell(XX, it["c"], it["r"]) if it["t"] == "ell" else capsule(XX, it["a"], it["b"], it["r"])
    d = smin(d, sh, it["k"])
for it in P.get("carves", []):
    XX = Xm if it.get("mirror") else X
    sh = ell(XX, it["c"], it["r"]) if it["t"] == "ell" else capsule(XX, it["a"], it["b"], it["r"])
    d = smax(d, -sh, it["k"])
# eye sockets: carve so eyeball + lids sit inside
if "eyecarve" in P:
    a, c, pw, grow, gap, R, cy, ylid = P["eyecarve"]
    for s in (1, -1):
        dx = x - 0.041 * s; dz = z - 0.8012; dy = y - cy
        t = np.clip((ylid - y) / 0.010, 0, 1); sc = 1 + grow * t
        e = ((np.abs(dx) / (a * sc)) ** pw + (np.abs(dz) / (c * sc)) ** pw) ** (1 / pw) - 1
        e = e * min(a, c)
        outside = np.sqrt(dx * dx + dy * dy + dz * dz) - (R + gap)
        region = np.maximum(np.maximum(e, -outside), dy)
        d = smax(d, -region, g("eyecarve_k", 0.0010))
else:
    for s in (1, -1):
        sock = ell(X, [0.041 * s, g("sock_y", -0.0745), g("sock_z", 0.8012)], g("sock_r", [0.0228, 0.0215, 0.0198]))
        d = smax(d, -sock, g("sock_k", 0.004))

d[0,:,:]=d[-1,:,:]=d[:,0,:]=d[:,-1,:]=d[:,:,0]=d[:,:,-1]=1.0
verts, faces, normals, _ = measure.marching_cubes(d, 0.0, spacing=(VOX, VOX, VOX))
verts += np.array([xs[0], ys[0], zs[0]])
# drop geometry below 0.60 (inside body neck)
with open(sys.argv[2] if len(sys.argv) > 2 else "/home/claude/work/head_sdf.obj", "w") as f:
    for v in verts:
        f.write("v %.6f %.6f %.6f\n" % tuple(v))
    for t in faces:
        f.write("f %d %d %d\n" % (t[2] + 1, t[1] + 1, t[0] + 1))
print(len(verts), len(faces))
