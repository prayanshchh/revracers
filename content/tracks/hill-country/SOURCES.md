# Austin Circuit

A circuit near Austin, Texas, generated from open data by the tools
in `tools/track`. Every visible object and the Speed Dreams physics track come
from the same sources, so they stay aligned.

## Sources

- Track surface, centreline, widths, guard rails, pit lane, timing line,
  grandstands, bleachers, buildings and land use: OpenStreetMap,
  © OpenStreetMap contributors, ODbL. Saved in `source/osm.json`; see
  `source/LICENSE.md`.
- Ground height: USGS 3D Elevation Program 1 m lidar DEM (public domain),
  saved as `source/dem.png`.
- Corner identification and sector lines: published circuit sector maps.
- Race lap length: published circuit guides.
- Aerial photography: USGS National Agriculture Imagery Program at 0.3 m
  (`source/aerial.jpg`, public domain) gives the paint and run-off bands,
  ground colour and tree positions. Its near-infrared band
  (`source/aerial-nir.png`, public domain) separates growing grass from bare
  ground, which together with the colour finds the gravel beds. USGS National
  Map imagery and 3DEP elevation (`source/region-*`, public domain) give the
  horizon.
- Road edges: the centreline is a smooth path that cuts the tightest corners, so
  half its width misses the real white lines there by up to 12 m.
  `source/road-edges.json` lists the real distance from the centreline to the
  outer side of the white line, left and right, for those corners, measured
  every 2 m from the same photographs as the kerbs (not in the repo), error
  about 0.2 m. `tools/track/track.py` blends it into the ordinary width over
  the first and last 14 m and writes it as `left` and `right` in `track.json`.
  `wallRight` at Turn 12 is the real barrier outside the corner, measured the
  same way to about 1.5 m and cut at 59 m, because the ground masks reach 60 m.
  `source/open-corners.json` is the real barrier inside Turn 1, 17 points from
  the same photographs, to about 0.5 m. It stands 36 m behind the point, so the
  ground from both legs of the corner meets in front of it.
- Kerb positions: `source/kerbs.json` lists where every kerb starts and ends,
  by side, in metres along the lap, measured to about 1 m from aerial
  photographs of the real circuit after its last kerb work (not in the repo).
  All are 1.0 m wide behind the white line, the middle value of 42 kerbs on
  those photographs (0.8 to 1.2 m, error 0.1 m). A kerb can carry its own
  `width` and, where it turns away from the road into a side road, an `away`
  list of distance and metres from the road edge. `tools/track/track.py` copies
  them into `track.json`, which the drawing, the physics track and the driving
  lines all read.
- Ground colour: USDA National Agriculture Imagery Program, Texas, flown
  21 August 2024 at 0.6 m (`source/aerial-2024.jpg` colour and
  `source/aerial-2024-nir.png` near infrared, public domain, served by the
  Microsoft Planetary Computer data API, fetched by `tools/track/fetch.py`).
  `tools/track/aerial.py` grades it into the October terrain albedo: dry grass
  becomes straw and olive by its vegetation index, leafy trees stay green and
  bare ground keeps its own colour.
- Run-off paint layout: `source/runoff.json` lists the paint designs measured
  from real race broadcasts and onboard laps of the 2024 to 2026 races at the
  real circuit (not in the repo): sponsor-coloured bands, areas, stripes, stars
  and REVRACERS wordmarks by track distance and side, plus the paint palette
  the shader uses. `tools/track/runoff.py` draws them into
  `textures/baked/apron_c.png` over the aerial paint classes. `sealed` in
  `track.json` lists the ground that is drawn as paving after that, so tyres
  throw no dust there and the asphalt behind a kerb ends where the paving
  ends, at most 3 m from the white line except at the corners in
  `source/road-edges.json`. The gravel beds stay as they were
  found.
- Trackside dressing: `dressing.json` lists sponsor banners by distance and
  side, gantries, added grandstands, cranes, spectator banks, distance
  boards, parked cars, tents, screens and where fences are left out;
  `structures.json` (written by `tools/track/track.py`) holds the suites
  and the front line of every grandstand footprint.
