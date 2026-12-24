import numpy as np
from shapely.geometry import Point

from dunebay_map import SERVICE_SETS, on_arc
from monza_venue_site import stretch, strip
from oasis_map import turn_at

BOARD_EVERY = (110.0, 200.0)
BOARD_NAMES = ("revracers", "revracers 26", "monza", "italia")
BOARD_SHARES = (0.34, 0.24, 0.26, 0.16)
WOODED = ((3, 90.0, 4, -260.0), (5, 110.0, 6, -130.0), (6, 120.0, 7, -110.0), (7, 140.0, 8, -320.0),
          (10, 420.0, 11, -330.0))
WOODED_SHARE = 0.62
STRAIGHT_BOARDS = (("monza", "revracers 26"), ("revracers", "italia"), ("italia", "monza"), ("revracers 26", "revracers"))
GANTRIES = (("monza", 1, -330.0, "truss"), ("revracers", 3, 330.0, "sign"), ("italia", 4, -310.0, "sign"),
            ("revracers 26", 7, 330.0, "sign"), ("monza", 8, -210.0, "truss"), ("revracers", 11, -170.0, "sign"))
GANTRY_STRAIGHT = 0.004
GANTRY_APART = 150.0
GANTRY_QUIET = 80.0
GANTRY_NEAR = 4.0
GANTRY_WIDE = 16.0
BRIDGE_FOOT = 2.2
BRIDGE_BOARDS = ("revracers", "monza")
BRAKING = ((1, 60.0, True), (4, 55.0, True), (6, 108.0, False), (7, 70.0, False), (8, 60.0, True), (11, 105.0, True))
POST_EVERY = 185.0
POST_SHELTER = 3
CROSSING = 3606.6
CROSSING_CLEAR = 15.0
CROSSING_POST = {"at": 3642, "side": 1, "shelter": True}
RECOVERY = ((1, 30.0, 14.0), (2, 35.0, 12.0), (4, 30.0, 12.0), (5, 40.0, 12.0), (6, 60.0, 14.0), (7, 55.0, 14.0),
            (8, 30.0, 12.0), (10, 50.0, 12.0), (11, 90.0, 16.0), (11, 260.0, 16.0))
SERVICE_EVERY = 165.0
SERVICE_BACK = (4.0, 14.0)
SERVICE_CLEAR = 13.0
SCREEN_ROWS = 14
SCREEN_OUT = 6.0
SCREEN_SIZE = (10.0, 5.6)
SCREEN_LIFT = 4.0
SCREEN_APART = 140.0
TERRACES = ((3, -148.0, 232.0, -1), (4, -170.0, -25.0, 1), (7, 260.0, 460.0, -1), (9, 80.0, 220.0, 1),
            (11, -110.0, 130.0, -1))
TERRACE_NEAR = 4.0
TERRACE_DEEP = 14.0


def blocked(spans, s, side, length):
    return any(on_arc(s, a, b, length) for a, b, sd in spans if sd == side)


def apart(a, b, length):
    return abs((a - b + length / 2) % length - length / 2)


def wooded(track, s):
    length = track["length"]
    for after, lead, before, short in WOODED:
        if on_arc(s, turn_at(track, after)["distance"] + lead, turn_at(track, before)["distance"] + short, length):
            return True
    return False


def boards(track, rng):
    length = track["length"]
    pit = track["pitLane"]
    straight = (pit["entry"] - 120.0, turn_at(track, 1)["distance"] - 140.0)
    out = []
    at, previous, k = 0.0, (None, None), 0
    while at < length - BOARD_EVERY[0] / 2:
        if on_arc(at, *straight, length):
            names = STRAIGHT_BOARDS[k % len(STRAIGHT_BOARDS)]
            k += 1
        else:
            names = []
            for side in (0, 1):
                name = "armco" if wooded(track, at) and rng.random() < WOODED_SHARE else str(rng.choice(BOARD_NAMES, p=BOARD_SHARES))
                while name == previous[side] and name != "armco":
                    name = str(rng.choice(BOARD_NAMES, p=BOARD_SHARES))
                names.append(name)
        previous = tuple(names)
        out.append({"from": int(round(at)), "left": names[0], "right": names[1]})
        at += rng.uniform(*BOARD_EVERY)
    return out


