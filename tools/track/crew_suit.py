import math

import bmesh
import bpy
import numpy as np
from crew_skin import Borrowed, edges_of, fresh, limited, moved, normals, positions, relaxed, restored, spread_over, store, triangles

WRIST = 0.735
ANKLE = 0.15
WAIST = 1.0
SHOULDER = 0.19
CROTCH = 0.83
NECK = (0.012, 1.515, 0.45)
NECK_REACH = 0.13
COLLAR_BASE = (0.108, 0.1)
COLLAR_SEAT = (-0.012,)
SIM_VOXEL = 0.0085
CORE_VOXEL = 0.012
SIM_FRAMES = 28
MERGE = 0.0004
MEND_ROUNDS = 12
MEND_HOLE = 24
QUAD_SEEDS = range(3, 23)
EASE = 0.075
LOOSE = {"torso": 0.016, "arm": 0.014, "leg": 0.018, "pinned": 0.009}


def ramp(value, low, high):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def bump(value, centre, reach):
    return np.exp(-(((value - centre) / reach) ** 2))


def neck_ring(rise, across, deep, angle):
    y = NECK[0] - math.cos(angle) * deep
    return (math.sin(angle) * across, y, NECK[1] + NECK[2] * (y - NECK[0]) + rise)


def neckline(points):
    return points[:, 2] - NECK[1] - NECK[2] * (points[:, 1] - NECK[0])


def solidified(points, faces, voxel, name, rounds):
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(p) for p in points], [], [tuple(int(i) for i in f) for f in faces])
    obj = fresh(data, name)
    remesh = obj.modifiers.new("remesh", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel
    soften = obj.modifiers.new("smooth", "SMOOTH")
    soften.factor = 0.5
    soften.iterations = rounds
    graph = bpy.context.evaluated_depsgraph_get()
    solid = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    bpy.data.objects.remove(obj)
    return fresh(solid, name)


def drop(obj, doomed):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[int(i)] for i in np.flatnonzero(doomed)], context="VERTS")
    for _ in range(12):
        loose = [v for v in bm.verts if not v.link_faces or not v.is_manifold or any(not e.link_faces for e in v.link_edges)]
        if not loose:
            break
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def mended(bm):
    for _ in range(MEND_ROUNDS):
        torn = {v for e in bm.edges if e.is_wire or len(e.link_faces) > 2 for v in e.verts}
        torn |= {v for v in bm.verts if not v.is_manifold and not (v.is_boundary and v.link_faces)}
        if not torn:
            return
        bmesh.ops.delete(bm, geom=list(torn), context="VERTS")
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=MEND_HOLE)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    raise RuntimeError("the cloth mesh cannot be mended")


def joined(obj, distance):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=distance)
    mended(bm)
    bm.to_mesh(obj.data)
    bm.free()


def looseness(rest):
    across, up = np.abs(rest[:, 0]), rest[:, 2]
    arm = ramp(across, SHOULDER - 0.03, SHOULDER + 0.05) * (up > 1.2)
    leg = ramp(-up, -CROTCH - 0.12, -CROTCH + 0.04)
    value = LOOSE["torso"] * (1 - arm) * (1 - leg) + LOOSE["arm"] * arm + LOOSE["leg"] * leg
    held = np.maximum.reduce([
        ramp(across, WRIST - 0.04, WRIST - 0.015),
        ramp(-up, -ANKLE - 0.045, -ANKLE - 0.015),
        ramp(-np.abs(up - WAIST), -0.034, -0.02) * (across < 0.3),
        ramp(neckline(rest), -0.03, -0.01) * (across < NECK_REACH),
    ])
    return value * (1 - held) + LOOSE["pinned"] * held, held


