"""Fit all 20 skinned body garments from superhero_male.glb to superhero_female.glb
using a continuous C-infinity 3D RBF deformation field + welded multi-primitive clearance.
"""
import math
import os
import sys
import numpy as np
from PIL import Image, ImageDraw

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
HERO_RIG_DIR = os.path.join(REPO, "_avatar_lookdev/hero_rig")
AVATAR_DIR = os.path.join(REPO, "artifacts/mobile/assets/avatar")
AUDIT_DIR = os.path.join(REPO, "_avatar_lookdev/audit_after")

if HERO_RIG_DIR not in sys.path:
    sys.path.insert(0, HERO_RIG_DIR)
import gltfio

FEM_ARM_SHIFT = 0.055

ARM_LEFT_BONES = {
    "LeftArm", "LeftForeArm", "LeftForeArmRoll", "LeftHand",
    "LeftHandThumb1", "LeftHandThumb2", "LeftHandThumb3",
    "LeftHandIndex1", "LeftHandIndex2", "LeftHandIndex3",
    "LeftHandMiddle1", "LeftHandMiddle2", "LeftHandMiddle3",
    "LeftHandRing1", "LeftHandRing2", "LeftHandRing3",
    "LeftHandPinky1", "LeftHandPinky2", "LeftHandPinky3",
}
ARM_RIGHT_BONES = {b.replace("Left", "Right") for b in ARM_LEFT_BONES}

TORSO_REGIONS = {"Body_neck", "Body_shoulders", "Body_chest", "Body_abdomen", "Body_waist", "Body_hips", "Bra", "Underwear"}
ARM_REGIONS = {"Body_upperArms", "Body_elbows", "Body_forearms", "Body_hands"}
LEG_REGIONS = {"Body_thighs", "Body_knees", "Body_shins", "Body_ankles", "Body_feet"}
ALL_BODY_REGIONS = TORSO_REGIONS | ARM_REGIONS | LEG_REGIONS

SKINNED_GARMENTS = [
    "outerwear_bomber", "outerwear_bomber_open",
    "outerwear_puffer", "outerwear_puffer_open",
    "outerwear_varsity", "outerwear_varsity_open",
    "top_tee", "top_longsleeve", "top_jersey", "top_sweater", "top_sweatshirt", "top_hoodie",
    "bottom_pants", "bottom_joggers", "bottom_shorts", "bottom_sweatpants",
    "shoes_sneaker", "shoes_hightop", "shoes_boots", "shoes_slides",
]


def collect_regions(glb_obj, allowed_names):
    pts_list, nrm_list = [], []
    for node in glb_obj.json["nodes"]:
        name = node.get("name", "")
        if "mesh" not in node or name not in allowed_names:
            continue
        mesh = glb_obj.json["meshes"][node["mesh"]]
        for prim in mesh["primitives"]:
            p = glb_obj.acc(prim["attributes"]["POSITION"])
            n = glb_obj.acc(prim["attributes"]["NORMAL"]) if "NORMAL" in prim["attributes"] else np.zeros_like(p)
            pts_list.append(p)
            nrm_list.append(n)
    pts = np.vstack(pts_list)
    nrm = np.vstack(nrm_list)
    lens = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = np.where(lens > 1e-8, nrm / np.maximum(lens, 1e-8), np.array([0.0, 0.0, 1.0]))
    return pts, nrm


