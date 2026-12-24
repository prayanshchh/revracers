import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

import monza_check_lines
from boulevard import eased
from monza_check_base import box, lap, on_arc
from monza_check_report import FAIL, INFO, PASS, SKIP, WARN, Report

LAP_LENGTH = 5793.0
SPACING_LOW = 0.97
SPACING_HIGH = 1.03
LOOP_TURN = -360.0
LOOP_TURN_TOLERANCE = 0.5
ALIGN_SAMPLE = 5.0
ALIGN_TOLERANCE = 0.35
ALIGN_WARN = 0.25
HEIGHT_TOLERANCE = 0.1
CLOSURE_GAP_FAIL = 0.3
CLOSURE_GAP_WARN = 0.15
CLOSURE_HEADING_FAIL = 0.05
NODE_DEVIATION_FAIL = 0.2
NODE_DEVIATION_WARN = 0.15
BOX_DRIFT_WARN = 1.0
PEAK_RATIO_WARN = 0.6
SD_HEADING_WARN = 1.0
STRAIGHT_FLIPS_PER_KM = 6.0
STRAIGHT_TIGHTEST = 800.0
STRAIGHT_QUIET = 1 / 20000
CORNER_KAPPA = 1 / 1500
LONG_CORNERS = (3, 11)
LONG_CORNER_TRIM = 0.1
TREND_ROWS = 25
RIPPLE_WARN = 0.08
RIPPLE_FAIL = 0.2
OPENING_SMOOTH = 15
OPENING_WARN = 0.05
OPENING_FAIL = 0.25
OPENING_FLAT = 1000.0
CLIMB_LOW = 5.0
CLIMB_HIGH = 20.0
GRADE_LIMIT = 0.04
CREST_SPEED = 85.0
CREST_ROWS = 5
CREST_WARN = 0.5 * 9.81
WIDTH_RATE_WARN = 0.1
SIDE_LEAST = 0.5
WALL_RATE_WARN = 1.0
WALL_APART = 120.0
WALL_REACH = 70.0
KERB_WIDTH = 1.5
QUARTER = 0.25
SPAN_INSIDE = 0.05
SPAN_COUNT = 200
KERB_BEND = 1 / 400
RIBBED_TURN = 0.12
RIBBED_LEAST = 3
KERB_SHORT = 12.8
TURN_SIDES = ("right", "left", "right", "left", "right", "right", "right", "left", "right", "left", "right")
TURN_EXPECTED = (933, 971, 1420, 2151, 2194, 2566, 2888, 3957, 4080, 4145, 5135)
TURN_WINDOW = 40.0
TURN_BEND = 4.0
SECTORS = (1909.0, 3732.0)
SECTOR_TOLERANCE = 5.0
POLE = 309.0
BOX_FRONT = 2.6
LINE_GAP = 2.3
POLE_TOLERANCE = 3.0
START_LINE_REACH = 12.0
GRID_SLOTS = 22
GRID_BACK = 200.0
CAR_HALF_WIDTH = 1.0
GRID_BOX_BEND = 0.3
SPEED_TRAP_BEFORE = 190.0
PIT_LANE_OUTSIDE = 1.0
PIT_MERGE_RIGHT = 2.0
PIT_SIDE_ROOM = 1.5
GARAGE_ROUNDING = 0.01
LONG_CORNER_SPAN = 50.0
LONG_CORNER_BEND = 12.0
PIT_WALL_THIN = 0.4
PIT_WALL_CLEAR = 2.4
PIT_GAP_ROWS = 40
BAYS_LEAST = 25
BAY_LONGEST = 14.0
BOX_TOLERANCE = 1.6
LONG_MOUTH = 80.0


class Lap:
    def __init__(self, track):
        rows = track["centerline"]
        self.track = track
        self.length = track["length"]
        self.count = len(rows)
        self.step = self.length / self.count
        self.s = np.arange(self.count) * self.step
        self.xy = np.array([[r["x"], -r["z"]] for r in rows])
        self.y = np.array([r["y"] for r in rows])
        self.width = np.array([r["width"] for r in rows])
        self.half = self.width / 2
        self.camber = np.array([r["camber"] for r in rows])
        self.wall = {"left": np.array([r["wallLeft"] for r in rows]), "right": np.array([r["wallRight"] for r in rows])}
        forward = np.roll(self.xy, -1, 0) - np.roll(self.xy, 1, 0)
        self.tangent = forward / np.linalg.norm(forward, axis=1)[:, None]
        self.left = np.stack([-self.tangent[:, 1], self.tangent[:, 0]], 1)
        chord = np.roll(self.xy, -1, 0) - self.xy
        self.gap = np.linalg.norm(chord, axis=1)
        heading = np.arctan2(chord[:, 1], chord[:, 0])
        self.bend = np.angle(np.exp(1j * (heading - np.roll(heading, 1))))
        self.kappa = self.bend / self.step
        self.k6 = box(self.kappa, 1)
        self.k10 = box(self.kappa, 2)
        self.tree = cKDTree(self.xy)
        self.kerb = {side: self.kerb_width(side) for side in ("left", "right")}

    def row(self, s):
        return int(round(lap(s, self.length) / self.step)) % self.count

    def rows(self, start, end):
        first = int(np.ceil(lap(start, self.length) / self.step))
        return (first + np.arange(int(lap(end - start, self.length) / self.step) + 1)) % self.count

    def kerb_width(self, side):
        width = np.zeros(self.count)
        for span in self.track["surfaces"]:
            if span["kind"] == "kerb" and span["side"] == side:
                inside = on_arc(self.s, span["from"], span["to"], self.length)
                width[inside] = np.maximum(width[inside], span["width"])
        return width

    def turned(self, start, end):
        return float(np.degrees(self.bend[self.rows(start, end)[1:]].sum())) if lap(end - start, self.length) > 0 else 0.0

    def locate(self, points, path=None):
        path = self.xy if path is None else path
        tree = self.tree if path is self.xy else cKDTree(path)
        points = np.atleast_2d(points)
        _, near = tree.query(points)
        best = np.full(len(points), np.inf)
        s = np.zeros(len(points))
        lateral = np.zeros(len(points))
        for shift in (-1, 0):
            a = (near + shift) % self.count
            b = (a + 1) % self.count
            ab = path[b] - path[a]
            size = np.einsum("ij,ij->i", ab, ab)
            t = np.clip(np.einsum("ij,ij->i", points - path[a], ab) / size, 0, 1)
            off = points - (path[a] + ab * t[:, None])
            distance = np.linalg.norm(off, axis=1)
            side = np.sign(ab[:, 0] * off[:, 1] - ab[:, 1] * off[:, 0])
            better = distance < best
            best = np.where(better, distance, best)
            s = np.where(better, (a + t) * self.step, s)
            lateral = np.where(better, side * distance, lateral)
        return s, lateral

    def turn(self, number):
        return next(t["distance"] for t in self.track["turns"] if t["number"] == number)


