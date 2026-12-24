# Source data licences

## osm.json

Map data © OpenStreetMap contributors, available under the Open Database
License (ODbL) 1.0: https://www.openstreetmap.org/copyright

Extracted from the OpenStreetMap API map call by
`tools/track/monza_fetch.py` for the box 9.269, 45.611 to 9.301, 45.639: the
ways of circuit relation 284565, including the pit lane way 38168747, the
finish line node 1828499259, and the buildings, roads, barriers, land use,
woods, leisure areas, waterways and trees between 9.2745, 45.6095 and 9.3015,
45.6375. Coordinates are rounded to seven decimals and only the tags the
tools read are kept.

The derived track files (`track.json`, `monza.xml`, `sd-frame.json`,
`circuit-map.json`, `racing-line.json`, `ai-line.json`, `venue.json` and
`trees.bin`) are available under the ODbL 1.0 as described in
[CREDITS.md](../../../../CREDITS.md). Rendered scenery retains the map
attribution.

## elevation.json, dem.png and dem.json

Regione Lombardia, DTM 5X5 - Modello digitale del terreno (ed. 2015),
available under the Creative Commons Attribution 4.0 licence (CC BY 4.0):
https://creativecommons.org/licenses/by/4.0/legalcode.it

Read from the region's image service by `tools/track/monza_elevation.py`.
Changes made: `elevation.json` is the model sampled along the lap, smoothed
and lowered so the lowest point of the lap is height zero; `dem.png` is the
model resampled to 10 m cells in the game frame and lowered by the same
amount, with `dem.json` giving its origin and units. Both are height data;
neither is an image of the site.

## survey.json and runoff.json

Track edge lines, kerb spans, barrier distances and run-off outlines measured
by `tools/track/monza_survey.py` on aerial imagery (Source: Esri, Vantor,
Earthstar Geographics, and the GIS User Community) and on the Regione
Lombardia 2021 orthophoto (AGEA). Only the measured coordinates are stored;
no imagery is redistributed.

## Published figures

The lap length, corner numbers, sector lines, speed trap and Straight Mode
zones follow the figures published by the circuit and on the circuit map in
the FIA's 2026 Italian Grand Prix competition notes (version 2, page 2). Only
those facts are used; neither document is in the repo.
