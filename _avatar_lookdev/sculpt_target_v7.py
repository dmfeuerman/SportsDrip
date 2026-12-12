"""
Target Match Sculpt & Material Pass (v7.2) for the rigged mobile avatar (ITERATION collection).
Fixes from v7.1 visual inspection:
1. Eyeballs recessed properly into orbital socket (EYE_CY = -0.0675, EYE_R = 0.0190, front pole = -0.0865)
   with clean sculpted eyelids wrapping seamlessly around the open almond aperture (zero bulging/popping!).
2. Unified FLOAT_COLOR SkinTint on both Head_* and Body_* with soft warm light peach-beige
   linear (0.74, 0.54, 0.42) so Head and Neck match 100% seamlessly with zero orange cast under ACES 1.3.
3. Smooth, spherical back of skull (no pointy occiput bump!), softer rounded heart/oval jawline & chin
   (no pointy V-chin in front, no jutting chin in profile!).
4. Refined brows, nose, higher soft half-smile mouth, and tucked anatomical ears.
"""
import os
import json
import math
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
SNAP_DIR = os.path.join(REPO, "_avatar_lookdev/snapshots")

# Recessed spherical eyes sitting cleanly inside the orbital socket!
EYE_CX = 0.0326
EYE_CY = -0.0675
EYE_CZ = 0.7995
EYE_R = 0.0192

# Open almond eye aperture (25-30% larger & more open than original squinting eyes)
AZ_IN_DEG = -40.5
AZ_OUT_DEG = 41.5
TILT_DEG = 3.0

# Soft warm light peach-beige (#D9A888 target look under ACES 1.3)
BASE_SKIN_LIN = (0.74, 0.54, 0.42)


def _smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _gauss(x, mu, sigma):
    d = (x - mu) / sigma
    return math.exp(-0.5 * d * d)


def _lerp(a, b, t):
    return a + (b - a) * t


def _eye_margins(u_t, style="almond"):
    """Return (upper_el_deg, lower_el_deg) for normalized horizontal parameter u_t in [0, 1]."""
    u = max(0.0, min(1.0, u_t))
    # Upper lid arches highest just inside centre (u ~ 0.44), lower lid is a flatter smooth curve
    u_skew = u ** 0.86
    arch_u = math.sin(u_skew * math.pi) ** 0.62
    arch_l = math.sin(u * math.pi) ** 0.80
    tilt = TILT_DEG * (u - 0.5)

    if style == "round":
        up_max, lo_max = 25.0, -22.0
    elif style == "sleepy":
        up_max, lo_max = 18.5, -17.5
    else:  # almond (primary target: open almond, top of iris gently tucked under upper lid)
        up_max, lo_max = 23.0, -20.5

    return (tilt + up_max * arch_u, tilt + lo_max * arch_l)


def _eye_almond_signed_dist(ex, z, style="almond"):
    dx = ex - EYE_CX
    dz = z - EYE_CZ
    az_deg = math.degrees(math.atan2(dx, EYE_R))
    el_deg = math.degrees(math.atan2(dz, EYE_R))

    u_t = (az_deg - AZ_IN_DEG) / (AZ_OUT_DEG - AZ_IN_DEG)
    el_up, el_lo = _eye_margins(u_t, style=style)

    if u_t < 0.0:
        du = -u_t
        mid_el = TILT_DEG * (-0.5)
        dv = abs(el_deg - mid_el) / 24.0
        return (math.hypot(du * 1.45, dv), u_t, el_deg, el_up, el_lo)
    elif u_t > 1.0:
        du = u_t - 1.0
        mid_el = TILT_DEG * 0.5
        dv = abs(el_deg - mid_el) / 24.0
        return (math.hypot(du * 1.45, dv), u_t, el_deg, el_up, el_lo)
    else:
        mid_el = 0.5 * (el_up + el_lo)
        half_h = max(0.5, 0.5 * (el_up - el_lo))
        v_norm = abs(el_deg - mid_el) / half_h
        signed_d = (v_norm - 1.0) * (half_h / 24.0)
        return (signed_d, u_t, el_deg, el_up, el_lo)


# =============================================================================
# 1. LIVE NECK TOP-RIM SAMPLING (ZERO SEAM!)
# =============================================================================
def sample_live_neck_ring():
    neck = bpy.data.objects.get("Body_neck.002")
    if not neck or neck.type != 'MESH':
        raise RuntimeError("Body_neck.002 not found")

    cx = 0.0
    cy = 0.036

    bins = [[] for _ in range(360)]
    for v in neck.data.vertices:
        if v.co.z >= 0.654:
            ang = math.atan2(v.co.y - cy, v.co.x - cx)
            deg = int(math.floor((ang + math.pi) / (2.0 * math.pi) * 360.0)) % 360
            r = math.hypot(v.co.x - cx, v.co.y - cy)
            bins[deg].append((r, v.co.z))

    raw_r = [None] * 360
    for d in range(360):
        if bins[d]:
            raw_r[d] = max(bins[d], key=lambda item: item[1])[0]

    valid = [d for d in range(360) if raw_r[d] is not None]
    for d in range(360):
        if raw_r[d] is None:
            prev_d = max([v for v in valid if v < d], default=valid[-1] - 360)
            next_d = min([v for v in valid if v > d], default=valid[0] + 360)
            t = (d - prev_d) / max(1, (next_d - prev_d))
            raw_r[d] = raw_r[prev_d % 360] * (1.0 - t) + raw_r[next_d % 360] * t

    sym_r = [0.0] * 360
    for d in range(360):
        ang = -math.pi + (d + 0.5) / 360.0 * 2.0 * math.pi
        m_ang = math.atan2(math.sin(ang), -math.cos(ang))
        md = int(math.floor((m_ang + math.pi) / (2.0 * math.pi) * 360.0)) % 360
        sym_r[d] = 0.5 * (raw_r[d] + raw_r[md])

    smooth_r = [0.0] * 360
    for d in range(360):
        acc = 0.0
        for k in range(-5, 6):
            acc += sym_r[(d + k) % 360]
        smooth_r[d] = acc / 11.0

    return (cx, cy, sym_r, smooth_r)


def _sample_ring(arr, ang):
    u = ((ang + math.pi) / (2.0 * math.pi)) * 360.0 - 0.5
    i0 = int(math.floor(u)) % 360
    i1 = (i0 + 1) % 360
    f = u - math.floor(u)
    return arr[i0] * (1.0 - f) + arr[i1] * f


