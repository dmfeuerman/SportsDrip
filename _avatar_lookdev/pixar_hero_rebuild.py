"""
Full Pixar / Fortnite Hero Head, Recessed Ellipsoid-Matched Eyes/Lids/Lashes,
Masculine Brows, Tucked Ears & Seamless Neck/Shoulder Welds (v9)
"""
import os
import json
import math
import bpy
import bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"

# Target recessed Pixar eyeball centers & X/Z radius in REST pose
EYE_CX = 0.0345
EYE_CY_TARGET = -0.0696   # True ellipsoid center Y (front pole at ~-0.0834, recessed cleanly inside brow!)
EYE_CZ = 0.8012
EYE_R_TARGET = 0.0198     # Expressive Pixar eyeball X/Z radius


def _smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _gauss(x, mu, sigma):
    d = (x - mu) / sigma
    return math.exp(-0.5 * d * d)


def weld_neck_shoulder_seam():
    """
    Bidirectionally weld all matching boundary vertices between Body_neck.002 and
    Body_shoulders.002 (eliminating the two black shoulder cracks completely!).
    """
    bn = bpy.data.objects.get("Body_neck.002")
    bs = bpy.data.objects.get("Body_shoulders.002")
    if not bn or not bs:
        return 0

    bm_n = bmesh.new()
    bm_n.from_mesh(bn.data)
    bm_s = bmesh.new()
    bm_s.from_mesh(bs.data)

    mw_n = bn.matrix_world.copy()
    mwi_n = mw_n.inverted()
    mw_s = bs.matrix_world.copy()
    mwi_s = mw_s.inverted()

    n_bverts = [(v.index, mw_n @ v.co) for v in bm_n.verts if v.is_boundary and (mw_n @ v.co).z < 0.64]
    s_bverts = [(v.index, mw_s @ v.co) for v in bm_s.verts if v.is_boundary and (mw_s @ v.co).z > 0.45]

    kd_s = KDTree(len(s_bverts))
    for i, (_, wco) in enumerate(s_bverts):
        kd_s.insert(wco, i)
    kd_s.balance()

    kd_n = KDTree(len(n_bverts))
    for i, (_, wco) in enumerate(n_bverts):
        kd_n.insert(wco, i)
    kd_n.balance()

    n_targets = {}
    s_targets = {}
    welded = 0

    # Pass 1: every neck boundary vertex snaps to midpoint with nearest shoulder boundary vertex
    for vi_n, w_n in n_bverts:
        w_s, k_s, dist = kd_s.find(w_n)
        if dist < 0.025:
            vi_s = s_bverts[k_s][0]
            mid = 0.5 * (w_n + w_s)
            n_targets[vi_n] = mid
            if vi_s not in s_targets:
                s_targets[vi_s] = mid
            welded += 1

    # Pass 2: any remaining shoulder boundary vertex near the neck snaps to its nearest neck boundary vertex
    for vi_s, w_s in s_bverts:
        if vi_s in s_targets:
            continue
        w_n, k_n, dist = kd_n.find(w_s)
        if dist < 0.025:
            vi_n = n_bverts[k_n][0]
            target = n_targets.get(vi_n, w_n)
            s_targets[vi_s] = target
            welded += 1

    bm_n.free()
    bm_s.free()

    def _apply_world_targets(obj, targets, mw, mwi):
        if not targets:
            return
        me = obj.data
        deltas = {}
        for vi, w_tgt in targets.items():
            cur_local = me.vertices[vi].co.copy()
            new_local = mwi @ w_tgt
            deltas[vi] = new_local - cur_local
            me.vertices[vi].co = new_local
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                for vi, d in deltas.items():
                    kb.data[vi].co += d
        me.update()

    _apply_world_targets(bn, n_targets, mw_n, mwi_n)
    _apply_world_targets(bs, s_targets, mw_s, mwi_s)
    return welded


def sample_live_neck_top_ring():
    bn = bpy.data.objects.get("Body_neck.002")
    bm = bmesh.new()
    bm.from_mesh(bn.data)
    pts = [bn.matrix_world @ v.co for v in bm.verts if v.is_boundary and (bn.matrix_world @ v.co).z > 0.64]
    bm.free()

    cx = 0.0
    cy = 0.5 * (min(p.y for p in pts) + max(p.y for p in pts))
    bins = [[] for _ in range(360)]
    for p in pts:
        ang = math.atan2(p.y - cy, p.x - cx)
        deg = int(math.floor((ang + math.pi) / (2.0 * math.pi) * 360.0)) % 360
        r = math.hypot(p.x - cx, p.y - cy)
        bins[deg].append((r, p.z))

    raw_r = [None] * 360
    raw_z = [None] * 360
    for d in range(360):
        if bins[d]:
            top_pt = max(bins[d], key=lambda item: item[1])
            raw_r[d] = top_pt[0]
            raw_z[d] = top_pt[1]

    valid = [d for d in range(360) if raw_r[d] is not None]
    for d in range(360):
        if raw_r[d] is None:
            prev_d = max([v for v in valid if v < d], default=valid[-1] - 360)
            next_d = min([v for v in valid if v > d], default=valid[0] + 360)
            t = (d - prev_d) / max(1, (next_d - prev_d))
            raw_r[d] = raw_r[prev_d % 360] * (1.0 - t) + raw_r[next_d % 360] * t
            raw_z[d] = raw_z[prev_d % 360] * (1.0 - t) + raw_z[next_d % 360] * t

    sym_r = [0.0] * 360
    sym_z = [0.0] * 360
    for d in range(360):
        ang = -math.pi + (d + 0.5) / 360.0 * 2.0 * math.pi
        m_ang = math.atan2(math.sin(ang), -math.cos(ang))
        md = int(math.floor((m_ang + math.pi) / (2.0 * math.pi) * 360.0)) % 360
        sym_r[d] = 0.5 * (raw_r[d] + raw_r[md])
        sym_z[d] = 0.5 * (raw_z[d] + raw_z[md])

    smooth_r = [0.0] * 360
    for d in range(360):
        acc = 0.0
        for k in range(-4, 5):
            acc += sym_r[(d + k) % 360]
        smooth_r[d] = acc / 9.0

    return (cx, cy, sym_r, sym_z, smooth_r)


def _sample_ring(arr, ang):
    u = ((ang + math.pi) / (2.0 * math.pi)) * 360.0 - 0.5
    i0 = int(math.floor(u)) % 360
    i1 = (i0 + 1) % 360
    f = u - math.floor(u)
    return arr[i0] * (1.0 - f) + arr[i1] * f