- Surface textures: Poly Haven, CC0 (`textures/source`, `TEXTURE-SOURCES.json`).
- Skies: Poly Haven, CC0 (`sky/`): Kloofendal 48d Partly Cloudy Pure Sky for the
  circuit's own time of day, and Qwantani Dawn, Mid Morning, Noon, Afternoon,
  Dusk 2 and Night Pure Sky for the other time-of-day settings.
- Clouds of every circuit: `content/scenery/sky/`, cut by
  `tools/track/clouds.py` from five Poly Haven CC0 "Pure Sky" photos: Sunflowers
  (Sergej Majboroda, Jarod Guest) for `cumulus-sky.webp`, Kloofendal 48d Partly
  Cloudy (Greg Zaal, Jarod Guest) for `scattered-sky.webp`, Kloofendal 38d
  Partly Cloudy (Greg Zaal, Jarod Guest) for `rows-sky.webp`, and Rocky Ridge
  (Greg Zaal, Jarod Guest) with Overcast Soil (Sergej Majboroda, Jarod Guest)
  for `layers-sky.webp`. Each file holds only how much cloud there is and how
  brightly it is lit, not the photo.
- Trees: `tools/scenery/grow.py` grows the Central Texas species of the
  Blackland Prairie around the circuit (plateau live oak, Ashe juniper, honey
  mesquite, cedar elm; the oak, elm, ash, shrub and palm are kept for other
  circuits) branch by branch and leaf by leaf; they are rendered to the
  pictures in `content/scenery/trees`, which every circuit shares. Where each
  tree stands and how tall it is comes from `source/canopy.png`
  (`tools/scenery/canopy.py`): USGS 3D Elevation Program 2017 lidar canopy
  heights (StratMap 50 cm, public domain) where the USDA NAIP 2024 aerial
  (0.6 m, public domain, Planetary Computer items
  tx_m_3009751_se/3009752_sw/3009759_ne/3009760_nw_14_060_20240821) still shows
  vegetation, and outside the lidar cells that are canopy in both the 2022 and
  2024 aerials. `source/scenery.json` holds the crown detection, growth since
  2017, species by height, the clearances from the track, pit lane, buildings,
  roads and stands, and plots kept clear for grandstands and the theme park.
- Car parks: `tools/scenery/lots.py` fills the OpenStreetMap parking areas
  (`circuit-map.json`) along their mapped parking aisles, or in rows where
  none are mapped, with race-day cars, pickups and school buses
  (`cars.bin`); the rules are in `source/scenery.json` under `lots`.
- Downtown skyline, water towers, high-voltage lines and large far buildings
  (warehouses, schools, industrial roofs): OpenStreetMap footprints, parts,
  heights and power lines, © OpenStreetMap contributors, ODbL, saved in
  `source/skyline.json` by `tools/track/skyline.py`, which writes
  `skyline.json`. The distant woodland edges 1.5-6.5 km out come from the
  regional USGS aerial (`source/region-aerial.jpg`), classified with
  thresholds fitted to the lidar canopy where the two overlap.
- Spectators: 17 adult and 3 child Microsoft Rocketbox avatars (MIT) reduced
  to light figures with 37 short animations, in `content/scenery/crowd`,
  shared by every circuit. Skin and shoes keep their picture; shirts, trousers
  and caps are left white in a mask so each spectator gets team or plain
  clothes.
- Advertising boards use twelve fictional brands (Northwind, Voltara, Aurenne,
  Kestrel, Marlowe Outfitters, Torqua, Cordave Rail, Verdale, Albaren Air,
  Nimbara Cloud, Maison Luce, Halden) set in Anton, Oswald, Playfair Display,
  Montserrat, Cinzel and Barlow Condensed (SIL Open Font License); no real
  sponsor artwork is used.
