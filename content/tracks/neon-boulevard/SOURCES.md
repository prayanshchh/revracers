# Las Vegas Circuit

The layout starts with [OpenStreetMap relation 16696508](https://www.openstreetmap.org/relation/16696508).
The street network, building outlines, water and attraction locations in
`source/osm.json` and `source/attractions.json` are © OpenStreetMap contributors,
[ODbL](https://www.openstreetmap.org/copyright). The ground heights in
`source/dem.png` come from USGS 3DEP, sampled on a four-metre grid.

## How the race route differs from the street map

Public roads fork at junctions and sometimes run on opposite sides of a
median. Race cars use a temporary course through those intersections.
`source/survey.json` holds the measured edges of the race road from the exit of
Turn 4 to the pit entry, as pairs of points on the left and right in the same
local metres as the street map. They were read from public-domain NAIP aerial
imagery of May 2024 together with race laps and onboard video. The error is
about 1 m across the road. The left barrier between Turns 9 and 12, on the
Boulevard and after Turn 16 was corrected in December 2026 by up to 3.6 m with
2026 onboard video. `tools/track/boulevard_survey.py` joins this road to
the street map between 760 and 820 m and again just before the pit entry.

On the rest of the lap `RACE_LINKS` in `tools/track/boulevard.py` replaces the
sections between pairs of mapped nodes. Those intermediate points are estimates
in local metres, east and north of the timing line.

The [FIA circuit map, page 2](https://www.fia.com/system/files/decision-document/2025_las_vegas_grand_prix_-_event_notes_-_circuit_map_v2_pit_lane_drawing_emergency_map_exits_quarantine_zone_and_red_zones.pdf#page=2)
gives the turn order and timing references. Sector one ends 90 m past
Turn 5, sector two ends 140 m past Turn 12, and the speed trap sits 140 m
before Turn 14. The generator measures those offsets from the rebuilt corners.
The sampled road and the simulator's fitted arcs have slightly different
lengths. The app uses `sd-frame.json` to align the rendered road with
the simulator.

## Kerbs

`KERBS` in `tools/track/boulevard.py` lists every kerb by side, start and end in metres
along the lap. Turns 1 to 4 were measured on aerial imagery with an error of 0.5 to 1.5 m.
The others were read from 2026 onboard video against the surveyed road, with an error of
1.5 to 3 m. The kerb of the long bend before Turn 7 is 0.7 m wide and stands inside the road
at the foot of the wall. Turn 16 and the last corner have none. `OPENINGS` lists where the
barriers leave the road edge, as metres beyond the surveyed edge.

`OUTER_LINES` is the right white line where it swings out into the junctions at Turns 12
and 14, as metres from the middle of the road. It and the open ground inside Turn 14 in
`source/open-corners.json` were read from 2026 onboard video laid flat on the map, with an
error of 1 to 2 m next to the road and up to 4 m at the far side of the junctions. The far
walls inside Turn 14 and at the end of both escape roads are estimates.

## Pit lane and runoff

The [2025 FIA pit lane drawing](https://www.fia.com/system/files/decision-document/2025_las_vegas_grand_prix_-_event_notes_-_circuit_map_v2_pit_lane_drawing_emergency_map_exits_quarantine_zone_and_red_zones.pdf#page=3)
gives the pit limit lines, the garage order and the exit road around Turn 1.
The left barrier from 5714 m to the pit entry comes from 2026 onboard video, with an error of
about 1 m. Widths and stations come from aerial imagery of the rebuilt lane (September 2025) and from
broadcast pictures; the imagery is not in the repo. Measured across the road from the centre
line, the pit wall stands on the track edge at 6.5 m, the platform behind it is 2.3 m deep,
the fast lane runs from 9.6 to 13.6 m, the lettered band is 1.3 m wide and the garages start
at 24 m. The error is about 0.4 m across the road and 1.5 m along it.

`tools/track/boulevard.py` keeps these numbers as tables: `PIT_LANE_PATH` is the path cars
drive, `PIT_LINES` the painted lines, `PIT_GORES` the chevrons at the exit, `PIT_LIMITS` the
speed limit lines and `PIT_OUTER_WALL` the outer barrier. In the game, `exit` marks the end
of the exit road beside the track and `rejoin` the end of its line after Turn 1. The wall is
one straight strip at 7.1 m because the simulator needs 0.5 m between the road and a wall.
The barriers around the entry pocket and the curved end of the exit barrier are painted lines
in the game. The eleven game teams share one stop per pair of garage bays. This differs from
the garage schedule in the FIA drawing.

The centre of the simulator road shifts toward the pit wall on this curve.
As a result, equal distances along the rendered road and the simulator road
can put the car in different places. `tools/sd-track.mjs` records cumulative
arc lengths at half-bay intervals. Odd entries in `garageDistances` are car
positions and even entries are bay boundaries, including the shared stops.

The indigo field, stars and lettering outside Turn 1 take their cues from the
[2025 race start](https://www.formula1.com/en/latest/article/race-start-watch-the-start-of-the-las-vegas-grand-prix-as-verstappen-seizes.6XuAKNKPwLlx7cpI7hgtr8).
The pit building welcome sign and sponsor panels are original designs.
`pit-marks.ts` fits each graphic to the gap between the kerb and the barrier.
`pit-feed.ts` supplies player speed, gear, throttle and brake values.
The other screens use illustrated timing and engineering data.

## Scenery

`tools/track/boulevard_city.py` uses mapped footprints and heights where
available. It estimates missing heights and fills some gaps with storefronts.
Hotel signs, sponsor graphics, window lighting and the fountain choreography
are original game artwork. Temporary race structures and lighting positions
are approximations.

## Hotels and digital displays

`tools/track/boulevard_hotels.py` groups mapped wings by property so the
game can give each hotel a consistent roof, facade and sign. The restaurant
deck, bell tower, lake lanterns, dormers, neon fans, forecourt displays and
distant window lights are hand-modelled approximations. The building count
includes individual wings and low-rise structures.

`night-show.mp4` is a silent 16-second loop with original motion graphics
and race footage from the game's own `apps/client/public/intro/trailer.mp4`.
One decoder supplies the 1080-pixel square on the left to the globe and
the eight 420 × 270 tiles on the right to the Strip screens. The screen
shader keeps the original animated fallback for browsers that block playback.

To regenerate the reel, install FFmpeg with libx264 and place the fonts
from `tools/track/fetch.py` in `build/hill-country/fonts`. Run
`uv run --project tools/track python tools/track/boulevard_show.py`.

## Rebuilding

From the repository root, regenerate the road first. Then rebuild the city,
map, driving lines and simulator files from the same version of `track.json`.

```sh
track=content/tracks/neon-boulevard
uv run --project tools/track python tools/track/boulevard.py "$track"
uv run --project tools/track python tools/track/boulevard_city.py "$track"
uv run --project tools/track python tools/track/racing_line.py "$track"
uv run --project tools/track python tools/track/ai_line.py "$track"
uv run --project tools/track python tools/track/player_line.py "$track"
node tools/sd-track.mjs "$track"
pnpm run build:engine
pnpm exec vitest run tests/track tests/engine/street-circuit.test.ts tests/engine/track-alignment.test.ts
```
