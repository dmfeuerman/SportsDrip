"""
Anatomical Head, Face, Ear, Eye, Brow, and Neck/Bust Resculpt (v4 - Pass 3)
Matches the 8-panel grey turnaround reference with strict X-axis symmetry:
- Classic 1/3-1/3-1/3 facial proportions (fuller lower face / lowered structured chin)
- Single crisp jawline shelf (no double-pinch crease), distinct mandibular angle beneath ears
- Vertical forehead profile curving gracefully into wider parietal cranium & rounded occiput
- Closer-set eyes inside deep sculpted orbital sockets, clear upper/lower eyelid folds, flush brows
- Narrow straight nasal bridge, softly rounded natural tip, distinct alae & recessed nostrils
- Full sculpted lips with crisp Cupid's bow, philtrum, clean corners, and labiomental crease
- Prominent cheekbones with natural sub-malar planes
- Ears tucked back and aligned brow-to-nose-base with crisp helix/antihelix/concha/tragus
- Watertight sculpted neck & bust (SCM muscles, suprasternal notch, throat, clavicles, trapezius)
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


NEW_EYE_CX = 0.0352
EYE_CY = -0.0802
EYE_CZ = 0.8012


def _eval_anatomical_head_point(theta, iz, N_Z, face_shape="oval", nose_shape="straight"):
    ncx, ncy, sym_r, sym_z, smooth_r = _load_neck_ring()

    # Variant deltas
    fs_jaw_w = {"oval": 0.0, "round": 0.0065, "square": 0.0105, "heart": -0.0070}[face_shape]
    fs_cheek_w = {"oval": 0.0, "round": 0.0070, "square": 0.0020, "heart": 0.0040}[face_shape]
    fs_chin_w = {"oval": 0.0, "round": 0.0045, "square": 0.0085, "heart": -0.0060}[face_shape]
    fs_chin_y = {"oval": 0.0, "round": -0.0018, "square": 0.0022, "heart": 0.0018}[face_shape]
    fs_fore_w = {"oval": 0.0, "round": 0.0020, "square": 0.0030, "heart": 0.0040}[face_shape]

    ns_bridge_y = {"button": -0.0015, "straight": 0.0, "broad": -0.0005}[nose_shape]
    ns_tip_y = {"button": -0.0010, "straight": 0.0, "broad": -0.0004}[nose_shape]
    ns_tip_z = {"button": 0.0020, "straight": 0.0, "broad": -0.0008}[nose_shape]
    ns_width = {"button": 0.96, "straight": 1.0, "broad": 1.26}[nose_shape]
    ns_ala_w = {"button": 0.96, "straight": 1.0, "broad": 1.26}[nose_shape]

    # Seamless collar wrapping Body_neck.002 top rim
    if iz == 0:
        r_bot = _sample_ring(sym_r, theta) + 0.00020
        return (ncx + r_bot * math.cos(theta), ncy + r_bot * math.sin(theta), 0.6620)
    if iz == 1:
        r_rim = _sample_ring(sym_r, theta) + 0.00018
        return (ncx + r_rim * math.cos(theta), ncy + r_rim * math.sin(theta), 0.6670)

    # Dense Z rings across jaw/chin, lips, nose, eyes, brow
    t_lin = (iz - 1) / float(N_Z - 2)
    if t_lin <= 0.05:
        s = t_lin / 0.05
        z = 0.6670 + (0.680 - 0.6670) * s
    elif t_lin <= 0.80:
        s = (t_lin - 0.05) / 0.75
        z = 0.680 + (0.844 - 0.680) * s
    else:
        s = (t_lin - 0.80) / 0.20
        z = 0.844 + (0.938 - 0.844) * math.sin(s * math.pi * 0.5)

    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    back_fac = max(0.0, st)
    side_fac = abs(ct)
    front_w = _smoothstep(0.24, -0.24, st)

    # =========================================================================
    # 1. C2-CONTINUOUS CRANIUM & BALANCED HUMAN HEAD ENVELOPE
    # =========================================================================
    cy_head = 0.015
    z_eq = 0.830
    z_top = 0.938

    dz = max(0.0, min(0.9995, (z - z_eq) / (z_top - z_eq)))
    dome_x = (max(0.0, 1.0 - (dz ** 2.34))) ** (1.0 / 2.34)
    dome_f = (max(0.0, 1.0 - (dz ** 2.18))) ** (1.0 / 2.18)
    dome_b = (max(0.0, 1.0 - (dz ** 2.12))) ** (1.0 / 2.12)

    u_face = max(0.0, min(1.0, (z - 0.680) / (z_eq - 0.680)))
    lower_x = (
        0.068
        + 0.0285 * _smoothstep(0.0, 0.90, u_face)
        + 0.0040 * _gauss(z, 0.782, 0.024)   # zygomatic breadth
        + 0.0030 * _gauss(z, 0.832, 0.028)   # temple fullness
        + 0.0026 * _gauss(z, 0.864, 0.025)   # upper parietal breadth
        + fs_cheek_w * _gauss(z, 0.774, 0.025)
        + fs_jaw_w * _gauss(z, 0.722, 0.022)
        + fs_fore_w * _gauss(z, 0.822, 0.026)
    )
    rx_base = lower_x * dome_x

    # Balanced lower-third jawline: chin bottom at z=0.687, sweeping cleanly to mandibular angle at z=0.720
    jaw_line_z = 0.687 + 0.033 * (side_fac ** 1.65)
    # SINGLE clean submental shelf (no double-pinch!)
    jaw_shelf = _smoothstep(jaw_line_z - 0.012, jaw_line_z + 0.014, z)

    # Vertical forehead profile curving gracefully into crown
    face_depth = (
        0.1140
        + 0.0045 * _smoothstep(0.750, 0.832, z)
        + 0.0034 * _gauss(z, 0.854, 0.024)   # clean vertical forehead (not bulbous)
        + 0.0025 * _gauss(z, 0.697, 0.015)   # structured chin volume
    )
    ry_front = (0.048 * (1.0 - jaw_shelf) + face_depth * jaw_shelf) * dome_f

    # Rounded occiput + clear nuchal indentation
    occ_curve = _smoothstep(0.722, 0.805, z)
    nuchal_notch = -0.0095 * _gauss(z, 0.732, 0.018)
    occ_full = 0.0058 * _gauss(z, 0.848, 0.032)
    ry_back = (0.078 * (1.0 - occ_curve) + 0.125 * occ_curve + nuchal_notch + occ_full) * dome_b

    # Jawline, mandibular angle (gonion), and gentle chin taper
    gonion_mask = _gauss(side_fac, 0.86, 0.16) * _gauss(z, 0.722, 0.016)
    chin_taper_zone = _gauss(z, 0.698, 0.024)
    corner_fac = (side_fac ** 1.35) * (front_fac ** 0.75)
    v_taper = (0.0075 - fs_chin_w * 0.70) * chin_taper_zone * corner_fac

    # Crisp jawline edge right along jaw_line_z
    jaw_ridge = _gauss(z, jaw_line_z + 0.005, 0.0075) * _smoothstep(0.18, 0.82, side_fac) * front_w
    temple_plane = _gauss(z, 0.838, 0.024) * _gauss(side_fac, 0.88, 0.14) * _smoothstep(0.08, 0.42, front_fac)
    mastoid_pinch = 0.0048 * _gauss(z, 0.732, 0.024) * _gauss(back_fac, 0.65, 0.30) * (1.0 - front_w)

    rx_eff = (
        rx_base
        - v_taper * front_w
        + (0.0052 + fs_jaw_w * 0.45) * gonion_mask * front_w
        + 0.0026 * jaw_ridge
        - 0.0024 * temple_plane
        - mastoid_pinch
    )

    ry_front_eff = ry_front + 0.0020 * jaw_ridge
    eye_band = _gauss(z, 0.802, 0.036)
    fore_band = _gauss(z, 0.850, 0.030)
    y_pow = 1.0 - 0.14 * eye_band - 0.10 * fore_band

    y_front_val = cy_head - ry_front_eff * (front_fac ** y_pow) if front_fac > 0.0 else cy_head
    y_back_val = cy_head + ry_back * back_fac

    x = rx_eff * ct
    y = y_front_val if st < 0.0 else y_back_val

    # =========================================================================
    # 2. SEAMLESS BLEND TO BODY_NECK.002 COLLAR
    # =========================================================================
    if z < 0.728:
        r_neck_raw = _sample_ring(sym_r, theta) + 0.00010
        r_neck_sm = _sample_ring(smooth_r, theta) + 0.00010
        raw_w = 1.0 - _smoothstep(0.665, 0.676, z)
        r_neck = r_neck_raw * raw_w + r_neck_sm * (1.0 - raw_w)
        nx = ncx + r_neck * ct
        ny = ncy + r_neck * st

        z_lo = (jaw_line_z - 0.016) * front_w + 0.676 * (1.0 - front_w)
        z_hi = (jaw_line_z + 0.008) * front_w + 0.720 * (1.0 - front_w)
        head_w = _smoothstep(z_lo, z_hi, z)
        x = nx * (1.0 - head_w) + x * head_w
        y = ny * (1.0 - head_w) + y * head_w

    # =========================================================================
    # 3. SCULPTED ANATOMICAL FACIAL PLANES & FEATURES (Strict X-Symmetry)
    # =========================================================================
    if st < -0.02 and 0.678 < z < 0.895:
        ex = abs(x)
        fmask = _smoothstep(-0.02, -0.26, st)

        # --- 3A. Structured Forward Chin + Subtle Labiomental Crease ---
        chin_x = math.exp(-0.5 * (ex / (0.0255 + fs_chin_w * 0.55)) ** 2.4)
        chin_z = _gauss(z, 0.6975, 0.0115)
        y -= (0.0068 + fs_chin_y) * chin_x * chin_z * fmask
        # Subtle squared chin-corner fullness
        chin_edge = _gauss(ex, 0.0155, 0.0065) * _gauss(z, 0.6965, 0.0085)
        y -= 0.0014 * chin_edge * fmask

        # Clean labiomental crease separating lower lip from chin
        lm_x = math.exp(-0.5 * (ex / 0.0185) ** 2.2)
        lm_z = _gauss(z, 0.7125, 0.0046)
        y += 0.0048 * lm_x * lm_z * fmask

        # --- 3B. Full, Sculpted Anatomical Lips + Cupid's Bow + Philtrum ---
        lip_w = 0.0218
        if ex < 0.040 and 0.710 < z < 0.754:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.8)) if u_x < 1.8 else 0.0

            # Full upper lip with crisp Cupid's bow
            bow_z_shift = -0.0018 * _gauss(ex, 0.0, 0.0032) + 0.0016 * _gauss(ex, 0.0056, 0.0032)
            ul_center_z = 0.7318 + bow_z_shift - 0.0014 * (u_x ** 2.0) * min(1.0, u_x)
            ul_z = _gauss(z, ul_center_z, 0.0039)
            tubercle = 1.0 + 0.22 * _gauss(ex, 0.0, 0.0042)
            y -= 0.0096 * lip_env * tubercle * ul_z * fmask

            # Crisp upper vermilion ridge (white roll)
            ver_u = _gauss(z, ul_center_z + 0.0035, 0.0013) * math.exp(-0.5 * ((ex / 0.015) ** 2.4))
            y -= 0.0018 * ver_u * fmask

            # Full cushioned lower lip
            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.82)) ** 2.4))
            ll_center_z = 0.7222 + 0.0012 * (u_x ** 2.0) * min(1.0, u_x)
            ll_z = _gauss(z, ll_center_z, 0.0046)
            ll_pillows = 1.0 + 0.14 * _gauss(ex, 0.0050, 0.0048)
            y -= 0.0094 * ll_env * ll_pillows * ll_z * fmask

            # Tight oral fissure (stays cleanly within lip width!)
            seam_z_curve = 0.7274 + 0.0005 * _gauss(ex, 0.0, 0.0038) - 0.0004 * _gauss(ex, 0.019, 0.005)
            seam_z = _gauss(z, seam_z_curve, 0.0014)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 0.98)) ** 3.2))
            y += 0.0062 * seam_env * seam_z * fmask

            # Subtle mouth corner dimples (no harsh cheek trench!)
            corner_pocket = _gauss(ex, 0.0226, 0.0028) * _gauss(z, 0.7274, 0.0028)
            y += 0.0030 * corner_pocket * fmask
            modiolus = _gauss(ex, 0.0275, 0.0045) * _gauss(z, 0.7272, 0.0055)
            y -= 0.0012 * modiolus * fmask

            # Crisp Philtrum (central dimple + twin columns)
            if ex < 0.015 and 0.734 < z < 0.753:
                phil_z = _gauss(z, 0.7430, 0.0052)
                y += 0.0026 * _gauss(ex, 0.0, 0.0030) * phil_z * fmask
                y -= 0.0016 * _gauss(ex, 0.0054, 0.0022) * phil_z * fmask

        # --- 3C. Narrow Straight Anatomical Nose + Softly Rounded Natural Tip ---
        tip_z = 0.7595 + ns_tip_z
        if ex < 0.034 and 0.744 < z < 0.816:
            nasion = _gauss(ex, 0.0, 0.0095) * _gauss(z, 0.8075, 0.0055)
            y += 0.0036 * nasion * fmask

            if z >= tip_z - 0.004:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.806 - tip_z)))
                br_prof = (1.0 - t_br) ** (1.02 if nose_shape == "button" else 0.78)
                top_fade = 1.0 - _smoothstep(0.800, 0.814, z)
                bot_fade = _smoothstep(tip_z - 0.004, tip_z + 0.003, z)
                bridge_w = (0.0076 * (1.0 - t_br) + 0.0058 * t_br) * ns_width
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.4))
                br_proj = (0.0128 + ns_bridge_y * (1.0 - 0.3 * t_br) + ns_tip_y * (1.0 - t_br))
                y -= br_proj * br_prof * br_x * top_fade * bot_fade * fmask

                wall_w = (0.0130 * (1.0 - t_br) + 0.0102 * t_br) * ns_width
                wall_x = math.exp(-0.5 * ((ex / wall_w) ** 2.0))
                y -= 0.0048 * (1.0 - 0.55 * t_br) * wall_x * top_fade * bot_fade * fmask

            # Softly rounded natural tip dome (eliminates any pointy profile!)
            tip_w = 0.0090 * ns_width
            tip_h = 0.0086
            d_tip = math.hypot(ex / tip_w, (z - tip_z) / tip_h)
            if d_tip < 2.2:
                tip_bump = math.exp(-0.5 * (d_tip ** 2.0))
                y -= (0.0070 + ns_tip_y * 0.45) * tip_bump * fmask

            # Distinct nostril wings (alae)
            ala_cx = 0.0115 * ns_ala_w
            ala_cz = 0.7562
            ala_rx = 0.0054 * ns_ala_w
            ala_rz = 0.0054
            d_ala = math.hypot((ex - ala_cx) / ala_rx, (z - ala_cz) / ala_rz)
            if d_ala < 2.4:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.2))
                y -= (0.0102 + 0.0018 * (ns_ala_w - 1.0)) * ala_bump * fmask
                x += math.copysign(0.0020 * ns_ala_w * ala_bump * fmask, x)

            # Clean columella
            col_w = 0.0038 * ns_width
            col_z = _gauss(z, 0.7534, 0.0038)
            col_x = math.exp(-0.5 * ((ex / col_w) ** 2.2))
            y -= 0.0068 * col_x * col_z * fmask

            # Crisp alar groove
            crease_x = _gauss(ex, ala_cx + 0.0050 * ns_ala_w, 0.0020)
            crease_z = _gauss(z, 0.7570, 0.0044)
            y += 0.0032 * crease_x * crease_z * fmask

            # Recessed nostril openings underneath
            nost_x = _gauss(ex, 0.0075 * ns_ala_w, 0.0024)
            nost_z = _gauss(z, 0.7518, 0.0019)
            y += 0.0064 * nost_x * nost_z * fmask
            z += 0.0011 * nost_x * nost_z * fmask

        # --- 3D. Prominent Cheekbones (Zygomatic Arches) + Gentle Sub-Malar Hollows ---
        zygo_front = _gauss(ex, 0.048, 0.018) * _gauss(z, 0.774, 0.015)
        zygo_arch = _gauss(ex, 0.072, 0.018) * _gauss(z, 0.782, 0.014) * _smoothstep(-0.02, -0.35, st)
        y -= (0.0050 + fs_cheek_w * 0.35) * zygo_front * fmask
        x += math.copysign((0.0030 + fs_cheek_w * 0.30) * (zygo_front * 0.45 + zygo_arch), x)

        # Gentle sub-malar hollow (sculptural planes without gauntness)
        hollow_x = _gauss(ex, 0.050, 0.017)
        hollow_z = _gauss(z, 0.742, 0.017)
        hollow_mask = hollow_x * hollow_z * fmask
        y += 0.0026 * hollow_mask
        x -= math.copysign(0.0018 * hollow_mask, x)

        # --- 3E. Deep Orbital Sockets, Defined Orbital Rim & Eyelid Folds ---
        eye_cx = NEW_EYE_CX  # 0.0352
        eye_cy = EYE_CY      # -0.0802
        eye_cz = EYE_CZ      # 0.8012
        eye_r = 0.0210

        orb_dx = (ex - eye_cx) / 0.0245
        orb_dz = (z - (eye_cz + 0.0015)) / 0.0158
        orb_r = math.hypot(orb_dx, orb_dz)
        if orb_r < 2.2:
            orb_depth = math.exp(-0.5 * (orb_r ** 2.4))
            y += 0.0085 * orb_depth * fmask

        dx_e = (ex - eye_cx) / 0.0175
        dz_e = (z - eye_cz) / 0.0082
        r_e = math.hypot(dx_e, dz_e)
        if r_e < 2.0:
            ap_recess = math.exp(-0.5 * (r_e ** 3.2))
            y += 0.0165 * ap_recess * fmask

        d2_sphere = (ex - eye_cx) ** 2 + (z - eye_cz) ** 2
        if d2_sphere < eye_r * eye_r:
            y_sphere_front = eye_cy - math.sqrt(eye_r * eye_r - d2_sphere)
            enclose_w = _smoothstep(0.78, 1.06, r_e) * fmask
            if enclose_w > 0.0 and y > y_sphere_front:
                y = y * (1.0 - enclose_w) + y_sphere_front * enclose_w

        ulid_arc_z = eye_cz + 0.0115 - 0.0036 * ((ex - eye_cx) / 0.018) ** 2.0
        ulid_fold = _gauss(z, ulid_arc_z, 0.0022) * _gauss(ex, eye_cx, 0.0165)
        y -= 0.0034 * ulid_fold * fmask
        ulid_crease = _gauss(z, ulid_arc_z + 0.0028, 0.0016) * _gauss(ex, eye_cx, 0.0155)
        y += 0.0030 * ulid_crease * fmask

        llid_arc_z = eye_cz - 0.0108 + 0.0026 * ((ex - eye_cx) / 0.018) ** 2.0
        llid_fold = _gauss(z, llid_arc_z, 0.0024) * _gauss(ex, eye_cx, 0.0160)
        y -= 0.0026 * llid_fold * fmask
        trough = _gauss(z, llid_arc_z - 0.0038, 0.0024) * _gauss(ex, eye_cx - 0.003, 0.0165)
        y += 0.0024 * trough * fmask

        # --- 3F. Defined, Slightly Arched Brow Ridge & Frontal Planes ---
        brow_arch_z = 0.8195 + 0.0036 * _gauss(ex, 0.042, 0.016) - 0.0020 * _gauss(ex, 0.0, 0.012)
        brow_ridge = _gauss(z, brow_arch_z, 0.0070) * math.exp(-0.5 * ((ex / 0.056) ** 2.6))
        y -= 0.0064 * brow_ridge * fmask

        fore_boss = _gauss(z, 0.854, 0.022) * _gauss(ex, 0.030, 0.025)
        y -= 0.0018 * fore_boss * fmask

    return (x, y, z)


def build_anatomical_head_mesh(name, face_shape="oval", nose_shape="straight", N_TH=144, N_Z=132):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()

    ring_verts = []
    for iz in range(N_Z):
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_anatomical_head_point(theta, iz, N_Z, face_shape=face_shape, nose_shape=nose_shape)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            v = bm.verts.new(co)
            row.append(v)
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.015, 0.938))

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
            u = 0.5 + math.atan2(co.x, -(co.y - 0.015)) / (2.0 * math.pi)
            v = (co.z - 0.662) / (0.938 - 0.662)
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
        w = _smoothstep(0.678, 0.715, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (-0.045 * x * w, 0.0, 0.0)

    def sk_broad(x, y, z):
        w = _smoothstep(0.675, 0.712, z) * (1.0 - _smoothstep(0.810, 0.870, z))
        return (0.055 * x * w, 0.0, 0.0)

    def sk_fem(x, y, z):
        w = _smoothstep(0.680, 0.712, z) * (1.0 - _smoothstep(0.770, 0.820, z))
        return (-0.065 * x * w, 0.0015 * w if y < -0.04 else 0.0, 0.0)

    def sk_lips_full(x, y, z):
        if y > -0.06 or abs(x) > 0.036 or z < 0.714 or z > 0.742:
            return (0.0, 0.0, 0.0)
        ex = abs(x)
        env = math.exp(-0.5 * ((ex / 0.020) ** 2.4))
        ul = _gauss(z, 0.7318, 0.0039)
        ll = _gauss(z, 0.7222, 0.0046)
        dy = -0.0040 * env * (ul + ll)
        dz = 0.0018 * env * ul - 0.0018 * env * ll
        return (0.0, dy, dz)

    def sk_mouth_wide(x, y, z):
        if y > -0.06 or abs(x) > 0.048 or z < 0.712 or z > 0.744:
            return (0.0, 0.0, 0.0)
        w = _gauss(z, 0.7274, 0.0085) * _gauss(abs(x), 0.021, 0.014)
        return (math.copysign(0.0045 * w, x), 0.0, 0.0)

    def sk_smile_l(x, y, z):
        if x < -0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, 0.023, 0.013) * _gauss(z, 0.7278, 0.010)
        return (0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_smile_r(x, y, z):
        if x > 0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, -0.023, 0.013) * _gauss(z, 0.7278, 0.010)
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


def shift_paired_eye_object(obj, dx_inward, dy_back):
    if not obj or obj.type != 'MESH':
        return
    mw = obj.matrix_world.copy()
    mwi = mw.inverted()

    def _shift_verts(vlist):
        for v in vlist:
            w = mw @ v.co
            if w.x > 0.001:
                w.x -= dx_inward
            elif w.x < -0.001:
                w.x += dx_inward
            w.y += dy_back
            v.co = mwi @ w

    _shift_verts(obj.data.vertices)
    if obj.data.shape_keys:
        for kb in obj.data.shape_keys.key_blocks:
            _shift_verts(kb.data)
    obj.data.update()


def fit_brows_to_head(head_obj, brow_names):
    from mathutils.bvhtree import BVHTree
    bm_h = bmesh.new()
    bm_h.from_mesh(head_obj.data)
    bm_h.transform(head_obj.matrix_world)
    bvh = BVHTree.FromBMesh(bm_h)
    bm_h.free()

    for bname in brow_names:
        bo = bpy.data.objects.get(bname)
        if not bo or bo.type != 'MESH':
            continue
        mw = bo.matrix_world.copy()
        mwi = mw.inverted()

        for v in bo.data.vertices:
            w = mw @ v.co
            sgn = 1.0 if w.x >= 0 else -1.0
            ex = abs(w.x)
            ex_new = max(0.011, ex - 0.0052)
            arch_dz = 0.0014 * _gauss(ex_new, 0.042, 0.014) - 0.0010 * _gauss(ex_new, 0.018, 0.010)
            w_target = Vector((sgn * ex_new, w.y + 0.008, w.z - 0.0008 + arch_dz))
            ray_orig = Vector((w_target.x, -0.18, w_target.z))
            ray_dir = Vector((0.0, 1.0, 0.0))
            hit, norm, idx, dist = bvh.ray_cast(ray_orig, ray_dir)
            if hit is not None:
                rel_front = max(0.0, min(1.0, (-0.098 - w.y) / 0.016))
                w_final = hit + Vector((0.0, -(0.0002 + 0.0013 * rel_front), 0.0))
            else:
                w_final = w_target
            v.co = mwi @ w_final

        bo.data.update()


def resculpt_ears(ears_obj):
    if not ears_obj or ears_obj.type != 'MESH':
        return
    me = ears_obj.data
    mw = ears_obj.matrix_world.copy()
    mwi = mw.inverted()

    pos_pts = [mw @ v.co for v in me.vertices if (mw @ v.co).x > 0.05]
    if not pos_pts:
        return
    min_x = min(p.x for p in pos_pts); max_x = max(p.x for p in pos_pts)
    min_y = min(p.y for p in pos_pts); max_y = max(p.y for p in pos_pts)
    min_z = min(p.z for p in pos_pts); max_z = max(p.z for p in pos_pts)
    cy_cur = 0.5 * (min_y + max_y)
    cz_cur = 0.5 * (min_z + max_z)

    target_cz = 0.7850
    target_cy = 0.0235
    z_scale = 0.065 / max(0.01, (max_z - min_z))
    y_scale = 0.94

    for v in me.vertices:
        w = mw @ v.co
        sgn = 1.0 if w.x >= 0 else -1.0
        ex = abs(w.x)

        u_x = (ex - min_x) / max(0.001, (max_x - min_x))
        u_y = (w.y - cy_cur)
        u_z = (w.z - cz_cur)

        top_flare = 0.0045 * _smoothstep(-0.015, 0.030, u_z)
        ex_new = 0.0915 + top_flare + (ex - min_x) * 0.66
        y_new = target_cy + u_y * y_scale
        z_new = target_cz + u_z * z_scale

        concha_d = math.hypot((u_y + 0.002) / 0.010, (u_z + 0.002) / 0.014)
        if concha_d < 1.3 and u_x < 0.75:
            ex_new -= 0.0025 * math.exp(-0.5 * (concha_d ** 2.0))
        tragus_d = math.hypot((u_y + 0.014) / 0.005, (u_z + 0.005) / 0.006)
        if tragus_d < 1.8:
            ex_new += 0.0022 * math.exp(-0.5 * (tragus_d ** 2.0))

        v.co = mwi @ Vector((sgn * ex_new, y_new, z_new))

    for p in me.polygons:
        p.use_smooth = True
    me.update()


def _eval_bust_displacement(x, y, z):
    ex = abs(x)
    sgn = 1.0 if x >= 0.0 else -1.0

    top_fade = 1.0 - _smoothstep(0.648, 0.661, z)
    bot_fade = _smoothstep(0.518, 0.545, z)
    arm_fade = 1.0 - _smoothstep(0.145, 0.172, ex)
    mask = top_fade * bot_fade * arm_fade
    if mask <= 1e-5:
        return (0.0, 0.0, 0.0)

    dx = 0.0
    dy = 0.0
    dz = 0.0

    # 1. Sternocleidomastoid (SCM) muscles
    if 0.552 < z < 0.662 and y < 0.045:
        t_scm = max(0.0, min(1.0, (z - 0.562) / (0.662 - 0.562)))
        scm_x = 0.012 + 0.040 * t_scm
        scm_y = -0.048 + 0.072 * t_scm
        d_scm = math.hypot((ex - scm_x) / 0.0105, (y - scm_y) / 0.016)
        scm_env = _smoothstep(0.552, 0.568, z) * (1.0 - _smoothstep(0.645, 0.660, z))
        scm_ridge = math.exp(-0.5 * (d_scm ** 2.2)) * scm_env
        dx += sgn * 0.0044 * scm_ridge * mask
        dy -= 0.0048 * scm_ridge * mask

    # 2. Suprasternal notch
    if ex < 0.032 and 0.542 < z < 0.585 and y < -0.020:
        notch = _gauss(ex, 0.0, 0.012) * _gauss(z, 0.562, 0.011)
        dy += 0.0078 * notch * mask

    # 3. Subtle throat contour
    if ex < 0.025 and 0.578 < z < 0.645 and y < -0.010:
        throat = _gauss(ex, 0.0, 0.0095) * _gauss(z, 0.612, 0.018)
        dy -= 0.0028 * throat * mask
        flank = _gauss(ex, 0.016, 0.0065) * _gauss(z, 0.605, 0.020)
        dy += 0.0024 * flank * mask

    # 4. Defined Collarbones (Clavicles) + Supraclavicular Hollows
    if 0.012 < ex < 0.155 and 0.538 < z < 0.615 and y < 0.025:
        u_cl = max(0.0, min(1.0, (ex - 0.018) / (0.140 - 0.018)))
        clav_z = 0.560 + 0.018 * (u_cl ** 0.85) + 0.003 * math.sin(u_cl * math.pi)
        clav_end_fade = _smoothstep(0.012, 0.024, ex) * (1.0 - _smoothstep(0.125, 0.152, ex))
        clav_front_fade = _smoothstep(0.020, -0.025, y)

        clav_ridge = _gauss(z, clav_z, 0.0068) * clav_end_fade * clav_front_fade
        dy -= 0.0072 * clav_ridge * mask
        dz += 0.0020 * clav_ridge * mask

        supra_h = _gauss(z, clav_z + 0.014, 0.0095) * _smoothstep(0.028, 0.048, ex) * (1.0 - _smoothstep(0.105, 0.135, ex)) * _smoothstep(0.035, -0.015, y)
        dy += 0.0055 * supra_h * mask
        dz -= 0.0030 * supra_h * mask

        infra_h = _gauss(z, clav_z - 0.013, 0.0085) * clav_end_fade * clav_front_fade
        dy += 0.0024 * infra_h * mask

    # 5. Clean Sloping Trapezius Muscles
    if 0.040 < ex < 0.155 and 0.565 < z < 0.655 and y > -0.020:
        u_tr = max(0.0, min(1.0, (ex - 0.045) / (0.140 - 0.045)))
        trap_z = 0.640 - 0.058 * (u_tr ** 0.85)
        trap_ridge = _gauss(z, trap_z, 0.018) * _smoothstep(0.040, 0.060, ex) * (1.0 - _smoothstep(0.130, 0.155, ex)) * _smoothstep(-0.015, 0.030, y)
        dz += 0.0054 * trap_ridge * mask
        dy += 0.0032 * trap_ridge * mask

    return (dx, dy, dz)


def sculpt_neck_and_bust():
    for obj_name in ["Body_neck.002", "Body_shoulders.002"]:
        obj = bpy.data.objects.get(obj_name)
        if not obj or obj.type != 'MESH':
            continue
        me = obj.data

        def _apply_bust_sculpt(vlist):
            for v in vlist:
                dx, dy, dz = _eval_bust_displacement(v.co.x, v.co.y, v.co.z)
                v.co.x += dx
                v.co.y += dy
                v.co.z += dz

        if me.shape_keys:
            basis = me.shape_keys.key_blocks[0]
            old_basis = [v.co.copy() for v in basis.data]
            _apply_bust_sculpt(basis.data)
            deltas = [basis.data[i].co - old_basis[i] for i in range(len(old_basis))]
            for i, v in enumerate(me.vertices):
                v.co = basis.data[i].co.copy()
            for kb in me.shape_keys.key_blocks[1:]:
                for i, d in enumerate(deltas):
                    kb.data[i].co += d
        else:
            _apply_bust_sculpt(me.vertices)

        # Gentle boundary-preserving smoothing on upper rear neck pinches only (Body_neck.002)
        if obj_name == "Body_neck.002":
            bm = bmesh.new()
            bm.from_mesh(me)
            bm.verts.ensure_lookup_table()
            smooth_verts = [v for v in bm.verts if not v.is_boundary and v.co.z > 0.635 and v.co.y > 0.010]
            if smooth_verts:
                bmesh.ops.smooth_vert(bm, verts=smooth_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=False)
                bmesh.ops.smooth_vert(bm, verts=smooth_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=False)
                new_cos = [v.co.copy() for v in bm.verts]
                bm.free()
                if me.shape_keys:
                    basis = me.shape_keys.key_blocks[0]
                    s_deltas = [new_cos[i] - basis.data[i].co for i in range(len(new_cos))]
                    for i, co in enumerate(new_cos):
                        basis.data[i].co = co
                        me.vertices[i].co = co
                    for kb in me.shape_keys.key_blocks[1:]:
                        for i, d in enumerate(s_deltas):
                            kb.data[i].co += d
                else:
                    for i, co in enumerate(new_cos):
                        me.vertices[i].co = co
            else:
                bm.free()

        for p in me.polygons:
            p.use_smooth = True
        me.update()


def run_all():
    rig = bpy.data.objects.get("BaseAvatar_Rig")
    if not rig:
        raise RuntimeError("BaseAvatar_Rig not found")

    old_pp = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()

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
            new_me = build_anatomical_head_mesh(
                f"{obj_name}_v4p3",
                face_shape=fs,
                nose_shape=ns_key,
                N_TH=144,
                N_Z=132,
            )
            if skin_mat:
                new_me.materials.append(skin_mat)
            obj.data = new_me
            apply_weights_and_shapekeys(obj)
            if old_me.users == 0:
                bpy.data.meshes.remove(old_me)
            rebuilt.append(obj_name)

    eyes_obj = bpy.data.objects.get("Eyes.002")
    if eyes_obj:
        hv = eyes_obj.hide_viewport
        eyes_obj.hide_viewport = False
        bpy.context.view_layer.update()
        pos_x = [eyes_obj.matrix_world @ v.co for v in eyes_obj.data.vertices if (eyes_obj.matrix_world @ v.co).x > 0.005]
        cur_cx = sum(p.x for p in pos_x) / len(pos_x)
        cur_cy = sum(p.y for p in pos_x) / len(pos_x)
        eyes_obj.hide_viewport = hv

        dx_needed = cur_cx - NEW_EYE_CX
        dy_needed = EYE_CY - cur_cy
        if abs(dx_needed) > 0.0002 or abs(dy_needed) > 0.0002:
            for en in [
                "Eyes.002", "Iris.002", "Pupils.002",
                "Lids_almond.002", "Lids_round.002", "Lids_sleepy.002",
                "Lashes_almond.002", "Lashes_round.002", "Lashes_sleepy.002",
            ]:
                eo = bpy.data.objects.get(en)
                if eo:
                    ehv = eo.hide_viewport
                    eo.hide_viewport = False
                    bpy.context.view_layer.update()
                    shift_paired_eye_object(eo, dx_needed, dy_needed)
                    eo.hide_viewport = ehv

    head_oval = bpy.data.objects.get("Head_oval.002")
    if head_oval:
        brow_names = ["Brows_soft.002", "Brows_arched.002", "Brows_bold.002"]
        saved_bhv = {}
        for bn in brow_names:
            bo = bpy.data.objects.get(bn)
            if bo:
                saved_bhv[bn] = bo.hide_viewport
                bo.hide_viewport = False
        bpy.context.view_layer.update()
        fit_brows_to_head(head_oval, brow_names)
        for bn, hv in saved_bhv.items():
            bpy.data.objects[bn].hide_viewport = hv

    ears_obj = bpy.data.objects.get("Head_Ears_Sculpted")
    if ears_obj:
        resculpt_ears(ears_obj)

    sculpt_neck_and_bust()

    if head_oval:
        head_oval.use_mesh_mirror_x = True

    rig.data.pose_position = old_pp
    bpy.context.view_layer.update()

    report = {
        "pass": 3,
        "rebuilt_heads": rebuilt,
        "head_oval_verts": len(head_oval.data.vertices) if head_oval else 0,
        "head_oval_polys": len(head_oval.data.polygons) if head_oval else 0,
        "new_eye_cx": NEW_EYE_CX,
        "new_eye_cy": EYE_CY,
    }
    with open(os.path.join(REPO, "_avatar_lookdev/v4_sculpt_report.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    run_all()
