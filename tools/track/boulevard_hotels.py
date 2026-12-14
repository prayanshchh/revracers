"""Match resort wings to the local OSM extract independently of their order or centroid."""

# IDs refer to individual ways and relation outlines. The middle column indexes
# the fictional lettering atlas in street-marquee.ts. Adjacent podiums may use
# a different facade, but belong to the same property as the room towers.
PROPERTIES = (
    # Sands Avenue and the north Strip
    ("palazzo", 0, (30424125, 180584269)),
    ("lagoon", 21, (30618090, 7770314, 33996627, 543728945, 209373381)),
    ("campanile", None, (43875964,)),
    ("nocturne", 1, (205501268, 111413431, 111322055)),
    ("encore", 22, (27910891,)),
    ("gold", 2, (111380664, 111380666)),
    ("island", 4, (27727145, 33959894)),
    ("mirage", 5, (27727143, 33957359)),
    ("canal", 21, (111322067, 181282568)),
    ("carnival", 6, (111367828, 128632721, 128622185, 128632722)),
    ("link", 3, (115773426, 115771295, 402543936, 402543935)),
    # Flamingo Road crossroads
    ("plume", 7, (115766957, 115766962, 116761428, 116761035, 116761280, 310585854)),
    (
        "forum",
        12,
        (34068416, 115672893, 134944648, 134949102, 134949101, 134949098, 134949402, 126267789, 1176928048),
    ),
    ("club", 23, (61239326,)),
    ("horseshoe", 8, (116867081, 27897922)),
    ("versailles", 9, (27897921,)),
    # Lake, Paris and Harmon Avenue
    ("chateau", 9, (27831697, 33974140, 114722037, 114697072, 114697073)),
    ("lake", 13, (25723909, 1599958, 114716301, 114714407, 114714409, 114714410, 114714411, 114714412)),
    ("cupola", None, (114703388,)),
    ("studio", 10, (134921379, 134921373, 134921371, 1606512, 115670770, 1255028419)),
    ("skyline", 11, (5342155,)),
    ("terraces", 14, (134795273, 27897905, 472669744, 1212809711, 374989480)),
    ("aria", 15, (134930088, 134930089, 134930090, 134930091, 134930092, 52175576)),
    ("crystal", 16, (52134835, 52134834, 52134608)),
    ("signature", 17, (95223224, 95223232, 95223231)),
    # The multi-part silhouettes beyond the Harmon turn.
    ("crystal", None, (115661791, 115661797, 115661799, 115661802)),
    ("island", None, (115661792, 115661795, 115661800)),
    ("forum", None, (115661796, 115661798, 115661801, 115661805, 115661807)),
    ("aria", None, (495695274, 134677416, 134677429, 543641002, 134068318)),
    ("suites", None, (1281885797, 27998220, 1459325605)),
    ("emerald", 18, (358923855,)),
    ("suites", 19, (27897904, 699020451, 699020450, 543423254, 543423252, 27897911, 1226448921, 238675785)),
)
PROPERTY_OF = {way: (style, name) for style, name, ways in PROPERTIES for way in ways}

# The Horseshoe outline spans the entire casino. Its 26-storey north tower
# is mapped separately. The other two parts have modelled crowns above them.
SHAFT_HEIGHT = {116867081: 18.0, 43875964: 62.0, 114703388: 124.0}
