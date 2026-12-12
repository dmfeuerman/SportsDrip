"""
Parametric Toy Story / Pixar style all-quad head builder for sd_base_v3 (Pass 14).
Supports 4 face shapes (oval, round, square, heart) x 3 nose shapes (button, straight, broad)
with tucked Z-fighting-free Body_neck.002 collar, 100%-enclosed Pixar orbital sockets,
smooth forward-projecting rounded chin, crisp upward jawline, sculpted Pixar nose,
and all 9 avatarRig.ts shape keys.
"""
import os
import json
import math
import bpy
import bmesh
from mathutils import Vector

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
NECK_DIAG_PATH = os.path.join(REPO, "_avatar_lookdev/neck_local_diag.json")

_NECK_CACHE = None

def _load_neck_ring():
    """Precompute 360-bin symmetric lookup tables for Body_neck.002 top boundary ring."""
    global _NECK_CACHE
    if _NECK_CACHE is not None:
        return _NECK_CACHE
    with open(NECK_DIAG_PATH, "r") as f:
        data = json.load(f)
    pts = data["neck_top_pts"]
    cx = 0.0
    cy = 0.0375
    bins = [[] for _ in range(360)]
    for p in pts:
        x, y, z = float(p[0]), float(p[1]), float(p[2])
        ang = math.atan2(y - cy, x - cx)
        deg = int(math.floor((ang + math.pi) / (2.0 * math.pi) * 360.0)) % 360
        r = math.hypot(x - cx, y - cy)
        bins[deg].append((r, z))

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
        sym_z[d] = max(raw_z[d], raw_z[md])

    smooth_r = [0.0] * 360
    for d in range(360):
        acc = 0.0
        for k in range(-4, 5):
            acc += sym_r[(d + k) % 360]
        smooth_r[d] = acc / 9.0

    _NECK_CACHE = (cx, cy, sym_r, sym_z, smooth_r)
    return _NECK_CACHE


def _sample_ring(arr, ang):
    u = ((ang + math.pi) / (2.0 * math.pi)) * 360.0 - 0.5
    i0 = int(math.floor(u)) % 360
    i1 = (i0 + 1) % 360
    f = u - math.floor(u)
    return arr[i0] * (1.0 - f) + arr[i1] * f


def _smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _gauss(x, mu, sigma):
    d = (x - mu) / sigma
    return math.exp(-0.5 * d * d)


