import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import crew

SOURCE = Path("content/tracks/hill-country/source/crew").resolve()
BODIES = {"m003": "02", "m014": "08", "m024": "10", "m009": "05", "m027": "20", "m012": "14"}
SMILE = {"AK_44_MouthSmileLeft": 1.0, "AK_45_MouthSmileRight": 1.0, "AU_12_LipCornerPuller": 0.9, "AU_06_CheekRaiser": 0.9, "AK_19_EyeSquintLeft": 0.35, "AK_20_EyeSquintRight": 0.35, "AU_02_OuterBrowRaiser": 0.4}
LOOKS = {
    "joy": SMILE | {"AK_48_MouthUpperUpLeft": 0.2, "AK_49_MouthUpperUpRight": 0.2, "AK_34_MouthLowerDownLeft": 0.3, "AK_35_MouthLowerDownRight": 0.3, "AK_25_JawOpen": 0.34},
    "blink": {"AK_09_EyeBlinkLeft": 1.0, "AK_10_EyeBlinkRight": 1.0},
    "roar": SMILE | {"AK_48_MouthUpperUpLeft": 0.4, "AK_49_MouthUpperUpRight": 0.4, "AK_34_MouthLowerDownLeft": 0.5, "AK_35_MouthLowerDownRight": 0.5, "AK_25_JawOpen": 0.85, "AK_03_BrowInnerUp": 0.3},
}
NECK_BLEND = (-0.03, 0.03)
CAP_ABOVE_EYES = 0.05
CAP_GAP = 0.005
CAP_CROWN = 0.012
CAP_SQUARE = 2.5
CAP_BAND = 0.05
CAP_COVER = 0.014
CAP_DROP = 0.032
CAP_RINGS = 12
CAP_SPOKES = 48
GUESTS = {"m009", "m012", "m027"}
BRIM_LENGTH = 0.07
BRIM_HALF = math.radians(66)
BRIM_COLUMNS = 24
BRIM_ROWS = 6
BRIM_DROOP = 0.15
BRIM_LIFT = 0.012
BRIM_THICKNESS = 0.003
SPOT = "spot"


def head_of(arm, joint):
    return crew.bone_head(arm, joint)


def skin_faces(body, code):
    slots = [slot.material.name if slot.material else "" for slot in body.material_slots]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not slots[f.material_index].startswith(f"{code}_head")], context="FACES")
    for face in bm.faces:
        face.smooth = True
        face.material_index = 0
    bm.to_mesh(body.data)
    bm.free()


