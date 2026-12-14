"""Minimal GLB read/modify/write with numpy (quantized + sparse accessors)."""
import json, struct
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NORM_DIV = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}


class GLB:
    def __init__(self, path):
        with open(path, "rb") as f:
            magic, ver, total = struct.unpack("<4sII", f.read(12))
            assert magic == b"glTF"
            jl, _ = struct.unpack("<I4s", f.read(8))
            self.json = json.loads(f.read(jl).decode("utf-8"))
            rest = f.read()
        self.bin = bytearray(rest[8:8 + struct.unpack("<I", rest[:4])[0]]) if len(rest) >= 8 else bytearray()
        self.path = path

    # ---- reading -------------------------------------------------------
    def _view(self, bv_i, ct, n, comps, offset=0):
        bv = self.json["bufferViews"][bv_i]
        dt = np.dtype(CT[ct])
        start = bv.get("byteOffset", 0) + offset
        stride = bv.get("byteStride", 0)
        isz = dt.itemsize * comps
        if stride and stride != isz:
            raw = np.frombuffer(bytes(self.bin), dtype=np.uint8)
            rows = np.stack([raw[start + i * stride:start + i * stride + isz] for i in range(n)]) if n else np.zeros((0, isz), np.uint8)
            return rows.copy().view(dt).reshape(n, comps)
        return np.frombuffer(bytes(self.bin[start:start + n * isz]), dtype=dt).reshape(n, comps).copy()

    def acc(self, i, raw=False):
        a = self.json["accessors"][i]
        ct, n, comps = a["componentType"], a["count"], NC[a["type"]]
        if "bufferView" in a:
            arr = self._view(a["bufferView"], ct, n, comps, a.get("byteOffset", 0))
        else:
            arr = np.zeros((n, comps), CT[ct])
        sp = a.get("sparse")
        if sp:
            idx = self._view(sp["indices"]["bufferView"], sp["indices"]["componentType"], sp["count"], 1, sp["indices"].get("byteOffset", 0))[:, 0]
            val = self._view(sp["values"]["bufferView"], ct, sp["count"], comps, sp["values"].get("byteOffset", 0))
            arr = arr.copy()
            arr[idx.astype(np.int64)] = val
        if raw:
            return arr
        out = arr.astype(np.float64)
        if a.get("normalized"):
            out = np.maximum(out / NORM_DIV[ct], -1.0) if ct in (5120, 5122) else out / NORM_DIV[ct]
        return out

    # ---- writing -------------------------------------------------------
    def add_view(self, data: bytes, target=None):
        pad = (4 - len(self.bin) % 4) % 4
        self.bin += b"\x00" * pad
        bv = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            bv["target"] = target
        self.bin += data
        self.json["bufferViews"].append(bv)
        return len(self.json["bufferViews"]) - 1

    def add_acc(self, arr, type_, ct=5126, target=None, minmax=False, normalized=False):
        arr = np.ascontiguousarray(arr, dtype=CT[ct])
        if arr.ndim == 1:
            arr = arr.reshape(-1, 1)
        bv = self.add_view(arr.tobytes(), target)
        a = {"bufferView": bv, "componentType": ct, "count": int(arr.shape[0]), "type": type_}
        if normalized:
            a["normalized"] = True
        if minmax and arr.shape[0]:
            a["min"] = [float(x) for x in arr.min(0)]
            a["max"] = [float(x) for x in arr.max(0)]
        self.json["accessors"].append(a)
        return len(self.json["accessors"]) - 1

    # ---- nodes ---------------------------------------------------------
    @staticmethod
    def trs(n):
        if "matrix" in n:
            return np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
        t = np.array(n.get("translation", [0, 0, 0]), dtype=np.float64)
        q = n.get("rotation", [0, 0, 0, 1])
        s = np.array(n.get("scale", [1, 1, 1]), dtype=np.float64)
        x, y, z, w = q
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        M = np.eye(4)
        M[:3, :3] = R * s
        M[:3, 3] = t
        return M

    def parents(self):
        p = {}
        for i, n in enumerate(self.json["nodes"]):
            for c in n.get("children", []):
                p[c] = i
        return p

    def world(self):
        nodes = self.json["nodes"]
        par = self.parents()
        cache = {}

        def w(i):
            if i in cache:
                return cache[i]
            M = self.trs(nodes[i])
            if i in par:
                M = w(par[i]) @ M
            cache[i] = M
            return M
        return {i: w(i) for i in range(len(nodes))}

    def node_index(self, name):
        for i, n in enumerate(self.json["nodes"]):
            if n.get("name") == name:
                return i
        return None

    # ---- save with compaction -----------------------------------------
    def save(self, path):
        g = self.json
        used_acc = set()
        for m in g.get("meshes", []):
            for p in m["primitives"]:
                if "indices" in p:
                    used_acc.add(p["indices"])
                used_acc.update(p["attributes"].values())
                for t in p.get("targets", []):
                    used_acc.update(t.values())
        for s in g.get("skins", []):
            if "inverseBindMatrices" in s:
                used_acc.add(s["inverseBindMatrices"])
        for a in g.get("animations", []):
            for sm in a["samplers"]:
                used_acc.add(sm["input"]); used_acc.add(sm["output"])
        used_acc = sorted(used_acc)
        amap = {o: i for i, o in enumerate(used_acc)}
        g["accessors"] = [g["accessors"][o] for o in used_acc]
        for m in g.get("meshes", []):
            for p in m["primitives"]:
                if "indices" in p:
                    p["indices"] = amap[p["indices"]]
                p["attributes"] = {k: amap[v] for k, v in p["attributes"].items()}
                if "targets" in p:
                    p["targets"] = [{k: amap[v] for k, v in t.items()} for t in p["targets"]]
        for s in g.get("skins", []):
            if "inverseBindMatrices" in s:
                s["inverseBindMatrices"] = amap[s["inverseBindMatrices"]]
        for a in g.get("animations", []):
            for sm in a["samplers"]:
                sm["input"] = amap[sm["input"]]; sm["output"] = amap[sm["output"]]
        used_bv = set()
        for a in g["accessors"]:
            if "bufferView" in a:
                used_bv.add(a["bufferView"])
            sp = a.get("sparse")
            if sp:
                used_bv.add(sp["indices"]["bufferView"]); used_bv.add(sp["values"]["bufferView"])
        for im in g.get("images", []):
            if "bufferView" in im:
                used_bv.add(im["bufferView"])
        used_bv = sorted(used_bv)
        bmap = {o: i for i, o in enumerate(used_bv)}
        out = bytearray()
        nbv = []
        for o in used_bv:
            bv = dict(g["bufferViews"][o])
            out += b"\x00" * ((4 - len(out) % 4) % 4)
            s = bv.get("byteOffset", 0)
            data = self.bin[s:s + bv["byteLength"]]
            bv["byteOffset"] = len(out)
            bv["buffer"] = 0
            out += data
            nbv.append(bv)
        g["bufferViews"] = nbv
        for a in g["accessors"]:
            if "bufferView" in a:
                a["bufferView"] = bmap[a["bufferView"]]
            sp = a.get("sparse")
            if sp:
                sp["indices"]["bufferView"] = bmap[sp["indices"]["bufferView"]]
                sp["values"]["bufferView"] = bmap[sp["values"]["bufferView"]]
        for im in g.get("images", []):
            if "bufferView" in im:
                im["bufferView"] = bmap[im["bufferView"]]
        out += b"\x00" * ((4 - len(out) % 4) % 4)
        g["buffers"] = [{"byteLength": len(out)}]
        js = json.dumps(g, separators=(",", ":")).encode("utf-8")
        js += b" " * ((4 - len(js) % 4) % 4)
        total = 12 + 8 + len(js) + 8 + len(out)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total))
            f.write(struct.pack("<I4s", len(js), b"JSON")); f.write(js)
            f.write(struct.pack("<I4s", len(out), b"BIN\x00")); f.write(out)
        self.bin = out
        return total


def skinned_rest(g, mesh_node_i, world=None):
    """Rest-pose world positions of a skinned mesh primitive set: returns list of dicts per primitive."""
    n = g.json["nodes"][mesh_node_i]
    world = world or g.world()
    skin = g.json["skins"][n["skin"]]
    joints = skin["joints"]
    ibm = g.acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    # dequantization/bind: J_world @ IBM is the same for every joint at rest
    D = world[joints[0]] @ ibm[0]
    return D, joints
