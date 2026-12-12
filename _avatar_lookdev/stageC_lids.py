import bpy, numpy as np, math, sys, importlib, bmesh
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
log = {}
NU = 44
NL = 40
S_RINGS = np.array([0.0, 0.03, 0.08, 0.15, 0.24, 0.35, 0.47, 0.6, 0.72, 0.83, 0.91, 0.97, 1.0, 1.07])


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------- columns
tu = np.linspace(0, 1, NU + 1)
tl = np.linspace(1, 0, NL + 1)[1:-1]
col_t = np.concatenate([tu, tl])
col_up = np.concatenate([np.ones(NU + 1, bool), np.zeros(NL - 1, bool)])
xm = E.x_of(col_t)
zm = np.where(col_up, E.z_up(col_t), E.z_lo(col_t))
am, bm = E.to_angles(xm, zm)
rm, phm = E.polar(am, bm)
# canthus columns: phi from neighbours is ill-defined only if r=0; fine here
Dm = E.zone_D(phm, **E.LID_D)
M = len(col_t)
K = len(S_RINGS)

# blink: meeting line
z_meet = E.z_lo(col_t) + 0.22 * (E.z_up(col_t) - E.z_lo(col_t))
_, b_meet = E.to_angles(xm, z_meet)
_, b_u = E.to_angles(xm, E.z_up(col_t))
_, b_l = E.to_angles(xm, E.z_lo(col_t))
dB = np.where(col_up, b_meet - b_u, b_meet - b_l)


def lid_angles(s, extra_dbeta=0.0):
    r = rm[None, :] + s[:, None] * Dm[None, :]
    a = E.Q[0] + r * np.cos(phm)[None, :]
    b = E.Q[1] + r * np.sin(phm)[None, :] + extra_dbeta
    return a, b


def lid_rho(s):
    S2 = np.repeat(s[:, None], M, 1)
    PH = np.repeat(phm[None, :], K, 0)
    rho = E.rho_lid(np.clip(S2, 0, 1), PH)
    over = np.clip((S2 - 1.0) / 0.07, 0, 1)
    rho = rho - 0.0005 * over
    return rho


def blink_f(s):
    return 1.0 - sstep(0.5, 1.0, s)


def build_side(side, closed=False):
    a, b = lid_angles(S_RINGS)
    rho = lid_rho(S_RINGS)
    if closed:
        b = b + (blink_f(S_RINGS)[:, None] * dB[None, :])
    C = E.C_NEW * np.array([side, 1, 1])
    w = E.omega(a, b) * rho[..., None]
    w[..., 0] *= side
    return C + w  # K x M x 3


def lid_faces(offset, side):
    F = []
    for k in range(K - 1):
        for j in range(M):
            j2 = (j + 1) % M
            q = [offset + k * M + j, offset + k * M + j2, offset + (k + 1) * M + j2, offset + (k + 1) * M + j]
            F.append(q if side > 0 else q[::-1])
    return F


# ---------------- caruncle (small ellipsoid at inner corner)
def caruncle(side, nu=10, nv=8):
    a0, b0 = E.to_angles(E.XI + 0.0012, E.ZI - 0.0004)
    d = E.omega(np.array(a0), np.array(b0))
    ta = E.omega(np.array(a0 + 0.01), np.array(b0)) - d; ta /= np.linalg.norm(ta)
    tb = np.cross(d, ta); tb /= np.linalg.norm(tb)
    cen = d * (E.R + 0.0002)
    V = []
    for i in range(1, nv):
        th = math.pi * i / nv
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            p = cen + ta * (0.0019 * math.sin(th) * math.cos(ph)) + tb * (0.0015 * math.sin(th) * math.sin(ph)) + d * (0.0007 * math.cos(th))
            V.append(p)
    V.append(cen + d * 0.0007); V.append(cen - d * 0.0007)
    V = np.array(V)
    V[:, 0] *= side
    V += E.C_NEW * np.array([side, 1, 1])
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


