import math

import numpy as np

from body import FRONT_AXLE, REAR_AXLE
from shapes import PARTS, lathe, loft, open_curve, superellipse, sweep, tube

FRONT = {"x": FRONT_AXLE, "y": 0.780, "radius": 0.3525, "width": 0.340, "name": "f"}
REAR = {"x": REAR_AXLE, "y": 0.750, "radius": 0.355, "width": 0.400, "name": "r"}
RIM_RADIUS = 0.2286


def tyre_profile(radius, width):
    half = width / 2
    # Round the shoulders progressively into a faintly crowned slick. Keep
    # the radius at the centre and the widest point on the sidewall.
    shoulder = [
        (half * 0.74, RIM_RADIUS + 0.002),
        (half * 0.85, RIM_RADIUS + 0.008),
        (half * 0.89, RIM_RADIUS + 0.010),
        (half * 0.93, RIM_RADIUS + 0.017),
        (half * 0.978, RIM_RADIUS + 0.036),
        (half, radius - 0.060),
        (half * 0.995, radius - 0.043),
        (half * 0.977, radius - 0.028),
        (half * 0.951, radius - 0.017),
        (half * 0.91, radius - 0.009),
        (half * 0.855, radius - 0.004),
        (half * 0.745, radius - 0.0019),
        (half * 0.51, radius - 0.0008),
        (half * 0.25, radius - 0.0002),
    ]
    return shoulder + [(0, radius)] + [(-x, r) for x, r in reversed(shoulder)]


def smooth_profile(points, count):
    return open_curve(np.asarray(points), count)


def normalise_uv(obj, side):
    layer = obj.data.uv_layers.active.data
    uv = np.empty(len(layer) * 2, np.float32)
    layer.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    uv = (uv - uv.min(axis=0)) / (uv.max(axis=0) - uv.min(axis=0))
    if side < 0:
        uv[:, 0] = 1 - uv[:, 0]
    layer.foreach_set("uv", uv.ravel())


def wheel_face(name, group, centre, side):
    def turn(label, material, profile, count=72):
        lathe(f"{name}-{label}", profile, centre, segments=count, sign=side, material_name=material,
              group=group, atlas=False, caps=(False, False), sharp_angle=math.radians(36))

    turn("cover", "carbon-part", [(0.015, 0.052), (0.019, 0.063), (0.024, 0.069), (0.019, 0.076),
          (0.011, 0.126), (0.010, 0.153), (0.014, 0.175), (0.025, 0.188),
          (0.042, 0.196), (0.048, 0.205), (0.049, 0.220), (0.046, 0.225)], 96)
    turn("lip-trim", "rim-dark", [(0.045, 0.198), (0.049, 0.202), (0.050, 0.207), (0.049, 0.210)], 96)
    turn("hub", "rim", [(0.017, 0.064), (0.025, 0.064), (0.027, 0.061),
                         (0.025, 0.056), (0.014, 0.050), (0.014, 0.028)])
    turn("rim-scribe", "titanium", [(0.023, 0.067), (0.025, 0.068), (0.025, 0.0695), (0.023, 0.071)])
    turn("boss", "rim-dark", [(0.013, 0.044), (0.023, 0.042), (0.031, 0.038),
                               (0.042, 0.035), (0.046, 0.029), (0.047, 0.019)], 40)
    turn("retainer", "titanium", [(0.035, 0.033), (0.039, 0.036), (0.041, 0.036), (0.043, 0.029)], 40)
    turn("nut", "wheel-nut", [(0.040, 0.026), (0.046, 0.029), (0.062, 0.029),
                              (0.065, 0.025), (0.065, 0.019), (0.061, 0.016)], 12)
    turn("spindle", "titanium", [(0.055, 0.017), (0.067, 0.017), (0.069, 0.015),
                                 (0.069, 0.011), (0.058, 0.010)], 32)
    turn("socket", "rim-dark", [(0.057, 0.012), (0.056, 0.0001)], 24)
    for k in range(12):
        angle = k * math.pi / 6
        x, z = centre[0] + 0.059 * math.cos(angle), centre[2] + 0.059 * math.sin(angle)
        tube(f"{name}-pin-{k}", [(x, centre[1] + side * depth, z) for depth in (0.023, 0.027)],
             0.0022, samples=2, points=6, material_name="titanium", group=group, atlas=False)
    for label, r, start, end, mat in (("valve", 0.005, 0.013, 0.023, "rim-dark"),
                                       ("valve-cap", 0.003, 0.022, 0.026, "titanium")):
        tube(f"{name}-{label}", [(centre[0] + 0.155, centre[1] + side * depth, centre[2] + 0.080)
             for depth in (start, end)], r, samples=2, points=10, material_name=mat, group=group, atlas=False)