def sample_ring_landmarks(m_pts, f_pts, ys, n_angles, side=0, center_x_fixed=False, waist_relax=0.0):
    """Build matched (male, female) surface landmarks across horizontal rings."""
    src, dst = [], []
    angles = np.linspace(-np.pi, np.pi, n_angles, endpoint=False)
    da = 2.0 * np.pi / n_angles
    dy = (ys[-1] - ys[0]) / max(len(ys) - 1, 1)

    for y in ys:
        mb = np.abs(m_pts[:, 1] - y) <= dy * 0.9
        fb = np.abs(f_pts[:, 1] - y) <= dy * 0.9
        if side != 0:
            mb &= (m_pts[:, 0] * side > 0.003)
            fb &= (f_pts[:, 0] * side > 0.003)
        mp, fp = m_pts[mb], f_pts[fb]
        if len(mp) < 10 or len(fp) < 10:
            continue
        mcx = 0.0 if center_x_fixed else float(np.median(mp[:, 0]))
        mcz = float(np.median(mp[:, 2]))
        fcx = 0.0 if center_x_fixed else float(np.median(fp[:, 0]))
        fcz = float(np.median(fp[:, 2]))

        m_dx, m_dz = mp[:, 0] - mcx, mp[:, 2] - mcz
        f_dx, f_dz = fp[:, 0] - fcx, fp[:, 2] - fcz
        m_ang, m_rad = np.arctan2(m_dz, m_dx), np.hypot(m_dx, m_dz)
        f_ang, f_rad = np.arctan2(f_dz, f_dx), np.hypot(f_dx, f_dz)

        for a in angles:
            mm = np.abs((m_ang - a + np.pi) % (2 * np.pi) - np.pi) <= da * 0.9
            fm = np.abs((f_ang - a + np.pi) % (2 * np.pi) - np.pi) <= da * 0.9
            if not (np.any(mm) and np.any(fm)):
                continue
            rm = float(np.percentile(m_rad[mm], 90))
            rf = float(np.percentile(f_rad[fm], 92))
            if waist_relax > 0.0 and 1.00 <= y <= 1.24:
                # Jackets hang slightly straighter across the waist rather than vacuum-cinching
                w = math.sin(math.pi * (y - 1.00) / 0.24)
                rf = rf + (max(rm * 0.92, rf) - rf) * waist_relax * w
            ca, sa = math.cos(a), math.sin(a)
            src.append([mcx + ca * rm, y, mcz + sa * rm])
            dst.append([fcx + ca * rf, y, fcz + sa * rf])
    return np.array(src, dtype=np.float64), np.array(dst, dtype=np.float64)


class SmoothRBF:
    """Non-oscillatory C-infinity Gaussian kernel field (convex combination of anatomical deltas)."""
    def __init__(self, src, dst, eps=0.06, reg=0.0):
        self.centers = src.copy()
        self.deltas = (dst - src).copy()
        self.inv_2s2 = 1.0 / (2.0 * eps * eps)

    def __call__(self, pts):
        out = np.empty_like(pts, dtype=np.float64)
        chunk = 1024
        for i in range(0, len(pts), chunk):
            p = pts[i:i + chunk]
            diff = p[:, None, :] - self.centers[None, :, :]
            d2 = np.sum(diff * diff, axis=2)
            logits = -d2 * self.inv_2s2
            logits -= np.max(logits, axis=1, keepdims=True)
            w = np.exp(logits)
            w /= np.sum(w, axis=1, keepdims=True)
            out[i:i + chunk] = p + (w @ self.deltas)
        return out


def build_field(male_glb, fem_glb, is_outer=False):
    m_torso, _ = collect_regions(male_glb, TORSO_REGIONS - {"Bra", "Underwear"})
    f_torso, _ = collect_regions(fem_glb, TORSO_REGIONS)
    m_arms, _ = collect_regions(male_glb, ARM_REGIONS)
    f_arms, _ = collect_regions(fem_glb, ARM_REGIONS)
    m_legs, _ = collect_regions(male_glb, LEG_REGIONS)
    f_legs, _ = collect_regions(fem_glb, LEG_REGIONS)

    src_list, dst_list = [], []

    # Torso & hips (y = 0.86 to 1.48)
    s, d = sample_ring_landmarks(
        m_torso, f_torso, np.linspace(0.86, 1.48, 16), n_angles=12,
        side=0, center_x_fixed=True, waist_relax=(0.45 if is_outer else 0.08)
    )
    src_list.append(s); dst_list.append(d)

    # Neck collar anchor (y = 1.51 to 1.60)
    s, d = sample_ring_landmarks(
        m_torso, f_torso, np.linspace(1.51, 1.59, 4), n_angles=8,
        side=0, center_x_fixed=True
    )
    if len(s):
        src_list.append(s); dst_list.append(d)

    # Left & Right arms (y = 0.88 to 1.42)
    for side in (1, -1):
        s, d = sample_ring_landmarks(
            m_arms, f_arms, np.linspace(0.88, 1.42, 12), n_angles=6,
            side=side, center_x_fixed=False
        )
        if len(s):
            src_list.append(s); dst_list.append(d)

    # Left & Right legs (y = 0.08 to 0.82)
    for side in (1, -1):
        s, d = sample_ring_landmarks(
            m_legs, f_legs, np.linspace(0.08, 0.82, 14), n_angles=8,
            side=side, center_x_fixed=False
        )
        if len(s):
            src_list.append(s); dst_list.append(d)

    src = np.vstack(src_list)
    dst = np.vstack(dst_list)
    return SmoothRBF(src, dst, eps=(0.072 if is_outer else 0.055))