def skin_material(code):
    mat = bpy.data.materials.new(f"driver skin {code}")
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.55
    image = mat.node_tree.nodes.new("ShaderNodeTexImage")
    picture = next(SOURCE.glob(f"rocketbox_{code}_head_color.*"))
    image.image = bpy.data.images.load(str(picture))
    mat.node_tree.links.new(image.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def neck_share(data, neck, head):
    layer = data.attributes.new("_NECK", "FLOAT", "POINT")
    middle = head.z - neck.z
    for vertex in data.vertices:
        t = (vertex.co.z + middle * 0.35 - NECK_BLEND[0]) / (NECK_BLEND[1] - NECK_BLEND[0])
        layer.data[vertex.index].value = 1.0 - max(0.0, min(1.0, t))


def cap_floor(line, y, reach):
    front = max(0.0, min(1.0, -y / reach))
    return line - CAP_DROP * (1 - front)


def crown(data, line):
    band = np.array([v.co for v in data.vertices if line - CAP_DROP < v.co.z < line + CAP_BAND])
    top = max(v.co.z for v in data.vertices)
    centre = Vector((0.0, (band[:, 1].min() + band[:, 1].max()) / 2, line))
    half = np.array([abs(band[:, 0]).max() + CAP_GAP, (band[:, 1].max() - band[:, 1].min()) / 2 + CAP_GAP, top - line + CAP_CROWN])
    turns = np.linspace(-math.pi, math.pi, CAP_SPOKES + 1)
    tilts = np.linspace(0, math.pi / 2, CAP_RINGS + 1)
    points = np.zeros((len(tilts), len(turns), 3))
    for i, tilt in enumerate(tilts):
        for j, turn in enumerate(turns):
            way = np.array([math.sin(turn) * math.cos(tilt), -math.cos(turn) * math.cos(tilt), math.sin(tilt)])
            reach = (abs(way / half) ** CAP_SQUARE).sum() ** (-1 / CAP_SQUARE)
            spot = np.array(centre) + way * reach
            spot[2] += (cap_floor(line, spot[1] - centre.y, half[1]) - line) * math.cos(tilt) ** 2
            points[i, j] = spot
    return points, turns, centre.y, half[1]


def open_top(data, line, middle, reach):
    bm = bmesh.new()
    bm.from_mesh(data)
    hidden = [f for f in bm.faces if all(v.co.z > cap_floor(line, v.co.y - middle, reach) + CAP_COVER for v in f.verts)]
    bmesh.ops.delete(bm, geom=hidden, context="FACES")
    bm.to_mesh(data)
    bm.free()


def wearing(look):
    plain = crew.import_fbx

    def load(path):
        objects = plain(path)
        body = next(o for o in objects if o.type == "MESH")
        keys = body.data.shape_keys.key_blocks
        spots = np.zeros(len(body.data.vertices) * 3)
        keys[0].data.foreach_get("co", spots)
        moved = spots.copy()
        for name, share in LOOKS.get(look, {}).items():
            shape = np.zeros_like(spots)
            next(k for k in keys if name in k.name).data.foreach_get("co", shape)
            moved += (shape - spots) * share
        body.shape_key_clear()
        body.data.vertices.foreach_set("co", moved)
        return objects

    return load


def scan(code, look):
    plain = crew.import_fbx
    arm = crew.character(SOURCE, "Male")["arm"]
    crew.BODY_FBX = f"rocketbox_male_adult_{BODIES[code]}_facial.fbx"
    crew.import_fbx = wearing(look)
    body, centre, *_ = crew.realistic_body(SOURCE, arm)
    crew.import_fbx = plain
    neck, head = head_of(arm, "neck_01"), head_of(arm, "Head")
    skin_faces(body, code)
    body.data.transform(Matrix.Translation(-head))
    line = centre.z - crew.HELMET_ABOVE_EYES + CAP_ABOVE_EYES - head.z
    return body, neck, head, line


def add_looks(obj, looks):
    kept = np.zeros(len(obj.data.vertices), np.int32)
    obj.data.attributes[SPOT].data.foreach_get("value", kept)
    obj.data.attributes.remove(obj.data.attributes[SPOT])
    obj.shape_key_add(name="Basis")
    for name, spots in looks.items():
        key = obj.shape_key_add(name=name)
        key.data.foreach_set("co", spots[kept].ravel())
        key.value = 0.0


def grid_faces(base, rows, columns, back=False):
    faces = []
    for row in range(rows):
        for column in range(columns):
            a = base + row * (columns + 1) + column
            quad = (a, a + 1, a + columns + 2, a + columns + 1)
            faces.append(quad[::-1] if back else quad)
    return faces


def cap_mesh(name, data, line):
    points, turns, middle, reach = crown(data, line)
    open_top(data, line, middle, reach)
    vertices = [tuple(p) for p in points.reshape(-1, 3)]
    uvs = [(0.5 + turn / (2 * math.pi), 0.25 + 0.75 * ring / CAP_RINGS) for ring in range(CAP_RINGS + 1) for turn in turns]
    faces = grid_faces(0, CAP_RINGS, CAP_SPOKES)
    inside = len(vertices)
    vertices += [(x * 0.985, y * 0.985, z + 0.001) for x, y, z in vertices[: (CAP_SPOKES + 1) * 3]]
    uvs += [(0.5, 0.3)] * ((CAP_SPOKES + 1) * 3)
    faces += grid_faces(inside, 2, CAP_SPOKES, True)
    rim = points[0]
    for layer in (0.0, -BRIM_THICKNESS):
        base = len(vertices)
        for row in range(BRIM_ROWS + 1):
            out = row / BRIM_ROWS
            for column in range(BRIM_COLUMNS + 1):
                across = 2 * column / BRIM_COLUMNS - 1
                turn = across * BRIM_HALF
                x, y, z = (np.interp(turn, turns, rim[:, axis]) for axis in range(3))
                edge = max(0.0, 1 - across**2) ** 0.5
                droop = BRIM_DROOP * (x * x / 0.09) * out - BRIM_LIFT * out * edge
                vertices.append((x * (1 + 0.03 * out), y + 0.004 - out * BRIM_LENGTH * edge, z + 0.003 - droop + layer))
                uvs.append((column / BRIM_COLUMNS, 0.22 * (1 - out)))
        faces += grid_faces(base, BRIM_ROWS, BRIM_COLUMNS, layer == 0.0)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    uv = mesh.uv_layers.new(name="UVMap")
    for polygon in mesh.polygons:
        polygon.use_smooth = True
        for loop in polygon.loop_indices:
            uv.data[loop].uv = uvs[mesh.loops[loop].vertex_index]
    mesh.materials.append(bpy.data.materials.get("driver cap") or bpy.data.materials.new("driver cap"))
    return mesh


def bust(code):
    looks = {}
    for look in LOOKS:
        data = scan(code, look)[0].data
        spots = np.zeros(len(data.vertices) * 3)
        data.vertices.foreach_get("co", spots)
        looks[look] = spots.reshape(-1, 3)
    body, neck, head, line = scan(code, None)
    data = body.data
    neck_share(data, neck, head)
    data.attributes.new(SPOT, "INT", "POINT").data.foreach_set("value", np.arange(len(data.vertices), dtype=np.int32))
    data.materials.clear()
    data.materials.append(skin_material(code))
    for layer in list(data.uv_layers)[1:]:
        data.uv_layers.remove(layer)
    faces = [bpy.data.objects.new(f"head-{code}", data)]
    if code in GUESTS:
        faces.append(bpy.data.objects.new(f"guest-{code}", data.copy()))
    made = [*faces, bpy.data.objects.new(f"cap-{code}", cap_mesh(f"cap-{code}", data, line))]
    for face in faces:
        add_looks(face, looks)
    for obj in list(bpy.data.objects):
        if obj not in KEPT and obj not in made:
            bpy.data.objects.remove(obj)
    for obj in made:
        bpy.context.scene.collection.objects.link(obj)
        KEPT.append(obj)


KEPT = []


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for code in argv[1:] or BODIES:
        bust(code)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=argv[0], export_format="GLB", export_yup=True, export_attributes=True, export_morph=True, export_morph_normal=False, export_image_format="WEBP", export_image_quality=86, use_selection=True, export_animations=False)
    print(argv[0], [(o.name, len(o.data.polygons)) for o in KEPT])


if __name__ == "__main__":
    main()
