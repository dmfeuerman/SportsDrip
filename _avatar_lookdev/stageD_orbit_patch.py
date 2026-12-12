import bpy, bmesh, numpy as np, math, sys, importlib
from mathutils import Vector
from mathutils.kdtree import KDTree
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
log = {}
S_IN = globals().get("S_IN", 0.9)
NRING = globals().get("NRING", 9)

h = bpy.data.objects["Head_oval.002"]
me = h.data
kbs = me.shape_keys.key_blocks
n0 = len(me.vertices)
P = np.zeros(n0 * 3); kbs[0].data.foreach_get("co", P); P = P.reshape(-1, 3)
# snapshot old per-vertex data for transfer
KD = {}
for kb in kbs:
    a = np.zeros(n0 * 3); kb.data.foreach_get("co", a); KD[kb.name] = a.reshape(-1, 3) - P
VG = {}
for v in me.vertices:
    for g in v.groups:
        VG.setdefault(v.index, []).append((g.group, g.weight))
uvl = me.uv_layers["UVMap"]
loop_uv = np.zeros(len(me.loops) * 2); uvl.data.foreach_get("uv", loop_uv); loop_uv = loop_uv.reshape(-1, 2)
loop_v = np.zeros(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", loop_v)
vert_uv = np.zeros((n0, 2)); vert_uv[loop_v] = loop_uv
kd_old = KDTree(n0)
for i, p in enumerate(P):
    kd_old.insert(p, i)
kd_old.balance()

nbr = [[] for _ in range(n0)]
for e in me.edges:
    a, b = e.vertices; nbr[a].append(b); nbr[b].append(a)


def frame(Pp, side):
    C = E.C_NEW * np.array([side, 1, 1])
    d = Pp - C
    rho = np.linalg.norm(d, axis=-1)
    u = d / rho[..., None] * np.array([side, 1, 1])
    al, be = E.dir_to_angles(u)
    return C, rho, al, be


def region(side):
    C, rho, al, be = frame(P, side)
    sb, phi = E.s_param(al, be, E.BIG_D)
    fwd = (-(P[:, 1] - C[1])) / np.maximum(rho, 1e-9)
    ok = ((rho < 0.0285) | ((sb < 1.0) & (rho < 0.066) & (fwd > -0.6))) & (P[:, 0] * side > 0.0)
    seed = int(np.argmin(np.linalg.norm(P - (C + np.array([0, 0.0185, 0])), axis=1)))
    reg = np.zeros(n0, bool); st = [seed]
    while st:
        v = st.pop()
        if reg[v] or not ok[v]: continue
        reg[v] = True; st.extend(nbr[v])
    far = int(np.argmax(P[:, 2]))
    comp = np.full(n0, -1); cid = 0
    for v0 in range(n0):
        if reg[v0] or comp[v0] >= 0: continue
        s2 = [v0]; comp[v0] = cid
        while s2:
            v = s2.pop()
            for w in nbr[v]:
                if not reg[w] and comp[w] < 0:
                    comp[w] = cid; s2.append(w)
        cid += 1
    reg |= (~reg) & (comp != comp[far])
    return reg


bm = bmesh.new(); bm.from_mesh(me)
bm.verts.ensure_lookup_table()
tag = bm.verts.layers.int.new("refpass_new")
new_vert_info = []   # (bmvert, position) for transfer
refs = {}
for side in (1, -1):
    reg = region(side)
    bnd = np.zeros(n0, bool)
    for a, b in ((e.verts[0].index, e.verts[1].index) for e in bm.edges):
        if reg[a] != reg[b]:
            bnd[a if reg[a] else b] = True
    interior = reg & ~bnd
    log[f"side{side}"] = dict(region=int(reg.sum()), bnd=int(bnd.sum()), interior=int(interior.sum()))
    refs[side] = ([bm.verts[i] for i in np.where(interior)[0]], [bm.verts[i] for i in np.where(bnd)[0]])
for side in (1, -1):
    del_verts, bnd_verts = refs[side]
    bmesh.ops.delete(bm, geom=del_verts, context='VERTS')
    # faces that only touch boundary verts (all corners boundary) inside region -> delete as well
    # order boundary loop: walk boundary edges (edges with one face) among bnd_verts
    Cc = Vector(tuple(E.C_NEW * np.array([side, 1, 1])))
    bedges = [e for e in bm.edges if e.is_boundary and (e.verts[0].co - Cc).length < 0.075 and (e.verts[1].co - Cc).length < 0.075 and e.verts[0].co.z > 0.66]
    adj = {}
    for e in bedges:
        a, b = e.verts
        adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    # pick largest loop
    seen = set(); loops = []
    for v in adj:
        if v in seen: continue
        loop = [v]; seen.add(v); prev = None; cur = v
        while True:
            nx = [w for w in adj[cur] if w is not prev and w not in seen]
            if not nx: break
            prev, cur = cur, nx[0]; loop.append(cur); seen.add(cur)
        loops.append(loop)
    loops.sort(key=len, reverse=True)
    loop = loops[0]
    log[f"side{side}"]["loops"] = [len(l) for l in loops[:4]]
    LP = np.array([v.co[:] for v in loop])
    C, rho_b, al_b, be_b = frame(LP, side)
    r_b, ph_b = E.polar(al_b, be_b)
    # orient loop so phi increases
    dph = np.unwrap(ph_b)
    if dph[-1] - dph[0] < 0:
        loop = loop[::-1]; LP = LP[::-1]; rho_b = rho_b[::-1]; al_b = al_b[::-1]; be_b = be_b[::-1]; ph_b = ph_b[::-1]; r_b = r_b[::-1]
    B = len(loop)
    # inner ring for each boundary vertex: same polar angle, at s = S_IN of lid zone
    a_in = E.almond_r(ph_b) + S_IN * E.zone_D(ph_b, **E.LID_D)
    rho_in = E.rho_lid(np.full(B, S_IN), ph_b) - 0.0006
    # ring parameters (0 inner .. 1 boundary), denser near inner
    ts = (np.linspace(0, 1, NRING + 1) ** 1.35)[:-1]
    rings = []
    for t in ts:
        r = a_in + (r_b - a_in) * t
        al = E.Q[0] + r * np.cos(ph_b); be = E.Q[1] + r * np.sin(ph_b)
        # radius profile: fold rises quickly above crease then eases into boundary
        up = E.upness(ph_b)
        prof = up * (1 - (1 - t) ** 2.0) + (1 - up) * (1 - (1 - t) ** 1.25)
        rr = rho_in + (rho_b - rho_in) * prof
        dirs = E.omega(al, be); dirs[:, 0] *= side
        rings.append(C + dirs * rr[:, None])
    newv = []
    for ri, R_ in enumerate(rings):
        row = [bm.verts.new(Vector(p)) for p in R_]
        newv.append(row)
        for v, p in zip(row, R_):
            v[tag] = 1
    newv.append(loop)
    for k in range(len(newv) - 1):
        A_, B_ = newv[k], newv[k + 1]
        for j in range(B):
            j2 = (j + 1) % B
            q = [A_[j], A_[j2], B_[j2], B_[j]]
            try:
                f = bm.faces.new(q if side > 0 else q[::-1])
            except ValueError:
                pass
bm.normal_update()
# make normals consistent with neighbours
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
bm.verts.index_update()
bm.to_mesh(me)
me.update()
bm.free()
n1 = len(me.vertices)
log["verts_before"] = n0; log["verts_after"] = n1
# ---- transfer per-vertex data to new verts
isnew = np.zeros(n1, np.int32)
me.attributes["refpass_new"].data.foreach_get("value", isnew)
newidx = np.where(isnew == 1)[0]
V1 = np.zeros(n1 * 3); me.vertices.foreach_get("co", V1); V1 = V1.reshape(-1, 3)
near = np.array([kd_old.find(V1[i])[1] for i in newidx])
kbs = me.shape_keys.key_blocks
basis = np.zeros(n1 * 3); kbs[0].data.foreach_get("co", basis); basis = basis.reshape(-1, 3)
basis[newidx] = V1[newidx]
kbs[0].data.foreach_set("co", basis.ravel())
for kb in kbs[1:]:
    a = np.zeros(n1 * 3); kb.data.foreach_get("co", a); a = a.reshape(-1, 3)
    a[newidx] = basis[newidx] + KD[kb.name][near]
    kb.data.foreach_set("co", a.ravel())
for i, j in zip(newidx, near):
    for g, w in VG.get(int(j), []):
        h.vertex_groups[g].add([int(i)], w, 'REPLACE')
lv1 = np.zeros(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", lv1)
uv1 = np.zeros(len(me.loops) * 2); me.uv_layers["UVMap"].data.foreach_get("uv", uv1); uv1 = uv1.reshape(-1, 2)
m = isnew[lv1] == 1
nearmap = dict(zip(newidx.tolist(), near.tolist()))
uv1[m] = vert_uv[[nearmap[int(v)] for v in lv1[m]]]
me.uv_layers["UVMap"].data.foreach_set("uv", uv1.ravel())
me.update()
log["new_verts"] = int(len(newidx))
bpy.app.driver_namespace["orbit_patch_newidx"] = newidx