def wheel(spec, side, corner):
    name = f"wheel-{spec['name']}{corner}"
    group = f"{name}-spin"
    centre = (spec["x"], side * spec["y"], spec["radius"])
    width = spec["width"]
    tyre = lathe(
        f"{name}-tyre",
        smooth_profile(tyre_profile(spec["radius"], width), 64),
        centre,
        segments=128,
        sign=side,
        material_name="tyre",
        group=group,
        atlas=False,
        caps=(False, False),
    )
    normalise_uv(tyre, side)
    half = width / 2
    rim_profile = [
        (-half * 0.72, RIM_RADIUS + 0.006),
        (-half * 0.74, RIM_RADIUS - 0.012),
        (-half * 0.60, RIM_RADIUS - 0.022),
        (0.0, RIM_RADIUS - 0.030),
        (half * 0.60, RIM_RADIUS - 0.022),
        (half * 0.74, RIM_RADIUS - 0.012),
        (half * 0.72, RIM_RADIUS + 0.006),
    ]
    lathe(
        f"{name}-rim",
        open_curve(np.asarray(rim_profile), 22),
        centre,
        segments=96,
        material_name="rim",
        group=group,
        atlas=False,
        caps=(False, False),
    )
    outward = side
    face = centre[1] + outward * half * 0.42
    wheel_face(name, group, (centre[0], face, centre[2]), outward)
    lathe(
        f"{name}-lip",
        [(0.046, RIM_RADIUS + 0.004), (0.054, RIM_RADIUS + 0.008), (0.056, RIM_RADIUS - 0.006), (0.044, RIM_RADIUS - 0.012)],
        (centre[0], face, centre[2]),
        segments=96,
        sign=outward,
        material_name="rim",
        group=group,
        atlas=False,
        caps=(False, False),
    )
    lathe(
        f"{name}-backing",
        [(0.0, 0.03), (0.0, RIM_RADIUS - 0.018)],
        (centre[0], centre[1] - outward * half * 0.10, centre[2]),
        segments=64,
        sign=outward,
        material_name="rim-dark",
        group=group,
        atlas=False,
        caps=(False, False),
    )
    inner_face = centre[1] - outward * half * 0.20
    pivot = name
    lathe(
        f"{name}-disc",
        [(0.0, 0.086), (0.0, 0.158), (0.008, 0.160), (0.012, 0.150), (0.016, 0.160), (0.024, 0.150), (0.028, 0.160), (0.032, 0.158), (0.032, 0.086)],
        (centre[0], inner_face, centre[2]),
        segments=96,
        sign=-outward,
        material_name="brake",
        group=group,
        atlas=False,
    )
    lathe(
        f"{name}-bell",
        [(-0.005, 0.040), (-0.004, 0.086), (0.040, 0.092), (0.046, 0.075), (0.046, 0.040)],
        (centre[0], inner_face, centre[2]),
        segments=48,
        sign=-outward,
        material_name="titanium",
        group=group,
        atlas=False,
    )
    for k, offset in enumerate((-0.52, 0.52)):
        cx = math.cos(math.pi - 0.72 + offset * 0.5) * 0.15
        cz = math.sin(math.pi - 0.72 + offset * 0.5) * 0.15
        tube(
            f"{name}-caliper-{k}",
            [
                (centre[0] + cx, inner_face - outward * 0.006, centre[2] + cz),
                (centre[0] + cx, inner_face - outward * 0.040, centre[2] + cz),
            ],
            0.032,
            0.024,
            power=3.0,
            samples=4,
            points=14,
            up=(0, 0, 1),
            material_name="caliper",
            group=pivot,
            atlas=False,
        )
    lathe(
        f"{name}-duct",
        [(0.05, 0.05), (0.052, 0.172), (0.06, 0.196), (0.085, 0.202), (0.092, 0.194), (0.098, 0.206), (0.112, 0.206), (0.13, 0.17), (0.13, 0.04)],
        (centre[0], inner_face - outward * 0.04, centre[2]),
        segments=48,
        sign=-outward,
        material_name="carbon-part",
        group=pivot,
        atlas=False,
    )
    tube(
        f"{name}-duct-scoop",
        [
            (centre[0] + 0.24, inner_face - outward * 0.10, centre[2] + 0.04),
            (centre[0] + 0.10, inner_face - outward * 0.09, centre[2] + 0.06),
        ],
        0.038,
        0.055,
        power=2.6,
        samples=8,
        points=16,
        up=(0, 0, 1),
        material_name="carbon-part",
        group=pivot,
        atlas=False,
    )