class PhysicsTrack:
    def __init__(self, text, frame):
        lines = [line for line in text.split("\n") if line.startswith('<section name="s')]
        number = lambda line, name: float(re.search(rf'name="{name}"[^>]*val="([^"]+)"', line).group(1))
        self.kind, self.radius, self.arc, self.size, self.level = [], [], [], [], []
        self.border = {"Left": [], "Right": []}
        for line in lines:
            kind = re.search(r'name="type" val="(\w+)"', line).group(1)
            radius = np.inf if kind == "str" else number(line, "radius")
            arc = 0.0 if kind == "str" else np.radians(number(line, "arc"))
            self.kind.append(kind)
            self.radius.append(radius)
            self.arc.append(arc)
            self.size.append(number(line, "lg") if kind == "str" else radius * arc)
            self.level.append([number(line, f"z {end} {side}") for end in ("start", "end") for side in ("left", "right")])
            for side in self.border:
                found = re.search(rf'name="{side} Border">(.*?)</section>', line).group(1)
                self.border[side].append(re.search(r'name="style" val="(\w+)"', found).group(1))
        self.count = len(lines)
        self.radius, self.arc, self.size = np.array(self.radius), np.array(self.arc), np.array(self.size)
        self.level = np.array(self.level)
        self.sign = np.array([{"str": 0, "lft": 1, "rgt": -1}[k] for k in self.kind])
        self.at = np.zeros((self.count + 1, 2))
        self.heading = np.zeros(self.count + 1)
        self.at[0] = [frame["origin"][0], -frame["origin"][2]]
        self.heading[0] = frame["heading"]
        for i in range(self.count):
            self.at[i + 1], self.heading[i + 1] = self.along(i, self.size[i], 0.0)
        self.start = np.concatenate([[0.0], np.cumsum(self.size)])
        self.length = float(self.start[-1])

    def along(self, i, travelled, lateral):
        h = self.heading[i]
        forward = np.array([np.cos(h), np.sin(h)])
        left = np.array([-forward[1], forward[0]])
        if self.sign[i] == 0:
            return self.at[i] + forward * travelled + left * lateral, h
        centre = self.at[i] + left * self.sign[i] * self.radius[i]
        turned = h + self.sign[i] * travelled / self.radius[i]
        out = np.array([np.sin(turned), -np.cos(turned)]) * self.sign[i]
        return centre + out * (self.radius[i] - self.sign[i] * lateral), turned

    def segment(self, distance):
        distance = lap(distance, self.length)
        i = min(int(np.searchsorted(self.start, distance, "right")) - 1, self.count - 1)
        return i, distance - self.start[i]

    def point(self, distance, lateral=0.0):
        i, travelled = self.segment(distance)
        return self.along(i, travelled, lateral)[0]

    def height(self, distance):
        i, travelled = self.segment(distance)
        share = travelled / self.size[i]
        return float((self.level[i, 0] + self.level[i, 1]) / 2 * (1 - share) + (self.level[i, 2] + self.level[i, 3]) / 2 * share)


def pit_shift(pit, length, distance):
    if not pit:
        return 0.0
    if lap(distance - pit["wallStart"], length) <= lap(pit["wallEnd"] - pit["wallStart"], length):
        return pit["shift"]
    ramp = max(1 - lap(pit["wallStart"] - distance, length) / pit["ramp"], 1 - lap(distance - pit["wallEnd"], length) / pit["ramp"], 0)
    return pit["shift"] * ramp * ramp * (3 - 2 * ramp)


def loaded(root, name):
    path = root / name
    return json.loads(path.read_text()) if path.exists() else None


