import json
import math

import numpy as np

from landmark_frontages import Face, elevations
from landmark_mesh import UP, srgb
from landmark_pit import unit_plant
from landmark_services import Wall, condenser, corner_pipes, dumpster, furnish, pallets, rooftop

EARTH_RADIUS = 6378137.0
TIMING_LINE = 13826373967
STYLES = {
    "media": {"wall": "#b3a78f", "trim": "#d8d3c6", "roof": "#a39d90", "bands": True, "plant": 6, "parapet": 0.9},
    "office": {"wall": "#b7aa90", "trim": "#dcd8cc", "roof": "#a9a395", "bands": True, "plant": 2, "parapet": 0.7},
    "medical": {"wall": "#b5a992", "trim": "#cfc8b8", "roof": "#9c988f", "bands": True, "plant": 2, "parapet": 0.6},
    "hall": {"wall": "#d0cfc8", "trim": "#dedcd3", "roof": "#c3c1b8", "bands": False, "plant": 2, "parapet": 0.5},
    "shed": {"wall": "#bfc0bd", "trim": "#9da2a6", "roof": "#bcbcb6", "bands": False, "plant": 0, "parapet": 0.0, "pitch": 1.2},
    "concession": {"wall": "#cbbfa8", "trim": "#7a2d2a", "roof": "#aca698", "bands": True, "plant": 1, "parapet": 0.4},
    "pavilion": {"wall": "#ece9e1", "trim": "#2c4d7a", "roof": "#c4c1b6", "bands": True, "plant": 0, "parapet": 0.3, "eave": 1.6},
    "timber": {"wall": "#8e6240", "trim": "#5a3c27", "roof": "#3f2d22", "bands": False, "plant": 0, "parapet": 0.0, "pitch": 2.6},
    "dining": {"wall": "#3b3f45", "trim": "#c9a646", "roof": "#a7a297", "bands": True, "plant": 2, "parapet": 0.8, "eave": 2.4},
    "station": {"wall": "#e9e9e6", "trim": "#151517", "roof": "#b8222b", "bands": True, "plant": 0, "parapet": 0.6},
}
BUILDINGS = {
    460658887: ("office", 7.6),
    460658886: ("medical", 4.0),
    460683362: ("hall", 6.6),
    460683363: ("hall", 6.6),
    820304942: ("hall", 6.3),
    1216518884: ("concession", 4.2),
    1216518885: ("concession", 4.2),
    820304940: ("concession", 4.2),
    1216518886: ("concession", 3.6),
    1216518887: ("hall", 6.0),
    847730369: ("pavilion", 3.6),
    998801550: ("pavilion", 3.4),
    847784654: ("pavilion", 3.4),
    998803425: ("pavilion", 3.4),
    1183793496: ("hall", 9.0),
    1183793499: ("shed", 7.0),
    1183793502: ("shed", 6.0),
    1183793501: ("shed", 4.0),
    820304944: ("shed", 5.0),
    847709729: ("shed", 4.4),
    1227207779: ("hall", 5.0),
    1227207781: ("office", 3.4),
    847728917: ("pavilion", 3.0),
    847728920: ("pavilion", 3.0),
    884805721: ("office", 4.4),
    847709730: ("office", 3.2),
    1528618067: ("station", 6.0),
    1528618072: ("timber", 6.0),
    1528624093: ("station", 7.0),
}
CLEARED = (376713393, 847781223, 1183793498)
MEDIA = 376713392
MEDIA_CUT = (5420.0, 69.0)
MEDIA_HEIGHT = 7.8
MEDIA_WING = 5.6
DINING = ((-94.3, 183.3), (-84.7, 162.0), (-161.1, 127.7), (-170.7, 149.0))
GARAGE = ((263.5, 640.0), 145.0, 100.0, 58.0, 6)
GARAGE_TIER = 3.0
BAND = (1.3, 2.7)
STOREY = 3.6
SKIRT = 0.6
PLANT_SEED = 7
GLASS = srgb("#232b33")
SERVICES_SEED = 97
PIPE_TONES = ("#c9c6bb", "#aeb1b0", "#8d8f8d")
OPEN_WALLS = ("hall", "shed", "timber")
BANDED = ("office", "medical", "concession", "media")


