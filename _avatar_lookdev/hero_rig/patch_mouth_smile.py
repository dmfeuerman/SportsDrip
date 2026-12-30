"""Patch superhero_male.glb with teeth_and_tongue.glb, mouth cavity, and genuine Duchenne smile morphs."""
import json
import math
import os
import shutil
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from gltfio import GLB, skinned_rest

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
GLB_PATH = os.path.join(ROOT, "artifacts", "mobile", "assets", "avatar", "superhero_male.glb")
BACKUP_PATH = os.path.join(HERE, "out", "superhero_male_before_mouth_smile.glb")
JSON_PATH = os.path.join(HERE, "out", "mouth_smile_from_blender.json")
TEETH_GLB_PATH = os.path.join(ROOT, "teeth_and_tongue.glb")


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ensure_material(g: GLB, name: str, mat_def: dict) -> int:
    mats = g.json.setdefault("materials", [])
    for i, m in enumerate(mats):
        if m.get("name") == name:
            mats[i] = mat_def
            return i
    mats.append(mat_def)
    return len(mats) - 1


def import_teeth_material(dst: GLB, src: GLB) -> int:
    """Copy the embedded texture image & Display_D material from teeth_and_tongue.glb into dst."""
    src_img = src.json["images"][0]
    src_bv = src.json["bufferViews"][src_img["bufferView"]]
    start = src_bv.get("byteOffset", 0)
    img_bytes = bytes(src.bin[start:start + src_bv["byteLength"]])

    bv_i = dst.add_view(img_bytes)
    images = dst.json.setdefault("images", [])
    img_i = len(images)
    images.append({"bufferView": bv_i, "mimeType": src_img["mimeType"], "name": "teeth_and_tongue_albedo"})

    samplers = dst.json.setdefault("samplers", [])
    if not samplers:
        samplers.append({"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497})
    samp_i = 0

    textures = dst.json.setdefault("textures", [])
    tex_i = len(textures)
    textures.append({"sampler": samp_i, "source": img_i})

    mat_def = {
        "name": "teeth_and_tongue",
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": tex_i},
            "metallicFactor": 0.0,
            "roughnessFactor": 0.30,
        },
    }
    return ensure_material(dst, "teeth_and_tongue", mat_def)


def rot_x_about_pivot(pts: np.ndarray, pivot: np.ndarray, angle_rad: float) -> np.ndarray:
    """Rotate points around +X axis passing through pivot (positive angle drops +Z downward)."""
    c, s = math.cos(angle_rad), math.sin(angle_rad)
    rel = pts - pivot
    out = rel.copy()
    out[:, 1] = rel[:, 1] * c - rel[:, 2] * s
    out[:, 2] = rel[:, 1] * s + rel[:, 2] * c
    return out + pivot


def add_or_replace_skinned_mesh(g: GLB, mesh_name: str, prim_specs: list, head_ji: int, avatar_ni: int, skin_i: int):
    prims = []
    for spec in prim_specs:
        P = np.asarray(spec["P"], dtype=np.float32)
        N = np.asarray(spec["N"], dtype=np.float32)
        nlen = np.linalg.norm(N, axis=1, keepdims=True)
        N = np.where(nlen > 1e-8, N / np.maximum(nlen, 1e-8), np.array([0.0, 0.0, 1.0], dtype=np.float32)).astype(np.float32)
        J_delta = np.asarray(spec["J_DELTA"], dtype=np.float32)
        I = np.asarray(spec["I"], dtype=np.uint16)

        n_verts = P.shape[0]
        joints = np.zeros((n_verts, 4), dtype=np.uint8)
        joints[:, 0] = head_ji
        weights = np.zeros((n_verts, 4), dtype=np.float32)
        weights[:, 0] = 1.0

        pos_acc = g.add_acc(P, "VEC3", 5126, target=34962, minmax=True)
        norm_acc = g.add_acc(N, "VEC3", 5126, target=34962)
        j_acc = g.add_acc(joints, "VEC4", 5121, target=34962)
        w_acc = g.add_acc(weights, "VEC4", 5126, target=34962)
        idx_acc = g.add_acc(I, "SCALAR", 5123, target=34963)
        jaw_acc = g.add_acc(J_delta, "VEC3", 5126, minmax=True)

        attrs = {
            "POSITION": pos_acc,
            "NORMAL": norm_acc,
            "JOINTS_0": j_acc,
            "WEIGHTS_0": w_acc,
        }
        if "UV" in spec and spec["UV"] is not None:
            UV = np.asarray(spec["UV"], dtype=np.float32)
            attrs["TEXCOORD_0"] = g.add_acc(UV, "VEC2", 5126, target=34962)

        prims.append({
            "attributes": attrs,
            "indices": idx_acc,
            "material": spec["mat_index"],
            "targets": [{"POSITION": jaw_acc}],
        })

    mesh_def = {
        "name": mesh_name,
        "primitives": prims,
        "weights": [0.0],
        "extras": {"targetNames": ["jawOpen"]},
    }

    existing_ni = g.node_index(mesh_name)
    if existing_ni is not None and "mesh" in g.json["nodes"][existing_ni]:
        mi = g.json["nodes"][existing_ni]["mesh"]
        g.json["meshes"][mi] = mesh_def
        g.json["nodes"][existing_ni]["skin"] = skin_i
        return existing_ni

    g.json["meshes"].append(mesh_def)
    mi = len(g.json["meshes"]) - 1
    g.json["nodes"].append({"name": mesh_name, "mesh": mi, "skin": skin_i})
    ni = len(g.json["nodes"]) - 1
    avatar_children = g.json["nodes"][avatar_ni].setdefault("children", [])
    if ni not in avatar_children:
        avatar_children.append(ni)
    return ni


def sculpt_duchenne_smile(P_world: np.ndarray, base_delta: np.ndarray, side: float) -> np.ndarray:
    """Refine a side's smile morph into a genuine Duchenne smile:
    1) Calm the upper-lip center so it never snarls/bares teeth.
    2) Pull mouth corners strongly UP and OUT into a warm smile arc.
    3) Lift the cheeks (+Y/+Z) and gently raise the lower eye rim.
    """
    x = P_world[:, 0]
    y = P_world[:, 1]
    z = P_world[:, 2]
    ax = np.abs(x)

    delta = base_delta.copy()

    # 1. Prevent upper-lip center from lifting into a snarl (keep center calm & horizontal)
    upper_center = (
        (1.0 - smoothstep(0.004, 0.022, ax))
        * smoothstep(1.592, 1.596, y)
        * (1.0 - smoothstep(1.608, 1.616, y))
        * smoothstep(0.095, 0.112, z)
    )
    delta[:, 1] *= (1.0 - 0.78 * upper_center)

    # 2. Extra upward & outward pull at the mouth corner (warm natural U-curve, never over-stretched)
    cx_c, cy_c, cz_c = side * 0.028, 1.5945, 0.104
    gc = np.exp(-0.5 * (((x - cx_c) / 0.013) ** 2 + ((y - cy_c) / 0.011) ** 2 + ((z - cz_c) / 0.020) ** 2))
    side_c = smoothstep(0.006, 0.020, side * x)
    w_corner = gc * side_c
    delta[:, 0] += side * 0.0024 * w_corner   # gentle wider corner pull
    delta[:, 1] += 0.0026 * w_corner          # natural upward corner lift
    delta[:, 2] -= 0.0018 * w_corner          # wrap corner slightly back along cheek

    # 3. Cheek lift (zygomaticus major bunching the apple of the cheek upward & forward)
    cx_k, cy_k, cz_k = side * 0.043, 1.628, 0.094
    gk = np.exp(-0.5 * (((x - cx_k) / 0.024) ** 2 + ((y - cy_k) / 0.019) ** 2 + ((z - cz_k) / 0.032) ** 2))
    side_k = smoothstep(0.010, 0.024, side * x)
    eye_cap = 1.0 - smoothstep(1.648, 1.662, y)
    front_k = smoothstep(0.052, 0.078, z)
    w_cheek = gk * side_k * eye_cap * front_k
    delta[:, 0] += side * 0.0014 * w_cheek
    delta[:, 1] += 0.0052 * w_cheek
    delta[:, 2] += 0.0028 * w_cheek

    # 4. Gentle lower-eyelid / under-eye smile squint (Duchenne eye crinkle)
    cx_e, cy_e, cz_e = side * 0.034, 1.653, 0.102
    ge = np.exp(-0.5 * (((x - cx_e) / 0.018) ** 2 + ((y - cy_e) / 0.006) ** 2 + ((z - cz_e) / 0.018) ** 2))
    w_eye = ge * smoothstep(0.012, 0.022, side * x) * (1.0 - smoothstep(1.658, 1.665, y))
    delta[:, 1] += 0.0020 * w_eye
    delta[:, 2] += 0.0008 * w_eye

    return delta


def refine_jaw_open(P_world: np.ndarray, base_jaw: np.ndarray) -> np.ndarray:
    """Ensure jawOpen drops the lower lip & chin cleanly so both top & bottom teeth show,
    without pulling the upper lip upward."""
    x = P_world[:, 0]
    y = P_world[:, 1]
    z = P_world[:, 2]
    ax = np.abs(x)

    jaw = base_jaw.copy()
    # Keep upper lip quiet during jawOpen (prevent snarl)
    upper_mask = smoothstep(1.594, 1.598, y) * (1.0 - smoothstep(1.610, 1.620, y)) * smoothstep(0.095, 0.112, z)
    jaw[:, 1] = np.where(jaw[:, 1] > 0, jaw[:, 1] * (1.0 - 0.70 * upper_mask), jaw[:, 1])

    # Slightly deeper, clean lower-lip drop in the center so bottom teeth are clearly visible
    lower_lip = (
        (1.0 - smoothstep(0.012, 0.030, ax))
        * smoothstep(1.576, 1.584, y)
        * (1.0 - smoothstep(1.592, 1.596, y))
        * smoothstep(0.095, 0.112, z)
    )
    jaw[:, 1] -= 0.0045 * lower_lip
    return jaw


def add_smile_targets_to_mesh(g: GLB, node_name: str, delta_fn):
    """Append mouthSmileLeft and mouthSmileRight morph targets to an existing mesh node."""
    ni = g.node_index(node_name)
    if ni is None:
        return
    node = g.json["nodes"][ni]
    mesh = g.json["meshes"][node["mesh"]]
    extras = mesh.setdefault("extras", {})
    target_names = list(extras.get("targetNames", []))
    weights = list(mesh.get("weights", [0.0] * len(target_names)))

    for prim in mesh["primitives"]:
        P = g.acc(prim["attributes"]["POSITION"])
        targets = prim.setdefault("targets", [])
        for mname, side in (("mouthSmileLeft", +1.0), ("mouthSmileRight", -1.0)):
            d = delta_fn(P, side).astype(np.float32)
            acc_i = g.add_acc(d, "VEC3", 5126, minmax=True)
            if mname in target_names:
                targets[target_names.index(mname)] = {"POSITION": acc_i}
            else:
                targets.append({"POSITION": acc_i})

    for mname in ("mouthSmileLeft", "mouthSmileRight"):
        if mname not in target_names:
            target_names.append(mname)
            weights.append(0.0)
    extras["targetNames"] = target_names
    mesh["weights"] = weights


def build_teeth_and_tongue_prims(src: GLB, mat_index: int) -> list:
    """Extract Top Row, Bottom Row, and Tongue from teeth_and_tongue.glb and fit into Head_oval mouth
    so BOTH upper and lower teeth are clearly visible when smiling."""
    world = src.world()
    parts = []
    for ni, n in enumerate(src.json["nodes"]):
        if "mesh" not in n:
            continue
        m = src.json["meshes"][n["mesh"]]
        M = world[ni]
        R = M[:3, :3]
        R_n = np.linalg.inv(R).T
        p = m["primitives"][0]
        P = (src.acc(p["attributes"]["POSITION"]) @ R.T) + M[:3, 3]
        N = src.acc(p["attributes"]["NORMAL"]) @ R_n.T
        UV = src.acc(p["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in p["attributes"] else None
        I = src.acc(p["indices"], raw=True).reshape(-1)
        parts.append((n.get("name", ""), P, N, UV, I))

    top_P = [P for name, P, *_ in parts if "Top" in name][0]
    bot_P = [P for name, P, *_ in parts if "Bottom" in name][0]

    src_width = float(top_P[:, 0].max() - top_P[:, 0].min())
    src_y_bite = 0.5 * (float(top_P[:, 1].min()) + float(bot_P[:, 1].max()))
    src_z_front = float(top_P[:, 2].max())
    src_x_center = 0.5 * (float(top_P[:, 0].min()) + float(top_P[:, 0].max()))

    # Fit cleanly inside Head_oval mouth cavity:
    # Bite seam at y=1.5945, upper incisors front at z=0.1112 (safely inside closed lips).
    scale = 0.0475 / src_width
    dst_anchor = np.array([0.0, 1.5945, 0.1112], dtype=np.float64)
    src_anchor = np.array([src_x_center, src_y_bite, src_z_front], dtype=np.float64)

    jaw_pivot = np.array([0.0, 1.622, 0.032], dtype=np.float64)

    prim_specs = []
    for name, P, N, UV, I in parts:
        P_fit = (P - src_anchor) * scale + dst_anchor
        if "Top" in name:
            # Slight lift (+0.8 mm) so upper teeth frame cleanly under upper lip
            P_fit[:, 1] += 0.0008
            J_delta = np.zeros_like(P_fit)
        elif "Bottom" in name:
            # Bring lower arch forward (+4.8 mm) to reduce overbite and keep bottom teeth clearly visible,
            # and rotate downward gently (5.0 deg) on jawOpen so bottom teeth stay in the smile window.
            P_fit[:, 2] += 0.0048
            P_fit[:, 1] -= 0.0005
            P_open = rot_x_about_pivot(P_fit, jaw_pivot, math.radians(5.0))
            J_delta = P_open - P_fit
        else:
            P_fit[:, 2] += 0.0020
            P_open = rot_x_about_pivot(P_fit, jaw_pivot, math.radians(4.5))
            J_delta = P_open - P_fit

        print(f"  {name}: verts={len(P_fit)}, tris={len(I)//3}, bbox min={P_fit.min(0).round(4)} max={P_fit.max(0).round(4)}")
        prim_specs.append({
            "P": P_fit,
            "N": N,
            "UV": UV,
            "J_DELTA": J_delta,
            "I": I,
            "mat_index": mat_index,
        })
    return prim_specs


def main():
    if not os.path.exists(BACKUP_PATH):
        os.makedirs(os.path.dirname(BACKUP_PATH), exist_ok=True)
        shutil.copy2(GLB_PATH, BACKUP_PATH)
        print(f"Backed up original GLB to {BACKUP_PATH}")

    g = GLB(BACKUP_PATH)
    t_glb = GLB(TEETH_GLB_PATH)
    with open(JSON_PATH, "r") as f:
        data = json.load(f)

    head_ni = g.node_index("Head_oval")
    avatar_ni = g.node_index("Avatar")
    assert head_ni is not None and avatar_ni is not None

    head_node = g.json["nodes"][head_ni]
    skin_i = head_node["skin"]
    skin = g.json["skins"][skin_i]
    joint_names = [g.json["nodes"][j].get("name") for j in skin["joints"]]
    head_ji = joint_names.index("Head")
    D, _ = skinned_rest(g, head_ni)

    head_mesh = g.json["meshes"][head_node["mesh"]]
    head_P_blender = np.asarray(data["head_P"], dtype=np.float64)
    morph_names = ["mouthSmileLeft", "mouthSmileRight", "jawOpen"]

    extras = head_mesh.setdefault("extras", {})
    target_names = list(extras.get("targetNames", []))
    weights = list(head_mesh.get("weights", [0.0] * len(target_names)))

    for pi, prim in enumerate(head_mesh["primitives"]):
        P_raw = g.acc(prim["attributes"]["POSITION"])
        P_world = (P_raw @ D[:3, :3].T) + D[:3, 3]
        diff = P_world[:, None, :] - head_P_blender[None, :, :]
        dists = np.linalg.norm(diff, axis=-1)
        match_idx = dists.argmin(axis=1)
        max_dist = float(dists[np.arange(len(match_idx)), match_idx].max())
        assert max_dist < 1e-4, f"Head_oval prim {pi} vertex match error: {max_dist}"

        D_inv = np.linalg.inv(D[:3, :3])
        targets = prim.setdefault("targets", [])
        for mname in morph_names:
            raw_delta = np.asarray(data["head_morphs"][mname], dtype=np.float64)[match_idx].copy()
            if mname == "mouthSmileLeft":
                delta_world = sculpt_duchenne_smile(P_world, raw_delta, +1.0)
            elif mname == "mouthSmileRight":
                delta_world = sculpt_duchenne_smile(P_world, raw_delta, -1.0)
            else:
                delta_world = refine_jaw_open(P_world, raw_delta)

            delta_raw = (delta_world @ D_inv.T).astype(np.float32)
            assert not np.isnan(delta_raw).any(), f"NaN in {mname}"
            acc_i = g.add_acc(delta_raw, "VEC3", 5126, minmax=True)
            if mname in target_names:
                targets[target_names.index(mname)] = {"POSITION": acc_i}
            else:
                targets.append({"POSITION": acc_i})

    for mname in morph_names:
        if mname not in target_names:
            target_names.append(mname)
            weights.append(0.0)
    extras["targetNames"] = target_names
    head_mesh["weights"] = weights

    # Add subtle lower-lid rise to Lids_round on smile (Duchenne eye squint)
    def lid_smile_delta(P, side):
        x, y = P[:, 0], P[:, 1]
        side_m = smoothstep(0.005, 0.018, side * x)
        # Only raise the lower half of the eyelid (y < 1.668)
        lower_m = 1.0 - smoothstep(1.662, 1.671, y)
        d = np.zeros_like(P)
        d[:, 1] = 0.0022 * side_m * lower_m
        return d

    add_smile_targets_to_mesh(g, "Lids_round", lid_smile_delta)

    # Add subtle outer-brow softening/drop on smile to all brow meshes
    def brow_smile_delta(P, side):
        x = P[:, 0]
        outer_m = smoothstep(0.024, 0.052, side * x)
        d = np.zeros_like(P)
        d[:, 1] = -0.0018 * outer_m
        return d

    for bname in ("Brows_arched", "Brows_bold", "Brows_soft"):
        add_smile_targets_to_mesh(g, bname, brow_smile_delta)

    # Import teeth_and_tongue.glb material & meshes as "Teeth"
    teeth_mat_i = import_teeth_material(g, t_glb)
    print("Fitting teeth_and_tongue.glb into Head_oval mouth:")
    teeth_prims = build_teeth_and_tongue_prims(t_glb, teeth_mat_i)
    add_or_replace_skinned_mesh(g, "Teeth", teeth_prims, head_ji, avatar_ni, skin_i)

    # Keep dark mouth_interior cavity shell tucked cleanly behind the teeth & tongue
    # (shrunk in X/Y and shifted -5.5 mm in Z so it never pokes through the lower lip/chin during smiles).
    cavity_raw = [p for p in data["Mouth_Interior"] if p["material"] == "mouth_interior"][0]
    cav_P = np.asarray(cavity_raw["P"], dtype=np.float64).copy()
    cav_P[:, 0] *= 0.80
    cav_P[:, 1] = 1.593 + (cav_P[:, 1] - 1.593) * 0.82
    cav_P[:, 2] -= 0.0055
    cav_J = np.asarray(cavity_raw["J_DELTA"], dtype=np.float64).copy() * 0.55
    cavity_mat_i = ensure_material(
        g,
        "mouth_interior",
        {
            "name": "mouth_interior",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(c) for c in cavity_raw["baseColor"]],
                "metallicFactor": 0.0,
                "roughnessFactor": float(cavity_raw["roughness"]),
            },
        },
    )
    cavity_spec = dict(cavity_raw, P=cav_P, J_DELTA=cav_J, mat_index=cavity_mat_i)
    add_or_replace_skinned_mesh(g, "Mouth_Interior", [cavity_spec], head_ji, avatar_ni, skin_i)

    sd = g.json["scenes"][0].setdefault("extras", {}).setdefault("sdAvatar", {})
    sd.setdefault("morphs", {})["expressions"] = [
        "eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight", "jawOpen"
    ]

    total_bytes = g.save(GLB_PATH)
    print(f"Saved patched GLB ({total_bytes / 1024:.1f} KB) to {GLB_PATH}")


if __name__ == "__main__":
    main()
