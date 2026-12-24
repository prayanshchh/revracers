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
PIT_WALL = 14.2
PIT_PERCH_LINE = 16.45
FAST_LANE = 18.3
FAST_LANE_EDGE = 20.2
BOX_LATERAL = 23.6
GARAGE_FRONT = 27.0
PIT_WALL_DECK = 0.6
PIT_LANE_SIGN = 20.2
PIT_SPEED = 80
PIT_SHIFT_RAMP = 80.0
GARAGE_BAYS = 25
BAY_SPACING = 12.2
PLAYER_BAY = 7
ENTRY_LANE = 4.4
ENTRY_OUTER = 3.2
ENTRY_OPENING = 40.0
EXIT_CLEAR = 0.3
ENGINE_LANE_OFFSET = 1.2
ENGINE_LANE_RAMP = 40.0
CLAMP_SOFTNESS = 0.6
FRAME_BLEND = 80.0
BLEND_INSET = 2.3
BLEND_FROM = 452.0
BLEND_SETTLED = 600.0
LANE = (
    (5560.0, 6.6), (5605.0, 8.0), (5642.0, 10.5), (5662.0, 13.1), (5682.0, 15.9), (5697.0, 17.3), (5712.0, 17.9),
    (5740.0, 18.3), (LAP_LENGTH + 336.0, 18.3), (LAP_LENGTH + 350.0, 17.2), (LAP_LENGTH + 364.0, 14.9),
    (LAP_LENGTH + 378.0, 12.6), (LAP_LENGTH + 402.0, 10.1), (LAP_LENGTH + 427.0, 8.0), (LAP_LENGTH + 452.0, 6.0),
    (LAP_LENGTH + 482.0, 4.1), (LAP_LENGTH + 507.0, 3.8), (LAP_LENGTH + 542.0, 3.3), (LAP_LENGTH + 600.0, 2.7),
    (LAP_LENGTH + 818.0, 2.7),
)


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
    garage = at(GARAGE_START)
    span = GARAGE_BAYS * BAY_SPACING + 2 * ENGINE_LANE_RAMP
    reach = (s - garage + ENGINE_LANE_RAMP) % length
    ramp = np.minimum(eased(reach / ENGINE_LANE_RAMP), eased((span - reach) / ENGINE_LANE_RAMP))
    lane = lane + ENGINE_LANE_OFFSET * np.where(reach < span, ramp, 0.0)
    return inside, lane + frame_shift(s, shift, length, at)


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