def outlines(root):
    data = json.loads((root / "source" / "osm.json").read_text())
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in data["elements"] if e["type"] == "node"}
    lat0, lon0 = nodes[TIMING_LINE]

    def local(node):
        lat, lon = nodes[node]
        return (math.radians(lon - lon0) * math.cos(math.radians(lat0)) * EARTH_RADIUS, math.radians(lat - lat0) * EARTH_RADIUS)

    ways = {e["id"]: e for e in data["elements"] if e["type"] == "way"}
    found = {}
    for way in (*BUILDINGS, *CLEARED, MEDIA):
        points = [local(n) for n in ways[way]["nodes"][:-1]]
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1])) / 2
        found[way] = points if area > 0 else points[::-1]
    return found


def walls(part, ring, low, high, colour):
    for a, b in zip(ring, ring[1:] + ring[:1]):
        part.poly([np.array([*a, low]), np.array([*b, low]), np.array([*b, high]), np.array([*a, high])], colour)


def bands(glass, ring, floor, height):
    for a, b in zip(ring, ring[1:] + ring[:1]):
        a, b = np.asarray(a), np.asarray(b)
        length = np.linalg.norm(b - a)
        if length < 4.0:
            continue
        along = (b - a) / length
        out = np.array([along[1], -along[0]]) * 0.04
        for z in np.arange(0.0, height - BAND[1] + 0.2, STOREY):
            p, q = a + along * 0.8 + out, b - along * 0.8 + out
            glass.poly([np.array([*p, floor + z + BAND[0]]), np.array([*q, floor + z + BAND[0]]), np.array([*q, floor + z + BAND[1]]), np.array([*p, floor + z + BAND[1]])], GLASS)


def longest(ring):
    edges = [np.asarray(b, float) - np.asarray(a, float) for a, b in zip(ring, ring[1:] + ring[:1])]
    edge = max(edges, key=np.linalg.norm)
    return np.array([*(edge / np.linalg.norm(edge)), 0.0])


def within(ring, point):
    x, y = point[:2]
    crossed = [(a[1] > y) != (b[1] > y) and x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]) for a, b in zip(ring, ring[1:] + ring[:1])]
    return sum(crossed) % 2 == 1


def services(parts, site, style, height, fronts, ring, top, placed):
    paint = parts("buildings", "paint")
    seed = int(abs(ring[0][0] * 71 + ring[0][1] * 29))
    rng = np.random.default_rng(SERVICES_SEED + seed)
    tone = srgb(PIPE_TONES[seed % len(PIPE_TONES)])
    for face, width, doors in fronts:
        wall = Wall(face, width, height, site.ground, rng, paint)
        wall.taken += doors
        if style in OPEN_WALLS:
            corner_pipes(wall, height - 0.25, tone)
            furnish(wall, "shed" if style == "shed" else "hall")
        elif style in BANDED:
            if style != "media":
                corner_pipes(wall, height - 0.3, tone, 60.0)
            for build, half in ((condenser, 0.75), (dumpster, 1.1), (pallets, 0.8)):
                x = wall.spot(half) if rng.random() < 0.3 else None
                if x is not None:
                    build(wall, x)
    if style in ("shed", "timber", "pavilion", "station"):
        return
    along = longest(ring)
    span = np.ptp(np.asarray(ring) @ along[:2]), np.ptp(np.asarray(ring) @ np.cross(UP, along)[:2])
    centre = np.array([*np.mean(np.asarray(ring), axis=0), top + 0.08])
    count = int(np.clip(span[0] * span[1] / 55, 3, 12))

    def clear(spot):
        return within(ring, spot) and all(np.linalg.norm(spot[:2] - at) > 3.6 for at in placed)

    rooftop(paint, centre, along, np.cross(UP, along), (span[0] * 0.36, span[1] * 0.32), rng, count, clear)


