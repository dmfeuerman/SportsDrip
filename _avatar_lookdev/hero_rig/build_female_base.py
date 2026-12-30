"""Build artifacts/mobile/assets/avatar/superhero_female.glb from Superhero_Female_FullBody.gltf.

Pure Python (numpy + Pillow) pipeline mirroring build_base.py + finalize_base.py +
patch_hand_rig.py + patch_hero_eyes.mjs + patch_mouth_smile.py:
- Poses Superhero_Female_FullBody.gltf from T-pose into the sd_rig_hero relaxed A-pose
- Scales to TARGET_H = 1.776 m with feet at y = 0 and centered pelvis/head Z
- Uses the exact 62-bone sd_rig_hero skeleton + animations from superhero_male.glb
- Sets female arm/hand IBMs to -(J_hero - [±0.055, 0, 0]) so when AvatarRig shifts
  LeftArm/RightArm inward by 0.055 m, both the female body and all garment sleeves
  align cleanly on her true shoulders/arms/wrists
- Splits body into the 15 Body_* regions + Head_oval + Underwear + Bra (seam-free normals)
- Splits Eyes into Eyes (eye_white), Iris (T_Iris_Neutral), Pupils (pupil)
- Builds Brows_soft/bold/arched, Lids_round, Teeth, Mouth_Interior, build & smile morphs
"""
import io
import json
import math
import os
import sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from gltfio import GLB

REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
BASE_DIR = os.path.join(REPO, "artifacts", "mobile", "scripts", "avatar", "art", "universal_base_characters", "base_characters")
TEX_DIR = os.path.join(REPO, "artifacts", "mobile", "scripts", "avatar", "art", "universal_base_characters", "textures")
MALE_GLB = os.path.join(REPO, "artifacts", "mobile", "assets", "avatar", "superhero_male.glb")
OUT_GLB = os.path.join(REPO, "artifacts", "mobile", "assets", "avatar", "superhero_female.glb")
IRIS_PNG = os.path.join(REPO, "_avatar_lookdev", "T_Iris_Neutral.png")

TARGET_H = 1.776
FEM_ARM_SHIFT = 0.055  # female shoulders/arms are 5.5 cm narrower per side than male hero

