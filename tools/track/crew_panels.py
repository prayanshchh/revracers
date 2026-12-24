import math

import bmesh
import numpy as np
from crew_layout import SHOULDER_REACH, SHOULDER_TURN, SIZE, TORSO_AXIS, TORSO_GIRTH, sleeve, torso, trouser
from crew_skin import limited, moved, positions, restored, store
from crew_suit import ANKLE, COLLAR_BASE, COLLAR_SEAT, NECK, NECK_REACH, WRIST, bump, neck_ring, ramp
from mathutils import Vector

ARM_SEAM = 0.185
ARM_FLOOR = 1.2
ARM_AXIS = (0.029, 1.428)
WAIST_SEAM = 0.995
LEG_OUT = 0.088
KNEE = 0.496
SHIN_DRIFT = 0.035 / 0.366
HEM = 0.014
HEM_ROOM = 0.017
CUFF_ROOM = 0.01
PAD_SHAPE = (0.084, 0.06)


def leg_axis(height):
    return max(0.0, KNEE - height) * SHIN_DRIFT


def is_arm(co):
    return abs(co[0]) > ARM_SEAM and co[2] > ARM_FLOOR


def slice_where(bm, chosen, point, normal):
    faces = [f for f in bm.faces if chosen(f.calc_center_median())]
    verts = {v for f in faces for v in f.verts}
    edges = {e for f in faces for e in f.edges}
    bmesh.ops.bisect_plane(bm, geom=list(verts) + list(edges) + faces, dist=0.0008, plane_co=point, plane_no=normal)


def seams(bm):
    for sign in (1, -1):
        slice_where(bm, lambda c: c.z > ARM_FLOOR - 0.02 and 0.1 < c.x * sign < 0.28, (sign * ARM_SEAM, 0, 0), (1, 0, 0))
    slice_where(bm, lambda c: 0.9 < c.z < 1.1 and abs(c.x) < 0.4, (0, 0, WAIST_SEAM), (0, 0, 1))
    slice_where(bm, lambda c: c.z < WAIST_SEAM and abs(c.x) < 0.05, (0, 0, 0), (1, 0, 0))
    slice_where(bm, lambda c: c.z > WAIST_SEAM and not is_arm(c), (0, TORSO_AXIS, 0), (0, 1, 0))
    slice_where(bm, lambda c: is_arm(c) and c.z < ARM_AXIS[1], (0, ARM_AXIS[0], 0), (0, 1, 0))
    slice_where(bm, lambda c: KNEE < c.z < WAIST_SEAM and abs(c.x) < LEG_OUT, (0, 0, 0), (0, 1, 0))
    slice_where(bm, lambda c: c.z < KNEE and abs(c.x) < LEG_OUT, (0, 0, KNEE), (0, 1, SHIN_DRIFT))


def chart(centre):
    side = 1 if centre[0] > 0 else -1
    if is_arm(centre):
        turned = lambda co: math.atan2(-(co[1] - ARM_AXIS[0]), co[2] - ARM_AXIS[1])
        return turned, lambda co, angle: sleeve(side, abs(co[0]), angle)
    if centre[2] < WAIST_SEAM:
        turned = lambda co: math.atan2(-(co[1] - leg_axis(co[2])), side * co[0] - LEG_OUT)
        return turned, lambda co, angle: trouser(side, co[2], angle)
    front = centre[1] < TORSO_AXIS
    toward = -1 if front else 1
    turned = lambda co: math.atan2(co[0] / TORSO_GIRTH[0], max(1e-4, toward * (co[1] - TORSO_AXIS)) / TORSO_GIRTH[1])

    def climb(co):
        if co[2] < SHOULDER_TURN:
            return co[2]
        return SHOULDER_TURN + SHOULDER_REACH * math.atan2(co[2] - SHOULDER_TURN, abs(co[1] - TORSO_AXIS))

    return turned, lambda co, angle: torso(front, angle, climb(co))


def unrolled(data):
    layer = data.uv_layers.new(name="UVMap")
    for polygon in data.polygons:
        corners = [data.vertices[v].co for v in polygon.vertices]
        centre = sum(corners, Vector()) / len(corners)
        turned, spot = chart(centre)
        middle = turned(centre)
        for loop, co in zip(polygon.loop_indices, corners):
            angle = turned(co)
            angle -= round((angle - middle) / (2 * math.pi)) * 2 * math.pi
            x, y = spot(co, angle)
            layer.data[loop].uv = (x / SIZE, 1 - y / SIZE)


