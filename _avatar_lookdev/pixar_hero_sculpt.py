"""
Stylized-Realistic 3D Bald Head & Bust Sculpt (v7)
Target Reference: 8E61C93D-B9D1-4F7F-8CC2-DC31EB1C966B.png (8-Panel 360° Skin Turnaround)

Refinements over v6 based on direct visual comparison:
1. Smooth C2 vertical grid distribution (eliminates mid-neck horizontal seam line).
2. Satin-matte warm skin shader (Roughness 0.50–0.62, Specular 0.28, soft SSS, soft studio fill)
   eliminating plastic white specular hotspots while matching 8E61C93D's warm terracotta-peach tone.
3. Refined front & profile jawline: graceful oval-sculpted cheek-to-jaw-to-chin taper (no boxy cheeks),
   clean horizontal submental underside meeting the front neck cleanly in side profile.
4. Larger, clearer almond eyes with crisp upper lash line, deeper double-lid fold, visible pink inner
   tear ducts, and lower, fuller, naturally shaped eyebrows (straight inner 2/3, gentle outer arch).
5. Clearer nasion dip, straighter sleek nasal bridge, softly rounded nose tip, and tighter alae.
6. Fuller, smoother sculpted lips with clear Cupid's bow and zero harsh ridge above the upper lip.
7. Slightly tucked anatomical ears and matte dark-charcoal studio backdrop.
"""
import os
import json
import math
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
SNAP_DIR = os.path.join(REPO, "_avatar_lookdev", "snapshots")
COLL_NAME = "PIXAR_HERO"
STUDIO_COLL = "PIXAR_STUDIO"

# Recessed spherical eyes matching 8E61C93D proportions & orbital depth
EYE_CX = 0.0322
EYE_CY = -0.0642
EYE_CZ = 0.7995
EYE_R = 0.0196

# Clean stylized-realistic almond eye aperture (relaxed, grounded gaze matching 8E61C93D)
AZ_IN_DEG = -40.5
AZ_OUT_DEG = 41.0
UP_EL_DEG = 21.8    # Gently overlaps top ~18% of vivid blue iris (relaxed, natural)
LO_EL_DEG = -22.5   # Tighter lower lid hugging bottom of iris (no excess white sclera)
TILT_DEG = 2.5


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


def _eye_almond_margins(u_t):
    u = max(0.0, min(1.0, u_t))
    arch_u = math.sin(u * math.pi) ** 0.65
    arch_l = math.sin(u * math.pi) ** 0.78
    tilt = TILT_DEG * (u - 0.5)
    return (tilt + UP_EL_DEG * arch_u, tilt + LO_EL_DEG * arch_l)


def _eye_almond_signed_dist(ex, z):
    dx = ex - EYE_CX
    dz = z - EYE_CZ
    az_deg = math.degrees(math.atan2(dx, EYE_R))
    el_deg = math.degrees(math.atan2(dz, EYE_R))

    u_t = (az_deg - AZ_IN_DEG) / (AZ_OUT_DEG - AZ_IN_DEG)
    el_up, el_lo = _eye_almond_margins(u_t)

    if u_t < 0.0:
        du = -u_t
        mid_el = TILT_DEG * (-0.5)
        dv = abs(el_deg - mid_el) / 25.0
        return (math.hypot(du * 1.45, dv), u_t, el_deg, el_up, el_lo)
    elif u_t > 1.0:
        du = u_t - 1.0
        mid_el = TILT_DEG * 0.5
        dv = abs(el_deg - mid_el) / 25.0
        return (math.hypot(du * 1.45, dv), u_t, el_deg, el_up, el_lo)
    else:
        mid_el = 0.5 * (el_up + el_lo)
        half_h = max(0.5, 0.5 * (el_up - el_lo))
        v_norm = abs(el_deg - mid_el) / half_h
        signed_d = (v_norm - 1.0) * (half_h / 25.0)
        return (signed_d, u_t, el_deg, el_up, el_lo)


def ensure_collection(name):
    if name in bpy.data.collections:
        coll = bpy.data.collections[name]
        for obj in list(coll.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    coll.hide_viewport = False
    coll.hide_render = False
    return coll


def hide_legacy_collections():
    keep_visible = {COLL_NAME, STUDIO_COLL}
    for coll in bpy.data.collections:
        if coll.name in keep_visible:
            coll.hide_viewport = False
            coll.hide_render = False
        else:
            coll.hide_viewport = True
            coll.hide_render = True
    for obj in bpy.data.objects:
        in_keep = any(c.name in keep_visible for c in obj.users_collection)
        if not in_keep:
            obj.hide_viewport = True
            obj.hide_render = True


# =============================================================================
# MATERIALS (Warm Satin-Matte Stylized-Realistic Skin w/ Micro-Pore Bump & SSS)
# =============================================================================
def create_pixar_skin_material():
    mat_name = "Pixar_Hero_Skin"
    if mat_name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[mat_name], do_unlink=True)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (500, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    vcol.location = (-220, 140)
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])

    # Fine micro-pore skin texture matching 8E61C93D's natural satin-matte skin
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-600, -180)

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.location = (-360, -180)
    noise.inputs["Scale"].default_value = 520.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (-100, -180)
    bump.inputs["Strength"].default_value = 0.028
    bump.inputs["Distance"].default_value = 0.0002
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Satin-matte roughness (0.50–0.62) eliminates plastic specular hotspots!
    map_r = nt.nodes.new("ShaderNodeMapRange")
    map_r.location = (-100, -20)
    map_r.inputs["To Min"].default_value = 0.50
    map_r.inputs["To Max"].default_value = 0.62
    nt.links.new(noise.outputs["Fac"], map_r.inputs["Value"])
    nt.links.new(map_r.outputs["Result"], bsdf.inputs["Roughness"])

    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.28
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.34
    if "Subsurface Radius" in bsdf.inputs:
        bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.38, 0.22)
    if "Subsurface Scale" in bsdf.inputs:
        bsdf.inputs["Subsurface Scale"].default_value = 0.010

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_pixar_eye_material():
    mat_name = "Pixar_Hero_Eye"
    if mat_name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[mat_name], do_unlink=True)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (300, 0)
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    vcol.location = (0, 100)

    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.025
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 1.0
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = 0.012
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.85

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_caruncle_material():
    mat_name = "Pixar_Hero_Caruncle"
    if mat_name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[mat_name], do_unlink=True)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.56, 0.21, 0.18, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.22
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.55
    return mat


def create_brow_material():
    mat_name = "Pixar_Hero_BrowMat"
    if mat_name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[mat_name], do_unlink=True)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    # Rich warm dark-brown sculpted brow matching B055F55C so 3D beveled planes catch light cleanly
    bsdf.inputs["Base Color"].default_value = (0.052, 0.025, 0.014, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.62
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.24

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (45.0, 180.0, 180.0)
    ns = nt.nodes.new("ShaderNodeTexNoise")
    ns.inputs["Scale"].default_value = 5.0
    ns.inputs["Detail"].default_value = 7.0
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.24
    bp.inputs["Distance"].default_value = 0.0006
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], ns.inputs["Vector"])
    nt.links.new(ns.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_lash_material():
    mat_name = "Pixar_Hero_LashMat"
    if mat_name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[mat_name], do_unlink=True)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.006, 0.005, 0.004, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.50
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14
    return mat