# ---------------- lashes (upper): wedge ribbon following upper margin, with outer flick
def lash_geo(side, closed=False):
    t = np.linspace(0.05, 0.985, 44)
    ext = np.zeros(0)
    tt = np.concatenate([t, ext])
    x = E.x_of(np.clip(tt, 0, 1)); z = E.z_up(np.clip(tt, 0, 1))
    # extrapolate flick beyond outer canthus: continue outward and up
    beyond = tt > 1
    x = np.where(beyond, E.XO + (tt - 1) * 0.0125, x)
    z = np.where(beyond, E.ZO + (tt - 1) ** 1.3 * 0.020 + (tt - 1) * 0.004, z)
    a_m, b_m = E.to_angles(np.clip(x, -0.0215, 0.0215), z)
    r_m, ph = E.polar(a_m, b_m)
    D = E.zone_D(ph, **E.LID_D)
    width = 0.12 + 0.26 * np.clip(tt, 0, 1) ** 1.4
    lift = 0.0009 + 0.0011 * np.clip(tt, 0, 1) ** 1.2
    rows = []
    for sfrac, dl in ((0.004, 0.00012), (0.0, None), (1.0, 0.00012)):
        s = np.where(sfrac == 1.0, width, sfrac) if True else None
        r = r_m + s * D
        aa = E.Q[0] + r * np.cos(ph); bb = E.Q[1] + r * np.sin(ph)
        if closed:
            # same shift as lid tarsal at the margin
            zmt = E.z_lo(np.clip(tt, 0, 1)) + 0.22 * (E.z_up(np.clip(tt, 0, 1)) - E.z_lo(np.clip(tt, 0, 1)))
            _, bmt = E.to_angles(E.x_of(np.clip(tt, 0, 1)), zmt)
            _, bup = E.to_angles(E.x_of(np.clip(tt, 0, 1)), E.z_up(np.clip(tt, 0, 1)))
            bb = bb + (bmt - bup)
        sr = np.clip(s, 0, 1)
        rho = E.rho_lid(sr, ph) + (dl if dl is not None else lift)
        # beyond canthus: keep a sensible radius
        rho = np.where(beyond, E.R + E.THICK_U + (dl if dl is not None else lift), rho)
        w = E.omega(aa, bb) * rho[:, None]
        rows.append(w)
    V = np.concatenate(rows)
    V[:, 0] *= side
    V += E.C_NEW * np.array([side, 1, 1])
    n = len(tt)
    F = []
    for r0, r1 in ((0, 1), (1, 2), (2, 0)):
        for j in range(n - 1):
            F.append([r0 * n + j, r0 * n + j + 1, r1 * n + j + 1, r1 * n + j])
    # end caps
    F.append([0, n, 2 * n]); F.append([n - 1, 3 * n - 1, 2 * n - 1])
    return V, F


def orient_by_majority(V, F, centre):
    """flip all faces if most point towards centre (winding is consistent by construction)"""
    sc = 0.0
    for f in F:
        p = V[f]
        nrm = np.cross(p[1] - p[0], p[2] - p[0])
        sc += np.sign(np.dot(nrm, p.mean(0) - centre))
    return F if sc >= 0 else [f[::-1] for f in F]


def make_mesh(name, V, F, mats, mat_idx=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in V], [], [list(map(int, f)) for f in F])
    for m in mats:
        me.materials.append(bpy.data.materials[m])
    if mat_idx is not None:
        me.polygons.foreach_set("material_index", np.asarray(mat_idx, np.int32))
    me.update()
    return me


def eye_ff_affine(side):
    o = bpy.data.objects["Eyes.002"]; kb = o.data.shape_keys.key_blocks
    n = len(kb[0].data); Mw = np.array(o.matrix_world)
    B = np.zeros(n * 3); kb[0].data.foreach_get("co", B); B = B.reshape(-1, 3)
    F = np.zeros(n * 3); kb["frameFem"].data.foreach_get("co", F); F = F.reshape(-1, 3)
    Bw = B @ Mw[:3, :3].T + Mw[:3, 3]; Fw = F @ Mw[:3, :3].T + Mw[:3, 3]
    s = Bw[:, 0] * side > 0
    X = np.c_[Bw[s], np.ones(s.sum())]
    T = np.linalg.lstsq(X, Fw[s], rcond=None)[0]
    return T


