# Dune Bay Circuit

A floodlit desert circuit generated from open data by the tools in
`tools/track`. The lap, the walls, the pit lane and the buildings around the
track all come from the same sources, so the scenery and the Speed Dreams
physics track stay aligned.

## Sources

- Lap, pit lane, start line, barriers, buildings, car parks, roads, gardens and
  tree rows: OpenStreetMap, © OpenStreetMap contributors, ODbL. Saved in
  `source/osm.json` by `tools/track/dunebay_fetch.py`; see
  `source/LICENSE.md`.
- Track edges (`source/survey.json`), kerb, gravel and sealed run-off spans
  (`source/surface.json`) and the run-off paint masks
  (`textures/apron_a.png`, `textures/apron_b.png`): measured from aerial
  imagery. The imagery itself is not in the repo; only the measured lines
  and class masks are.
- Run-off paint colours: measured frame by frame from reference onboard
  footage that is not in the repo.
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

## Pipeline

1. `python3 tools/track/dunebay_fetch.py` writes `source/osm.json`.
2. `python3 tools/track/dunebay.py` builds `track.json` from the survey, OSM
   barriers and the pit lane.
3. `node tools/sd-track.mjs content/tracks/dune-bay` writes `dune-bay.xml`,
   `sd-frame.json` and `circuit-map.json`.
4. `python3 tools/track/dunebay_map.py` writes `venue.json` (stands, paddock,
   buildings, landmarks, service areas) and `python3
tools/track/dunebay_flora.py` writes `trees.bin`.
5. The client builds every visible object at load time from these files
   (`apps/client/src/game/desert-*.ts`), so there is no baked mesh.