def building(parts, site, style, height, ring, rng, label):
    ground = site.ground
    look = STYLES[style]
    paint, glass = parts("buildings", "paint"), parts("buildings", "glass")
    floors = [ground(x, y) for x, y in ring]
    floors = [z for z in floors if z is not None]
    if not floors:
        return
    floor, low = max(floors), min(floors) - SKIRT
    wall, trim, roof = srgb(look["wall"]), srgb(look["trim"]), srgb(look["roof"])
    walls(paint, ring, low, floor + height, wall)
    parapet = look["parapet"]
    if parapet:
        walls(paint, ring, floor + height, floor + height + parapet, trim)
    pitch = look.get("pitch", 0.0)
    centre = np.mean(np.asarray(ring), axis=0)
    if pitch:
        apex = np.array([*centre, floor + height + pitch])
        for a, b in zip(ring, ring[1:] + ring[:1]):
            paint.poly([np.array([*a, floor + height]), np.array([*b, floor + height]), apex], roof)
    else:
        paint.poly([np.array([x, y, floor + height + 0.05]) for x, y in ring], roof)
    eave = look.get("eave", 0.0)
    if eave:
        grown = [np.asarray(p) + (np.asarray(p) - centre) / max(np.linalg.norm(np.asarray(p) - centre), 1e-6) * eave for p in ring]
        lip = floor + height + parapet
        paint.poly([np.array([x, y, lip]) for x, y in grown], roof)
        walls(paint, [tuple(p) for p in grown], lip - 0.35, lip, trim)
    if look["bands"]:
        bands(glass, ring, floor, height)
    placed = []
    for _ in range(look["plant"]):
        spot = centre + rng.uniform(-0.25, 0.25, 2) * np.ptp(np.asarray(ring), axis=0)
        size = rng.uniform(1.2, 2.6, 2)
        along = longest(ring)
        placed.append(spot)
        unit_plant(paint, paint, np.array([*spot, floor + height + 0.08]), along, np.cross(UP, along), 2 * size[0], 1.2 + 0.5 * size[1], 1.3 + 0.2 * size[1])
    fronts = elevations(parts, ring, floor, height, style, trim, site.write) if label != "media centre wing" else []
    if fronts:
        services(parts, site, style, height + parapet, fronts, ring, floor + height, placed)
    parts.footprint(label, ring)


def clip(ring, point, normal):
    out = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        da, db = (np.asarray(a) - point) @ normal, (np.asarray(b) - point) @ normal
        if da <= 0:
            out.append(tuple(a))
        if (da < 0) != (db < 0):
            t = da / (da - db)
            out.append(tuple(np.asarray(a) + (np.asarray(b) - np.asarray(a)) * t))
    return out


def media(parts, site, ring, rng):
    cut = site.line.at(MEDIA_CUT[0], MEDIA_CUT[1])[:2]
    along = site.line.direction(MEDIA_CUT[0])[:2]
    normal = np.array([-along[1], along[0]])
    building(parts, site, "media", MEDIA_WING, ring, rng, "media centre wing")
    upper = clip(ring, cut, normal)
    if len(upper) >= 3:
        building(parts, site, "media", MEDIA_HEIGHT, upper, rng, "media centre")


