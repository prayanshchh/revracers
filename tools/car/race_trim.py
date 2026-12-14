"""Form the painted cockpit parts without moving the teams' packed UV islands.

The original lofts are the paint templates. Form them after baking so decals
and sponsor masks keep their coordinates on both existing and new liveries.
"""
import numpy as np
from mathutils.bvhtree import BVHTree

import cockpit
from design import param
from shapes import PARTS, both, loft, open_curve, superellipse, sweep, to_blender, tube, wing_rings

CARBON = dict(material_name="carbon-part", atlas=False)
METAL = dict(material_name="titanium", atlas=False)
GASKET = dict(material_name="headrest", atlas=False)
GLASS_Y, GLASS_Z, GLASS_X = 0.584, 0.702, 0.649
RAKE = 0.23


def ramp(u):
    u = np.clip(u, 0, 1)
    return u * u * (3 - 2 * u)


def form(obj, points):
    mesh = obj.data
    vertices = to_blender(points).astype(np.float32).ravel()
    assert vertices.size == 3 * len(mesh.vertices), obj.name
    mesh.vertices.foreach_set("co", vertices)
    mesh.update()


def fastener(name, x, y, z, radius=0.004):
    for label, r, low, high, style, count in (
        ("seat", radius * 1.35, -0.003, 0, GASKET, 16),
        ("head", radius, -0.001, 0.0009, METAL, 16),
        ("socket", radius * 0.52, 0.0005, 0.0011, GASKET, 6),
    ):
        tube(f"{name}-{label}", [(x, y, z + low), (x, y, z + high)], r,
             samples=2, points=count, up=(1, 0, 0), **style)


def shell(y, side):
    # A slender horizontal stay expands into the case only at the glass.
    # Keep both decals on flat runs of the moulding, clear of the step.
    out = np.interp(y, [cockpit.MIRROR_INNER, 0.290, 0.425, 0.455, 0.515, cockpit.MIRROR_OUTER],
                    [cockpit.MIRROR_INNER, 0.264, 0.432, 0.464, GLASS_Y - 0.010, GLASS_Y + 0.145])
    join = ramp((out - 0.433) / 0.022)
    tip = ramp((y - 0.655) / 0.015)
    height = 0.0054 + 0.0285 * join - 0.010 * tip
    depth = 0.034 + 0.002 * join - 0.008 * tip
    rear = GLASS_X + 0.006 - cockpit.MIRROR_SLANT * (out - GLASS_Y)
    rear -= 0.007 * (1 - join)
    profile = superellipse(1, 1, 2.6 + 3.6 * join, 36)
    lift = profile[:, 1] * height
    x = rear + depth * (1 + profile[:, 0]) + RAKE * lift * join
    z = GLASS_Z - 0.020 * (1 - join) + lift
    return np.stack([x, np.full(36, side * out), z], axis=-1)


def mirror(obj, side):
    name = obj.name
    if name.startswith("mirror-housing"):
        outer = cockpit.MIRROR_OUTER
        stations = np.r_[np.linspace(cockpit.MIRROR_INNER, outer - 0.024, 56), np.linspace(outer - 0.024, outer, 13)[1:]]
        form(obj, [shell(y, side) for y in stations])
        return
    if name.startswith("mirror-strut"):
        path = open_curve(np.array([(0.696, side * 0.244, 0.617),
                                    (0.701, side * 0.356, 0.650),
                                    (0.700, side * 0.478, 0.671)]), 16)
        form(obj, sweep(path, 0.014, 0.0034, 2.8, 12))
        return
    points = np.empty((len(obj.data.vertices), 3), np.float32)
    obj.data.vertices.foreach_get("co", points.ravel())
    x, y, z = -points[:, 1], points[:, 0], points[:, 2]
    if name.startswith("mirror-fin"):
        x += 0.036 * ramp((z - 0.62) / 0.055)
        z += 0.007 * ramp((z - 0.62) / 0.055)
    elif name.startswith(("mirror-frame", "mirror-glass")):
        lift = z - (cockpit.MIRROR_Z + 0.002)
        x += GLASS_X - (cockpit.MIRROR_X - 0.0065) + (RAKE - cockpit.MIRROR_TILT) * lift
        y += side * (GLASS_Y - cockpit.MIRROR_Y)
        z = GLASS_Z + lift
    else:
        # Indicator stack sits flush on the tapered outboard cap.
        end = cockpit.mirror_ring(cockpit.MIRROR_OUTER, side)
        centre = end[:, 2].mean()
        flat = end[:, 0] - cockpit.MIRROR_TILT * (end[:, 2] - centre)
        lift = z - centre
        u = x - (flat.max() + flat.min()) / 2 - cockpit.MIRROR_TILT * lift - 0.004
        x = GLASS_X + 0.006 - 0.145 * cockpit.MIRROR_SLANT + 0.028 + 0.84 * u + RAKE * lift
        z = GLASS_Z + lift
        y += side * (GLASS_Y - cockpit.MIRROR_Y)
    form(obj, np.stack([x, y, z], axis=-1))


