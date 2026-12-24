# Qatar Circuit

A floodlit desert circuit generated from open data by the tools in
`tools/track`. The lap, the walls, the pit lane and the buildings around the
track all come from the same sources, so the scenery and the Speed Dreams
physics track stay aligned.

## Sources

- Lap, start line, barriers, buildings, car parks, roads, gardens and
  tree rows: OpenStreetMap, © OpenStreetMap contributors, ODbL. Saved in
  `source/osm.json` by `tools/track/dunebay_fetch.py`; see
  `source/LICENSE.md`.
- Track edges (`source/survey.json`), kerb, gravel and sealed run-off spans
  (`source/surface.json`) and the ground classes
  (`source/ground_a.png`, `source/ground_b.png`): measured from aerial
  imagery. The imagery itself is not in the repo; only the measured lines
  and class masks are.
- Run-off paint (`source/paint.json`) and its colours: shapes, patterns and
  lettering places measured in track metres from 2026 race and onboard footage
  that is not in the repo.
- Distance boards (`markers` in `venue.json`) and the corner-exit kerbs with a
  white band and a thin teal line (`lined` in `kerb-ends.ts`): read from the same
  onboard lap. The 100 m boards are blue and the others white. Their positions
  are within about 10 m.
- Barrier board colours by section, the stretches of bare steel rail
  (`"bare"` in `boards`), the tall fences (`fences`), the small foam boards at
  the corners (`apexBoards`), the palms behind the wall (`palmRows`), the
  yellow line across the road (`crossLines`) and the overhead signs
  (`gantries`), all in `venue.json`: read from the same footage. All lettering
  is our own.
- Pit lane: the entry and exit lines, the speed limit lines, the platform behind the
  pit wall and the painted fast lane, measured from the same aerial imagery and
  checked against the [2025 FIA pit lane maps](https://www.fia.com/system/files/decision-document/2025_lusail_event_-_f2_lusail_pit_lane_maps_2025.pdf).
  The dotted lines at the entry, the plum fields on both sides of it, the drain
  beside the platform and the banners on it follow race pictures that are not in
  the repo.
  The tables are in `tools/track/dunebay.py` (`PIT_LANE_PATH`, `PIT_LINES`,
  `PIT_DASHES`, `PIT_LIMITS`, `PIT_DRAIN`, `PIT_MOUTH`, `PIT_OUTER_WALL`). Measured from the centre line: wall 9.9 m,
  platform 2.4 m deep, fast lane 12.9 to 17.1 m, garages from 24 m. The error is
  about 0.4 m across the road and 1.5 m along it.
- The masks hold no ground under the kerbs, because the imagery cannot show it.
  `uv run --project tools/track python tools/track/kerb_ground.py
content/tracks/dune-bay` carries the ground behind each kerb to the white
  line. Run it after replacing a mask. Running it again changes nothing.
- Kerbs: ends, widths and blocks read from aerial photos of 2024 and 2025, which
  agree on the first and last block to about 0.3 m and on the tips to about 1 m,
  and checked against 2026 onboard footage that is not in the repo. Inside kerbs
  are 1.0 m wide and ribbed, exit kerbs 1.65 m wide and smooth, blocks 2.43 m
  long. The ends, ribs and coloured lines per kerb are in
  `apps/client/src/game/kerb-ends.ts`, keyed by the rounded lap distance of the
  kerb end.
- Corner numbers and sector lines: published circuit maps.

## Venue architecture

[Tilke’s Lusail International Circuit project](https://tilke.de/projects/lusail-race-track-qatar/)
informed the stepped pit building and hospitality areas. The client builds the
terraces, pit control room, stairs and grandstand supports from `venue.json` in
`desert-architecture.ts`. The four joined paddock outlines each have four
villa fronts. `desert-frontages.ts` locates these by their position and direction
relative to the start straight. The Turn 1 club uses a modelled steel lattice
and perforated panels in `desert-landmarks.ts`. Decorative finishes, dimensions
of individual openings and lighting are estimates. The game draws the signs
and circuit outline locally.

The photographs and description of [Lusail Sports Arena by Maffeis Engineering](https://www.maffeis.it/index.php/portfolio-items/lusail-sports-arena/)
informed the triangular cladding, glazed entrances and lighting along the panel
joints. The pink light sequence is original. The distant buildings in
`desert-horizon.ts` are a compressed interpretation of the Lusail waterfront,
including the [curved Katara towers](https://www.schueco.com/de-en/architects/references/lusail-katara-hotel-4077).
Their shapes and spacing are artistic estimates.

## Ground

Run `python3 tools/track/dunebay_sand.py` to rebuild `textures/sand.png`.
The four channels store mineral colour variation, ripple height, stone detail
and compaction. The client samples those layers at different scales in metres.
The separate survey masks still control the limits of gravel, paint and asphalt.

Run `python3 tools/track/dunebay_paint.py` to rebuild `textures/apron_a.png` and
`textures/apron_b.png` from the ground classes, `source/paint.json` and
`track.json`. `apron_a` holds paint, white lines, asphalt and the plain pads;
`apron_b` holds the woven pattern, gravel, the pattern's border and the deeper
tone away from the track. On bare tarmac the deeper tone marks the light strips
beside the kerbs; service roads stay dark. `apps/client/src/game/dune-paint.ts` gives each part of
the lap its colours.

## Pipeline

1. `python3 tools/track/dunebay_fetch.py` writes `source/osm.json`.
2. `python3 tools/track/dunebay.py` builds `track.json` from the survey, the OSM
   barriers and the pit lane tables.
3. `node tools/sd-track.mjs content/tracks/dune-bay` writes `dune-bay.xml`,
   `sd-frame.json` and `circuit-map.json`.
4. `python3 tools/track/dunebay_map.py` writes `venue.json` (stands, paddock,
   buildings, landmarks, service areas) and `python3
tools/track/dunebay_flora.py` writes `trees.bin`.
5. The client builds every visible object at load time from these files
   (`apps/client/src/game/desert-*.ts`), so there is no baked mesh.
