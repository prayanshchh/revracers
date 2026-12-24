import math

import bmesh
import bpy
import numpy as np
from crew_layout import BELT, BOOT, COLLAR, CUFF, GLOVE, HOOD, RADIO, SIZE, place, shell
from crew_skin import edges_of, fresh, limited, normals, positions, spread_over, store
from crew_suit import WAIST, drop, neck_ring, solidified
from mathutils import Vector

HELMET_RADII = (0.126, 0.154, 0.134)
HELMET_BACK = 0.012
BOOT_TOP = 0.2
SOLE = 0.022
HAND_START = 0.745


class Piece:
    def __init__(self):
        self.points, self.faces, self.uvs, self.sharp = [], [], [], []

    def add(self, points, faces, uvs):
        base = len(self.points)
        self.points += [tuple(p) for p in points]
        self.faces += [tuple(base + i for i in face) for face in faces]
        self.uvs += uvs

    def grid(self, rows, columns, point, rect, closed=True, flip=False, spot=None):
        steps = columns if closed else columns + 1
        points = [point(r / rows, c / columns) for r in range(rows + 1) for c in range(steps)]
        faces, uvs = [], []
        for r in range(rows):
            for c in range(columns):
                corners = [(r, c), (r, c + 1), (r + 1, c + 1), (r + 1, c)]
                if flip:
                    corners.reverse()
                faces.append(tuple(a * steps + (b % steps) for a, b in corners))
                if spot:
                    uvs.append(spot([points[a * steps + (b % steps)] for a, b in corners]))
                else:
                    uvs.append([place(rect, b / columns, a / rows, 3) for a, b in corners])
        self.add(points, faces, uvs)

    def box(self, centre, size, frame, rect, bevel):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for vert in bm.verts:
            vert.co = Vector([vert.co[i] * size[i] for i in range(3)])
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", profile=0.5)
        bm.verts.ensure_lookup_table()
        points = [Vector(centre) + frame @ v.co for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        uvs = [[place(rect, v.co.x / size[0] + 0.5, 0.5 - v.co.z / size[2], 6) for v in f.verts] for f in bm.faces]
        bm.free()
        self.add(points, faces, uvs)

    def object(self, name):
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.points, [], self.faces)
        layer = data.uv_layers.new(name="UVMap")
        loops = [uv for face in self.uvs for uv in face]
        layer.data.foreach_set("uv", [value for x, y in loops for value in (x / SIZE, 1 - y / SIZE)])
        data.polygons.foreach_set("use_smooth", [True] * len(data.polygons))
        data.update()
        outward(data)
        return fresh(data, name)


def outward(data):
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(data)
    bm.free()


def outline(tree, height, angle, axis=0.012, far=0.5):
    direction = Vector((math.sin(angle), -math.cos(angle), 0))
    centre = Vector((0, axis, height))
    hit = tree.ray_cast(centre + direction * far, -direction)[0]
    return centre, direction, (hit - centre).length if hit else 0.15


def belt(piece, tree):
    columns = 28
    reach = [outline(tree, WAIST, 2 * math.pi * c / columns)[2] for c in range(columns)]
    reach = [(reach[c - 1] + 2 * reach[c] + reach[(c + 1) % columns]) / 4 for c in range(columns)]
    profile = ((0.026, 0.008), (0.026, 0.02), (0.012, 0.0225), (-0.012, 0.0225), (-0.026, 0.02), (-0.026, 0.008))

    def ring(down, around):
        rise, out = profile[round(down * (len(profile) - 1))]
        c = round(around * columns) % columns
        angle = 2 * math.pi * c / columns
        return (math.sin(angle) * (reach[c] + out), 0.012 - math.cos(angle) * (reach[c] + out), WAIST + rise)

    piece.grid(len(profile) - 1, columns, ring, BELT, flip=True)
    out = reach[0] + 0.026
    piece.box((0, 0.012 - out, WAIST), (0.062, 0.01, 0.046), Vector.to_track_quat(Vector((0, -1, 0)), "-Y", "Z").to_matrix(), RADIO, 0.003)