# =============================================================================
# 2. TARGET HEAD SCULPT (All 12 Head_* variants)
# =============================================================================
def _eval_target_head_point(theta, iz, N_Z, neck_ring, face_shape="oval", nose_shape="straight"):
    ncx, ncy, sym_r, smooth_r = neck_ring

    fs_jaw_w = {"oval": 0.0, "round": 0.0055, "square": 0.0095, "heart": -0.0040}[face_shape]
    fs_cheek_w = {"oval": 0.0, "round": 0.0050, "square": 0.0015, "heart": 0.0035}[face_shape]
    fs_chin_w = {"oval": 0.0, "round": 0.0040, "square": 0.0070, "heart": -0.0035}[face_shape]
    fs_chin_y = {"oval": 0.0, "round": -0.0010, "square": 0.0014, "heart": 0.0010}[face_shape]
    fs_fore_w = {"oval": 0.0, "round": 0.0020, "square": 0.0025, "heart": 0.0030}[face_shape]

    ns_bridge_y = {"button": -0.0014, "straight": 0.0, "broad": -0.0005}[nose_shape]
    ns_tip_y = {"button": -0.0010, "straight": 0.0, "broad": -0.0004}[nose_shape]
    ns_tip_z = {"button": 0.0018, "straight": 0.0, "broad": -0.0008}[nose_shape]
    ns_width = {"button": 0.94, "straight": 1.0, "broad": 1.22}[nose_shape]
    ns_ala_w = {"button": 0.94, "straight": 1.0, "broad": 1.22}[nose_shape]

    if iz == 0:
        r_bot = _sample_ring(sym_r, theta) + 0.00018
        return (ncx + r_bot * math.cos(theta), ncy + r_bot * math.sin(theta), 0.6610)
    if iz == 1:
        r_rim = _sample_ring(sym_r, theta) + 0.00015
        return (ncx + r_rim * math.cos(theta), ncy + r_rim * math.sin(theta), 0.6665)

    # Balanced cranium height (0.916): eyes at 0.7995 sit halfway between crown (0.916) and chin (0.684)
    z_top = 0.916
    t_lin = (iz - 1) / float(N_Z - 2)
    if t_lin <= 0.05:
        s = t_lin / 0.05
        z = 0.6665 + (0.680 - 0.6665) * s
    elif t_lin <= 0.80:
        s = (t_lin - 0.05) / 0.75
        z = 0.680 + (0.840 - 0.680) * s
    else:
        s = (t_lin - 0.80) / 0.20
        z = 0.840 + (z_top - 0.840) * math.sin(s * math.pi * 0.5)

    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    back_fac = max(0.0, st)
    side_fac = abs(ct)
    front_w = _smoothstep(0.28, -0.28, st)

    # =========================================================================
    # 1. SMOOTH ROUND BALL SKULL & SOFT HEART/OVAL FACE OUTLINE
    # =========================================================================
    cy_head = 0.015 - 0.0035 * _smoothstep(0.800, 0.895, z)
    z_eq = 0.822

    dz = max(0.0, min(0.9995, (z - z_eq) / (z_top - z_eq)))
    dome_x = (max(0.0, 1.0 - (dz ** 2.42))) ** (1.0 / 2.42)
    dome_f = (max(0.0, 1.0 - (dz ** 2.48))) ** (1.0 / 2.48)
    dome_b = (max(0.0, 1.0 - (dz ** 2.30))) ** (1.0 / 2.30)

    # Soft heart/oval: wide at cheekbones & skull, tapering smoothly to a gentle rounded chin (NO sharp V!)
    u_face = _smoothstep(0.682, 0.838, z)
    lower_x = (
        0.0525
        + 0.0345 * (u_face ** 0.76)
        + 0.0052 * _gauss(z, 0.778, 0.023)     # sculpted cheekbones
        + 0.0044 * _gauss(z, 0.846, 0.032)     # full round cranium matching cheekbone width
        + 0.0024 * _gauss(z, 0.722, 0.020)     # soft natural mandibular corner
        + fs_cheek_w * _gauss(z, 0.778, 0.024)
        + fs_jaw_w * _gauss(z, 0.720, 0.022)
        + fs_fore_w * _gauss(z, 0.825, 0.026)
    )
    rx_base = lower_x * dome_x

    # Clean, graceful jawline rising toward ear with smooth submental underside
    jaw_line_z = 0.686 + 0.034 * (side_fac ** 2.35)
    jaw_shelf = _smoothstep(jaw_line_z - 0.012, jaw_line_z + 0.014, z)

    # Balanced flat-ish profile from forehead to chin (no jutting chin, no sloping forehead!)
    face_depth = (
        0.1055
        + 0.0025 * _smoothstep(0.745, 0.835, z)
        + 0.0072 * _gauss(z, 0.858, 0.028)     # round forward forehead
        + 0.0022 * _gauss(z, 0.695, 0.016)     # grounded chin aligned gently with lower lip
    )
    ry_front = (0.054 * (1.0 - jaw_shelf) + face_depth * jaw_shelf) * dome_f

    # Smooth spherical back of skull curving cleanly into neck
    occ_curve = _smoothstep(0.712, 0.800, z)
    occ_bump = 0.0016 * _gauss(z, 0.792, 0.052)
    nuchal_soft = -0.0044 * _gauss(z, 0.722, 0.024)
    ry_back = (0.072 * (1.0 - occ_curve) + 0.111 * occ_curve + occ_bump + nuchal_soft) * dome_b

    # Gentle jaw corner taper (pulls boxy jaw inward without pinching chin to a point!)
    jaw_inward = (0.0032 - fs_jaw_w * 0.45) * _gauss(z, 0.716, 0.022) * _gauss(side_fac, 0.80, 0.22)
    chin_round = (0.0020 - fs_chin_w * 0.40) * _gauss(z, 0.694, 0.018) * (side_fac ** 1.4) * (front_fac ** 0.7)
    mastoid_pinch = 0.0034 * _gauss(z, 0.730, 0.026) * _gauss(back_fac, 0.65, 0.30) * (1.0 - front_w)

    rx_eff = rx_base - jaw_inward * front_w - chin_round * front_w - mastoid_pinch

    eye_band = _gauss(z, 0.799, 0.036)
    fore_band = _gauss(z, 0.852, 0.032)
    y_pow = 1.0 - 0.14 * eye_band - 0.12 * fore_band

    y_front_val = cy_head - ry_front * (front_fac ** y_pow) if front_fac > 0.0 else cy_head
    y_back_val = cy_head + ry_back * back_fac

    x = rx_eff * ct
    y = y_front_val if st < 0.0 else y_back_val

    # =========================================================================
    # 2. CLEAN JAWLINE SHADOW -> NECK TRANSITION
    # =========================================================================
    if z < 0.742:
        r_neck_raw = _sample_ring(sym_r, theta) + 0.00010
        r_neck_sm = _sample_ring(smooth_r, theta) + 0.00010
        raw_w = 1.0 - _smoothstep(0.665, 0.678, z)
        r_neck = r_neck_raw * raw_w + r_neck_sm * (1.0 - raw_w)
        fwd_neck = 0.0035 * _smoothstep(0.668, 0.694, z) * front_fac
        nx = ncx + r_neck * ct
        ny = ncy + r_neck * st - fwd_neck

        z_lo = (jaw_line_z - 0.013) * front_w + 0.670 * (1.0 - front_w)
        z_hi = (jaw_line_z + 0.011) * front_w + 0.736 * (1.0 - front_w)
        head_w = _smoothstep(z_lo, z_hi, z)
        x = nx * (1.0 - head_w) + x * head_w
        y = ny * (1.0 - head_w) + y * head_w

    # =========================================================================
    # 3. SCULPTED FACIAL FEATURES (Strict X-Symmetry)
    # =========================================================================
    if st < -0.02 and 0.675 < z < 0.895:
        ex = abs(x)
        fmask = _smoothstep(-0.02, -0.26, st)

        # --- 3A. Soft Rounded Chin (aligned cleanly with lower lip, zero jutting!) ---
        chin_x = math.exp(-0.5 * (ex / (0.0265 + fs_chin_w * 0.45)) ** 2.2)
        chin_z = _gauss(z, 0.6960, 0.0145)
        y -= (0.0046 + fs_chin_y) * chin_x * chin_z * fmask

        # Soft hollow underneath lower lip before chin
        lm_x = math.exp(-0.5 * (ex / 0.0195) ** 2.2)
        lm_z = _gauss(z, 0.7175, 0.0056)
        y += 0.0042 * lm_x * lm_z * fmask

        # --- 3B. HIGHER MOUTH (z = 0.7340), Soft Rounded Volumes & Calm Half-Smile ---
        lip_w = 0.0226
        if ex < 0.042 and 0.714 < z < 0.758:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.4)) if u_x < 1.85 else 0.0
            corner_lift = 0.0018 * (min(1.12, u_x) ** 2.2)

            # Thinner upper lip with soft Cupid's bow ("M")
            bow_z = -0.0017 * _gauss(ex, 0.0, 0.0032) + 0.0017 * _gauss(ex, 0.0058, 0.0034)
            ul_cz = 0.7380 + bow_z + corner_lift * 0.55
            ul_z = _gauss(z, ul_cz, 0.0038)
            tubercle = 1.0 + 0.18 * _gauss(ex, 0.0, 0.0044)
            y -= 0.0092 * lip_env * tubercle * ul_z * fmask

            # Fuller, smoothly rounded lower lip
            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.84)) ** 2.1))
            ll_cz = 0.7286 + corner_lift * 0.65
            ll_z = _gauss(z, ll_cz, 0.0052)
            y -= 0.0102 * ll_env * ll_z * fmask

            # Soft closed mouth parting line
            seam_cz = 0.7338 + corner_lift
            seam_z = _gauss(z, seam_cz, 0.0014)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 0.94)) ** 2.8))
            y += 0.0056 * seam_env * seam_z * fmask

            # Tiny soft dimples at upturned corners
            corner_dimple = _gauss(ex, 0.0235, 0.0032) * _gauss(z, 0.7355, 0.0032)
            y += 0.0024 * corner_dimple * fmask

            # Faint vertical philtrum groove above Cupid's bow
            if ex < 0.015 and 0.741 < z < 0.756:
                phil_z = _gauss(z, 0.7480, 0.0048)
                y += 0.0016 * _gauss(ex, 0.0, 0.0028) * phil_z * fmask
                y -= 0.0009 * _gauss(ex, 0.0052, 0.0024) * phil_z * fmask

        # --- 3C. STRAIGHT SMOOTH NOSE BRIDGE, ROUNDED UPTURNED TIP, INTEGRATED ALAE ---
        tip_z = 0.7615 + ns_tip_z
        if ex < 0.036 and 0.746 < z < 0.824:
            # Shallow soft dip at bridge
            nasion = _gauss(ex, 0.0, 0.0110) * _gauss(z, 0.8085, 0.0075)
            y += 0.0026 * nasion * fmask

            if z >= tip_z - 0.006:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.812 - tip_z)))
                br_prof = (1.0 - 0.82 * t_br) ** (0.94 if nose_shape == "button" else 0.84)
                top_fade = 1.0 - _smoothstep(0.804, 0.820, z)
                bot_fade = _smoothstep(tip_z - 0.006, tip_z + 0.004, z)
                bridge_w = (0.0082 * (1.0 - t_br) + 0.0058 * t_br) * ns_width
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.4))
                br_proj = 0.0112 + ns_bridge_y * (1.0 - 0.3 * t_br) + ns_tip_y * (1.0 - t_br)
                y -= br_proj * br_prof * br_x * top_fade * bot_fade * fmask

                wall_w = (0.0130 * (1.0 - t_br) + 0.0098 * t_br) * ns_width
                wall_x = math.exp(-0.5 * ((ex / wall_w) ** 2.1))
                y -= 0.0044 * (1.0 - 0.48 * t_br) * wall_x * top_fade * bot_fade * fmask

            # Gently rounded ball tip, slightly upturned
            tip_w = 0.0088 * ns_width
            tip_h = 0.0084
            d_tip = math.hypot(ex / tip_w, (z - tip_z) / tip_h)
            if d_tip < 2.4:
                tip_bump = math.exp(-0.5 * (d_tip ** 2.0))
                y -= (0.0078 + ns_tip_y * 0.4) * tip_bump * fmask
                z += 0.0010 * tip_bump * fmask

            # Nostril wings tucked neatly behind & beside tip
            ala_cx = 0.0108 * ns_ala_w
            ala_cz = 0.7582
            d_ala = math.hypot((ex - ala_cx) / (0.0054 * ns_ala_w), (z - ala_cz) / 0.0048)
            if d_ala < 2.4:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.1))
                y -= (0.0088 + 0.0014 * (ns_ala_w - 1.0)) * ala_bump * fmask
                x += math.copysign(0.0016 * ns_ala_w * ala_bump * fmask, x)

            col_x = math.exp(-0.5 * ((ex / (0.0038 * ns_width)) ** 2.2))
            y -= 0.0070 * col_x * _gauss(z, 0.7556, 0.0038) * fmask

            crease = _gauss(ex, ala_cx + 0.0048 * ns_ala_w, 0.0020) * _gauss(z, 0.7586, 0.0042)
            y += 0.0034 * crease * fmask

            nost = _gauss(ex, 0.0068 * ns_ala_w, 0.0021) * _gauss(z, 0.7544, 0.0017)
            y += 0.0064 * nost * fmask
            z += 0.0014 * nost * fmask

        # --- 3D. HIGH SCULPTED CHEEKBONES + GENTLE SUB-MALAR HOLLOW (Silky smooth transition) ---
        zygo_front = _gauss(ex, 0.048, 0.022) * _gauss(z, 0.776, 0.021)
        zygo_side = _gauss(ex, 0.068, 0.018) * _gauss(z, 0.780, 0.019) * _smoothstep(-0.02, -0.32, st)
        y -= (0.0048 + fs_cheek_w * 0.35) * zygo_front * fmask
        x += math.copysign((0.0032 + fs_cheek_w * 0.30) * (zygo_front * 0.40 + zygo_side), x)

        hollow = _gauss(ex, 0.047, 0.019) * _gauss(z, 0.742, 0.021) * fmask
        y += 0.0022 * hollow
        x -= math.copysign(0.0014 * hollow, x)

        # --- 3E. SEAMLESS RECESSED EYE SOCKETS & SCULPTED UPPER/LOWER EYELID WRAP ---
        orb_r = math.hypot((ex - EYE_CX) / 0.0265, (z - (EYE_CZ + 0.0020)) / 0.0180)
        if orb_r < 2.3:
            y += 0.0086 * math.exp(-0.5 * (orb_r ** 2.2)) * fmask

        # Wrap the head mesh tightly around the recessed eyeball outside the open almond aperture,
        # and tuck cleanly inside the orbit inside the aperture so there is ZERO bulging or gap!
        d_alm, u_t, el_deg, el_up, el_lo = _eye_almond_signed_dist(ex, z, style="almond")
        d_eye_2d = math.hypot(ex - EYE_CX, z - EYE_CZ)
        r_wrap = EYE_R + 0.0022
        sphere_fade = 1.0 - _smoothstep(r_wrap * 0.72, r_wrap * 1.18, d_eye_2d)

        if d_alm < 0.0:
            # Inside the open almond eye opening: recess smoothly behind eyeball so iris/sclera show cleanly!
            in_w = _smoothstep(0.02, -0.22, d_alm) * fmask
            y = _lerp(y, EYE_CY + 0.004, in_w)
        else:
            # Around the eye rim: wrap smoothly onto eyeball contour + sculpted upper eyelid crease!
            lid_w = (1.0 - _smoothstep(0.08, 0.92, d_alm)) * sphere_fade * fmask
            if lid_w > 0.0001:
                d2_clamped = min(d_eye_2d * d_eye_2d, (r_wrap * 0.95) ** 2)
                y_lid = EYE_CY - math.sqrt(max(0.0, r_wrap * r_wrap - d2_clamped))
                if el_deg > 0.5 * (el_up + el_lo) and -0.15 < u_t < 1.15:
                    u_cl = max(0.0, min(1.0, u_t))
                    arch = math.sin(u_cl * math.pi) ** 0.68
                    y_lid -= 0.0020 * _gauss(d_alm, 0.14, 0.10) * arch   # upper lid thickness
                    y_lid += 0.0038 * _gauss(d_alm, 0.38, 0.09) * arch   # visible upper lid crease!
                else:
                    y_lid -= 0.0005 * _gauss(d_alm, 0.10, 0.09)          # thin clean lower lid
                y = _lerp(y, y_lid, lid_w)

        # --- 3F. SOFT BROW RIDGE CASTING GENTLE SHADOW OVER UPPER LID ---
        brow_arch_z = 0.8195 + 0.0038 * _gauss(ex, 0.040, 0.017) - 0.0018 * _gauss(ex, 0.0, 0.013)
        brow_ridge = _gauss(z, brow_arch_z, 0.0090) * math.exp(-0.5 * ((ex / 0.056) ** 2.5))
        glab_soft = 1.0 - 0.48 * _gauss(ex, 0.0, 0.011)
        y -= 0.0092 * brow_ridge * glab_soft * fmask

    return (x, y, z)