def halo(obj):
    name = obj.name
    if name == "halo-hoop":
        path = cockpit.hoop_path()
        rear = ramp((0.14 - path[:, 0]) / 0.255)
        path[:, 2] -= 0.015 * rear ** 3
        form(obj, sweep(path, 0.030 + 0.006 * rear, 0.0175 + 0.007 * rear, 2.18, 32))
    elif name == "halo-pillar":
        path = open_curve(np.array([(0.913, 0, 0.638), (0.836, 0, 0.690), (0.738, 0, 0.763),
                                    (0.657, 0, 0.819), (0.602, 0, 0.838)]), 80)
        u = np.linspace(0, 1, len(path))
        top = ramp((u - 0.68) / 0.32)
        foot = ramp(1 - u / 0.23)
        rings = sweep(path, 0.010 + 0.087 * top ** 2 + 0.018 * foot,
                      0.011 + 0.005 * top + 0.008 * foot, 2.3, 36)
        offset = cockpit.HALO_ARC * (np.sqrt(1 - (rings[:, :, 1] / cockpit.HALO_WIDTH) ** 2) - 1)
        rings[:, :, 0] += offset * top[:, None]
        rings[:, :, 2] += offset * top[:, None] * cockpit.HALO_SLOPE
        form(obj, rings)
    elif name == "halo-collar":
        rings = []
        for x, z, w, h in [(0.963, 0.647, 0.042, 0.012), (0.926, 0.652, 0.041, 0.017),
                           (0.886, 0.660, 0.028, 0.018), (0.856, 0.679, 0.014, 0.012)]:
            ring = superellipse(w, h, 2.5, 28, (0, z))
            rings.append(np.column_stack([np.full(28, x), ring]))
        form(obj, rings)
    elif name == "halo-pod":
        rings = []
        for x, scale in [(0.661, 0.4), (0.64, 0.9), (0.615, 1), (0.593, 0.94), (0.581, 0.7), (0.578, 0.4)]:
            ring = superellipse(0.012 * scale, 0.013 * scale, 3, 28, (0, 0.815))
            rings.append(np.column_stack([np.full(28, x), ring]))
        form(obj, rings)
    elif name.startswith("halo-wing-strut"):
        side = int(name.split(".")[-1])
        path = np.linspace((0.566, side * 0.091, 0.842), (0.568, side * 0.091, 0.856), 4)
        form(obj, sweep(path, 0.009, 0.0016, 2, 10, up=(0, 1, 0)))
    elif name.startswith("halo-wing."):
        side = 1 if name.endswith(".l") else -1
        stations = []
        for y in np.linspace(0, 0.167, 16):
            dx, dz = cockpit.hoop_offset(y)
            stations.append((side * y, 0.609 + dx, 0.859 + dz, 0.048 - 0.010 * (y / 0.167) ** 2, 1))
        form(obj, wing_rings(stations, thickness=0.085, camber=0.025, points=24))