REGIONS = [
    "neck", "shoulders", "chest", "abdomen", "waist", "hips",
    "upperArms", "elbows", "forearms", "hands",
    "thighs", "knees", "shins", "ankles", "feet",
]


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def quat_to_mat(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def rot_between(u, v):
    u = u / (np.linalg.norm(u) + 1e-12)
    v = v / (np.linalg.norm(v) + 1e-12)
    c = np.cross(u, v)
    d = float(np.dot(u, v))
    if d < -0.999999:
        axis = np.cross(u, np.array([1.0, 0.0, 0.0]))
        if np.linalg.norm(axis) < 1e-4:
            axis = np.cross(u, np.array([0.0, 1.0, 0.0]))
        axis /= np.linalg.norm(axis)
        K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
        return np.eye(3) + 2.0 * (K @ K)
    s = np.linalg.norm(c)
    if s < 1e-8:
        return np.eye(3)
    K = np.array([[0, -c[2], c[1]], [c[2], 0, -c[0]], [-c[1], c[0], 0]])
    return np.eye(3) + K + (K @ K) * ((1.0 - d) / (s * s))


def read_gltf_acc(g, buf, idx):
    a = g["accessors"][idx]
    bv = g["bufferViews"][a["bufferView"]]
    ct_map = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    k_map = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    dt = ct_map[a["componentType"]]
    k = k_map[a["type"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    arr = np.frombuffer(buf, dtype=dt, count=a["count"] * k, offset=off).copy()
    return arr.reshape(a["count"], k) if k > 1 else arr


def encode_jpeg(path, size, quality=84):
    im = Image.open(path).convert("RGB")
    if im.size[0] > size or im.size[1] > size:
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    bio = io.BytesIO()
    im.save(bio, format="JPEG", quality=quality, optimize=True)
    return bio.getvalue()


def is_left_arm_bone(name):
    return name in ("LeftArm", "LeftForeArm", "LeftForeArmRoll") or name.startswith("LeftHand")


def is_right_arm_bone(name):
    return name in ("RightArm", "RightForeArm", "RightForeArmRoll") or name.startswith("RightHand")


def main():
    male = GLB(MALE_GLB)
    J_hero = {k: np.array(v, dtype=np.float64) for k, v in male.json["scenes"][0]["extras"]["sdAvatar"]["joints"].items()}

    # ── 1. Load Superhero_Female_FullBody.gltf ──────────────────────────────────────────────
    fg = json.load(open(os.path.join(BASE_DIR, "Superhero_Female_FullBody.gltf")))
    fb = open(os.path.join(BASE_DIR, fg["buffers"][0]["uri"]), "rb").read()
    fnodes = fg["nodes"]
    fparent = {}
    for i, n in enumerate(fnodes):
        for c in n.get("children", []):
            fparent[c] = i
    fidx = {n.get("name"): i for i, n in enumerate(fnodes)}

    locals_M = []
    for n in fnodes:
        M = np.eye(4)
        if "matrix" in n:
            M = np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
        else:
            t = np.array(n.get("translation", [0, 0, 0]), dtype=np.float64)
            q = np.array(n.get("rotation", [0, 0, 0, 1]), dtype=np.float64)
            sc = np.array(n.get("scale", [1, 1, 1]), dtype=np.float64)
            M[:3, :3] = quat_to_mat(q) * sc[None, :]
            M[:3, 3] = t
        locals_M.append(M)

    def compute_world():
        W = [None] * len(fnodes)
        def get(i):
            if W[i] is not None:
                return W[i]
            p = fparent.get(i)
            W[i] = locals_M[i] if p is None else (get(p) @ locals_M[i])
            return W[i]
        for i in range(len(fnodes)):
            get(i)
        return W

    def pose_bone(ue_bone, ue_child, hero_a, hero_b):
        W = compute_world()
        bi = fidx[ue_bone]
        pi = fparent[bi]
        p_bone = W[bi][:3, 3]
        p_child = ue_child(W) if callable(ue_child) else W[fidx[ue_child]][:3, 3]
        cur = p_child - p_bone
        tgt = (J_hero[hero_b] - J_hero[hero_a]) if hero_b else (
            0.5 * (J_hero[hero_a + "Index1"] + J_hero[hero_a + "Ring1"]) - J_hero[hero_a]
        )
        R_delta = rot_between(cur, tgt)
        W_new = W[bi].copy()
        W_new[:3, :3] = R_delta @ W[bi][:3, :3]
        locals_M[bi] = np.linalg.inv(W[pi]) @ W_new

    for sd, S in (("l", "Left"), ("r", "Right")):
        pose_bone(f"upperarm_{sd}", f"lowerarm_{sd}", f"{S}Arm", f"{S}ForeArm")
        pose_bone(f"lowerarm_{sd}", f"hand_{sd}", f"{S}ForeArm", f"{S}Hand")
        pose_bone(
            f"hand_{sd}",
            lambda W, sd=sd: 0.5 * (W[fidx[f"index_01_{sd}"]][:3, 3] + W[fidx[f"ring_01_{sd}"]][:3, 3]),
            f"{S}Hand",
            None,
        )
        pose_bone(f"thigh_{sd}", f"calf_{sd}", f"{S}UpLeg", f"{S}Leg")
        pose_bone(f"calf_{sd}", f"foot_{sd}", f"{S}Leg", f"{S}Foot")
        pose_bone(f"foot_{sd}", f"ball_{sd}", f"{S}Foot", f"{S}ToeBase")

    W_posed = compute_world()
    fskin = fg["skins"][0]
    ue_jnames = [fnodes[j]["name"] for j in fskin["joints"]]
    fibms = read_gltf_acc(fg, fb, fskin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    skin_mats = np.array([W_posed[j] @ ibm for j, ibm in zip(fskin["joints"], fibms)])

    def skin_female_mesh(node_name):
        n = fnodes[fidx[node_name]]
        prim = fg["meshes"][n["mesh"]]["primitives"][0]
        P = read_gltf_acc(fg, fb, prim["attributes"]["POSITION"]).astype(np.float64)
        N = read_gltf_acc(fg, fb, prim["attributes"]["NORMAL"]).astype(np.float64)
        UV = read_gltf_acc(fg, fb, prim["attributes"]["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in prim["attributes"] else None
        I = read_gltf_acc(fg, fb, prim["indices"]).astype(np.int64).reshape(-1, 3)
        J0 = read_gltf_acc(fg, fb, prim["attributes"]["JOINTS_0"]).astype(np.int64)
        W0 = read_gltf_acc(fg, fb, prim["attributes"]["WEIGHTS_0"]).astype(np.float64)
        W0 /= np.maximum(W0.sum(axis=1, keepdims=True), 1e-8)

        P_out = np.zeros_like(P)
        N_out = np.zeros_like(N)
        for k in range(4):
            M = skin_mats[J0[:, k]]
            w = W0[:, k:k + 1]
            P_out += w * (np.einsum("nij,nj->ni", M[:, :3, :3], P) + M[:, :3, 3])
            N_out += w * np.einsum("nij,nj->ni", M[:, :3, :3], N)
        nlen = np.linalg.norm(N_out, axis=1, keepdims=True)
        N_out = np.where(nlen > 1e-8, N_out / np.maximum(nlen, 1e-8), np.array([0.0, 0.0, 1.0]))
        return P_out, N_out, UV, I, J0, W0

    body_P, body_N, body_UV, body_I, body_J0, body_W0 = skin_female_mesh("Superhero_Female")
    eyes_P, eyes_N, eyes_UV, eyes_I, _, _ = skin_female_mesh("Eyes")
    brows_P, brows_N, brows_UV, brows_I, _, _ = skin_female_mesh("Eyebrows")

    ymin, ymax = float(body_P[:, 1].min()), float(body_P[:, 1].max())
    scale = TARGET_H / (ymax - ymin)
    pel_z = float(W_posed[fidx["pelvis"]][2, 3])
    hd_z = float(W_posed[fidx["Head"]][2, 3])
    zmid = 0.5 * (pel_z + hd_z)
    offset = np.array([0.0, -ymin * scale, -zmid * scale], dtype=np.float64)

    body_P = body_P * scale + offset
    eyes_P = eyes_P * scale + offset
    brows_P = brows_P * scale + offset

    # Female posed joint positions (for forearm roll & region assignment)
    J_fem = {}
    for ue_name in ue_jnames:
        J_fem[ue_name] = W_posed[fidx[ue_name]][:3, 3] * scale + offset

    # ── 2. Map UE 65 bones -> sd_rig_hero 62 bones ──────────────────────────────────────────
    male_skin = male.json["skins"][0]
    hero_joint_names = [male.json["nodes"][j]["name"] for j in male_skin["joints"]]
    hero_jidx = {n: k for k, n in enumerate(hero_joint_names)}

    UE_MAP = {
        "root": "Hips", "pelvis": "Hips",
        "spine_01": "Spine", "spine_02": "Spine1", "spine_03": "Spine2",
        "neck_01": "Neck", "Head": "Head",
    }
    for sd, S in (("l", "Left"), ("r", "Right")):
        UE_MAP.update({
            f"clavicle_{sd}": f"{S}Shoulder",
            f"upperarm_{sd}": f"{S}Arm",
            f"lowerarm_{sd}": f"{S}ForeArm",
            f"hand_{sd}": f"{S}Hand",
            f"thigh_{sd}": f"{S}UpLeg",
            f"calf_{sd}": f"{S}Leg",
            f"foot_{sd}": f"{S}Foot",
            f"ball_{sd}": f"{S}ToeBase",
            f"ball_leaf_{sd}": f"{S}ToeBase",
        })
        for k in range(1, 5):
            kk = min(k, 3)
            sfx = "_leaf" if k == 4 else ""
            UE_MAP[f"thumb_0{k}{sfx}_{sd}"] = f"{S}HandThumb{kk}"
            for fn_ue, fn_hr in (("index", "Index"), ("middle", "Middle"), ("ring", "Ring"), ("pinky", "Pinky")):
                UE_MAP[f"{fn_ue}_0{k}{sfx}_{sd}"] = f"{S}Hand{fn_hr}{kk}"

    # Compute per-vertex hero bone weights
    nv = len(body_P)
    body_hero_J = np.zeros((nv, 4), dtype=np.uint16)
    body_hero_W = np.zeros((nv, 4), dtype=np.float32)
    body_dom_bone = []

    for i in range(nv):
        acc = {}
        for k in range(4):
            w = float(body_W0[i, k])
            if w <= 1e-5:
                continue
            b = UE_MAP.get(ue_jnames[int(body_J0[i, k])], "Hips")
            acc[b] = acc.get(b, 0.0) + w
        # Forearm roll split
        for S, sd in (("Left", "l"), ("Right", "r")):
            fa = f"{S}ForeArm"
            w = acc.get(fa, 0.0)
            if w > 0.0:
                a = J_fem[f"lowerarm_{sd}"]
                b = J_fem[f"hand_{sd}"]
                ab = b - a
                t = float(np.dot(body_P[i] - a, ab) / (np.dot(ab, ab) + 1e-12))
                f = 0.85 * float(smoothstep(0.25, 0.95, t))
                acc[fa] = w * (1.0 - f)
                acc[f"{S}ForeArmRoll"] = acc.get(f"{S}ForeArmRoll", 0.0) + w * f
        if not acc:
            acc = {"Hips": 1.0}
        items = sorted(acc.items(), key=lambda x: -x[1])[:4]
        tot = sum(w for _, w in items) or 1.0
        body_dom_bone.append(items[0][0])
        for k, (bn, w) in enumerate(items):
            body_hero_J[i, k] = hero_jidx[bn]
            body_hero_W[i, k] = w / tot

    # ── 3. Split Superhero_Female into Body_* regions + Head_oval ───────────────────────────
    JF = {
        "Hips": J_fem["pelvis"], "Spine": J_fem["spine_01"], "Spine1": J_fem["spine_02"],
        "Spine2": J_fem["spine_03"], "Neck": J_fem["neck_01"], "Head": J_fem["Head"],
        "LeftArm": J_fem["upperarm_l"], "LeftForeArm": J_fem["lowerarm_l"], "LeftHand": J_fem["hand_l"],
        "RightArm": J_fem["upperarm_r"], "RightForeArm": J_fem["lowerarm_r"], "RightHand": J_fem["hand_r"],
        "LeftUpLeg": J_fem["thigh_l"], "LeftLeg": J_fem["calf_l"], "LeftFoot": J_fem["foot_l"],
        "RightUpLeg": J_fem["thigh_r"], "RightLeg": J_fem["calf_r"], "RightFoot": J_fem["foot_r"],
    }

    def tparam(p, a, b):
        d = JF[b] - JF[a]
        return float(np.dot(p - JF[a], d) / (np.dot(d, d) + 1e-12))

    def region_of(c, bone):
        side = "Left" if c[0] >= 0 else "Right"
        if bone == "Head":
            return "HEAD"
        if bone == "Neck":
            return "neck"
        if bone.endswith("Shoulder"):
            return "shoulders"
        if bone.endswith("ForeArm") or bone.endswith("ForeArmRoll"):
            return "elbows" if tparam(c, side + "ForeArm", side + "Hand") < 0.18 else "forearms"
        if bone.endswith("Arm"):
            t = tparam(c, side + "Arm", side + "ForeArm")
            return "shoulders" if t < 0.22 else ("elbows" if t > 0.82 else "upperArms")
        if "Hand" in bone:
            return "hands"
        if bone == "Spine2":
            up = (c[1] - JF["Spine2"][1]) / (JF["Neck"][1] - JF["Spine2"][1])
            return "shoulders" if abs(c[0]) > 0.77 * JF["LeftArm"][0] and up > 0.38 else "chest"
        if bone == "Spine1":
            return "chest" if (c[1] - JF["Spine1"][1]) / (JF["Spine2"][1] - JF["Spine1"][1]) > 0.75 else "abdomen"
        if bone == "Spine":
            return "abdomen" if (c[1] - JF["Spine"][1]) / (JF["Spine1"][1] - JF["Spine"][1]) > 0.2 else "waist"
        if bone == "Hips":
            return "waist" if c[1] > JF["Hips"][1] + 0.06 else "hips"
        if bone.endswith("UpLeg"):
            t = tparam(c, side + "UpLeg", side + "Leg")
            return "hips" if t < 0.136 else ("knees" if t > 0.85 else "thighs")
        if bone.endswith("Leg"):
            t = tparam(c, side + "Leg", side + "Foot")
            return "knees" if t < 0.12 else ("ankles" if t > 0.874 else "shins")
        return "ankles" if c[1] > JF[side + "Foot"][1] else "feet"

    by_region = {r: [] for r in REGIONS + ["HEAD"]}
    for ti, (a, b, c) in enumerate(body_I):
        tot = {}
        for vi in (a, b, c):
            for k in range(4):
                w = float(body_hero_W[vi, k])
                if w > 0:
                    bn = hero_joint_names[int(body_hero_J[vi, k])]
                    tot[bn] = tot.get(bn, 0.0) + w
        dom = max(tot.items(), key=lambda x: x[1])[0]
        ctr = (body_P[a] + body_P[b] + body_P[c]) / 3.0
        by_region[region_of(ctr, dom)].append(ti)

    for r in REGIONS + ["HEAD"]:
        assert len(by_region[r]) > 0, f"Empty body region: {r}"

    # ── 4. Transfer buildSlim / buildBroad morphs from superhero_male.glb ───────────────────
    m_pts, m_slim, m_broad = [], [], []
    for n in male.json["nodes"]:
        nm = n.get("name", "")
        if not (nm.startswith("Body_") or nm == "Head_oval"):
            continue
        mesh = male.json["meshes"][n["mesh"]]
        tnames = mesh.get("extras", {}).get("targetNames", [])
        if "buildSlim" not in tnames or "buildBroad" not in tnames:
            continue
        si = tnames.index("buildSlim")
        bi = tnames.index("buildBroad")
        for p in mesh["primitives"]:
            m_pts.append(male.acc(p["attributes"]["POSITION"]))
            m_slim.append(male.acc(p["targets"][si]["POSITION"]))
            m_broad.append(male.acc(p["targets"][bi]["POSITION"]))
    M_pts = np.vstack(m_pts).astype(np.float64)
    M_slim = np.vstack(m_slim).astype(np.float64)
    M_broad = np.vstack(m_broad).astype(np.float64)

    # Query male morphs, shifting female arm vertices outward by +0.055 during lookup so arms match arms
    Q = body_P.copy()
    for i in range(nv):
        arm_w = 0.0
        for k in range(4):
            bn = hero_joint_names[int(body_hero_J[i, k])]
            if is_left_arm_bone(bn):
                arm_w += float(body_hero_W[i, k])
            elif is_right_arm_bone(bn):
                arm_w -= float(body_hero_W[i, k])
        Q[i, 0] += arm_w * FEM_ARM_SHIFT

    # Chunked nearest-neighbor lookup
    slim_all = np.zeros((nv, 3), dtype=np.float32)
    broad_all = np.zeros((nv, 3), dtype=np.float32)
    chunk = 512
    for s0 in range(0, nv, chunk):
        s1 = min(nv, s0 + chunk)
        d2 = ((Q[s0:s1, None, :] - M_pts[None, :, :]) ** 2).sum(axis=2)
        near = d2.argmin(axis=1)
        dist = np.sqrt(d2[np.arange(s1 - s0), near])
        att = (1.0 - smoothstep(0.03, 0.09, dist))[:, None]
        slim_all[s0:s1] = (M_slim[near] * att).astype(np.float32)
        broad_all[s0:s1] = (M_broad[near] * att).astype(np.float32)

    # ── 5. Compute facial landmark alignment between female and male ────────────────────────
    def eye_center(P):
        return 0.5 * (P.min(axis=0) + P.max(axis=0))

    m_eyes_ni = male.node_index("Eyes")
    m_eyes_P = male.acc(male.json["meshes"][male.json["nodes"][m_eyes_ni]["mesh"]]["primitives"][0]["attributes"]["POSITION"])
    male_eye_c = eye_center(m_eyes_P)
    fem_eye_c = eye_center(eyes_P)
    eye_shift = fem_eye_c - male_eye_c
    print(f"Eye center shift (fem - male): {eye_shift.round(4)}")

    # Mouth seam Y on female (relative to eyes: ~73 mm below eye center, matching male)
    mouth_y = float(fem_eye_c[1] - 0.0725)
    mouth_z = float(body_P[(np.abs(body_P[:, 0]) < 0.015) & (np.abs(body_P[:, 1] - mouth_y) < 0.012), 2].max())
    print(f"Female mouth anchor: y={mouth_y:.4f}, front z={mouth_z:.4f}")

    # ── 6. Build output GLB starting from a clean skeleton + animations from superhero_male ─
    out = GLB.__new__(GLB)
    out.bin = bytearray()
    out.json = {
        "asset": {"version": "2.0", "generator": "build_female_base.py"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": []}],
        "nodes": [],
        "meshes": [],
        "skins": [],
        "materials": [],
        "textures": [],
        "images": [],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "accessors": [],
        "bufferViews": [],
        "buffers": [{"byteLength": 0}],
        "animations": [],
    }

    # Copy Avatar + all 62 bone nodes + 5 sockets from male
    male_nodes = male.json["nodes"]
    keep_node_names = {"Avatar"} | set(hero_joint_names) | {
        "Socket_HeadTop", "Socket_Face", "Socket_Neck", "Socket_Wrist_L", "Socket_Wrist_R"
    }
    old_to_new = {}
    for oi, n in enumerate(male_nodes):
        nm = n.get("name")
        if nm in keep_node_names:
            nn = {"name": nm}
            if "translation" in n:
                nn["translation"] = list(n["translation"])
            if "scale" in n:
                nn["scale"] = list(n["scale"])
            old_to_new[oi] = len(out.json["nodes"])
            out.json["nodes"].append(nn)

    for oi, ni in old_to_new.items():
        ch = [old_to_new[c] for c in male_nodes[oi].get("children", []) if c in old_to_new]
        if ch:
            out.json["nodes"][ni]["children"] = ch

    avatar_ni = out.node_index("Avatar")
    out.json["scenes"][0]["nodes"] = [avatar_ni]

    # Adjust Socket_Face to match female eyes/nose bridge
    sf_ni = out.node_index("Socket_Face")
    sf_t = out.json["nodes"][sf_ni]["translation"]
    out.json["nodes"][sf_ni]["translation"] = [
        float(sf_t[0] + eye_shift[0]),
        float(sf_t[1] + eye_shift[1]),
        float(sf_t[2] + eye_shift[2]),
    ]

    # Build skin with female-adjusted arm IBMs
    new_joints = [out.node_index(nm) for nm in hero_joint_names]
    ibm = np.stack([np.eye(4, dtype=np.float32) for _ in hero_joint_names])
    for k, nm in enumerate(hero_joint_names):
        pos = J_hero[nm].copy()
        if is_left_arm_bone(nm):
            pos[0] -= FEM_ARM_SHIFT
        elif is_right_arm_bone(nm):
            pos[0] += FEM_ARM_SHIFT
        ibm[k][:3, 3] = -pos.astype(np.float32)
    ibm_acc = out.add_acc(ibm.transpose(0, 2, 1).reshape(-1, 16), "MAT4")
    out.json["skins"].append({
        "name": "AvatarRig",
        "inverseBindMatrices": ibm_acc,
        "joints": new_joints,
        "skeleton": out.node_index("Hips"),
    })
    skin_i = 0
    head_ji = hero_jidx["Head"]

    # Copy idle & cheer animations from superhero_male.glb
    for a in male.json.get("animations", []):
        na = {"name": a["name"], "channels": [], "samplers": []}
        for ch in a["channels"]:
            old_t = ch["target"]["node"]
            if old_t not in old_to_new:
                continue
            smp = a["samplers"][ch["sampler"]]
            inp = male.acc(smp["input"]).astype(np.float32)
            vals = male.acc(smp["output"]).astype(np.float32)
            path = ch["target"]["path"]
            typ = {"translation": "VEC3", "rotation": "VEC4", "scale": "VEC3"}[path]
            ia = out.add_acc(inp.reshape(-1, 1), "SCALAR", minmax=True)
            oa = out.add_acc(vals, typ)
            na["samplers"].append({"input": ia, "output": oa, "interpolation": smp.get("interpolation", "LINEAR")})
            na["channels"].append({"sampler": len(na["samplers"]) - 1, "target": {"node": old_to_new[old_t], "path": path}})
        out.json["animations"].append(na)

    # ── 7. Materials & Textures ─────────────────────────────────────────────────────────────
    def add_image_tex(img_bytes, mime, name):
        bv_i = out.add_view(img_bytes)
        img_i = len(out.json["images"])
        out.json["images"].append({"bufferView": bv_i, "mimeType": mime, "name": name})
        tex_i = len(out.json["textures"])
        out.json["textures"].append({"sampler": 0, "source": img_i, "name": name})
        return tex_i

    skin_col_tex = add_image_tex(encode_jpeg(os.path.join(TEX_DIR, "T_Superhero_Female_Light_BaseColor.png"), 1024, 84), "image/jpeg", "T_Superhero_Female_Light")
    skin_nrm_tex = add_image_tex(encode_jpeg(os.path.join(TEX_DIR, "T_Superhero_Female_Normal.png"), 1024, 82), "image/jpeg", "T_Superhero_Female_Normal")
    skin_rgh_tex = add_image_tex(encode_jpeg(os.path.join(TEX_DIR, "T_Superhero_Female_Roughness.png"), 1024, 82), "image/jpeg", "T_Superhero_Female_Roughness")
    brow_tex = add_image_tex(encode_jpeg(os.path.join(BASE_DIR, "T_Hair_2_BaseColor.png"), 256, 86), "image/jpeg", "T_Hair_2_BaseColor")
    iris_tex = add_image_tex(open(IRIS_PNG, "rb").read(), "image/png", "T_Iris_Neutral")

    # Copy teeth texture from male GLB
    male_teeth_img = [im for im in male.json.get("images", []) if im.get("name") == "teeth_and_tongue_albedo"][0]
    tbv = male.json["bufferViews"][male_teeth_img["bufferView"]]
    tbytes = bytes(male.bin[tbv.get("byteOffset", 0):tbv.get("byteOffset", 0) + tbv["byteLength"]])
    teeth_tex = add_image_tex(tbytes, male_teeth_img["mimeType"], "teeth_and_tongue_albedo")

    def add_mat(mat_def):
        i = len(out.json["materials"])
        out.json["materials"].append(mat_def)
        return i

    mat_skin = add_mat({
        "name": "skin", "doubleSided": False,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": skin_col_tex},
            "metallicFactor": 0.0,
            "roughnessFactor": 1.0,
            "metallicRoughnessTexture": {"index": skin_rgh_tex},
        },
        "normalTexture": {"index": skin_nrm_tex},
    })
    mat_brow = add_mat({
        "name": "brow", "doubleSided": False,
        "pbrMetallicRoughness": {"baseColorTexture": {"index": brow_tex}, "metallicFactor": 0.0, "roughnessFactor": 0.6},
    })
    mat_eye_white = add_mat({
        "name": "eye_white", "doubleSided": False,
        "pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.94, 0.92, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.1},
    })
    mat_iris = add_mat({
        "name": "iris", "doubleSided": False,
        "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0], "baseColorTexture": {"index": iris_tex}, "metallicFactor": 0.0, "roughnessFactor": 0.08},
    })
    mat_pupil = add_mat({
        "name": "pupil", "doubleSided": False,
        "pbrMetallicRoughness": {"baseColorFactor": [0.015, 0.015, 0.02, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.04},
    })
    mat_base_layer = add_mat({
        "name": "base_layer", "doubleSided": False,
        "pbrMetallicRoughness": {"baseColorFactor": [0.14, 0.16, 0.22, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.72},
    })
    mat_teeth = add_mat({
        "name": "teeth_and_tongue", "doubleSided": True,
        "pbrMetallicRoughness": {"baseColorTexture": {"index": teeth_tex}, "metallicFactor": 0.0, "roughnessFactor": 0.30},
    })
    mat_mouth_int = add_mat({
        "name": "mouth_interior", "doubleSided": True,
        "pbrMetallicRoughness": {"baseColorFactor": [0.09, 0.025, 0.03, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.85},
    })

    # Helper to add a skinned mesh node under Avatar
    def add_skinned_node(name, prim_specs, target_names=None):
        prims = []
        for sp in prim_specs:
            P = np.asarray(sp["P"], dtype=np.float32)
            N = np.asarray(sp["N"], dtype=np.float32)
            nlen = np.linalg.norm(N, axis=1, keepdims=True)
            N = np.where(nlen > 1e-8, N / np.maximum(nlen, 1e-8), np.array([0.0, 0.0, 1.0], dtype=np.float32)).astype(np.float32)
            I = np.asarray(sp["I"], dtype=np.uint16).reshape(-1)
            J = np.asarray(sp["J"], dtype=np.uint16)
            W = np.asarray(sp["W"], dtype=np.float32)

            attrs = {
                "POSITION": out.add_acc(P, "VEC3", 5126, target=34962, minmax=True),
                "NORMAL": out.add_acc(N, "VEC3", 5126, target=34962),
                "JOINTS_0": out.add_acc(J, "VEC4", 5123, target=34962),
                "WEIGHTS_0": out.add_acc(W, "VEC4", 5126, target=34962),
            }
            if sp.get("UV") is not None:
                attrs["TEXCOORD_0"] = out.add_acc(np.asarray(sp["UV"], dtype=np.float32), "VEC2", 5126, target=34962)

            prim = {
                "attributes": attrs,
                "indices": out.add_acc(I, "SCALAR", 5123, target=34963),
                "material": sp["mat"],
            }
            if sp.get("targets"):
                prim["targets"] = [
                    {"POSITION": out.add_acc(np.asarray(td, dtype=np.float32), "VEC3", 5126, minmax=True)}
                    for td in sp["targets"]
                ]
            prims.append(prim)

        mesh_def = {"name": name, "primitives": prims}
        if target_names:
            mesh_def["weights"] = [0.0] * len(target_names)
            mesh_def["extras"] = {"targetNames": list(target_names)}
        mi = len(out.json["meshes"])
        out.json["meshes"].append(mesh_def)
        ni = len(out.json["nodes"])
        out.json["nodes"].append({"name": name, "mesh": mi, "skin": skin_i})
        out.json["nodes"][avatar_ni].setdefault("children", []).append(ni)
        return ni

    def extract_submesh(tri_indices, push_normal=0.0):
        tris = body_I[tri_indices]
        used = np.unique(tris.reshape(-1))
        remap = np.full(nv, -1, dtype=np.int64)
        remap[used] = np.arange(len(used))
        P = body_P[used] + (body_N[used] * push_normal if push_normal else 0.0)
        N = body_N[used]
        UV = body_UV[used] if body_UV is not None else None
        J = body_hero_J[used]
        W = body_hero_W[used]
        I = remap[tris]
        return used, P, N, UV, I, J, W

    # ── 8. Add Body_* regions + Head_oval + Underwear + Bra ─────────────────────────────────
    def head_smile_delta(P, side):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        d = np.zeros_like(P)
        # Mouth corner pull up & out
        cx, cy, cz = side * 0.025, mouth_y, mouth_z - 0.008
        gc = np.exp(-0.5 * (((x - cx) / 0.013) ** 2 + ((y - cy) / 0.011) ** 2 + ((z - cz) / 0.022) ** 2))
        sc = smoothstep(0.005, 0.018, side * x) * smoothstep(mouth_z - 0.035, mouth_z - 0.015, z)
        w = gc * sc
        d[:, 0] += side * 0.0038 * w
        d[:, 1] += 0.0046 * w
        d[:, 2] -= 0.0020 * w
        # Cheek lift
        kx, ky, kz = side * 0.040, mouth_y + 0.034, mouth_z - 0.016
        gk = np.exp(-0.5 * (((x - kx) / 0.022) ** 2 + ((y - ky) / 0.018) ** 2 + ((z - kz) / 0.030) ** 2))
        wk = gk * smoothstep(0.010, 0.022, side * x) * (1.0 - smoothstep(fem_eye_c[1] - 0.015, fem_eye_c[1], y)) * smoothstep(mouth_z - 0.055, mouth_z - 0.025, z)
        d[:, 0] += side * 0.0014 * wk
        d[:, 1] += 0.0048 * wk
        d[:, 2] += 0.0024 * wk
        return d

    def head_jaw_delta(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        ax = np.abs(x)
        d = np.zeros_like(P)
        # Drop lower lip & chin cleanly
        below = 1.0 - smoothstep(mouth_y - 0.002, mouth_y + 0.004, y)
        above_neck = smoothstep(mouth_y - 0.068, mouth_y - 0.042, y)
        front = smoothstep(mouth_z - 0.065, mouth_z - 0.020, z)
        width = 1.0 - smoothstep(0.022, 0.056, ax)
        w = below * above_neck * front * width
        d[:, 1] -= 0.0125 * w
        d[:, 2] -= 0.0022 * w
        return d

    for r in REGIONS + ["HEAD"]:
        name = "Head_oval" if r == "HEAD" else f"Body_{r}"
        used, P, N, UV, I, J, W = extract_submesh(by_region[r])
        zeros = np.zeros_like(P, dtype=np.float32)
        targets = [slim_all[used], broad_all[used], zeros]
        tnames = ["buildSlim", "buildBroad", "frameFem"]
        if r == "HEAD":
            targets += [
                head_smile_delta(P, +1.0).astype(np.float32),
                head_smile_delta(P, -1.0).astype(np.float32),
                head_jaw_delta(P).astype(np.float32),
            ]
            tnames += ["mouthSmileLeft", "mouthSmileRight", "jawOpen"]
        add_skinned_node(name, [{"P": P, "N": N, "UV": UV, "I": I, "J": J, "W": W, "mat": mat_skin, "targets": targets}], tnames)

    # Underwear (hips band)
    uw_tris = [ti for ti in by_region["hips"] if body_P[body_I[ti]].mean(axis=0)[1] > JF["Hips"][1] - 0.16]
    used, P, N, UV, I, J, W = extract_submesh(uw_tris, push_normal=0.0028)
    zeros = np.zeros_like(P, dtype=np.float32)
    add_skinned_node("Underwear", [{"P": P, "N": N, "UV": UV, "I": I, "J": J, "W": W, "mat": mat_base_layer, "targets": [slim_all[used], broad_all[used], zeros]}], ["buildSlim", "buildBroad", "frameFem"])

    # Sports Bra (chest band, shown when shirtless on fem frame)
    bra_tris = [
        ti for ti in (by_region["chest"] + by_region["abdomen"])
        if 1.215 <= body_P[body_I[ti]].mean(axis=0)[1] <= 1.385
    ]
    if bra_tris:
        used, P, N, UV, I, J, W = extract_submesh(bra_tris, push_normal=0.0032)
        zeros = np.zeros_like(P, dtype=np.float32)
        add_skinned_node("Bra", [{"P": P, "N": N, "UV": UV, "I": I, "J": J, "W": W, "mat": mat_base_layer, "targets": [slim_all[used], broad_all[used], zeros]}], ["buildSlim", "buildBroad", "frameFem"])

    # ── 9. Eyes / Iris / Pupils (split by angle from +Z) ────────────────────────────────────
    e_head_J = np.zeros((len(eyes_P), 4), dtype=np.uint16)
    e_head_J[:, 0] = head_ji
    e_head_W = np.zeros((len(eyes_P), 4), dtype=np.float32)
    e_head_W[:, 0] = 1.0

    cL = 0.5 * (eyes_P[eyes_P[:, 0] > 0].min(axis=0) + eyes_P[eyes_P[:, 0] > 0].max(axis=0))
    cR = 0.5 * (eyes_P[eyes_P[:, 0] <= 0].min(axis=0) + eyes_P[eyes_P[:, 0] <= 0].max(axis=0))
    sclera_t, iris_t, pupil_t = [], [], []
    for tri in eyes_I:
        ctr = eyes_P[tri].mean(axis=0)
        c = cL if ctr[0] > 0 else cR
        d = ctr - c
        d /= np.linalg.norm(d) + 1e-12
        ang = math.degrees(math.acos(max(-1.0, min(1.0, float(d[2])))))
        if ang <= 9.0:
            pupil_t.append(tri)
        elif ang <= 28.0:
            iris_t.append(tri)
        else:
            sclera_t.append(tri)
    print(f"Eyes split: sclera={len(sclera_t)}, iris={len(iris_t)}, pupil={len(pupil_t)}")
    add_skinned_node("Eyes", [{"P": eyes_P, "N": eyes_N, "UV": eyes_UV, "I": np.array(sclera_t, dtype=np.uint16), "J": e_head_J, "W": e_head_W, "mat": mat_eye_white}])
    add_skinned_node("Iris", [{"P": eyes_P, "N": eyes_N, "UV": eyes_UV, "I": np.array(iris_t, dtype=np.uint16), "J": e_head_J, "W": e_head_W, "mat": mat_iris}])
    add_skinned_node("Pupils", [{"P": eyes_P, "N": eyes_N, "UV": eyes_UV, "I": np.array(pupil_t, dtype=np.uint16), "J": e_head_J, "W": e_head_W, "mat": mat_pupil}])

    # ── 10. Eyebrows (soft / bold / arched) ─────────────────────────────────────────────────
    b_head_J = np.zeros((len(brows_P), 4), dtype=np.uint16)
    b_head_J[:, 0] = head_ji
    b_head_W = np.zeros((len(brows_P), 4), dtype=np.float32)
    b_head_W[:, 0] = 1.0
    by_mid = float(brows_P[:, 1].mean())

    def brow_smile_delta(P, side):
        outer = smoothstep(0.024, 0.052, side * P[:, 0])
        d = np.zeros_like(P)
        d[:, 1] = -0.0018 * outer
        return d.astype(np.float32)

    brows_bold = brows_P.copy()
    brows_bold[:, 1] = by_mid + (brows_bold[:, 1] - by_mid) * 1.28
    brows_bold[:, 2] += 0.0005

    brows_arched = brows_P.copy()
    brows_arched[:, 1] += 0.0028 * np.clip((np.abs(brows_arched[:, 0]) - 0.012) / 0.03, 0.0, 1.0)

    for bname, bP in (("Brows_soft", brows_P), ("Brows_bold", brows_bold), ("Brows_arched", brows_arched)):
        add_skinned_node(
            bname,
            [{"P": bP, "N": brows_N, "UV": brows_UV, "I": brows_I, "J": b_head_J, "W": b_head_W, "mat": mat_brow,
              "targets": [brow_smile_delta(bP, +1.0), brow_smile_delta(bP, -1.0)]}],
            ["mouthSmileLeft", "mouthSmileRight"],
        )

    # ── 11. Lids_round (from male, shifted to female eye center) ────────────────────────────
    lids_ni = male.node_index("Lids_round")
    lids_mesh = male.json["meshes"][male.json["nodes"][lids_ni]["mesh"]]
    lids_tnames = lids_mesh.get("extras", {}).get("targetNames", [])
    lp = lids_mesh["primitives"][0]
    lP = male.acc(lp["attributes"]["POSITION"]).astype(np.float64) + eye_shift
    lN = male.acc(lp["attributes"]["NORMAL"]).astype(np.float64)
    lI = male.acc(lp["indices"], raw=True).reshape(-1)
    lUV = male.acc(lp["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in lp["attributes"] else None
    lJ = np.zeros((len(lP), 4), dtype=np.uint16); lJ[:, 0] = head_ji
    lW = np.zeros((len(lP), 4), dtype=np.float32); lW[:, 0] = 1.0
    l_targets = [male.acc(t["POSITION"]).astype(np.float32) for t in lp.get("targets", [])]
    add_skinned_node("Lids_round", [{"P": lP, "N": lN, "UV": lUV, "I": lI, "J": lJ, "W": lW, "mat": mat_skin, "targets": l_targets}], lids_tnames)

    # ── 12. Teeth & Mouth_Interior (from male, shifted to female mouth) ─────────────────────
    m_teeth_ni = male.node_index("Teeth")
    m_teeth_P0 = male.acc(male.json["meshes"][male.json["nodes"][m_teeth_ni]["mesh"]]["primitives"][0]["attributes"]["POSITION"])
    mouth_shift = np.array([0.0, mouth_y - 1.5945, (mouth_z - 0.0055) - float(m_teeth_P0[:, 2].max())], dtype=np.float64)
    print(f"Mouth shift (fem - male): {mouth_shift.round(4)}")

    for mname, mat_i in (("Teeth", mat_teeth), ("Mouth_Interior", mat_mouth_int)):
        ni = male.node_index(mname)
        mm = male.json["meshes"][male.json["nodes"][ni]["mesh"]]
        tnames = mm.get("extras", {}).get("targetNames", [])
        prims = []
        for p in mm["primitives"]:
            P = male.acc(p["attributes"]["POSITION"]).astype(np.float64) + mouth_shift
            N = male.acc(p["attributes"]["NORMAL"]).astype(np.float64)
            I = male.acc(p["indices"], raw=True).reshape(-1)
            UV = male.acc(p["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in p["attributes"] else None
            J = np.zeros((len(P), 4), dtype=np.uint16); J[:, 0] = head_ji
            W = np.zeros((len(P), 4), dtype=np.float32); W[:, 0] = 1.0
            targets = [male.acc(t["POSITION"]).astype(np.float32) for t in p.get("targets", [])]
            prims.append({"P": P, "N": N, "UV": UV, "I": I, "J": J, "W": W, "mat": mat_i, "targets": targets})
        add_skinned_node(mname, prims, tnames)

    # ── 13. Metadata & Save ─────────────────────────────────────────────────────────────────
    out.json["scenes"][0]["extras"] = {
        "sdAvatar": {
            "rig": "sd_rig_hero",
            "version": 1,
            "kind": "base",
            "model": "Superhero_Female_FullBody",
            "faces": ["oval"],
            "eyes": [],
            "eyebrows": ["soft", "arched", "bold", "none"],
            "noses": ["button"],
            "mouths": ["neutral"],
            "regions": REGIONS,
            "sockets": ["HeadTop", "Face", "Neck", "Wrist_L", "Wrist_R"],
            "morphs": {
                "build": ["buildSlim", "buildBroad", "frameFem"],
                "face": [],
                "facialHair": [],
                "expressions": ["eyeBlinkLeft", "eyeBlinkRight", "mouthSmileLeft", "mouthSmileRight", "jawOpen"],
            },
            "joints": {k: [round(float(x), 4) for x in v] for k, v in J_hero.items()},
        }
    }

    size = out.save(OUT_GLB)
    print(f"Wrote {OUT_GLB} ({size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
