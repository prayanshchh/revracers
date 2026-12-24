import bpy
import numpy as np
from crew_layout import SIZE

CAGE = 0.016
REACH = 0.045
SHADE_REACH = 0.22
SHADE_SAMPLES = 24
SLOPE = 1180.0
RELIEF = 0.85
CAVITY = 90.0


def canvas(name, colour):
    image = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, is_data=True)
    image.generated_color = colour
    return image


def baked(low, fine, kind, image):
    scene = bpy.context.scene
    node_material = bpy.data.materials.new(f"bake {kind}")
    nodes = node_material.node_tree.nodes
    target = nodes.new("ShaderNodeTexImage")
    target.image = image
    nodes.active = target
    low.data.materials.clear()
    low.data.materials.append(node_material)
    low.data.polygons.foreach_set("material_index", [0] * len(low.data.polygons))
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    for obj in fine:
        obj.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bake = scene.render.bake
    bake.use_selected_to_active = True
    bake.cage_extrusion = CAGE
    bake.max_ray_distance = REACH
    bake.margin = 6
    bake.normal_g = "POS_Y"
    scene.cycles.samples = SHADE_SAMPLES if kind == "AO" else 1
    bpy.ops.object.bake(type=kind)
    values = np.empty(SIZE * SIZE * 4, np.float32)
    image.pixels.foreach_get(values)
    return values.reshape(SIZE, SIZE, 4)[::-1, :, :3]


def smoothed(values, rounds):
    for _ in range(rounds):
        values = (values + np.roll(values, 1, 0) + np.roll(values, -1, 0) + np.roll(values, 1, 1) + np.roll(values, -1, 1)) / 5
    return values


def relieved(normal, height):
    across = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5 * SLOPE * RELIEF
    down = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5 * SLOPE * RELIEF
    base = normal * 2 - 1
    mixed = np.stack([base[..., 0] - across, base[..., 1] + down, base[..., 2]], -1)
    mixed /= np.maximum(np.linalg.norm(mixed, axis=-1, keepdims=True), 1e-6)
    return mixed * 0.5 + 0.5


def halved(pixels):
    tall, wide = pixels.shape[0] // 2, pixels.shape[1] // 2
    return pixels.reshape(tall, 2, wide, 2, -1).mean((1, 3))


def saved(pixels, path, quality):
    size = pixels.shape[0]
    image = bpy.data.images.new(path.stem, size, size, is_data=True)
    full = np.ones((size, size, 4), np.float32)
    full[..., :3] = np.clip(pixels, 0, 1)
    image.pixels.foreach_set(full[::-1].ravel())
    scene = bpy.context.scene
    settings = scene.render.image_settings
    settings.file_format = "JPEG"
    settings.color_mode = "RGB"
    settings.quality = quality
    scene.view_settings.view_transform = "Raw"
    image.save_render(str(path), scene=scene)
    return path


def surfaces(low, fine, cloth, folder):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("bake")
    scene.world.light_settings.distance = SHADE_REACH
    normal = baked(low, fine, "NORMAL", canvas("normal", (0.5, 0.5, 1, 1)))
    shade = baked(low, fine, "AO", canvas("shade", (1, 1, 1, 1)))[..., 0]
    height, rough, dirt = cloth["h"], cloth["r"], cloth["d"]
    cavity = np.clip((height - smoothed(height, 9)) * CAVITY * 4, -0.35, 0.05)
    shade = np.clip(shade * (1 + cavity), 0, 1)
    return (
        saved(relieved(normal, height), folder / "crew_normal.jpg", 92),
        saved(halved(np.stack([shade, rough, dirt], -1)), folder / "crew_wear.jpg", 90),
    )