- `textures/boards/boards.webp` is the trackside board atlas drawn by
  `tools/track/realboards.py` (`uv run --project tools/track python
tools/track/realboards.py build/hill-country/fonts
content/tracks/hill-country/textures/boards`): one row per board style seen
  at the real circuit, each copying only colour, layout and lettering style and
  reading REVRACERS. Fonts: the ones above plus Nunito, Great Vibes, Pacifico
  and Archivo Black (SIL Open Font License), fetched by `fetch.py`; emblems
  are drawn shapes.

## Pipeline

1. `uv run --project tools/track python tools/track/fetch.py` downloads the OSM
   extract and DEM.
2. `uv run --project tools/track python tools/track/track.py` writes `track.json`
   (centreline, width, camber, walls, kerbs, pit lane, grid),
   `crowd.bin`, the road-space paint masks and ground colour in
   `textures/baked`, and the build files for the ground surface, horizon and
   venue layout.
3. `node tools/sd-track.mjs` writes the Speed Dreams track `hill-country.xml`.
   `uv run --project tools/track python tools/track/ai_line.py content/tracks/hill-country --trim`
   takes the AI's room at the sharp points down to `laneClosing` and leaves its
   line alone. Without `--trim` it draws a new line, which `ai-calibration.json`
   does not fit.
   `uv run --project tools/track python tools/track/player_line.py` then writes
   `player-line.json`, the line and target speeds shown to the player, from
   `ai-line.json` and `racing-line.json`. Its cornering limits come from laps
   driven in the engine, so check them again when the car's grip changes.
4. `uv run --project tools/track python tools/track/textures.py` builds derived
   textures.
5. `blender -b --factory-startup -P tools/track/road.py -- content/tracks/hill-country build/hill-country`
   builds `road.glb`: road, paint, kerbs, ground, terrain, horizon, pit lane,
   walls, fences, boards, grandstands, pit building, buildings, observation
   tower, start gantry, tents, cranes, masts and screens.
6. `tools/track/sky.py` crops a sky and bakes its environment.
   `tools/track/clouds.py` cuts the shared cloud pictures:
   `puffs <out.webp> <photo.hdr> 6144 1024 <share> <kind>`, where `share` is
   how many of the clouds stay: Kloofendal 48d with `1 solid` (big bright clouds
   with grey middles), Sunflowers with `0.5 glowing` (hazy round the sun) and
   Kloofendal 38d with `1 fine`; and
   `layers <out.webp> <rocky_ridge.hdr> <overcast_soil.hdr> 4096 768`.
7. `blender -b --factory-startup -P tools/track/scan.py -- content/tracks/hill-country build/hill-country`
   checks the whole lap for trackside and ground problems.
8. `uv run --project tools/track python tools/scenery/canopy.py content/tracks/hill-country <naip 2024 dir> <lidar dsm.npz>`
   rebuilds `source/canopy.png` (only when the canopy sources change), then
   `uv run --project tools/track python tools/scenery/trees.py content/tracks/hill-country build/hill-country`
   writes `trees.bin`: position, height, kind and shadow flag of every tree,
   from `source/scenery.json`, the aerial photograph and the venue layout.

`uv run --project tools/track python tools/scenery/lots.py content/tracks/hill-country build/hill-country`
writes `cars.bin`.

`uv run --project tools/track python tools/track/skyline.py content/tracks/hill-country build/hill-country [--fetch]`
writes `skyline.json` from `source/skyline.json` (`--fetch` refreshes it from OpenStreetMap).

The tree pictures are shared by all circuits and only need rebuilding when a
tree changes: `uv run --project tools/track python tools/scenery/grow.py <dir>`
grows the trees (name them to grow only some),
`blender -b --factory-startup -P tools/scenery/impostor.py -- <dir>/<tree>.npz <bake dir>/<tree> 512`
renders one from twelve directions at two heights, with its colour and the
sunlight it receives from three sides, and
`uv run --project tools/track python tools/scenery/pack.py <bake dir> content/scenery/trees`
packs the renders and writes `trees.json` (name species to repack only those).

