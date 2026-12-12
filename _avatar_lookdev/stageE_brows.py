import bpy, numpy as np, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
log = {}
o = bpy.data.objects["Brows_Sculpted"]
head = bpy.data.objects[globals().get("HEAD", "Head_oval.002")]
dg = bpy.context.evaluated_depsgraph_get()
bvh = BVHTree.FromObject(head, dg)       # rest pose evaluated (pose_position REST)
Mw = np.array(o.matrix_world); Mi = np.linalg.inv(Mw)
vg_names = [g.name for g in o.vertex_groups]
log["vg"] = vg_names; log["mw_identity"] = bool(np.allclose(Mw, np.eye(4), atol=1e-6))

NU, NV = 48, 7
A = globals().get("APEX_U", 0.62)


def curve(u):
    x = 0.0195 + 0.0550 * u
    zo = globals().get("ZOFF", 0.0); ar = globals().get("ARCH", 0.0070)
    z = zo + np.where(u <= A, 0.8285 + ar * np.sin(0.5 * np.pi * u / A),
                 0.8285 + ar - 0.0105 * np.clip((u - A) / (1 - A), 0, 1) ** 1.35)
    hk = globals().get("HK", 1.0)
    h = hk * np.where(u <= A, 0.0088 - 0.0018 * u / A,
                 0.0070 * (1 - np.clip((u - A) / (1 - A), 0, 1) ** 1.25) + 0.0008)
    # rounded/feathered inner head
    h = h * (0.55 + 0.45 * np.clip(u / 0.06, 0, 1) ** 0.5)
    return x, z, h


us = np.linspace(0, 1, NU)
vs = np.linspace(0, 1, NV)
V = []
for side in (1, -1):
    for u in us:
        x, zc, hh = curve(u)
        # slight tilt: lower edge follows orbit, upper edge a touch flatter
        for v in vs:
            z = zc - hh * 0.5 + hh * v
            orig = Vector((side * x, -0.30, z))
            loc, nrm, idx, dist = bvh.ray_cast(orig, Vector((0, 1, 0)), 1.0)
            if loc is None:
                loc = Vector((side * x, -0.1, z)); nrm = Vector((0, -1, 0))
            dome = -0.0003 + 0.0016 * (math.sin(math.pi * v) ** 0.6) * (0.35 + 0.65 * min(1.0, hh / 0.004))
            p = loc + nrm.normalized() * dome
            V.append(p[:])
V = np.array(V)
F = []
per = NU * NV
for s_i, side in enumerate((1, -1)):
    off = s_i * per
    for i in range(NU - 1):
        for j in range(NV - 1):
            q = [off + i * NV + j, off + (i + 1) * NV + j, off + (i + 1) * NV + j + 1, off + i * NV + j + 1]
            F.append(q)
# orient: face normal should point toward -y (front)
Fo = []
for q in F:
    p = V[q]
    n = np.cross(p[1] - p[0], p[2] - p[0])
    side = np.sign(p[:, 0].mean())
    out = np.array([0.35 * side, -1.0, 0.2])
    Fo.append(q if np.dot(n, out) > 0 else q[::-1])
loc = V @ Mi[:3, :3].T + Mi[:3, 3]
me = bpy.data.meshes.new("Brows_Sculpted_refpass")
me.from_pydata([tuple(p) for p in loc], [], Fo)
me.materials.append(bpy.data.materials["brow_sculpted"])
me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
me.update()
old = o.data
o.data = me
for g in o.vertex_groups:
    g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
log["verts"] = len(me.vertices)

g = o.vertex_groups.get("Head") or o.vertex_groups.new(name="Head")
g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
