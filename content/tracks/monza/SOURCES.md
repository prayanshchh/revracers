# Monza Circuit

A fast parkland circuit in the royal park of Monza, Italy, generated from open
data by the tools in `tools/track`. The lap, the walls, the pit lane, the
buildings and the woodland come from the same sources, so the scenery and the
Speed Dreams physics track stay aligned. The lap is 5,793 m, clockwise, with
11 corners. A circuit-time race starts at 15:00 local time in summer.

## Sources

- Lap, pit lane, barriers, stand outlines, buildings, roads, the old banked
  oval, woods and single trees: OpenStreetMap, © OpenStreetMap contributors,
  ODbL 1.0. The lap follows the ways of the
  [circuit relation](https://www.openstreetmap.org/relation/284565) and the
  [pit lane way](https://www.openstreetmap.org/way/38168747). Saved in
  `source/osm.json` by `tools/track/monza_fetch.py`; see
  [source/LICENSE.md](source/LICENSE.md).
- Lap length, corner numbers, sector lines, speed trap and the four Straight
  Mode zones: the figures published by the circuit
  (<https://www.monzanet.it/en/circuit/>) and on the circuit map in the FIA's
  2026 Italian Grand Prix competition notes, version 2, page 2
  (<https://www.fia.com/system/files/decision-document/2026_italian_grand_prix_-_competition_notes_-_circuit_map_pit_lane_drawing_emergency_exits_map_and_red_zone.pdf>).
  Only the numbers are used; neither document nor any map artwork is in the
  repo. The generator projects the map data onto a local plane in metres
  around 45.6215° N, 9.2895° E, smooths the loop and scales it and the whole
  site by one factor, so the lap is 5,793 m, and samples the centreline every
  two metres.
- Lap distance zero is the control line. The starting line is about 309 m
  beyond it, the sector lines are at 1,909 m and 3,732 m, and the speed trap
  is 190 m before the first corner.
- Track edges, kerb spans, barrier lines and run-off surfaces: measured by
  `tools/track/monza_survey.py` on two aerial sources used as references only
  and not included: Esri World Imagery and the Regione Lombardia 2021
  orthophoto. The measurements are saved in `source/survey.json`, one row
  every two metres along the first map-fitted centreline, and
  `source/runoff.json`, the paved and gravel outlines. The generator moves the
  centreline onto the middle of the measured edges and keeps the lap at
  5,793 m. The file's own notes describe how the two sources were registered.
- Pit lane cross-section, painted lines and pit wall platform: measured on Esri
  World Imagery of July 2025 and on two stills of the 2026 race broadcast, used
  as references only and not included. The numbers are constants in
  `tools/track/monza_pit.py`.
- Height along the lap and land around the circuit: Regione Lombardia, DTM
  5X5 - Modello digitale del terreno (ed. 2015), CC BY 4.0, read by
  `tools/track/monza_elevation.py`. `source/elevation.json` holds the road
  height every two metres; the lap rises and falls 13.4 m, including the dip
  under the old banking at Serraglio, and its lowest point is height zero.
  `source/dem.png` holds the bare-earth model on 10 m cells in the game
  frame, in centimetres, and `source/dem.json` its origin and units. It is a
  height raster, not a picture.

## Scenery

The client builds the pit building, the stands, the old banking, the bridges
and the park from geometry. The grass banks of the Serraglio cutting follow
`cutting.json`: their height above the road every few dozen metres was read
from the terrain model named above. The hollow for the marshal post after the
bridge is placed by eye. `monza_trees.py` stands the trees on the same banks. The venue plan, the circuit map and the woodland
(oak, elm, ash and shrubs) are generated from `track.json`, the measured
run-off outlines and the map extract alone. Trackside boards use the game's fictional brands, Italian
colours and the circuit's place name. No third-party artwork, imagery or game
asset is included.

## Rebuilding the circuit

Run from the repository root. The checked-in files in `source/` are enough
for an offline rebuild from the generator step on. The fetch script does
nothing when `source/osm.json` exists. The elevation and survey steps are only
needed to measure again: each keeps what it downloads in a cache directory
(`MONZA_ELEVATION_CACHE` and `MONZA_SURVEY_CACHE`, or the second argument) and
works offline once the cache is filled. With the same cache they rewrite the
checked-in files byte for byte.

```sh
uv run --project tools/track python tools/track/monza_fetch.py
uv run --project tools/track python tools/track/monza_elevation.py content/tracks/monza
uv run --project tools/track python tools/track/monza_survey.py content/tracks/monza
uv run --project tools/track python tools/track/monza.py
uv run --project tools/track python tools/track/monza_venue.py
uv run --project tools/track python tools/track/monza_map.py
uv run --project tools/track python tools/track/monza_trees.py
node tools/sd-track.mjs content/tracks/monza
uv run --project tools/track python tools/track/racing_line.py content/tracks/monza
uv run --project tools/track python tools/track/ai_line.py content/tracks/monza
uv run --project tools/track python tools/track/player_line.py content/tracks/monza
pnpm run build:engine
```

The elevation and survey steps both start from the map-fitted lap, not from
`track.json`, so they do not depend on the generator's output.
`tools/track/monza_check.py` checks the result: lap length, closure, corner
radii, the height profile, walls, run-off spans, the pit lane and both lines.
The menu previews are in-game captures.
