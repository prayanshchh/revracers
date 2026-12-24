import numpy as np
from shapely.geometry import Point, Polygon

from circuit_map import flat

TERRACE = {
    "kind": "terrace", "from": [-615.9, 214.9], "to": [-610.7, 158.7], "deep": 22.0, "bays": [7, 2],
    "eave": 5.9, "rise": 2.4, "short": 1,
}
PIT_ENTRY = (
    {"kind": "pagoda", "from": [-645.0, 626.8], "to": [-643.9, 614.7], "deep": 12.0, "bays": [2, 2], "eave": 2.8, "rise": 2.9},
    {"kind": "pagoda", "from": [-649.0, 626.4], "to": [-648.2, 617.2], "deep": 3.9, "bays": [2, 1], "eave": 2.5, "rise": 1.2},
)
CONTROL_TOWER = (
    {"kind": "marquee", "from": [-692.8, 586.0], "to": [-704.8, 585.0], "deep": 10.0, "bays": [4, 1], "eave": 3.0, "rise": 1.9},
    {"kind": "pagoda", "from": [-694.0, 590.6], "to": [-698.0, 590.3], "deep": 4.0, "bays": [1, 1], "eave": 2.5, "rise": 2.0},
)
HALL = {
    "kind": "membrane", "from": [-450.7, 267.9], "to": [-431.5, 241.5], "deep": 29.8, "skew": -15.4, "bays": [1, 1],
    "eave": 5.4, "rise": 9.6,
}
VILLAGE_CORNER = np.array([-417.5, 392.5])
VILLAGE_END = np.array([-435.7, 568.4])
ROW_LEAN, ROW_MIDDLE = 0.023, 45.0
TRUCK, CAB = 2.55, 3.4
BODY = 13.5
MARQUEES = (
    (3.0, 3.2, 29.6, 25.0, 5, 3.0, 4.0),
    (12.0, 35.4, 58.9, 15.0, 5, 2.9, 2.7),
    (8.0, 62.0, 89.6, 16.0, 5, 3.0, 2.9),
)
ROWS = (
    (37.0, "north", (
        (8.3, "west", 7.4, "white", 0), (18.4, "west", 10.2, "white", 0), (35.0, "west", 6.4, "silver", 0),
        (45.3, "west", 10.3, "white", 1), (61.6, "west", 7.8, "white", 0), (79.4, "east", 6.6, "blue", 0),
        (82.4, "west", 7.0, "white", 0),
    )),
    (72.2, "south", (
        (19.2, "east", 12.0, "blue", 1), (31.4, "east", 9.0, "white", 1), (44.0, "east", 9.2, "white", 1),
        (56.0, "east", 8.6, "white", 1), (66.3, "east", 7.0, "black", 1), (77.0, "east", 7.4, "silver", 1),
        (88.0, "east", 7.9, "white", 1),
    )),
    (78.4, "north", (
        (8.2, "west", 7.0, "white", 0), (27.5, "east", 9.1, "white", 0), (32.2, "west", 8.0, "silver", 0),
        (44.1, "west", 7.6, "white", 0), (55.5, "west", 9.6, "white", 0), (68.5, "west", 7.8, "black", 0),
        (79.9, "west", 8.2, "silver", 0),
    )),
    (115.4, "south", (
        (6.3, "west", 8.8, "white", 0), (27.4, "east", 9.1, "white", 0), (32.0, "west", 8.4, "silver", 0),
        (43.7, "west", 7.0, "white", 1), (63.0, "east", 9.0, "white", 1), (67.6, "west", 8.0, "silver", 0),
        (88.3, "east", 9.1, "white", 0),
    )),
    (123.6, "north", (
        (18.2, "west", 8.6, "black", 0), (30.6, "west", 8.6, "black", 0), (54.6, "west", 6.6, "silver", 0),
        (67.8, "west", 7.6, "blue", 0), (88.4, "east", 9.4, "white", 0),
    )),
    (158.4, "south", (
        (7.7, "west", 6.0, "black", 0), (27.3, "east", 10.0, "silver", 1), (31.6, "west", 7.4, "white", 0),
        (51.4, "east", 9.0, "white", 1), (62.2, "east", 7.4, "silver", 1), (66.2, "west", 8.6, "white", 0),
        (88.3, "east", 9.8, "white", 0),
    )),
    (168.6, "north", (
        (13.8, "east", 6.6, "black", 0), (16.9, "west", 5.4, None, 0), (27.0, "west", 8.0, "black", 0),
        (48.0, "east", 9.8, "white", 0), (60.0, "east", 8.6, "white", 0), (63.4, "west", 6.4, "silver", 0),
        (83.6, "east", 9.6, "white", 0), (86.8, "west", 4.8, None, 0),
    )),
)
LENGTHS = {(168.6, 13.8): 11.4, (168.6, 16.9): 11.0}
SPREAD = (0.0, 0.5, -0.4, 0.2, -0.6, 0.7, -0.2)
STANDING = ((123.6, 9.4, "black", 0), (124.4, 42.6, "black", 1), (123.2, 45.6, "white", 0))
CABINS = (
    (-1.6, 147.95, 1.7, 2.3, 2.5), (-1.4, 119.65, 1.7, 2.2, 2.5), (-1.7, 98.4, 1.7, 2.3, 2.5), (-1.3, 69.7, 1.7, 2.3, 2.5),
    (-1.2, 55.4, 1.6, 2.2, 2.5),
)
OFFICES = ((36.2, 6.4, 6.0, 2.45, 2.8), (43.0, 6.2, 6.0, 2.45, 2.8), (49.7, 6.5, 9.0, 2.45, 2.6))
HUTS = ((34.0, 186.4, 6.0), (41.2, 186.9, 6.0), (47.6, 186.6, 9.0), (57.6, 187.1, 6.0), (64.4, 187.0, 6.0))
FENCE = ((-521.4, 391.7), (-525.0, 420.8), (-528.0, 453.3), (-532.8, 485.0), (-536.7, 516.7))