def measure_and_align_eyes():
    """
    Align Eyes.002, Iris.002, Pupils.002 idempotently to the target Pixar socket position
    and return the EXACT measured eyeball ellipsoid parameters (cx, cy, cz, rx, ry, rz)
    so Lids and Lashes wrap 100% flush with zero floating gap!
    """
    eyes_o = bpy.data.objects.get("Eyes.002")
    if not eyes_o:
        return (EYE_CX, EYE_CY_TARGET, EYE_CZ, EYE_R_TARGET, 0.0138, EYE_R_TARGET)

    hv = eyes_o.hide_viewport
    eyes_o.hide_viewport = False
    bpy.context.view_layer.update()

    pos_pts = [eyes_o.matrix_world @ v.co for v in eyes_o.data.vertices if (eyes_o.matrix_world @ v.co).x > 0.005]
    cur_cx = 0.5 * (min(p.x for p in pos_pts) + max(p.x for p in pos_pts))
    cur_cy = 0.5 * (min(p.y for p in pos_pts) + max(p.y for p in pos_pts))
    cur_cz = 0.5 * (min(p.z for p in pos_pts) + max(p.z for p in pos_pts))
    cur_rx = 0.5 * (max(p.x for p in pos_pts) - min(p.x for p in pos_pts))
    cur_ry = 0.5 * (max(p.y for p in pos_pts) - min(p.y for p in pos_pts))
    cur_rz = 0.5 * (max(p.z for p in pos_pts) - min(p.z for p in pos_pts))
    eyes_o.hide_viewport = hv

    r_scale = EYE_R_TARGET / max(0.01, cur_rz)
    need_move = (
        abs(cur_cx - EYE_CX) > 0.0002
        or abs(cur_cy - EYE_CY_TARGET) > 0.0002
        or abs(cur_cz - EYE_CZ) > 0.0002
        or abs(r_scale - 1.0) > 0.004
    )

    if need_move:
        for name in ["Eyes.002", "Iris.002", "Pupils.002"]:
            o = bpy.data.objects.get(name)
            if not o:
                continue
            ohv = o.hide_viewport
            o.hide_viewport = False
            bpy.context.view_layer.update()
            mw = o.matrix_world.copy()
            mwi = mw.inverted()

            def _xform(vlist):
                for v in vlist:
                    w = mw @ v.co
                    sgn = 1.0 if w.x >= 0.0 else -1.0
                    old_c = Vector((sgn * cur_cx, cur_cy, cur_cz))
                    new_c = Vector((sgn * EYE_CX, EYE_CY_TARGET, EYE_CZ))
                    rel = (w - old_c) * r_scale
                    v.co = mwi @ (new_c + rel)

            _xform(o.data.vertices)
            if o.data.shape_keys:
                for kb in o.data.shape_keys.key_blocks:
                    _xform(kb.data)
            o.data.update()
            o.hide_viewport = ohv

        cur_rx *= r_scale
        cur_ry *= r_scale
        cur_rz *= r_scale
        cur_cx = EYE_CX
        cur_cy = EYE_CY_TARGET
        cur_cz = EYE_CZ

    return (cur_cx, cur_cy, cur_cz, cur_rx, cur_ry, cur_rz)


def refine_pixar_ears():
    """
    Idempotently position & tuck Head_Ears_Sculpted to match DCBFBBF1:
    top aligned with brow/upper-eye line (z ~ 0.818), bottom with nose base (z ~ 0.754),
    and upper helix tucked neatly closer to the temples.
    """
    ear_o = bpy.data.objects.get("Head_Ears_Sculpted")
    if not ear_o:
        return
    hv = ear_o.hide_viewport
    ear_o.hide_viewport = False
    bpy.context.view_layer.update()

    mw = ear_o.matrix_world.copy()
    mwi = mw.inverted()
    pos_pts = [mw @ v.co for v in ear_o.data.vertices if (mw @ v.co).x > 0.01]
    if not pos_pts:
        ear_o.hide_viewport = hv
        return

    cur_z_min = min(p.z for p in pos_pts)
    cur_z_max = max(p.z for p in pos_pts)
    cur_x_max = max(p.x for p in pos_pts)
    cur_x_min = min(p.x for p in pos_pts)

    target_z_min = 0.754
    target_z_max = 0.818
    target_x_max = 0.1055

    # Idempotent check
    if abs(cur_z_max - target_z_max) < 0.0015 and abs(cur_x_max - target_x_max) < 0.0015:
        ear_o.hide_viewport = hv
        return

    z_scale = (target_z_max - target_z_min) / max(0.01, (cur_z_max - cur_z_min))
    x_span = max(0.005, cur_x_max - cur_x_min)
    target_x_span = max(0.012, target_x_max - cur_x_min)
    x_scale = target_x_span / x_span

    def _xform(vlist):
        for v in vlist:
            w = mw @ v.co
            sgn = 1.0 if w.x >= 0.0 else -1.0
            ax = abs(w.x)
            # Tuck upper half slightly closer to skull so ear doesn't flare outward at the top
            t_z = max(0.0, min(1.0, (w.z - cur_z_min) / max(0.01, (cur_z_max - cur_z_min))))
            new_z = target_z_min + (w.z - cur_z_min) * z_scale
            tuck = 1.0 - 0.14 * (t_z ** 1.4)
            new_ax = cur_x_min + (ax - cur_x_min) * x_scale * tuck
            v.co = mwi @ Vector((sgn * new_ax, w.y, new_z))

    _xform(ear_o.data.vertices)
    if ear_o.data.shape_keys:
        for kb in ear_o.data.shape_keys.key_blocks:
            _xform(kb.data)
    ear_o.data.update()
    ear_o.hide_viewport = hv


