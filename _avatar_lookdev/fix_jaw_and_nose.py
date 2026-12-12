"""
Clean, hole-free fix on Head_oval.002 ONLY (do not alter eyes, eyebrows, lips, ears, neck, or shoulders):
  1. Widen & Round the Lower Jaw/Chin: soften the narrow V-taper below the cheekbones,
     widen the lower jaw/jaw-angle and chin sides for a fuller, smoother, natural contour.
  2. Smooth & Resculpt the Nose: remove duplicate/degenerate/interior-fin faces on the nose
     centerline without creating holes, make normals consistent, smooth out all dimples/pinching,
     and resculpt a clean continuous bridge, smooth rounded tip, and balanced nostrils.
"""
import os
import sys
import json
import bpy
import bmesh
import numpy as np
from mathutils import Vector

LOOKDEV = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
SNAP = os.path.join(LOOKDEV, "snapshots")
os.makedirs(SNAP, exist_ok=True)
if LOOKDEV not in sys.path:
    sys.path.insert(0, LOOKDEV)

from refpass_tools import Sculpt, sstep, ellip
from render_turnaround_8 import render_turnaround

rig = bpy.data.objects["BaseAvatar_Rig"]
head = bpy.data.objects["Head_oval.002"]

rig.data.pose_position = 'REST'
bpy.context.view_layer.update()

# ============================================================================
# 0. CLEAN DUPLICATE / DEGENERATE NOSE CENTERLINE FACES (NO HOLES!)
# ============================================================================
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = head
head.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')

bm = bmesh.from_edit_mesh(head.data)
bm.verts.ensure_lookup_table()
bm.faces.ensure_lookup_table()

# 0a. Dissolve degenerate zero-area faces & tiny edges on the nose
bpy.ops.mesh.select_all(action='DESELECT')
for v in bm.verts:
    if abs(v.co.x) < 0.004 and v.co.y < -0.102 and 0.755 < v.co.z < 0.812:
        v.select = True
bmesh.update_edit_mesh(head.data)
bpy.ops.mesh.dissolve_degenerate(threshold=0.00015)

# 0b. Remove only true interior faces (select_interior_faces) on the nose
bm = bmesh.from_edit_mesh(head.data)
bm.faces.ensure_lookup_table()
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.mesh.select_interior_faces()
for f in bm.faces:
    if f.select:
        c = f.calc_center_median()
        if not (abs(c.x) < 0.005 and c.y < -0.100 and 0.755 < c.z < 0.812):
            f.select = False
bmesh.update_edit_mesh(head.data)
bpy.ops.mesh.delete(type='FACE')

# 0c. Recalculate outside normals on the nose
bm = bmesh.from_edit_mesh(head.data)
bm.faces.ensure_lookup_table()
bpy.ops.mesh.select_all(action='DESELECT')
for f in bm.faces:
    c = f.calc_center_median()
    if abs(c.x) < 0.020 and c.y < -0.098 and 0.752 < c.z < 0.814:
        f.select = True
bmesh.update_edit_mesh(head.data)
bpy.ops.mesh.normals_make_consistent(inside=False)

bpy.ops.object.mode_set(mode='OBJECT')

# ============================================================================
# 1. WIDEN & ROUND THE LOWER JAW / CHIN (below cheekbones z=0.678..0.764)
# ============================================================================
Sh = Sculpt("Head_oval.002")
P = Sh.P
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)

not_lips = 1.0 - (
    (1.0 - sstep(0.026, 0.036, ax))
    * sstep(0.708, 0.716, z)
    * (1.0 - sstep(0.746, 0.756, z))
    * (y < -0.082)
)

w_jaw_wide = (
    sstep(0.682, 0.696, z)
    * (1.0 - sstep(0.744, 0.766, z))
    * sstep(0.018, 0.042, ax)
    * (1.0 - sstep(0.005, 0.038, y))
    * not_lips
)
jaw_bell = np.sin(np.pi * np.clip((z - 0.682) / (0.766 - 0.682), 0.0, 1.0)) ** 0.85
P[:, 0] += np.sign(x) * (0.0036 * jaw_bell * w_jaw_wide)
P[:, 1] -= 0.0014 * jaw_bell * w_jaw_wide * (1.0 - sstep(-0.055, -0.020, y))

x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_chin_sides = (
    sstep(0.680, 0.688, z)
    * (1.0 - sstep(0.708, 0.720, z))
    * sstep(0.006, 0.018, ax)
    * (1.0 - sstep(0.034, 0.048, ax))
    * (y < -0.065)
)
P[:, 0] += np.sign(x) * (0.0019 * w_chin_sides)
w_chin_tip = np.exp(-((ax / 0.014) ** 2)) * (1.0 - sstep(0.685, 0.694, z)) * (y < -0.085)
P[:, 2] += 0.0007 * w_chin_tip

