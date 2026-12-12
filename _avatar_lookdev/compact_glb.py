"""
Compacts artifacts/mobile/assets/avatar/sd_base_v3.glb WITHOUT collapsing customization variants:
  1. Preserves ALL 12 distinct Head_* meshes (4 face shapes x 3 nose shapes),
     ALL 3 distinct Brows_* meshes, and ALL 3 distinct Lids_* / Lashes_* meshes.
  2. Keeps only the canonical ['idle', 'cheer'] animations (pruning duplicate
     .001 / .002 / .008 action copies from Blender's glTF export).
  3. Garbage-collects unreferenced meshes, accessors, and bufferViews and
     repacks the binary chunk with 4-byte alignment.
"""
import os
import json
import struct
import hashlib

REPO = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip"
GLB_PATH = os.path.join(REPO, "artifacts/mobile/assets/avatar/sd_base_v3.glb")

with open(GLB_PATH, "rb") as f:
    magic, version, total_len = struct.unpack("<4sII", f.read(12))
    assert magic == b"glTF" and version == 2
    json_len, json_type = struct.unpack("<I4s", f.read(8))
    assert json_type == b"JSON"
    gltf = json.loads(f.read(json_len).decode("utf-8"))
    bin_len, bin_type = struct.unpack("<I4s", f.read(8))
    assert bin_type == b"BIN\x00"
    bin_data = f.read(bin_len)

nodes = gltf.get("nodes", [])

# 1. Keep only canonical 'idle' and 'cheer' animations
if "animations" in gltf:
    kept_anims = []
    seen = set()
    for a in gltf["animations"]:
        name = a.get("name", "")
        if name in ("idle", "cheer") and name not in seen:
            kept_anims.append(a)
            seen.add(name)
    for target_name in ("idle", "cheer"):
        if target_name not in seen:
            for a in gltf["animations"]:
                if a.get("name", "").startswith(target_name):
                    a["name"] = target_name
                    kept_anims.append(a)
                    seen.add(target_name)
                    break
    gltf["animations"] = kept_anims

# 2. Collect all referenced meshes
used_meshes = sorted(set(n["mesh"] for n in nodes if "mesh" in n))
mesh_remap = {old_i: new_i for new_i, old_i in enumerate(used_meshes)}
gltf["meshes"] = [gltf["meshes"][i] for i in used_meshes]
for n in nodes:
    if "mesh" in n:
        n["mesh"] = mesh_remap[n["mesh"]]

# 3. Collect all referenced accessors
used_accessors = set()
for m in gltf.get("meshes", []):
    for p in m.get("primitives", []):
        if "indices" in p:
            used_accessors.add(p["indices"])
        for acc in p.get("attributes", {}).values():
            used_accessors.add(acc)
        for tgt in p.get("targets", []):
            for acc in tgt.values():
                used_accessors.add(acc)
for s in gltf.get("skins", []):
    if "inverseBindMatrices" in s:
        used_accessors.add(s["inverseBindMatrices"])
for a in gltf.get("animations", []):
    for samp in a.get("samplers", []):
        if "input" in samp:
            used_accessors.add(samp["input"])
        if "output" in samp:
            used_accessors.add(samp["output"])

used_accessors = sorted(used_accessors)
acc_remap = {old_i: new_i for new_i, old_i in enumerate(used_accessors)}
gltf["accessors"] = [gltf["accessors"][i] for i in used_accessors]

for m in gltf.get("meshes", []):
    for p in m.get("primitives", []):
        if "indices" in p:
            p["indices"] = acc_remap[p["indices"]]
        for k, acc in list(p.get("attributes", {}).items()):
            p["attributes"][k] = acc_remap[acc]
        for tgt in p.get("targets", []):
            for k, acc in list(tgt.items()):
                tgt[k] = acc_remap[acc]
for s in gltf.get("skins", []):
    if "inverseBindMatrices" in s:
        s["inverseBindMatrices"] = acc_remap[s["inverseBindMatrices"]]
for a in gltf.get("animations", []):
    for samp in a.get("samplers", []):
        if "input" in samp:
            samp["input"] = acc_remap[samp["input"]]
        if "output" in samp:
            samp["output"] = acc_remap[samp["output"]]

# 4. Collect all referenced bufferViews
used_bvs = set()
for acc in gltf.get("accessors", []):
    if "bufferView" in acc:
        used_bvs.add(acc["bufferView"])
    sp = acc.get("sparse")
    if sp:
        if "indices" in sp and "bufferView" in sp["indices"]:
            used_bvs.add(sp["indices"]["bufferView"])
        if "values" in sp and "bufferView" in sp["values"]:
            used_bvs.add(sp["values"]["bufferView"])