def recompute_normals(pos, indices):
    tris = indices.reshape(-1, 3)
    v0, v1, v2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(pos, dtype=np.float64)
    np.add.at(vn, tris[:, 0], fn)
    np.add.at(vn, tris[:, 1], fn)
    np.add.at(vn, tris[:, 2], fn)
    lens = np.linalg.norm(vn, axis=1, keepdims=True)
    vn = np.where(lens > 1e-10, vn / np.maximum(lens, 1e-10), np.array([0.0, 1.0, 0.0]))
    return vn.astype(np.float32)


def welded_clearance(prim_positions, prim_indices, coll_pts, coll_nrm, min_clear, is_shoe=False):
    """Apply clearance push across ALL primitives simultaneously using welded 3D positions
    so multi-primitive seams (zippers, sleeves, cuffs, baffles) NEVER separate!
    """
    # Map every original vertex to a welded group ID by rounded position
    key_to_gid = {}
    vert_gids = []
    group_pos = []
    for pos in prim_positions:
        gids = np.empty(len(pos), dtype=np.int64)
        for i, p in enumerate(pos):
            k = (round(float(p[0]), 4), round(float(p[1]), 4), round(float(p[2]), 4))
            gid = key_to_gid.get(k)
            if gid is None:
                gid = len(group_pos)
                key_to_gid[k] = gid
                group_pos.append(p.copy())
            gids[i] = gid
        vert_gids.append(gids)

    U = np.array(group_pos, dtype=np.float64)
    U_orig = U.copy()
    n_u = len(U)

    # Build welded adjacency across ALL primitives
    adj = [set() for _ in range(n_u)]
    for gids, idx in zip(vert_gids, prim_indices):
        tris = idx.reshape(-1, 3)
        ga, gb, gc = gids[tris[:, 0]], gids[tris[:, 1]], gids[tris[:, 2]]
        for a, b, c in zip(ga, gb, gc):
            if a != b:
                adj[a].add(b); adj[b].add(a)
            if b != c:
                adj[b].add(c); adj[c].add(b)
            if c != a:
                adj[c].add(a); adj[a].add(c)
    adj_list = [list(s) for s in adj]

    # Vectorized nearest-neighbor clearance in chunks
    def push_out(pts):
        pushed = pts.copy()
        push_mask = np.zeros(len(pts), dtype=bool)
        chunk = 256
        for i in range(0, len(pts), chunk):
            q = pts[i:i + chunk]
            # (chunk, M) squared distances
            d2 = np.sum((q[:, None, :] - coll_pts[None, :, :]) ** 2, axis=2)
            nn = np.argmin(d2, axis=1)
            dist = np.sqrt(d2[np.arange(len(q)), nn])
            nearest = coll_pts[nn]
            nrm = coll_nrm[nn]
            signed = np.sum((q - nearest) * nrm, axis=1)
            need = (dist < min_clear + 0.03) & (signed < min_clear)
            if is_shoe:
                need &= (q[:, 1] >= 0.015)
            if np.any(need):
                delta = (min_clear - signed[need])[:, None] * nrm[need]
                pushed[i:i + chunk][need] += delta
                push_mask[i:i + chunk][need] = True
        return pushed, int(np.sum(push_mask))

    # 2 smooth passes + 1 final strict clamp, all on welded U
    for p_idx in range(3):
        U, cnt = push_out(U)
        if cnt == 0:
            break
        if p_idx < 2 and not is_shoe:
            # Diffuse the push-out delta smoothly across welded neighbors
            delta = U - U_orig
            for _ in range(4):
                nd = delta.copy()
                for gi in range(n_u):
                    nbs = adj_list[gi]
                    if nbs:
                        nd[gi] = 0.6 * delta[gi] + 0.4 * np.mean(delta[nbs], axis=0)
                delta = nd
            U = U_orig + delta

    # Unpack welded positions back to each primitive
    out_positions = []
    for gids in vert_gids:
        out_positions.append(U[gids].copy())
    return out_positions