def tent_ground(tent):
    start, end = np.array(tent["from"]), np.array(tent["to"])
    ahead = (end - start) / np.linalg.norm(end - start)
    aside = np.array([-ahead[1], ahead[0]])
    over = aside * tent["deep"] + ahead * tent.get("skew", 0.0)
    return Polygon([start, end, end + over, start + over])


def village_axes():
    ahead = (VILLAGE_END - VILLAGE_CORNER) / np.linalg.norm(VILLAGE_END - VILLAGE_CORNER)
    return ahead, np.array([-ahead[1], ahead[0]])


def spot(along, aside):
    ahead, west = village_axes()
    return VILLAGE_CORNER + ahead * (along + ROW_LEAN * (aside - ROW_MIDDLE)) + west * aside


def halls():
    out = []
    for near, start, end, deep, bays, eave, rise in MARQUEES:
        out.append({
            "kind": "marquee", "from": flat([spot(near, end)]), "to": flat([spot(near, start)]), "deep": deep,
            "bays": [bays, 1], "eave": eave, "rise": rise, "plain": True,
        })
    return out


def pitches():
    out = []
    for front, faces, units in ROWS:
        inward = 1 if faces == "north" else -1
        for k, (aside, lean, wide, coat, cab) in enumerate(units):
            near = front + SPREAD[(k * 3 + int(front)) % len(SPREAD)]
            far = near + inward * (LENGTHS.get((front, aside), BODY) + CAB * cab)
            edge = aside + (TRUCK if coat and lean == "east" else 0.0)
            turned = (faces == "north") == (lean == "east")
            a, b = (far, near) if turned else (near, far)
            tent = {
                "kind": "awning", "from": flat([spot(a, edge)]), "to": flat([spot(b, edge)]),
                "deep": round(wide + (TRUCK if coat else 0.0), 2), "bays": [3, 1],
                "eave": round(2.7 + 0.1 * ((k * 5 + int(front)) % 3), 1), "rise": 1.1,
            }
            out.append({**tent, **({"coat": coat} if coat else {}), **({"cab": True} if cab else {}), **({"turned": True} if turned else {})})
    return out


def village():
    return [*halls(), *pitches()]


def boxed(aside, along, long, deep, high, crosswise):
    a = spot(along, aside)
    b = spot(along, aside + long) if crosswise else spot(along + long, aside)
    return {"from": flat([b if crosswise else a]), "to": flat([a if crosswise else b]), "deep": deep, "high": high}


def yard():
    trucks = [{"from": flat([spot(u, v)]), "to": flat([spot(u + BODY + CAB * cab, v)]), "coat": coat, **({"cab": True} if cab else {})}
              for u, v, coat, cab in STANDING]
    cabins = [boxed(v, u, long, deep, high, False) for v, u, deep, long, high in CABINS]
    cabins += [boxed(v, u, long, deep, high, True) for v, u, long, deep, high in OFFICES]
    cabins += [boxed(v, u, long, 2.45, 2.7, True) for v, u, long in HUTS]
    return {"trucks": trucks, "cabins": cabins, "screens": [[flat([p]) for p in FENCE]]}


def marquees():
    return [TERRACE, *PIT_ENTRY, *CONTROL_TOWER, HALL, *village()]


def pitched(venue):
    hall = tent_ground(HALL)
    corners = [spot(u, v) for u, v in ((60.0, 38.0), (60.0, 84.0))]
    lots = [{**lot, "tented": True} if any(Polygon(np.reshape(lot["ring"], (-1, 2))).contains(Point(c)) for c in corners) else lot
            for lot in venue["lots"]]
    built = [b for b in venue["buildings"]
             if Polygon(np.reshape(b["ring"], (-1, 2))).buffer(0).intersection(hall).area < 0.5 * hall.area]
    return {**venue, "buildings": built, "lots": lots, "tents": [], "marquees": marquees(), "yard": yard()}