def gantries(frame, spans, crossings, quiet):
    track, length = frame.track, frame.length
    kappa = np.abs(frame.curvature())
    out = []
    for k, bridge in enumerate(b for b in crossings if b["kind"] == "footbridge"):
        if any(apart(bridge["at"], at, length) < GANTRY_QUIET for at in quiet):
            continue
        i = frame.index(bridge["at"])
        out.append({
            "at": int(round(bridge["at"])), "board": BRIDGE_BOARDS[k % len(BRIDGE_BOARDS)], "kind": "bridge",
            "left": round(max(bridge["left"], frame.walls[1][i] + BRIDGE_FOOT), 1),
            "right": round(max(bridge["right"], frame.walls[-1][i] + BRIDGE_FOOT), 1),
        })
    for board, number, shift, kind in GANTRIES:
        goal = turn_at(track, number)["distance"] + shift
        for step in sorted(np.arange(-80.0, 81.0, 10.0), key=abs):
            at = (goal + step) % length
            taken = [g["at"] for g in out] + list(quiet)
            if kappa[frame.index(at)] > GANTRY_STRAIGHT or any(apart(at, t, length) < GANTRY_APART for t in taken):
                continue
            if kind == "truss":
                if blocked(spans, at, 1, length) or blocked(spans, at, -1, length):
                    continue
                out.append({"at": int(round(at)), "board": board, "kind": kind})
                break
            sides = [side for side in (1, -1) if not blocked(spans, at, side, length)]
            if not sides:
                continue
            side = max(sides, key=lambda sd: frame.wall(at, sd))
            near = frame.wall(at, side) + GANTRY_NEAR
            reach = (near + GANTRY_WIDE, -near) if side > 0 else (-near, near + GANTRY_WIDE)
            out.append({"at": int(round(at)), "board": board, "kind": kind, "height": 3.4,
                        "left": round(reach[0], 1), "right": round(reach[1], 1)})
            break
    return sorted(out, key=lambda g: g["at"])


def markers(track):
    length = track["length"]
    out = []
    for number, lead, far in BRAKING:
        turn = turn_at(track, number)
        for metres in (200, 150, 100, 50) if far else (150, 100, 50):
            at = int(round((turn["distance"] - lead - metres) % length))
            out += [{"at": at, "side": 1, "metres": metres}, {"at": at, "side": -1, "metres": metres}]
    return sorted(out, key=lambda m: (m["at"], -m["side"]))


def posts(frame, spans):
    length = frame.length
    kappa = np.abs(frame.curvature())
    out = []
    for k in range(int(length // POST_EVERY)):
        at = int(round((k + 0.5) * POST_EVERY))
        side = 1 if k % 2 == 0 else -1
        if kappa[frame.index(at)] > GANTRY_STRAIGHT:
            side = 1 if stretch(frame, at, 10.0) > 1.0 else -1
        if blocked(spans, at, side, length):
            side = -side
        if blocked(spans, at, side, length):
            continue
        if abs(at - CROSSING) < CROSSING_CLEAR:
            out.append(dict(CROSSING_POST))
            continue
        out.append({"at": at, "side": side, **({"shelter": True} if k % POST_SHELTER == 0 else {})})
    return out


def cranes(frame, spans):
    length = frame.length
    out = []
    for number, after, back in RECOVERY:
        turn = turn_at(frame.track, number)
        side = 1 if turn["side"] == "right" else -1
        at = int(round((turn["distance"] + after) % length))
        if blocked(spans, at, side, length):
            continue
        out.append({"at": at, "side": side, "back": back})
    return out


def in_open_corner(track, at, side):
    return any(corner["side"] == ("left" if side > 0 else "right")
               and on_arc(at, corner["from"], corner["to"], track["length"]) for corner in track["openCorners"])


def service(frame, spans, solid, rng):
    length = frame.length
    out = []
    for k in range(int(length // SERVICE_EVERY)):
        at = (k + 0.5) * SERVICE_EVERY + rng.uniform(-30.0, 30.0)
        side = 1 if k % 2 == 0 else -1
        back = float(rng.uniform(*SERVICE_BACK))
        kinds = list(SERVICE_SETS[int(rng.integers(len(SERVICE_SETS)))])
        if blocked(spans, at, side, length):
            side = -side
        if blocked(spans, at, side, length) or in_open_corner(frame.track, at, side):
            continue
        spot = frame.at(at, side * (frame.wall(at, side) + back + 2.0))
        if Point(spot).buffer(SERVICE_CLEAR).intersects(solid):
            continue
        out.append({"at": int(round(at)), "side": side, "back": round(back, 1), "kinds": kinds})
    return out


def screens(frame, watchers, spans):
    length = frame.length
    out = []
    for at, side, rows in sorted(watchers):
        if rows < SCREEN_ROWS or blocked(spans, at, -side, length):
            continue
        if any(apart(at, other["at"], length) < SCREEN_APART for other in out):
            continue
        lateral = frame.wall(at, -side) + SCREEN_OUT
        out.append({"at": int(round(at)), "side": -side, "lateral": round(lateral, 1), "width": SCREEN_SIZE[0],
                    "height": SCREEN_SIZE[1], "lift": SCREEN_LIFT})
    return out


def terraces(frame, spans, solid):
    length = frame.length
    out = []
    for number, start, end, side in TERRACES:
        turn = turn_at(frame.track, number)
        a, b = (turn["distance"] + start) % length, (turn["distance"] + end) % length
        stations = a + np.arange(0.0, (b - a) % length + 1.0, 4.0)
        if any(blocked(spans, s, side, length) for s in stations):
            continue
        near = max(frame.wall(s, side) for s in stations) + TERRACE_NEAR
        shape = strip(frame, a, b, side * near, side * (near + TERRACE_DEEP))
        if shape.intersects(solid):
            continue
        out.append({"from": int(round(a)), "to": int(round(b)), "side": side, "near": round(near, 1),
                    "far": round(near + TERRACE_DEEP, 1)})
    return out
