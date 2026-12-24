import json

import numpy as np

import ai_line
import racing_line
from ai_line import EDGE_MARGIN, KERB_USE, WALL_CLEARANCE
from monza_check_base import on_arc

from monza_check_report import FAIL, INFO, PASS, SKIP, WARN

BOUND_SLACK = 0.01
SEAM_PERCENTILE = 99.9
SWERVE_WARN = 0.7
APEX_REACH = 30.0
APEX_SHARE = 0.6
LANE_CLEAR = 2.0
GRAVITY = 9.81
LAP_LOW = 72.0
LAP_HIGH = 95.0
REAL_POLE = (78.8, 80.2)
SLOWEST_BELOW = 110.0
SLOWEST_NEAR = 60.0
TRAP_ABOVE = 310.0
BAND_SLACK = 10.0
TOP_BAND = (340.0, 350.0)
CORNER_BANDS = (
    ("Rettifilo T1-T2 minimum", 1, 2, 75.0, 85.0),
    ("Roggia T4-T5 minimum", 4, 5, 110.0, 120.0),
    ("Lesmo 1 minimum", 6, 6, 180.0, 190.0),
    ("Lesmo 2 minimum", 7, 7, 170.0, 175.0),
    ("Ascari T8-T10 minimum", 8, 10, 180.0, 200.0),
    ("Parabolica minimum", 11, 11, 200.0, 215.0),
)
ASCARI_EXIT = (215.0, 245.0)
CURVA_GRANDE = 290.0
BRAKE_DROP = 30.0 / 3.6
BRAKE_PEAK = 6.5 * GRAVITY
ACCEL_PEAK = 2.0 * GRAVITY
SPIKE = 1.5
AI_GRIP_FLOOR = 17.0
AI_GRIP_AERO = 0.006
AI_BRAKE_FLOOR = 19.0
AI_BRAKE_AERO = 0.0034
AI_SLOW_GRIP = 8.0
AI_SLOW_FADE = 35.0
AI_TOP_SPEED = 105.0
AI_CHORD = 3
AI_POWER = 725.0
AI_DRAG = 0.000675
AI_TRACTION = 0.66
AI_PASSES = 3


def bounds(lap_, name):
    track = lap_.track
    if name == "ai-line.json":
        surfaces = ai_line.bridged_kerbs(track)
        return {side: ai_line.edge(track, surfaces, side, lap_.half) for side in ("left", "right")}
    return {side: lap_.half - EDGE_MARGIN + racing_line.kerb_mask(track, side, lap_.count) for side in ("left", "right")}


def menger(line, chord):
    return ai_line.menger(np.roll(line, chord, 0), line, np.roll(line, -chord, 0))


def window(lap_, table, first, last, before=APEX_REACH, after=APEX_REACH):
    a = next(c for c in table if c["number"] == first)
    b = next(c for c in table if c["number"] == last)
    return lap_.rows(min(a["from"], a["apex"] - before) if a["from"] <= a["apex"] else a["apex"] - before, max(b["to"], b["apex"] + after) if b["to"] >= b["apex"] else b["apex"] + after)