def fit_all():
    male_glb = gltfio.GLB(os.path.join(AVATAR_DIR, "superhero_male.glb"))
    fem_glb = gltfio.GLB(os.path.join(AVATAR_DIR, "superhero_female.glb"))

    male_world = male_glb.world()
    J_hero = {
        male_glb.json["nodes"][i].get("name", f"node_{i}"): male_world[i][:3, 3].copy()
        for i in range(len(male_glb.json["nodes"]))
    }

    fem_all_pts, fem_all_nrm = collect_regions(fem_glb, ALL_BODY_REGIONS)

    print("Building C-infinity 3D RBF deformation fields...")
    rbf_std = build_field(male_glb, fem_glb, is_outer=False)
    rbf_outer = build_field(male_glb, fem_glb, is_outer=True)

    # Fit standard garments first, then build an inner-top collision envelope for jackets
    # so jackets also clear top_tee_fem cleanly!
    tee_pts = None

    order = [g for g in SKINNED_GARMENTS if not g.startswith("outerwear_")] + [
        g for g in SKINNED_GARMENTS if g.startswith("outerwear_")
    ]

    for name in order:
        src_path = os.path.join(AVATAR_DIR, f"{name}.glb")
        dst_path = os.path.join(AVATAR_DIR, f"{name}_fem.glb")
        g = gltfio.GLB(src_path)

        is_outer = name.startswith("outerwear_")
        is_shoe = name.startswith("shoes_")
        is_bottom = name.startswith("bottom_")

        if is_outer:
            min_clear = 0.022
        elif is_bottom:
            min_clear = 0.010
        elif is_shoe:
            min_clear = 0.007
        else:
            min_clear = 0.011

        # Update arm/hand/finger IBMs to match superhero_female.glb
        for skin in g.json.get("skins", []):
            jnames = [g.json["nodes"][j].get("name", "") for j in skin["joints"]]
            if "inverseBindMatrices" in skin:
                ibms = g.acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).copy()
                for ji, bname in enumerate(jnames):
                    if bname in J_hero:
                        shift = -FEM_ARM_SHIFT if bname in ARM_LEFT_BONES else (
                            FEM_ARM_SHIFT if bname in ARM_RIGHT_BONES else 0.0
                        )
                        if shift != 0.0:
                            target_j = J_hero[bname] + np.array([shift, 0.0, 0.0])
                            ibms[ji, 3, 0] = -target_j[0]
                            ibms[ji, 3, 1] = -target_j[1]
                            ibms[ji, 3, 2] = -target_j[2]
                skin["inverseBindMatrices"] = g.add_acc(ibms.reshape(-1, 16).astype(np.float32), "MAT4", ct=5126)

        # Collect all primitives across the garment so welded clearance locks every seam
        prim_refs = []
        prim_positions = []
        prim_indices = []

        rbf = rbf_outer if is_outer else rbf_std
        for node in g.json["nodes"]:
            if "mesh" not in node:
                continue
            mesh = g.json["meshes"][node["mesh"]]
            for prim in mesh["primitives"]:
                pos = g.acc(prim["attributes"]["POSITION"])
                idx = g.acc(prim["indices"], raw=True).reshape(-1)
                if is_shoe:
                    fitted = pos.copy()
                    fitted[:, 0] *= 0.94
                    fitted[:, 2] *= 0.96
                else:
                    fitted = rbf(pos)
                prim_refs.append(prim)
                prim_positions.append(fitted)
                prim_indices.append(idx)

        out_positions = welded_clearance(
            prim_positions, prim_indices, fem_all_pts, fem_all_nrm, min_clear=min_clear, is_shoe=is_shoe
        )
        # Dedicated second welded pass for jackets over top_tee_fem (using outward radial normals so hems never poke through)
        if is_outer and tee_pts is not None:
            tp = tee_pts[0]
            # Radial outward unit vector from torso spine (0, y, 0) ensures open hem edges push cleanly outward
            rad_n = np.column_stack([tp[:, 0], np.zeros(len(tp)), tp[:, 2]])
            rl = np.linalg.norm(rad_n, axis=1, keepdims=True)
            rad_n = np.where(rl > 1e-6, rad_n / np.maximum(rl, 1e-6), tee_pts[1])
            blend_n = tee_pts[1] * 0.5 + rad_n * 0.5
            bl = np.linalg.norm(blend_n, axis=1, keepdims=True)
            blend_n = blend_n / np.maximum(bl, 1e-8)
            out_positions = welded_clearance(
                out_positions, prim_indices, tp, blend_n, min_clear=0.018, is_shoe=False
            )

        for prim, fitted, idx in zip(prim_refs, out_positions, prim_indices):
            prim["attributes"]["POSITION"] = g.add_acc(
                fitted.astype(np.float32), "VEC3", ct=5126, target=34962, minmax=True
            )
            if "NORMAL" in prim["attributes"]:
                new_nrm = recompute_normals(fitted, idx)
                prim["attributes"]["NORMAL"] = g.add_acc(new_nrm, "VEC3", ct=5126, target=34962)

        if name == "top_tee":
            n0 = recompute_normals(out_positions[0], prim_indices[0]).astype(np.float64)
            tee_pts = (out_positions[0].copy(), n0)

        g.save(dst_path)
        print(f"  fitted {name}_fem.glb")