def check_physics(report, root, lap_, frame):
    track = lap_.track
    path = root / f"{track['id']}.xml"
    section = report.section("1. Physics track (XML) against track.json")
    if not path.exists() or frame is None:
        section.add(SKIP, "physics track", "missing", f"run node tools/sd-track.mjs {root}")
        return None
    text = path.read_text()
    sd = PhysicsTrack(text, frame)
    pit = frame.get("pit")
    section.add(PASS if sd.count == frame["segments"] else FAIL, "segments", f"{sd.count}", f"sd-frame says {frame['segments']}")
    section.add(FAIL if "NaN" in text or "Infinity" in text else PASS, "numbers", "finite" if "NaN" not in text else "NaN in XML")
    fresh_xml(section, root, track, text)
    extra = sd.length - track["length"]
    section.add(INFO, "physics lap length", f"{sd.length:.3f} m", f"{extra:+.3f} m against {track['length']:.0f} (the sideways pit-wall ramps add path)")
    gap = float(np.linalg.norm(sd.at[-1] - sd.at[0]))
    swing = float(np.degrees(np.angle(np.exp(1j * (sd.heading[-1] - sd.heading[0])))))
    status = FAIL if gap > CLOSURE_GAP_FAIL or abs(swing) > CLOSURE_HEADING_FAIL else WARN if gap > CLOSURE_GAP_WARN else PASS
    section.add(status, "loop closure", f"{gap * 1000:.2f} mm, {swing:+.5f} deg", f"limit {CLOSURE_GAP_FAIL} m / {CLOSURE_HEADING_FAIL} deg")
    section.add(INFO, "total turn of the segments", f"{np.degrees((sd.sign * sd.arc).sum()):+.4f} deg")
    shift = np.array([pit_shift(pit, track["length"], s) for s in lap_.s])
    shifted = lap_.xy + lap_.left * shift[:, None]
    middle = np.array([sd.along(i, sd.size[i] / 2, 0.0)[0] for i in range(sd.count)])
    node_s, node_off = lap_.locate(sd.at[:-1], shifted)
    _, middle_off = lap_.locate(middle, shifted)
    worst = max(np.abs(node_off).max(), np.abs(middle_off).max())
    where = node_s[np.argmax(np.abs(node_off))]
    section.add(
        PASS if worst < NODE_DEVIATION_WARN else WARN if worst < NODE_DEVIATION_FAIL else FAIL,
        "lateral deviation from the shifted centreline",
        f"max {worst * 1000:.1f} mm, mean {np.abs(node_off).mean() * 1000:.2f} mm",
        f"segment ends and middles, worst at s {where:.0f}; other circuits reach 75-120 mm (maxRadius carry)",
    )
    drift = sd.start[:-1] - node_s
    drift = np.where(drift > sd.length / 2, drift - sd.length, np.where(drift < -sd.length / 2, drift + track["length"], drift))
    section.add(INFO, "along-track drift (physics distance - s)", f"max {drift.max():+.3f} m, min {drift.min():+.3f} m, mean {drift.mean():+.3f} m")
    if pit:
        marks = {k: track["pitLane"][k] for k in ("entry", "wallStart", "boxDistance", "wallEnd", "exit") if k in track["pitLane"]}
        order = np.argsort(node_s)
        at = {k: float(np.interp(lap(v, track["length"]), node_s[order], drift[order])) for k, v in marks.items()}
        section.add(
            PASS if abs(at.get("boxDistance", 0.0)) < BOX_DRIFT_WARN else WARN,
            "drift at the pit marks",
            ", ".join(f"{k} {v:+.2f}" for k, v in at.items()),
            f"sd-frame uses s unchanged; box must park within {BOX_TOLERANCE} m",
        )
    drawn = np.unwrap(np.arctan2(lap_.tangent[:, 1], lap_.tangent[:, 0]))
    drawn = np.interp(node_s, np.append(lap_.s, lap_.length), np.append(drawn, drawn[0] + np.round((drawn[-1] - drawn[0]) / (2 * np.pi)) * 2 * np.pi))
    swing = np.degrees(np.angle(np.exp(1j * (sd.heading[:-1] - drawn))))
    calm = np.array([abs(pit_shift(pit, track["length"], s)) in (0.0, abs(pit["shift"]) if pit else 0.0) for s in node_s])
    section.add(
        PASS if np.abs(swing[calm]).max() < SD_HEADING_WARN else WARN,
        "segment heading against centreline tangent",
        f"max {np.abs(swing[calm]).max():.3f} deg off the pit ramps, {np.abs(swing).max():.2f} deg on them",
    )
    worst, at_worst = 0.0, 0.0
    for d in np.arange(0, track["length"], ALIGN_SAMPLE):
        _, off = lap_.locate(sd.point(d, -pit_shift(pit, track["length"], d)))
        if abs(off[0]) > worst:
            worst, at_worst = abs(off[0]), d
    section.add(
        PASS if worst < ALIGN_WARN else WARN if worst < ALIGN_TOLERANCE else FAIL,
        "track-alignment.test emulation",
        f"worst {worst:.3f} m at {at_worst:.0f}",
        f"engine test limit {ALIGN_TOLERANCE} m every {ALIGN_SAMPLE:.0f} m",
    )
    base = sd.height(0) - lap_.y[0]
    apart = np.array([abs(sd.height(s) - y - base) for s, y in zip(lap_.s, lap_.y)])
    section.add(
        PASS if apart.max() < HEIGHT_TOLERANCE else FAIL,
        "height against track.json",
        f"max {apart.max():.4f} m at s {lap_.s[np.argmax(apart)]:.0f}",
        f"engine test limit {HEIGHT_TOLERANCE} m (camber x pit shift and drift x grade count)",
    )
    curved = sd.sign != 0
    tightest = int(np.argmin(np.where(curved, sd.radius, np.inf)))
    section.add(
        PASS if sd.radius[tightest] > track["width"] / 2 else FAIL,
        "tightest segment",
        f"R {sd.radius[tightest]:.2f} m at {sd.start[tightest]:.0f}",
        f"{(sd.sign == 0).sum()} str, {(sd.sign > 0).sum()} lft, {(sd.sign < 0).sum()} rgt; must exceed half width {track['width'] / 2}",
    )
    kappa = sd.sign / sd.radius
    jump = np.abs(np.roll(kappa, -1) - kappa)
    section.add(INFO, "curvature step between consecutive segments", f"max {jump.max():.5f} 1/m at {sd.start[np.argmax(jump)]:.0f}, p99 {np.percentile(jump, 99):.5f}")
    ramps = np.zeros(sd.count, bool)
    if pit:
        for start in (pit["wallStart"] - pit["ramp"] - 4, pit["wallEnd"] - 4):
            ramps |= on_arc(sd.start[:-1], start, start + pit["ramp"] + 8, sd.length)
        tight = sd.radius[ramps & curved].min()
        slant = np.abs(swing[ramps]).max()
        section.add(
            WARN if tight < 30 else PASS,
            "pit-wall ramps of the physics centreline",
            f"S-bends of R {tight:.1f} m, {slant:.1f} deg across the road, {pit['shift']:+.1f} m in {pit['ramp']} m",
            "other circuits shift 2-3.9 m (R 38-75 m); the alignment test error grows with shift squared",
        )
    for start, end in straights_of(lap_):
        inside = on_arc(sd.start[:-1], start, end, sd.length) & curved & ~ramps
        signs = sd.sign[inside]
        flips = int((signs[1:] != signs[:-1]).sum()) if len(signs) > 1 else 0
        span = lap(end - start, track["length"])
        tight = sd.radius[inside].min() if inside.any() else np.inf
        net = np.degrees((sd.sign * sd.arc)[inside].sum())
        status = WARN if flips > STRAIGHT_FLIPS_PER_KM * span / 1000 or tight < STRAIGHT_TIGHTEST else PASS
        section.add(
            status,
            f"straight {start:.0f}-{end:.0f}",
            f"{inside.sum()} curved segments, {flips} reversals, tightest R {tight:.0f} m, net {net:+.2f} deg",
            f"reversal limit {STRAIGHT_FLIPS_PER_KM:.0f}/km, tightest {STRAIGHT_TIGHTEST:.0f} m",
        )
    if pit and track.get("pitLane"):
        walled = {side: sum(style == "wall" for style in sd.border[side]) for side in sd.border}
        span = lap(track["pitLane"]["wallEnd"] - track["pitLane"]["wallStart"], track["length"]) / lap_.step
        near, far = ("Right", "Left") if track["pitLane"]["side"] == "right" else ("Left", "Right")
        section.add(
            PASS if walled[near] > 0.95 * span and walled[far] == 0 else FAIL,
            "pit wall borders",
            f"{walled[near]} on the {near.lower()}, {walled[far]} on the {far.lower()}",
            f"needs more than {0.95 * span:.0f} and 0",
        )
    for name, key in (("Gravel Beds", "gravel"), ("Sealed Run-off", "sealed")):
        found = re.search(rf'<section name="{name}"><attnum name="count" val="(\d+)"', text)
        have = int(found.group(1)) if found else 0
        want = len(track.get(key) or []) if track.get("gravel") else 0
        section.add(PASS if have == want else FAIL, f"{name} section", f"{have} spans", f"track.json has {want}")
    plan = loaded(root, "circuit-map.json")
    zones = re.findall(r'<attnum name="start" unit="m" val="([^"]+)"/><attnum name="end" unit="m" val="([^"]+)"', text)
    if plan is None:
        section.add(WARN, "Straight Mode Zones", f"{len(zones)} in XML", "no circuit-map.json: the engine gets no Straight Mode zones")
    else:
        same = [[float(a), float(b)] for a, b in zones] == [[float(a), float(b)] for a, b in plan["straights"]]
        section.add(PASS if same and zones else FAIL, "Straight Mode Zones", f"{len(zones)} in XML", f"circuit-map.json has {len(plan['straights'])}")
    sectors = [float(v) for v in re.findall(r'name="distance from start" unit="m" val="([^"]+)"', text)]
    section.add(PASS if sectors == [float(v) for v in track["sectors"]] else FAIL, "Sectors section", f"{sectors}")
    return sd


def fresh_xml(section, root, track, text):
    tool = Path(__file__).resolve().parents[1] / "sd-track.mjs"
    if not shutil.which("node") or not tool.exists():
        section.add(SKIP, "XML is current", "node or sd-track.mjs missing")
        return
    with tempfile.TemporaryDirectory() as scratch:
        for name in ("track.json", "circuit-map.json"):
            if (root / name).exists():
                shutil.copy(root / name, Path(scratch) / name)
        done = subprocess.run(["node", str(tool), scratch], capture_output=True, text=True)
        if done.returncode != 0:
            section.add(FAIL, "sd-track.mjs", "failed", done.stderr.strip().split("\n")[-1][:160])
            return
        frame_now = (Path(scratch) / "sd-frame.json").read_text()
        same = (Path(scratch) / f"{track['id']}.xml").read_text() == text and frame_now == (root / "sd-frame.json").read_text()
    section.add(
        PASS if same else FAIL,
        "XML and sd-frame are current",
        "byte-identical to a fresh sd-track run" if same else "STALE: differs from a fresh sd-track run",
        "monza.test.ts requires this",
    )


