"""Original gilded joinery, keep furniture and roadside sign. Front faces game +Z."""

import math

from mathutils import Matrix

import kit
from skyline import arch, band, block, rod, stone, tinted

GOLD = "#dbaa50"
EDGE = "#f5d18a"
OAK = "#805133"
IRON = "#383839"


def turned(profile, at, colour, segments=12):
    return tinted(kit.lathe("turned", profile, stone(), segments, "Z", at), colour)


def reredos():
    items = [block((5.98, 0.32, 6.7), (0, 0, 3.35), "#633c26", 0.04)]
    for x in (-1.85, 0, 1.85):
        for base, height, colour in ((0.32, 2.74, "#5d2926"), (3.31, 2.95, "#254364")):
            spring = base + height - 0.69
            items.append(block((1.43, 0.06, height), (x, -0.17, base + height / 2), colour))
            outline = [(x + u, v) for u, v in arch(1.25, spring, 0.61, 12, base)]
            items.append(band(outline, 0.086, -0.35, -0.21, GOLD))
            for i in range(9):
                a = math.pi * i / 8
                items.append(rod([(x, -0.237, spring), (x + 0.55 * math.cos(a), -0.24, spring + 0.55 * math.sin(a))], 0.025, EDGE, 5))
            items.append(tinted(kit.ball((x, -0.26, spring), (0.18, 0.07, 0.18), 10), GOLD))
            items.append(block((1.44, 0.3, 0.1), (x, -0.3, base), EDGE, 0.02))
    for x in (-2.77, -0.93, 0.93, 2.77):
        for base in (0.25, 3.31):
            profile = [(0, 0), (0.22, 0), (0.22, 0.18), (0.138, 0.26), (0.122, 2.58), (0.21, 2.7), (0.24, 2.83), (0, 2.83)]
            items.append(turned(profile, (x, -0.34, base), GOLD))
            vine = [(x + 0.139 * math.cos(i * 0.52), -0.34 + 0.139 * math.sin(i * 0.52), base + 0.28 + i * 0.063) for i in range(37)]
            items.append(rod(vine, 0.034, EDGE, 5))
    for h in (0.12, 3.15, 6.24, 6.56):
        items.append(block((6.15, 0.74, 0.18), (0, -0.14, h), GOLD, 0.04))
    for i in range(-10, 11):
        items.append(block((0.16, 0.18, 0.16), (i * 0.29, -0.41, 6.4), EDGE, 0.02))
    return items


def coffer():
    items = [block((1.17, 0.67, 0.5), (0, 0, 0.29), OAK, 0.025)]
    for i in range(9):
        a = math.pi * (i + 0.5) / 9
        items.append(block((1.18, 0.122, 0.045), (0, 0.315 * math.cos(a), 0.54 + 0.22 * math.sin(a)), "#95643f" if i % 2 else OAK, 0.009, Matrix.Rotation(a + math.pi / 2, 4, "X")))
    for x in (-0.46, 0.46):
        points = [(x, 0.35 * math.cos(i * math.pi / 12), 0.54 + 0.252 * math.sin(i * math.pi / 12)) for i in range(13)]
        items.append(rod([(x, 0.35, 0.04), *points, (x, -0.35, 0.04)], 0.044, IRON, 6))
        for z in (0.12, 0.45, 0.61):
            items.append(tinted(kit.ball((x, -0.388, z), (0.022, 0.014, 0.022), 8), GOLD))
    items += [block((0.19, 0.05, 0.21), (0, -0.36, 0.49), GOLD, 0.018),
              block((0.022, 0.014, 0.06), (0, -0.388, 0.47), IRON)]
    return items


def armour():
    steel = "#84939c"
    items = [
        block((0.65, 0.58, 0.12), (0, 0, 0.06), OAK, 0.025),
        turned([(0, 0), (0.14, 0), (0.075, 0.12), (0.06, 1.47), (0, 1.47)], (0, 0, 0.12), OAK),
        turned([(0, 0), (0.29, 0), (0.22, 0.22), (0.304, 0.53), (0.275, 0.71), (0.13, 0.8), (0, 0.8)], (0, 0, 0.86), steel, 16),
        turned([(0, 0), (0.215, 0), (0.178, 0.16), (0.185, 0.26), (0.14, 0.345), (0.04, 0.4), (0, 0.44)], (0, 0, 1.66), steel, 16),
        block((0.27, 0.06, 0.043), (0, -0.157, 1.88), IRON, 0.009),
    ]
    for s in (-1, 1):
        items.append(tinted(kit.ball((s * 0.285, 0, 1.46), (0.135, 0.2, 0.14), 10), steel))
        items.append(rod([(s * 0.3, 0, 1.45), (s * 0.36, -0.03, 1.18), (s * 0.28, -0.14, 0.95)], 0.081, "#60727b", 8))
        items.append(rod([(s * 0.19, -0.18, 1.52), (0, -0.31, 1.38), (0, -0.23, 1.1)], 0.014, GOLD))
    return items


def sign():
    return [
        block((1.05, 0.56, 0.19), (0, 0, 0.095), "#858781", 0.035),
        block((0.53, 0.23, 3.34), (0, 0, 1.85), "#415366", 0.042),
        block((1.75, 0.36, 1.05), (0, 0, 3.55), "#243c4c", 0.085),
        block((1.59, 0.38, 0.064), (0, 0, 3.21), "#d99839"),
        block((1.57, 0.38, 0.05), (0, 0, 3.94), "#fbefbc"),
    ]


def build(name, out, preview=None):
    kit.reset()
    models = []
    for part, make, height, radius in (
        ("retabulo", reredos, 6.7, 10),
        ("arca", coffer, 0.8, 1.75),
        ("armadura", armour, 2.1, 2.8),
        ("posto", sign, 4.1, 5.5),
    ):
        pieces = make()
        for piece in pieces:
            kit.refine(piece, 1.2 if part != "posto" else 4.2)
        model = kit.join(pieces, part)
        kit.bake_ao([model], 0.65, 24, 0.46, 0)
        if preview:
            kit.preview(f"{preview}/{part}.png", (0, 0, height / 2), (radius * 0.4, -radius, height * 0.81), 35, (720, 720), 12, (42, 0, 35), baked=True)
        model.hide_render = True
        models.append(model)
    kit.export(f"{out}/{name}.glb", models)
