import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
import crew
import podium_heads

PEOPLE = {"m008": "Business_Male_02", "m020": "Business_Male_03", "f014": "Business_Female_01"}
SIZES = {"body_color": 1024, "body_normal": 1024, "head_color": 512, "opacity_color": 512}
PARTS = ("body", "head", "opacity")
ROUGHNESS = {"body": 0.78, "head": 0.55, "opacity": 0.7}
FEET = ("foot", "ball")


def positions(data):
    spots = np.zeros(len(data.vertices) * 3)
    data.vertices.foreach_get("co", spots)
    return spots.reshape(-1, 3)


def crew_rig():
    arm = crew.character(podium_heads.SOURCE, "Male")["arm"]
    crew.realistic_body(podium_heads.SOURCE, arm)
    for obj in list(bpy.data.objects):
        if obj != arm:
            bpy.data.objects.remove(obj)
    return arm


def weights(body, names):
    table = np.zeros((len(body.data.vertices), len(names)))
    column = {body.vertex_groups[name].index: i for i, name in enumerate(names) if name in body.vertex_groups}
    for vertex in body.data.vertices:
        for entry in vertex.groups:
            if entry.group in column:
                table[vertex.index, column[entry.group]] += entry.weight
    return table / np.maximum(table.sum(axis=1, keepdims=True), 1e-6)


def fitted(body, arm, joints, mapping, tails):
    names = [name for name in mapping if name in body.vertex_groups]
    table = weights(body, names)
    points = positions(body.data)
    place = {b: np.array(arm.matrix_world @ arm.data.bones[q].head_local) for q, b in mapping.items()}
    theirs = {b: np.array(joint) for b, joint in joints.items()}
    hips = mapping["pelvis"]
    size = place[hips][2] / theirs[hips][2]
    moved = np.zeros_like(points)
    for column, name in enumerate(names):
        bone = mapping[name]
        offset = points - theirs[bone]
        out = offset * size
        tail = tails.get(bone)
        if tail in place and not name.startswith("hand_"):
            reach = theirs[tail] - theirs[bone]
            long = np.linalg.norm(reach)
            way = reach / long
            stretch = np.linalg.norm(place[tail] - place[bone]) / long
            out += np.outer(offset @ way, way) * (stretch - size)
        moved += table[:, column : column + 1] * (place[bone] + out)
    feet = np.array([name.startswith(FEET) for name in names])
    share = table[:, feet].sum(axis=1)
    ankle = place[mapping["foot_l"]][2]
    low = moved[share > 0.5, 2].min()
    under = share * np.clip(ankle - moved[:, 2], 0, None)
    moved[:, 2] += under * (1 - ankle / (ankle - low))
    body.data.vertices.foreach_set("co", moved.ravel())
    return moved


def dressed(source, person, arm, look):
    plain = crew.import_fbx
    crew.import_fbx = podium_heads.wearing(look)
    objects = crew.import_fbx(source / person / f"{person}_facial.fbx")
    crew.import_fbx = plain
    bip = next(o for o in objects if o.type == "ARMATURE")
    body = next(o for o in objects if o.type == "MESH")
    mapping, child, tails = crew.bip_bones()
    joints = crew.align_pose(bip, arm, mapping, child)
    crew.bake_pose(body)
    crew.rebind(body, arm, mapping)
    for obj in objects:
        if obj != body:
            bpy.data.objects.remove(obj)
    return body, fitted(body, arm, joints, mapping, tails)


def picture(source, person, code, kind):
    path = source / person / f"{code}_{kind}.tga"
    image = bpy.data.images.load(str(path))
    image.scale(SIZES[kind], SIZES[kind])
    if kind.endswith("normal"):
        image.colorspace_settings.name = "Non-Color"
    return image


def cloth(source, person, code, part):
    mat = bpy.data.materials.new(f"official {part}")
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = ROUGHNESS[part]
    colour = nodes.new("ShaderNodeTexImage")
    colour.image = picture(source, person, code, f"{part}_color")
    links.new(colour.outputs["Color"], bsdf.inputs["Base Color"])
    if part == "opacity":
        cut = nodes.new("ShaderNodeMath")
        cut.operation = "GREATER_THAN"
        cut.inputs[1].default_value = 0.4
        links.new(colour.outputs["Alpha"], cut.inputs[0])
        links.new(cut.outputs["Value"], bsdf.inputs["Alpha"])
    if part == "body":
        relief = nodes.new("ShaderNodeTexImage")
        relief.image = picture(source, person, code, "body_normal")
        bend = nodes.new("ShaderNodeNormalMap")
        links.new(relief.outputs["Color"], bend.inputs["Color"])
        links.new(bend.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def part_of(body, code, part, looks):
    obj = crew.copy_object(body, f"official-{code}-{part}")
    slots = [slot.material.name if slot.material else "" for slot in body.material_slots]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    spot = bm.verts.layers.int.new("spot")
    for vertex in bm.verts:
        vertex[spot] = vertex.index
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not slots[f.material_index].startswith(f"{code}_{part}")], context="FACES")
    for face in bm.faces:
        face.smooth = True
        face.material_index = 0
    kept = np.array([vertex[spot] for vertex in bm.verts], int)
    bm.verts.layers.int.remove(bm.verts.layers.int["spot"])
    bm.to_mesh(obj.data)
    bm.free()
    if not len(kept):
        bpy.data.objects.remove(obj)
        return None
    for layer in list(obj.data.uv_layers)[1:]:
        obj.data.uv_layers.remove(layer)
    if part != "body":
        obj.shape_key_add(name="Basis")
        for name, spots in looks.items():
            key = obj.shape_key_add(name=name)
            key.data.foreach_set("co", spots[kept].ravel())
            key.value = 0.0
    return obj


def person_of(source, code, person, arm):
    looks = {}
    for look in podium_heads.LOOKS:
        body, looks[look] = dressed(source, person, arm, look)
        bpy.data.objects.remove(body)
    body, _ = dressed(source, person, arm, None)
    made = []
    for part in PARTS:
        obj = part_of(body, code, part, looks)
        if obj is None:
            continue
        obj.data.materials.clear()
        obj.data.materials.append(cloth(source, person, code, part))
        obj.parent = arm
        obj.matrix_world = Matrix.Identity(4)
        made.append(obj)
    bpy.data.objects.remove(body)
    return made


def main():
    source, target, *wanted = sys.argv[sys.argv.index("--") + 1 :]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm = crew_rig()
    made = [obj for code in wanted or PEOPLE for obj in person_of(Path(source).resolve(), code, PEOPLE[code], arm)]
    for obj in made:
        spots = positions(obj.data)
        print(obj.name, len(obj.data.polygons), spots.min(axis=0).round(3), spots.max(axis=0).round(3))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_yup=True, export_morph=True, export_morph_normal=False, export_image_format="WEBP", export_image_quality=84, use_selection=True, export_animations=False)
    print("officials", Path(target).stat().st_size)


if __name__ == "__main__":
    main()