def saddle(name, sections, **opts):
    rings = []
    for x, y, z, length, width in sections:
        rim = superellipse(length, width, 2.6, 32, (x, y))
        rings.append(np.column_stack([rim, np.full(len(rim), z)]))
    loft(name, rings, **opts)


def mountings():
    saddle("halo-flange", [(0.902, 0, 0.637, 0.064, 0.047), (0.904, 0, 0.659, 0.062, 0.044),
                           (0.898, 0, 0.663, 0.055, 0.041), (0.888, 0, 0.672, 0.030, 0.024)], **CARBON)
    for side in (1, -1):
        fastener(f"stud-front-{side}", 0.898, 0.034 * side, 0.665)
        saddle(f"halo-socket-{side}", [
            (-0.099, 0.288 * side, 0.58, 0.075, 0.052),
            (-0.094, 0.29 * side, 0.646, 0.069, 0.051),
            (-0.093, 0.291 * side, 0.652, 0.066, 0.049),
            (-0.098, 0.296 * side, 0.661, 0.050, 0.043),
            (-0.096, 0.299 * side, 0.677, 0.032, 0.038),
            (-0.085, 0.301 * side, 0.686, 0.026, 0.035),
        ], **CARBON)
        fastener(f"stud-rear-{side}", -0.141, 0.31 * side, 0.661)
        fastener(f"stud-mirror-{side}", 0.714, 0.232 * side, 0.688, 0.0028)
        tube(f"mirror-gusset-{side}", [(0.711, 0.198 * side, 0.625), (0.707, 0.221 * side, 0.649),
                                      (0.706, 0.247 * side, 0.677)], 0.017, 0.005,
             samples=7, points=12, **CARBON)


def upper_skin(mesh):
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [tuple(face.vertices) for face in mesh.polygons])

    def height(x, y):
        hit, _, _, _ = tree.ray_cast((abs(y), -x, 1.5), (0, 0, -1))
        if hit is None:
            raise ValueError(f"{mesh.name} has no skin under {x}, {y}")
        return hit.z
    return height


def vanes(obj, height):
    # The sidepods change width, height and downwash independently per team.
    raw = np.empty((len(obj.data.vertices), 3), np.float32)
    obj.data.vertices.foreach_get("co", raw.ravel())
    x, y, z = -raw[:, 1], raw[:, 0], raw[:, 2]
    if obj.name.startswith("cockpit-winglet"):
        y -= np.sign(y) * (0.056 + 0.19 * (x - 0.72))
    else:
        x -= 0.052 * ramp((x + 0.28) / 0.30)
    surface = np.array([height(a, b) for a, b in zip(x, y)])
    if obj.name.startswith("cockpit-winglet"):
        amount = np.clip((z - z.min()) / (z.max() - z.min()), 0, 1)
        z = surface + 0.042 * amount - 0.009
    else:
        stations = z.reshape(12, -1)
        z = surface + (stations - stations.min(axis=1, keepdims=True)).ravel() - 0.004
    form(obj, np.column_stack([x, y, z]))


def cooling(pod):
    # Follow the two banks of slots painted by livery.louvres. Only the
    # outer lips stand proud of the sidepod, leaving the recessed paint visible.
    for row, start in enumerate((-0.47, -0.66)):
        for k, slot in enumerate(np.linspace(0.30, 0.45, 7)):
            path = []
            t = np.linspace(0, 1, 12)
            taper = ramp(t * 7.5) * ramp((1 - t) * 7.5)
            for u, scale in zip(t, taper):
                x, y = start - 0.15 * u, slot + 0.006 * scale
                path.append((x, y, pod(x, y) + 0.0008))
            profile = 0.95 * taper + 0.05
            both(f"pod-brow-{row}-{k}", sweep(path, 0.0032 * profile, 0.0045 * profile, 2.4, 8), **CARBON)


