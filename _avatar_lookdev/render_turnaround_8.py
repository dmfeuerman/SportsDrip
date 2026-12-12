"""
Reusable 8-angle turnaround composite renderer (2 rows x 4 cols) matching
the target turnaround camera angles:
  Top row:    0° (Front), 45° (Front-Left 3/4), 90° (Left Profile), 135° (Rear-Left 3/4)
  Bottom row: 180° (Back), 225° (Rear-Right 3/4), 270° (Right Profile), 315° (Front-Right 3/4)
Uses neutral studio lighting so clay and skin shading read clearly from all 8 angles.
"""
import os
import math
import bpy
import numpy as np
from mathutils import Vector

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
OUT_DIR = os.path.join(REPO, "_avatar_lookdev/snapshots")


def render_turnaround(out_png, clay_mode=True, res=384):
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene = bpy.context.scene
    skin = bpy.data.materials.get("skin.041")

    old_cam = scene.camera
    old_res_x, old_res_y = scene.render.resolution_x, scene.render.resolution_y
    old_pct = scene.render.resolution_percentage
    old_file = scene.render.filepath
    old_fmt = scene.render.image_settings.file_format

    old_world_col = None
    old_world_str = None
    if scene.world and scene.world.use_nodes:
        bg = scene.world.node_tree.nodes.get("Background")
        if bg:
            old_world_col = tuple(bg.inputs[0].default_value)
            old_world_str = bg.inputs[1].default_value
            bg.inputs[0].default_value = (0.012, 0.013, 0.015, 1.0)
            bg.inputs[1].default_value = 1.0

    # Temporarily mute colored lookdev lights and add clean neutral 3-point turnaround rig
    old_light_vis = {}
    for o in scene.objects:
        if o.type == 'LIGHT':
            old_light_vis[o.name] = (o.hide_viewport, o.hide_render)
            o.hide_viewport = True
            o.hide_render = True

    tmp_lights = []
    def add_area(name, loc, target_pt, energy, size, color=(1.0, 1.0, 1.0)):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target_pt) - Vector(loc)).normalized().to_track_quat('-Z', 'Y').to_euler()
        tmp_lights.append((lo, ld))

    target = Vector((0.0, -0.020, 1.618))
    add_area("_TA_Key", (-0.9, -1.3, 2.35), target, 70.0, 1.0)
    add_area("_TA_Fill", (1.2, -1.1, 1.75), target, 28.0, 1.4)
    add_area("_TA_BackL", (-1.1, 1.2, 2.25), target, 45.0, 1.2)
    add_area("_TA_BackR", (1.1, 1.2, 2.05), target, 35.0, 1.2)

    old_skin_col = None
    old_skin_rough = None
    old_skin_spec = None
    old_skin_sss = None
    if clay_mode and skin and skin.use_nodes:
        bsdf = skin.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            old_skin_col = tuple(bsdf.inputs["Base Color"].default_value)
            old_skin_rough = bsdf.inputs["Roughness"].default_value
            if "Specular IOR Level" in bsdf.inputs:
                old_skin_spec = bsdf.inputs["Specular IOR Level"].default_value
                bsdf.inputs["Specular IOR Level"].default_value = 0.45
            if "Subsurface Weight" in bsdf.inputs:
                old_skin_sss = bsdf.inputs["Subsurface Weight"].default_value
                bsdf.inputs["Subsurface Weight"].default_value = 0.0
            bsdf.inputs["Base Color"].default_value = (0.14, 0.145, 0.15, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.34

    cam_data = bpy.data.cameras.new("_TA_Cam")
    cam_data.lens = 85.0
    cam_data.clip_start = 0.05
    cam_obj = bpy.data.objects.new("_TA_Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'

    dist = 0.96
    angles_deg = [0, 45, 90, 135, 180, 225, 270, 315]
    tile_paths = []

    for idx, deg in enumerate(angles_deg):
        rad = math.radians(deg)
        cam_pos = Vector((
            target.x + dist * math.sin(rad),
            target.y - dist * math.cos(rad),
            target.z + 0.015,
        ))
        cam_obj.location = cam_pos
        cam_obj.rotation_euler = (target - cam_pos).normalized().to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()

        tp = os.path.join(OUT_DIR, f"_ta_tile_{idx}.png")
        scene.render.filepath = tp
        bpy.ops.render.render(write_still=True)
        tile_paths.append(tp)

    tiles = []
    for tp in tile_paths:
        img = bpy.data.images.load(tp)
        w, h = img.size
        arr = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
        tiles.append(arr)
        bpy.data.images.remove(img)
        os.remove(tp)

    top_row = np.concatenate(tiles[0:4], axis=1)
    bot_row = np.concatenate(tiles[4:8], axis=1)
    grid = np.concatenate([bot_row, top_row], axis=0)

    out_img = bpy.data.images.new("_TA_Grid", width=grid.shape[1], height=grid.shape[0], alpha=True)
    out_img.pixels.foreach_set(grid.ravel())
    out_img.filepath_raw = out_png
    out_img.file_format = 'PNG'
    out_img.save()
    bpy.data.images.remove(out_img)

    # Restore everything cleanly
    scene.camera = old_cam
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    for lo, ld in tmp_lights:
        bpy.data.objects.remove(lo, do_unlink=True)
        bpy.data.lights.remove(ld, do_unlink=True)
    for name, (hv, hr) in old_light_vis.items():
        o = bpy.data.objects.get(name)
        if o:
            o.hide_viewport = hv
            o.hide_render = hr
    scene.render.resolution_x, scene.render.resolution_y = old_res_x, old_res_y
    scene.render.resolution_percentage = old_pct
    scene.render.filepath = old_file
    scene.render.image_settings.file_format = old_fmt
    if old_world_col and scene.world and scene.world.use_nodes:
        bg = scene.world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = old_world_col
            bg.inputs[1].default_value = old_world_str
    if clay_mode and old_skin_col and skin and skin.use_nodes:
        bsdf = skin.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = old_skin_col
            bsdf.inputs["Roughness"].default_value = old_skin_rough
            if old_skin_spec is not None and "Specular IOR Level" in bsdf.inputs:
                bsdf.inputs["Specular IOR Level"].default_value = old_skin_spec
            if old_skin_sss is not None and "Subsurface Weight" in bsdf.inputs:
                bsdf.inputs["Subsurface Weight"].default_value = old_skin_sss

    return out_png