def _eval_pixar_point(theta, iz, N_Z, face_shape="oval", nose_shape="button"):
    ncx, ncy, sym_r, sym_z, smooth_r = _load_neck_ring()

    # Clearly distinct face shapes for Drip Shop
    fs_jaw_w = {"oval": 0.0, "round": 0.0085, "square": 0.0150, "heart": -0.0095}[face_shape]
    fs_cheek_w = {"oval": 0.0, "round": 0.0100, "square": 0.0025, "heart": 0.0055}[face_shape]
    fs_chin_w = {"oval": 0.0, "round": 0.0060, "square": 0.0120, "heart": -0.0085}[face_shape]
    fs_chin_y = {"oval": 0.0, "round": -0.0030, "square": 0.0030, "heart": 0.0025}[face_shape]
    fs_fore_w = {"oval": 0.0, "round": 0.0025, "square": 0.0040, "heart": 0.0065}[face_shape]

    # Clearly distinct nose shapes for Drip Shop
    ns_bridge_y = {"button": 0.0, "straight": 0.0052, "broad": 0.0022}[nose_shape]
    ns_tip_y = {"button": 0.0, "straight": 0.0042, "broad": 0.0014}[nose_shape]
    ns_tip_z = {"button": 0.0, "straight": -0.0035, "broad": -0.0018}[nose_shape]
    ns_width = {"button": 1.0, "straight": 0.90, "broad": 1.40}[nose_shape]
    ns_ala_w = {"button": 1.0, "straight": 0.94, "broad": 1.38}[nose_shape]

    z_bot = _sample_ring(sym_z, theta)

    # Clean non-coplanar neck collar wrapping smoothly over Body_neck.002's 0.6633..0.6660 top rim
    if iz == 0:
        r_bot = _sample_ring(sym_r, theta) + 0.00050
        return (ncx + r_bot * math.cos(theta), ncy + r_bot * math.sin(theta), 0.6620)
    if iz == 1:
        r_rim = _sample_ring(sym_r, theta) + 0.00045
        return (ncx + r_rim * math.cos(theta), ncy + r_rim * math.sin(theta), 0.6685)

    t_lin = (iz - 1) / float(N_Z - 2)
    if t_lin <= 0.08:
        s = t_lin / 0.08
        z = 0.6685 + (0.684 - 0.6685) * s
    elif t_lin <= 0.78:
        s = (t_lin - 0.08) / 0.70
        z = 0.684 + (0.848 - 0.684) * s
    else:
        s = (t_lin - 0.78) / 0.22
        z = 0.848 + (0.936 - 0.848) * math.sin(s * math.pi * 0.5)

    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    side_fac = abs(ct)

    # --- 1. Base Cranium + Face Envelope ---
    cy_head = 0.012
    z_cran_c = 0.822
    if z >= z_cran_c:
        dz = min(0.999, (z - z_cran_c) / (0.939 - z_cran_c))
        dome = math.sqrt(max(0.0, 1.0 - dz * dz))
        rx_base = (0.095 + fs_fore_w * _gauss(z, 0.848, 0.035)) * dome
        ry_front = 0.120 * dome
        ry_back = 0.126 * dome
    else:
        u_face = (z - 0.684) / (z_cran_c - 0.684)
        rx_base = (
            0.058
            + 0.037 * _smoothstep(0.02, 0.94, u_face)
            + 0.0045 * _gauss(z, 0.778, 0.026)
            + fs_cheek_w * _gauss(z, 0.768, 0.028)
            + fs_jaw_w * _gauss(z, 0.722, 0.024)
            + fs_fore_w * _gauss(z, 0.818, 0.025)
        )
        # Smooth, softly rounded chin underside (no sharp horizontal edge!)
        chin_shelf = _smoothstep(0.686, 0.711, z)
        face_depth = (
            0.1125
            + 0.0075 * _smoothstep(0.755, 0.822, z)
            + 0.0020 * _gauss(z, 0.730, 0.016)
        )
        ry_front = 0.034 * (1.0 - chin_shelf) + face_depth * chin_shelf

        occ_curve = _smoothstep(0.682, 0.795, z)
        ry_back = 0.083 * (1.0 - occ_curve) + 0.126 * occ_curve

    if st < 0.0:
        chin_zone = _gauss(z, 0.706, 0.022)
        jaw_zone = _gauss(z, 0.726, 0.026)

        corner_fac = (side_fac ** 1.35) * (front_fac ** 0.75)
        v_taper = (0.0110 - fs_chin_w * 0.85) * chin_zone * corner_fac

        jaw_lift_z = 0.692 + 0.025 * (side_fac ** 1.5)
        under_jaw_blend = _smoothstep(jaw_lift_z - 0.013, jaw_lift_z + 0.015, z)

        rx_eff = rx_base - v_taper
        ry_eff = ry_front * (0.42 + 0.58 * under_jaw_blend)

        if fs_jaw_w > 0.0:
            rx_eff += fs_jaw_w * 0.55 * jaw_zone * corner_fac

        # Slightly fuller super-ellipse across the upper face (z in 0.76..0.84) so lateral orbital rim
        # wraps cleanly around the outer side of the eyeballs!
        eye_band = _gauss(z, 0.800, 0.032)
        y_pow = 1.0 - 0.14 * eye_band  # slightly fuller front-side curve around eyes
        x = rx_eff * ct
        y = cy_head - ry_eff * (front_fac ** y_pow)
    else:
        x = rx_base * ct
        y = cy_head + ry_back * st

    # --- 2. Seamless Blend to Body_neck.002 Collar ---
    if z < 0.714:
        r_neck_raw = _sample_ring(sym_r, theta) + 0.00015
        r_neck_sm = _sample_ring(smooth_r, theta) + 0.00015
        raw_w = 1.0 - _smoothstep(0.666, 0.678, z)
        r_neck = r_neck_raw * raw_w + r_neck_sm * (1.0 - raw_w)
        nx = ncx + r_neck * ct
        ny = ncy + r_neck * st

        z_blend_lo = 0.674
        z_blend_hi = 0.699 + 0.014 * (1.0 - front_fac ** 2.0)
        head_w = _smoothstep(z_blend_lo, z_blend_hi, z)
        x = nx * (1.0 - head_w) + x * head_w
        y = ny * (1.0 - head_w) + y * head_w

    # --- 3. Sculpted Facial Features (Front Half Only, Strict X-Symmetry via ex = abs(x)) ---
    if st < -0.05 and 0.686 < z < 0.875:
        ex = abs(x)
        fmask = _smoothstep(-0.05, -0.32, st)

        # 3A. Softly Rounded Pixar Chin Pad + Labiomental Fold
        chin_x = math.exp(-0.5 * (ex / (0.0235 + fs_chin_w * 0.6)) ** 2.2)
        chin_z = _gauss(z, 0.7065, 0.0110)
        y -= (0.0068 + fs_chin_y) * chin_x * chin_z * fmask

        lm_x = _gauss(ex, 0.0, 0.022)
        lm_z = _gauss(z, 0.7165, 0.0048)
        y += 0.0046 * lm_x * lm_z * fmask

        # 3B. Sculpted Pixar Lips (aligned to avatarRig.ts lipSeam = 0.7295)
        lip_w = 0.0265
        if ex < 0.042 and 0.714 < z < 0.746:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.6)) if u_x < 1.8 else 0.0

            cupid = 1.0 - 0.14 * _gauss(ex, 0.0, 0.0045) + 0.10 * _gauss(ex, 0.007, 0.0045)
            ul_z = _gauss(z, 0.7332 + 0.0008 * (1.0 - lip_env), 0.0036)
            y -= 0.0065 * lip_env * cupid * ul_z * fmask

            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.90)) ** 2.4))
            ll_z = _gauss(z, 0.7248, 0.0040)
            y -= 0.0062 * ll_env * ll_z * fmask

            seam_z = _gauss(z, 0.7295, 0.0017)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 1.02)) ** 2.8))
            y += 0.0046 * seam_env * seam_z * fmask

            corner_d = _gauss(ex, 0.0275, 0.0045) * _gauss(z, 0.7300, 0.0045)
            y += 0.0026 * corner_d * fmask

        # Subtle philtrum
        if ex < 0.015 and 0.736 < z < 0.754:
            phil_z = _gauss(z, 0.744, 0.0055)
            y += 0.0014 * _gauss(ex, 0.0, 0.0042) * phil_z * fmask
            y -= 0.0008 * _gauss(ex, 0.0062, 0.0032) * phil_z * fmask

        # 3C. Sculpted Pixar Nose (Crisp Bridge + Soft Rounded Tip + Defined Alar Wings)
        tip_z = 0.7618 + ns_tip_z
        if ex < 0.038 and 0.746 < z < 0.812:
            # 1) Continuous bridge & dorsum
            if z >= tip_z - 0.006:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.802 - tip_z)))
                if nose_shape == "straight":
                    br_prof = (1.0 - t_br) ** 0.75
                else:
                    br_prof = (1.0 - t_br) ** 1.15
                top_fade = 1.0 - _smoothstep(0.795, 0.810, z)
                bot_fade = _smoothstep(tip_z - 0.006, tip_z + 0.003, z)
                bridge_w = (0.0102 * (1.0 - t_br) + 0.0074 * t_br) * ns_width
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.3))
                br_proj = (0.0128 + ns_bridge_y * (1.0 - 0.4 * t_br) + ns_tip_y * (1.0 - t_br))
                y -= br_proj * br_prof * br_x * top_fade * bot_fade * fmask

            # 2) Soft rounded Pixar nasal tip dome
            tip_w = 0.0114 * ns_width
            tip_h = 0.0098
            d_tip = math.hypot(ex / tip_w, (z - tip_z) / tip_h)
            if d_tip < 2.2:
                tip_bump = math.exp(-0.5 * (d_tip ** 2.0))
                y -= (0.0092 + ns_tip_y * 0.60) * tip_bump * fmask

            # 3) Defined rounded alar wings (nostril sides)
            ala_cx = 0.0144 * ns_ala_w
            ala_cz = 0.7578
            ala_rx = 0.0068 * ns_ala_w
            ala_rz = 0.0058
            d_ala = math.hypot((ex - ala_cx) / ala_rx, (z - ala_cz) / ala_rz)
            if d_ala < 2.4:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.0))
                y -= (0.0108 + 0.0024 * (ns_ala_w - 1.0)) * ala_bump * fmask
                x += math.copysign(0.0030 * ns_ala_w * ala_bump * fmask, x)

            # 4) Smooth columella
            col_w = 0.0048 * ns_width
            col_z = _gauss(z, 0.7548, 0.0040)
            col_x = math.exp(-0.5 * ((ex / col_w) ** 2.0))
            y -= 0.0060 * col_x * col_z * fmask

            # 5) Clean alar crease (defines nostril wing nicely in front & 3/4 view)
            crease_x = _gauss(ex, ala_cx + 0.0064 * ns_ala_w, 0.0025)
            crease_z = _gauss(z, 0.7585, 0.0048)
            y += 0.0024 * crease_x * crease_z * fmask

            # 6) Subtle nostril dimple underneath
            nost_x = _gauss(ex, 0.0088 * ns_ala_w, 0.0028)
            nost_z = _gauss(z, 0.7528, 0.0020)
            y += 0.0024 * nost_x * nost_z * fmask

        # 3D. Soft Youthful Pixar Cheeks
        cheek_x = _gauss(ex, 0.044, 0.022)
        cheek_z = _gauss(z, 0.770, 0.020)
        y -= (0.0052 + fs_cheek_w * 0.45) * cheek_x * cheek_z * fmask

        # 3E. Clean Pixar Orbital Socket sized to Lids_almond / Lids_round / Lids_sleepy
        # Eyeball sphere center = (±0.0410, -0.0840, 0.8012), radius = 0.0204.
        # Lids_almond spans x in [0.019, 0.064] (half-w 0.022), z in [0.788, 0.815] (half-h 0.013), front y=-0.0973.
        eye_cx = 0.0410
        eye_cy = -0.0840
        eye_cz = 0.8012
        eye_r = 0.0214

        dx_e = (ex - eye_cx) / 0.0180
        dz_e = (z - eye_cz) / 0.0082
        r_e = math.hypot(dx_e, dz_e)

        # 1) Recess cleanly behind the eyelid/lash aperture (unobstructed lashes, tight upper/lower rim)
        if r_e < 2.0:
            ap_recess = math.exp(-0.5 * (r_e ** 3.2))
            y += 0.0155 * ap_recess * fmask

        # 2) Tightly enclose the eyeball sphere immediately outside the eyelid rim so ZERO sclera pokes through
        d2_sphere = (ex - eye_cx) ** 2 + (z - eye_cz) ** 2
        if d2_sphere < eye_r * eye_r:
            y_sphere_front = eye_cy - math.sqrt(eye_r * eye_r - d2_sphere)
            enclose_w = _smoothstep(0.80, 1.08, r_e) * fmask
            if enclose_w > 0.0 and y > y_sphere_front:
                y = y * (1.0 - enclose_w) + y_sphere_front * enclose_w

        # 3F. Subtle Brow Ridge (aligns cleanly behind Brows_Sculpted)
        brow_x = _gauss(ex, 0.038, 0.026)
        brow_z = _gauss(z, 0.820, 0.0095)
        y -= 0.0045 * brow_x * brow_z * fmask

    return (x, y, z)


