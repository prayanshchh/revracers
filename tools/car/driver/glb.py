import json
import struct

import numpy as np

FLOAT, SHORT, BYTE, INT = 5126, 5123, 5121, 5125
KINDS = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}
GRIDS = {"POSITION": 2.0**-15, "NORMAL": 2.0**-9, "TEXCOORD_0": 2.0**-14}


class Writer:
    def __init__(self):
        self.blob = bytearray()
        self.views = []
        self.accessors = []
        self.meshes = []
        self.materials = []
        self.nodes = []

    def store(self, array, component, target=None, normalized=False):
        array = np.ascontiguousarray(array)
        while len(self.blob) % 4:
            self.blob.append(0)
        view = {"buffer": 0, "byteOffset": len(self.blob), "byteLength": array.nbytes}
        if target:
            view["target"] = target
        self.blob += array.tobytes()
        self.views.append(view)
        width = 1 if array.ndim == 1 else array.shape[1]
        entry = {"bufferView": len(self.views) - 1, "componentType": component, "count": len(array), "type": KINDS[width]}
        if normalized:
            entry["normalized"] = True
        if component == FLOAT and width == 3:
            entry["min"] = array.min(axis=0).tolist()
            entry["max"] = array.max(axis=0).tolist()
        self.accessors.append(entry)
        return len(self.accessors) - 1

    def material(self, name):
        names = [m["name"] for m in self.materials]
        if name not in names:
            self.materials.append({"name": name, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.9}})
            return len(self.materials) - 1
        return names.index(name)

    def mesh(self, name, material, index, joints, weights, extra, **attributes):
        table = {}
        for semantic, values in attributes.items():
            grid = GRIDS[semantic]
            table[semantic] = self.store((np.round(values / grid) * grid).astype(np.float32), FLOAT, 34962)
        table["JOINTS_0"] = self.store(joints.astype(np.uint8), BYTE, 34962)
        table["WEIGHTS_0"] = self.store(weights.astype(np.uint8), BYTE, 34962, normalized=True)
        for semantic, values in extra.items():
            table[semantic] = self.store(np.round(np.clip(values, 0, 1) * 255).astype(np.uint8), BYTE, 34962, normalized=True)
        kind = (np.uint16, SHORT) if index.max() < 65535 else (np.uint32, INT)
        primitive = {"attributes": table, "indices": self.store(index.reshape(-1).astype(kind[0]), kind[1], 34963), "material": self.material(material)}
        self.meshes.append({"name": name, "primitives": [primitive]})
        return len(self.meshes) - 1

    def write(self, path, skins, roots):
        document = {
            "asset": {"version": "2.0", "generator": "tools/car/driver"},
            "scene": 0,
            "scenes": [{"nodes": roots}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "accessors": self.accessors,
            "bufferViews": self.views,
            "skins": skins,
            "buffers": [{"byteLength": len(self.blob)}],
        }
        text = json.dumps(document, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        blob = bytes(self.blob) + b"\0" * (-len(self.blob) % 4)
        size = 12 + 8 + len(text) + 8 + len(blob)
        path.write_bytes(struct.pack("<4sII", b"glTF", 2, size) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


def quantized(weights):
    order = np.argsort(-weights, axis=1)[:, :4]
    top = np.take_along_axis(weights, order, axis=1)
    top = top / top.sum(axis=1, keepdims=True)
    whole = np.floor(top * 255).astype(int)
    whole[:, 0] += 255 - whole.sum(axis=1)
    return np.where(whole > 0, order, 0), whole


def triangles(faces):
    a = faces[:, [0, 1, 2]]
    b = faces[:, [0, 2, 3]]
    out = np.concatenate([a, b])
    return out[(out[:, 0] != out[:, 1]) & (out[:, 1] != out[:, 2]) & (out[:, 0] != out[:, 2])]


def split(faces, uv):
    index = faces.reshape(-1)
    keys = np.round(uv.reshape(-1, 2) * 64).astype(np.int64)
    table = np.stack([index, keys[:, 0], keys[:, 1]], axis=1)
    unique, first, inverse = np.unique(table, axis=0, return_index=True, return_inverse=True)
    return index[first], uv.reshape(-1, 2)[first], inverse.reshape(-1, 4)


def ordered(index, count):
    seen = np.full(count, -1)
    flat = index.reshape(-1)
    unique, first = np.unique(flat, return_index=True)
    order = unique[np.argsort(first)]
    seen[order] = np.arange(len(order))
    return seen[index], order
