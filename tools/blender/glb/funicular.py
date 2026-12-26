"""The Bica funicular car: three level compartments stepped along a sloping frame.

An original model in the arrangement of the real line: yellow below, white
above, on a 900 mm track. Forward (+Y) is the downhill end. The frame lies along
the street, so in this file the ground is flat and the compartments tilt; on a
street of `GRADE` they stand level. The game turns the nodes `bica-cabin-0` (uphill)
to `bica-cabin-2` about their floor centres to keep them level on other grades.
"""

import math

from mathutils import Matrix, Vector

import kit
from kit import box, lathe, material, srgb, tube

# The upper street falls by 16 %; the whole line by 11 to 29 %.
GRADE = 0.16
TILT = math.atan(GRADE)
# Half width, compartment length, floor to waist, floor to eaves.
W, L, SILL, HEAD = 1.03, 2.03, 0.86, 1.98
LABEL = "BICA"
GAUGE, WHEEL, AXLES = 0.9, 0.3, (-1.75, 1.75)
FRAME_TOP = 0.46
FLOOR = FRAME_TOP + L / 2 * math.sin(TILT) + 0.05
DOOR = 0.66


def paints():
    def m(name, colour, roughness=0.5, metal=0.0):
        return material(name, srgb(colour), roughness, metal)

    return {
        "yellow": m("body", "#e8a913", 0.32),
        "white": m("cream", "#eeeae0", 0.42),
        "dark": m("frame", "#26241f", 0.7),
        "wood": m("cabin-wood", "#7d4c2c", 0.55),
        "glass": m("glass", "#1c2a30", 0.06),
        "pane": m("pane", "#22313a", 0.1),
        "chrome": m("chrome", "#c9ccd0", 0.2, 0.9),
        "steel": m("steel", "#6d6e70", 0.4, 0.8),
        "brass": m("brass", "#b98d3e", 0.3, 0.85),
        "lamp": m("headlight", "#fff4d8", 0.2),
        "red": m("taillight", "#8d1712", 0.3),
        "roof": m("roof", "#cfc9bb", 0.6),
        "ink": m("ink", "#2b1d12", 0.6),
    }


def sheet(name, corners, mat):
    """One flat face; its corners run anticlockwise seen from outside."""
    return kit.from_data(name, corners, [(0, 1, 2, 3)], mat, False)


def side_sheet(name, side, x, y0, y1, z0, z1, mat):
    ring = [(side * x, y0, z0), (side * x, y1, z0), (side * x, y1, z1), (side * x, y0, z1)]
    return sheet(name, ring if side > 0 else ring[::-1], mat)


def vault(half_width, half_length, z, rise, mat, across):
    """A shallow arched roof, closed underneath and at both ends."""
    verts, faces = [], []
    n = across + 1
    for y in (-half_length, half_length):
        for lift in (1, 0):
            for i in range(n):
                t = i / across * 2 - 1
                verts.append((t * half_width, y, z + lift * (0.045 + rise * (1 - abs(t) ** 2.2))))
    for i in range(across):
        faces.append((i, i + 1, 2 * n + i + 1, 2 * n + i))
        faces.append((n + i + 1, n + i, 3 * n + i, 3 * n + i + 1))
        faces.append((i + 1, i, n + i, n + i + 1))
        faces.append((2 * n + i, 2 * n + i + 1, 3 * n + i + 1, 3 * n + i))
    faces.append((0, 2 * n, 3 * n, n))
    faces.append((across, n + across, 3 * n + across, 2 * n + across))
    return kit.smooth_by_angle(kit.from_data("roof", verts, faces, mat), 40)