def straights_of(lap_):
    track = lap_.track
    listed = [tuple(pair) for pair in track.get("straights", [])]
    return listed or [(0.0, lap_.turn(1) - 100)]


def corner_table(lap_):
    table = []
    for turn in lap_.track["turns"]:
        sign = 1 if turn["side"] == "left" else -1
        apex = lap_.row(turn["distance"])
        first = last = apex
        while sign * lap_.k10[(first - 1) % lap_.count] > CORNER_KAPPA and (apex - first) < lap_.count // 3:
            first -= 1
        while sign * lap_.k10[(last + 1) % lap_.count] > CORNER_KAPPA and (last - apex) < lap_.count // 3:
            last += 1
        rows = np.arange(first, last + 1) % lap_.count
        tight = rows[np.argmax(sign * lap_.k6[rows])]
        table.append(
            {
                "number": turn["number"],
                "side": turn["side"],
                "sign": sign,
                "apex": turn["distance"],
                "from": lap(first * lap_.step, lap_.length),
                "to": lap(last * lap_.step, lap_.length),
                "arc": (last - first) * lap_.step,
                "angle": float(np.degrees(lap_.bend[rows].sum())),
                "radius": float(1 / abs(lap_.k6[tight])),
                "mean": float((last - first) * lap_.step / max(abs(lap_.bend[rows].sum()), 1e-9)),
                "tightest": float(tight * lap_.step),
                "rows": rows,
            }
        )
    return table


def check_shape(report, lap_):
    track = lap_.track
    section = report.section("2a. Centreline shape")
    section.add(PASS if track["length"] == LAP_LENGTH else FAIL, "lap length", f"{track['length']} m", f"rows {lap_.count}, step {lap_.step:.4f} m")
    ratio = lap_.gap / lap_.step
    section.add(
        PASS if ratio.min() > SPACING_LOW and ratio.max() < SPACING_HIGH else FAIL,
        "row spacing",
        f"{lap_.gap.min():.4f}-{lap_.gap.max():.4f} m, perimeter {lap_.gap.sum():.3f} m",
        f"limit {SPACING_LOW}-{SPACING_HIGH} x step",
    )
    total = float(np.degrees(lap_.bend.sum()))
    section.add(PASS if abs(total - LOOP_TURN) < LOOP_TURN_TOLERANCE else FAIL, "total turn", f"{total:+.3f} deg", "clockwise loop is -360")
    step_k = np.abs(np.diff(np.concatenate([lap_.kappa, lap_.kappa[:1]])))
    seam = np.abs(lap_.kappa[[0, 1, -1, -2]] - lap_.kappa[[-1, 0, -2, -3]]).max()
    section.add(
        PASS if seam <= np.percentile(step_k, 99.5) else WARN,
        "seam (row N-1 to 0)",
        f"gap {lap_.gap[-1]:.4f} m, bend {np.degrees(lap_.bend[0]):+.4f} deg, curvature step {seam:.6f} 1/m",
        f"lap p99.5 curvature step {np.percentile(step_k, 99.5):.6f}, max {step_k.max():.6f} at s {lap_.s[np.argmax(step_k)]:.0f}",
    )
    section.add(INFO, "curvature roughness (2 m)", f"rms step {np.sqrt((step_k**2).mean()):.6f} 1/m", f"tightest 6 m radius {1 / np.abs(lap_.k6).max():.1f} m at s {lap_.s[np.argmax(np.abs(lap_.k6))]:.0f}")
    table = corner_table(lap_)
    corners = report.section("2b. Corners (radius from 6 m curvature, extent where 10 m curvature > 1/1500)")
    for c in table:
        ratio = c["radius"] / c["mean"]
        corners.add(
            PASS if ratio > PEAK_RATIO_WARN else INFO,
            f"T{c['number']} {c['side'][0].upper()} apex {c['apex']:.0f}",
            f"R min {c['radius']:.1f} m at {c['tightest']:.0f}, mean R {c['mean']:.0f} m, min/mean {ratio:.2f}, arc {c['arc']:.0f} m ({c['from']:.0f}-{c['to']:.0f}), turn {c['angle']:+.1f} deg",
            f"an even arc has min/mean near 1; noted under {PEAK_RATIO_WARN} (curvature peaks at polygon vertices)",
        )
    for c in table:
        if c["number"] not in LONG_CORNERS:
            continue
        rows = c["rows"]
        trim = int(len(rows) * LONG_CORNER_TRIM)
        inner = rows[trim : len(rows) - trim]
        trend = box(box(lap_.kappa, TREND_ROWS), TREND_ROWS)
        rest = lap_.k6[inner] - trend[inner]
        ripple = float(np.sqrt((rest**2).mean()) / np.abs(trend[inner]).mean())
        radii = 1 / np.abs(lap_.k10[inner])
        status = PASS if ripple < RIPPLE_WARN else WARN if ripple < RIPPLE_FAIL else FAIL
        corners.add(
            status,
            f"T{c['number']} curvature ripple",
            f"{ripple * 100:.1f} % rms of mean curvature, peak {np.abs(rest).max() / np.abs(trend[inner]).mean() * 100:.0f} %, 10 m radius {radii.min():.0f}-{radii.max():.0f} m",
            f"warn {RIPPLE_WARN * 100:.0f} %, fail {RIPPLE_FAIL * 100:.0f} %; trend is a {2 * TREND_ROWS * lap_.step:.0f} m double box",
        )
        extrema = int((np.diff(np.sign(np.diff(box(lap_.kappa, 5)[inner]))) != 0).sum())
        corners.add(INFO, f"T{c['number']} curvature extrema", f"{extrema} over {len(inner) * lap_.step:.0f} m", "a clean corner has 1-3")
    last = table[-1]
    smooth = np.abs(box(lap_.kappa, OPENING_SMOOTH))
    rows = last["rows"]
    peak = int(np.argmax(smooth[rows]))
    radius = 1 / smooth[rows[peak:]]
    radius = radius[: int(np.argmax(radius > OPENING_FLAT))] if (radius > OPENING_FLAT).any() else radius
    dips = (np.maximum.accumulate(radius) - radius) / np.maximum.accumulate(radius)
    worst = float(dips.max()) if len(dips) else 0.0
    status = PASS if worst < OPENING_WARN else WARN if worst < OPENING_FAIL else FAIL
    corners.add(
        status,
        "Parabolica opens from apex to exit",
        f"R {radius[0]:.0f} m at {rows[peak] * lap_.step:.0f} -> {radius[-1]:.0f} m, worst re-tightening {worst * 100:.1f} %",
        f"at s {rows[peak + int(np.argmax(dips))] * lap_.step:.0f}; {2 * OPENING_SMOOTH * lap_.step:.0f} m curvature; warn {OPENING_WARN * 100:.0f} %, fail {OPENING_FAIL * 100:.0f} %",
    )
    quarter = [float(np.median(part)) for part in np.array_split(radius, 4)] if len(radius) >= 4 else []
    corners.add(INFO, "Parabolica radius by quarter (apex to exit)", ", ".join(f"{r:.0f}" for r in quarter) + " m")
    straight = report.section("2c. Straights (10 m curvature)")
    for start, end in straights_of(lap_):
        rows = lap_.rows(start, end)
        k = lap_.k10[rows]
        zero = float((np.abs(lap_.kappa[rows]) < 1e-9).mean())
        loud = k[np.abs(k) > STRAIGHT_QUIET]
        flips = int((np.sign(loud[1:]) != np.sign(loud[:-1])).sum()) if len(loud) > 1 else 0
        span = lap(end - start, lap_.length)
        tight = 1 / np.abs(k).max()
        status = WARN if tight < STRAIGHT_TIGHTEST or flips > STRAIGHT_FLIPS_PER_KM * span / 1000 or zero > 0.9 else PASS
        straight.add(
            status,
            f"{start:.0f}-{end:.0f} ({span:.0f} m)",
            f"max |k| {np.abs(k).max():.6f} (R {tight:.0f} m at s {lap_.s[rows[np.argmax(np.abs(k))]]:.0f}), rms {np.sqrt((k**2).mean()):.6f}, net {lap_.turned(start, end):+.2f} deg",
            f"{flips} sign changes above R 20 km, {zero * 100:.0f} % exactly zero",
        )
    braking = track["length"] + lap_.turn(1) - 100
    worst = max(abs(lap_.turned(s, s + 20)) for s in np.arange(track["length"], braking, 20))
    straight.add(PASS if worst < 0.6 else FAIL, "line to the first chicane", f"worst 20 m bend {worst:.3f} deg", "monza.test limit 0.6 deg")
    run = abs(lap_.turned(lap_.turn(11) + 500, braking))
    straight.add(PASS if run < 12 else FAIL, "T11+500 to T1-100", f"{run:.2f} deg", "monza.test limit 12 deg")
    return table


