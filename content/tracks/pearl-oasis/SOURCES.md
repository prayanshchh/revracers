# Pearl Oasis Circuit

A floodlit desert circuit near Sakhir, Bahrain, generated from open data by the
tools in `tools/track`. The lap, the walls, the pit lane and the buildings
around the track come from the same sources, so the scenery and the Speed
Dreams physics track stay aligned. A circuit-time race starts at 20:00 local
time under floodlights.

## Sources

- Lap, pit lane, barriers, stand outlines, buildings, roads, car parks,
  gardens and tree rows: OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0.
  The lap follows the
  [circuit relation](https://www.openstreetmap.org/relation/284538) and the
  [pit lane way](https://www.openstreetmap.org/way/187123422). Saved in
  `source/osm.json` by `tools/track/oasis_fetch.py`; see
  [source/LICENSE.md](source/LICENSE.md).
- Lap length and corner numbers: published circuit maps. The generator scales
  the smoothed loop to the 5,412 m lap, applies the same scale to the whole
  site and samples the centreline every two metres.
- Track edges, kerb spans and run-off surfaces: measured on aerial imagery
  (Esri World Imagery, used as a reference only and not included). The
  measurements are saved in `source/survey.json`, one row every two metres
  along the first survey centreline, and `source/runoff.json`, the paved, turf
  and sand outlines. The generator moves the centreline onto the middle of the
  measured edges and keeps the lap at 5,412 m.
- Lap distance zero is the painted timing line. The pole line is 246 m beyond
  it, the start lights 276 m and the first apex 743 m. The two sector lines and
  the speed trap sit where public timing data places them.
- Walls follow the mapped barrier lines out to the far side of each run-off.
  Every run-off is sealed, so the circuit has no gravel. The driving surface
  is flat.

## Scenery

The client builds the tower, the tensile stand roofs, the pit building
galleries and the fan village from geometry. The red, white, blue and gold
run-off designs are original game artwork. Run-off panels and trackside boards
use the game's fictional brands. The distant city skyline, its turbine towers
and the hills are artistic scenery, brought closer than in reality so they
stay inside the game's view distance.

## Rebuilding the circuit

Run from the repository root. The checked-in map extract is enough for an
offline rebuild once the tool dependencies are installed. The fetch script
only queries Overpass if the extract is missing.

```sh
uv run --project tools/track python tools/track/oasis_fetch.py
uv run --project tools/track python tools/track/oasis.py
uv run --project tools/track python tools/track/oasis_map.py
uv run --project tools/track python tools/track/oasis_aprons.py
node tools/sd-track.mjs content/tracks/pearl-oasis
uv run --project tools/track python tools/track/racing_line.py content/tracks/pearl-oasis
uv run --project tools/track python tools/track/ai_line.py content/tracks/pearl-oasis
pnpm run build:engine
```

The map step writes the circuit map, the venue plan and the vegetation. The
apron step packs two half-laps side by side in each texture. In RGB order,
`apron_a.png` records red paint, white paint and sealed pavement, and
`apron_b.png` records blue paint, gravel and gold paint. The shader in
`oasis-surface-materials.ts` reads a 120 m reach on each side and two rows per
metre.

The shared board artwork comes from `wraps` in `boulevard_textures.py`. Keep
its row order in sync with `trackside-plan.ts`. The menu previews are in-game
captures at six times of day under six sky conditions, with a thumbnail for
each combination and one separate overview.