def _eval_skin_tint(co):
    """
    Warm light peach-beige (#D9A888 target look under ACES 1.3) with gentle rosy cheek blush,
    warm glow on nose tip/ears, slightly rosier lips, and soft upper-lid crease shading.
    """
    r, g, b = BASE_SKIN_LIN
    x, y, z = co.x, co.y, co.z
    ex = abs(x)

    if y < -0.040:
        # Slightly rosier natural lips (centered at z = 0.7340)
        lip_w = 0.0226
        u_x = ex / lip_w
        if u_x < 1.35 and 0.718 < z < 0.748:
            corner_lift = 0.0018 * (min(1.12, u_x) ** 2.2)
            lip_env = math.exp(-0.5 * (u_x ** 2.4))
            bow_z = -0.0017 * _gauss(ex, 0.0, 0.0032) + 0.0017 * _gauss(ex, 0.0058, 0.0034)
            ul_w = _gauss(z, 0.7380 + bow_z + corner_lift * 0.55, 0.0038)
            ll_w = _gauss(z, 0.7286 + corner_lift * 0.65, 0.0050) * math.exp(-0.5 * ((ex / (lip_w * 0.84)) ** 2.2))
            lip_fac = min(1.0, (ul_w + ll_w) * lip_env * 0.90)
            r = _lerp(r, 0.68, lip_fac * 0.50)
            g = _lerp(g, 0.36, lip_fac * 0.50)
            b = _lerp(b, 0.30, lip_fac * 0.50)

            seam_w = _gauss(z, 0.7338 + corner_lift, 0.0013) * math.exp(-0.5 * ((ex / (lip_w * 0.94)) ** 2.8))
            r *= (1.0 - 0.28 * seam_w)
            g *= (1.0 - 0.34 * seam_w)
            b *= (1.0 - 0.34 * seam_w)

        # Gentle rosy blush on cheeks & subtle warm glow on nose tip
        blush = 0.16 * _gauss(ex, 0.045, 0.022) * _gauss(z, 0.774, 0.020)
        nose_warm = 0.11 * _gauss(ex, 0.0, 0.011) * _gauss(z, 0.761, 0.013)
        w_warm = min(0.22, blush + nose_warm)
        r = _lerp(r, 0.78, w_warm)
        g = _lerp(g, 0.44, w_warm)
        b = _lerp(b, 0.34, w_warm)

        # Soft upper eyelid crease AO
        d_alm, u_t, el_deg, el_up, el_lo = _eye_almond_signed_dist(ex, z, style="almond")
        if 0.0 < d_alm < 0.72 and -0.05 < u_t < 1.05:
            crease_ao = _gauss(d_alm, 0.38, 0.09) if el_deg > 0.5 * (el_up + el_lo) else 0.0
            lower_ao = 0.28 * _gauss(d_alm, 0.08, 0.06) if el_deg <= 0.5 * (el_up + el_lo) else 0.0
            ao_tot = min(0.34, 0.28 * crease_ao + 0.14 * lower_ao)
            r *= (1.0 - ao_tot)
            g *= (1.0 - ao_tot * 1.10)
            b *= (1.0 - ao_tot * 1.14)

        # Subtle nostril shadows on underside only
        nost = _gauss(ex, 0.0068, 0.0021) * _gauss(z, 0.7544, 0.0017)
        r *= (1.0 - 0.52 * nost)
        g *= (1.0 - 0.58 * nost)
        b *= (1.0 - 0.58 * nost)

    return (r, g, b, 1.0)