def radio(piece, tree):
    angle = math.radians(152)
    centre, direction, reach = outline(tree, WAIST - 0.01, angle)
    frame = direction.to_track_quat("-Y", "Z").to_matrix()
    middle = centre + direction * (reach + 0.045)
    piece.box(middle, (0.068, 0.038, 0.12), frame, RADIO, 0.006)
    piece.box(middle + Vector((0, 0, 0.066)) + frame @ Vector((0.02, 0, 0)), (0.014, 0.014, 0.022), frame, RADIO, 0.003)
    return middle + Vector((0, 0, 0.062)) + frame @ Vector((-0.018, 0, 0))


def tube(piece, path, radius, sides, rect):
    path = [Vector(p) for p in path]

    def ring(down, around):
        at = round(down * (len(path) - 1))
        before, after = path[max(0, at - 1)], path[min(len(path) - 1, at + 1)]
        ahead = (after - before).normalized()
        across = ahead.cross(Vector((0, 1, 0.2))).normalized()
        lift = ahead.cross(across)
        angle = 2 * math.pi * around
        return path[at] + (across * math.cos(angle) + lift * math.sin(angle)) * radius

    piece.grid(len(path) - 1, sides, ring, rect)


def cable(piece, start, tree):
    path = [start]
    for step in range(1, 9):
        share = step / 9
        height = start.z + (1.5 - start.z) * share
        angle = math.radians(152 + 22 * share)
        centre, direction, reach = outline(tree, height, angle)
        slack = 0.02 + 0.008 * math.sin(share * 9)
        path.append(centre + direction * (reach + slack))
    path += [Vector((0.012, 0.128, 1.56)), Vector((0.016, 0.118, 1.62))]
    tube(piece, path, 0.0032, 5, HOOD)


def collar(piece):
    profile = ((-0.02, 0.112, 0.104), (-0.012, 0.11, 0.102), (0.008, 0.096, 0.096), (0.03, 0.088, 0.091), (0.056, 0.085, 0.089), (0.06, 0.082, 0.086), (0.035, 0.078, 0.082))
    ring = lambda down, around: neck_ring(*profile[round(down * (len(profile) - 1))], 2 * math.pi * around)
    piece.grid(len(profile) - 1, 24, ring, COLLAR)


def cuffs(piece, tree):
    profile = ((0.702, 0.01), (0.7, 0.021), (0.716, 0.022), (0.738, 0.018), (0.752, 0.0105), (0.778, 0.0095), (0.781, 0.005))
    for sign in (1, -1):

        def ring(down, around, sign=sign):
            along, out = profile[round(down * (len(profile) - 1))]
            angle = 2 * math.pi * around
            centre = Vector((sign * along, 0.028, 1.428))
            direction = Vector((0, math.cos(angle), math.sin(angle)))
            wrist = Vector((sign * 0.752, 0.028, 1.428))
            hit = tree.ray_cast(wrist + direction * 0.2, -direction)[0]
            reach = (hit - wrist).length if hit else 0.035
            return centre + direction * (reach + out)

        piece.grid(len(profile) - 1, 14, ring, CUFF, flip=sign < 0)


def kept_faces(points, faces, keep):
    chosen = faces[keep(points[faces].mean(1))]
    used, inverse = np.unique(chosen, return_inverse=True)
    return points[used], inverse.reshape(-1, 3), used


def gloves(piece, points, faces, outward, budget):
    for sign in (1, -1):
        part, tris, used = kept_faces(points, faces, lambda c: c[:, 0] * sign > HAND_START)
        part = part + outward[used] * 0.0032
        data = bpy.data.meshes.new("glove")
        data.from_pydata([tuple(p) for p in part], [], [tuple(int(i) for i in f) for f in tris])
        obj = fresh(data, "glove")
        merge = obj.modifiers.new("weld", "WELD")
        merge.merge_threshold = 0.0005
        small = thinned(obj, budget)
        bpy.data.objects.remove(obj)
        spots, corners, uvs = positions(small), [], []
        for polygon in small.polygons:
            back = polygon.normal.z > 0
            corners.append(tuple(polygon.vertices))
            uvs.append([place(GLOVE, (abs(spots[v][0]) - 0.74) / 0.23, np.clip((-spots[v][1] + 0.1) / 0.17, 0, 1) * 0.48 + (0.0 if back else 0.52), 4) for v in polygon.vertices])
        piece.add(spots, corners, uvs)
        bpy.data.meshes.remove(small)


def thinned(obj, budget):
    count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    thin = obj.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1.0, budget / count)
    graph = bpy.context.evaluated_depsgraph_get()
    small = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    obj.modifiers.remove(thin)
    return small


