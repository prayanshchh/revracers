import numpy as np


def beside_road(track):
    kerbs = [span for span in track["surfaces"] if span["kind"] == "kerb"]
    return [{**span, "to": span["away"][0][0]} if "away" in span else span for span in kerbs]


def kerb_widths(track, spans, side, count):
    distance = np.arange(count) * track["length"] / count
    widths = np.zeros(count)
    for s in spans:
        if s["side"] != side:
            continue
        if s["from"] <= s["to"]:
            inside = (distance >= s["from"]) & (distance <= s["to"])
        else:
            inside = (distance >= s["from"]) | (distance <= s["to"])
        widths[inside] = s["width"]
    return widths