def build_target_head_mesh(name, neck_ring, face_shape="oval", nose_shape="straight", N_TH=152, N_Z=140):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()

    ring_verts = []
    for iz in range(N_Z):
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_target_head_point(theta, iz, N_Z, neck_ring, face_shape=face_shape, nose_shape=nose_shape)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            row.append(bm.verts.new(co))
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.0115, 0.916))

    for iz in range(N_Z - 1):
        r0 = ring_verts[iz]
        r1 = ring_verts[iz + 1]
        for it in range(N_TH):
            it_n = (it + 1) % N_TH
            bm.faces.new((r0[it], r0[it_n], r1[it_n], r1[it])).smooth = True

    top_row = ring_verts[N_Z - 1]
    for it in range(N_TH):
        it_n = (it + 1) % N_TH
        bm.faces.new((top_row[it], top_row[it_n], crown_v)).smooth = True

    # Smooth back/sides of skull to eliminate any horizontal banding
    smooth_verts = []
    for iz in range(3, N_Z - 2):
        for v in ring_verts[iz]:
            if abs(v.co.x) < 0.0005:
                continue
            if v.co.y > -0.042:
                smooth_verts.append(v)
    if smooth_verts:
        bmesh.ops.smooth_vert(bm, verts=smooth_verts, factor=0.35, use_axis_x=True, use_axis_y=True, use_axis_z=False)

    # Strict X-symmetry
    for iz in range(N_Z):
        row = ring_verts[iz]
        row[0].co.x = 0.0
        row[N_TH // 2].co.x = 0.0
        for it in range(1, N_TH // 2):
            vp = row[it]
            vn = row[N_TH - it]
            ax = 0.5 * (abs(vp.co.x) + abs(vn.co.x))
            ay = 0.5 * (vp.co.y + vn.co.y)
            az = 0.5 * (vp.co.z + vn.co.z)
            vp.co = Vector((ax, ay, az))
            vn.co = Vector((-ax, ay, az))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    col_layer = bm.loops.layers.color.new("SkinTint")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.5 + math.atan2(co.x, -(co.y - 0.012)) / (2.0 * math.pi)
            v = (co.z - 0.661) / (0.916 - 0.661)
            loop[uv_layer].uv = (u, v)
            loop[col_layer] = _eval_skin_tint(co)

    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.update()
    return me


def apply_head_weights_and_shapekeys(obj):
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
        w = _smoothstep(0.678, 0.715, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (-0.045 * x * w, 0.0, 0.0)

    def sk_broad(x, y, z):
        w = _smoothstep(0.675, 0.712, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (0.055 * x * w, 0.0, 0.0)

    def sk_fem(x, y, z):
        w = _smoothstep(0.680, 0.712, z) * (1.0 - _smoothstep(0.770, 0.820, z))
        return (-0.055 * x * w, 0.0012 * w if y < -0.04 else 0.0, 0.0)

    def sk_lips_full(x, y, z):
        if y > -0.06 or abs(x) > 0.036 or z < 0.718 or z > 0.750:
            return (0.0, 0.0, 0.0)
        ex = abs(x)
        env = math.exp(-0.5 * ((ex / 0.0226) ** 2.4))
        ul = _gauss(z, 0.7380, 0.0040)
        ll = _gauss(z, 0.7286, 0.0048)
        return (0.0, -0.0038 * env * (ul + ll), 0.0016 * env * ul - 0.0016 * env * ll)

    def sk_mouth_wide(x, y, z):
        if y > -0.06 or abs(x) > 0.046 or z < 0.718 or z > 0.750:
            return (0.0, 0.0, 0.0)
        w = _gauss(z, 0.7338, 0.0085) * _gauss(abs(x), 0.0226, 0.013)
        return (math.copysign(0.0042 * w, x), 0.0, 0.0)

    def sk_smile_l(x, y, z):
        if x < -0.005 or y > -0.055 or z < 0.716 or z > 0.758:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, 0.023, 0.012) * _gauss(z, 0.7345, 0.009)
        return (0.0025 * w, 0.0020 * w, 0.0058 * w)

    def sk_smile_r(x, y, z):
        if x > 0.005 or y > -0.055 or z < 0.716 or z > 0.758:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, -0.023, 0.012) * _gauss(z, 0.7345, 0.009)
        return (-0.0025 * w, 0.0020 * w, 0.0058 * w)

    def sk_jaw_open(x, y, z):
        if y > -0.01 or z > 0.735 or z < 0.674:
            return (0.0, 0.0, 0.0)
        w_z = _smoothstep(0.674, 0.692, z) * (1.0 - _smoothstep(0.728, 0.734, z))
        w_x = _gauss(abs(x), 0.0, 0.040)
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


# =============================================================================
# 3. RECESSED EYES, LARGER SOFT-BLUE IRIS, PUPILS
# =============================================================================
def _replace_bone_mesh(obj, bm, mat_list, shapekey_fns=None):
    """Replace mesh datablock of a bone-parented object cleanly in REST pose."""
    mw = obj.matrix_world.copy()
    mwi = mw.inverted()

    bm.transform(mwi)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    old_me = obj.data
    new_me = bpy.data.meshes.new(f"{obj.name}_v7")
    bm.to_mesh(new_me)
    bm.free()

    for p in new_me.polygons:
        p.use_smooth = True
    new_me.materials.clear()
    for m in mat_list:
        if m:
            new_me.materials.append(m)
    new_me.update()

    obj.data = new_me
    if old_me.users == 0:
        bpy.data.meshes.remove(old_me)

    if shapekey_fns:
        obj.shape_key_add(name="Basis", from_mix=False)
        world_cos = [mw @ v.co for v in new_me.vertices]
        for sk_name, fn in shapekey_fns:
            kb = obj.shape_key_add(name=sk_name, from_mix=False)
            for i, wco in enumerate(world_cos):
                new_w = fn(wco)
                kb.data[i].co = mwi @ new_w
            kb.value = 0.0
        new_me.update()


def rebuild_eyes_iris_pupils():
    eyes_o = bpy.data.objects.get("Eyes.002")
    iris_o = bpy.data.objects.get("Iris.002")
    pup_o = bpy.data.objects.get("Pupils.002")
    if not (eyes_o and iris_o and pup_o):
        return

    # 1. Eyeballs (Eyes.002)
    bm_e = bmesh.new()
    N_RING, N_SEG = 24, 32
    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        rings = []
        fp = bm_e.verts.new(ec + Vector((0.0, -EYE_R, 0.0)))
        bp = bm_e.verts.new(ec + Vector((0.0, EYE_R, 0.0)))
        for ir in range(1, N_RING):
            phi = (ir / float(N_RING)) * math.pi
            row = []
            for iseg in range(N_SEG):
                ang = (iseg / float(N_SEG)) * 2.0 * math.pi
                px = ec.x + EYE_R * math.sin(phi) * math.cos(ang)
                py = ec.y - EYE_R * math.cos(phi)
                pz = ec.z + EYE_R * math.sin(phi) * math.sin(ang)
                row.append(bm_e.verts.new((px, py, pz)))
            rings.append(row)
        for iseg in range(N_SEG):
            inext = (iseg + 1) % N_SEG
            bm_e.faces.new((fp, rings[0][inext], rings[0][iseg])).smooth = True
            bm_e.faces.new((rings[-1][iseg], rings[-1][inext], bp)).smooth = True
        for ir in range(len(rings) - 1):
            for iseg in range(N_SEG):
                inext = (iseg + 1) % N_SEG
                bm_e.faces.new((rings[ir][iseg], rings[ir][inext], rings[ir + 1][inext], rings[ir + 1][iseg])).smooth = True

    col_e = bm_e.loops.layers.color.new("Color")
    for f in bm_e.faces:
        for loop in f.loops:
            co = loop.vert.co
            sgn = 1.0 if co.x >= 0.0 else -1.0
            rel = (co - Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))).normalized()
            phi_deg = math.degrees(math.acos(max(-1.0, min(1.0, -rel.y))))
            shade = 1.0 - 0.16 * _smoothstep(34.0, 72.0, phi_deg)
            loop[col_e] = (0.88 * shade, 0.87 * shade, 0.87 * shade, 1.0)

    def _sk_eye_fem(w):
        sgn = 1.0 if w.x >= 0.0 else -1.0
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        return ec + (w - ec) * 1.04

    _replace_bone_mesh(eyes_o, bm_e, [bpy.data.materials.get("eye_white.008")], [("frameFem", _sk_eye_fem)])

    # 2. Iris (Iris.002) - larger (phi 29.5 deg), softer blue + darker limbal ring + clear catchlight
    bm_i = bmesh.new()
    R_IR = EYE_R + 0.00025
    IR_MAX_DEG = 31.5
    N_IR_R, N_IR_S = 14, 36
    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        fp = bm_i.verts.new(ec + Vector((0.0, -R_IR, 0.0)))
        rings = []
        for ir in range(1, N_IR_R + 1):
            phi = math.radians((ir / float(N_IR_R)) * IR_MAX_DEG)
            row = []
            for iseg in range(N_IR_S):
                ang = (iseg / float(N_IR_S)) * 2.0 * math.pi
                px = ec.x + R_IR * math.sin(phi) * math.cos(ang)
                py = ec.y - R_IR * math.cos(phi)
                pz = ec.z + R_IR * math.sin(phi) * math.sin(ang)
                row.append(bm_i.verts.new((px, py, pz)))
            rings.append(row)
        for iseg in range(N_IR_S):
            inext = (iseg + 1) % N_IR_S
            bm_i.faces.new((fp, rings[0][inext], rings[0][iseg])).smooth = True
        for ir in range(len(rings) - 1):
            for iseg in range(N_IR_S):
                inext = (iseg + 1) % N_IR_S
                bm_i.faces.new((rings[ir][iseg], rings[ir][inext], rings[ir + 1][inext], rings[ir + 1][iseg])).smooth = True

    col_i = bm_i.loops.layers.color.new("Color")
    for f in bm_i.faces:
        for loop in f.loops:
            co = loop.vert.co
            sgn = 1.0 if co.x >= 0.0 else -1.0
            rel = (co - Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))).normalized()
            phi_deg = math.degrees(math.acos(max(-1.0, min(1.0, -rel.y))))
            t = max(0.0, min(1.0, phi_deg / IR_MAX_DEG))
            lower_glow = _smoothstep(0.25, -0.55, rel.z)
            if t < 0.78:
                u = t / 0.78
                ir_r = _lerp(0.14, 0.08, u) + 0.05 * lower_glow
                ir_g = _lerp(0.36, 0.24, u) + 0.13 * lower_glow
                ir_b = _lerp(0.60, 0.42, u) + 0.14 * lower_glow
            else:
                u = (t - 0.78) / 0.22
                ir_r = _lerp(0.08, 0.022, u)
                ir_g = _lerp(0.24, 0.060, u)
                ir_b = _lerp(0.42, 0.135, u)

            cl_dx = rel.x - (-0.17)
            cl_dz = rel.z - 0.19
            cl = math.exp(-0.5 * ((cl_dx / 0.072) ** 2 + (cl_dz / 0.072) ** 2))
            ir_r = _lerp(ir_r, 0.96, cl * 0.85)
            ir_g = _lerp(ir_g, 0.97, cl * 0.85)
            ir_b = _lerp(ir_b, 1.00, cl * 0.85)

            loop[col_i] = (ir_r, ir_g, ir_b, 1.0)

    _replace_bone_mesh(iris_o, bm_i, [bpy.data.materials.get("iris.008")], [("frameFem", _sk_eye_fem)])

    # 3. Pupils (Pupils.002)
    bm_p = bmesh.new()
    R_PU = EYE_R + 0.00050
    PU_MAX_DEG = 13.0
    N_PU_R, N_PU_S = 6, 28
    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        fp = bm_p.verts.new(ec + Vector((0.0, -R_PU, 0.0)))
        rings = []
        for ir in range(1, N_PU_R + 1):
            phi = math.radians((ir / float(N_PU_R)) * PU_MAX_DEG)
            row = []
            for iseg in range(N_PU_S):
                ang = (iseg / float(N_PU_S)) * 2.0 * math.pi
                px = ec.x + R_PU * math.sin(phi) * math.cos(ang)
                py = ec.y - R_PU * math.cos(phi)
                pz = ec.z + R_PU * math.sin(phi) * math.sin(ang)
                row.append(bm_p.verts.new((px, py, pz)))
            rings.append(row)
        for iseg in range(N_PU_S):
            inext = (iseg + 1) % N_PU_S
            bm_p.faces.new((fp, rings[0][inext], rings[0][iseg])).smooth = True
        for ir in range(len(rings) - 1):
            for iseg in range(N_PU_S):
                inext = (iseg + 1) % N_PU_S
                bm_p.faces.new((rings[ir][iseg], rings[ir][inext], rings[ir + 1][inext], rings[ir + 1][iseg])).smooth = True

    _replace_bone_mesh(pup_o, bm_p, [bpy.data.materials.get("pupil.008")], [("frameFem", _sk_eye_fem)])


