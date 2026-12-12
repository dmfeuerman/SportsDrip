"""
Anatomical Head, Face, Eye/Lid, Ear, and Neck/Bust Refinement (v5 - Pass 4)
Applies targeted refinements to match the grey 8-panel turnaround reference:
1. Smooth jaw-to-neck transition, shorter horizontal jaw underside (neck connects further forward),
   softer/narrower jaw corners in front view, wider & rounder chin.
2. Compact occiput (pulled forward/inward), flatter vertical forehead, slightly reduced cranial height.
3. Reduced lower-eyelid puffiness/bags; thinner, cleaner almond-shaped upper/lower eyelid margins
   hugging the eyeballs tightly.
4. Softer, rounded nose tip projecting slightly less in profile; distinct alae & recessed nostrils.
5. Fuller, smoother upper/lower lips widened to align corners with inner iris edges; crisp Cupid's bow;
   smooth nose-base to upper-lip transition (no pinch).
6. Ears raised slightly to brow/upper-lid line & tilted more upright; neck thickened slightly at base
   with smoother occiput-to-neck transition.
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


def _eval_refined_head_point(theta, iz, N_Z, face_shape="oval", nose_shape="straight"):
    ncx, ncy, sym_r, sym_z, smooth_r = _load_neck_ring()

    # Variant deltas
    fs_jaw_w = {"oval": 0.0, "round": 0.0060, "square": 0.0100, "heart": -0.0065}[face_shape]
    fs_cheek_w = {"oval": 0.0, "round": 0.0065, "square": 0.0020, "heart": 0.0040}[face_shape]
    fs_chin_w = {"oval": 0.0, "round": 0.0040, "square": 0.0080, "heart": -0.0055}[face_shape]
    fs_chin_y = {"oval": 0.0, "round": -0.0016, "square": 0.0020, "heart": 0.0016}[face_shape]
    fs_fore_w = {"oval": 0.0, "round": 0.0020, "square": 0.0030, "heart": 0.0040}[face_shape]

    ns_bridge_y = {"button": -0.0014, "straight": 0.0, "broad": -0.0005}[nose_shape]
    ns_tip_y = {"button": -0.0010, "straight": 0.0, "broad": -0.0004}[nose_shape]
    ns_tip_z = {"button": 0.0018, "straight": 0.0, "broad": -0.0008}[nose_shape]
    ns_width = {"button": 0.96, "straight": 1.0, "broad": 1.24}[nose_shape]
    ns_ala_w = {"button": 0.96, "straight": 1.0, "broad": 1.24}[nose_shape]

    # Seamless collar wrapping Body_neck.002 top rim
    if iz == 0:
        r_bot = _sample_ring(sym_r, theta) + 0.00020
        return (ncx + r_bot * math.cos(theta), ncy + r_bot * math.sin(theta), 0.6620)
    if iz == 1:
        r_rim = _sample_ring(sym_r, theta) + 0.00018
        return (ncx + r_rim * math.cos(theta), ncy + r_rim * math.sin(theta), 0.6670)

    # Reduced upper cranium height (z_top = 0.927 instead of 0.938)
    z_top = 0.927
    t_lin = (iz - 1) / float(N_Z - 2)
    if t_lin <= 0.05:
        s = t_lin / 0.05
        z = 0.6670 + (0.680 - 0.6670) * s
    elif t_lin <= 0.80:
        s = (t_lin - 0.05) / 0.75
        z = 0.680 + (0.842 - 0.680) * s
    else:
        s = (t_lin - 0.80) / 0.20
        z = 0.842 + (z_top - 0.842) * math.sin(s * math.pi * 0.5)

    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    back_fac = max(0.0, st)
    side_fac = abs(ct)
    front_w = _smoothstep(0.26, -0.26, st)

    # =========================================================================
    # 1. SKULL, FOREHEAD & JAWLINE ENVELOPE (C2-Continuous)
    # =========================================================================
    cy_head = 0.014
    z_eq = 0.824

    dz = max(0.0, min(0.9995, (z - z_eq) / (z_top - z_eq)))
    dome_x = (max(0.0, 1.0 - (dz ** 2.32))) ** (1.0 / 2.32)
    # More vertical forehead before curving over lower crown
    dome_f = (max(0.0, 1.0 - (dz ** 2.48))) ** (1.0 / 2.48)
    dome_b = (max(0.0, 1.0 - (dz ** 2.10))) ** (1.0 / 2.10)

    # Pull overly wide/boxy jaw corners inward in front view -> smooth natural taper to chin
    u_face = max(0.0, min(1.0, (z - 0.680) / (z_eq - 0.680)))
    lower_x = (
        0.058
        + 0.0375 * _smoothstep(0.02, 0.90, u_face)
        + 0.0044 * _gauss(z, 0.782, 0.024)   # zygomatic breadth
        + 0.0028 * _gauss(z, 0.830, 0.028)   # temple breadth
        + 0.0022 * _gauss(z, 0.860, 0.025)   # parietal breadth
        + fs_cheek_w * _gauss(z, 0.774, 0.025)
        + fs_jaw_w * _gauss(z, 0.722, 0.022)
        + fs_fore_w * _gauss(z, 0.820, 0.026)
    )
    rx_base = lower_x * dome_x

    # Smooth jawline rising gently from chin (0.688) to soft mandibular angle (0.722)
    jaw_line_z = 0.688 + 0.034 * (side_fac ** 1.65)
    # Wider, smoother transition under the jaw -> NO sharp pinched crease!
    jaw_shelf = _smoothstep(jaw_line_z - 0.020, jaw_line_z + 0.022, z)

    # Verticalized forehead profile (flatter, less backward slope) + shorter horizontal jaw underside
    face_depth = (
        0.1125
        + 0.0038 * _smoothstep(0.750, 0.830, z)
        + 0.0056 * _gauss(z, 0.858, 0.024)   # vertical forehead plane
        + 0.0018 * _gauss(z, 0.698, 0.015)   # rounded chin base
    )
    # Neck connects further forward under jaw (0.068 instead of 0.048 -> shorter jaw underside!)
    ry_front = (0.068 * (1.0 - jaw_shelf) + face_depth * jaw_shelf) * dome_f

    # Compact occiput (pulled forward & inward from 0.125 -> 0.111) + smooth transition to neck
    occ_curve = _smoothstep(0.715, 0.802, z)
    nuchal_notch = -0.0058 * _gauss(z, 0.734, 0.024)
    occ_full = 0.0024 * _gauss(z, 0.844, 0.030)
    ry_back = (0.078 * (1.0 - occ_curve) + 0.111 * occ_curve + nuchal_notch + occ_full) * dome_b

    # Soft, natural mandibular angle (no boxy corners in front view!)
    gonion_mask = _gauss(side_fac, 0.86, 0.18) * _gauss(z, 0.722, 0.017)
    chin_taper_zone = _gauss(z, 0.700, 0.024)
    corner_fac = (side_fac ** 1.35) * (front_fac ** 0.75)
    v_taper = (0.0052 - fs_chin_w * 0.65) * chin_taper_zone * corner_fac

    # Subtle jawline definition (clean, never pinched!)
    jaw_ridge = _gauss(z, jaw_line_z + 0.005, 0.0095) * _smoothstep(0.20, 0.82, side_fac) * front_w
    temple_plane = _gauss(z, 0.836, 0.024) * _gauss(side_fac, 0.88, 0.14) * _smoothstep(0.08, 0.42, front_fac)
    mastoid_pinch = 0.0036 * _gauss(z, 0.732, 0.026) * _gauss(back_fac, 0.65, 0.30) * (1.0 - front_w)

    rx_eff = (
        rx_base
        - v_taper * front_w
        + (0.0020 + fs_jaw_w * 0.45) * gonion_mask * front_w
        + 0.0012 * jaw_ridge
        - 0.0022 * temple_plane
        - mastoid_pinch
    )

    ry_front_eff = ry_front + 0.0012 * jaw_ridge
    eye_band = _gauss(z, 0.802, 0.036)
    fore_band = _gauss(z, 0.850, 0.030)
    y_pow = 1.0 - 0.14 * eye_band - 0.11 * fore_band

    y_front_val = cy_head - ry_front_eff * (front_fac ** y_pow) if front_fac > 0.0 else cy_head
    y_back_val = cy_head + ry_back * back_fac

    x = rx_eff * ct
    y = y_front_val if st < 0.0 else y_back_val

    # =========================================================================
    # 2. SMOOTH NECK-TO-JAW & OCCIPUT-TO-NECK TRANSITION
    # =========================================================================
    if z < 0.742:
        r_neck_raw = _sample_ring(sym_r, theta) + 0.00010
        r_neck_sm = _sample_ring(smooth_r, theta) + 0.00010
        raw_w = 1.0 - _smoothstep(0.665, 0.678, z)
        r_neck = r_neck_raw * raw_w + r_neck_sm * (1.0 - raw_w)
        # Bring upper front neck slightly forward as it rises toward the jaw underside
        fwd_neck = 0.0065 * _smoothstep(0.668, 0.702, z) * front_fac
        nx = ncx + r_neck * ct
        ny = ncy + r_neck * st - fwd_neck

        # Wider, smoother vertical blend both under the jaw and at the back of the skull
        z_lo = (jaw_line_z - 0.022) * front_w + 0.672 * (1.0 - front_w)
        z_hi = (jaw_line_z + 0.016) * front_w + 0.736 * (1.0 - front_w)
        head_w = _smoothstep(z_lo, z_hi, z)
        x = nx * (1.0 - head_w) + x * head_w
        y = ny * (1.0 - head_w) + y * head_w

    # =========================================================================
    # 3. SCULPTED ANATOMICAL FACIAL FEATURES (Strict X-Symmetry)
    # =========================================================================
    if st < -0.02 and 0.678 < z < 0.895:
        ex = abs(x)
        fmask = _smoothstep(-0.02, -0.26, st)

        # --- 3A. Slightly Wider, Rounded Chin + Subtle Labiomental Crease ---
        chin_x = math.exp(-0.5 * (ex / (0.0290 + fs_chin_w * 0.55)) ** 2.1)
        chin_z = _gauss(z, 0.6980, 0.0125)
        y -= (0.0056 + fs_chin_y) * chin_x * chin_z * fmask

        # Gentle labiomental crease between lower lip and chin
        lm_x = math.exp(-0.5 * (ex / 0.0205) ** 2.2)
        lm_z = _gauss(z, 0.7130, 0.0048)
        y += 0.0040 * lm_x * lm_z * fmask

        # --- 3B. Fuller, Smoother Lips Widened to Inner Iris Edges + Cupid's Bow ---
        # Inner iris edge is at ex ~ 0.0252 (eye_cx 0.0352 - iris_r 0.010)
        lip_w = 0.0252
        if ex < 0.044 and 0.708 < z < 0.755:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.6)) if u_x < 1.8 else 0.0

            # Clear Cupid's bow on upper lip (dip at x=0, twin peaks at x=±0.0064)
            bow_z_shift = -0.0020 * _gauss(ex, 0.0, 0.0034) + 0.0018 * _gauss(ex, 0.0064, 0.0035)
            ul_center_z = 0.7320 + bow_z_shift - 0.0016 * (u_x ** 2.0) * min(1.0, u_x)
            ul_z = _gauss(z, ul_center_z, 0.0044)
            tubercle = 1.0 + 0.20 * _gauss(ex, 0.0, 0.0048)
            y -= 0.0108 * lip_env * tubercle * ul_z * fmask

            # Soft, smooth upper vermilion border
            ver_u = _gauss(z, ul_center_z + 0.0038, 0.0015) * math.exp(-0.5 * ((ex / 0.017) ** 2.4))
            y -= 0.0016 * ver_u * fmask

            # Fuller, smoother lower lip cushion
            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.84)) ** 2.3))
            ll_center_z = 0.7222 + 0.0014 * (u_x ** 2.0) * min(1.0, u_x)
            ll_z = _gauss(z, ll_center_z, 0.0050)
            ll_pillows = 1.0 + 0.14 * _gauss(ex, 0.0056, 0.0054)
            y -= 0.0106 * ll_env * ll_pillows * ll_z * fmask

            # Clean oral fissure (lip parting line)
            seam_z_curve = 0.7274 + 0.0006 * _gauss(ex, 0.0, 0.0040) - 0.0005 * _gauss(ex, 0.022, 0.005)
            seam_z = _gauss(z, seam_z_curve, 0.0015)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 0.98)) ** 3.0))
            y += 0.0064 * seam_env * seam_z * fmask

            # Clean mouth corners aligned with inner iris edges (~0.0255)
            corner_pocket = _gauss(ex, 0.0258, 0.0030) * _gauss(z, 0.7274, 0.0030)
            y += 0.0030 * corner_pocket * fmask
            modiolus = _gauss(ex, 0.0310, 0.0048) * _gauss(z, 0.7272, 0.0055)
            y -= 0.0010 * modiolus * fmask

            # Smooth subnasal / philtrum area (eliminates pinch between nose base & upper lip!)
            if ex < 0.020 and 0.735 < z < 0.754:
                phil_z = _gauss(z, 0.7440, 0.0058)
                # Gentle smooth base fullness so area isn't pinched inward
                y -= 0.0020 * math.exp(-0.5 * ((ex / 0.014) ** 2.0)) * phil_z * fmask
                # Subtle philtrum dimple & columns
                y += 0.0015 * _gauss(ex, 0.0, 0.0032) * phil_z * fmask
                y -= 0.0010 * _gauss(ex, 0.0058, 0.0025) * phil_z * fmask

        # --- 3C. Soft Rounded Nose Tip + Distinct Alae & Recessed Nostrils ---
        tip_z = 0.7595 + ns_tip_z
        if ex < 0.034 and 0.744 < z < 0.816:
            nasion = _gauss(ex, 0.0, 0.0095) * _gauss(z, 0.8075, 0.0055)
            y += 0.0032 * nasion * fmask

            if z >= tip_z - 0.005:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.806 - tip_z)))
                br_prof = (1.0 - t_br) ** (0.98 if nose_shape == "button" else 0.76)
                top_fade = 1.0 - _smoothstep(0.800, 0.814, z)
                bot_fade = _smoothstep(tip_z - 0.005, tip_z + 0.004, z)
                bridge_w = (0.0080 * (1.0 - t_br) + 0.0060 * t_br) * ns_width
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.3))
                # Slightly reduced projection so profile isn't pointy/triangular!
                br_proj = (0.0102 + ns_bridge_y * (1.0 - 0.3 * t_br) + ns_tip_y * (1.0 - t_br))
                y -= br_proj * br_prof * br_x * top_fade * bot_fade * fmask

                wall_w = (0.0132 * (1.0 - t_br) + 0.0102 * t_br) * ns_width
                wall_x = math.exp(-0.5 * ((ex / wall_w) ** 2.0))
                y -= 0.0046 * (1.0 - 0.55 * t_br) * wall_x * top_fade * bot_fade * fmask

            # Soft, naturally rounded nasal tip dome (no sharp triangle!)
            tip_w = 0.0096 * ns_width
            tip_h = 0.0092
            d_tip = math.hypot(ex / tip_w, (z - tip_z) / tip_h)
            if d_tip < 2.3:
                tip_bump = math.exp(-0.5 * (d_tip ** 1.85))
                y -= (0.0058 + ns_tip_y * 0.40) * tip_bump * fmask

            # Distinct, sculpted nostril wings (alae)
            ala_cx = 0.0118 * ns_ala_w
            ala_cz = 0.7564
            ala_rx = 0.0055 * ns_ala_w
            ala_rz = 0.0055
            d_ala = math.hypot((ex - ala_cx) / ala_rx, (z - ala_cz) / ala_rz)
            if d_ala < 2.4:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.2))
                y -= (0.0100 + 0.0018 * (ns_ala_w - 1.0)) * ala_bump * fmask
                x += math.copysign(0.0022 * ns_ala_w * ala_bump * fmask, x)

            # Smooth rounded columella
            col_w = 0.0040 * ns_width
            col_z = _gauss(z, 0.7536, 0.0042)
            col_x = math.exp(-0.5 * ((ex / col_w) ** 2.1))
            y -= 0.0066 * col_x * col_z * fmask

            # Crisp alar groove defining nostril wings in front view
            crease_x = _gauss(ex, ala_cx + 0.0050 * ns_ala_w, 0.0020)
            crease_z = _gauss(z, 0.7570, 0.0045)
            y += 0.0038 * crease_x * crease_z * fmask

            # Distinct recessed nostril openings on the underside
            nost_x = _gauss(ex, 0.0076 * ns_ala_w, 0.0025)
            nost_z = _gauss(z, 0.7520, 0.0020)
            y += 0.0074 * nost_x * nost_z * fmask
            z += 0.0015 * nost_x * nost_z * fmask

        # --- 3D. Cheekbones & Smooth Facial Planes ---
        zygo_front = _gauss(ex, 0.048, 0.018) * _gauss(z, 0.774, 0.015)
        zygo_arch = _gauss(ex, 0.072, 0.018) * _gauss(z, 0.782, 0.014) * _smoothstep(-0.02, -0.35, st)
        y -= (0.0046 + fs_cheek_w * 0.35) * zygo_front * fmask
        x += math.copysign((0.0028 + fs_cheek_w * 0.30) * (zygo_front * 0.45 + zygo_arch), x)

        hollow_x = _gauss(ex, 0.050, 0.017)
        hollow_z = _gauss(z, 0.742, 0.017)
        hollow_mask = hollow_x * hollow_z * fmask
        y += 0.0024 * hollow_mask
        x -= math.copysign(0.0016 * hollow_mask, x)

        # --- 3E. Clean Almond Eyes & Non-Puffy Eyelid Margins ---
        eye_cx = NEW_EYE_CX  # 0.0352
        eye_cy = EYE_CY      # -0.0802
        eye_cz = EYE_CZ      # 0.8012
        eye_r = 0.0208

        orb_dx = (ex - eye_cx) / 0.0240
        orb_dz = (z - (eye_cz + 0.0015)) / 0.0155
        orb_r = math.hypot(orb_dx, orb_dz)
        if orb_r < 2.2:
            orb_depth = math.exp(-0.5 * (orb_r ** 2.4))
            y += 0.0080 * orb_depth * fmask

        # Slightly more open almond aperture recess
        dx_e = (ex - eye_cx) / 0.0178
        dz_e = (z - eye_cz) / 0.0092
        r_e = math.hypot(dx_e, dz_e)
        if r_e < 2.0:
            ap_recess = math.exp(-0.5 * (r_e ** 3.2))
            y += 0.0165 * ap_recess * fmask

        d2_sphere = (ex - eye_cx) ** 2 + (z - eye_cz) ** 2
        if d2_sphere < eye_r * eye_r:
            y_sphere_front = eye_cy - math.sqrt(eye_r * eye_r - d2_sphere)
            enclose_w = _smoothstep(0.80, 1.06, r_e) * fmask
            if enclose_w > 0.0 and y > y_sphere_front:
                y = y * (1.0 - enclose_w) + y_sphere_front * enclose_w

        # Cleaner, thinner upper eyelid fold + crisp crease
        ulid_arc_z = eye_cz + 0.0118 - 0.0032 * ((ex - eye_cx) / 0.018) ** 2.0
        ulid_fold = _gauss(z, ulid_arc_z, 0.0019) * _gauss(ex, eye_cx, 0.0165)
        y -= 0.0022 * ulid_fold * fmask
        ulid_crease = _gauss(z, ulid_arc_z + 0.0026, 0.0016) * _gauss(ex, eye_cx, 0.0155)
        y += 0.0024 * ulid_crease * fmask

        # Reduced lower eyelid puffiness (no heavy eye bags!)
        llid_arc_z = eye_cz - 0.0110 + 0.0022 * ((ex - eye_cx) / 0.018) ** 2.0
        llid_fold = _gauss(z, llid_arc_z, 0.0018) * _gauss(ex, eye_cx, 0.0155)
        y -= 0.0009 * llid_fold * fmask
        trough = _gauss(z, llid_arc_z - 0.0032, 0.0024) * _gauss(ex, eye_cx - 0.003, 0.0160)
        y += 0.0008 * trough * fmask

        # --- 3F. Defined, Slightly Arched Brow Ridge & Vertical Forehead ---
        brow_arch_z = 0.8195 + 0.0035 * _gauss(ex, 0.042, 0.016) - 0.0020 * _gauss(ex, 0.0, 0.012)
        brow_ridge = _gauss(z, brow_arch_z, 0.0070) * math.exp(-0.5 * ((ex / 0.056) ** 2.6))
        y -= 0.0062 * brow_ridge * fmask

    return (x, y, z)


def build_refined_head_mesh(name, face_shape="oval", nose_shape="straight", N_TH=144, N_Z=132):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()

    ring_verts = []
    for iz in range(N_Z):
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_refined_head_point(theta, iz, N_Z, face_shape=face_shape, nose_shape=nose_shape)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            v = bm.verts.new(co)
            row.append(v)
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.014, 0.927))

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
            u = 0.5 + math.atan2(co.x, -(co.y - 0.014)) / (2.0 * math.pi)
            v = (co.z - 0.662) / (0.927 - 0.662)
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
        if y > -0.06 or abs(x) > 0.038 or z < 0.714 or z > 0.744:
            return (0.0, 0.0, 0.0)
        ex = abs(x)
        env = math.exp(-0.5 * ((ex / 0.024) ** 2.4))
        ul = _gauss(z, 0.7320, 0.0044)
        ll = _gauss(z, 0.7222, 0.0050)
        dy = -0.0040 * env * (ul + ll)
        dz = 0.0018 * env * ul - 0.0018 * env * ll
        return (0.0, dy, dz)

    def sk_mouth_wide(x, y, z):
        if y > -0.06 or abs(x) > 0.048 or z < 0.712 or z > 0.744:
            return (0.0, 0.0, 0.0)
        w = _gauss(z, 0.7274, 0.0085) * _gauss(abs(x), 0.024, 0.014)
        return (math.copysign(0.0045 * w, x), 0.0, 0.0)

    def sk_smile_l(x, y, z):
        if x < -0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, 0.025, 0.013) * _gauss(z, 0.7278, 0.010)
        return (0.0028 * w, 0.0022 * w, 0.0062 * w)

    def sk_smile_r(x, y, z):
        if x > 0.005 or y > -0.055 or z < 0.710 or z > 0.754:
            return (0.0, 0.0, 0.0)
        w = _gauss(x, -0.025, 0.013) * _gauss(z, 0.7278, 0.010)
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


def refine_eyelids():
    """
    Thin lower eyelid bulk (removing heavy eye-bag look) and slightly open the
    upper/lower margins into a clean almond shape hugging the eyeballs tightly.
    """
    for lname in ["Lids_almond.002", "Lids_round.002", "Lids_sleepy.002"]:
        lo = bpy.data.objects.get(lname)
        if not lo or lo.type != 'MESH':
            continue
        hv = lo.hide_viewport
        lo.hide_viewport = False
        bpy.context.view_layer.update()

        mw = lo.matrix_world.copy()
        mwi = mw.inverted()
        eye_center_r = Vector((NEW_EYE_CX, EYE_CY, EYE_CZ))

        def _refine_lid_verts(vlist):
            for v in vlist:
                w = mw @ v.co
                sgn = 1.0 if w.x >= 0.0 else -1.0
                ec = Vector((sgn * NEW_EYE_CX, EYE_CY, EYE_CZ))
                rel = w - ec
                r = rel.length
                if r < 1e-5:
                    continue

                # 1. Hug the eyeball sphere tightly (reduce puffy protrusion beyond r = 0.0216)
                #    especially on the lower eyelid (rel.z < 0)!
                max_r = 0.0215 if rel.z < 0.0 else 0.0222
                if r > max_r:
                    excess = r - max_r
                    tuck = 0.65 if rel.z < 0.0 else 0.40
                    rel = rel * ((r - excess * tuck) / r)

                # 2. Slightly open into a clean almond shape:
                #    lift upper margin slightly, lower the lower margin slightly, subtle lateral almond tilt
                ex_rel = abs(w.x) - NEW_EYE_CX
                center_w = math.exp(-0.5 * ((ex_rel / 0.015) ** 2.0))
                if rel.z > 0.0015 and rel.y < -0.005:
                    rel.z += 0.0012 * center_w
                elif rel.z < -0.0015 and rel.y < -0.005:
                    rel.z -= 0.0010 * center_w
                    # Flatten/tuck the lower lid bag back toward the socket
                    rel.y += 0.0012 * center_w

                v.co = mwi @ (ec + rel)

        if lo.data.shape_keys:
            basis = lo.data.shape_keys.key_blocks[0]
            old_b = [v.co.copy() for v in basis.data]
            _refine_lid_verts(basis.data)
            deltas = [basis.data[i].co - old_b[i] for i in range(len(old_b))]
            for i, v in enumerate(lo.data.vertices):
                v.co = basis.data[i].co.copy()
            for kb in lo.data.shape_keys.key_blocks[1:]:
                for i, d in enumerate(deltas):
                    kb.data[i].co += d
        else:
            _refine_lid_verts(lo.data.vertices)

        lo.data.update()
        lo.hide_viewport = hv

    # Lift Lashes slightly to stay flush on the opened upper lid margin
    for lash_name in ["Lashes_almond.002", "Lashes_round.002", "Lashes_sleepy.002"]:
        lo = bpy.data.objects.get(lash_name)
        if not lo or lo.type != 'MESH':
            continue
        hv = lo.hide_viewport
        lo.hide_viewport = False
        bpy.context.view_layer.update()
        mw = lo.matrix_world.copy()
        mwi = mw.inverted()

        def _lift_lash(vlist):
            for v in vlist:
                w = mw @ v.co
                ex_rel = abs(w.x) - NEW_EYE_CX
                center_w = math.exp(-0.5 * ((ex_rel / 0.015) ** 2.0))
                w.z += 0.0011 * center_w
                w.y += 0.0005 * center_w
                v.co = mwi @ w

        if lo.data.shape_keys:
            basis = lo.data.shape_keys.key_blocks[0]
            old_b = [v.co.copy() for v in basis.data]
            _lift_lash(basis.data)
            deltas = [basis.data[i].co - old_b[i] for i in range(len(old_b))]
            for i, v in enumerate(lo.data.vertices):
                v.co = basis.data[i].co.copy()
            for kb in lo.data.shape_keys.key_blocks[1:]:
                for i, d in enumerate(deltas):
                    kb.data[i].co += d
        else:
            _lift_lash(lo.data.vertices)

        lo.data.update()
        lo.hide_viewport = hv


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
        hv = bo.hide_viewport
        bo.hide_viewport = False
        bpy.context.view_layer.update()
        mw = bo.matrix_world.copy()
        mwi = mw.inverted()

        # Re-seat flush onto the updated brow ridge (already shifted inward in Pass 3)
        for v in bo.data.vertices:
            w = mw @ v.co
            ray_orig = Vector((w.x, -0.18, w.z))
            ray_dir = Vector((0.0, 1.0, 0.0))
            hit, norm, idx, dist = bvh.ray_cast(ray_orig, ray_dir)
            if hit is not None:
                # Keep thin natural brow relief (0.2mm to 1.4mm)
                depth_from_hit = max(0.0, min(0.0014, hit.y - w.y))
                w_final = hit + Vector((0.0, -(0.0002 + depth_from_hit), 0.0))
                v.co = mwi @ w_final

        bo.data.update()
        bo.hide_viewport = hv


def refine_ears_position_and_tilt(ears_obj):
    """
    Raise ears slightly so the top aligns with the eyebrow/upper-lid line (z ~ 0.822),
    and tilt them slightly more upright (~7 degrees forward around X-axis).
    """
    if not ears_obj or ears_obj.type != 'MESH':
        return
    me = ears_obj.data
    mw = ears_obj.matrix_world.copy()
    mwi = mw.inverted()

    pos_pts = [mw @ v.co for v in me.vertices if (mw @ v.co).x > 0.05]
    if not pos_pts:
        return
    cy = 0.5 * (min(p.y for p in pos_pts) + max(p.y for p in pos_pts))
    cz = 0.5 * (min(p.z for p in pos_pts) + max(p.z for p in pos_pts))

    # Tilt upright by 7 degrees (top moves forward -Y, bottom moves slightly back +Y)
    ang = math.radians(7.0)
    ca = math.cos(ang)
    sa = math.sin(ang)
    dz_lift = 0.0055

    for v in me.vertices:
        w = mw @ v.co
        dy = w.y - cy
        dz = w.z - cz
        # Rotate in YZ plane so +dz tilts toward -dy (upright!)
        ny = cy + dy * ca - dz * sa
        nz = cz + dy * sa + dz * ca + dz_lift
        v.co = mwi @ Vector((w.x, ny, nz))

    for p in me.polygons:
        p.use_smooth = True
    me.update()


def thicken_neck_base():
    """
    Subtle watertight thickening at the base of the neck (Body_neck.002 & Body_shoulders.002)
    plus gentle forward upper-neck shift to match the shorter jaw underside.
    """
    ncx = 0.0
    ncy = 0.0375

    def _neck_delta(x, y, z):
        ex = abs(x)
        top_fade = 1.0 - _smoothstep(0.650, 0.662, z)
        bot_fade = _smoothstep(0.520, 0.550, z)
        arm_fade = 1.0 - _smoothstep(0.115, 0.155, ex)
        mask = top_fade * bot_fade * arm_fade
        if mask <= 1e-5:
            return (0.0, 0.0, 0.0)

        # Radial thickening centered at lower/mid neck base (z ~ 0.565..0.625)
        rx = x - ncx
        ry = y - ncy
        r = math.hypot(rx, ry)
        dx = 0.0
        dy = 0.0
        if r > 0.005:
            base_w = _gauss(z, 0.590, 0.030) * (1.0 - _smoothstep(0.085, 0.125, r))
            expand = 0.0045 * base_w * mask
            dx += (rx / r) * expand
            dy += (ry / r) * expand

        # Subtle forward shift of anterior upper neck so it connects further forward under jaw
        if y < 0.020:
            front_w = _smoothstep(0.020, -0.025, y)
            up_w = _gauss(z, 0.628, 0.026)
            dy -= 0.0038 * front_w * up_w * mask

        return (dx, dy, 0.0)

    for obj_name in ["Body_neck.002", "Body_shoulders.002"]:
        obj = bpy.data.objects.get(obj_name)
        if not obj or obj.type != 'MESH':
            continue
        me = obj.data

        def _apply(vlist):
            for v in vlist:
                dx, dy, dz = _neck_delta(v.co.x, v.co.y, v.co.z)
                v.co.x += dx
                v.co.y += dy
                v.co.z += dz

        if me.shape_keys:
            basis = me.shape_keys.key_blocks[0]
            old_b = [v.co.copy() for v in basis.data]
            _apply(basis.data)
            deltas = [basis.data[i].co - old_b[i] for i in range(len(old_b))]
            for i, v in enumerate(me.vertices):
                v.co = basis.data[i].co.copy()
            for kb in me.shape_keys.key_blocks[1:]:
                for i, d in enumerate(deltas):
                    kb.data[i].co += d
        else:
            _apply(me.vertices)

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

    # 1. Rebuild all 12 Head_* variants with Pass 4 refinements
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
            new_me = build_refined_head_mesh(
                f"{obj_name}_v5",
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

    # 2. Refine eyelids (reduce lower-lid bags, thin & open clean almond margins)
    refine_eyelids()

    # 3. Re-seat brows cleanly onto updated brow ridge
    head_oval = bpy.data.objects.get("Head_oval.002")
    if head_oval:
        fit_brows_to_head(head_oval, ["Brows_soft.002", "Brows_arched.002", "Brows_bold.002"])

    # 4. Raise ears slightly & tilt more upright
    ears_obj = bpy.data.objects.get("Head_Ears_Sculpted")
    if ears_obj:
        refine_ears_position_and_tilt(ears_obj)

    # 5. Slightly thicken neck base & smooth anterior connection
    thicken_neck_base()

    if head_oval:
        head_oval.use_mesh_mirror_x = True

    rig.data.pose_position = old_pp
    bpy.context.view_layer.update()

    report = {
        "pass": 4,
        "rebuilt_heads": rebuilt,
        "head_oval_verts": len(head_oval.data.vertices) if head_oval else 0,
        "head_oval_polys": len(head_oval.data.polygons) if head_oval else 0,
    }
    with open(os.path.join(REPO, "_avatar_lookdev/v5_sculpt_report.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    run_all()