# =============================================================================
# 1. UNIFIED HIGH-RES STYLIZED-REALISTIC HEAD + EYELIDS + NECK + BUST
# =============================================================================
def _build_smooth_z_table(N_Z):
    """Smooth C2 vertical ring spacing: denser across facial features, zero slope kinks!"""
    z_bot = 0.515
    z_top = 0.918
    weights = []
    for i in range(N_Z - 1):
        u = (i + 0.5) / float(N_Z - 1)
        # Higher density in face region (u in 0.40..0.82), smooth cosine falloff to crown/bust
        face_dens = 1.0 + 1.85 * math.exp(-0.5 * ((u - 0.63) / 0.19) ** 2)
        crown_dens = 1.0 + 0.90 * _smoothstep(0.84, 1.0, u)
        weights.append(1.0 / (face_dens * crown_dens))
    total = sum(weights)
    zs = [z_bot]
    acc = 0.0
    for w in weights:
        acc += w
        zs.append(z_bot + (z_top - z_bot) * (acc / total))
    zs[-1] = z_top
    return zs


def _eval_bust_point(theta, z):
    ct = math.cos(theta)
    st = math.sin(theta)
    front_fac = max(0.0, -st)
    back_fac = max(0.0, st)
    side_fac = abs(ct)
    front_w = _smoothstep(0.30, -0.30, st)

    # -------------------------------------------------------------------------
    # A. BALANCED CRANIUM, OCCIPUT & GRACEFUL NATURAL JAWLINE (Matches 8E61C93D!)
    # -------------------------------------------------------------------------
    cy_head = 0.018
    z_eq = 0.822
    z_top = 0.918

    dz = max(0.0, min(0.9996, (z - z_eq) / (z_top - z_eq)))
    dome_x = (max(0.0, 1.0 - (dz ** 2.40))) ** (1.0 / 2.40)
    dome_f = (max(0.0, 1.0 - (dz ** 2.45))) ** (1.0 / 2.45)
    dome_b = (max(0.0, 1.0 - (dz ** 2.30))) ** (1.0 / 2.30)

    # Smoothstep width taper from rounded chin -> jaw corner -> cheekbones -> temples (zero crease at z_eq!)
    u_smooth = _smoothstep(0.678, 0.848, z)
    lower_x = (
        0.048
        + 0.0360 * (u_smooth ** 0.72)         # graceful natural oval taper, C1-smooth at z_eq!
        + 0.0046 * _gauss(z, 0.776, 0.025)    # sculpted zygomatic cheekbones
        + 0.0038 * _gauss(z, 0.842, 0.032)    # full rounded upper cranium
        + 0.0042 * _gauss(z, 0.726, 0.021)    # subtle defined mandibular corner
    )
    rx_head = lower_x * dome_x

    # Keep v8's crisp defined jawline while rounding the front chin transition cleanly
    jaw_line_z = 0.688 + 0.030 * (side_fac ** 2.6)
    jaw_shelf = _smoothstep(jaw_line_z - 0.011, jaw_line_z + 0.015, z)

    face_depth = (
        0.1095
        + 0.0030 * _smoothstep(0.738, 0.835, z)
        + 0.0065 * _gauss(z, 0.858, 0.028)    # vertical natural forehead
        + 0.0044 * _gauss(z, 0.696, 0.018)    # grounded forward chin aligned with lower lip
    )
    ry_front = (0.054 * (1.0 - jaw_shelf) + face_depth * jaw_shelf) * dome_f

    # Fuller, rounder occiput (back of skull) flowing smoothly into nape
    occ_curve = _smoothstep(0.708, 0.798, z)
    nuchal_dip = -0.0046 * _gauss(z, 0.724, 0.024)
    ry_back = (0.074 * (1.0 - occ_curve) + 0.116 * occ_curve + nuchal_dip) * dome_b

    # Subtle mandibular angle (gonion) on the side-front plane
    gonion_mask = _gauss(side_fac, 0.85, 0.20) * _gauss(z, 0.728, 0.020)
    rx_eff = rx_head + 0.0028 * gonion_mask * front_w

    y_pow = 0.87
    y_front_val = cy_head - ry_front * (front_fac ** y_pow) if front_fac > 0.0 else cy_head
    y_back_val = cy_head + ry_back * back_fac

    xh = rx_eff * ct
    yh = y_front_val if st < 0.0 else y_back_val

    # -------------------------------------------------------------------------
    # B. ANATOMICAL NECK (SCM MUSCLES), CLAVICLES & BARE SHOULDERS
    # -------------------------------------------------------------------------
    cy_neck = 0.032 - 0.010 * _smoothstep(0.610, 0.702, z)
    trap_flare = _smoothstep(0.648, 0.545, z)
    chest_flare = _smoothstep(0.624, 0.518, z)

    rx_neck = 0.055 + 0.158 * (trap_flare ** 1.40)
    ry_neck_f = 0.052 + 0.052 * (chest_flare ** 1.32)
    ry_neck_b = 0.060 + 0.048 * (chest_flare ** 1.32)

    xn = rx_neck * ct
    yn = cy_neck - ry_neck_f * front_fac if st < 0.0 else cy_neck + ry_neck_b * back_fac

    # Smooth continuous neck & bust anatomy (no hard z cutoffs!)
    ax_n = abs(xn)
    neck_env = _smoothstep(0.580, 0.610, z) * (1.0 - _smoothstep(0.670, 0.705, z))
    if front_fac > 0.08 and neck_env > 0.0001:
        t_scm = max(0.0, min(1.0, (z - 0.594) / 0.098))
        scm_x = 0.012 + 0.038 * t_scm
        scm_bump = _gauss(ax_n, scm_x, 0.0105) * neck_env
        yn -= 0.0046 * scm_bump * front_fac
        scm_hol = _gauss(ax_n, scm_x + 0.017, 0.011) * neck_env
        yn += 0.0024 * scm_hol * front_fac

        throat = _gauss(ax_n, 0.0, 0.012) * _gauss(z, 0.648, 0.016) * front_fac
        yn -= 0.0018 * throat

    if front_fac > 0.08 and z < 0.660:
        notch = _gauss(ax_n, 0.0, 0.015) * _gauss(z, 0.594, 0.014) * front_fac
        yn += 0.0080 * notch

        clav_z = 0.592 + 0.018 * _smoothstep(0.014, 0.130, ax_n)
        clav_mask = _smoothstep(0.010, 0.026, ax_n) * (1.0 - _smoothstep(0.115, 0.165, ax_n))
        clav_ridge = _gauss(z, clav_z, 0.0085) * clav_mask * front_fac
        yn -= 0.0064 * clav_ridge
        clav_hol = _gauss(z, clav_z + 0.016, 0.0105) * clav_mask * front_fac
        yn += 0.0046 * clav_hol

        pec = _gauss(ax_n, 0.072, 0.050) * _smoothstep(0.584, 0.525, z) * front_fac
        yn -= 0.0090 * pec

    # Clean, crease-free jaw-to-neck blend
    z_lo = (jaw_line_z - 0.012) * front_w + 0.662 * (1.0 - front_w)
    z_hi = (jaw_line_z + 0.012) * front_w + 0.734 * (1.0 - front_w)
    head_w = _smoothstep(z_lo, z_hi, z)

    x = _lerp(xn, xh, head_w)
    y = _lerp(yn, yh, head_w)

    # -------------------------------------------------------------------------
    # C. STYLIZED-REALISTIC FACIAL ANATOMY (Matches 8E61C93D!)
    # -------------------------------------------------------------------------
    face_z_env = _smoothstep(0.672, 0.684, z) * (1.0 - _smoothstep(0.885, 0.905, z))
    if st < -0.02 and face_z_env > 0.0001:
        ex = abs(x)
        fmask = _smoothstep(-0.02, -0.28, st) * face_z_env

        # --- C1. Defined Jawline w/ Softly Rounded Vertical Chin Curve ---
        chin_x = math.exp(-0.5 * (ex / 0.0295) ** 2.2)
        chin_z = _gauss(z, 0.6965, 0.0165)
        y -= 0.0080 * chin_x * chin_z * fmask

        # Clean natural dip between lower lip and rounded chin
        lm_x = math.exp(-0.5 * (ex / 0.021) ** 2.2)
        lm_z = _gauss(z, 0.7130, 0.0060)
        y += 0.0048 * lm_x * lm_z * fmask

        # --- C2. Fuller, Pillowy Upper & Lower Lips w/ Subtle Cupid's Bow ---
        lip_w = 0.0230
        if ex < 0.044 and 0.704 < z < 0.754:
            u_x = ex / lip_w
            lip_env = math.exp(-0.5 * (u_x ** 2.5)) if u_x < 1.85 else 0.0
            corner_curve = 0.0010 * (min(1.10, u_x) ** 2.4)

            # Upper lip with gentle Cupid's bow & smooth vermilion fullness (no harsh shelf!)
            bow_z = -0.0018 * _gauss(ex, 0.0, 0.0034) + 0.0018 * _gauss(ex, 0.0064, 0.0036)
            ul_cz = 0.7322 + bow_z + corner_curve * 0.60
            ul_z = _gauss(z, ul_cz, 0.0046)
            tubercle = 1.0 + 0.22 * _gauss(ex, 0.0, 0.0046)
            y -= 0.0116 * lip_env * tubercle * ul_z * fmask

            # Fuller, smoothly rounded lower lip
            ll_env = math.exp(-0.5 * ((ex / (lip_w * 0.86)) ** 2.2))
            ll_cz = 0.7220 + corner_curve * 0.65
            ll_z = _gauss(z, ll_cz, 0.0054)
            y -= 0.0124 * ll_env * ll_z * fmask

            # Clean subtle mouth parting line
            seam_cz = 0.7274 + corner_curve
            seam_z = _gauss(z, seam_cz, 0.0016)
            seam_env = math.exp(-0.5 * ((ex / (lip_w * 0.94)) ** 3.0))
            y += 0.0076 * seam_env * seam_z * fmask

            # Soft relaxed mouth corner dimples
            corner_dimple = _gauss(ex, 0.0238, 0.0034) * _gauss(z, 0.7286, 0.0034)
            y += 0.0028 * corner_dimple * fmask

            # Soft philtrum groove & columns
            if ex < 0.016 and 0.735 < z < 0.753:
                phil_z = _gauss(z, 0.7440, 0.0055)
                y += 0.0018 * _gauss(ex, 0.0, 0.0032) * phil_z * fmask
                y -= 0.0010 * _gauss(ex, 0.0056, 0.0025) * phil_z * fmask

        # --- C3. Full Rounded Tip, Curved Columella, Defined Alae & Tapered Bridge (Matches B055F55C!) ---
        tip_z = 0.7576
        if ex < 0.044 and 0.740 < z < 0.836:
            # Subtle natural dip at the glabella / nasion between the eyes
            nasion = _gauss(ex, 0.0, 0.0105) * _gauss(z, 0.8065, 0.0072)
            y += 0.0048 * nasion * fmask

            # Smoothly tapered nasal bridge (subtle hourglass pinch between eyes, gentle organic slope)
            if z >= tip_z - 0.008:
                t_br = max(0.0, min(1.0, (z - tip_z) / (0.822 - tip_z)))
                # Gentle organic curve instead of a rigid straight ramp
                br_prof = ((1.0 - 0.80 * t_br) ** 0.82) * (1.0 - 0.12 * ((1.0 - t_br) ** 2.5)) - 0.04 * math.sin(t_br * math.pi)
                top_fade = 1.0 - _smoothstep(0.812, 0.830, z)
                bot_fade = _smoothstep(tip_z - 0.008, tip_z + 0.005, z)
                # Subtle natural taper between the eyes (narrowest at t_br ~ 0.62, flaring cleanly into brow!)
                pinch = _gauss(t_br, 0.62, 0.22)
                flare_top = _smoothstep(0.72, 1.0, t_br)
                bridge_w = 0.0088 * (1.0 - t_br) + 0.0068 * t_br - 0.0016 * pinch + 0.0044 * flare_top
                br_x = math.exp(-0.5 * ((ex / bridge_w) ** 2.5))
                y -= 0.0110 * max(0.0, br_prof) * br_x * top_fade * bot_fade * fmask

                # Smooth nasal side planes tapering into cheek/inner-orbit troughs
                wall_w = 0.0142 * (1.0 - t_br) + 0.0102 * t_br - 0.0014 * pinch + 0.0038 * flare_top
                wall_x = math.exp(-0.5 * ((ex / wall_w) ** 2.1))
                y -= 0.0042 * (1.0 - 0.36 * t_br) * wall_x * top_fade * bot_fade * fmask

            # Smooth anatomical Y-sweep connecting upper nasal bridge cleanly into the inner brow ridge
            y_sweep_env = _smoothstep(0.792, 0.805, z) * (1.0 - _smoothstep(0.818, 0.832, z))
            if y_sweep_env > 0.0001:
                u_y = _smoothstep(0.796, 0.822, z)
                y_sweep_x = 0.0058 + 0.0180 * (u_y ** 1.15)
                y -= 0.0028 * _gauss(ex, y_sweep_x, 0.0068) * y_sweep_env * fmask

            # Crisp vertical-to-curved shadow trough beside the nasal bridge sweeping cleanly under inner brow
            if 0.768 < z < 0.814:
                t_tr = _smoothstep(0.768, 0.812, z)
                trough_x = 0.0154 - 0.0024 * math.sin(t_tr * math.pi) + 0.0034 * (t_tr ** 2.2)
                trough_env = _smoothstep(0.768, 0.782, z) * (1.0 - _smoothstep(0.800, 0.813, z))
                y += 0.0048 * _gauss(ex, trough_x, 0.0046) * trough_env * fmask

            # 1. FULL, SOFTLY ROUNDED NASAL TIP (fixes cut-off bottom -> full spherical Pixar bulb!)
            d_tip = math.hypot(ex / 0.0108, (z - 0.7574) / 0.0104)
            if d_tip < 2.5:
                tip_bump = math.exp(-0.5 * (d_tip ** 2.1))
                y -= 0.0096 * tip_bump * fmask
                # Gentle downward rounding of the lower tip lobule so underside curves instead of cutting flat
                z -= 0.0018 * _gauss(ex, 0.0, 0.0075) * _gauss(z, 0.7540, 0.0048) * fmask

            # Distinct, softly curved COLUMELLA dipping slightly below nostril rims and curving back to philtrum
            col_x = math.exp(-0.5 * ((ex / 0.0048) ** 2.2))
            col_front = _gauss(z, 0.7518, 0.0048)
            col_back = _gauss(z, 0.7478, 0.0042)
            y -= (0.0094 * col_front + 0.0048 * col_back) * col_x * fmask
            z -= 0.0016 * col_x * _gauss(z, 0.7510, 0.0035) * fmask

            # 2. CLEARLY DEFINED, ROUNDED NOSTRIL WINGS (ALAE) popping cleanly from front & side
            ala_cx = 0.0140
            ala_cz = 0.7544
            d_ala = math.hypot((ex - ala_cx) / 0.0058, (z - ala_cz) / 0.0054)
            if d_ala < 2.5:
                ala_bump = math.exp(-0.5 * (d_ala ** 2.0))
                y -= 0.0148 * ala_bump * fmask
                x += math.copysign(0.0032 * ala_bump * fmask, x)

            # Clean, recessed crescent ALAR CREASE wrapping around outer & upper-outer wing where it meets cheek
            crease_outer = _gauss(ex, ala_cx + 0.0056, 0.0020) * _gauss(z, 0.7550, 0.0056)
            crease_upper = _gauss(ex, ala_cx + 0.0030, 0.0026) * _gauss(z, 0.7604, 0.0022)
            y += (0.0068 * crease_outer + 0.0044 * crease_upper) * fmask

            # Clean recessed oval nostrils tucked neatly between columella and rounded alae
            nost = _gauss(ex, 0.0086, 0.0027) * _gauss(z, 0.7506, 0.0023)
            y += 0.0092 * nost * fmask
            z += 0.0016 * nost * fmask

        # --- C4. Sculpted Cheekbones (Zygomatic Arch) & Smooth Lower Cheek Plane ---
        cheek = _gauss(ex, 0.044, 0.024) * _gauss(z, 0.774, 0.022)
        y -= 0.0058 * cheek * fmask
        sub_cheek = _gauss(ex, 0.046, 0.018) * _gauss(z, 0.742, 0.018)
        y += 0.0022 * sub_cheek * fmask

        # --- C5. RECESSED EYE SOCKETS & SEAMLESS SCULPTED UPPER/LOWER EYELIDS ---
        orb_r = math.hypot((ex - EYE_CX) / 0.0275, (z - (EYE_CZ + 0.0025)) / 0.0185)
        if orb_r < 2.3:
            y += 0.0088 * math.exp(-0.5 * (orb_r ** 2.2)) * fmask

        d_alm, u_t, el_deg, el_up, el_lo = _eye_almond_signed_dist(ex, z)
        d_eye_2d = math.hypot(ex - EYE_CX, z - EYE_CZ)
        r_wrap = EYE_R + 0.0022
        sphere_fade = 1.0 - _smoothstep(r_wrap * 0.72, r_wrap * 1.18, d_eye_2d)
        lid_w = (1.0 - _smoothstep(0.10, 0.95, d_alm)) * sphere_fade * fmask
        if lid_w > 0.0001:
            d2_clamped = min(d_eye_2d * d_eye_2d, (r_wrap * 0.95) ** 2)
            y_lid = EYE_CY - math.sqrt(max(0.0, r_wrap * r_wrap - d2_clamped))
            if el_deg > 0.5 * (el_up + el_lo) and -0.15 < u_t < 1.15:
                u_cl = max(0.0, min(1.0, u_t))
                arch = math.sin(u_cl * math.pi) ** 0.70
                y_lid -= 0.0022 * _gauss(d_alm, 0.12, 0.10) * arch
                y_lid += 0.0040 * _gauss(d_alm, 0.35, 0.09) * arch
            else:
                y_lid -= 0.0005 * _gauss(d_alm, 0.10, 0.09)
            y = _lerp(y, y_lid, lid_w)

        # --- C6. Distinguished Anatomical Brow Ridge (Supraorbital Ridge) + Subtle Glabella Dip ---
        brow_arch_z = 0.8195 + 0.0038 * _gauss(ex, 0.042, 0.018) - 0.0016 * _gauss(ex, 0.0, 0.014)
        brow_ridge = _gauss(z, brow_arch_z, 0.0098) * math.exp(-0.5 * ((ex / 0.058) ** 2.5))
        # Subtle dip at the glabella between the brows so forehead transitions naturally into nose bridge
        glab_soft = 1.0 - 0.54 * _gauss(ex, 0.0, 0.0115)
        y -= 0.0102 * brow_ridge * glab_soft * fmask
        # Subtle glabella hollow right between the inner brows
        glab_dip = _gauss(ex, 0.0, 0.0105) * _gauss(z, 0.8155, 0.0072)
        y += 0.0030 * glab_dip * fmask

    return (x, y, z)