def check_line(report, root, lap_, table, name, title):
    section = report.section(title)
    path = root / name
    if not path.exists():
        section.add(SKIP, name, "missing", f"run tools/track/{'ai_line' if name.startswith('ai') else 'racing_line'}.py {root}")
        return None, None
    data = json.loads(path.read_text())
    sized = len(data["x"]) == lap_.count and len(data["z"]) == lap_.count and data["length"] == lap_.length
    section.add(PASS if sized else FAIL, "length and point count", f"{data['length']} m, {len(data['x'])} points", f"track {lap_.length} m, {lap_.count} rows")
    if not sized:
        return None, None
    line = np.stack([np.array(data["x"]), -np.array(data["z"])], 1)
    offset = np.einsum("ij,ij->i", line - lap_.xy, lap_.left)
    along = np.einsum("ij,ij->i", line - lap_.xy, lap_.tangent)
    section.add(PASS if np.abs(along).max() < 0.01 else FAIL, "points sit on their own rows", f"max {np.abs(along).max() * 1000:.1f} mm along the track", "a stale line drifts along the lap")
    reach = np.where(offset > 0, np.minimum(lap_.half + lap_.kerb["left"], lap_.wall["left"]), np.minimum(lap_.half + lap_.kerb["right"], lap_.wall["right"]))
    spare = reach - np.abs(offset)
    section.add(PASS if spare.min() > 0 else FAIL, "inside asphalt + kerb and the walls (monza.test)", f"least {spare.min():.2f} m at s {lap_.s[np.argmin(spare)]:.0f}")
    limit = bounds(lap_, name)
    if not name.startswith("ai"):
        fresh = racing_line.build(lap_.track)
        moved = max(np.abs(np.array(fresh[key]) - np.array(data[key])).max() for key in ("x", "y", "z"))
        pace = np.abs(np.array(fresh["profile"]["speed"]) - np.array(data["profile"]["speed"])).max()
        section.add(
            PASS if moved < 2e-3 and pace < 0.02 else FAIL,
            "racing line is current",
            f"{moved:.3f} m and {pace:.2f} m/s from a fresh racing_line.py run",
            "regenerate after every track.json change (position, height and speeds)",
        )
    else:
        lifted = np.abs(np.array(data["y"]) - (lap_.y + offset * lap_.camber)).max()
        section.add(PASS if lifted < 2e-3 else FAIL, "AI line height follows the road", f"{lifted:.3f} m off", "a stale ai-line.json keeps the old heights")
    over = np.maximum(offset - limit["left"], -offset - limit["right"])
    section.add(
        PASS if over.max() < BOUND_SLACK else WARN,
        "inside the generator's own bounds",
        f"worst {over.max():+.3f} m at s {lap_.s[np.argmax(over)]:.0f}",
        f"edge margin {EDGE_MARGIN}, kerb use {KERB_USE}" + (f", wall clearance {WALL_CLEARANCE}" if name.startswith("ai") else "") + "; a positive value means the line is stale",
    )
    if name.startswith("ai"):
        kerbs_ok = all(
            len(data.get(key, [])) == lap_.count and np.abs(np.array(data[key]) * KERB_USE + lap_.half - EDGE_MARGIN - limit[side]).max() < 2e-3
            for key, side in (("kerbLeft", "left"), ("kerbRight", "right"))
        )
        section.add(PASS if kerbs_ok else FAIL, "kerbLeft / kerbRight match the current track", "one per row" if kerbs_ok else "stale or missing", "the engine rebuilds its driving bounds from these")
        walled = int(((lap_.wall["left"] - WALL_CLEARANCE < lap_.half - EDGE_MARGIN) | (lap_.wall["right"] - WALL_CLEARANCE < lap_.half - EDGE_MARGIN)).sum())
        section.add(INFO, "rows where a wall narrows the AI bounds", f"{walled}")
    pinned = float((over > -0.02).mean())
    on_kerb = float((np.abs(offset) > lap_.half - EDGE_MARGIN + 0.02).mean() * lap_.length)
    section.add(INFO, "use of the road", f"{pinned * 100:.0f} % of the lap on a bound, {on_kerb:.0f} m using kerb, offsets {offset.min():+.2f}..{offset.max():+.2f} m")
    step = np.abs(np.roll(offset, -1) - offset)
    seam = step[-1]
    section.add(
        PASS if seam <= max(np.percentile(step, SEAM_PERCENTILE), 0.02) else FAIL,
        "seam continuity",
        f"offset step {seam:.4f} m at the seam",
        f"lap p{SEAM_PERCENTILE} {np.percentile(step, SEAM_PERCENTILE):.4f} m, max {step.max():.4f} m at s {lap_.s[np.argmax(step)]:.0f}",
    )
    swerve = step / lap_.step
    section.add(PASS if swerve.max() < SWERVE_WARN else WARN, "lateral rate", f"max {swerve.max():.3f} m/m at s {lap_.s[np.argmax(swerve)]:.0f}", f"warn above {SWERVE_WARN}")
    kappa = menger(line, AI_CHORD)
    jerk = np.abs(np.roll(kappa, -1) - kappa)
    section.add(INFO, "line curvature", f"tightest R {1 / np.abs(kappa).max():.1f} m at s {lap_.s[np.argmax(np.abs(kappa))]:.0f}, largest step {jerk.max():.5f} 1/m at s {lap_.s[np.argmax(jerk)]:.0f}, seam step {jerk[-1]:.6f}")
    for c in table:
        rows = lap_.rows(c["tightest"] - APEX_REACH, c["tightest"] + APEX_REACH)
        inside = c["sign"] * offset[rows]
        best = rows[np.argmax(inside)]
        room = limit["left" if c["sign"] > 0 else "right"][best]
        share = inside.max() / room
        section.add(
            PASS if share > APEX_SHARE else WARN,
            f"T{c['number']} apex side",
            f"{inside.max():+.2f} m to the inside at s {lap_.s[best]:.0f} ({share * 100:.0f} % of the room)",
            f"tightest centreline radius at {c['tightest']:.0f}; warn under {APEX_SHARE * 100:.0f} %",
        )
    pit = lap_.track.get("pitLane")
    if pit:
        sign = -1 if pit["side"] == "right" else 1
        points = np.array([[p["x"], -p["z"]] for p in pit["centerline"]])
        s, lateral = lap_.locate(points)
        rows = np.array([lap_.row(v) for v in s])
        mouth = ~on_arc(s, pit["wallStart"], pit["wallEnd"], lap_.length) & on_arc(s, pit["entry"], pit["exit"], lap_.length)
        gap = (sign * lateral - sign * offset[rows])[mouth]
        where = s[mouth][np.argmin(gap)]
        section.add(
            PASS if gap.min() > LANE_CLEAR else WARN,
            "line against the pit lane in the mouths",
            f"least {gap.min():.2f} m between the line and the pit centreline at s {where:.0f}",
            f"warn under {LANE_CLEAR} m (one car width)",
        )
        if "rejoin" in pit:
            end = lap_.row(s[-1])
            after = ~on_arc(s, pit["entry"], pit["exit"], lap_.length)
            apart = np.abs(lateral - offset[rows])[after]
            section.add(
                PASS if apart.min() > LANE_CLEAR else WARN,
                "line against the pit path between exit and rejoin",
                f"least {apart.min():.2f} m at s {s[after][np.argmin(apart)]:.0f}, under {LANE_CLEAR} m for {(apart < LANE_CLEAR).sum() * lap_.step:.0f} m of {after.sum() * lap_.step:.0f} m",
                "cars leaving the pits drive this path on the race track beside cars on the line",
            )
            section.add(
                INFO,
                "pit merge end against this line",
                f"pit path ends at s {s[-1]:.0f}, lateral {lateral[-1]:+.2f} m; the line is at {offset[end]:+.2f} m there, {lap_.turn(1) - s[-1]:.0f} m before the T1 mark",
                "the AI eases from the pit path to its line over the next 80 m",
            )
        wall_rows = lap_.rows(pit["wallStart"], pit["wallEnd"])
        beside = pit["pitWall"] - sign * offset[wall_rows]
        section.add(INFO, "line beside the pit wall", f"{beside.min():.2f}-{beside.max():.2f} m from the wall, offset {offset[wall_rows].min():+.2f}..{offset[wall_rows].max():+.2f} m")
    return data, line