def ringed(vert, tree):
    co = vert.co
    if co.z < 0.3:
        axis = Vector((math.copysign(LEG_OUT, co.x), leg_axis(ANKLE), ANKLE))
        way = Vector((co.x - axis.x, co.y - axis.y, 0)).normalized()
        return axis + way * (limb(tree, axis, way) + HEM_ROOM)
    if abs(co.x) > 0.5:
        axis = Vector((math.copysign(WRIST, co.x), *ARM_AXIS))
        way = Vector((0, co.y - axis.y, co.z - axis.z)).normalized()
        return axis + way * (limb(tree, axis, way) + CUFF_ROOM)
    if abs(co.x) < NECK_REACH:
        angle = math.atan2(co.x / COLLAR_BASE[0], -(co.y - NECK[0]) / COLLAR_BASE[1])
        return Vector(neck_ring(*COLLAR_SEAT, *COLLAR_BASE, angle))
    return co


def limb(tree, axis, way, far=0.13):
    hit = tree.ray_cast(axis + way * far, -way)[0]
    return (hit - axis).length if hit else 0.05


def hemmed(bm, tree):
    rim = [e for e in bm.edges if e.is_boundary]
    ring = {v for e in rim for v in e.verts}
    for vert in ring:
        vert.co = ringed(vert, tree)
    near = set(ring)
    for _ in range(3):
        near |= {e.other_vert(v) for v in near for e in v.link_edges}
    soft = list(near - ring)
    for _ in range(8):
        bmesh.ops.smooth_vert(bm, verts=soft, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    turned = bmesh.ops.extrude_edge_only(bm, edges=rim)["geom"]
    for vert in (v for v in turned if isinstance(v, bmesh.types.BMVert)):
        if vert.co.z < 0.3:
            axis = Vector((math.copysign(LEG_OUT, vert.co.x), leg_axis(vert.co.z), vert.co.z))
        elif abs(vert.co.x) > 0.5:
            axis = Vector((vert.co.x, *ARM_AXIS))
        else:
            axis = Vector((0, 0.012, vert.co.z))
        vert.co += (axis - vert.co).normalized() * HEM


def padded(rest):
    front = np.arctan2(-(rest[:, 1] - 0.0), np.abs(np.abs(rest[:, 0]) - LEG_OUT))
    oval = ((rest[:, 2] - KNEE - 0.012) / PAD_SHAPE[0]) ** 2 + ((np.abs(rest[:, 0]) - LEG_OUT) / PAD_SHAPE[1]) ** 2
    return ramp(-oval, -1.12, -0.86) * (rest[:, 1] < 0) * (front > 0) * (rest[:, 2] < 0.7)


def panelled(low, tailor, table, tree):
    skin = tailor.skin
    rest = restored(positions(low.data), table, tailor.frames)
    skin.bind(low, table)
    store(low.data, rest)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    hemmed(bm, tree)
    seams(bm)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(low.data)
    bm.free()
    unrolled(low.data)
    table = limited(skin.weights(low))
    rest = positions(low.data)
    return rest, table, moved(rest, table, tailor.frames)


def creased(points, rest, outward):
    across, up, depth = np.abs(rest[:, 0]), rest[:, 2], rest[:, 1]
    legs = (up < 0.99) * (across < 0.4)
    arms = (up > 1.15) * ramp(across, 0.2, 0.26)
    knee = bump(up, 0.47, 0.1) * ramp(depth, -0.03, 0.05) * legs
    shin = bump(up, 0.23, 0.07) * legs
    lap = bump(up, 0.87, 0.06) * ramp(-depth, -0.02, 0.06) * legs
    elbow = bump(across, 0.49, 0.1) * arms
    cuff = bump(across, 0.67, 0.05) * arms
    armpit = bump(across, 0.225, 0.055) * ramp(-up, -1.45, -1.38) * (up > 1.15)
    swirl = 2.1 * np.sin(rest[:, 0] * 31 + depth * 23) + 1.7 * np.sin(rest[:, 0] * 11 - up * 9) + 1.1 * np.sin(depth * 57 + up * 17)
    rows = np.sin(up * 135 + swirl) * (0.6 + 0.4 * np.sin(rest[:, 0] * 43 + up * 21))
    turn = 2.6 * np.sin(depth * 29 + up * 23) + 1.6 * np.sin(across * 17 + depth * 51)
    bands = np.sin(across * 120 + turn) * (0.6 + 0.4 * np.sin(depth * 47 + across * 23))
    rays = np.sin((up * 0.8 + across * 1.5) * 130 + 1.9 * np.sin(depth * 27))
    waves = 0.0042 * knee * rows + 0.0036 * shin * rows + 0.0026 * lap * rays
    waves += 0.0046 * elbow * bands + 0.0036 * cuff * bands + 0.0032 * armpit * rays
    return points + outward * (waves * (1 - padded(rest)))[:, None]


def tagged(obj, rest):
    layer = obj.data.attributes.new("rest", "FLOAT_VECTOR", "POINT")
    layer.data.foreach_set("vector", np.asarray(rest, np.float32).ravel())


def tag_of(obj):
    values = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.attributes["rest"].data.foreach_get("vector", values)
    return values.reshape(-1, 3)
