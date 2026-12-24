import math

import bpy
import numpy as np
from mathutils import Matrix, Quaternion
from mathutils.bvhtree import BVHTree

INFLUENCES = 4


def positions(data):
    points = np.empty(len(data.vertices) * 3, np.float32)
    data.vertices.foreach_get("co", points)
    return points.reshape(-1, 3)


def store(data, points):
    data.vertices.foreach_set("co", np.asarray(points, np.float32).ravel())
    data.update()


def normals(data):
    values = np.empty(len(data.vertices) * 3, np.float32)
    data.vertex_normals.foreach_get("vector", values)
    return values.reshape(-1, 3)


def fresh(data, name):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def turn(axis, degrees):
    return Quaternion(axis, math.radians(degrees))


def relaxed():
    turns = {}
    for letter, sign in (("l", 1), ("r", -1)):
        upper = turn((0, 1, 0), sign * 50) @ turn((0, 0, 1), sign * -12)
        lower = upper @ turn((0, 0, 1), sign * -28)
        thigh = turn((0, 1, 0), sign * -10) @ turn((1, 0, 0), -14)
        calf = turn((0, 1, 0), sign * -10) @ turn((1, 0, 0), 10)
        turns.update({f"clavicle_{letter}": turn((0, 1, 0), sign * 5), f"upperarm_{letter}": upper, f"lowerarm_{letter}": lower, f"hand_{letter}": lower})
        turns.update({f"thigh_{letter}": thigh, f"calf_{letter}": calf, f"foot_{letter}": Quaternion()})
    return turns


class Skin:
    def __init__(self, arm):
        self.arm = arm
        self.names = [bone.name for bone in arm.data.bones]
        self.slot = {name: index for index, name in enumerate(self.names)}
        self.heads = np.array([bone.head_local for bone in arm.data.bones])

    def frames(self, turns, hips=None):
        frames, effective = {}, {}
        for bone in self.arm.data.bones:
            parent = bone.parent
            delta = turns.get(bone.name, effective.get(parent.name) if parent else Quaternion())
            head = bone.head_local.copy()
            moved = frames[parent.name] @ head if parent else head
            if hips is not None and bone.name == "pelvis":
                moved = hips
            effective[bone.name] = delta
            frames[bone.name] = Matrix.Translation(moved) @ delta.to_matrix().to_4x4() @ Matrix.Translation(-head)
        return np.array([frames[name] for name in self.names])

    def weights(self, obj):
        table = np.zeros((len(obj.data.vertices), len(self.names)), np.float32)
        slots = {group.index: self.slot.get(group.name) for group in obj.vertex_groups}
        for vertex in obj.data.vertices:
            for entry in vertex.groups:
                slot = slots.get(entry.group)
                if slot is not None:
                    table[vertex.index, slot] += entry.weight
        return table / np.maximum(table.sum(1, keepdims=True), 1e-6)

    def bind(self, obj, table):
        obj.vertex_groups.clear()
        for slot, name in enumerate(self.names):
            rows = np.flatnonzero(table[:, slot] > 1e-4)
            if len(rows):
                group = obj.vertex_groups.new(name=name)
                for row in rows:
                    group.add([int(row)], float(table[row, slot]), "REPLACE")
        obj.parent = self.arm
        obj.modifiers.new("rig", "ARMATURE").object = self.arm


def limited(table):
    order = np.argsort(-table, axis=1)[:, INFLUENCES:]
    kept = table.copy()
    np.put_along_axis(kept, order, 0, axis=1)
    kept[kept < 0.01] = 0
    return kept / np.maximum(kept.sum(1, keepdims=True), 1e-6)


def blended(table, frames):
    return np.einsum("vb,bij->vij", table, frames)


def moved(points, table, frames):
    each = blended(table, frames)
    return np.einsum("vij,vj->vi", each[:, :3, :3], points) + each[:, :3, 3]


def restored(points, table, frames):
    each = np.linalg.inv(blended(table, frames))
    return np.einsum("vij,vj->vi", each[:, :3, :3], points) + each[:, :3, 3]


def triangles(data):
    data.calc_loop_triangles()
    table = np.empty(len(data.loop_triangles) * 3, np.int32)
    data.loop_triangles.foreach_get("vertices", table)
    return table.reshape(-1, 3)


class Borrowed:
    def __init__(self, points, faces, table):
        self.points, self.faces, self.table = points, faces, table
        self.tree = BVHTree.FromPolygons([tuple(p) for p in points], [tuple(int(i) for i in f) for f in faces])

    def at(self, points):
        result = np.zeros((len(points), self.table.shape[1]), np.float32)
        for row, point in enumerate(points):
            spot, _, face, _ = self.tree.find_nearest(point)
            corners = self.faces[face]
            a, b, c = self.points[corners]
            v0, v1, v2 = b - a, c - a, np.array(spot) - a
            d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
            scale = max(d00 * d11 - d01 * d01, 1e-14)
            v, w = (d11 * d20 - d01 * d21) / scale, (d00 * d21 - d01 * d20) / scale
            share = np.clip([1 - v - w, v, w], 0, 1)
            result[row] = share @ self.table[corners] / share.sum()
        return result


def edges_of(data):
    table = np.empty(len(data.edges) * 2, np.int32)
    data.edges.foreach_get("vertices", table)
    return table.reshape(-1, 2)


def spread_over(values, edges, rounds, share=0.5):
    values = values.astype(np.float32)
    count = np.zeros(len(values), np.float32)
    np.add.at(count, edges[:, 0], 1)
    np.add.at(count, edges[:, 1], 1)
    count = np.maximum(count, 1)[:, None]
    for _ in range(rounds):
        total = np.zeros_like(values)
        np.add.at(total, edges[:, 0], values[edges[:, 1]])
        np.add.at(total, edges[:, 1], values[edges[:, 0]])
        values = values * (1 - share) + total / count * share
    return values