def _eval_skin_color(co):
    """
    Warm stylized-realistic terracotta-peach skin matching 8E61C93D-B9D1-4F7F-8CC2-DC31EB1C966B.png
    with natural rosy cheek/nose/ear warmth, fuller natural lip color, and soft orbital/crease AO.
    """
    r, g, b = 0.56, 0.29, 0.175

    x, y, z = co.x, co.y, co.z
    ex = abs(x)
    if y < -0.046:
        # Natural fuller warm rosy-terracotta lips
        lip_w = 0.0230
        u_x = ex / lip_w
        if u_x < 1.35 and 0.712 < z < 0.744:
            corner_curve = 0.0010 * (min(1.10, u_x) ** 2.4)
            lip_env = math.exp(-0.5 * (u_x ** 2.5))
            bow_z = -0.0018 * _gauss(ex, 0.0, 0.0034) + 0.0018 * _gauss(ex, 0.0064, 0.0036)
            ul_w = _gauss(z, 0.7322 + bow_z + corner_curve * 0.60, 0.0042)
            ll_w = _gauss(z, 0.7220 + corner_curve * 0.65, 0.0052) * math.exp(-0.5 * ((ex / (lip_w * 0.86)) ** 2.3))
            lip_fac = min(1.0, (ul_w + ll_w) * lip_env * 0.94)
            r = _lerp(r, 0.50, lip_fac * 0.64)
            g = _lerp(g, 0.18, lip_fac * 0.64)
            b = _lerp(b, 0.13, lip_fac * 0.64)

            seam_w = _gauss(z, 0.7274 + corner_curve, 0.0014) * math.exp(-0.5 * ((ex / (lip_w * 0.94)) ** 3.0))
            r *= (1.0 - 0.42 * seam_w)
            g *= (1.0 - 0.50 * seam_w)
            b *= (1.0 - 0.50 * seam_w)

        # Warm healthy blush across cheeks & nose bridge/tip
        blush = 0.22 * _gauss(ex, 0.042, 0.024) * _gauss(z, 0.772, 0.022)
        nose_warm = 0.16 * _gauss(ex, 0.0, 0.012) * _gauss(z, 0.760, 0.016)
        w_warm = min(0.28, blush + nose_warm)
        r = _lerp(r, 0.58, w_warm)
        g = _lerp(g, 0.22, w_warm)
        b = _lerp(b, 0.13, w_warm)

        # Soft upper eyelid crease shading & subtle lower lash-line warmth
        d_alm, u_t, el_deg, el_up, el_lo = _eye_almond_signed_dist(ex, z)
        if 0.0 < d_alm < 0.62 and -0.05 < u_t < 1.05:
            crease_ao = _gauss(d_alm, 0.35, 0.085) if el_deg > 0.5 * (el_up + el_lo) else 0.0
            lower_rim_ao = 0.35 * _gauss(d_alm, 0.08, 0.06) if el_deg <= 0.5 * (el_up + el_lo) else 0.0
            ao_tot = min(0.42, 0.32 * crease_ao + 0.18 * lower_rim_ao)
            r *= (1.0 - ao_tot)
            g *= (1.0 - ao_tot * 1.12)
            b *= (1.0 - ao_tot * 1.15)

        # Subtle warm AO along the nasal-bridge-to-inner-brow trough (matches E1119B14 plane contrast!)
        if 0.768 < z < 0.818:
            t_tr = _smoothstep(0.768, 0.814, z)
            trough_x = 0.0156 - 0.0022 * math.sin(t_tr * math.pi) + 0.0035 * (t_tr ** 2.2)
            trough_env = _smoothstep(0.768, 0.782, z) * (1.0 - _smoothstep(0.806, 0.818, z))
            nb_ao = 0.14 * _gauss(ex, trough_x, 0.0048) * trough_env
            r *= (1.0 - nb_ao)
            g *= (1.0 - nb_ao * 1.18)
            b *= (1.0 - nb_ao * 1.22)

        # Defined dark soft shadow inside nostrils
        nost = _gauss(ex, 0.0082, 0.0025) * _gauss(z, 0.7506, 0.0021)
        r *= (1.0 - 0.60 * nost)
        g *= (1.0 - 0.66 * nost)
        b *= (1.0 - 0.66 * nost)

    return (r, g, b, 1.0)