The spectators are shared too.
`blender -b --factory-startup -P tools/scenery/fans/extract.py -- <rocketbox dir> <work dir>`
reads the avatars and animations of a Rocketbox download, and
`uv run --project tools/track python tools/scenery/fans/pack.py <work dir> <rocketbox dir> node apps/client content/scenery/crowd`
fits the clips to one skeleton, reduces each figure to three levels of detail
and writes `fans.bin`, `fans.webp` and `fans-mask.webp`.
`uv run --project tools/track python tools/scenery/fans/cloth.py content/scenery/crowd/cloth.bin` simulates the
swinging flags and writes `cloth.bin`.

## Accuracy

Walls and physics barriers follow OpenStreetMap guard rails out to 110 m from
the road, with synthetic walls elsewhere. Kerbs come from the aerial photo,
where they show as a 5 m red and white cycle. Gravel beds are pale, unpainted
ground with no growing grass in the near-infrared band, between the road edge
and the walls; Speed Dreams drives them as a separate gravel surface. Ground
within the
drivable area follows the road's camber plane, which is what Speed Dreams
simulates; beyond it the lidar terrain is blended in smoothly. Building
heights come from OSM tags where present. The observation tower position
comes from OpenStreetMap; its form is an approximation. Grandstand seating,
roofs and the pit building facade are generated, not surveyed.

## Landmarks

`landmarks.glb` and `landmarks.json` are generated by `tools/track/landmarks.py` (Blender) from OpenStreetMap
footprints in `source/osm.json`, the road.glb terrain and measured heights from the USGS 3DEP 2017 lidar
(public domain) and public 2025-2026 race footage used only as measurement reference. Every texture in it is
synthesised by `tools/track/landmark_textures.py`; no photo or third-party image is embedded. Lettering uses
the OFL fonts listed above (Montserrat, Barlow Condensed, Playfair Display). Building and ride names are
generic or fictional.

The [main grandstand](https://www.mirorivera.com/cota-grandstand) and
[observation tower](https://www.mirorivera.com/observation-tower) by Miró Rivera
Architects informed the canopy, trusses, tower and observation deck.
`tools/track/landmark_frontages.py` adds walls, entrances, lettering, railings and
sunshades to the mapped buildings. The stage graphics, suite signs and hospitality
interiors are original to the game. The [FIA Austin pit lane drawing, page 3](https://www.fia.com/system/files/decision-document/2025_united_states_grand_prix_-_event_notes_-_circuit_map_pit_lane_drawing_emergency_exits_map_quarantine_zone_map_red_zones_map.pdf#page=3)
and the aerial photography above were used to check the exit. The uphill white
line comes from `edge_lines` in `tools/track/road.py`. A second taper there would
cross that line as the road widens for Turn 1.

## Painted runoff

The [2025 United States Grand Prix photographs](https://www.mercedesamgf1.com/news/in-pictures-the-best-images-from-austin-2025)
and venue aerials informed the colours and locations of the sponsor areas.
The game uses its own sponsors. Their positions in `source/runoff.json` are
estimates. On a tight bend, the outer runoff travels farther than the same
section of the centreline. `alongScale` shortens a design along the lap to
compensate. When changing lettering, regenerate the texture atlas with
`tools/track/textures.py` and the lettering mesh with `tools/track/road.py`.
Rebuild the apron masks with `tools/track/track.py` for changes to bands or stars.

## Pit crew

- Character models, hair and animations in `source/crew/` are the Standard versions of [Universal Base Characters](https://quaternius.itch.io/universal-base-characters) and [Universal Animation Library](https://quaternius.itch.io/universal-animation-library) by Quaternius, CC0 1.0. The licence files are alongside them.
- The body and face are Male_Adult_10 from the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), MIT.
- `blender -b --python-exit-code 1 --factory-startup -P tools/track/crew.py --` builds `crew.glb`: it drapes the overalls over the body as cloth, adds the gloves, boots, belt, radio and helmet, and bakes their folds and wear.
- `tools/track/textures.py` paints one `content/cars/<team>/crew.webp` for each team. Every logo on it is a made-up brand.