def render_audit_sheets():
    os.makedirs(AUDIT_DIR, exist_ok=True)
    fem_glb = gltfio.GLB(os.path.join(AVATAR_DIR, "superhero_female.glb"))

    def load_tris(glb_obj, filter_fn=None, palette_override=None):
        all_v, all_f, all_c = [], [], []
        offset = 0
        for node in glb_obj.json["nodes"]:
            if "mesh" not in node:
                continue
            name = node.get("name", "")
            if filter_fn and not filter_fn(name):
                continue
            mesh = glb_obj.json["meshes"][node["mesh"]]
            for pi, prim in enumerate(mesh["primitives"]):
                v = glb_obj.acc(prim["attributes"]["POSITION"])
                idx = glb_obj.acc(prim["indices"], raw=True).reshape(-1, 3) + offset
                if palette_override is not None:
                    col = palette_override
                elif name in ("Bra", "Underwear"):
                    col = np.array([0.22, 0.22, 0.28])
                elif name.startswith("Body_") or name.startswith("Head_"):
                    col = np.array([0.85, 0.67, 0.54])
                else:
                    palette = [
                        np.array([0.25, 0.55, 0.92]),
                        np.array([0.16, 0.34, 0.62]),
                        np.array([0.85, 0.85, 0.88]),
                        np.array([0.92, 0.72, 0.25]),
                    ]
                    col = palette[pi % len(palette)]
                all_v.append(v); all_f.append(idx); all_c.append(np.tile(col, (len(idx), 1)))
                offset += len(v)
        return np.vstack(all_v), np.vstack(all_f), np.vstack(all_c)

    body_v, body_f, body_c = load_tris(fem_glb, lambda n: n.startswith("Body_") or n in ("Head_oval", "Bra", "Underwear"))
    tee_glb = gltfio.GLB(os.path.join(AVATAR_DIR, "top_tee_fem.glb"))
    tee_v, tee_f, tee_c = load_tris(tee_glb, palette_override=np.array([0.92, 0.92, 0.95]))

    def render_view(verts, faces, fcols, w=320, h=420, yaw=0.25, target=(0.0, 1.0, 0.0), fov_h=1.2):
        cy, sy = math.cos(yaw), math.sin(yaw)
        R = np.array([[cy, 0, -sy], [0, 1, 0], [sy, 0, cy]], dtype=np.float64)
        V = (verts - np.array(target)) @ R.T
        cam_z = 3.2
        zc = cam_z - V[:, 2]
        scale = (h / fov_h) * (cam_z / np.maximum(zc, 0.1))
        px = (w * 0.5) + V[:, 0] * scale
        py = (h * 0.5) - V[:, 1] * scale
        pz = zc

        v0, v1, v2 = V[faces[:, 0]], V[faces[:, 1]], V[faces[:, 2]]
        fn = np.cross(v1 - v0, v2 - v0)
        fl = np.linalg.norm(fn, axis=1, keepdims=True)
        fn = fn / np.maximum(fl, 1e-10)
        vis = fn[:, 2] > -0.05
        light = np.array([0.3, 0.5, 0.82])
        light /= np.linalg.norm(light)
        ndotl = np.clip(np.abs(fn @ light), 0.0, 1.0)
        shade = 0.28 + 0.72 * ndotl
        tcol = np.clip(fcols * shade[:, None] * 255.0, 0, 255).astype(np.uint8)

        img = np.full((h, w, 3), 38, dtype=np.uint8)
        zbuf = np.full((h, w), 1e9, dtype=np.float32)

        p0x, p0y, p0z = px[faces[:, 0]], py[faces[:, 0]], pz[faces[:, 0]]
        p1x, p1y, p1z = px[faces[:, 1]], py[faces[:, 1]], pz[faces[:, 1]]
        p2x, p2y, p2z = px[faces[:, 2]], py[faces[:, 2]], pz[faces[:, 2]]

        for ti in np.where(vis)[0]:
            x0, y0, z0 = p0x[ti], p0y[ti], p0z[ti]
            x1, y1, z1 = p1x[ti], p1y[ti], p1z[ti]
            x2, y2, z2 = p2x[ti], p2y[ti], p2z[ti]
            minx = max(0, int(math.floor(min(x0, x1, x2))))
            maxx = min(w - 1, int(math.ceil(max(x0, x1, x2))))
            miny = max(0, int(math.floor(min(y0, y1, y2))))
            maxy = min(h - 1, int(math.ceil(max(y0, y1, y2))))
            if minx > maxx or miny > maxy:
                continue
            area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
            if abs(area) < 1e-5:
                continue
            xs = np.arange(minx, maxx + 1, dtype=np.float64)[None, :] + 0.5
            ys = np.arange(miny, maxy + 1, dtype=np.float64)[:, None] + 0.5
            w0 = ((x1 - xs) * (y2 - ys) - (y1 - ys) * (x2 - xs)) / area
            w1 = ((x2 - xs) * (y0 - ys) - (y2 - ys) * (x0 - xs)) / area
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
            if not np.any(inside):
                continue
            z_interp = (w0 * z0 + w1 * z1 + w2 * z2).astype(np.float32)
            sub_z = zbuf[miny:maxy+1, minx:maxx+1]
            upd = inside & (z_interp < sub_z)
            if np.any(upd):
                sub_z[upd] = z_interp[upd]
                img[miny:maxy+1, minx:maxx+1][upd] = tcol[ti]
        return Image.fromarray(img)

    tiles = {}
    for name in SKINNED_GARMENTS:
        gf = gltfio.GLB(os.path.join(AVATAR_DIR, f"{name}_fem.glb"))
        gv, gf_idx, gc = load_tris(gf)
        # Render jackets layered OVER top_tee_fem to verify zero tee-through-jacket clipping!
        if name.startswith("outerwear_"):
            V = np.vstack([body_v, tee_v, gv])
            F = np.vstack([body_f, tee_f + len(body_v), gf_idx + len(body_v) + len(tee_v)])
            C = np.vstack([body_c, tee_c, gc])
        else:
            V = np.vstack([body_v, gv])
            F = np.vstack([body_f, gf_idx + len(body_v)])
            C = np.vstack([body_c, gc])

        if name.startswith("shoes_"):
            tgt, fov = (0.0, 0.14, 0.0), 0.55
        elif name.startswith("bottom_"):
            tgt, fov = (0.0, 0.58, 0.0), 1.15
        else:
            tgt, fov = (0.0, 1.22, 0.0), 0.92

        im = render_view(V, F, C, w=320, h=420, yaw=0.25, target=tgt, fov_h=fov)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 320, 24], fill=(15, 15, 20))
        d.text((8, 6), f"{name}_fem", fill=(255, 255, 255))
        tiles[name] = im

    def save_sheet(names, out_path, cols=4):
        rows = (len(names) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * 320, rows * 420), (20, 20, 24))
        for i, n in enumerate(names):
            sheet.paste(tiles[n], ((i % cols) * 320, (i // cols) * 420))
        sheet.save(out_path)

    save_sheet(SKINNED_GARMENTS[:12], os.path.join(AUDIT_DIR, "sheet_1_jackets_tops.png"), cols=4)
    save_sheet(SKINNED_GARMENTS[12:], os.path.join(AUDIT_DIR, "sheet_2_bottoms_shoes.png"), cols=4)
    print("Saved post-fix audit sheets to", AUDIT_DIR)


if __name__ == "__main__":
    fit_all()
    render_audit_sheets()