def zones(speed, step, s):
    out = []
    count = len(speed)
    start = int(np.argmin(speed))
    i = 0
    while i < count:
        a = (start + i) % count
        j = i
        while j < count and speed[(start + j + 1) % count] < speed[(start + j) % count] - 1e-6:
            j += 1
        if j > i:
            b = (start + j) % count
            if speed[a] - speed[b] > BRAKE_DROP:
                rows = (start + np.arange(i, j)) % count
                slow = speed[rows] * (speed[rows] - speed[(rows + 1) % count]) / step
                out.append((s[a], speed[a], speed[b], (j - i) * step, float(slow.max()), float((speed[a] ** 2 - speed[b] ** 2) / (2 * (j - i) * step))))
            i = j
        else:
            i += 1
    return sorted(out)


def check_speed(report, lap_, table, data):
    section = report.section("3c. Racing-line speed profile (racing_line.py model, not the engine)")
    profile = data.get("profile", {})
    if len(profile.get("speed", [])) != lap_.count:
        section.add(FAIL, "speed profile", "missing or wrong length")
        return
    v = np.array(profile["speed"])
    kph = v * 3.6
    t = lap_.turn
    time = float(np.sum(lap_.step / v))
    section.add(
        PASS if LAP_LOW < profile["lapTime"] < LAP_HIGH else FAIL,
        "lap time",
        f"{profile['lapTime']:.2f} s (integrated {time:.2f})",
        f"monza.test window {LAP_LOW:.0f}-{LAP_HIGH:.0f}; real pole {REAL_POLE[0]}-{REAL_POLE[1]} s, so {profile['lapTime'] - sum(REAL_POLE) / 2:+.1f} s",
    )
    slowest = int(np.argmin(v))
    middle = (t(1) + t(2)) / 2
    good = kph.min() < SLOWEST_BELOW and abs(lap_.s[slowest] - middle) < SLOWEST_NEAR
    section.add(PASS if good else FAIL, "slowest point", f"{kph.min():.0f} km/h at s {lap_.s[slowest]:.0f}", f"monza.test: under {SLOWEST_BELOW:.0f} within {SLOWEST_NEAR:.0f} m of {middle:.0f}")
    for label, at, least in (("speed trap", lap_.track["speedTrap"], TRAP_ABOVE), ("T3 + 100", t(3) + 100, 250.0), ("T4 - 250", t(4) - 250, 300.0)):
        value = kph[lap_.row(at)]
        section.add(PASS if value > least else FAIL, f"speed at {label}", f"{value:.0f} km/h", f"monza.test wants more than {least:.0f}")
    for number in (1, 4, 8, 11):
        rows = lap_.rows(t(number) - 450, t(number))
        top = kph[rows].max()
        good = TOP_BAND[0] - BAND_SLACK <= top <= TOP_BAND[1] + BAND_SLACK
        section.add(PASS if good else WARN, f"top speed before T{number}", f"{top:.0f} km/h at s {lap_.s[rows[np.argmax(kph[rows])]]:.0f}", f"real {TOP_BAND[0]:.0f}-{TOP_BAND[1]:.0f}")
    for label, first, last, low, high in CORNER_BANDS:
        rows = window(lap_, table, first, last)
        least = kph[rows].min()
        good = low - BAND_SLACK <= least <= high + BAND_SLACK
        section.add(PASS if good else WARN, label, f"{least:.0f} km/h at s {lap_.s[rows[np.argmin(kph[rows])]]:.0f}", f"real {low:.0f}-{high:.0f}")
    rows = lap_.rows(t(3) - 150, t(3) + 250)
    lifts = float((np.diff(v[rows]) < -1e-6).mean())
    section.add(
        PASS if lifts == 0 and kph[rows].min() > CURVA_GRANDE - 2 * BAND_SLACK else WARN,
        "Curva Grande flat",
        f"{kph[lap_.row(t(3))]:.0f} km/h at the apex, {kph[rows].min():.0f}-{kph[rows].max():.0f} through it, lifting on {lifts * 100:.0f} % of it",
        f"real is flat at about {CURVA_GRANDE + 10:.0f}",
    )
    out = kph[lap_.row(t(10) + 40)]
    section.add(PASS if ASCARI_EXIT[0] - BAND_SLACK <= out <= ASCARI_EXIT[1] + BAND_SLACK else WARN, "Ascari exit (T10 + 40)", f"{out:.0f} km/h", f"real about {ASCARI_EXIT[0]:.0f}-{ASCARI_EXIT[1]:.0f}")
    last = next(c for c in table if c["number"] == 11)
    rows = lap_.rows(last["apex"] - 50, last["to"])
    low = int(np.argmin(v[rows]))
    rising = float((np.diff(v[rows[low:]]) < -1e-6).mean()) if low < len(rows) - 1 else 0.0
    section.add(PASS if rising == 0 else WARN, "Parabolica speed rises from its minimum to the exit", f"lifting on {rising * 100:.0f} % of it, exit {kph[rows[-1]]:.0f} km/h at s {lap_.s[rows[-1]]:.0f}")
    change = v * (np.roll(v, -1) - v) / lap_.step
    section.add(
        PASS if change.max() < ACCEL_PEAK and -change.min() < BRAKE_PEAK else WARN,
        "longitudinal acceleration",
        f"+{change.max() / GRAVITY:.2f} g at s {lap_.s[np.argmax(change)]:.0f} ({kph[np.argmax(change)]:.0f} km/h), -{-change.min() / GRAVITY:.2f} g at s {lap_.s[np.argmin(change)]:.0f} ({kph[np.argmin(change)]:.0f} km/h)",
        "warn above +2 g or -6.5 g",
    )
    spike = np.abs(np.roll(v, -1) - 2 * v + np.roll(v, 1))
    turning = (np.sign(np.roll(v, -1) - v) != np.sign(v - np.roll(v, 1))) & (spike > SPIKE)
    section.add(PASS if not turning.any() else WARN, "speed spikes", f"{int(turning.sum())} single-row reversals above {SPIKE} m/s", ", ".join(f"s {s:.0f}" for s in lap_.s[turning][:6]))
    for s, fast, slow, distance, peak, mean in zones(v, lap_.step, lap_.s):
        section.add(
            PASS if peak < BRAKE_PEAK and mean > GRAVITY else WARN,
            f"braking from s {s:.0f}",
            f"{fast * 3.6:.0f} -> {slow * 3.6:.0f} km/h in {distance:.0f} m, mean {mean / GRAVITY:.1f} g, peak {peak / GRAVITY:.1f} g",
        )


