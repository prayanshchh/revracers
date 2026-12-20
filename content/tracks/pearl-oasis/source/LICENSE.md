# Source data licences

## osm.json

Map data © OpenStreetMap contributors, available under the Open Database
License (ODbL) 1.0: https://www.openstreetmap.org/copyright

Extracted through the Overpass API by `tools/track/oasis_fetch.py`: the
Grand Prix Circuit ways of relation 284538 (4818385, 881756729, 881756728),
the pit lane way 187123422, and the buildings, roads, barriers, land use, car
parks, leisure areas and trees in the box around the venue.

The derived track files (`track.json`, `pearl-oasis.xml`, `sd-frame.json`,
`circuit-map.json`, `racing-line.json`, `ai-line.json`, `venue.json` and
`trees.bin`) are available under the ODbL 1.0 as described in
[CREDITS.md](../../../../CREDITS.md). Rendered scenery retains the map
attribution.

## dem.png and dem.json

Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space
GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all
rights reserved. Resampled to 20 m cells in the game frame and lowered so the
main straight is height zero. `terrain.json` is derived from it.