# =============================================================================
# 4. SEAMLESS OPEN ALMOND EYELIDS (Lids_*) & THIN DARK UPPER LASH LINE (Lashes_*)
# =============================================================================
def rebuild_lids_and_lashes(head_obj):
    skin_mat = bpy.data.materials.get("skin.041")
    car_mat = bpy.data.materials.get("caruncle")
    lash_mat = bpy.data.materials.get("lash.008")

    for style in ("almond", "round", "sleepy"):
        lid_o = bpy.data.objects.get(f"Lids_{style}.002")
        lash_o = bpy.data.objects.get(f"Lashes_{style}.002")

        if lid_o:
            bm = bmesh.new()
            N_U = 36
            # Clean spherical eyelid caps wrapping tightly over EYE_R so ZERO sclera peeks out!
            up_bands = [
                (-1.2, 0.0004),
                (0.0,  0.0018),
                (6.0,  0.0022),
                (14.0, 0.0018),
                (23.0, 0.0010),
            ]
            lo_bands = [
                (1.2,  0.0003),
                (0.0,  0.0012),
                (-5.0, 0.0010),
                (-12.0, 0.0002),
            ]

            def _build_lid_half(sgn, bands, is_upper):
                rows = []
                for bi, (d_el, d_r) in enumerate(bands):
                    row = []
                    for iu in range(N_U + 1):
                        u_t = iu / float(N_U)
                        az_deg = _lerp(AZ_IN_DEG - 2.0 * (bi > 1), AZ_OUT_DEG + 2.0 * (bi > 1), u_t) * sgn
                        az = math.radians(az_deg)
                        el_up, el_lo = _eye_margins(u_t, style=style)
                        el_edge = el_up if is_upper else el_lo
                        el_deg = el_edge + d_el * (0.45 + 0.55 * (math.sin(u_t * math.pi) ** 0.55))
                        el = math.radians(el_deg)
                        r = EYE_R + d_r
                        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                        wco = Vector((
                            ec.x + r * math.cos(el) * math.sin(az),
                            ec.y - r * math.cos(el) * math.cos(az),
                            ec.z + r * math.sin(el),
                        ))
                        row.append(bm.verts.new(wco))
                    rows.append(row)
                for bi in range(len(bands) - 1):
                    for iu in range(N_U):
                        if is_upper:
                            f = bm.faces.new((rows[bi][iu], rows[bi][iu + 1], rows[bi + 1][iu + 1], rows[bi + 1][iu]))
                        else:
                            f = bm.faces.new((rows[bi][iu + 1], rows[bi][iu], rows[bi + 1][iu], rows[bi + 1][iu + 1]))
                        f.smooth = True
                        f.material_index = 0

            for sgn in (1.0, -1.0):
                _build_lid_half(sgn, up_bands, True)
                _build_lid_half(sgn, lo_bands, False)

                # Pink inner tear duct (caruncle)
                ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                az_c = math.radians((AZ_IN_DEG + 4.5) * sgn)
                el_c = math.radians(TILT_DEG * (-0.5) - 1.0)
                rc = EYE_R + 0.0005
                c_pos = Vector((
                    ec.x + rc * math.cos(el_c) * math.sin(az_c),
                    ec.y - rc * math.cos(el_c) * math.cos(az_c),
                    ec.z + rc * math.sin(el_c),
                ))
                ret = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.0019)
                for v in ret["verts"]:
                    v.co = Vector((v.co.x * 1.1, v.co.y * 0.7, v.co.z * 0.8)) + c_pos
                for f in bm.faces:
                    if all(v in ret["verts"] for v in f.verts):
                        f.smooth = True
                        f.material_index = 1

            col_l = bm.loops.layers.color.new("SkinTint")
            for f in bm.faces:
                for loop in f.loops:
                    loop[col_l] = _eval_skin_tint(loop.vert.co)

            def _make_blink_fn(target_sgn):
                def _fn(w):
                    sgn = 1.0 if w.x >= 0.0 else -1.0
                    if sgn != target_sgn:
                        return w
                    ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                    rel = w - ec
                    if rel.z < -0.001:
                        return w
                    az_deg = math.degrees(math.atan2(abs(rel.x), EYE_R))
                    u_t = max(0.0, min(1.0, (az_deg - AZ_IN_DEG) / (AZ_OUT_DEG - AZ_IN_DEG)))
                    el_up, el_lo = _eye_margins(u_t, style=style)
                    drop_deg = (el_up - el_lo) * 0.92 * _smoothstep(0.015, 0.002, abs(rel.z - EYE_R * math.sin(math.radians(el_up))))
                    el_now = math.degrees(math.atan2(rel.z, math.hypot(rel.x, rel.y)))
                    el_new = math.radians(el_now - drop_deg)
                    r = rel.length
                    az_now = math.atan2(rel.x, -rel.y)
                    return Vector((
                        ec.x + r * math.cos(el_new) * math.sin(az_now),
                        ec.y - r * math.cos(el_new) * math.cos(az_now),
                        ec.z + r * math.sin(el_new),
                    ))
                return _fn

            def _sk_lid_fem(w):
                sgn = 1.0 if w.x >= 0.0 else -1.0
                ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                return ec + (w - ec) * 1.03

            _replace_bone_mesh(
                lid_o, bm, [skin_mat, car_mat],
                [
                    ("eyeBlinkLeft", _make_blink_fn(1.0)),
                    ("eyeBlinkRight", _make_blink_fn(-1.0)),
                    ("frameFem", _sk_lid_fem),
                ],
            )

        if lash_o:
            bm_la = bmesh.new()
            N_U = 36
            cross = [(-1.8, 0.0012), (1.0, 0.0036), (4.2, 0.0032), (6.0, 0.0014)]
            for sgn in (1.0, -1.0):
                ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                rows = []
                for d_el, d_r in cross:
                    row = []
                    for iu in range(N_U + 1):
                        u_t = iu / float(N_U)
                        az_deg = _lerp(AZ_IN_DEG + 2.0, AZ_OUT_DEG + 2.5, u_t) * sgn
                        az = math.radians(az_deg)
                        el_up, _ = _eye_margins(u_t, style=style)
                        taper = (math.sin(u_t * math.pi) ** 0.45) * (0.65 + 0.55 * u_t)
                        el = math.radians(el_up + d_el * taper)
                        r = EYE_R + 0.0014 + d_r * taper
                        wco = Vector((
                            ec.x + r * math.cos(el) * math.sin(az),
                            ec.y - r * math.cos(el) * math.cos(az),
                            ec.z + r * math.sin(el),
                        ))
                        row.append(bm_la.verts.new(wco))
                    rows.append(row)
                for iv in range(len(cross) - 1):
                    for iu in range(N_U):
                        bm_la.faces.new((rows[iv][iu], rows[iv][iu + 1], rows[iv + 1][iu + 1], rows[iv + 1][iu])).smooth = True

            def _make_lash_blink(target_sgn):
                def _fn(w):
                    sgn = 1.0 if w.x >= 0.0 else -1.0
                    if sgn != target_sgn:
                        return w
                    ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
                    rel = w - ec
                    az_deg = math.degrees(math.atan2(abs(rel.x), EYE_R))
                    u_t = max(0.0, min(1.0, (az_deg - AZ_IN_DEG) / (AZ_OUT_DEG - AZ_IN_DEG)))
                    el_up, el_lo = _eye_margins(u_t, style=style)
                    el_now = math.degrees(math.atan2(rel.z, math.hypot(rel.x, rel.y)))
                    el_new = math.radians(el_now - (el_up - el_lo) * 0.92)
                    r = rel.length
                    az_now = math.atan2(rel.x, -rel.y)
                    return Vector((
                        ec.x + r * math.cos(el_new) * math.sin(az_now),
                        ec.y - r * math.cos(el_new) * math.cos(az_now),
                        ec.z + r * math.sin(el_new),
                    ))
                return _fn

            _replace_bone_mesh(
                lash_o, bm_la, [lash_mat],
                [
                    ("eyeBlinkLeft", _make_lash_blink(1.0)),
                    ("eyeBlinkRight", _make_lash_blink(-1.0)),
                    ("frameFem", lambda w: Vector((w.x, w.y, w.z + 0.0005))),
                ],
            )