for img in gltf.get("images", []):
    if "bufferView" in img:
        used_bvs.add(img["bufferView"])

used_bvs = sorted(used_bvs)
bv_remap = {old_i: new_i for new_i, old_i in enumerate(used_bvs)}

old_bvs = gltf.get("bufferViews", [])
new_bvs = []
new_bin_parts = []
cur_offset = 0

for old_i in used_bvs:
    bv = dict(old_bvs[old_i])
    old_off = bv.get("byteOffset", 0)
    blen = bv["byteLength"]
    pad = (4 - (cur_offset % 4)) % 4
    if pad:
        new_bin_parts.append(b"\x00" * pad)
        cur_offset += pad
    bv["byteOffset"] = cur_offset
    bv["buffer"] = 0
    new_bvs.append(bv)
    new_bin_parts.append(bin_data[old_off : old_off + blen])
    cur_offset += blen

pad_end = (4 - (cur_offset % 4)) % 4
if pad_end:
    new_bin_parts.append(b"\x00" * pad_end)
    cur_offset += pad_end

new_bin = b"".join(new_bin_parts)
gltf["bufferViews"] = new_bvs
gltf["buffers"] = [{"byteLength": len(new_bin)}]

for acc in gltf.get("accessors", []):
    if "bufferView" in acc:
        acc["bufferView"] = bv_remap[acc["bufferView"]]
    sp = acc.get("sparse")
    if sp:
        if "indices" in sp and "bufferView" in sp["indices"]:
            sp["indices"]["bufferView"] = bv_remap[sp["indices"]["bufferView"]]
        if "values" in sp and "bufferView" in sp["values"]:
            sp["values"]["bufferView"] = bv_remap[sp["values"]["bufferView"]]
for img in gltf.get("images", []):
    if "bufferView" in img:
        img["bufferView"] = bv_remap[img["bufferView"]]

# 5. Write compacted GLB
json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
json_pad = (4 - (len(json_bytes) % 4)) % 4
json_bytes += b" " * json_pad

total_size = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
with open(GLB_PATH, "wb") as f:
    f.write(struct.pack("<4sII", b"glTF", 2, total_size))
    f.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
    f.write(json_bytes)
    f.write(struct.pack("<I4s", len(new_bin), b"BIN\x00"))
    f.write(new_bin)

# 6. Verify distinct geometry hashes for Head_*, Brows_*, Lids_*, Lashes_*
def pos_hash(node_name):
    n = nodes_by_name.get(node_name)
    if not n or "mesh" not in n:
        return None
    m = gltf["meshes"][n["mesh"]]
    acc_i = m["primitives"][0]["attributes"]["POSITION"]
    acc = gltf["accessors"][acc_i]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    raw = new_bin[off : off + acc["count"] * 12]
    return hashlib.md5(raw).hexdigest()[:10]

size_mb = round(os.path.getsize(GLB_PATH) / (1024 * 1024), 2)
nodes_by_name = {n.get("name"): n for n in gltf.get("nodes", []) if n.get("name")}
head_names = sorted([k for k in nodes_by_name if k.startswith("Head_") and "mesh" in nodes_by_name[k]])
brow_names = sorted([k for k in nodes_by_name if k.startswith("Brows_") and "mesh" in nodes_by_name[k]])
lid_names = sorted([k for k in nodes_by_name if k.startswith("Lids_") and "mesh" in nodes_by_name[k]])
lash_names = sorted([k for k in nodes_by_name if k.startswith("Lashes_") and "mesh" in nodes_by_name[k]])

head_hashes = {k: pos_hash(k) for k in head_names}
brow_hashes = {k: pos_hash(k) for k in brow_names}
lid_hashes = {k: pos_hash(k) for k in lid_names}
lash_hashes = {k: pos_hash(k) for k in lash_names}

oval_m = gltf["meshes"][nodes_by_name["Head_oval"]["mesh"]]
sk_names = oval_m.get("extras", {}).get("targetNames", [])

print(json.dumps({
    "glb_path": GLB_PATH,
    "size_mb": size_mb,
    "unique_head_meshes": len(set(head_hashes.values())),
    "head_count": len(head_names),
    "unique_brow_meshes": len(set(brow_hashes.values())),
    "unique_lid_meshes": len(set(lid_hashes.values())),
    "unique_lash_meshes": len(set(lash_hashes.values())),
    "shape_keys": sk_names,
    "animations": [a.get("name") for a in gltf.get("animations", [])],
    "body_regions": len([k for k in nodes_by_name if k.startswith("Body_")]),
    "sockets": sorted([k for k in nodes_by_name if k.startswith("Socket_")]),
}, indent=2))