def bind_link(part, corner, root, joint):
    # All sections of a link share one moving ball joint. Encode its offset
    # from the hub in glTF axes and how far along the link each vertex lies.
    # The Blender exporter flips V, so pre-flip the second channel of each UV.
    spec = FRONT if corner[0] == "f" else REAR
    hub = np.array([spec["x"], spec["y"] * np.sign(joint[1]), spec["radius"]])
    dx, dy, dz = joint - hub
    part["group"] = f"links-{corner}"
    mesh = part["object"].data
    axis = (joint - root) / np.dot(joint - root, joint - root)
    mesh.uv_layers.new(name="Joint")
    reach_uv = mesh.uv_layers.new(name="Reach")
    # Adding a UV layer can invalidate earlier references.
    joint_uv = mesh.uv_layers["Joint"]
    for loop in mesh.loops:
        y, neg_x, z = mesh.vertices[loop.vertex_index].co
        weight = np.clip(np.dot(np.array([-neg_x, y, z]) - root, axis), 0, 1)
        joint_uv.data[loop.index].uv = (0.5 + dy, 0.5 - dz)
        reach_uv.data[loop.index].uv = (0.5 + dx, 1 - weight)
    mesh.uv_layers.active_index = 0


def arm(name, start, end, chord=0.026, thick=0.0065, density=0.6):
    first = len(PARTS)
    tube(name, [start, end], chord, thick, power=3.5, samples=8, points=16, density=density)
    start = np.asarray(start, np.float64)
    end = np.asarray(end, np.float64)
    along = (end - start) / np.linalg.norm(end - start)
    for k, (point, inward) in enumerate(((end, -along), (start, along))):
        tube(f"{name}-clevis-{k}", [point + inward * 0.034, point + inward * 0.004], 0.0085, samples=4, points=12, material_name="titanium", atlas=False)
        tube(f"{name}-bolt-{k}", [point + inward * 0.012 + np.array([0, 0, 0.014]), point + inward * 0.012 - np.array([0, 0, 0.014])], 0.0042, samples=3, points=10, material_name="titanium", atlas=False, up=(1, 0, 0))

    root, joint = sorted((start, end), key=lambda p: abs(p[1]))
    for part in PARTS[first:]:
        bind_link(part, name[-2:], root, joint)
    pickup(name, root, joint, chord)