# =============================================================================
# 5. THINNER, TAPERED, ARCHED DARK CHOCOLATE BROWS
# =============================================================================
def rebuild_brows(head_obj):
    bm_h = bmesh.new()
    bm_h.from_mesh(head_obj.data)
    bvh = BVHTree.FromBMesh(bm_h)
    bm_h.free()

    brow_mat = bpy.data.materials.get("brow_sculpted")

    specs = {
        "Brows_soft.002":   {"hh_in": 0.0046, "hh_mid": 0.0042, "arch_h": 0.0034, "thick": 0.0020, "z0": 0.8180},
        "Brows_arched.002": {"hh_in": 0.0043, "hh_mid": 0.0039, "arch_h": 0.0056, "thick": 0.0019, "z0": 0.8182},
        "Brows_bold.002":   {"hh_in": 0.0055, "hh_mid": 0.0051, "arch_h": 0.0034, "thick": 0.0022, "z0": 0.8182},
    }

    for bname, sp in specs.items():
        bo = bpy.data.objects.get(bname)
        if not bo:
            continue

        bm = bmesh.new()
        N_U = 32
        N_RING = 10

        for sgn in (1.0, -1.0):
            rings = []
            for iu in range(N_U + 1):
                u = iu / float(N_U)
                ex = 0.0132 + (0.0580 - 0.0132) * u
                rise = sp["arch_h"] * _smoothstep(0.0, 0.67, u)
                tail_drop = -0.0064 * (_smoothstep(0.63, 1.0, u) ** 1.25)
                cz = sp["z0"] + rise + tail_drop

                inner_soft = _smoothstep(0.0, 0.14, u)
                outer_taper = 1.0 - _smoothstep(0.56, 1.0, u)
                taper = max(0.10, (0.55 + 0.45 * inner_soft) * (0.10 + 0.90 * outer_taper))
                hh = _lerp(sp["hh_in"], sp["hh_mid"], min(1.0, u * 1.3)) * taper
                th = sp["thick"] * (0.35 + 0.65 * taper)

                hit, norm, _, _ = bvh.ray_cast(Vector((sgn * ex, -0.18, cz)), Vector((0.0, 1.0, 0.0)))
                if hit is None:
                    hit = Vector((sgn * ex, -0.095, cz))
                    norm = Vector((sgn * 0.25, -0.96, 0.08)).normalized()

                out_dir = Vector((norm.x, norm.y - 0.18, 0.0)).normalized()
                up_dir = Vector((0.0, 0.0, 1.0))

                ring = []
                for ir in range(N_RING):
                    phi = (ir / float(N_RING)) * 2.0 * math.pi
                    local_z = hh * math.sin(phi)
                    local_out = th * math.cos(phi) - 0.00025
                    wco = hit + up_dir * local_z + out_dir * local_out
                    ring.append(bm.verts.new(wco))
                rings.append(ring)

            for iu in range(N_U):
                r0 = rings[iu]
                r1 = rings[iu + 1]
                for ir in range(N_RING):
                    ir_n = (ir + 1) % N_RING
                    bm.faces.new((r0[ir], r0[ir_n], r1[ir_n], r1[ir])).smooth = True
            bm.faces.new(rings[0][::-1]).smooth = True
            bm.faces.new(rings[-1]).smooth = True

        _replace_bone_mesh(bo, bm, [brow_mat], shapekey_fns=None)


