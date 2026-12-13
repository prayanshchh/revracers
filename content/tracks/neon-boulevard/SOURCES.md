# Neon Boulevard Circuit

The layout starts with [OpenStreetMap relation 16696508](https://www.openstreetmap.org/relation/16696508).
The street network, building outlines, water and attraction locations in
`source/osm.json` and `source/attractions.json` are © OpenStreetMap contributors,
[ODbL](https://www.openstreetmap.org/copyright). The ground heights in
`source/dem.png` come from USGS 3DEP, sampled on a four-metre grid.

## How the race route differs from the street map

Public roads fork at junctions and sometimes run on opposite sides of a
median. Race cars use a temporary course through those intersections.
`RACE_LINKS` in `tools/track/boulevard.py` replaces the relevant sections
between pairs of mapped nodes. The intermediate points are estimates in
local metres, east and north of the timing line.

The [FIA circuit map, page 2](https://www.fia.com/system/files/decision-document/2025_las_vegas_grand_prix_-_event_notes_-_circuit_map_v2_pit_lane_drawing_emergency_map_exits_quarantine_zone_and_red_zones.pdf#page=2)
gives the turn order and timing references. Sector one ends 90 m past
Turn 5, sector two ends 140 m past Turn 12, and the speed trap sits 140 m
before Turn 14. The generator measures those offsets from the rebuilt corners.
The sampled road and the simulator's fitted arcs have slightly different
lengths. The app uses `sd-frame.json` to align the rendered road with
the simulator.

## Pit lane and runoff

The [2025 FIA pit lane drawing](https://www.fia.com/system/files/decision-document/2025_las_vegas_grand_prix_-_event_notes_-_circuit_map_v2_pit_lane_drawing_emergency_map_exits_quarantine_zone_and_red_zones.pdf#page=3)
shows where the separated pit road ends and the exit line continues around Turn 1.
In the game, `exit` marks the end of the barrier taper and `rejoin` marks the
end of the guide through the corner. The eleven game teams share one stop per
pair of garage bays. This differs from the garage schedule in the FIA drawing.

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
node tools/sd-track.mjs "$track"
pnpm run build:engine
pnpm exec vitest run tests/track tests/engine/street-circuit.test.ts tests/engine/track-alignment.test.ts
```