def build_pixar_head_mesh(name, face_shape="oval", nose_shape="button", N_TH=72, N_Z=66):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()

    ring_verts = []
    for iz in range(N_Z):
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_pixar_point(theta, iz, N_Z, face_shape=face_shape, nose_shape=nose_shape)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            v = bm.verts.new(co)
            row.append(v)
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.012, 0.939))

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

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.5 + math.atan2(co.x, -(co.y - 0.012)) / (2.0 * math.pi)
            v = (co.z - 0.663) / (0.939 - 0.663)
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
        if z <= 0.6665:
            w_neck = 0.75
            w_head = 0.25
        elif z >= 0.696:
            w_neck = 0.0
            w_head = 1.0
        else:
            t = _smoothstep(0.6665, 0.696, z)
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
        w = _smoothstep(0.680, 0.720, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (-0.045 * x * w, 0.0, 0.0)

    def sk_broad(x, y, z):
        w = _smoothstep(0.675, 0.715, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (0.055 * x * w, 0.0, 0.0)

    def sk_fem(x, y, z):
        w = _smoothstep(0.682, 0.715, z) * (1.0 - _smoothstep(0.770, 0.820, z))
        return (-0.065 * x * w, 0.0015 * w if y < -0.04 else 0.0, 0.0)

    def sk_lips_full(x, y, z):
        if y > -0.06 or abs(x) > 0.036 or z < 0.716 or z > 0.744:
            return (0.0, 0.0, 0.0)
        ex = abs(x)
        env = math.exp(-0.5 * ((ex / 0.022) ** 2.2))
        ul = _gauss(z, 0.7335, 0.0036)
        ll = _gauss(z, 0.7248, 0.0040)
        dy = -0.0040 * env * (ul + ll)
        dz = 0.0018 * env * ul - 0.0018 * env * ll
        return (0.0, dy, dz)

    def sk_mouth_wide(x, y, z):
        if y > -0.06 or abs(x) > 0.048 or z < 0.715 or z > 0.745:
            return (0.0, 0.0, 0.0)
        w = _gauss(z, 0.7295, 0.0085) * _gauss(abs(x), 0.022, 0.014)
        return (math.copysign(0.0045 * w, x), 0.0, 0.0)

    def sk_smile_l(x, y, z):
        if x < -0.005 or y > -0.055 or z < 0.712 or z > 0.756:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, 0.026, 0.013) * _gauss(z, 0.7305, 0.010)
        return (0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_smile_r(x, y, z):
        if x > 0.005 or y > -0.055 or z < 0.712 or z > 0.756:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, -0.026, 0.013) * _gauss(z, 0.7305, 0.010)
        return (-0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_jaw_open(x, y, z):
        if y > -0.01 or z > 0.732 or z < 0.678:
            return (0.0, 0.0, 0.0)
        w_z = _smoothstep(0.678, 0.696, z) * (1.0 - _smoothstep(0.725, 0.730, z))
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
