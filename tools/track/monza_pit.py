import numpy as np
from scipy.interpolate import PchipInterpolator

from boulevard import eased, on_arc
from dunebay import ROUND, right_pit_lane

LAP_LENGTH = 5793.0
CONTROL_LINE = -2.0
START_LINE = 307.8
POLE_LINE = 305.5
START_LIGHTS = START_LINE + 6.0
REAL_LIGHTS = 345.5
SAFETY_CAR_LINES = (5630.6, 709.4)
PIT_LIMIT_LINE = 5703.1
GRID_SLOTS = 22
GRID_SPACING = 8.0
GRID_CENTRE = -1.0
GRID_LATERAL = 3.0
GRID_NOSE = 2.6
PIT_ENTRY = 5585.0
PIT_WALL_START = 5697.0
GARAGE_START = 2.0
PIT_WALL_END = 344.0
PIT_EXIT = 480.0
PIT_BLEND_END = 818.0
PIT_WALL = 13.05
FAST_LANE = 17.75
BOX_LATERAL = 25.15
GARAGE_FRONT = 29.65
PIT_WALL_DECK = 2.1
PIT_DECK_START = 5702.0
PIT_DECK_END = 340.0
PIT_DECK_RAMP = 7.0
PIT_LANE_SIGN = 20.85
PIT_SPEED = 80
PIT_SHIFT_RAMP = 80.0
GARAGE_BAYS = 25
BAY_SPACING = 12.2
PLAYER_BAY = 7
ENTRY_LANE = 4.4
ENTRY_OUTER = 3.2
ENTRY_OPENING = 40.0
EXIT_CLEAR = 0.3
CLAMP_SOFTNESS = 0.6
FRAME_BLEND = 80.0
BLEND_INSET = 2.3
BLEND_FROM = 452.0
BLEND_SETTLED = 600.0
LANE = (
    (5560.0, 6.6), (5605.0, 8.0), (5642.0, 10.5), (5662.0, 13.1), (5682.0, 15.9), (5697.0, 17.4), (5709.0, 17.75),
    (5740.0, 17.75), (LAP_LENGTH + 336.0, 17.75), (LAP_LENGTH + 350.0, 16.9), (LAP_LENGTH + 364.0, 15.0),
    (LAP_LENGTH + 378.0, 13.1), (LAP_LENGTH + 402.0, 10.6), (LAP_LENGTH + 427.0, 8.3), (LAP_LENGTH + 452.0, 6.2),
    (LAP_LENGTH + 482.0, 4.3), (LAP_LENGTH + 507.0, 3.8), (LAP_LENGTH + 542.0, 3.3), (LAP_LENGTH + 600.0, 2.7),
    (LAP_LENGTH + 818.0, 2.7),
)
FAST_LANE_LINES = 1.775
LINE_STEP = 2.0
ENTRY_LINES = {
    "inner": ((5634.0, 6.3), (5650.0, 8.5), (5660.0, 9.5), (5670.0, 10.8), (5680.0, 12.1), (5697.0, 14.0), (5703.0, 14.9)),
    "outer": (
        (5576.0, 6.2), (5590.0, 8.2), (5610.0, 9.7), (5633.0, 11.8), (5650.0, 13.8), (5660.0, 15.3), (5670.0, 16.8),
        (5680.0, 17.7), (5692.0, 18.75),
    ),
}
EXIT_LINES = {
    "inner": (
        (336.0, 15.4), (341.0, 14.75), (347.0, 14.1), (352.0, 13.5), (361.0, 12.5), (377.0, 10.3), (397.0, 8.6), (417.0, 6.9), (427.0, 5.5), (447.0, 3.7),
        (467.0, 2.0), (487.0, 1.7), (547.0, 1.2), (600.0, 0.8), (700.0, 0.32), (818.0, 0.25),
    ),
    "outer": (
        (338.0, 19.45), (346.0, 19.1), (352.0, 18.55), (361.0, 17.2), (377.0, 15.6), (397.0, 13.7), (407.0, 12.8), (437.0, 10.1), (457.0, 8.5),
        (477.0, 6.7), (487.0, 6.1),
    ),
}
LINES_FULL_FROM = 5710.0
LINES_FULL_TO = 331.0