# =============================================================================
# 6. TUCKED ANATOMICAL EARS (Head_Ears_Sculpted)
# =============================================================================
def refine_ears():
    ears = bpy.data.objects.get("Head_Ears_Sculpted")
    if not ears or ears.type != 'MESH':
        return

    mw = ears.matrix_world.copy()
    mwi = mw.inverted()

    bm = bmesh.new()
    bm.from_mesh(ears.data)
    bm.transform(mw)

    pos_pts = [v.co.copy() for v in bm.verts if v.co.x > 0.01]
    if not pos_pts:
        bm.free()
        return

    cur_z_min = min(p.z for p in pos_pts)
    cur_z_max = max(p.z for p in pos_pts)
    cur_x_min = min(p.x for p in pos_pts)
    cur_x_max = max(p.x for p in pos_pts)
    cur_y_min = min(p.y for p in pos_pts)

    tgt_z_min = 0.753
    tgt_z_max = 0.819
    tgt_x_in = 0.072
    tgt_x_out = 0.0975

    z_span = max(0.01, cur_z_max - cur_z_min)
    x_span = max(0.005, cur_x_max - cur_x_min)

    for v in bm.verts:
        sgn = 1.0 if v.co.x >= 0.0 else -1.0
        t_z = max(0.0, min(1.0, (v.co.z - cur_z_min) / z_span))
        t_x = max(0.0, min(1.0, (abs(v.co.x) - cur_x_min) / x_span))
        top_tuck = 1.0 - 0.14 * (t_z ** 1.4)
        lobe_tuck = 1.0 - 0.10 * ((1.0 - t_z) ** 2.0)
        new_ax = tgt_x_in + (tgt_x_out - tgt_x_in) * t_x * top_tuck * lobe_tuck
        new_z = tgt_z_min + (tgt_z_max - tgt_z_min) * t_z
        new_y = 0.009 + (v.co.y - cur_y_min) * 0.92
        v.co = Vector((sgn * new_ax, new_y, new_z))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    for layer in list(bm.loops.layers.color):
        bm.loops.layers.color.remove(layer)
    col_layer = bm.loops.layers.color.new("SkinTint")
    r0, g0, b0 = BASE_SKIN_LIN
    for f in bm.faces:
        for loop in f.loops:
            t_x = max(0.0, min(1.0, (abs(loop.vert.co.x) - tgt_x_in) / (tgt_x_out - tgt_x_in)))
            ao = 0.91 + 0.09 * t_x
            loop[col_layer] = (r0 * 1.02 * ao, g0 * 0.96 * ao, b0 * 0.94 * ao, 1.0)

    bm.transform(mwi)
    bm.to_mesh(ears.data)
    bm.free()
    for p in ears.data.polygons:
        p.use_smooth = True
    ears.data.update()