def skin_details(body, pod):
    for side in (-1, 1):
        for index, (x, y) in enumerate(((1.047, 0.117), (1.364, 0.109), (1.922, 0.074), (2.395, 0.058))):
            fastener(f"panel-{index}-{side}", x, side * y, body(x, y) + 0.001, 0.0048)
        for index, (x, y) in enumerate(((0.514, 0.493), (0.517, 0.318), (-0.281, 0.443), (-0.641, 0.37))):
            fastener(f"pod-{index}-{side}", x, side * y, pod(x, y) + 0.001, 0.004)
    for index, (x, width) in enumerate(((1.354, 0.130), (2.404, 0.092))):
        seam = [(x, y, body(x, y) + 0.0005) for y in np.linspace(-width, width, 25)]
        loft(f"nose-joint-{index}", sweep(seam, 0.001, 0.0009, 2, 6), **GASKET)
    z = body(1.196, 0)
    saddle("aerial-base", [(1.196, 0, z-0.006, 0.019, 0.011), (1.196, 0, z+0.004, 0.017, 0.009),
                           (1.195, 0, z+0.014, 0.006, 0.005)], **CARBON)


def roll_hoop(parts):
    width = param("airbox", 1.0)

    def section(x, w, h, z=0.835):
        edge = superellipse(w * width, h, 2.35, 48, (0, z))
        return np.column_stack([np.full(48, x), edge])

    # Extend the painted intake lip beyond the cockpit cutout. A recessed
    # black throat occludes the open back of the cockpit from oblique views.
    form(parts["airbox-lip"], [section(-0.310, 0.106, 0.086), section(-0.183, 0.099, 0.086),
                                 section(-0.131, 0.087, 0.081), section(-0.134, 0.078, 0.074)])
    form(parts["airbox-throat"], [section(-0.134, 0.078, 0.074), section(-0.139, 0.076, 0.071),
                                    section(-0.151, 0.072, 0.069)])
    loft("airbox-screen", [section(-0.147, 0.076, 0.072), section(-0.16, 0.077, 0.073)],
         material_name="void", atlas=False)
    loft("roll-padding", [section(-0.124, 0.115, 0.045, 0.732), section(-0.152, 0.155, 0.070, 0.728),
                           section(-0.195, 0.14, 0.067, 0.734)], **GASKET)
    for side in (-1, 1):
        tube(f"intake-divider-{side}", [(-0.143, side * width * 0.052, 0.773),
             (-0.139, side * width * 0.035, 0.840), (-0.146, side * width * 0.027, 0.910)],
             0.006, 0.002, up=(0, 1, 0), samples=9, points=8, **CARBON)


def tailpipe():
    for label, profile, style in [
        ("bead", [(-2.102, 0.039), (-2.105, 0.042), (-2.108, 0.042), (-2.111, 0.040)], METAL),
        ("soot", [(-2.129, 0.034), (-2.126, 0.031), (-2.087, 0.029)], GASKET),
    ]:
        rings = []
        for x, radius in profile:
            rim = superellipse(radius, radius, 2, 40, (0, 0.405))
            rings.append(np.column_stack([np.full(40, x), rim]))
        loft(f"pipe-{label}", rings, caps=(False, label == "soot"), **style)


def fit():
    parts = {p["object"].name: p["object"] for p in PARTS}
    body = upper_skin(parts["monocoque"].data)
    pod = upper_skin(parts["sidepod.l"].data)
    for obj in parts.values():
        if obj.name == "roll-hoop-blade":
            raw = np.empty((len(obj.data.vertices), 3), np.float32)
            obj.data.vertices.foreach_get("co", raw.ravel())
            form(obj, np.column_stack([-raw[:, 1], raw[:, 0], raw[:, 2] - 0.025]))
        elif obj.name.startswith("mirror-"):
            mirror(obj, 1 if obj.name.endswith(".l") else -1)
        elif obj.name.startswith("halo-"):
            halo(obj)
        elif obj.name.startswith("shoulder-vane"):
            vanes(obj, pod)
        elif obj.name.startswith("cockpit-winglet"):
            vanes(obj, body)
    roll_hoop(parts)
    mountings()
    cooling(pod)
    skin_details(body, pod)
    tailpipe()
