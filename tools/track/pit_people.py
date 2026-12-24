import base64
import json
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from crew import along, apply_pose, character, copy_object, decimate, keep_vertices, primitive, stand, tailor, use_action

HAND = 0.69
NECK = {"Male": 1.532, "Female": 1.5}
OVERLAP = 0.012
TUCK = 0.03
SHOE = 0.11
WAIST = 0.99
SHORTS = 0.5
SLEEVE = 0.35
ARM_ABOVE = 1.2
CLOTH_RATIO = 0.1
SKIN_RATIO = 0.13
HAIR_RATIO = 0.16
CUP = (0.03, 0.044, 0.05)
COLLAR = 0.085
HEM = (0.94, 1.0, 1.3)
LOOSE = 0.032
WELD = 0.0004
SCALP = 0.011
SHADE_ONE = 100
TAGS = ("shirt", "sleeve", "trousers", "shin", "shoe", "skin", "hair", "headset")
DESK = {"hips": (0, 0, 0.8), "lean": 9, "foot.L": (0.36, 0.13, 0.3), "foot.R": (0.33, -0.14, 0.3), "toe.L": 12, "toe.R": 12}
POSES = {
    "typing": ("Male", {**DESK, "hand.L": (0.44, 0.17, 1.05), "hand.R": (0.44, -0.17, 1.05)}),
    "calling": ("Male", {**DESK, "lean": 3, "twist": -14, "hand.L": (0.42, 0.22, 1.05), "hand.R": (0.16, -0.12, 1.42), "elbow.R": (0.2, -0.7, -1)}),
    "reading": ("Male", {**DESK, "lean": 15, "twist": 11, "hand.L": (0.46, 0.26, 1.05), "hand.R": (0.38, -0.06, 1.06)}),
    "noting": ("Female", {**DESK, "lean": 12, "hand.L": (0.4, 0.16, 1.05), "hand.R": (0.43, -0.12, 1.06)}),
    "folded": ("Male", stand(lean=1, **{"hand.L": (0.215, -0.07, 1.23), "hand.R": (0.235, 0.05, 1.18), "elbow.L": (-0.2, 1, -0.4), "elbow.R": (-0.2, -1, -0.4), "foot.L": (0.06, 0.15, 0)})),
    "leaning": ("Male", stand(hips=(-0.12, 0, 0.92), lean=19, **{"hand.L": (0.36, 0.2, 1.1), "hand.R": (0.36, -0.14, 1.1), "elbow.L": (-0.3, 0.9, -0.6), "elbow.R": (-0.3, -0.9, -0.6), "foot.R": (-0.24, -0.12, 0)})),
    "watching": ("Female", stand(lean=2, **{"hand.L": (0.24, 0.1, 1.12), "hand.R": (0.05, -0.27, 0.86), "elbow.L": (-0.2, 0.9, -0.7), "foot.R": (-0.08, -0.13, 0)})),
}


def bare(co, neck, slack=0.0):
    return abs(co.x) > HAND + slack or co.z > neck + slack + max(0.0, abs(co.x) - COLLAR) * 1.4


def weld(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD)
    bm.to_mesh(obj.data)
    bm.free()


def loosen(obj):
    low, full, high = HEM
    for vert in obj.data.vertices:
        co = vert.co
        if abs(co.x) > SLEEVE or not low < co.z < high:
            continue
        share = min(1.0, (co.z - low) / (full - low), (high - co.z) / (high - full) * 1.6)
        out = Vector((co.x, co.y - 0.01, 0)).normalized()
        co += out * LOOSE * share


def on_scalp(co, crown):
    if co.y > 0.035:
        return co.z > crown - 0.185
    if co.y > -0.01:
        return co.z > crown - 0.11
    return co.z > crown - 0.066 + max(0.0, -co.y - 0.03) * 0.3


def scalp(body, bun):
    hair = copy_object(body, "hair")
    crown = max(vert.co.z for vert in hair.data.vertices)
    keep_vertices(hair, lambda co: on_scalp(co, crown))
    for vert in hair.data.vertices:
        vert.co += vert.normal * SCALP
    if bun:
        bm = bmesh.new()
        bm.from_mesh(hair.data)
        primitive(bm, "sphere", Matrix.Translation((0, 0.12, 1.72)) @ Matrix.Diagonal((0.045, 0.04, 0.045, 1)), u=14, v=10)
        bm.to_mesh(hair.data)
        bm.free()
    return hair