def _eval_pixar_hero_point(theta, iz, N_Z, neck_ring, eye_params, face_shape="oval", nose_shape="default"):
    ncx, ncy, sym_r, sym_z, smooth_r = neck_ring
    eye_cx, eye_cy, eye_cz, eye_rx, eye_ry, eye_rz = eye_params

    fs_jaw_w = {"oval": 0.0, "round": 0.0065, "square": 0.0105, "heart": -0.0065}[face_shape]
    fs_cheek_w = {"oval": 0.0, "round": 0.0070, "square": 0.0020, "heart": 0.0040}[face_shape]
    fs_chin_w = {"oval": 0.0, "round": 0.0045, "square": 0.0080, "heart": -0.0055}[face_shape]
    fs_chin_y = {"oval": 0.0, "round": -0.0015, "square": 0.0018, "heart": 0.0015}[face_shape]
    fs_fore_w = {"oval": 0.0, "round": 0.0020, "square": 0.0030, "heart": 0.0035}[face_shape]

    ns_bridge_y = {"default": 0.0, "straight": 0.0024, "broad": 0.0005}[nose_shape]
    ns_tip_y = {"default": 0.0, "straight": 0.0018, "broad": 0.0005}[nose_shape]
    ns_tip_z = {"default": 0.0, "straight": -0.0018, "broad": -0.0008}[nose_shape]
    ns_width = {"default": 1.0, "straight": 0.92, "broad": 1.26}[nose_shape]
    ns_ala_w = {"default": 1.0, "straight": 0.94, "broad": 1.26}[nose_shape]

    z_neck_top = _sample_ring(sym_z, theta)
    r_neck_exact = _sample_ring(sym_r, theta)
    # Clean seamless overlap collar (eliminates tiny dark chord dots along neck seam!)
    if iz == 0:
        r_bot = r_neck_exact - 0.0002
        return (ncx + r_bot * math.cos(theta), ncy + r_bot * math.sin(theta), z_neck_top - 0.0055)
    if iz == 1:
        r_rim = r_neck_exact + 0.00075
        return (ncx + r_rim * math.cos(theta), ncy + r_rim * math.sin(theta), z_neck_top + 0.0008)

    z_top = 0.928
    t_lin = (iz - 1) / float(N_Z - 2)
    if t_lin <= 0.06:
        s = t_lin / 0.06
        z = (z_neck_top + 0.0008) + (0.682 - (z_neck_top + 0.0008)) * s
    elif t_lin <= 0.80:
        s = (t_lin - 0.06) / 0.74
        z = 0.682 + (0.844 - 0.682) * s
    else:
        s = (t_lin - 0.80) / 0.20
        z = 0.844 + (z_top - 0.844) * math.sin(s * math.pi * 0.5)

    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    back_fac = max(0.0, st)
    side_fac = abs(ct)
    front_w = _smoothstep(0.28, -0.28, st)

    # =========================================================================
    # 1. HANDSOME PIXAR / FORTNITE HERO HEAD ENVELOPE (Fuller Jaw, Clean Vertical Sides)
    # =========================================================================
    cy_head = 0.015
    z_eq = 0.826

    dz = max(0.0, min(0.9995, (z - z_eq) / (z_top - z_eq)))
    dome_x = (max(0.0, 1.0 - (dz ** 2.18))) ** (1.0 / 2.18)
    dome_f = (max(0.0, 1.0 - (dz ** 2.24))) ** (1.0 / 2.24)
    dome_b = (max(0.0, 1.0 - (dz ** 2.08))) ** (1.0 / 2.08)

    u_face = max(0.0, min(1.0, (z - 0.682) / (z_eq - 0.682)))
    # Fuller masculine lower jaw & vertical temple-to-jaw sides matching DCBFBBF1
    lower_x = (
        0.068
        + 0.0245 * _smoothstep(0.00, 0.86, u_face)
        + 0.0030 * _gauss(z, 0.776, 0.028)
        + 0.0022 * _gauss(z, 0.836, 0.030)
        + 0.0040 * _gauss(z, 0.728, 0.026)
        + fs_cheek_w * _gauss(z, 0.774, 0.028)
        + fs_jaw_w * _gauss(z, 0.722, 0.024)
        + fs_fore_w * _gauss(z, 0.822, 0.028)
    )
    rx_base = lower_x * dome_x

    jaw_line_z = 0.688 + 0.036 * (side_fac ** 1.85)
    jaw_shelf = _smoothstep(jaw_line_z - 0.018, jaw_line_z + 0.020, z)

    # Smooth forward depth framing the recessed eyeball (eye front pole at y = -0.0834)
    face_depth = (
        0.1075
        + 0.0032 * _smoothstep(0.740, 0.830, z)
        + 0.0042 * _gauss(z, 0.854, 0.028)
        + 0.0035 * _gauss(z, 0.698, 0.018)
    )
    ry_front = (0.056 * (1.0 - jaw_shelf) + face_depth * jaw_shelf) * dome_f

    occ_curve = _smoothstep(0.710, 0.805, z)
    nuchal_dip = -0.0042 * _gauss(z, 0.734, 0.026)
    ry_back = (0.076 * (1.0 - occ_curve) + 0.110 * occ_curve + nuchal_dip) * dome_b

    # Handsome soft-squared jaw angle + gently structured chin (no weak V-taper)
    gonion_mask = _gauss(side_fac, 0.84, 0.22) * _gauss(z, 0.726, 0.022)
    chin_taper_zone = _gauss(z, 0.696, 0.022)
    corner_fac = (side_fac ** 1.45) * (front_fac ** 0.75)
    v_taper = (0.0018 - fs_chin_w * 0.60) * chin_taper_zone * corner_fac

    rx_eff = rx_base - v_taper * front_w + (0.0038 + fs_jaw_w * 0.45) * gonion_mask * front_w

    y_pow = 0.90
    y_front_val = cy_head - ry_front * (front_fac ** y_pow) if front_fac > 0.0 else cy_head
    y_back_val = cy_head + ry_back * back_fac

    x = rx_eff * ct
    y = y_front_val if st < 0.0 else y_back_val

    # =========================================================================
    # 2. SEAMLESS NECK BLEND
    # =========================================================================
    if z < 0.742:
        r_neck_raw = r_neck_exact + 0.00075
        r_neck_sm = _sample_ring(smooth_r, theta) + 0.00075
        raw_w = 1.0 - _smoothstep(z_neck_top, z_neck_top + 0.016, z)
        r_neck = r_neck_raw * raw_w + r_neck_sm * (1.0 - raw_w)
        fwd_neck = 0.0055 * _smoothstep(z_neck_top + 0.004, 0.698, z) * front_fac
        nx = ncx + r_neck * ct
        ny = ncy + r_neck * st - fwd_neck

        z_lo = (jaw_line_z - 0.020) * front_w + 0.674 * (1.0 - front_w)
        z_hi = (jaw_line_z + 0.014) * front_w + 0.738 * (1.0 - front_w)
        head_w = _smoothstep(z_lo, z_hi, z)
        x = nx * (1.0 - head_w) + x * head_w
        y = ny * (1.0 - head_w) + y * head_w

    # =========================================================================
    # 3. PIXAR / FORTNITE HERO FACIAL FEATURES (Matching DCBFBBF1)
    # =========================================================================
    if st < -0.02 and 0.678 < z < 0.895:
        ex = abs(x)
        fmask = _smoothstep(-0.02, -0.28, st)

        # --- 3A. Strong, Softly Squared Pixar Chin + Clean Labiomental Dip ---
        chin_x = math.exp(-0.5 * (ex / (0.0315 + fs_chin_w * 0.55)) ** 2.6)
        chin_z = _gauss(z, 0.6995, 0.0145)
        y -= (0.0102 + fs_chin_y) * chin_x * chin_z * fmask

        lm_x = math.exp(-0.5 * (ex / 0.021) ** 2.2)
        lm_z = _gauss(z, 0.7148, 0.0052)
        y += 0.0048 * lm_x * lm_z * fmask

        # --- 3B. Warm, Friendly Pixar Lips (Compact Width, Fuller Lower Lip, Subtle Smile) ---
        lip_w = 0.0228
        if ex < 0.042 and 0.708 < z < 0.755:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.6)) if u_x < 1.8 else 0.0
            smile_lift = 0.0026 * (min(1.18, u_x) ** 2.2)

            # Upper lip with crisp Cupid's bow & subtle central tubercle
            bow_z_shift = -0.0018 * _gauss(ex, 0.0, 0.0034) + 0.0016 * _gauss(ex, 0.0060, 0.0035)
            ul_center_z = 0.7330 + bow_z_shift + smile_lift * 0.75
            ul_z = _gauss(z, ul_center_z, 0.0038)
            tubercle = 1.0 + 0.20 * _gauss(ex, 0.0, 0.0046)
            y -= 0.0090 * lip_env * tubercle * ul_z * fmask

            # Fuller, rounded lower lip
            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.84)) ** 2.3))
            ll_center_z = 0.7240 + smile_lift * 0.80
            ll_z = _gauss(z, ll_center_z, 0.0046)
            y -= 0.0094 * ll_env * ll_z * fmask

            # Crisp warm smile parting seam (centered at z=0.7290 for avatarRig.ts lip tint!)
            seam_z_curve = 0.7290 + smile_lift
            seam_z = _gauss(z, seam_z_curve, 0.0015)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 0.98)) ** 3.0))
            y += 0.0072 * seam_env * seam_z * fmask

            # Soft smile corner dimples
            corner_dimple = _gauss(ex, 0.0238, 0.0032) * _gauss(z, 0.7318, 0.0032)
            y += 0.0036 * corner_dimple * fmask

            # Subtle philtrum columns
            if ex < 0.016 and 0.736 < z < 0.754:
                phil_z = _gauss(z, 0.7445, 0.0054)
                y += 0.0016 * _gauss(ex, 0.0, 0.0034) * phil_z * fmask
                y -= 0.0010 * _gauss(ex, 0.0058, 0.0026) * phil_z * fmask

        # --- 3C. Iconic Pixar / Fortnite Stylized Nose (Rounded Tip, Defined Bridge, Cute Alae) ---
        tip_z = 0.7608 + ns_tip_z
        if ex < 0.036 and 0.744 < z < 0.818:
            # Gentle nasion dip between the eyes
            nasion = _gauss(ex, 0.0, 0.0105) * _gauss(z, 0.8065, 0.0068)
            y += 0.0052 * nasion * fmask

            # Clean straight-to-softly-sculpted bridge
            if z >= tip_z - 0.006:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.806 - tip_z)))
                br_prof = (1.0 - t_br) ** (0.82 if nose_shape == "straight" else 0.94)
                top_fade = 1.0 - _smoothstep(0.796, 0.812, z)
                bot_fade = _smoothstep(tip_z - 0.006, tip_z + 0.004, z)
                bridge_w = (0.0080 * (1.0 - t_br) + 0.0062 * t_br) * ns_width
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.3))
                br_proj = (0.0128 + ns_bridge_y * (1.0 - 0.3 * t_br) + ns_tip_y * (1.0 - t_br))
                y -= br_proj * br_prof * br_x * top_fade * bot_fade * fmask

                wall_w = (0.0138 * (1.0 - t_br) + 0.0108 * t_br) * ns_width
                wall_x = math.exp(-0.5 * ((ex / wall_w) ** 2.0))
                y -= 0.0048 * (1.0 - 0.55 * t_br) * wall_x * top_fade * bot_fade * fmask

            # Softly rounded Pixar nose tip bulb (broader & rounder, not pointy!)
            tip_w = 0.0098 * ns_width
            tip_h = 0.0096
            d_tip = math.hypot(ex / tip_w, (z - tip_z) / tip_h)
            if d_tip < 2.3:
                tip_bump = math.exp(-0.5 * (d_tip ** 2.1))
                y -= (0.0068 + ns_tip_y * 0.40) * tip_bump * fmask

            # Distinct, softly rounded nostril wings (alae)
            ala_cx = 0.0122 * ns_ala_w
            ala_cz = 0.7574
            ala_rx = 0.0056 * ns_ala_w
            ala_rz = 0.0056
            d_ala = math.hypot((ex - ala_cx) / ala_rx, (z - ala_cz) / ala_rz)
            if d_ala < 2.4:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.1))
                y -= (0.0112 + 0.0018 * (ns_ala_w - 1.0)) * ala_bump * fmask
                x += math.copysign(0.0022 * ns_ala_w * ala_bump * fmask, x)

            # Columella + clean underside shadow
            col_w = 0.0042 * ns_width
            col_z = _gauss(z, 0.7544, 0.0042)
            col_x = math.exp(-0.5 * ((ex / col_w) ** 2.0))
            y -= 0.0066 * col_x * col_z * fmask

            # Crisp alar crease framing the nostril wing
            crease_x = _gauss(ex, ala_cx + 0.0052 * ns_ala_w, 0.0022)
            crease_z = _gauss(z, 0.7580, 0.0046)
            y += 0.0038 * crease_x * crease_z * fmask

            # Subtle recessed nostril openings underneath
            nost_x = _gauss(ex, 0.0076 * ns_ala_w, 0.0025)
            nost_z = _gauss(z, 0.7528, 0.0020)
            y += 0.0065 * nost_x * nost_z * fmask
            z += 0.0012 * nost_x * nost_z * fmask

        # --- 3D. Smooth Youthful Pixar Cheeks ---
        cheek_x = _gauss(ex, 0.044, 0.026)
        cheek_z = _gauss(z, 0.768, 0.026)
        y -= (0.0042 + fs_cheek_w * 0.30) * cheek_x * cheek_z * fmask

        # --- 3E. Clean Open Recessed Eye Socket (NEVER clips eyeball, lids, or lashes!) ---
        # Soft orbital depression framing the recessed eye cleanly
        orb_dx = (ex - eye_cx) / 0.0255
        orb_dz = (z - (eye_cz + 0.0015)) / 0.0165
        orb_r = math.hypot(orb_dx, orb_dz)
        if orb_r < 2.3:
            orb_depth = math.exp(-0.5 * (orb_r ** 2.2))
            y += 0.0075 * orb_depth * fmask

        # Wide, clean socket pocket BEHIND the ellipsoid eyeball + concentric lids
        dx_e = (ex - eye_cx) / 0.0202
        dz_e = (z - eye_cz) / 0.0128
        r_e = math.hypot(dx_e, dz_e)
        if r_e < 2.0:
            ap_recess = math.exp(-0.5 * (r_e ** 3.4))
            y += 0.0240 * ap_recess * fmask

        # Guarantee the head skin inside the socket sits cleanly behind the eyeball & lids
        # (never pulling skin forward over the iris or concentric eyelids!)
        enclose_ell = ((ex - eye_cx) / (eye_rx + 0.0015)) ** 2 + ((z - eye_cz) / (eye_rz + 0.0015)) ** 2
        if enclose_ell < 1.0 and r_e > 1.05:
            y_ell_front = eye_cy - (eye_ry + 0.0005) * math.sqrt(max(0.0, 1.0 - enclose_ell))
            enclose_w = _smoothstep(1.05, 1.35, r_e) * fmask
            if enclose_w > 0.0 and y > y_ell_front:
                y = y * (1.0 - enclose_w) + y_ell_front * enclose_w

        # --- 3F. Soft, Handsome Pixar Brow Ridge ---
        brow_arch_z = 0.8185 + 0.0028 * _gauss(ex, 0.040, 0.016) - 0.0014 * _gauss(ex, 0.0, 0.012)
        brow_ridge = _gauss(z, brow_arch_z, 0.0085) * math.exp(-0.5 * ((ex / 0.058) ** 2.4))
        y -= 0.0058 * brow_ridge * fmask

    return (x, y, z)