def boots(piece, body_points, faces, budget):
    fine = Piece()
    whole = solidified(body_points, faces, 0.006, "legs", 3)
    for sign in (1, -1):
        solid = fresh(whole.data.copy(), "boot")
        spots = positions(solid.data)
        drop(solid, (spots[:, 2] > BOOT_TOP) | (spots[:, 0] * sign < 0.002))
        shape = positions(solid.data)
        outward = normals(solid.data)
        shaft = np.clip((shape[:, 2] - 0.075) / 0.05, 0, 1)
        shape = shape + outward * (0.003 + 0.004 * shaft)[:, None]
        welt = (shape[:, 2] < SOLE) * np.clip(1 - np.abs(outward[:, 2]), 0, 1)
        flat = np.array([1, 1, 0]) * outward
        shape += flat * (welt * 0.005)[:, None]
        shape[:, 2] = np.maximum(shape[:, 2], 0.0)
        store(solid.data, shape)
        for data, target in ((solid.data, fine), (thinned(solid, budget), piece)):
            spots = positions(data)
            corners = [tuple(p.vertices) for p in data.polygons]
            side = [p.normal.x * sign > -0.2 for p in data.polygons]
            uvs = [[place(BOOT, np.clip((spots[v][1] + 0.2) / 0.33, 0, 1), np.clip(1 - spots[v][2] / 0.2, 0, 1) * 0.48 + (0.0 if out else 0.52), 4) for v in face] for face, out in zip(corners, side)]
            target.add(spots, corners, uvs)
        bpy.data.objects.remove(solid)
    bpy.data.objects.remove(whole)
    return fine


class Helmet:
    def __init__(self, centre):
        self.centre = Vector((0, centre.y + HELMET_BACK, centre.z))

    def surface(self, angle, down, out=0.0):
        rx, ry, rz = HELMET_RADII
        if down <= 1:
            polar = down * math.pi / 2
            ring, rise = math.sin(polar) ** 0.92, math.cos(polar) * rz
        else:
            depth = (down - 1) * 0.13
            ring, rise = 1 - 0.13 * (depth / 0.13) ** 2, -depth
        x, y = math.sin(angle), -math.cos(angle)
        square = (abs(x) ** 2.35 + abs(y) ** 2.35) ** (-1 / 2.35)
        point = Vector((x * square * rx * ring, y * square * ry * ring, rise))
        slope = Vector((point.x / rx**2, point.y / ry**2, max(-0.25, rise / rz) / rz)).normalized()
        return self.centre + point + slope * out

    @staticmethod
    def level(height):
        return math.acos(min(1, height / HELMET_RADII[2])) / (math.pi / 2) if height >= 0 else 1 - height / 0.13

    def rim(self, angle):
        away = abs(math.degrees(angle))
        side = min(1, max(0, (away - 58) / 24))
        side = side * side * (3 - 2 * side)
        back = min(1, max(0, (away - 120) / 50))
        return self.level(0.042 * (1 - side) + side * (-0.112 - 0.012 * back))

    def spot(self, corners):
        directions = [(Vector(c) - self.centre) for c in corners]
        side = 1 if sum(d.x for d in directions) > 0 else -1
        result = []
        for d in directions:
            unit = Vector((max(0.0, side * d.x) / HELMET_RADII[0], d.y / HELMET_RADII[1], d.z / HELMET_RADII[2])).normalized()
            reach, flat = math.acos(min(1, unit.x)), math.hypot(unit.y, unit.z)
            scale = reach / flat if flat > 1e-5 else 0
            result.append(shell(side, unit.y * scale, unit.z * scale))
        return result

    def cap(self, piece, rows, columns):
        angle_of = lambda around: around * 2 * math.pi - math.pi

        def outer(down, around):
            angle = angle_of(around)
            return self.surface(angle, max(0.004, down) * self.rim(angle))

        piece.grid(rows, columns, outer, None, spot=self.spot)
        lips = ((0.0, 0.0), (-0.004, 0.02), (-0.014, 0.0), (-0.02, -0.2))

        def lip(down, around):
            angle = angle_of(around)
            out, more = lips[round(down * 3)]
            return self.surface(angle, self.rim(angle) + more, out)

        piece.grid(3, columns, lip, HOOD)

    def strip(self, piece):
        def face(down, around):
            angle = math.radians(-72 + 144 * around)
            return self.surface(angle, self.level(0.058 - 0.036 * down), 0.0095 - 0.006 * abs(2 * around - 1) ** 6)

        piece.grid(2, 18, face, None, closed=False, spot=self.spot)

    def pivots(self, piece):
        for sign in (1, -1):
            middle = self.surface(sign * math.radians(84), self.level(-0.008))
            out = Vector((sign, 0, 0))
            rings = ((0.034, -0.012), (0.034, 0.005), (0.029, 0.0095), (0.015, 0.0095), (0.013, 0.007), (0.0001, 0.007))

            def disc(down, around, sign=sign, middle=middle, out=out):
                radius, lift = rings[round(down * (len(rings) - 1))]
                angle = 2 * math.pi * around
                return middle + out * lift + Vector((0, math.cos(angle) * radius, math.sin(angle) * radius))

            piece.grid(len(rings) - 1, 16, disc, RADIO, flip=sign < 0)

    def scoops(self, piece):
        for sign in (1, -1):
            middle = self.surface(sign * math.radians(150), 0.42)
            slope = (middle - self.centre).normalized()
            frame = slope.to_track_quat("Z", "Y").to_matrix()
            piece.box(middle, (0.022, 0.06, 0.012), frame, HOOD, 0.004)

    def hood(self, piece):
        profile = ((1.488, 0.08, 0.082, 0.012), (1.53, 0.077, 0.08, 0.008), (1.575, 0.073, 0.08, 0.0), (1.61, 0.071, 0.086, -0.018), (1.66, 0.073, 0.1, -0.026), (1.72, 0.08, 0.106, -0.023), (1.78, 0.07, 0.09, -0.018), (1.815, 0.03, 0.04, -0.015))

        def ring(down, around):
            z, across, deep, y = profile[len(profile) - 1 - round(down * (len(profile) - 1))]
            angle = 2 * math.pi * around
            return (math.sin(angle) * across, y - math.cos(angle) * deep, z)

        piece.grid(len(profile) - 1, 16, ring, HOOD)

    def visor(self, piece, rows, columns):
        def glass(down, around):
            angle = math.radians(-82 + 164 * around)
            away = abs(2 * around - 1)
            low = -0.128 + 0.058 * away**2.4
            height = 0.05 + (low - 0.05) * down
            tuck = 0.004 * max(0, down - 0.7) / 0.3
            return self.surface(angle, self.level(height), 0.0065 - tuck * (1 - away))

        piece.grid(rows, columns, glass, RADIO, closed=False)