x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_jaw_smooth = (
    sstep(0.680, 0.690, z)
    * (1.0 - sstep(0.750, 0.770, z))
    * sstep(0.020, 0.035, ax)
    * (1.0 - sstep(0.005, 0.035, y))
    * not_lips
)
Sh.smooth_normal_only(w_jaw_smooth * 0.9, iters=14, lam=0.35)

# ============================================================================
# 2. SMOOTH & RESCULPT THE NOSE (ERASE DIMPLES, DENTS & PINCHING)
# ============================================================================
x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
w_nose_all = (
    sstep(0.750, 0.756, z)
    * (1.0 - sstep(0.806, 0.816, z))
    * (1.0 - sstep(0.015, 0.024, ax))
    * sstep(-0.096, -0.107, y)
)

Sh.smooth(w_nose_all, iters=16, lam=0.40, mu=0.0, keep_boundary=True)
Sh.smooth_normal_only(w_nose_all, iters=14, lam=0.38)

x = P[:, 0]; y = P[:, 1]; z = P[:, 2]; ax = np.abs(x)
t_bridge = np.clip((z - 0.766) / (0.806 - 0.766), 0.0, 1.0)
w_bridge_spine = (
    np.exp(-((ax / 0.0065) ** 2))
    * sstep(0.764, 0.772, z)
    * (1.0 - sstep(0.802, 0.812, z))
    * sstep(-0.100, -0.110, y)
)
P[:, 1] -= 0.0014 * w_bridge_spine * (1.0 - 0.35 * t_bridge)

w_tip = ellip(np.column_stack([ax, y, z]), [0.0, -0.123, 0.765], [0.0095, 0.0095, 0.0080])
P[:, 1] -= 0.0016 * w_tip
P[:, 2] += 0.0005 * w_tip

w_ala = ellip(np.column_stack([ax, y, z]), [0.0135, -0.113, 0.7575], [0.0055, 0.0075, 0.0060])
P[:, 0] += np.sign(x) * 0.0007 * w_ala
P[:, 1] -= 0.0009 * w_ala

Sh.smooth_normal_only(w_nose_all * 0.8, iters=10, lam=0.32)

# Enforce X-axis symmetry without collapsing centerline
sym_mask = (np.abs(Sh.P[:, 0]) > 0.0008).astype(float)
sym_mask[Sh.boundary] = 0.0
Sh.symmetrize(w=sym_mask, iters=2, f=0.5)

Sh.commit()
head_sym_err = Sh.sym_error()
head.data.polygons.foreach_set("use_smooth", np.ones(len(head.data.polygons), dtype=bool))
head.data.update()

# Restore POSE mode for rendering
rig.data.pose_position = 'POSE'
bpy.context.view_layer.update()

out_skin = os.path.join(SNAP, "jaw_nose_turnaround_skin.png")
out_clay = os.path.join(SNAP, "jaw_nose_turnaround_clay.png")
render_turnaround(out_skin, clay_mode=False, res=384)
render_turnaround(out_clay, clay_mode=True, res=384)

scene = bpy.context.scene
old_cam = scene.camera
old_rx, old_ry = scene.render.resolution_x, scene.render.resolution_y
old_fp = scene.render.filepath

cam_d = bpy.data.cameras.new("_CloseCam")
cam_d.lens = 85.0
cam_o = bpy.data.objects.new("_CloseCam", cam_d)
scene.collection.objects.link(cam_o)
target = Vector((0.0, -0.020, 1.615))
cam_pos = Vector((0.0, -0.52, 1.620))
cam_o.location = cam_pos
cam_o.rotation_euler = (target - cam_pos).normalized().to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam_o
scene.render.resolution_x = 512
scene.render.resolution_y = 512
closeup_png = os.path.join(SNAP, "jaw_nose_closeup.png")
scene.render.filepath = closeup_png
bpy.context.view_layer.update()
bpy.ops.render.render(write_still=True)

scene.camera = old_cam
scene.render.resolution_x, scene.render.resolution_y = old_rx, old_ry
scene.render.filepath = old_fp
bpy.data.objects.remove(cam_o, do_unlink=True)
bpy.data.cameras.remove(cam_d, do_unlink=True)

with open(os.path.join(LOOKDEV, "jaw_nose_report.json"), "w") as f:
    json.dump({
        "head_verts": len(head.data.vertices),
        "head_shape_keys": [k.name for k in head.data.shape_keys.key_blocks],
        "head_sym_err": head_sym_err,
        "closeup": closeup_png,
        "after_skin": out_skin,
        "after_clay": out_clay,
    }, f, indent=2)