def build_pixar_hero_head_mesh(name, neck_ring, eye_params, face_shape="oval", nose_shape="default", N_TH=112, N_Z=104):
    eye_cx, eye_cy, eye_cz, eye_rx, eye_ry, eye_rz = eye_params
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()

    ring_verts = []
    for iz in range(N_Z):
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_pixar_hero_point(theta, iz, N_Z, neck_ring, eye_params, face_shape=face_shape, nose_shape=nose_shape)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            v = bm.verts.new(co)
            row.append(v)
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.015, 0.928))

    for iz in range(N_Z - 1):
        r0 = ring_verts[iz]
        r1 = ring_verts[iz + 1]
        for it in range(N_TH):
            it_n = (it + 1) % N_TH
            f = bm.faces.new((r0[it], r0[it_n], r1[it_n], r1[it]))
            f.smooth = True

    top_row = ring_verts[N_Z - 1]
    for it in range(N_TH):
        it_n = (it + 1) % N_TH
        f = bm.faces.new((top_row[it], top_row[it_n], crown_v))
        f.smooth = True

    # Smooth ONLY cheeks/jaw/forehead/cranium — keep eye socket, nose, and lips crisp!
    smooth_targets = []
    for iz in range(3, N_Z - 1):
        for v in ring_verts[iz]:
            ex = abs(v.co.x)
            if ex < 0.0005:
                continue
            if v.co.y < -0.055:
                if abs(ex - eye_cx) < 0.024 and abs(v.co.z - eye_cz) < 0.016:
                    continue
                if ex < 0.022 and 0.745 < v.co.z < 0.806:
                    continue
                if ex < 0.032 and 0.712 < v.co.z < 0.742:
                    continue
            smooth_targets.append(v)
    if smooth_targets:
        bmesh.ops.smooth_vert(bm, verts=smooth_targets, factor=0.32, use_axis_x=True, use_axis_y=True, use_axis_z=False)
        bmesh.ops.smooth_vert(bm, verts=smooth_targets, factor=0.22, use_axis_x=True, use_axis_y=True, use_axis_z=False)

    # Exact X-axis symmetry
    for iz in range(N_Z):
        row = ring_verts[iz]
        row[0].co.x = 0.0
        row[N_TH // 2].co.x = 0.0
        for it in range(1, N_TH // 2):
            v_pos = row[it]
            v_neg = row[N_TH - it]
            ax = 0.5 * (abs(v_pos.co.x) + abs(v_neg.co.x))
            ay = 0.5 * (v_pos.co.y + v_neg.co.y)
            az = 0.5 * (v_pos.co.z + v_neg.co.z)
            v_pos.co = Vector((ax, ay, az))
            v_neg.co = Vector((-ax, ay, az))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.5 + math.atan2(co.x, -(co.y - 0.015)) / (2.0 * math.pi)
            v = (co.z - 0.662) / (0.928 - 0.662)
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(me)
    bm.free()

    for p in me.polygons:
        p.use_smooth = True
    me.update()
    return me


def apply_weights_and_shapekeys(obj):
    me = obj.data
    obj.vertex_groups.clear()
    vg_head = obj.vertex_groups.new(name="Head")
    vg_neck = obj.vertex_groups.new(name="Neck")

    for v in me.vertices:
        z = v.co.z
        if z <= 0.6670:
            w_neck = 0.75
            w_head = 0.25
        elif z >= 0.696:
            w_neck = 0.0
            w_head = 1.0
        else:
            t = _smoothstep(0.6670, 0.696, z)
            w_neck = 0.75 * (1.0 - t)
            w_head = 1.0 - w_neck
        if w_head > 0.0:
            vg_head.add([v.index], round(w_head, 5), 'REPLACE')
        if w_neck > 0.0:
            vg_neck.add([v.index], round(w_neck, 5), 'REPLACE')

    if me.shape_keys:
        obj.shape_key_clear()

    obj.shape_key_add(name="Basis", from_mix=False)
    base_cos = [v.co.copy() for v in me.vertices]

    def _add_sk(sk_name, fn):
        kb = obj.shape_key_add(name=sk_name, from_mix=False)
        for i, co in enumerate(base_cos):
            dx, dy, dz = fn(co.x, co.y, co.z)
            kb.data[i].co = Vector((co.x + dx, co.y + dy, co.z + dz))
        kb.value = 0.0

    def sk_slim(x, y, z):
        w = _smoothstep(0.678, 0.715, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (-0.045 * x * w, 0.0, 0.0)

    def sk_broad(x, y, z):
        w = _smoothstep(0.675, 0.712, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (0.055 * x * w, 0.0, 0.0)

    def sk_fem(x, y, z):
        w = _smoothstep(0.680, 0.712, z) * (1.0 - _smoothstep(0.770, 0.820, z))
        return (-0.065 * x * w, 0.0015 * w if y < -0.04 else 0.0, 0.0)

    def sk_lips_full(x, y, z):
        if y > -0.055 or abs(x) > 0.036 or z < 0.712 or z > 0.744:
            return (0.0, 0.0, 0.0)
        ex = abs(x)
        env = math.exp(-0.5 * ((ex / 0.022) ** 2.4))
        ul = _gauss(z, 0.7330, 0.0038)
        ll = _gauss(z, 0.7240, 0.0046)
        dy = -0.0042 * env * (ul + ll)
        dz = 0.0018 * env * ul - 0.0018 * env * ll
        return (0.0, dy, dz)

    def sk_mouth_wide(x, y, z):
        if y > -0.055 or abs(x) > 0.048 or z < 0.712 or z > 0.744:
            return (0.0, 0.0, 0.0)
        w = _gauss(z, 0.7290, 0.0085) * _gauss(abs(x), 0.023, 0.014)
        return (math.copysign(0.0045 * w, x), 0.0, 0.0)

    def sk_smile_l(x, y, z):
        if x < -0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, 0.024, 0.013) * _gauss(z, 0.7305, 0.010)
        return (0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_smile_r(x, y, z):
        if x > 0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, -0.024, 0.013) * _gauss(z, 0.7305, 0.010)
        return (-0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_jaw_open(x, y, z):
        if y > -0.01 or z > 0.730 or z < 0.674:
            return (0.0, 0.0, 0.0)
        w_z = _smoothstep(0.674, 0.692, z) * (1.0 - _smoothstep(0.722, 0.728, z))
        w_x = _gauss(abs(x), 0.0, 0.042)
        w_y = _smoothstep(-0.01, -0.07, y)
        w = w_z * w_x * w_y
        return (0.0, 0.0045 * w, -0.0145 * w)

    _add_sk("buildSlim", sk_slim)
    _add_sk("buildBroad", sk_broad)
    _add_sk("frameFem", sk_fem)
    _add_sk("lipsFull", sk_lips_full)
    _add_sk("mouthWide", sk_mouth_wide)
    _add_sk("mouthSmileLeft", sk_smile_l)
    _add_sk("mouthSmileRight", sk_smile_r)
    _add_sk("jawOpen", sk_jaw_open)
    me.update()


def rebuild_clean_pixar_lids_and_lashes(eye_params):
    """
    Build clean, ellipsoid-matched concentric Pixar eyelids & bold dark upper lash bands
    hugging the ACTUAL oblate ellipsoid of Eyes.002 (rx, ry, rz) with ZERO floating gap
    and ZERO lower eye-bags!
    """
    eye_cx, eye_cy, eye_cz, eye_rx, eye_ry, eye_rz = eye_params

    # (upper_el_deg, lower_el_deg, outer_tilt_deg)
    # Upper lid gently overlaps top ~15% of iris for a relaxed, confident Pixar hero gaze
    styles = {
        "almond": (18.5, -24.0, 3.5),
        "round":  (25.0, -27.5, 1.5),
        "sleepy": (11.5, -22.5, 2.0),
    }

    def _ell_pt(ec, az, el, off_x, off_y, off_z):
        rx = eye_rx + off_x
        ry = eye_ry + off_y
        rz = eye_rz + off_z
        return Vector((
            ec.x + rx * math.cos(el) * math.sin(az),
            ec.y - ry * math.cos(el) * math.cos(az),
            ec.z + rz * math.sin(el),
        ))

    for style, (up_deg, lo_deg, tilt_deg) in styles.items():
        lid_obj = bpy.data.objects.get(f"Lids_{style}.002")
        lash_obj = bpy.data.objects.get(f"Lashes_{style}.002")

        if lid_obj:
            hv = lid_obj.hide_viewport
            lid_obj.hide_viewport = False
            bpy.context.view_layer.update()
            mwi = lid_obj.matrix_world.inverted()
            old_mats = list(lid_obj.data.materials)

            bm = bmesh.new()
            N_U = 36
            N_V = 9
            vert_meta = []

            for sgn in (1.0, -1.0):
                ec = Vector((sgn * eye_cx, eye_cy, eye_cz))
                for is_upper in (True, False):
                    grid = []
                    for iv in range(N_V):
                        v_t = iv / float(N_V - 1)
                        row = []
                        for iu in range(N_U + 1):
                            u_t = iu / float(N_U)
                            # Wide clean span tucking seamlessly into inner & outer corners
                            az_deg = (-46.0 + 96.0 * u_t) * sgn
                            az = math.radians(az_deg)
                            arch = math.sin(u_t * math.pi) ** 0.72
                            corner_tilt = tilt_deg * (u_t - 0.5)

                            if is_upper:
                                margin_el_deg = corner_tilt + up_deg * arch
                                outer_el_deg = 58.0
                                el_deg = margin_el_deg + (outer_el_deg - margin_el_deg) * (v_t ** 1.08)
                                # Crisp rolled upper eyelid margin + subtle upper crease dip at v_t ~ 0.55
                                crease_dip = -0.0010 * _gauss(v_t, 0.52, 0.14) * arch
                                rad_off = 0.0007 + 0.0022 * math.sin(min(1.0, v_t * 2.5) * math.pi * 0.5) * (1.0 - 0.35 * v_t) + crease_dip
                            else:
                                margin_el_deg = corner_tilt + lo_deg * arch
                                outer_el_deg = -52.0
                                el_deg = margin_el_deg + (outer_el_deg - margin_el_deg) * (v_t ** 1.08)
                                # Thin, smooth lower lid margin -> ZERO eye bags!
                                rad_off = 0.0006 + 0.0011 * math.sin(min(1.0, v_t * 2.6) * math.pi * 0.5) * (1.0 - 0.45 * v_t)

                            el = math.radians(el_deg)
                            wco = _ell_pt(ec, az, el, rad_off, rad_off + 0.0004, rad_off)
                            v = bm.verts.new(mwi @ wco)
                            row.append(v)
                            vert_meta.append((sgn, is_upper, u_t, v_t, az, rad_off, ec, corner_tilt, lo_deg, up_deg, arch))
                        grid.append(row)

                    for iv in range(N_V - 1):
                        for iu in range(N_U):
                            v00 = grid[iv][iu]
                            v01 = grid[iv][iu + 1]
                            v11 = grid[iv + 1][iu + 1]
                            v10 = grid[iv + 1][iu]
                            if (sgn > 0) == is_upper:
                                f = bm.faces.new((v00, v01, v11, v10))
                            else:
                                f = bm.faces.new((v00, v10, v11, v01))
                            f.smooth = True

            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            new_me = bpy.data.meshes.new(f"Lids_{style}_pixar_v9")
            bm.to_mesh(new_me)
            bm.free()
            for m in old_mats:
                new_me.materials.append(m)
            for p in new_me.polygons:
                p.use_smooth = True
                p.material_index = 0
            old_me = lid_obj.data
            lid_obj.data = new_me
            if old_me.users == 0:
                bpy.data.meshes.remove(old_me)

            lid_obj.shape_key_add(name="Basis", from_mix=False)
            kb_bl = lid_obj.shape_key_add(name="eyeBlinkLeft", from_mix=False)
            kb_br = lid_obj.shape_key_add(name="eyeBlinkRight", from_mix=False)
            kb_ff = lid_obj.shape_key_add(name="frameFem", from_mix=False)

            for i, meta in enumerate(vert_meta):
                sgn, is_upper, u_t, v_t, az, rad_off, ec, corner_tilt, lo_d, up_d, arch = meta
                base_local = new_me.vertices[i].co.copy()
                kb_bl.data[i].co = base_local
                kb_br.data[i].co = base_local
                kb_ff.data[i].co = base_local

                if is_upper:
                    closed_margin = corner_tilt + lo_d * arch * 0.92
                    el_closed = math.radians(closed_margin + (58.0 - closed_margin) * (v_t ** 1.08))
                    w_closed = _ell_pt(ec, az, el_closed, rad_off, rad_off + 0.0004, rad_off)
                    l_closed = mwi @ w_closed
                    if sgn > 0:
                        kb_bl.data[i].co = l_closed
                    else:
                        kb_br.data[i].co = l_closed

            kb_bl.value = 0.0
            kb_br.value = 0.0
            kb_ff.value = 0.0
            new_me.update()
            lid_obj.hide_viewport = hv

        if lash_obj:
            hv = lash_obj.hide_viewport
            lash_obj.hide_viewport = False
            bpy.context.view_layer.update()
            mwi = lash_obj.matrix_world.inverted()
            old_mats = list(lash_obj.data.materials)

            bm = bmesh.new()
            N_U = 32
            lash_meta = []
            # Bold, crisp dark Pixar upper eyeliner/lash band hugging the exact upper lid margin!
            cross_sec = [(-1.8, 0.0010), (1.2, 0.0028), (4.6, 0.0024), (6.0, 0.0010)]
            for sgn in (1.0, -1.0):
                ec = Vector((sgn * eye_cx, eye_cy, eye_cz))
                rows = []
                for iv, (d_el, d_r) in enumerate(cross_sec):
                    row = []
                    for iu in range(N_U + 1):
                        u_t = iu / float(N_U)
                        az_deg = (-40.0 + 86.0 * u_t) * sgn
                        az = math.radians(az_deg)
                        arch = math.sin(u_t * math.pi) ** 0.72
                        corner_tilt = tilt_deg * (u_t - 0.5)
                        # Thicker toward outer corner like Pixar/Fortnite eyes
                        taper = (math.sin(u_t * math.pi) ** 0.65) * (0.65 + 0.55 * u_t)
                        el_deg = corner_tilt + up_deg * arch + d_el * taper
                        el = math.radians(el_deg)
                        off = 0.0008 + d_r * taper
                        wco = _ell_pt(ec, az, el, off, off + 0.0009, off)
                        v = bm.verts.new(mwi @ wco)
                        row.append(v)
                        lash_meta.append((sgn, u_t, az, corner_tilt, lo_deg, arch, d_el, d_r, taper, ec))
                    rows.append(row)

                for iv in range(len(cross_sec) - 1):
                    for iu in range(N_U):
                        f = bm.faces.new((rows[iv][iu], rows[iv][iu + 1], rows[iv + 1][iu + 1], rows[iv + 1][iu]))
                        f.smooth = True

            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            new_me = bpy.data.meshes.new(f"Lashes_{style}_pixar_v9")
            bm.to_mesh(new_me)
            bm.free()
            for m in old_mats:
                new_me.materials.append(m)
            for p in new_me.polygons:
                p.use_smooth = True
                p.material_index = 0
            old_me = lash_obj.data
            lash_obj.data = new_me
            if old_me.users == 0:
                bpy.data.meshes.remove(old_me)

            lash_obj.shape_key_add(name="Basis", from_mix=False)
            kb_bl = lash_obj.shape_key_add(name="eyeBlinkLeft", from_mix=False)
            kb_br = lash_obj.shape_key_add(name="eyeBlinkRight", from_mix=False)
            kb_ff = lash_obj.shape_key_add(name="frameFem", from_mix=False)

            for i, meta in enumerate(lash_meta):
                sgn, u_t, az, corner_tilt, lo_d, arch, d_el, d_r, taper, ec = meta
                base_local = new_me.vertices[i].co.copy()
                kb_bl.data[i].co = base_local
                kb_br.data[i].co = base_local
                kb_ff.data[i].co = base_local

                closed_el = math.radians(corner_tilt + lo_d * arch * 0.92 + d_el * taper * 0.5)
                off = 0.0008 + d_r * taper
                w_cl = _ell_pt(ec, az, closed_el, off, off + 0.0009, off)
                l_cl = mwi @ w_cl
                if sgn > 0:
                    kb_bl.data[i].co = l_cl
                else:
                    kb_br.data[i].co = l_cl

            kb_bl.value = 0.0
            kb_br.value = 0.0
            kb_ff.value = 0.0
            new_me.update()
            lash_obj.hide_viewport = hv


def rebuild_pixar_brows(head_obj):
    """
    Chunky, masculine, softly beveled Pixar/Fortnite hero brows matching DCBFBBF1:
    clean inner head near glabella, subtle confident arch, tapering cleanly past outer eye corner!
    """
    bm_h = bmesh.new()
    bm_h.from_mesh(head_obj.data)
    bm_h.transform(head_obj.matrix_world)
    bvh = BVHTree.FromBMesh(bm_h)
    bm_h.free()

    styles = {
        "soft":   (0.0056, 0.0050, 0.0026, 0.0026),
        "arched": (0.0048, 0.0042, 0.0056, 0.0024),
        "bold":   (0.0068, 0.0062, 0.0026, 0.0030),
    }

    for style, (hh_in, hh_mid, arch_lift, thick) in styles.items():
        bo = bpy.data.objects.get(f"Brows_{style}.002")
        if not bo:
            continue
        hv = bo.hide_viewport
        bo.hide_viewport = False
        bpy.context.view_layer.update()
        mwi = bo.matrix_world.inverted()
        old_mats = list(bo.data.materials)

        bm = bmesh.new()
        N_U = 20
        N_RING = 8

        for sgn in (1.0, -1.0):
            rings = []
            for iu in range(N_U + 1):
                u = iu / float(N_U)
                # Spans cleanly from inner glabella (0.0115) past outer orbital rim (0.0615)
                ex = 0.0115 + (0.0615 - 0.0115) * u
                # Low, confident Pixar brow line framing the upper eyelid closely
                cz = 0.8162 + arch_lift * math.sin((u ** 0.88) * math.pi) - 0.0046 * (u ** 2.4)

                inner_cap = _smoothstep(0.0, 0.07, u)
                outer_taper = 1.0 - _smoothstep(0.62, 1.0, u)
                end_taper = max(0.20, inner_cap * (0.22 + 0.78 * outer_taper))
                hh = (hh_in * (1.0 - u) + hh_mid * u) * end_taper
                th = thick * (0.45 + 0.55 * end_taper)

                hit, norm, idx, dist = bvh.ray_cast(Vector((sgn * ex, -0.18, cz)), Vector((0.0, 1.0, 0.0)))
                if hit is None:
                    hit = Vector((sgn * ex, -0.095, cz))
                    norm = Vector((sgn * 0.25, -0.96, 0.08)).normalized()

                out_dir = (norm + Vector((0.0, -0.45, 0.0))).normalized()
                up_dir = Vector((0.0, 0.0, 1.0))

                ring = []
                for ir in range(N_RING):
                    phi = (ir / float(N_RING)) * 2.0 * math.pi
                    local_z = hh * math.sin(phi)
                    local_out = th * math.cos(phi) + 0.0005
                    wco = hit + up_dir * local_z + out_dir * local_out
                    ring.append(bm.verts.new(mwi @ wco))
                rings.append(ring)

            for iu in range(N_U):
                r0 = rings[iu]
                r1 = rings[iu + 1]
                for ir in range(N_RING):
                    ir_n = (ir + 1) % N_RING
                    f = bm.faces.new((r0[ir], r0[ir_n], r1[ir_n], r1[ir]))
                    f.smooth = True
            bm.faces.new(rings[0][::-1]).smooth = True
            bm.faces.new(rings[-1]).smooth = True

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        new_me = bpy.data.meshes.new(f"Brows_{style}_pixar_v9")
        bm.to_mesh(new_me)
        bm.free()
        for m in old_mats:
            new_me.materials.append(m)
        for p in new_me.polygons:
            p.use_smooth = True
            p.material_index = 0
        old_me = bo.data
        bo.data = new_me
        if old_me.users == 0:
            bpy.data.meshes.remove(old_me)
        new_me.update()
        bo.hide_viewport = hv


def run_all():
    rig = bpy.data.objects.get("BaseAvatar_Rig")
    if not rig:
        raise RuntimeError("BaseAvatar_Rig not found")

    old_pp = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()

    # 1. Bidirectionally weld Body_neck.002 <-> Body_shoulders.002 seam
    welded = weld_neck_shoulder_seam()

    # 2. Sample Body_neck.002 live top ring
    neck_ring = sample_live_neck_top_ring()

    # 3. Align & measure true eyeball ellipsoid (rx, ry, rz)
    eye_params = measure_and_align_eyes()

    # 4. Tuck & align Head_Ears_Sculpted to match DCBFBBF1
    refine_pixar_ears()

    # 5. Rebuild all 12 Head_* variants
    skin_mat = bpy.data.materials.get("skin.041")
    face_shapes = ["oval", "round", "square", "heart"]
    nose_map = {"": "default", "_straight": "straight", "_broad": "broad"}

    rebuilt = []
    for fs in face_shapes:
        for ns_suf, ns_key in nose_map.items():
            obj_name = f"Head_{fs}{ns_suf}.002"
            obj = bpy.data.objects.get(obj_name)
            if not obj:
                continue
            old_me = obj.data
            new_me = build_pixar_hero_head_mesh(
                f"{obj_name}_pixar_v9",
                neck_ring,
                eye_params,
                face_shape=fs,
                nose_shape=ns_key,
                N_TH=112,
                N_Z=104,
            )
            if skin_mat:
                new_me.materials.append(skin_mat)
            obj.data = new_me
            apply_weights_and_shapekeys(obj)
            if old_me.users == 0:
                bpy.data.meshes.remove(old_me)
            rebuilt.append(obj_name)

    # 6. Rebuild ellipsoid-matched concentric Lids_* & bold dark Lashes_*
    rebuild_clean_pixar_lids_and_lashes(eye_params)

    # 7. Rebuild chunky masculine Pixar Brows_* seated flush on brow ridge
    head_oval = bpy.data.objects.get("Head_oval.002")
    if head_oval:
        rebuild_pixar_brows(head_oval)
        head_oval.use_mesh_mirror_x = True

    rig.data.pose_position = old_pp
    bpy.context.view_layer.update()

    report = {
        "version": "pixar_hero_v9",
        "welded_shoulder_verts": welded,
        "eye_params": [round(x, 5) for x in eye_params],
        "rebuilt_heads": rebuilt,
        "head_oval_verts": len(head_oval.data.vertices) if head_oval else 0,
        "head_oval_polys": len(head_oval.data.polygons) if head_oval else 0,
    }
    with open(os.path.join(REPO, "_avatar_lookdev/v9_pixar_report.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    run_all()