def corner_grip(v):
    return AI_GRIP_FLOOR + AI_GRIP_AERO * v * v + AI_SLOW_GRIP * np.maximum(0.0, 1.0 - v / AI_SLOW_FADE)


def engine_speeds(kappa, step):
    size = np.maximum(np.abs(kappa), 1e-6)
    limit = np.full(len(kappa), AI_TOP_SPEED)
    for _ in range(30):
        limit = np.minimum(AI_TOP_SPEED, np.sqrt(corner_grip(limit) / size))
    count = len(kappa)
    start = int(np.argmin(limit))
    speed = limit.copy()
    left = lambda v, k, ceiling: ceiling * np.sqrt(1.0 - min(1.0, (k * v * v / corner_grip(v)) ** 2))
    for _ in range(AI_PASSES):
        for m in range(count - 1, -1, -1):
            i = (start + m) % count
            nxt = (i + 1) % count
            v = speed[nxt]
            speed[i] = min(limit[i], np.sqrt(v * v + 2 * step * left(v, kappa[nxt], AI_BRAKE_FLOOR + AI_BRAKE_AERO * v * v)))
    braking = speed.copy()
    for _ in range(AI_PASSES):
        for m in range(count):
            i = (start + m) % count
            prev = (i - 1) % count
            v = max(speed[prev], 5.0)
            push = min(AI_POWER / v, left(v, kappa[prev], AI_TRACTION * (AI_GRIP_FLOOR + AI_GRIP_AERO * v * v))) - AI_DRAG * v * v
            speed[i] = min(braking[i], np.sqrt(max(0.0, speed[prev] ** 2 + 2 * step * push)))
    return limit, braking, speed