def same(mark):
    return mark % LAP_LENGTH


def garage_end():
    return GARAGE_START + GARAGE_BAYS * BAY_SPACING


def straight_shift(s, shift, length, at=None):
    if np.ndim(shift) == 0:
        return float(shift)
    at = at or same
    rows = on_arc(s, at(GARAGE_START), at(garage_end()), length)
    return float(np.mean(np.asarray(shift)[rows]))


def frame_shift(s, shift, length, at=None):
    if np.ndim(shift) == 0:
        return np.full(len(s), float(shift))
    at = at or same
    start, end = at(PIT_WALL_START), at(PIT_WALL_END)
    before = eased(((start - s) % length) / FRAME_BLEND)
    after = eased(((s - end) % length) / FRAME_BLEND)
    free = np.where(on_arc(s, start, end, length), 0.0, np.minimum(before, after))
    return straight_shift(s, shift, length, at) * (1 - free) + np.asarray(shift) * free


def real_lane(s, length, shift=0.0, at=None):
    at = at or same
    first = at(LANE[0][0])
    along = np.array([(at(mark) - first) % length for mark, _ in LANE])
    lateral = np.array([value for _, value in LANE])
    run = (s - first) % length
    inside = run <= along[-1]
    lane = PchipInterpolator(along, lateral)(np.minimum(run, along[-1]))
    return inside, lane + frame_shift(s, shift, length, at)


def painted_line(kind, fast_lane):
    along_garages = fast_lane + (FAST_LANE_LINES if kind == "outer" else -FAST_LANE_LINES)
    marks = [
        *ENTRY_LINES[kind], (LINES_FULL_FROM, along_garages), (LINES_FULL_FROM + 10.0, along_garages),
        (LAP_LENGTH + LINES_FULL_TO - 10.0, along_garages), (LAP_LENGTH + LINES_FULL_TO, along_garages),
        *((LAP_LENGTH + s, lateral) for s, lateral in EXIT_LINES[kind]),
    ]
    along, lateral = np.array(marks).T
    straight = (LINES_FULL_FROM, LAP_LENGTH + LINES_FULL_TO)
    rows = np.append(np.arange(along[0], along[-1], LINE_STEP), along[-1])
    rows = np.concatenate([rows[rows <= straight[0]], rows[rows >= straight[1]]])
    fitted = PchipInterpolator(along, lateral)(rows)
    return [[round(float(s % LAP_LENGTH), 2), round(float(v), 3)] for s, v in zip(rows, fitted)]


def lane_profile(s, half, length, shift=0.0, at=None):
    inside, lane = real_lane(s, length, shift, at)
    floor = half + ENTRY_LANE / 2
    over = np.where(inside, np.clip((lane - floor) / CLAMP_SOFTNESS, -40.0, 40.0), -40.0)
    return floor + CLAMP_SOFTNESS * np.log1p(np.exp(over))


def exit_mark(s, half, length, shift=0.0, at=None):
    at = at or same
    _, lane = real_lane(s, length, shift, at)
    apart = lane - ENTRY_LANE / 2 >= half + EXIT_CLEAR
    rows = np.flatnonzero(on_arc(s, at(PIT_WALL_END), at(PIT_EXIT), length))
    rows = rows[np.argsort((s[rows] - at(PIT_WALL_END)) % length)]
    return float(s[rows[np.argmin(apart[rows])] - 1])