def pickup(name, root, joint, chord):
    side = np.sign(joint[1])
    pivot = "wheel-" + name[-2:]
    x, y, z = root
    # Enclose the inboard pin in a tapered composite boot set into the tub.
    rings = []
    for inset, scale in ((0.069, 1.15), (0.009, 1.10), (-0.004, 0.97), (-0.016, 0.69)):
        edge = superellipse((chord + 0.009) * scale, 0.020 * scale, 2.6, 16)
        rings.append(np.column_stack([x + edge[:, 0], np.full(16, y - side * inset), z + edge[:, 1]]))
    loft(f"{name}-mount", rings, material_name="carbon-part", atlas=False)
    # These bosses steer with the upright but do not rotate with the tyre.
    if "upper-b" in name or "lower-b" in name:
        return
    x, y, z = joint
    lathe(f"{name}-joint", [(-0.028, 0.021), (-0.020, 0.025), (0.0, 0.020), (0.009, 0.014)],
          (x, y, z), sign=-side, segments=16, material_name="rim-dark", group=pivot, atlas=False)
    tube(f"{name}-axis", [(x, y, z - 0.017), (x, y, z + 0.017)], 0.0075, samples=2, points=8,
         up=(1, 0, 0), material_name="titanium", group=pivot, atlas=False)


def upright(spec, side, corner):
    pivot = f"wheel-{spec['name']}{corner}"
    x = spec["x"]
    y = spec["y"] - spec["width"] / 2 - 0.024
    z = spec["radius"]
    # A forged web ties the wishbones, steering arm and pushrod to the hub.
    for k, (tip, lift, depth) in enumerate(((0, 0.525, 0), (0, 0.201, 0), (0.13, 0.300, 0.010))):
        if spec is REAR and k == 2:
            tip, lift = -0.13, 0.26
        path = [(x, side * (y + 0.018), z), (x + tip, side * (y - depth), lift)]
        tube(f"{pivot}-web-{k}", path, 0.025, 0.020, power=2.6, samples=3, points=12, up=(0, 1, 0),
             material_name="rim-dark", group=pivot, atlas=False)
    lathe(f"{pivot}-bearing", [(0.07, 0.09), (0.016, 0.090), (0.001, 0.073),
          (-0.006, 0.046), (-0.007, 0.027)], (x, side * y, z), sign=side, segments=40,
          material_name="rim-dark", group=pivot, atlas=False)
    lathe(f"{pivot}-bearing-trim", [(0.003, 0.076), (-0.001, 0.074), (-0.002, 0.071)],
          (x, side * y, z), sign=side, segments=40, material_name="titanium", group=pivot, atlas=False,
          caps=(False, False))


def suspension(spec, side):
    label = f"{spec['name']}{'l' if side > 0 else 'r'}"
    x = spec["x"]
    flip = np.array([1, side, 1])
    point = lambda p: tuple(np.array(p) * flip)
    if spec["name"] == "f":
        top = point((x, 0.590, 0.525))
        low = point((x, 0.600, 0.215))
        arm(f"susp-upper-a-{label}", point((1.78, 0.150, 0.445)), top, 0.044, 0.0065, 1.4)
        arm(f"susp-upper-b-{label}", point((1.30, 0.190, 0.500)), top, 0.016, 0.0075)
        arm(f"susp-lower-a-{label}", point((1.70, 0.150, 0.215)), low, 0.040, 0.0065, 1.2)
        arm(f"susp-lower-b-{label}", point((1.30, 0.180, 0.195)), low, 0.016, 0.0075)
        arm(f"susp-push-{label}", point((x - 0.03, 0.575, 0.235)), point((1.55, 0.165, 0.445)), 0.016, 0.0075)
        arm(f"susp-toe-{label}", point((x + 0.13, 0.585, 0.300)), point((1.86, 0.120, 0.285)), 0.014, 0.0065)
    else:
        top = point((x, 0.545, 0.525))
        low = point((x, 0.550, 0.195))
        arm(f"susp-upper-a-{label}", point((-1.28, 0.120, 0.395)), top)
        arm(f"susp-upper-b-{label}", point((-1.93, 0.040, 0.340)), top)
        arm(f"susp-lower-a-{label}", point((-1.25, 0.130, 0.160)), low)
        arm(f"susp-lower-b-{label}", point((-1.93, 0.045, 0.245)), low)
        arm(f"susp-push-{label}", point((x + 0.03, 0.530, 0.230)), point((-1.56, 0.075, 0.420)), 0.016, 0.0075)
        arm(f"susp-toe-{label}", point((x - 0.13, 0.535, 0.260)), point((-1.90, 0.055, 0.290)), 0.014, 0.0065)