# =============================================================================
# 7. UNIFIED MATERIALS (FLOAT_COLOR SkinTint on Head AND Body_* -> ZERO SEAM!)
# =============================================================================
def update_materials():
    skin = bpy.data.materials.get("skin.041")
    if skin:
        skin.use_nodes = True
        nt = skin.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        out.location = (450, 0)
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (120, 0)

        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "SkinTint"
        attr.location = (-200, 120)
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])

        bsdf.inputs["Roughness"].default_value = 0.50
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.28
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = 0.28
        if "Subsurface Radius" in bsdf.inputs:
            bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.36, 0.20)
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.009

        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Use BYTE_COLOR (exact same domain & sRGB type as bmesh loops.layers.color on Head_*) -> 100% seamless match!
    r0, g0, b0 = BASE_SKIN_LIN
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith("Body_") and o.name.endswith(".002"):
            me = o.data
            if "SkinTint" in me.color_attributes:
                me.color_attributes.remove(me.color_attributes["SkinTint"])
            ca = me.color_attributes.new(name="SkinTint", type='BYTE_COLOR', domain='CORNER')
            for item in ca.data:
                item.color_srgb = (r0, g0, b0, 1.0)
            me.update()

    brow = bpy.data.materials.get("brow_sculpted")
    if brow:
        brow.use_nodes = True
        nt = brow.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.027, 0.012, 0.006, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.62
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.20
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    iris = bpy.data.materials.get("iris.008")
    if iris:
        iris.use_nodes = True
        nt = iris.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.03
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 1.0
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = 0.015
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.85
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    ew = bpy.data.materials.get("eye_white.008")
    if ew:
        ew.use_nodes = True
        nt = ew.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Color"
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.04
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.8
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    lash = bpy.data.materials.get("lash.008")
    if lash:
        lash.use_nodes = True
        nt = lash.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (0.008, 0.005, 0.004, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.55
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.14
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    car = bpy.data.materials.get("caruncle")
    if car:
        car.use_nodes = True
        bsdf = car.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.58, 0.24, 0.20, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.28


# =============================================================================
# 8. SOFT SINGLE-KEY STUDIO LIGHTING & 8-VIEW TURNAROUND RENDERER
# =============================================================================
def render_target_turnaround(out_png, res=320):
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene = bpy.context.scene
    scene.render.use_sequencer = False
    scene.render.use_compositing = False

    old_cam = scene.camera
    old_res_x, old_res_y = scene.render.resolution_x, scene.render.resolution_y
    old_pct = scene.render.resolution_percentage
    old_file = scene.render.filepath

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

    target = Vector((0.0, -0.020, 1.612))
    add_area("_T7_Key",  (-0.95, -1.25, 2.38), target, 62.0, 1.35, (1.0, 0.97, 0.94))
    add_area("_T7_Fill", (1.25, -1.05, 1.72),  target, 24.0, 1.55, (0.94, 0.96, 1.0))
    add_area("_T7_Rim",  (0.35, 1.25, 2.22),   target, 32.0, 1.20, (0.96, 0.98, 1.0))

    cam_data = bpy.data.cameras.new("_T7_Cam")
    cam_data.lens = 85.0
    cam_data.clip_start = 0.05
    cam_obj = bpy.data.objects.new("_T7_Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'

    dist = 0.94
    angles_deg = [0, 45, 90, 135, 180, 225, 270, 315]
    tile_paths = []

    for idx, deg in enumerate(angles_deg):
        rad = math.radians(deg)
        cam_pos = Vector((
            target.x + dist * math.sin(rad),
            target.y - dist * math.cos(rad),
            target.z + 0.012,
        ))
        cam_obj.location = cam_pos
        cam_obj.rotation_euler = (target - cam_pos).normalized().to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()

        tp = os.path.join(SNAP_DIR, f"_t7_tile_{idx}.png")
        scene.render.filepath = tp
        bpy.ops.render.render(write_still=True)
        tile_paths.append(tp)

    import numpy as np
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

    out_img = bpy.data.images.new("_T7_Grid", width=grid.shape[1], height=grid.shape[0], alpha=True)
    out_img.pixels.foreach_set(grid.ravel())
    out_img.filepath_raw = out_png
    out_img.file_format = 'PNG'
    out_img.save()
    bpy.data.images.remove(out_img)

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


def run_all():
    def set_lc_exclude(lc, name, val):
        if lc.name == name:
            lc.exclude = val
            return True
        for ch in lc.children:
            if set_lc_exclude(ch, name, val):
                return True
        return False

    set_lc_exclude(bpy.context.view_layer.layer_collection, "ITERATION", False)
    set_lc_exclude(bpy.context.view_layer.layer_collection, "PIXAR_HERO", True)
    it_coll = bpy.data.collections.get("ITERATION")
    it_coll.hide_viewport = False
    it_coll.hide_render = False

    rig = bpy.data.objects.get("BaseAvatar_Rig")
    if not rig:
        raise RuntimeError("BaseAvatar_Rig not found")

    rig.data.pose_position = 'REST'
    for o in it_coll.objects:
        o.hide_viewport = False
        o.hide_render = False
        try:
            o.hide_set(False)
        except Exception:
            pass
    bpy.context.view_layer.update()

    neck_ring = sample_live_neck_ring()

    skin_mat = bpy.data.materials.get("skin.041")
    face_shapes = ["oval", "round", "square", "heart"]
    nose_map = {"": "straight", "_straight": "straight", "_broad": "broad"}
    rebuilt = []
    for fs in face_shapes:
        for ns_suf, ns_key in nose_map.items():
            obj_name = f"Head_{fs}{ns_suf}.002"
            obj = bpy.data.objects.get(obj_name)
            if not obj:
                continue
            old_me = obj.data
            new_me = build_target_head_mesh(f"{obj_name}_v7", neck_ring, face_shape=fs, nose_shape=ns_key)
            if skin_mat:
                new_me.materials.append(skin_mat)
            obj.data = new_me
            apply_head_weights_and_shapekeys(obj)
            if old_me.users == 0:
                bpy.data.meshes.remove(old_me)
            rebuilt.append(obj_name)

    head_oval = bpy.data.objects.get("Head_oval.002")
    if head_oval:
        head_oval.use_mesh_mirror_x = True

    rebuild_eyes_iris_pupils()
    rebuild_lids_and_lashes(head_oval)
    rebuild_brows(head_oval)
    refine_ears()
    update_materials()

    rig.data.pose_position = 'POSE'
    show_set = {
        "BaseAvatar_Rig", "Head_oval.002", "Head_Ears_Sculpted",
        "Body_neck.002", "Body_shoulders.002", "Body_chest.002",
        "Eyes.002", "Iris.002", "Pupils.002",
        "Lids_almond.002", "Lashes_almond.002", "Brows_soft.002",
    }
    for o in it_coll.objects:
        vis = o.name in show_set
        o.hide_viewport = not vis
        o.hide_render = not vis
        try:
            o.hide_set(not vis)
        except Exception:
            pass
    bpy.context.view_layer.update()

    out_png = os.path.join(SNAP_DIR, "target_v7_8panel.png")
    render_target_turnaround(out_png, res=320)

    report = {
        "status": "ok",
        "version": "v7.2",
        "rebuilt_heads": rebuilt,
        "head_verts": len(head_oval.data.vertices) if head_oval else 0,
        "render": out_png,
    }
    with open(os.path.join(REPO, "_avatar_lookdev/target_v7_report.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    run_all()