def seams(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for height in (SHOE, SHORTS, WAIST):
        geometry = [*bm.verts, *bm.edges, *bm.faces]
        bmesh.ops.bisect_plane(bm, geom=geometry, dist=1e-4, plane_co=(0, 0, height), plane_no=(0, 0, 1))
    bm.to_mesh(obj.data)
    bm.free()


def body_tag(centre, neck):
    if bare(centre, neck):
        return "skin"
    if centre.z < SHOE:
        return "shoe"
    if centre.z > ARM_ABOVE:
        return "sleeve" if abs(centre.x) > SLEEVE else "shirt"
    if centre.z > WAIST:
        return "shirt"
    return "trousers" if centre.z > SHORTS else "shin"


def shades(obj, image):
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    light = pixels.reshape(height, width, 4)[..., :3].mean(2)
    layer = obj.data.uv_layers.active.data
    out = np.ones(len(obj.data.vertices))
    for loop in obj.data.loops:
        u, v = layer[loop.index].uv
        out[loop.vertex_index] = light[min(height - 1, int(v % 1 * height)), min(width - 1, int(u % 1 * width))]
    return out / np.median(out)


def headset(head):
    bm = bmesh.new()
    side = np.array([co.x for co in head if 0.0 < co.z - 1.6 < 0.06]).max()
    centre = Vector((0, 0.012, 1.655))
    for sign in (-1, 1):
        primitive(bm, "sphere", Matrix.Translation(centre + Vector((sign * (side + 0.008), 0, 0))) @ Matrix.Diagonal((*CUP, 1)), u=10, v=7)
    crown = max(co.z for co in head) + 0.012
    arc = [centre + Vector((-np.cos(t) * (side + 0.012), 0, np.sin(t) * (crown - centre.z))) for t in np.linspace(0.15, np.pi - 0.15, 9)]
    boom = [centre + Vector((side + 0.02, -0.02, -0.03)), centre + Vector((side * 0.9, -0.09, -0.07)), centre + Vector((0.03, -0.145, -0.085))]
    for path, radius in ((arc, 0.011), (boom, 0.005)):
        for start, end in zip(path, path[1:]):
            matrix, length = along(start, end)
            primitive(bm, "cone", matrix, u=6, r0=radius, r1=radius, depth=length * 1.1)
    data = bpy.data.meshes.new("headset")
    bm.to_mesh(data)
    bm.free()
    obj = bpy.data.objects.new("headset", data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def weighted_to_head(obj, arm):
    group = obj.vertex_groups.new(name="Head")
    group.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    modifier = obj.modifiers.new("rig", "ARMATURE")
    modifier.object = arm


def figure(source, gender):
    parts = character(source, gender)
    arm, body = parts["arm"], parts["body"]
    neck = NECK[gender]
    weld(body)
    cloth = copy_object(body, "cloth")
    tailor(cloth, arm)
    loosen(cloth)
    keep_vertices(cloth, lambda co: not bare(co, neck, OVERLAP))
    skin = copy_object(body, "skin")
    keep_vertices(skin, lambda co: bare(co, neck, -TUCK))
    hair = scalp(body, gender == "Female")
    decimate(cloth, CLOTH_RATIO)
    seams(cloth)
    decimate(skin, SKIN_RATIO)
    decimate(hair, HAIR_RATIO)
    colour = next(node.image for node in body.data.materials[0].node_tree.nodes if node.type == "TEX_IMAGE" and "Normal" not in node.image.name and "Rough" not in node.image.name)
    lights = {"skin": shades(skin, colour)}
    ears = headset([v.co for v in skin.data.vertices if v.co.z > neck])
    weighted_to_head(ears, arm)
    head = hair.vertex_groups["Head"].index
    for vert in hair.data.vertices:
        if not vert.groups:
            hair.vertex_groups[head].add([vert.index], 1.0, "REPLACE")
    pieces = [(cloth, None), (skin, "skin"), (hair, "hair"), (ears, "headset")]
    tags = {
        obj.name: [TAGS.index(tag or body_tag(polygon.center, neck)) for polygon in obj.data.polygons]
        for obj, tag in pieces
    }
    for obj in (body, parts["eyes"], parts["brows"]):
        bpy.data.objects.remove(obj)
    return arm, pieces, tags, lights


def baked(pieces, tags, lights):
    graph = bpy.context.evaluated_depsgraph_get()
    vertices, triangles, seen = [], [], {}
    for obj, _ in pieces:
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
        mesh.calc_loop_triangles()
        matrix = obj.matrix_world
        for triangle in mesh.loop_triangles:
            tag = tags[obj.name][triangle.polygon_index]
            corner = []
            for index in triangle.vertices:
                key = (obj.name, index, tag)
                if key not in seen:
                    seen[key] = len(vertices)
                    co = matrix @ mesh.vertices[index].co
                    shade = lights[obj.name][index] if obj.name in lights else 1.0
                    vertices.append((co.x, co.z, -co.y, tag, min(255, shade * SHADE_ONE)))
                corner.append(seen[key])
            triangles.append(corner)
        bpy.data.meshes.remove(mesh)
    return np.array(vertices), np.array(triangles)


def packed(values, kind):
    return base64.b64encode(np.ascontiguousarray(values).astype(kind).tobytes()).decode()


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    output = Path(argv[0] if argv else "content/tracks/pearl-oasis/pit-people.json")
    source = Path("content/tracks/hill-country/source/crew").resolve()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out = {}
    for gender in ("Male", "Female"):
        arm, pieces, tags, lights = figure(source, gender)
        arm.animation_data_create()
        for name, (who, spec) in POSES.items():
            if who != gender:
                continue
            action = bpy.data.actions.new(name)
            arm.animation_data.action = action
            apply_pose(arm, spec, 0)
            use_action(arm, name)
            bpy.context.scene.frame_set(0)
            bpy.context.view_layer.update()
            vertices, triangles = baked(pieces, tags, lights)
            out[name] = {
                "vertices": len(vertices),
                "position": packed(np.round(vertices[:, :3] * 1000), "<i2"),
                "tag": packed(vertices[:, 3], "u1"),
                "shade": packed(np.round(vertices[:, 4]), "u1"),
                "index": packed(triangles, "<u2"),
            }
            low, high = vertices[:, :3].min(0), vertices[:, :3].max(0)
            print(f"{name}: {len(vertices)} vertices, {len(triangles)} triangles, {np.round(low, 2)} to {np.round(high, 2)}")
        for obj, _ in pieces:
            bpy.data.objects.remove(obj)
        bpy.data.objects.remove(arm)
    output.write_text(json.dumps({"tags": TAGS, "figures": out}, indent=2) + "\n")
    print(f"{output}: {output.stat().st_size} bytes")


if __name__ == "__main__":
    main()