def duct_vanes(spec, side, corner):
    name = f"wheel-{spec['name']}{corner}"
    x = spec["x"]
    z = spec["radius"]
    plane = spec["y"] - spec["width"] / 2 - 0.052
    # Carbon fence linking the front cascade to the brake drum.
    carbon = dict(material_name="carbon-part", group=name, atlas=False)
    spine = [(x + reach, side * (plane - 0.017), z + 0.023) for reach in (0.11, 0.16, 0.21)]
    loft(f"{name}-fence", sweep(spine, 0.003, [0.048, 0.067, 0.056], 3.6, 12), **carbon)
    for h in (0.038, 0.002):
        tube(f"{name}-bridge-{h}", [(x + 0.166, side * (plane - 0.017), z + h),
                                    (x + 0.168, side * (plane + 0.069), z + h)],
             0.024, 0.004, samples=3, points=10, **carbon)
    for i, height in enumerate((0.060, 0.022, -0.016)):
        y0 = plane - 0.008
        y1 = plane - 0.092
        path = np.array(
            [
                (x + 0.205, side * y0, z + height),
                (x + 0.150, side * ((y0 + y1) / 2), z + height + 0.010),
                (x + 0.115, side * y1, z + height + 0.006),
            ]
        )
        tube(f"duct-vane-{i}.{corner}", path, 0.028, 0.0028, power=3.0, samples=12, points=12, group=name, density=0.9)


def wake_fin(spec, side, corner):
    name = f"wheel-{spec['name']}{corner}"
    y = spec["y"] - spec["width"] / 2 - 0.016
    rings = []
    for angle in np.radians(np.linspace(48, 104, 24)):
        t = (angle - np.radians(48)) / np.radians(56)
        inner = RIM_RADIUS - 0.038
        outer = RIM_RADIUS + 0.040 + 0.012 * math.sin(math.pi * t)
        c, s_ = math.cos(angle), math.sin(angle)
        lean = -0.006 * t
        ring = []
        for r, dy in ((inner, -0.0018), (outer, -0.0018), (outer, 0.0018), (inner, 0.0018)):
            ring.append((spec["x"] + c * r, side * (y + lean + dy), spec["radius"] + s_ * r))
        rings.append(ring)
    loft(f"wake-fin.{corner}", np.asarray(rings), material_name="carbon-part", group=name, atlas=False, sharp_angle=math.radians(40))


def driveshaft(side):
    first = len(PARTS)
    tube(f"driveshaft.{side}", [(REAR["x"], side * 0.13, 0.330), (REAR["x"], side * 0.40, 0.350), (REAR["x"], side * 0.56, REAR["radius"])], 0.021, samples=10, points=14, material_name="carbon-part", atlas=False)
    for y in (0.15, 0.53):
        tube(f"cv-boot-{y}.{side}", [(REAR["x"], side * (y - 0.025), 0.33 + 0.02 * (y - 0.15)), (REAR["x"], side * (y + 0.025), 0.33 + 0.02 * (y - 0.15))], 0.032, samples=6, points=16, material_name="rim-dark", atlas=False)

    for part in PARTS[first:]:
        bind_link(part, "rl" if side > 0 else "rr", np.array([REAR["x"], side * 0.13, 0.33]),
                  np.array([REAR["x"], side * 0.56, REAR["radius"]]))


def build_running():
    for spec in (FRONT, REAR):
        for side, corner in ((1, "l"), (-1, "r")):
            wheel(spec, side, corner)
            suspension(spec, side)
            upright(spec, side, corner)
            if spec["name"] == "f":
                duct_vanes(spec, side, corner)
                wake_fin(spec, side, corner)
            else:
                driveshaft(side)