def box_ring(centre, axis, length, width):
    u = np.array([math.cos(math.radians(axis)), math.sin(math.radians(axis))])
    v = np.array([-u[1], u[0]])
    c = np.asarray(centre, float)
    return [tuple(c + u * a * length / 2 + v * b * width / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def garage(parts, ground, rng):
    centre, axis, length, width, tiers = GARAGE
    ring = box_ring(centre, axis, length, width)
    concrete, paint = parts("garage", "concrete"), parts("garage", "paint")
    floors = [ground(x, y) for x, y in ring]
    floor = max(z for z in floors if z is not None)
    low = min(z for z in floors if z is not None) - SKIRT
    parts.footprint("lot c garage", ring)
    u = np.array([math.cos(math.radians(axis)), math.sin(math.radians(axis)), 0.0])
    v = np.array([-u[1], u[0], 0.0])
    c = np.array([*centre, floor])
    top = (tiers - 1) * GARAGE_TIER
    for k in range(tiers):
        z = k * GARAGE_TIER
        concrete.slab(c - u * length / 2 - v * width / 2 + UP * (z - 0.35 if k else low - floor), u * length, v * width, 0.35 if k else floor - low + 0.1, srgb("#a4a19b"))
        if k:
            for a, b in zip(ring, ring[1:] + ring[:1]):
                concrete.poly([np.array([*a, floor + z]), np.array([*b, floor + z]), np.array([*b, floor + z + 1.1]), np.array([*a, floor + z + 1.1])], srgb("#b7b3ab"))
    for a in np.linspace(-length / 2 + 4, length / 2 - 4, 12):
        for b in np.linspace(-width / 2 + 4, width / 2 - 4, 5):
            concrete.box(c + u * a + v * b + UP * top / 2, u * 0.3, v * 0.3, UP * top / 2, srgb("#9a978f"))
    for a in (-length / 2 + 5, length / 2 - 5):
        concrete.slab(c + u * (a - 3) + v * (width / 2 - 7) - UP * 0.5, u * 6, v * 6, top + 3.6, srgb("#8c8880"))
    for sign in (-1, 1):
        bays = Face(parts, "buildings", c + v * sign * (width / 2), -u * sign, v * sign)
        for x in np.linspace(-length / 2 + 5, length / 2 - 5, 11):
            bays.bar(x, 0.2, top / 2, 0.44, 0.61, top, srgb("#9c9996"))
        for z in np.arange(GARAGE_TIER, top + 0.5, GARAGE_TIER):
            bays.bar(0, 0.08, z - 0.18, length, 0.24, 0.36, srgb("#595e65"))
        for x in [-length / 2 + 5, length / 2 - 5]:
            bays.bar(x, 0.36, top / 2, 2.6, 0.42, top + 1.9, srgb("#b92034"))
            for z in np.arange(GARAGE_TIER, top + 0.5, GARAGE_TIER):
                bays.bar(x, 0.59, z - 0.11, 2.62, 0.1, 0.24, srgb("#f5ebe4"))
    for a in np.linspace(-length / 2 + 6, length / 2 - 6, 6):
        for b in (-width / 2 + 6, width / 2 - 6):
            pole = c + u * a + v * b + UP * top
            paint.rod(pole, pole + UP * 9.0, 0.12, srgb("#6b6e72"), 5)
            paint.box(pole + UP * 9.1, u * 0.6, v * 0.3, UP * 0.15, srgb("#3a3c40"))
    for k in range(int(tiers * 1.5)):
        spot = c + u * rng.uniform(-length / 2 + 6, length / 2 - 6) + v * rng.uniform(-width / 2 + 6, width / 2 - 6) + UP * top
        paint.box(spot + UP * 0.7, u * 2.2, v * 0.9, UP * 0.7, (srgb("#e9e9e6"), srgb("#1d1e20"), srgb("#8f9296"))[k % 3])


def build(parts, site):
    found = outlines(site.root)
    rng = np.random.default_rng(PLANT_SEED)
    for way, (style, height) in BUILDINGS.items():
        building(parts, site, style, height, found[way], rng, f"{style} {way}")
    for way in CLEARED:
        parts.footprint(f"cleared {way}", found[way], solid=False)
    media(parts, site, found[MEDIA], rng)
    building(parts, site, "dining", 7.0, list(DINING), rng, "t20 dining")
    garage(parts, site.ground, rng)
