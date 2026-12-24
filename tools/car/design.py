import json
from pathlib import Path

TEAMS = Path("content/cars/teams.json")
HEAD = (0.09, 0.0, 0.71)
HEAD_RADIUS = 0.128
WHEEL_HALF = [
    (0.0, 0.098),
    (0.060, 0.098),
    (0.098, 0.085),
    (0.118, 0.060),
    (0.128, 0.036),
    (0.137, 0.018),
    (0.139, -0.030),
    (0.128, -0.070),
    (0.100, -0.094),
    (0.060, -0.104),
    (0.0, -0.106),
]
TEAM = {}


def teams():
    return json.loads(TEAMS.read_text())


def use(team_id):
    TEAM.clear()
    TEAM.update(next(t for t in teams() if t["id"] == team_id))
    return TEAM


def param(name, default):
    return TEAM.get("design", {}).get(name, default)


def linear(colour):
    srgb = [int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
