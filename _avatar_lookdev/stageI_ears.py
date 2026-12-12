import bpy, numpy as np, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
log = {}
o = bpy.data.objects["Head_Ears_Sculpted"]; me = o.data
n = len(me.vertices)
V = np.zeros(n * 3); me.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
Li = np.where(V[:, 0] > 0)[0]; Ri = np.where(V[:, 0] < 0)[0]
L = V[Li]; R = V[Ri]
# index correspondence check: rigid fit of mirrored L onto R using order
Lm = L * np.array([-1, 1, 1])
def procrustes(A, B):
    ca, cb = A.mean(0), B.mean(0)
    H = (A - ca).T @ (B - cb); U, s, Vt = np.linalg.svd(H)
    Rm = Vt.T @ U.T
    if np.linalg.det(Rm) < 0:
        Vt[-1] *= -1; Rm = Vt.T @ U.T
    res = np.linalg.norm((A - ca) @ Rm.T + cb - B, axis=1)
    return res
res = procrustes(Lm, R)
log["order_corr_resid_mm"] = [round(float(np.median(res)) * 1000, 3), round(float(res.max()) * 1000, 3)]

TILT_T = globals().get("TILT_T", 18.0)      # deg, top tilted back (profile)
LEAN_T = globals().get("LEAN_T", 22.0)      # deg, top flared out (front view)
TOP, BOT = 0.832, 0.748
YC = globals().get("YC", 0.021)
EMBED = globals().get("EMBED", 0.0022)

c = L.mean(0)
U, s, Vt = np.linalg.svd(L - c)
ax_long = Vt[0] if Vt[0][2] > 0 else -Vt[0]
tilt = math.degrees(math.atan2(ax_long[1], ax_long[2]))
lean = math.degrees(math.atan2(ax_long[0], ax_long[2]))
log["tilt_before"] = round(tilt, 1); log["lean_before"] = round(lean, 1)


def rot_x(a):
    a = math.radians(a); return np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])


def rot_y(a):
    a = math.radians(a); return np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])


# rotate about x by -(tilt - TILT_T): positive rotation about +x moves +y toward +z ... we want to reduce tilt
d_tilt = tilt - TILT_T
d_lean = LEAN_T - lean
R1 = rot_y(d_lean) @ rot_x(d_tilt)
Lr = (L - L.mean(0)) @ R1.T
nrm = np.linalg.svd(Lr)[2][2]
if nrm[0] < 0: nrm = -nrm
flare = math.degrees(math.atan2(-nrm[1], nrm[0]))
log["flare_before"] = round(flare, 1)
FLARE_T = globals().get("FLARE_T", None)
ya = math.radians(-(FLARE_T - flare)) if FLARE_T is not None else 0.0
rot_z = np.array([[math.cos(ya), -math.sin(ya), 0], [math.sin(ya), math.cos(ya), 0], [0, 0, 1]])
Rm = rot_z @ R1
A = L[np.argsort(L[:, 0])[: max(10, len(L) // 10)]].mean(0)   # medial root anchor
L2 = (L - A) @ Rm.T
# check resulting angles
c2 = L2.mean(0); U2, s2, Vt2 = np.linalg.svd(L2 - c2)
a2 = Vt2[0] if Vt2[0][2] > 0 else -Vt2[0]
log["tilt_after"] = round(math.degrees(math.atan2(a2[1], a2[2])), 1)
log["lean_after"] = round(math.degrees(math.atan2(a2[0], a2[2])), 1)
n2 = Vt2[2] if Vt2[2][0] > 0 else -Vt2[2]
log["flare_after"] = round(math.degrees(math.atan2(-n2[1], n2[0])), 1)
k = (TOP - BOT) / (L2[:, 2].max() - L2[:, 2].min())
L2 *= k
log["scale"] = round(k, 3)
# place: z range, y centre
L2[:, 2] += BOT - L2[:, 2].min()
L2[:, 1] += YC - 0.5 * (L2[:, 1].min() + L2[:, 1].max())
# x: root anchor EMBED inside head surface
head = bpy.data.objects[globals().get("HEADNAME", "Head_oval.002")]
dg = bpy.context.evaluated_depsgraph_get()
bvh = BVHTree.FromObject(head, dg)
root = L2[np.argsort(L2[:, 0])[: max(10, len(L2) // 10)]]
rc = root.mean(0)
hit = bvh.ray_cast(Vector((0.3, rc[1], rc[2])), Vector((-1, 0, 0)), 1.0)
xs = hit[0].x if hit[0] is not None else 0.10
# shift so most medial 10% centroid sits EMBED inside skin
L2[:, 0] += (xs - EMBED) - rc[0]
log["head_x_at_root"] = round(xs, 4)
# ensure the front-most (tragus) side is anchored too: report min distance of medial verts to skin
V2 = V.copy()
V2[Li] = L2
V2[Ri] = L2[np.arange(len(Li))] * np.array([-1, 1, 1]) if len(Li) == len(Ri) else V2[Ri]
me.vertices.foreach_set("co", V2.ravel()); me.update()
log["bbL"] = [L2.min(0).round(4).tolist(), L2.max(0).round(4).tolist()]
# white Color attribute for flat base colour
if "Color" not in me.color_attributes:
    ca = me.color_attributes.new("Color", 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set("color", np.ones(len(me.loops) * 4))

result = log