def pit_side(s, right, lane, half, length, shift=0.0, at=None):
    at = at or same
    entry, exit_ = at(PIT_ENTRY), exit_mark(s, half, length, shift, at)
    start, end = at(PIT_WALL_START), at(PIT_WALL_END)
    opening = eased(((s - entry + ENTRY_OPENING) % length) / ENTRY_OPENING)
    closing = eased(((exit_ - s) % length) / ENTRY_OPENING)
    inside = on_arc(s, (entry - ENTRY_OPENING) % length, exit_, length)
    ramp = np.where(inside, np.minimum(opening, closing), 0.0)
    walled = on_arc(s, (start - 60.0) % length, (end + 60.0) % length, length)
    grow = eased(((s - (start - 60.0)) % length) / 60.0)
    shrink = eased((((end + 60.0) - s) % length) / 60.0)
    building = np.where(walled, np.minimum(grow, shrink), 0.0)
    outer = lane + ENTRY_LANE / 2 + ENTRY_OUTER
    front = round(GARAGE_FRONT + straight_shift(s, shift, length, at), 2)
    wall = outer + (front + 0.5 - outer) * building
    return right + (wall - right) * ramp


def blended(s, xy, values, length, shift, at):
    entry, walled, end = at(PIT_ENTRY), at(PIT_WALL_END), at(PIT_BLEND_END)
    rows = np.flatnonzero(on_arc(s, entry, end, length))
    rows = rows[np.argsort((s[rows] - entry) % length)]
    _, real = real_lane(s, length, shift, at)
    start = at(BLEND_FROM)
    onto = np.where(on_arc(s, start, end, length), eased(((s - start) % length) / ((at(BLEND_SETTLED) - start) % length)), 0.0)
    road = real + (values["width"] / 2 - BLEND_INSET - real) * onto
    lateral = np.where(on_arc(s, entry, walled, length), values["lane"], road)[rows]
    forward = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
    forward /= np.linalg.norm(forward, axis=1)[:, None]
    normal = np.stack([-forward[:, 1], forward[:, 0]], 1)
    return rows, xy[rows] - normal[rows] * lateral[:, None]


def pit_lane(s, xy, values, length, shift=0.0, at=None, blend=False):
    at = at or same
    moved = straight_shift(s, shift, length, at)
    layout = {
        "garageStart": at(GARAGE_START), "bays": GARAGE_BAYS, "baySpacing": BAY_SPACING,
        "wallStart": at(PIT_WALL_START), "wallEnd": at(PIT_WALL_END), "pitWall": round(PIT_WALL + moved, 2),
        "speedLimit": PIT_SPEED, "garageFront": round(GARAGE_FRONT + moved, 2), "pitWallDeck": PIT_WALL_DECK,
        "pitLaneSign": round(PIT_LANE_SIGN + moved, 2), "playerBay": PLAYER_BAY,
        "boxLateral": round(BOX_LATERAL + moved, 2), "fastLane": round(FAST_LANE + moved, 2),
    }
    entry, exit_ = at(PIT_ENTRY), exit_mark(s, values["width"] / 2, length, shift, at)
    pit = right_pit_lane(s, xy, values, length, entry, exit_, layout)
    rows = np.flatnonzero(on_arc(s, entry, exit_, length))
    rows = rows[np.argsort((s[rows] - entry) % length)]
    pit["ramp"] = PIT_SHIFT_RAMP
    pit |= {f"{kind}Line": painted_line(kind, pit["fastLane"]) for kind in ("inner", "outer")}
    pit |= {"deckStart": round(at(PIT_DECK_START), 3), "deckEnd": round(at(PIT_DECK_END), 3), "deckRamp": PIT_DECK_RAMP}
    if blend:
        rows, lane = blended(s, xy, values, length, shift, at)
        pit["centerline"] = [{"x": round(float(p[0]), ROUND), "y": 0.0, "z": round(float(-p[1]), ROUND)} for p in lane]
        pit["rejoin"] = round(at(PIT_BLEND_END), 3)
    for point, row in zip(pit["centerline"], rows):
        point["y"] = round(float(values["level"][row]), 3)
    return pit


def start_lights(at=None):
    return round((at or same)(START_LIGHTS), 1)


def grid(at=None, shift=0.0):
    pole = (at or same)(POLE_LINE)
    centre = GRID_CENTRE - float(shift)
    return [
        {
            "distance": round(pole - GRID_NOSE - GRID_SPACING * slot, 3),
            "offset": round(centre + (GRID_LATERAL if slot % 2 == 0 else -GRID_LATERAL), 2),
        }
        for slot in range(GRID_SLOTS)
    ]