def check_engine(report, lap_, table, line):
    section = report.section("3d. AI line under the engine's own speed model (ai.cpp grip constants, gain 1, power/drag from racing_line.py)")
    kappa = menger(line, AI_CHORD)
    kappa = (np.roll(kappa, 1) + kappa + np.roll(kappa, -1)) / 3
    limit, braking, speed = engine_speeds(kappa, lap_.step)
    section.add(INFO, "estimated AI lap", f"{np.sum(lap_.step / speed):.1f} s, top {speed.max() * 3.6:.0f} km/h", "street-circuit.test budgets lapSeconds 115 for monza; the real engine lap also depends on the car's traction")
    for label, first, last, low, high in CORNER_BANDS:
        rows = window(lap_, table, first, last)
        least = limit[rows].min() * 3.6
        section.add(PASS if low - 2 * BAND_SLACK <= least <= high + 2 * BAND_SLACK else WARN, f"AI {label}", f"{least:.0f} km/h at s {lap_.s[rows[np.argmin(limit[rows])]]:.0f}", f"real {low:.0f}-{high:.0f}")
    rows = lap_.rows(lap_.turn(3) - 150, lap_.turn(3) + 250)
    section.add(
        PASS if limit[rows].min() >= AI_TOP_SPEED * 0.85 else WARN,
        "AI Curva Grande corner limit",
        f"{limit[rows].min() * 3.6:.0f} km/h at s {lap_.s[rows[np.argmin(limit[rows])]]:.0f}",
        "below about 320 the AI lifts in a corner that is flat",
    )
    dips = []
    for start, end in lap_.track.get("straights", []):
        rows = lap_.rows(start + 100, end - 150)
        if len(rows) and limit[rows].min() < AI_TOP_SPEED * 0.98:
            dips.append(f"{start:.0f}-{end:.0f}: {limit[rows].min() * 3.6:.0f} km/h at s {lap_.s[rows[np.argmin(limit[rows])]]:.0f}")
    section.add(PASS if not dips else WARN, "AI corner limit on the straights", "; ".join(dips) or "top speed everywhere", "a dip means line or centreline curvature noise slows the AI on a straight")


def check(report, root, lap_, table):
    racing, racing_line = check_line(report, root, lap_, table, "racing-line.json", "3a. Racing line")
    ai, ai_line = check_line(report, root, lap_, table, "ai-line.json", "3b. AI line")
    if racing is not None:
        check_speed(report, lap_, table, racing)
    if ai_line is not None:
        check_engine(report, lap_, table, ai_line)
    if racing_line is not None and ai_line is not None:
        apart = np.linalg.norm(racing_line - ai_line, axis=1)
        report.sections[-1].add(INFO, "racing line against AI line", f"max {apart.max():.2f} m apart at s {lap_.s[np.argmax(apart)]:.0f}, mean {apart.mean():.2f} m")