def lent(lender, points, rounds=0, edges=None):
    table = lender.at(points)
    if rounds:
        table = spread_over(table, edges, rounds)
    return limited(table)


def gear(tailor, body, centre, lender):
    rest_points = positions(body.data)
    faces = tailor.faces
    names = tailor.skin.slot
    head = np.zeros(len(names), np.float32)
    head[names["Head"]] = 1
    cloth, stiff, top, glass = Piece(), Piece(), Piece(), Piece()
    belt(cloth, lender.tree)
    collar(cloth)
    cuffs(cloth, lender.tree)
    gloves(cloth, rest_points, faces, normals(body.data), 460)
    fine_boots = boots(cloth, rest_points, faces, 640)
    start = radio(stiff, lender.tree)
    helmet = Helmet(centre)
    helmet.cap(top, 11, 36)
    helmet.strip(top)
    helmet.pivots(top)
    helmet.scoops(top)
    helmet.hood(top)
    helmet.visor(glass, 6, 22)
    cord = Piece()
    cable(cord, start, lender.tree)
    made = {}
    for name, piece in (("cloth", cloth), ("stiff", stiff), ("cord", cord), ("shell", top), ("visor", glass), ("boots", fine_boots)):
        obj = piece.object(name)
        spots = positions(obj.data)
        if name in ("shell", "visor"):
            table = np.tile(head, (len(spots), 1))
            low = spots[:, 2] < 1.56
            if name == "shell" and low.any():
                table[low] = lent(lender, spots[low])
        elif name == "stiff":
            table = np.tile(lent(lender, np.array([start]))[0], (len(spots), 1))
        elif name == "cord":
            table = lent(lender, spots, 2, edges_of(obj.data))
            table[spots[:, 2] > 1.54] = head
        else:
            table = lent(lender, spots, 1, edges_of(obj.data))
        made[name] = (obj, spots, table)
    return made
