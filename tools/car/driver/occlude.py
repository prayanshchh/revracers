import sys

import bmesh
import bpy
import numpy as np

SAMPLES = 128
LOST = ("glove", "suit")


def place(v):
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1)


def add(name, v, f):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(place(v).tolist(), [], [tuple(dict.fromkeys(q)) for q in f.tolist()])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def main():
    source, target, car = sys.argv[sys.argv.index("--") + 1 :][:3]
    data = np.load(source)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if car != "-":
        bpy.ops.import_scene.gltf(filepath=car)
        for obj in list(bpy.data.objects):
            if obj.type != "MESH" or obj.name.startswith("wheel-"):
                bpy.data.objects.remove(obj)
                continue
            gone = [i for i, m in enumerate(obj.data.materials) if m and m.name.split(".")[0] in LOST]
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in gone], context="FACES")
            bm.to_mesh(obj.data)
            bm.free()
    main_part = add("target", data["v0"], data["f0"])
    k = 1
    while f"v{k}" in data:
        add(f"part{k}", data[f"v{k}"], data[f"f{k}"])
        k += 1
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.world = bpy.data.worlds.new("world")
    scene.world.light_settings.distance = float(data["distance"])
    layer = main_part.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
    main_part.data.color_attributes.active_color = layer
    main_part.data.materials.append(bpy.data.materials.new("plain"))
    bpy.ops.object.select_all(action="DESELECT")
    main_part.select_set(True)
    bpy.context.view_layer.objects.active = main_part
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    colour = np.empty(len(main_part.data.vertices) * 4, np.float32)
    layer.data.foreach_get("color", colour)
    np.savez(target, ao=colour.reshape(-1, 4)[:, 0])


if __name__ == "__main__":
    main()
