import sys

import bmesh
import bpy
import numpy as np


def islands(bm):
    found = {}
    count = 0
    for face in bm.faces:
        if face.index in found:
            continue
        found[face.index] = count
        stack = [face]
        while stack:
            for edge in stack.pop().edges:
                if edge.seam:
                    continue
                for near in edge.link_faces:
                    if near.index not in found:
                        found[near.index] = count
                        stack.append(near)
        count += 1
    return np.array([found[i] for i in range(len(bm.faces))])


def main():
    source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
    data = np.load(source)
    panel = data["panel"].astype(int)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("cloth")
    mesh.from_pydata(data["v"].tolist(), [], data["f"].tolist())
    mesh.update()
    obj = bpy.data.objects.new("cloth", mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mesh.uv_layers.new(name="uv")
    cuts = {tuple(sorted(e)) for e in data["cuts"].tolist()} if "cuts" in data else set()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    for edge in bm.edges:
        ends = tuple(sorted(v.index for v in edge.verts))
        edge.seam = len({panel[f.index] for f in edge.link_faces}) > 1 or ends in cuts
    island = islands(bm)
    bm.to_mesh(mesh)
    bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.02)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(mesh.loops) * 2)
    mesh.uv_layers[0].data.foreach_get("uv", uv)
    np.savez(target, uv=uv.reshape(-1, 4, 2), island=island)


if __name__ == "__main__":
    main()