def build_pixar_bust(coll, skin_mat, N_TH=184, N_Z=184):
    me = bpy.data.meshes.new("Pixar_Hero_Bust_Mesh")
    bm = bmesh.new()

    zs = _build_smooth_z_table(N_Z)
    ring_verts = []
    for iz in range(N_Z):
        z_val = zs[iz]
        row = []
        for it in range(N_TH):
            theta = -math.pi * 0.5 + (it / float(N_TH)) * 2.0 * math.pi
            co = _eval_bust_point(theta, z_val)
            if it == 0 or it == N_TH // 2:
                co = (0.0, co[1], co[2])
            row.append(bm.verts.new(co))
        ring_verts.append(row)

    crown_v = bm.verts.new((0.0, 0.018, 0.918))
    bot_v = bm.verts.new((0.0, 0.022, 0.515))

    for iz in range(N_Z - 1):
        r0 = ring_verts[iz]
        r1 = ring_verts[iz + 1]
        for it in range(N_TH):
            it_n = (it + 1) % N_TH
            bm.faces.new((r0[it], r0[it_n], r1[it_n], r1[it])).smooth = True

    top_row = ring_verts[N_Z - 1]
    bot_row = ring_verts[0]
    for it in range(N_TH):
        it_n = (it + 1) % N_TH
        bm.faces.new((top_row[it], top_row[it_n], crown_v)).smooth = True
        bm.faces.new((bot_row[it_n], bot_row[it], bot_v)).smooth = True

    smooth_targets = []
    for iz in range(2, N_Z - 1):
        for v in ring_verts[iz]:
            ex = abs(v.co.x)
            if ex < 0.0005:
                continue
            if v.co.y < -0.048:
                if abs(ex - EYE_CX) < 0.026 and abs(v.co.z - EYE_CZ) < 0.018:
                    continue
                if ex < 0.022 and 0.742 < v.co.z < 0.808:
                    continue
                if ex < 0.030 and 0.708 < v.co.z < 0.742:
                    continue
            smooth_targets.append(v)
    if smooth_targets:
        bmesh.ops.smooth_vert(bm, verts=smooth_targets, factor=0.28, use_axis_x=True, use_axis_y=True, use_axis_z=False)
        bmesh.ops.smooth_vert(bm, verts=smooth_targets, factor=0.18, use_axis_x=True, use_axis_y=True, use_axis_z=False)
    # Targeted gentle smooth ONLY on the front tip of the chin to round off the hard point
    chin_tip_smooth = [
        v for iz in range(2, N_Z - 1) for v in ring_verts[iz]
        if v.co.y < -0.072 and 0.680 < v.co.z < 0.708 and abs(v.co.x) < 0.032
    ]
    if chin_tip_smooth:
        for _ in range(2):
            bmesh.ops.smooth_vert(bm, verts=chin_tip_smooth, factor=0.40, use_axis_x=False, use_axis_y=True, use_axis_z=True)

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

    # --- CUT CLEAN ALMOND EYE OPENINGS DIRECTLY OUT OF THE HEAD MESH ---
    eye_faces_to_del = []
    for f in bm.faces:
        fc = f.calc_center_median()
        if fc.y < -0.055 and 0.770 < fc.z < 0.830 and 0.005 < abs(fc.x) < 0.068:
            d_alm, _, _, _, _ = _eye_almond_signed_dist(abs(fc.x), fc.z)
            if d_alm < 0.02:
                eye_faces_to_del.append(f)
    if eye_faces_to_del:
        bmesh.ops.delete(bm, geom=eye_faces_to_del, context='FACES')

    eye_bedges = [
        e for e in bm.edges
        if e.is_boundary and e.verts[0].co.y < -0.055 and 0.770 < e.verts[0].co.z < 0.830
    ]
    eye_bverts = list({v for e in eye_bedges for v in e.verts})

    for _ in range(5):
        bmesh.ops.smooth_vert(bm, verts=eye_bverts, factor=0.50, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    for v in eye_bverts:
        sgn = 1.0 if v.co.x >= 0.0 else -1.0
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        rel = (v.co - ec).normalized()
        v.co = ec + rel * (EYE_R + 0.0021)

    if eye_bedges:
        ext = bmesh.ops.extrude_edge_only(bm, edges=eye_bedges)
        ext_verts = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
        ext_faces = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMFace)]
        for f in ext_faces:
            f.smooth = True
        for v in ext_verts:
            sgn = 1.0 if v.co.x >= 0.0 else -1.0
            ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
            rel = (v.co - ec).normalized()
            inner_co = ec + rel * (EYE_R - 0.0002)
            inner_co.y += 0.0028
            v.co = inner_co

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    col_layer = bm.loops.layers.color.new("Col")
    for f in bm.faces:
        for loop in f.loops:
            loop[col_layer] = _eval_skin_color(loop.vert.co)

    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(skin_mat)
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Bust", me)
    coll.objects.link(obj)
    obj.use_mesh_mirror_x = True

    sub = obj.modifiers.new("Subsurf", 'SUBSURF')
    sub.levels = 1
    sub.render_levels = 1
    return obj