def end_wall(p, y, e, fine):
    """A driving end: apron, three windscreens, headlamp, number and name board."""
    items = [box("apron", (2 * W - 0.06, 0.05, SILL), (0, y, SILL / 2), p["yellow"])]
    items.append(box("rail", (2 * W + 0.02, 0.085, 0.08), (0, y, SILL), p["white"], 0.015 if fine else 0))
    items.append(box("lintel", (2 * W, 0.085, 0.2), (0, y, HEAD - 0.05), p["white"], 0.015 if fine else 0))
    edges = [-W + 0.06, -0.36, 0.36, W - 0.06]
    for a, b in zip(edges, edges[1:]):
        ring = [(a, y, SILL), (b, y, SILL), (b, y, HEAD - 0.12), (a, y, HEAD - 0.12)]
        items.append(sheet("screen", ring if e < 0 else ring[::-1], p["glass" if fine else "pane"]))
    face = y + e * 0.025
    if not fine:
        items.append(box("lamp", (0.2, 0.05, 0.2), (0, face + e * 0.02, 0.5), p["lamp"]))
        return items
    for x in (-0.36, 0.36):
        items.append(box("mullion", (0.07, 0.07, HEAD - SILL - 0.16), (x, y, (HEAD + SILL) / 2 - 0.04), p["white"], 0.012))
    # White coach lines on the apron.
    for z in (0.16, 0.72):
        items.append(box("bead", (1.72, 0.012, 0.018), (0, face + e * 0.003, z), p["white"]))
    for x in (-0.86, 0.86):
        items.append(box("bead", (0.018, 0.012, 0.578), (x, face + e * 0.003, 0.44), p["white"]))
    turn = Matrix.Rotation(0 if e > 0 else math.pi, 4, "Z")
    place = Matrix.Translation((0, face, 0.47)) @ turn
    parts = [
        lathe("rim", [(0.0, 0.0), (0.135, 0.0), (0.14, 0.05), (0.122, 0.07), (0.112, 0.05)], p["chrome"], 24, "Y"),
        lathe("lens", [(0, 0.08), (0.06, 0.072), (0.113, 0.05)], p["lamp"], 24, "Y", sharp=60),
    ]
    items += [kit.transform(part, place) for part in parts]
    for s in (-1, 1):
        tail = lathe("tail", [(0, 0.04), (0.035, 0.032), (0.045, 0.0)], p["red"], 14, "Y", sharp=60)
        items.append(kit.transform(tail, Matrix.Translation((s * 0.7, face, 0.27)) @ turn))
    upright = Matrix.Rotation(math.pi if e > 0 else 0, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    items.append(box("surround", (1.01, 0.045, 0.215), (0, y + e * 0.06, HEAD - 0.05), p["brass"], 0.012, 2))
    items.append(box("board", (0.978, 0.022, 0.19), (0, y + e * 0.084, HEAD - 0.05), p["ink"], 0.008, 1))
    items.append(kit.text("name", LABEL, 0.158, p["lamp"], Matrix.Translation((0, y + e * 0.1, HEAD - 0.05)) @ upright, 0.002))
    for s in (-1, 1):
        pin = lathe("pin", [(0.012, 0), (0.012, 0.009), (0, 0.012)], p["brass"], 8, "Y")
        items.append(kit.transform(pin, Matrix.Translation((s * 0.455, y + e * 0.094, HEAD - 0.05)) @ turn))
        for z in (0.29, 0.63):
            items.append(tube("grab", [(s * 0.96, face, z), (s * 0.96, face + e * 0.06, z)], [0.014] * 2, p["brass"], 6))
        items.append(tube("rail", [(s * 0.96, face + e * 0.06, 0.26), (s * 0.96, face + e * 0.06, 0.66)], [0.016] * 2, p["brass"], 8))
    items.append(tube("wiper-arm", [(0, face, SILL), (e * 0.22, face, 1.35)], [0.012, 0.009], p["dark"], 6))
    items.append(tube("blade", [(e * 0.22, face + e * 0.01, 1.06), (e * 0.22, face + e * 0.01, 1.64)], [0.013] * 2, p["dark"], 6))
    items.append(kit.text("number", "1", 0.17, p["white"], Matrix.Translation((-e * 0.55, face + e * 0.002, 0.5)) @ upright, 0.001))
    items.append(box("desk", (0.34, 0.2, 0.72), (0.3, y - e * 0.2, 0.36), p["dark"], 0.03))
    items.append(lathe("handle", [(0, 0.03), (0.09, 0.03), (0.1, 0.015), (0.09, 0), (0, 0)], p["brass"], 16, "Z", (0.3, y - e * 0.2, 0.75)))
    return items


def compartment(p, index, fine):
    """One level cabin around its own floor centre; the door is at the uphill end."""
    items = []
    y0, y1 = -L / 2, L / 2
    door = y0 + 0.05 + DOOR
    bevel = 0.012 if fine else 0
    items.append(box("floor", (2 * W - 0.02, L, 0.08), (0, 0, -0.04), p["dark"]))
    if fine:
        items.append(box("boards", (2 * W - 0.1, L - 0.1, 0.012), (0, 0, 0.007), p["wood"]))
    posts = [y0 + 0.035, door, (door + y1) / 2, y1 - 0.035]
    for s in (-1, 1):
        for y in posts:
            items.append(box("post", (0.07, 0.07, HEAD), (s * W, y, HEAD / 2), p["white"], bevel))
        items.append(box("eaves", (0.075, L - 0.004, 0.14), (s * W, 0, HEAD), p["white"], bevel))
        items.append(box("waist", (0.085, y1 - door, 0.07), (s * W, (door + y1) / 2, SILL), p["white"], bevel))
        items.append(side_sheet("panel", s, W + 0.02, door, y1 - 0.07, 0, SILL, p["yellow"]))
        for a, b in zip(posts[1:], posts[2:]):
            items.append(side_sheet("window", s, W, a + 0.035, b - 0.035, SILL, HEAD, p["glass" if fine else "pane"]))
        # The door: yellow below, glazed above, in a white frame.
        a, b = posts[0] + 0.035, door - 0.035
        items.append(side_sheet("door", s, W - 0.012, a, b, 0.0, 0.8, p["yellow"]))
        items.append(side_sheet("door-window", s, W - 0.012, a, b, 0.8, HEAD, p["glass" if fine else "pane"]))
        if not fine:
            continue
        items.append(side_sheet("lining", -s, -(W - 0.03), y1 - 0.07, a, 0, SILL, p["wood"]))
        items.append(box("door-rail", (0.03, b - a, 0.05), (s * (W - 0.01), (a + b) / 2, 0.8), p["white"], 0.006))
        items.append(tube("pull", [(s * (W + 0.03), b - 0.07, 0.62), (s * (W + 0.045), b - 0.07, 0.8), (s * (W + 0.03), b - 0.07, 1.0)], [0.012] * 3, p["brass"], 8))
        for low, high in ((door + 0.1, posts[2] - 0.065), (posts[2] + 0.065, y1 - 0.135)):
            x = s * (W + 0.024)
            for z in (0.13, 0.71):
                items.append(box("bead", (0.012, high - low, 0.018), (x, (low + high) / 2, z), p["white"]))
            for y in (low, high):
                items.append(box("bead", (0.012, 0.018, 0.562), (x, y, 0.42), p["white"]))
        items.append(box("sash", (0.03, y1 - door - 0.1, 0.03), (s * (W - 0.005), (door + y1) / 2, 1.52), p["white"]))
        items.append(box("step", (0.24, DOOR - 0.04, 0.035), (s * (W + 0.03), (a + b) / 2, -0.24), p["wood"], 0.008))
        for y in (a + 0.06, b - 0.06):
            items.append(box("hanger", (0.03, 0.03, 0.2), (s * (W - 0.06), y, -0.14), p["dark"]))
    # A bulkhead at the uphill end carries the step up to the next cabin.
    if index:
        items.append(box("bulkhead", (2 * W - 0.07, 0.035, SILL), (0, y0 + 0.03, SILL / 2), p["wood"]))
        items.append(box("bulkhead-rail", (2 * W - 0.07, 0.05, 0.06), (0, y0 + 0.03, SILL), p["white"]))
    if index != 0:
        items.append(box("gable", (2 * W - 0.07, 0.03, 0.1), (0, y0 + 0.03, HEAD - 0.02), p["white"]))
    if index == 0:
        items += end_wall(p, y0 + 0.035, -1, fine)
    if index == 2:
        items += end_wall(p, y1 - 0.035, 1, fine)
    if fine:
        for y, faces in ((door + 0.1, 1), (y1 - (0.52 if index == 2 else 0.14), -1)):
            items.append(box("bench", (1.86, 0.36, 0.04), (0, y + faces * 0.17, 0.44), p["wood"], 0.01))
            items.append(box("bench-back", (1.86, 0.03, 0.5), (0, y - faces * 0.01, 0.72), p["wood"], 0.008))
            items.append(box("bench-leg", (1.7, 0.03, 0.42), (0, y + faces * 0.12, 0.21), p["dark"]))
        lamp = lathe("ceiling-lamp", [(0, -0.05), (0.07, -0.035), (0.1, 0.0)], p["lamp"], 14, "Z", (0, 0, HEAD + 0.055), 60)
        items.append(lamp)
    items.append(vault(W + 0.1, L / 2 + 0.03, HEAD + 0.07, 0.17, p["roof"], 14 if fine else 6))
    if fine:
        for s in (-1, 1):
            items.append(box("gutter", (0.035, L + 0.05, 0.045), (s * (W + 0.1), 0, HEAD + 0.075), p["white"], 0.008))
    return items


def running_gear(p, fine):
    """The sloping frame with four flanged wheels, their treads on the ground plane."""
    half = L * 1.5 / math.cos(TILT)
    items = []
    for s in (-1, 1):
        items.append(box("sole-bar", (0.1, 2 * half - 0.1, 0.18), (s * 0.78, 0, FRAME_TOP - 0.09), p["dark"], 0.012 if fine else 0))
    for y in (-half + 0.1, *([-0.9, 0.9] if fine else []), half - 0.1):
        items.append(box("cross-bar", (1.56, 0.12, 0.14), (0, y, FRAME_TOP - 0.1), p["dark"]))
    for e in (-1, 1):
        items.append(box("buffer-beam", (1.7, 0.1, 0.2), (0, e * (half - 0.02), FRAME_TOP - 0.12), p["dark"], 0.03 if fine else 0))
    for y in AXLES:
        for s in (-1, 1):
            # The tread runs on the rail; the flange drops into the slot inside it.
            profile = [(0, 0.05), (0.07, 0.05), (0.09, 0.02), (0.23, 0.02), (0.255, 0.045), (WHEEL, 0.045), (WHEEL, -0.03), (WHEEL + 0.028, -0.036), (WHEEL + 0.028, -0.056), (0, -0.056)]
            if not fine:
                profile = [(0, 0.045), (WHEEL, 0.045), (WHEEL, -0.05), (0, -0.05)]
            rim = lathe("wheel", profile, p["steel"], 28 if fine else 12, "X")
            if s < 0:
                kit.transform(rim, Matrix.Rotation(math.pi, 4, "Z"))
            items.append(kit.transform(rim, Matrix.Translation((s * GAUGE / 2, y, WHEEL))))
            if fine:
                items.append(box("axle-box", (0.14, 0.2, 0.18), (s * 0.66, y, WHEEL), p["dark"], 0.02))
        if fine:
            items.append(tube("axle", [(-0.7, y, WHEEL), (0.7, y, WHEEL)], [0.045, 0.045], p["steel"], 10))
    # Skirts fill the wedge between the level floors and the sloping frame.
    for i in (-1, 0, 1):
        place = cabin_matrix(i)
        for s in (-1, 1):
            x = s * (W - 0.03)
            top = [place @ Vector((x, y, -0.02)) for y in (-L / 2, L / 2)]
            low = [Vector((x, v.y, FRAME_TOP - 0.16)) for v in top]
            ring = [low[0], low[1], top[1], top[0]]
            items.append(sheet("skirt", ring if s > 0 else ring[::-1], p["dark"]))
    return items


def cabin_matrix(i):
    """Compartment -1 is uphill, 1 downhill. Each abuts the next at the same plumb line."""
    return Matrix.Translation((0, i * L / math.cos(TILT), FLOOR)) @ Matrix.Rotation(TILT, 4, "X")


def collector(p, place):
    """The bow that takes current from the wire."""
    z = HEAD + 0.28
    items = [box("mount", (0.5, 0.44, 0.05), (0, 0, z), p["dark"], 0.012)]
    items.append(tube("bow", [(-0.58, 0.5, z + 0.5), (0, 0.53, z + 0.55), (0.58, 0.5, z + 0.5)], [0.02] * 3, p["steel"], 8))
    for s in (-1, 1):
        items.append(tube("lower-arm", [(s * 0.2, 0.05, z + 0.02), (s * 0.3, -0.42, z + 0.26)], [0.016] * 2, p["steel"], 7))
        items.append(tube("upper-arm", [(s * 0.3, -0.42, z + 0.26), (s * 0.4, 0.51, z + 0.52)], [0.014] * 2, p["steel"], 7))
    return [kit.transform(item, place) for item in items]


def build(name, out, preview=None):
    global LABEL
    LABEL = {"gloria": "GLÓRIA", "lavra": "LAVRA"}.get(name, "BICA")
    kit.reset()
    p = paints()
    models = []
    for fine in (True, False):
        parts = [running_gear(p, fine)]
        for i in range(3):
            parts.append([kit.transform(item, cabin_matrix(i - 1)) for item in compartment(p, i, fine)])
        if fine:
            parts[2] += collector(p, cabin_matrix(0))
        items = [item for part in parts for item in part]
        for item in items:
            item.hide_render = False
            kit.refine(item, 0.5 if fine else 3)
        kit.bake_ao(items, 0.7, 48, 0.2, 0.0, 1.0)
        for item in items:
            item.hide_render = True
            if item.data.materials[0].name == "body":
                # Enamel panels stay even; a coarse bake would blotch them.
                for value in item.data.color_attributes["ao"].data:
                    value.color = (0.94, 0.94, 0.94, 1)
        if not fine:
            models.append(kit.join(items, f"{name}-far"))
            continue
        models.append(kit.join(parts[0], name))
        for i, part in enumerate(parts[1:]):
            cabin = kit.join(part, f"{name}-cabin-{i}")
            place = cabin_matrix(i - 1)
            cabin.data.transform(place.inverted())
            cabin.matrix_world = place
            models.append(cabin)
    if preview:
        for item in models:
            item.hide_render = item.name.endswith("-far")
        kit.preview(f"{preview}/{name}-side.png", (0, 0, 1.7), (7.4, 8, 3.2), 44, (1000, 640), 12, (50, 0, 145))
        for sign, tag in ((-1, "upper"), (1, "lower")):
            kit.preview(f"{preview}/{name}-{tag}.png", (0, sign * 3.05, FLOOR + HEAD - 0.05 + sign * 0.16),
                        (0.3, sign * 5.8, 2.65), 55, (760, 390), 10, (45, 0, 180 if sign > 0 else 0))
    kit.export(f"{out}/{name}.glb", models)


# The Glória and the Lavra have the same bodies; only the board differs.
FUNICULAR = {"bica": build, "gloria": build, "lavra": build}
