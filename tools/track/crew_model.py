from pathlib import Path

import bpy
from crew_bake import surfaces
from crew_gear import gear
from crew_panels import creased, padded, panelled, tag_of, tagged
from crew_skin import Borrowed, Skin, fresh, moved, normals, positions, store
from crew_suit import Tailor, finer, reduced

SUIT_QUADS = 3000
PAD_RISE = 0.009
SHELL_ROUGHNESS = 0.22


def sewn(draped, tailor):
    table = tailor.borrowed(draped.data, 5)
    tagged(draped, tailor.rest(draped.data, table))
    fine = finer(draped, 2)
    rest = tag_of(fine)
    outward = normals(fine.data)
    points = creased(positions(fine.data), rest, outward)
    store(fine.data, points + outward * (padded(rest) * PAD_RISE)[:, None])
    return fine


def together(objects, name):
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = name
    objects[0].data.name = name
    return objects[0]


def textured(name, wear, normal, roughness):
    made = bpy.data.materials.new(name)
    nodes, links = made.node_tree.nodes, made.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = roughness
    colour = nodes.new("ShaderNodeTexImage")
    colour.image = bpy.data.images.load(str(wear), check_existing=True)
    links.new(colour.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nodes.new("ShaderNodeTexImage")
    bump.image = bpy.data.images.load(str(normal), check_existing=True)
    bump.image.colorspace_settings.name = "Non-Color"
    bend = nodes.new("ShaderNodeNormalMap")
    links.new(bump.outputs["Color"], bend.inputs["Color"])
    links.new(bend.outputs["Normal"], bsdf.inputs["Normal"])
    return made


def dressed(arm, body, centre, cloth, folder, draped=None):
    skin = Skin(arm)
    tailor = Tailor(body, skin)
    draped = draped or tailor.drape(tailor.cut())
    low = reduced(draped, SUIT_QUADS)
    table = tailor.borrowed(low.data, 3)
    still = Borrowed(positions(body.data), tailor.faces, tailor.table)
    rest, table, design = panelled(low, tailor, table, still.tree)
    low.modifiers.clear()
    low.parent = None
    made = gear(tailor, body, centre, still)
    fine = [sewn(draped, tailor)]
    pieces = {"suit": (low, rest, table)}
    for name, (obj, spots, weights) in made.items():
        store(obj.data, moved(spots, weights, tailor.frames))
        if name == "boots":
            fine.append(obj)
            continue
        pieces[name] = (obj, spots, weights)
        if name != "cloth":
            fine.append(fresh(obj.data.copy(), f"fine {name}"))
    gloves = fresh(made["cloth"][0].data.copy(), "fine cloth")
    fine.append(gloves)
    store(low.data, design)
    bulge = padded(rest)
    store(low.data, design + normals(low.data) * (bulge * PAD_RISE)[:, None])
    rest = tailor.rest(low.data, table)
    pieces["suit"] = (low, rest, table)
    body.hide_render = True
    draped.hide_render = True
    sheet = together([fresh(piece[0].data.copy(), "sheet") for piece in pieces.values()], "sheet")
    for obj, _, _ in pieces.values():
        obj.hide_render = True
    if cloth is None:
        return [sheet, *fine]
    normal, wear = surfaces(sheet, fine, cloth, Path(folder))
    for obj in [sheet, *fine, draped, body]:
        bpy.data.objects.remove(obj)
    fabric = textured("crew suit", wear, normal, 0.85)
    shell = textured("crew shell", wear, normal, SHELL_ROUGHNESS)
    glass = bpy.data.materials.new("crew visor")
    bsdf = glass.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.012, 0.014, 0.019, 1)
    bsdf.inputs["Roughness"].default_value = 0.07
    done = []
    for name, (obj, spots, weights) in pieces.items():
        obj.hide_render = False
        store(obj.data, spots)
        obj.data.materials.clear()
        obj.data.materials.append({"shell": shell, "visor": glass}.get(name, fabric))
        obj.data.polygons.foreach_set("material_index", [0] * len(obj.data.polygons))
        skin.bind(obj, weights)
        done.append(obj)
    by_name = dict(zip(pieces, done))
    suit = together([by_name[name] for name in ("suit", "cloth", "stiff", "cord")], "crew body")
    by_name["shell"].name, by_name["visor"].name = "crew helmet", "crew visor"
    return [suit, by_name["shell"], by_name["visor"]]