# =============================================================================
# 2. SPHERICAL EYES + PINK INNER TEAR DUCTS (CARUNCLES)
# =============================================================================
def build_pixar_eyes(coll, eye_mat):
    me = bpy.data.meshes.new("Pixar_Hero_Eyes_Mesh")
    bm = bmesh.new()

    N_RING = 42
    N_SEG = 48

    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        rings = []
        front_pole = bm.verts.new(ec + Vector((0.0, -EYE_R, 0.0)))
        back_pole = bm.verts.new(ec + Vector((0.0, EYE_R, 0.0)))

        for ir in range(1, N_RING):
            t = ir / float(N_RING)
            if t < 0.55:
                phi = (t / 0.55) * math.radians(42.0)
            else:
                phi = math.radians(42.0) + ((t - 0.55) / 0.45) * math.radians(138.0)
            row = []
            for iseg in range(N_SEG):
                ang = (iseg / float(N_SEG)) * 2.0 * math.pi
                px = ec.x + EYE_R * math.sin(phi) * math.cos(ang)
                py = ec.y - EYE_R * math.cos(phi)
                pz = ec.z + EYE_R * math.sin(phi) * math.sin(ang)
                row.append(bm.verts.new((px, py, pz)))
            rings.append((phi, row))

        r_first = rings[0][1]
        for iseg in range(N_SEG):
            inext = (iseg + 1) % N_SEG
            bm.faces.new((front_pole, r_first[inext], r_first[iseg])).smooth = True

        for ir in range(len(rings) - 1):
            r0 = rings[ir][1]
            r1 = rings[ir + 1][1]
            for iseg in range(N_SEG):
                inext = (iseg + 1) % N_SEG
                bm.faces.new((r0[iseg], r0[inext], r1[inext], r1[iseg])).smooth = True

        r_last = rings[-1][1]
        for iseg in range(N_SEG):
            inext = (iseg + 1) % N_SEG
            bm.faces.new((r_last[iseg], r_last[inext], back_pole)).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    col_layer = bm.loops.layers.color.new("Col")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            sgn = 1.0 if co.x >= 0.0 else -1.0
            ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
            rel = (co - ec).normalized()
            phi_deg = math.degrees(math.acos(max(-1.0, min(1.0, -rel.y))))
            lower_boost = _smoothstep(0.3, -0.5, rel.z)

            if phi_deg < 11.8:
                col = (0.007, 0.009, 0.012, 1.0)
            elif phi_deg < 13.4:
                t = (phi_deg - 11.8) / 1.6
                col = (_lerp(0.007, 0.03, t), _lerp(0.009, 0.21, t), _lerp(0.012, 0.50, t), 1.0)
            elif phi_deg < 27.0:
                t = (phi_deg - 13.4) / 13.6
                ir_r = _lerp(0.035, 0.018, t) + 0.025 * lower_boost
                ir_g = _lerp(0.24, 0.13, t) + 0.14 * lower_boost
                ir_b = _lerp(0.60, 0.38, t) + 0.16 * lower_boost
                col = (ir_r, ir_g, ir_b, 1.0)
            elif phi_deg < 31.2:
                t = (phi_deg - 27.0) / 4.2
                edge = math.sin(t * math.pi)
                col = (_lerp(0.025, 0.008, edge), _lerp(0.08, 0.024, edge), _lerp(0.20, 0.08, edge), 1.0)
            elif phi_deg < 33.2:
                t = (phi_deg - 31.2) / 2.0
                col = (_lerp(0.03, 0.85, t), _lerp(0.08, 0.84, t), _lerp(0.18, 0.85, t), 1.0)
            else:
                shade = 1.0 - 0.20 * _smoothstep(38.0, 72.0, phi_deg)
                col = (0.86 * shade, 0.85 * shade, 0.85 * shade, 1.0)

            loop[col_layer] = col

    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(eye_mat)
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Eyes", me)
    coll.objects.link(obj)
    return obj