def apply_aff(T, V):
    return np.c_[V, np.ones(len(V))] @ T


def install(objname, Vb, keys, F, mats, mat_idx=None):
    o = bpy.data.objects[objname]
    Mw = np.array(o.matrix_world); Mi = np.linalg.inv(Mw)
    loc = lambda W: W @ Mi[:3, :3].T + Mi[:3, 3]
    old = o.data
    me = make_mesh(old.name.split("_hi")[0] + "_refpass", loc(Vb), F, mats, mat_idx)
    me.uv_layers.new(name="UVMap")
    uv = np.full(len(me.loops) * 2, 0.5); me.uv_layers[0].data.foreach_set("uv", uv)
    ca = me.color_attributes.new("Color", 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set("color", np.ones(len(me.loops) * 4))
    o.data = me
    o.shape_key_add(name="Basis", from_mix=False)
    for kname, W in keys:
        kb = o.shape_key_add(name=kname, from_mix=False)
        kb.data.foreach_set("co", loc(W).ravel())
        kb.value = 0.0
    for p in me.polygons:
        p.use_smooth = True
    return me


# ---- assemble lids
V_all = []; F_all = []; MI = []
VL = {}; VLc = {}
off = 0
blinkmask = {}
parts = []
for side in (1, -1):
    Vo = build_side(side).reshape(-1, 3)
    Vc = build_side(side, closed=True).reshape(-1, 3)
    F = lid_faces(0, side)
    F = orient_by_majority(Vo, F, E.C_NEW * np.array([side, 1, 1]))
    F = [[i + off for i in f] for f in F]
    parts.append(("lid", side, off, Vo, Vc, F))
    off += len(Vo)
for side in (1, -1):
    V, F = caruncle(side)
    F = orient_by_majority(V, F, V.mean(0))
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
# frameFem
Vff = Vb.copy()
for side in (1, -1):
    T = eye_ff_affine(side)
    m = Vb[:, 0] * side > 0
    Vff[m] = apply_aff(T, Vb[m])
if bpy.data.materials.get("caruncle") is None:
    cm = bpy.data.materials.new("caruncle"); cm.diffuse_color = (0.86, 0.52, 0.52, 1)
    cm.use_nodes = True
    bs = cm.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (0.86, 0.52, 0.52, 1); bs.inputs["Roughness"].default_value = 0.5
install("Lids_almond.002", Vb, [("eyeBlinkLeft", Vclosed[1]), ("eyeBlinkRight", Vclosed[-1]), ("frameFem", Vff)], F_all, ["skin.041", "caruncle"], mi)

# ---- lashes
LV = []; LF = []; LVc = {1: None, -1: None}
off = 0; segs = []
for side in (1, -1):
    V, F = lash_geo(side); Vc, _ = lash_geo(side, closed=True)
    # wedge is closed: orient faces away from its own spine
    n_ = len(V) // 3
    spine = (V[:n_] + V[n_:2 * n_] + V[2 * n_:]) / 3
    sc = 0.0
    for f in F[:3 * (n_ - 1)]:
        p = V[f]; j = f[0] % n_
        sc += np.sign(np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p.mean(0) - spine[j]))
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
    T = eye_ff_affine(side); m = LVb[:, 0] * side > 0
    LVff[m] = apply_aff(T, LVb[m])
install("Lashes_almond.002", LVb, [("eyeBlinkLeft", LVcl[1]), ("eyeBlinkRight", LVcl[-1]), ("frameFem", LVff)], LF, ["lash.008"])
for nm in ("Lids_almond.002", "Lashes_almond.002"):
    ob = bpy.data.objects[nm]; ob.hide_render = False; ob.hide_viewport = False
log["lid_verts"] = len(bpy.data.objects["Lids_almond.002"].data.vertices)
log["lash_verts"] = len(bpy.data.objects["Lashes_almond.002"].data.vertices)
