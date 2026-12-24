import sys
from pathlib import Path

import bpy
import numpy as np

BONES = (
    "Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head",
    "L Clavicle", "L UpperArm", "L Forearm", "L Hand",
    "R Clavicle", "R UpperArm", "R Forearm", "R Hand",
    "L Thigh", "L Calf", "L Foot", "R Thigh", "R Calf", "R Foot",
)


def plain(name):
    return name.split(" ", 1)[-1] if name.startswith("Bip") else name


def kept_bone(bone):
    while bone:
        name = plain(bone.name)
        if name in BONES:
            return BONES.index(name)
        bone = bone.parent
    return 0


def fresh_import(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path))
    armature = next(item for item in bpy.data.objects if item.type == "ARMATURE")
    meshes = [item for item in bpy.data.objects if item.type == "MESH"]
    return armature, meshes


def avatar(path, out):
    armature, meshes = fresh_import(path)
    mesh = max(meshes, key=lambda item: len(item.data.vertices))
    owner = {bone.name: kept_bone(bone) for bone in armature.data.bones}
    data = mesh.data
    data.calc_loop_triangles()
    world = np.array(mesh.matrix_world)
    points = np.empty(len(data.vertices) * 3, np.float32)
    data.vertices.foreach_get("co", points)
    points = points.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]
    weights = np.zeros((len(points), len(BONES)), np.float32)
    names = [group.name for group in mesh.vertex_groups]
    for vertex in data.vertices:
        for member in vertex.groups:
            weights[vertex.index, owner.get(names[member.group], 0)] += member.weight
    corners = len(data.loops)
    uv = np.empty(corners * 2, np.float32)
    data.uv_layers.active.data.foreach_get("uv", uv)
    loops = np.empty(corners, np.int32)
    data.loops.foreach_get("vertex_index", loops)
    count = len(data.loop_triangles)
    triangles = np.empty(count * 3, np.int32)
    data.loop_triangles.foreach_get("loops", triangles)
    material = np.empty(count, np.int32)
    data.loop_triangles.foreach_get("material_index", material)
    normals = np.empty(corners * 3, np.float32)
    data.corner_normals.foreach_get("vector", normals)
    turn = np.linalg.inv(world[:3, :3])
    normals = normals.reshape(-1, 3) @ turn
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    known = {plain(bone.name): bone for bone in armature.data.bones}
    rest = [armature.matrix_world @ known[name].matrix_local for name in BONES]
    np.savez(
        out,
        points=points,
        weights=weights,
        uv=uv.reshape(-1, 2),
        loops=loops,
        triangles=triangles.reshape(-1, 3),
        material=material,
        materials=[item.name for item in data.materials],
        normals=normals,
        joints=np.array([matrix.to_translation()[:] for matrix in rest], np.float32),
        turns=np.array([matrix.to_quaternion()[:] for matrix in rest], np.float32),
    )
    print("avatar", path.stem, len(points), count, flush=True)


def clip(path, out):
    armature, _ = fresh_import(path)
    first, last = (int(value) for value in armature.animation_data.action.frame_range)
    turns = np.zeros((last - first + 1, len(BONES), 4), np.float32)
    places = np.zeros((last - first + 1, len(BONES), 3), np.float32)
    known = {plain(bone.name): bone for bone in armature.pose.bones}
    bones = [known[name] for name in BONES]
    for frame in range(first, last + 1):
        bpy.context.scene.frame_set(frame)
        for index, bone in enumerate(bones):
            matrix = armature.matrix_world @ bone.matrix
            turns[frame - first, index] = matrix.to_quaternion()[:]
            places[frame - first, index] = matrix.to_translation()[:]
    np.savez(out, turns=turns, places=places)
    print("clip", path.stem, len(turns), flush=True)


def main():
    source, out = (Path(value) for value in sys.argv[sys.argv.index("--") + 1 :][:2])
    for name in ("avatars", "clips"):
        (out / name).mkdir(parents=True, exist_ok=True)
    for folder in sorted((source / "avatars").iterdir()):
        path = folder / f"{folder.name}.fbx"
        target = out / "avatars" / f"{folder.name}.npz"
        if path.exists() and not target.exists():
            avatar(path, target)
    for path in sorted((source / "anims").rglob("*.fbx")):
        target = out / "clips" / f"{path.stem}.npz"
        if not target.exists():
            clip(path, target)


if __name__ == "__main__":
    main()