def build_tear_ducts(coll, caruncle_mat):
    """Subtle pink inner tear ducts (caruncles) nestled cleanly at both inner eye corners."""
    me = bpy.data.meshes.new("Pixar_Hero_Caruncles_Mesh")
    bm = bmesh.new()

    az = math.radians(AZ_IN_DEG + 5.0)
    el = math.radians(TILT_DEG * (-0.5) - 1.5)
    r = EYE_R + 0.0004

    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        center = Vector((
            ec.x + sgn * r * math.cos(el) * math.sin(az),
            ec.y - r * math.cos(el) * math.cos(az),
            ec.z + r * math.sin(el),
        ))
        ret = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.0024)
        for v in ret["verts"]:
            v.co = Vector((v.co.x * 1.15, v.co.y * 0.72, v.co.z * 0.82)) + center

    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(caruncle_mat)
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Caruncles", me)
    coll.objects.link(obj)
    return obj


# =============================================================================
# 3. CRISP DARK UPPER LASH RIM
# =============================================================================
def build_pixar_lashes(coll, lash_mat):
    me = bpy.data.meshes.new("Pixar_Hero_Lashes_Mesh")
    bm = bmesh.new()

    N_U = 40
    cross_sec = [(-2.2, 0.0010), (1.0, 0.0033), (5.2, 0.0030), (7.2, 0.0013)]

    for sgn in (1.0, -1.0):
        ec = Vector((sgn * EYE_CX, EYE_CY, EYE_CZ))
        rows = []
        for d_el, d_r in cross_sec:
            row = []
            for iu in range(N_U + 1):
                u_t = iu / float(N_U)
                az_deg = _lerp(AZ_IN_DEG + 2.5, AZ_OUT_DEG + 2.5, u_t) * sgn
                az = math.radians(az_deg)
                el_up, _ = _eye_almond_margins(u_t)
                taper = (math.sin(u_t * math.pi) ** 0.48) * (0.68 + 0.56 * u_t)
                el_deg = el_up + d_el * taper
                el = math.radians(el_deg)
                r = EYE_R + 0.0018 + d_r * taper
                wco = Vector((
                    ec.x + r * math.cos(el) * math.sin(az),
                    ec.y - r * math.cos(el) * math.cos(az),
                    ec.z + r * math.sin(el),
                ))
                row.append(bm.verts.new(wco))
            rows.append(row)

        for iv in range(len(cross_sec) - 1):
            for iu in range(N_U):
                bm.faces.new((rows[iv][iu], rows[iv][iu + 1], rows[iv + 1][iu + 1], rows[iv + 1][iu])).smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(lash_mat)
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Lashes", me)
    coll.objects.link(obj)
    return obj


