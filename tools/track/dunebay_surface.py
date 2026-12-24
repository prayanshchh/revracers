import json

RUNOFF = 0.25


def survey(source, xy, values, length, kappa, found):
    measured = json.loads((source / "surface.json").read_text())
    return {
        "runoff": RUNOFF,
        "kerbs": measured["kerbs"],
        "gravel": measured["gravel"],
        "sealed": measured["sealed"],
    }