def check_profile(report, lap_, speed):
    section = report.section("2d. Height, camber, width")
    climb = float(lap_.y.max() - lap_.y.min())
    section.add(PASS if CLIMB_LOW < climb < CLIMB_HIGH else FAIL, "height range", f"{climb:.2f} m ({lap_.y.min():.2f}..{lap_.y.max():.2f})", f"monza.test wants {CLIMB_LOW}-{CLIMB_HIGH} m")
    grade = (np.roll(lap_.y, -1) - lap_.y) / lap_.step
    section.add(PASS if np.abs(grade).max() < GRADE_LIMIT else FAIL, "max grade", f"{np.abs(grade).max() * 100:.2f} % at s {lap_.s[np.argmax(np.abs(grade))]:.0f}", f"limit {GRADE_LIMIT * 100:.0f} %")
    level = box(lap_.y, CREST_ROWS // 2)
    crest = (np.roll(level, -CREST_ROWS) - 2 * level + np.roll(level, CREST_ROWS)) / (CREST_ROWS * lap_.step) ** 2
    fast = speed if speed is not None else np.full(lap_.count, CREST_SPEED)
    load = np.abs(crest) * fast**2
    kind = "dip" if crest[np.argmax(load)] > 0 else "crest"
    section.add(
        PASS if load.max() < CREST_WARN else WARN,
        "vertical curvature",
        f"max {np.abs(crest).max():.5f} 1/m at s {lap_.s[np.argmax(np.abs(crest))]:.0f}, {load.max() / 9.81:.2f} g {kind} at line speed (s {lap_.s[np.argmax(load)]:.0f}), worst crest {(-crest * fast**2).max() / 9.81:.2f} g at s {lap_.s[np.argmax(-crest * fast**2)]:.0f}",
        f"{CREST_ROWS * lap_.step:.0f} m baseline, so the 1 mm rounding of y does not count; warn above 0.5 g",
    )
    section.add(PASS if abs(grade[-1]) < GRADE_LIMIT else FAIL, "seam height step", f"{lap_.y[0] - lap_.y[-1]:+.4f} m")
    section.add(INFO, "camber", f"{lap_.camber.min():+.4f}..{lap_.camber.max():+.4f}, max change {np.abs(np.diff(lap_.camber)).max() / lap_.step:.5f} per m")
    rate = np.abs(np.roll(lap_.width, -1) - lap_.width) / lap_.step
    narrow = lap_.width.min() < lap_.track["width"] - 1e-6
    section.add(
        WARN if rate.max() > WIDTH_RATE_WARN or narrow else PASS,
        "width",
        f"{lap_.width.min():.2f}-{lap_.width.max():.2f} m, max change {rate.max():.3f} m/m at s {lap_.s[np.argmax(rate)]:.0f}",
        f"track.width {lap_.track['width']} is the physics road; narrower rows are not narrowed in physics" if narrow else f"warn above {WIDTH_RATE_WARN} m/m",
    )


def check_walls(report, lap_):
    section = report.section("2e. Walls")
    track = lap_.track
    pit = track.get("pitLane")
    ends = {}
    for side, sign in (("left", 1), ("right", -1)):
        wall = lap_.wall[side]
        border = np.where(lap_.kerb[side] > 0, lap_.kerb[side], track["runoff"])
        room = wall - lap_.half - border - SIDE_LEAST
        worst = int(np.argmin(room))
        section.add(
            PASS if room.min() >= -1e-6 else FAIL,
            f"{side} wall beyond edge + kerb + {SIDE_LEAST} m",
            f"least spare {room.min():.2f} m at s {lap_.s[worst]:.0f} (wall {wall[worst]:.2f})",
            f"range {wall.min():.1f}-{wall.max():.1f} m, median {np.median(wall):.1f}",
        )
        rate = np.abs(np.roll(wall, -1) - wall) / lap_.step
        section.add(PASS if rate.max() < WALL_RATE_WARN else WARN, f"{side} wall rate", f"max {rate.max():.2f} m/m at s {lap_.s[np.argmax(rate)]:.0f}", f"warn above {WALL_RATE_WARN}")
        points = lap_.xy + sign * lap_.left * wall[:, None]
        ends[side] = points
        forward = np.einsum("ij,ij->i", np.roll(points, -1, 0) - points, np.roll(lap_.xy, -1, 0) - lap_.xy)
        section.add(PASS if forward.min() > 0 else FAIL, f"{side} wall never folds back", f"least forward step {forward.min() / lap_.step:.3f} m/m at s {lap_.s[np.argmin(forward)]:.0f}")
    crossed, inside, closest = [], [], (np.inf, 0, 0, "")
    for side, points in ends.items():
        near = lap_.tree.query_ball_point(points, WALL_REACH)
        for i, rows in enumerate(near):
            rows = np.array(rows)
            along = np.abs(rows - i) * lap_.step
            rows = rows[np.minimum(along, lap_.length - along) >= WALL_APART]
            if not len(rows):
                continue
            distance = np.linalg.norm(lap_.xy[rows] - points[i], axis=1)
            if (distance <= lap_.half[rows] + KERB_WIDTH).any():
                crossed.append((i, int(rows[np.argmin(distance)])))
            j = int(rows[np.argmin(distance)])
            lateral = float(np.dot(points[i] - lap_.xy[j], lap_.left[j]))
            beside = abs(float(np.dot(points[i] - lap_.xy[j], lap_.tangent[j]))) <= lap_.step
            if beside and -lap_.wall["right"][j] < lateral < lap_.wall["left"][j]:
                inside.append((i, j))
            for other in ("left", "right"):
                gaps = np.linalg.norm(ends[other][rows] - points[i], axis=1)
                if gaps.min() < closest[0]:
                    closest = (float(gaps.min()), i, int(rows[np.argmin(gaps)]), f"{side}/{other}")
    section.add(
        PASS if not crossed else FAIL,
        "no wall reaches another stretch of road",
        f"{len(crossed)} wall points",
        ", ".join(f"s {lap_.s[i]:.0f}->{lap_.s[j]:.0f}" for i, j in crossed[:4]) or f"stretches {WALL_APART:.0f} m apart along the lap",
    )
    section.add(
        PASS if not inside else FAIL,
        "walls of separate stretches do not interpenetrate",
        f"{len(inside)} wall points inside another stretch's walls",
        ", ".join(f"s {lap_.s[i]:.0f} in {lap_.s[j]:.0f}" for i, j in inside[:4]),
    )
    if np.isfinite(closest[0]):
        section.add(INFO, "closest walls of separate stretches", f"{closest[0]:.1f} m between s {lap_.s[closest[1]]:.0f} and s {lap_.s[closest[2]]:.0f} ({closest[3]})")
    else:
        section.add(INFO, "closest walls of separate stretches", f"none within {WALL_REACH:.0f} m of another stretch's centreline")
    if pit:
        garage = lap_.rows(pit["garageStart"], pit["garageEnd"])
        near = "right" if pit["side"] == "right" else "left"
        most = lap_.wall[near][garage].max()
        section.add(PASS if most <= pit["garageFront"] + 0.5 + GARAGE_ROUNDING else FAIL, "pit-side wall along the garages", f"max {most:.3f} m", f"garageFront {pit['garageFront']} + 0.5; the physics caps it at pitBarrier {pit['pitBarrier']}")


def check_spans(report, lap_):
    section = report.section("2f. Gravel, sealed run-off, kerbs")
    track = lap_.track
    pit = track.get("pitLane")
    for name in ("gravel", "sealed"):
        spans = track.get(name) or []
        section.add(PASS if len(spans) > SPAN_COUNT else FAIL, f"{name} spans", f"{len(spans)}", f"monza.test wants more than {SPAN_COUNT}")
        bad, loose, piton, seen = [], [], [], set()
        for s, a, b in spans:
            i = lap_.row(s)
            side = "left" if a + b > 0 else "right"
            near, far = min(abs(a), abs(b)), max(abs(a), abs(b))
            reach = max(lap_.wall[side][i], lap_.wall[side][(i + 1) % lap_.count]) + QUARTER
            if a * b < 0 or near <= lap_.half[i] - SPAN_INSIDE or far >= reach:
                bad.append(s)
            if near < lap_.half[i] + (lap_.kerb[side][i] or track["runoff"]) - QUARTER:
                loose.append(s)
            if pit and side == pit["side"] and on_arc(s, pit["wallStart"], pit["wallEnd"], lap_.length):
                piton.append(s)
            if (s, side) in seen:
                bad.append(s)
            seen.add((s, side))
        section.add(PASS if not bad else FAIL, f"{name} between road edge and wall", f"{len(bad)} bad", ", ".join(f"s {s:.0f}" for s in bad[:6]))
        section.add(PASS if not loose else WARN, f"{name} starts beyond the kerb or runoff strip", f"{len(loose)} overlap", ", ".join(f"s {s:.0f}" for s in loose[:6]))
        section.add(PASS if not piton else FAIL, f"{name} not behind the pit wall", f"{len(piton)}")
    widest = lambda spans, start, end: max([abs(b - a) for s, a, b in spans if a + b > 0 and on_arc(s, start, end, lap_.length)], default=0.0)
    gravel, sealed = track.get("gravel") or [], track.get("sealed") or []
    t = lap_.turn
    for label, value, least in (
        ("gravel outside Lesmo 1", widest(gravel, t(6) - 20, t(6) + 120), 8),
        ("gravel outside Lesmo 2", widest(gravel, t(7) - 20, t(7) + 120), 8),
        ("gravel outside Parabolica", widest(gravel, t(11) + 40, t(11) + 300), 15),
        ("sealed escape at the first chicane", widest(sealed, t(1) - 60, t(2) + 60), 10),
    ):
        section.add(PASS if value > least else FAIL, label, f"widest {value:.2f} m", f"monza.test wants more than {least}")
    ascari = sum(on_arc(s, t(8) - 30, t(10) + 120, lap_.length) for s, _, _ in gravel)
    section.add(PASS if ascari > 20 else FAIL, "gravel at Ascari", f"{ascari} spans", "monza.test wants more than 20")
    kerbs = [k for k in track["surfaces"] if k["kind"] == "kerb"]
    straight, ribbed, short = [], 0, []
    for k in kerbs:
        rows = lap_.rows(k["from"], k["to"])
        if np.abs(lap_.k10[rows]).max() < KERB_BEND:
            straight.append(k)
        turn = lap_.bend[rows[1:-1]].sum() if len(rows) > 2 else 0.0
        ribbed += (1 if k["side"] == "left" else -1) * turn > RIBBED_TURN
        if lap(k["to"] - k["from"], lap_.length) < KERB_SHORT:
            short.append(k)
    section.add(PASS if not straight else WARN, "every kerb sits at a bend", f"{len(kerbs)} kerbs, {len(straight)} on straights", ", ".join(f"{k['side']} {k['from']:.0f}-{k['to']:.0f}" for k in straight[:5]))
    section.add(PASS if ribbed >= RIBBED_LEAST else FAIL, "ribbed (apex) kerbs", f"{ribbed}", f"kerb-relief.test wants more than 2; a span turning more than {RIBBED_TURN} rad to its side is ribbed")
    section.add(INFO, "kerbs too short for kerb-physics.test", f"{len(short)} under {KERB_SHORT} m", ", ".join(f"{k['from']:.0f}-{k['to']:.0f}" for k in short[:5]))
    missing = [turn["number"] for turn in track["turns"] if lap_.kerb[turn["side"]][lap_.row(turn["distance"])] == 0]
    section.add(PASS if not missing else FAIL, "inside kerb at every apex", f"missing {missing}" if missing else "all 11")
    for k in kerbs:
        section.add(INFO, f"kerb {k['side']} {k['from']:.0f}-{k['to']:.0f}", f"{lap(k['to'] - k['from'], lap_.length):.0f} m, turn {np.degrees(lap_.bend[lap_.rows(k['from'], k['to'])].sum()):+.0f} deg")


def check_marks(report, lap_, table):
    section = report.section("2g. Turns, sectors, grid")
    track = lap_.track
    turns = track["turns"]
    t = lap_.turn
    section.add(PASS if [x["number"] for x in turns] == list(range(1, 12)) else FAIL, "turn numbers", f"{len(turns)} turns")
    section.add(PASS if tuple(x["side"] for x in turns) == TURN_SIDES else FAIL, "turn sides", "".join(x["side"][0].upper() for x in turns), "RLRLRRRLRLR")
    for turn, expected in zip(turns, TURN_EXPECTED):
        long = turn["number"] in LONG_CORNERS
        reach, least = (LONG_CORNER_SPAN, LONG_CORNER_BEND) if long else (10.0, TURN_BEND)
        bend = lap_.turned(turn["distance"] - reach, turn["distance"] + reach) * (1 if turn["side"] == "left" else -1)
        off = turn["distance"] - expected
        c = next(c for c in table if c["number"] == turn["number"])
        slip = lap(c["tightest"] - turn["distance"] + lap_.length / 2, lap_.length) - lap_.length / 2
        astray = abs(off) > TURN_WINDOW or (abs(slip) > 15 and not long)
        section.add(
            FAIL if bend <= least else WARN if astray else PASS,
            f"T{turn['number']} at {turn['distance']:.1f}",
            f"{off:+.0f} m from nominal {expected}, bend {bend:.1f} deg over {2 * reach:.0f} m, tightest radius {slip:+.0f} m from the mark",
            f"bend must exceed {least} deg; warn beyond {TURN_WINDOW:.0f} m off nominal or, in short corners, 15 m off the tightest point",
        )
    order = all(b["distance"] > a["distance"] for a, b in zip(turns, turns[1:]))
    gaps = t(2) - t(1) < 90 and t(5) - t(4) < 90 and t(10) - t(8) < 330
    section.add(PASS if order and gaps else FAIL, "turn order and chicane gaps", f"T2-T1 {t(2) - t(1):.0f}, T5-T4 {t(5) - t(4):.0f}, T10-T8 {t(10) - t(8):.0f} m", "limits 90, 90, 330")
    for label, value, least in (
        ("Curva Grande sweep (T3-150..+350)", -lap_.turned(t(3) - 150, t(3) + 350), 55),
        ("Parabolica sweep (T11-80..+420)", -lap_.turned(t(11) - 80, t(11) + 420), 150),
        ("Lesmo sweep (T6-60..T7+120)", -lap_.turned(t(6) - 60, t(7) + 120), 120),
    ):
        section.add(PASS if value > least else FAIL, label, f"{value:.1f} deg", f"monza.test wants more than {least}")
    sectors = track["sectors"]
    good = len(sectors) == 2 and all(abs(a - b) < SECTOR_TOLERANCE for a, b in zip(sectors, SECTORS)) and t(3) < sectors[0] < t(4) and t(7) < sectors[1] < t(8)
    section.add(PASS if good else FAIL, "sectors", f"{sectors}", f"within {SECTOR_TOLERANCE} m of {SECTORS}")
    trap = track["speedTrap"]
    section.add(PASS if abs(trap - (t(1) - SPEED_TRAP_BEFORE)) < 0.05 else FAIL, "speed trap", f"{trap}", f"T1 - {SPEED_TRAP_BEFORE:.0f} = {t(1) - SPEED_TRAP_BEFORE:.1f}")
    grid = track["grid"]
    pole = max(slot["distance"] for slot in grid)
    line = track["startLine"]
    good = abs(pole + BOX_FRONT + LINE_GAP - POLE) < POLE_TOLERANCE and pole < line < pole + START_LINE_REACH and len(grid) == GRID_SLOTS
    good = good and all(line - GRID_BACK < slot["distance"] < line for slot in grid)
    section.add(PASS if good else FAIL, "grid and start line", f"{len(grid)} slots, pole {pole}, lights {line}, last {min(s['distance'] for s in grid)}", f"pole + box front {BOX_FRONT} + line gap {LINE_GAP} within {POLE_TOLERANCE} m of {POLE:.0f}")
    spare = min(lap_.half[lap_.row(slot["distance"])] - abs(slot["offset"]) - CAR_HALF_WIDTH for slot in grid)
    bend = max(abs(lap_.turned(slot["distance"] - 6, slot["distance"] + 2)) for slot in grid)
    section.add(
        PASS if spare > 0 and bend < GRID_BOX_BEND else FAIL if spare <= 0 else WARN,
        "grid slots on the road",
        f"least {spare:.2f} m between car side and the painted edge, worst bend over a box {bend:.3f} deg",
        f"pole on the {'left' if grid[0]['offset'] > 0 else 'right'}; AI poses are set back 2 m",
    )
    zones = track.get("straights", [])
    section.add(INFO, "straights (Straight Mode candidates)", "; ".join(f"{a:.0f}-{b:.0f} ({lap(b - a, lap_.length):.0f} m)" for a, b in zones))


def deck_depth(pit, s, length):
    room = np.minimum(lap(s - pit["deckStart"], length), lap(pit["deckEnd"] - s, length))
    on_deck = on_arc(s, pit["deckStart"], pit["deckEnd"], length)
    grown = eased(np.where(on_deck, room, 0.0) / pit["deckRamp"])
    return PIT_WALL_THIN + (pit["pitWallDeck"] - PIT_WALL_THIN) * grown


def check_pit(report, lap_, frame):
    section = report.section("2h. Pit lane")
    track = lap_.track
    pit = track.get("pitLane")
    if not pit:
        section.add(FAIL, "pit lane", "missing")
        return
    length = lap_.length
    sign = -1 if pit["side"] == "right" else 1
    keys = ("entry", "wallStart", "garageStart", "garageEnd", "wallEnd", "exit")
    ahead = [lap(pit[k] - pit["entry"], length) for k in keys]
    section.add(PASS if all(b > a for a, b in zip(ahead, ahead[1:])) else FAIL, "order in lap direction", " < ".join(f"{k} {pit[k]:.0f}" for k in keys))
    t = lap_.turn
    good = pit["entry"] > t(11) and lap(pit["exit"], length) < t(1) - 100 and on_arc(track["startLine"], pit["wallStart"], pit["wallEnd"], length)
    section.add(PASS if good else FAIL, "entry after T11, exit 100 m before T1, start line beside the wall", f"entry {pit['entry']:.0f}, exit {pit['exit']:.0f}")
    lateral_order = lap_.half.max() < pit["pitWall"] < pit["fastLane"] < pit["boxLateral"] < pit["garageFront"] <= pit["pitBarrier"]
    section.add(
        PASS if lateral_order else FAIL,
        "lateral order",
        f"road edge {track['width'] / 2} < pitWall {pit['pitWall']} < fastLane {pit['fastLane']} < box {pit['boxLateral']} < garageFront {pit['garageFront']} <= pitBarrier {pit['pitBarrier']}",
    )
    strip = pit["pitWall"] - lap_.half[lap_.rows(pit["wallStart"], pit["wallEnd"])]
    section.add(
        WARN if strip.max() > 4.5 else PASS,
        "asphalt between the painted edge and the pit wall",
        f"{strip.min():.1f}-{strip.max():.1f} m",
        "physics centre is shifted by pitWall - width/2; other circuits keep 2-4 m here by widening the rows",
    )
    span = lap(pit["garageEnd"] - pit["garageStart"], length)
    bays = max(BAYS_LEAST, int(span / BAY_LONGEST))
    section.add(
        PASS if abs(pit.get("baySpacing", 0) - span / bays) < 1e-6 else FAIL,
        "bay spacing",
        f"{pit.get('baySpacing')} m",
        f"track-data.mjs uses span / max({BAYS_LEAST}, floor(span / {BAY_LONGEST:.0f})) = {span / bays:.3f}",
    )
    box_ok = on_arc(pit["boxDistance"], pit["garageStart"], pit["garageEnd"], length)
    section.add(PASS if box_ok else FAIL, "player box inside the garages", f"boxDistance {pit['boxDistance']}, bay {pit.get('playerBay')}")
    points = np.array([[p["x"], -p["z"]] for p in pit["centerline"]])
    s, lateral = lap_.locate(points)
    along = lap(s - pit["entry"] + 1.0, length) - 1.0
    steps = np.diff(along)
    section.add(
        PASS if steps.min() > 0 and steps.max() < PIT_GAP_ROWS * lap_.step else FAIL,
        "pit centreline runs entry to exit",
        f"{len(points)} points, s {s[0]:.0f} -> {s[-1]:.0f}, steps {steps.min():.2f}-{steps.max():.2f} m",
        f"AI bridges gaps under {PIT_GAP_ROWS * lap_.step:.0f} m",
    )
    rows = np.array([lap_.row(v) for v in s])
    lane = on_arc(s, pit["entry"], pit["wallEnd"], length)
    outside = (sign * lateral - lap_.half[rows])[lane]
    section.add(
        PASS if outside.min() > PIT_LANE_OUTSIDE else FAIL,
        "pit centreline off the road up to the wall end",
        f"least {outside.min():.2f} m beyond the painted edge (s {s[lane][np.argmin(outside)]:.0f})",
        f"entry to wallEnd; monza.test wants more than {PIT_LANE_OUTSIDE} m",
    )
    merge = sign * lateral[~lane]
    section.add(
        PASS if len(merge) > 20 and merge.min() > PIT_MERGE_RIGHT else FAIL,
        "merge from the wall end to the rejoin",
        f"{len(merge)} points to s {s[-1]:.0f} (rejoin {pit.get('rejoin')}), lateral {merge[0]:.2f} -> {merge[-1]:.2f} m, least {merge.min():.2f} m",
        f"monza.test wants every point more than {PIT_MERGE_RIGHT} m right of the centreline",
    )
    barrier = np.minimum(lap_.wall[pit["side"]][rows], pit["pitBarrier"])
    outer = barrier - sign * lateral - CAR_HALF_WIDTH
    walled = on_arc(s, pit["wallStart"], pit["wallEnd"], length)
    inner = np.where(walled, sign * lateral - pit["pitWall"] - deck_depth(pit, s, length) - CAR_HALF_WIDTH, np.inf)
    section.add(
        PASS if min(outer.min(), inner.min()) >= PIT_SIDE_ROOM else FAIL,
        "car on the pit path clears the physics walls",
        f"least {outer.min():.2f} m to the outer wall (s {s[np.argmin(outer)]:.0f}, lane {sign * lateral[np.argmin(outer)]:.2f}, wall {barrier[np.argmin(outer)]:.2f}), least {inner.min():.2f} m to the pit wall (s {s[np.argmin(inner)]:.0f})",
        f"entry to rejoin, car half width {CAR_HALF_WIDTH} m, needs {PIT_SIDE_ROOM} m; the physics wall is wallRight capped at pitBarrier and the pit wall with its solid deck, {pit['pitWallDeck']} m deep",
    )
    for end in ("wallStart", "wallEnd"):
        near = np.abs(lap(s - pit[end] + length / 2, length) - length / 2) <= lap_.step
        reach = (sign * lateral)[near]
        good = len(reach) > 0 and reach.min() > pit["pitWall"] + PIT_WALL_CLEAR
        section.add(PASS if good else FAIL, f"lane clears the {end} end", f"{reach.min():.2f} m" if len(reach) else "no point", f"needs more than pitWall + {PIT_WALL_CLEAR} = {pit['pitWall'] + PIT_WALL_CLEAR:.1f}")
    walled = on_arc(s, pit["garageStart"], pit["garageEnd"], length)
    lane = (sign * lateral)[walled]
    section.add(
        PASS if np.abs(lane - np.median(lane)).max() < 0.5 and pit["pitWall"] + PIT_WALL_CLEAR < np.median(lane) < pit["boxLateral"] else WARN,
        "lane lateral along the garages",
        f"{lane.min():.2f}-{lane.max():.2f} m (fastLane {pit['fastLane']})",
        "the AI drives on fastLane along the garages",
    )
    chord = points[1:] - points[:-1]
    heading = np.arctan2(chord[:, 1], chord[:, 0])
    bend = np.angle(np.exp(1j * np.diff(heading)))
    kappa = box(bend / np.linalg.norm(chord[1:], axis=1), 2)[2:-2] if len(bend) > 6 else bend
    tight = int(np.argmax(np.abs(kappa)))
    section.add(
        PASS if 1 / np.abs(kappa).max() > 60 else WARN,
        "pit lane tightest radius",
        f"{1 / np.abs(kappa).max():.0f} m at s {s[tight + 3]:.0f}",
        "10 m curvature; warn under 60 m (limiter speed needs 12 m, entry is taken faster)",
    )
    slant = np.degrees(np.arctan(np.abs(np.diff(sign * lateral)) / np.maximum(np.diff(along), 1e-6)))
    section.add(INFO, "lane slant to the track", f"max {slant.max():.1f} deg at s {s[np.argmax(slant)]:.0f}; lateral at entry {sign * lateral[0]:.2f}, at exit {sign * lateral[-1]:.2f}")
    mouth = lap(pit["wallStart"] - pit["entry"], length)
    section.add(INFO, "mouths", f"entry {mouth:.0f} m, exit {lap(pit['exit'] - pit['wallEnd'], length):.0f} m", f"over {LONG_MOUTH:.0f} m a car counts as in the lane once 1 m past the painted edge")
    if frame and frame.get("pit"):
        f = frame["pit"]
        same = all(abs(f[a] - pit[b]) < 1e-9 for a, b in (("entry", "entry"), ("wallStart", "wallStart"), ("wallEnd", "wallEnd"), ("boxDistance", "boxDistance"), ("boxLateral", "boxLateral"), ("fastLane", "fastLane")))
        same = same and abs(f["exit"] - pit.get("rejoin", pit["exit"])) < 1e-9 and f["side"] == sign and abs(f["shift"] - sign * (pit["pitWall"] - track["width"] / 2)) < 1e-9
        section.add(PASS if same else FAIL, "sd-frame pit record matches track.json", f"shift {f['shift']}, ramp {f['ramp']}")


def main():
    args = sys.argv[1:]
    saved = Path(args[args.index("--json") + 1]) if "--json" in args else None
    args = [a for a in args if not a.startswith("--") and (saved is None or Path(a) != saved)]
    root = Path(args[0] if args else "content/tracks/monza")
    report = Report(f"Monza check: {root}")
    track = loaded(root, "track.json")
    if track is None:
        print(f"no track.json in {root}")
        return 2
    lap_ = Lap(track)
    frame = loaded(root, "sd-frame.json")
    racing = loaded(root, "racing-line.json")
    speed = None
    if racing and len(racing.get("profile", {}).get("speed", [])) == lap_.count:
        speed = np.array(racing["profile"]["speed"])
    check_physics(report, root, lap_, frame)
    table = check_shape(report, lap_)
    check_profile(report, lap_, speed)
    check_walls(report, lap_)
    check_spans(report, lap_)
    check_marks(report, lap_, table)
    check_pit(report, lap_, frame)
    monza_check_lines.check(report, root, lap_, table)
    failed = report.print("--quiet" in sys.argv)
    if saved:
        saved.write_text(json.dumps(report.rows(), indent=1) + "\n")
    return 1 if failed or ("--strict" in sys.argv and report.count(WARN)) else 0


if __name__ == "__main__":
    sys.exit(main())