class Tailor:
    def __init__(self, body, skin):
        self.skin = skin
        self.frames = skin.frames(relaxed())
        self.table = skin.weights(body)
        self.faces = triangles(body.data)
        self.points = moved(positions(body.data), self.table, self.frames)
        self.lender = Borrowed(self.points, self.faces, self.table)

    def borrowed(self, data, rounds):
        return limited(spread_over(self.lender.at(positions(data)), edges_of(data), rounds))

    def rest(self, data, table):
        return restored(positions(data), table, self.frames)

    def cut(self):
        suit = solidified(self.points, self.faces, SIM_VOXEL, "overalls", 10)
        rest = self.rest(suit.data, self.borrowed(suit.data, 6))
        drop(suit, (np.abs(rest[:, 0]) > WRIST) | (rest[:, 2] < ANKLE) | ((neckline(rest) > 0) & (np.abs(rest[:, 0]) < NECK_REACH)))
        rest = self.rest(suit.data, self.borrowed(suit.data, 6))
        loose, held = looseness(rest)
        store(suit.data, positions(suit.data) + normals(suit.data) * loose[:, None])
        group = suit.vertex_groups.new(name="pin")
        for index in np.flatnonzero(held > 0.02):
            group.add([int(index)], float(held[index]), "REPLACE")
        return suit

    def drape(self, suit):
        scene = bpy.context.scene
        core = solidified(self.points, self.faces, CORE_VOXEL, "core", 4)
        core.modifiers.new("collide", "COLLISION")
        core.collision.thickness_outer = 0.004
        core.collision.cloth_friction = 25
        cloth = suit.modifiers.new("cloth", "CLOTH")
        settings = cloth.settings
        settings.quality = 5
        settings.mass = 0.32
        settings.air_damping = 2.0
        settings.tension_stiffness = 32
        settings.compression_stiffness = 32
        settings.shear_stiffness = 10
        settings.bending_stiffness = 0.12
        settings.tension_damping = 10
        settings.compression_damping = 10
        settings.shear_damping = 6
        settings.bending_damping = 0.2
        settings.vertex_group_mass = "pin"
        settings.pin_stiffness = 1.0
        settings.shrink_min = -EASE
        cloth.collision_settings.collision_quality = 2
        cloth.collision_settings.distance_min = 0.003
        cloth.point_cache.frame_start = 1
        cloth.point_cache.frame_end = SIM_FRAMES
        scene.gravity = (0, 0, -6.0)
        for frame in range(1, SIM_FRAMES + 1):
            scene.frame_set(frame)
        graph = bpy.context.evaluated_depsgraph_get()
        data = bpy.data.meshes.new_from_object(suit.evaluated_get(graph))
        bpy.data.objects.remove(suit)
        bpy.data.objects.remove(core)
        scene.frame_set(1)
        draped = fresh(data, "draped")
        store(data, spread_over(positions(data), edges_of(data), 1, 0.35))
        joined(draped, MERGE)
        data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
        return draped


def finer(draped, levels):
    modifier = draped.modifiers.new("fine", "SUBSURF")
    modifier.levels = levels
    graph = bpy.context.evaluated_depsgraph_get()
    data = bpy.data.meshes.new_from_object(draped.evaluated_get(graph))
    draped.modifiers.remove(modifier)
    data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
    return fresh(data, "fine")


def quads(data, faces, seed):
    low = fresh(data.copy(), "crew body")
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    bpy.context.view_layer.objects.active = low
    low.select_set(True)
    try:
        bpy.ops.object.quadriflow_remesh(target_faces=faces, use_preserve_boundary=True, use_preserve_sharp=False, seed=seed)
    except RuntimeError:
        pass
    if faces / 2 < len(low.data.polygons) < faces * 2:
        return low
    bpy.data.objects.remove(low)
    return None


def reduced(draped, faces, rounds=3):
    smooth = fresh(draped.data.copy(), "smooth")
    store(smooth.data, spread_over(positions(smooth.data), edges_of(smooth.data), rounds))
    joined(smooth, MERGE)
    low = next(filter(None, (quads(smooth.data, faces, seed) for seed in QUAD_SEEDS)), None)
    bpy.data.objects.remove(smooth)
    if low is None:
        raise RuntimeError("quad remesh failed with every seed")
    low.data.polygons.foreach_set("use_smooth", [True] * len(low.data.polygons))
    return low