# =============================================================================
# 4. FULLER, NATURALLY SHAPED EYEBROWS FOLLOWING THE BROW BONE (Matches 8E61C93D!)
# =============================================================================
def build_pixar_brows(coll, bust_obj, brow_mat):
    bm_h = bmesh.new()
    bm_h.from_mesh(bust_obj.data)
    bvh = BVHTree.FromBMesh(bm_h)
    bm_h.free()

    me = bpy.data.meshes.new("Pixar_Hero_Brows_Mesh")
    bm = bmesh.new()

    N_U = 34
    N_RING = 12
    # 4. THICKER, SOFTLY BEVELED 3D SCULPTED BROWS sitting flush along brow ridge (Matches B055F55C!)
    # Fuller squared-soft inner brow, clean straight-rising inner 2/3, stylized tapered outer tail
    hh_in, hh_mid, thick = 0.0066, 0.0068, 0.0028

    for sgn in (1.0, -1.0):
        rings = []
        for iu in range(N_U + 1):
            u = iu / float(N_U)
            ex = 0.0124 + (0.0608 - 0.0124) * u
            # Clean Pixar brow arc: strong straight-rising inner 2/3 -> defined arch at u=0.68 -> crisp downward tail
            rise = 0.0034 * _smoothstep(0.0, 0.68, u)
            tail_drop = -0.0086 * (_smoothstep(0.64, 1.0, u) ** 1.25)
            cz = 0.8180 + rise + tail_drop

            # Fuller inner brow head (quick smooth bevel) -> clean stylized outer taper
            inner_cap = _smoothstep(0.0, 0.06, u)
            outer_taper = 1.0 - _smoothstep(0.64, 1.0, u)
            end_taper = max(0.14, (0.62 + 0.38 * inner_cap) * (0.14 + 0.86 * outer_taper))
            hh = _lerp(hh_in, hh_mid, min(1.0, u * 1.4)) * end_taper
            th = thick * (0.45 + 0.55 * end_taper)

            hit, norm, idx, dist = bvh.ray_cast(Vector((sgn * ex, -0.18, cz)), Vector((0.0, 1.0, 0.0)))
            if hit is None:
                hit = Vector((sgn * ex, -0.095, cz))
                norm = Vector((sgn * 0.25, -0.96, 0.08)).normalized()

            out_dir = Vector((norm.x, norm.y - 0.25, 0.0)).normalized()
            up_dir = Vector((0.0, 0.0, 1.0))

            ring = []
            for ir in range(N_RING):
                phi = (ir / float(N_RING)) * 2.0 * math.pi
                s_p = math.sin(phi)
                c_p = math.cos(phi)
                # Softly beveled squircle 3D cross-section (0.62/0.68) catches crisp Pixar highlights!
                local_z = hh * math.copysign(abs(s_p) ** 0.62, s_p)
                local_out = th * math.copysign(abs(c_p) ** 0.68, c_p) + 0.00025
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

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(brow_mat)
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Brows", me)
    coll.objects.link(obj)
    sub = obj.modifiers.new("Subsurf", 'SUBSURF')
    sub.levels = 1
    sub.render_levels = 1
    return obj


# =============================================================================
# 5. REFINED, NATURALLY ANGLED ANATOMICAL EARS
# =============================================================================
def build_pixar_ears(coll, skin_mat):
    src = bpy.data.objects.get("Head_Ears_Sculpted")
    if not src:
        return None

    rig = bpy.data.objects.get("BaseAvatar_Rig")
    old_pp = rig.data.pose_position if rig else None
    if rig:
        rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()

    src_hv = src.hide_viewport
    src.hide_viewport = False
    bpy.context.view_layer.update()
    mw = src.matrix_world.copy()

    me = src.data.copy()
    me.name = "Pixar_Hero_Ears_Mesh"
    if me.shape_keys:
        me.shape_keys.user_clear()
    src.hide_viewport = src_hv
    if rig and old_pp:
        rig.data.pose_position = old_pp
        bpy.context.view_layer.update()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(mw)

    pos_pts = [v.co.copy() for v in bm.verts if v.co.x > 0.01]
    cur_z_min = min(p.z for p in pos_pts)
    cur_z_max = max(p.z for p in pos_pts)
    cur_x_min = min(p.x for p in pos_pts)
    cur_x_max = max(p.x for p in pos_pts)
    cur_y_min = min(p.y for p in pos_pts)
    cur_y_max = max(p.y for p in pos_pts)

    # Seat both ears firmly inward so the ear base embeds flush into the skull/jawline (zero gap!)
    tgt_z_min = 0.746
    tgt_z_max = 0.808
    tgt_x_in = 0.0640
    tgt_x_out = 0.0955

    z_span = max(0.01, cur_z_max - cur_z_min)
    x_span = max(0.005, cur_x_max - cur_x_min)
    y_span = max(0.005, cur_y_max - cur_y_min)

    for v in bm.verts:
        sgn = 1.0 if v.co.x >= 0.0 else -1.0
        t_z = max(0.0, min(1.0, (v.co.z - cur_z_min) / z_span))
        t_x = max(0.0, min(1.0, (abs(v.co.x) - cur_x_min) / x_span))
        t_y = max(0.0, min(1.0, (v.co.y - cur_y_min) / y_span))
        # Keep ear sculpt intact while tucking earlobe & base flush against the side of the head
        lobe_tuck = 1.0 - 0.12 * ((1.0 - t_z) ** 2.0)
        rear_angle = (1.0 + 0.10 * t_y - 0.12 * (t_z ** 1.5)) * lobe_tuck
        new_ax = tgt_x_in + (tgt_x_out - tgt_x_in) * t_x * rear_angle
        new_z = tgt_z_min + (tgt_z_max - tgt_z_min) * t_z
        new_y = v.co.y + 0.001 + 0.006 * (t_z - 0.5)
        v.co = Vector((sgn * new_ax, new_y, new_z))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    for layer in list(bm.loops.layers.color):
        bm.loops.layers.color.remove(layer)
    col_layer = bm.loops.layers.color.new("Col")
    for f in bm.faces:
        for loop in f.loops:
            t_x = max(0.0, min(1.0, (abs(loop.vert.co.x) - tgt_x_in) / (tgt_x_out - tgt_x_in)))
            ao = 0.86 + 0.14 * t_x
            loop[col_layer] = (0.56 * ao, 0.275 * ao, 0.165 * ao, 1.0)

    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(skin_mat)
    for p in me.polygons:
        p.use_smooth = True
    me.update()

    obj = bpy.data.objects.new("Pixar_Hero_Ears", me)
    coll.objects.link(obj)
    return obj


