import math

import numpy as np

import oasis

SEALED, GRAVEL, PAINTED = "sealed", "gravel", "painted"
SLIMMEST = 0.2
JOINS = 0.4


def number(value):
    return math.nan if value is None else float(value)


def rows_of(patch, at, length):
    places = np.unwrap([at(mark) for mark, _, _ in patch["rows"]], period=length)
    near, far = (np.array([number(row[k]) for row in patch["rows"]]) for k in (1, 2))
    for metre in range(math.ceil(places[0]), math.floor(places[-1]) + 1):
        yield metre % int(length), float(np.interp(metre, places, near)), float(np.interp(metre, places, far))


def cut(band, near, far):
    if band is None or far <= band[0] or near >= band[1]:
        return band
    kept = (far, band[1]) if band[1] - far >= near - band[0] else (band[0], near)
    return kept if kept[1] - kept[0] >= SLIMMEST else None


def joined(band, near, far):
    if band is None or band[0] > far + JOINS or band[1] < near - JOINS:
        return near, far
    return min(near, band[0]), max(far, band[1])


def lay(kind, bands, metre, near, far):
    if kind == "grass":
        for name in bands:
            bands[name][metre] = cut(bands[name].get(metre), near, far)
    elif kind == "gravel":
        bands[GRAVEL][metre] = (near, far)
    else:
        green = kind == "green"
        bands[SEALED][metre] = joined(bands[SEALED].get(metre), near, far) if green else (near, far)
        bands[GRAVEL][metre] = cut(bands[GRAVEL].get(metre), near, far)
        if green:
            bands[PAINTED][metre] = (near, far)


def gathered(spans, sign):
    return {int(s): (min(abs(a), abs(b)), max(abs(a), abs(b))) for s, a, b in spans if (a + b) * sign > 0}


def outer_edge(kind, bands, metre, edge, far, wall):
    if not math.isnan(far):
        return min(edge + far, wall)
    if kind == "grass":
        return wall
    surveyed = bands[GRAVEL if kind == "gravel" else SEALED].get(metre)
    return surveyed[1] if surveyed else -math.inf


def laid(behind, sealed, gravel, half, walls, at, length):
    out = {SEALED: [], GRAVEL: [], PAINTED: []}
    for side, sign in (("left", 1), ("right", -1)):
        bands = {SEALED: gathered(sealed, sign), GRAVEL: gathered(gravel, sign), PAINTED: {}}
        for patch in behind[side]:
            for metre, near, far in rows_of(patch, at, length):
                edge = half(metre) + oasis.KERB_WIDTH
                outer = outer_edge(patch["kind"], bands, metre, edge, far, walls[side](metre))
                if outer - edge - near >= SLIMMEST:
                    lay(patch["kind"], bands, metre, edge + near, outer)
        for name, found in bands.items():
            out[name] += [
                [float(metre), *sorted((round(sign * band[0], 3), round(sign * band[1], 3)))]
                for metre, band in found.items()
                if band
            ]
    return [sorted(out[name], key=lambda span: (span[0], span[1] < 0)) for name in (SEALED, GRAVEL, PAINTED)]