# =============================================================================
# 6. CLEAN MATTE CHARCOAL STUDIO LIGHTING & RENDERER (Matches 8E61C93D!)
# =============================================================================
def setup_studio():
    os.makedirs(SNAP_DIR, exist_ok=True)
    scene = bpy.context.scene
    lc = ensure_collection(STUDIO_COLL)

    def add_area_light(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lc.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
        return lo

    tgt = (0.0, 0.0, 0.76)
    # Soft, large-source studio lighting -> smooth satin skin shading, zero harsh hotspots!
    add_area_light("Pixar_Key",  (0.75, -1.15, 1.38), tgt, energy=58.0, size=1.35, color=(1.0, 0.96, 0.92))
    add_area_light("Pixar_Fill", (-1.05, -0.90, 0.94), tgt, energy=34.0, size=1.45, color=(0.90, 0.94, 1.0))
    add_area_light("Pixar_Rim",  (-0.32, 1.12, 1.32), tgt, energy=44.0, size=1.10, color=(0.95, 0.97, 1.0))
    add_area_light("Pixar_EyeCatch", (0.28, -0.96, 1.06), (0.0, -0.07, 0.80), energy=12.0, size=0.14, color=(1.0, 1.0, 1.0))

    if not scene.world:
        scene.world = bpy.data.worlds.new("PixarWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        # Clean matte dark charcoal studio backdrop matching 8E61C93D
        bg.inputs["Color"].default_value = (0.026, 0.027, 0.029, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    cam_data = bpy.data.cameras.new("Pixar_Cam")
    cam_data.lens = 85.0
    cam_obj = bpy.data.objects.new("Pixar_Cam", cam_data)
    lc.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.film_transparent = False
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    return cam_obj


def render_grid(cam_obj, angles, W, H, cols, rows, dist, cam_tgt, out_path):
    scene = bpy.context.scene
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    panel_paths = []
    for idx, deg in enumerate(angles):
        rad = math.radians(deg)
        cam_obj.location = Vector((cam_tgt.x + dist * math.sin(rad), cam_tgt.y - dist * math.cos(rad), cam_tgt.z + 0.02))
        cam_obj.rotation_euler = (cam_tgt - cam_obj.location).to_track_quat('-Z', 'Y').to_euler()
        p = os.path.join(SNAP_DIR, f"_tmp_p_{idx}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p)

    grid_w, grid_h = W * cols, H * rows
    grid_img = bpy.data.images.new("pixar_grid_tmp", width=grid_w, height=grid_h, alpha=True)
    buf = [0.0] * (grid_w * grid_h * 4)
    for idx, p in enumerate(panel_paths):
        im = bpy.data.images.load(p)
        px = list(im.pixels[:])
        col_i = idx % cols
        row_i = (rows - 1) - (idx // cols)
        for y in range(H):
            src_off = y * W * 4
            dst_off = ((row_i * H + y) * grid_w + col_i * W) * 4
            buf[dst_off:dst_off + W * 4] = px[src_off:src_off + W * 4]
        bpy.data.images.remove(im)
        try:
            os.remove(p)
        except OSError:
            pass
    grid_img.pixels[:] = buf
    grid_img.filepath_raw = out_path
    grid_img.file_format = 'PNG'
    grid_img.save()
    bpy.data.images.remove(grid_img)

    rad = math.radians(28)
    cam_obj.location = Vector((cam_tgt.x + 0.86 * math.sin(rad), cam_tgt.y - 0.86 * math.cos(rad), cam_tgt.z + 0.02))
    cam_obj.rotation_euler = (cam_tgt - cam_obj.location).to_track_quat('-Z', 'Y').to_euler()


def run_all(render_hero=True, render_8panel=False):
    coll = ensure_collection(COLL_NAME)
    hide_legacy_collections()

    skin_mat = create_pixar_skin_material()
    eye_mat = create_pixar_eye_material()
    caruncle_mat = create_caruncle_material()
    brow_mat = create_brow_material()
    lash_mat = create_lash_material()

    bust_obj = build_pixar_bust(coll, skin_mat, N_TH=184, N_Z=184)
    eyes_obj = build_pixar_eyes(coll, eye_mat)
    car_obj = build_tear_ducts(coll, caruncle_mat)
    lash_obj = build_pixar_lashes(coll, lash_mat)
    brow_obj = build_pixar_brows(coll, bust_obj, brow_mat)
    ears_obj = build_pixar_ears(coll, skin_mat)

    cam_obj = setup_studio()
    out_hero = os.path.join(SNAP_DIR, "pixar_sculpt_v12_hero_pair.png")
    out_8p = os.path.join(SNAP_DIR, "pixar_sculpt_v12_8panel.png")

    if render_hero:
        render_grid(cam_obj, [0, 36, 90], 420, 420, 3, 1, 0.86, Vector((0.0, 0.01, 0.758)), out_hero)
    if render_8panel:
        render_grid(cam_obj, [0, 38, 90, 135, 180, -135, -90, -38], 320, 320, 4, 2, 0.88, Vector((0.0, 0.01, 0.755)), out_8p)

    bpy.ops.object.select_all(action='DESELECT')
    bust_obj.select_set(True)
    bpy.context.view_layer.objects.active = bust_obj
    bpy.context.view_layer.update()

    report = {
        "version": "pixar_hero_sculpt_v12",
        "collection": COLL_NAME,
        "bust_verts": len(bust_obj.data.vertices),
        "bust_polys": len(bust_obj.data.polygons),
        "eyes_verts": len(eyes_obj.data.vertices),
        "caruncles_verts": len(car_obj.data.vertices),
        "lashes_verts": len(lash_obj.data.vertices),
        "brows_verts": len(brow_obj.data.vertices),
        "ears_verts": len(ears_obj.data.vertices) if ears_obj else 0,
        "render_hero": out_hero if render_hero else None,
        "render_8panel": out_8p if render_8panel else None,
    }
    with open(os.path.join(REPO, "_avatar_lookdev/pixar_sculpt_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    return report


if __name__ == "__main__":
    run_all()
