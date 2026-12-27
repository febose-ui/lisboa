"""Cristo Rei, the Padrão dos Descobrimentos, the Santa Justa lift and the Jerónimos.

Original sculpts in the arrangement of the real monuments, in metres. Blender's +Y is
north in the game. Each file holds `<name>` and a lighter `<name>-far`; the Jerónimos
file holds wall bays that the game sets out along the mapped outline, with their
outward side on +Y.
"""

import math

from mathutils import Matrix, Vector, noise

import kit
from far import simplify
from kit import ball, box, lathe, limb, material, srgb, tube
from transit import loft

STONE, PALE, DEEP = "#eedfbd", "#f6ead0", "#cdbd98"
CONCRETE, SMOOTH, SHADE = "#d6d1c6", "#e9e6dd", "#bdb7aa"
IRON, IRON_LIGHT = "#8b9397", "#b3babd"
DARK = "#23272a"


def stone():
    return material("stone", (1, 1, 1), 0.86)


def tinted(item, color):
    if not item.data.materials:
        item.data.materials.append(stone())
    kit.set_tint(item, srgb(color))
    return item


def block(size, at, color, bevel=0.0, turn=None):
    return tinted(box("block", size, at, stone(), bevel, 1, turn), color)


def rod(points, radius, color, sides=6):
    return tinted(tube("rod", points, [radius] * len(points), stone(), sides), color)


def prism(ring, y0, y1, color):
    """A shape drawn on the wall (x, z), pushed from y0 out to y1."""
    n = len(ring)
    verts = [(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring]
    faces = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
    faces += [(i, (i + 1) % n, (i + 1) % n + n, i + n)[::-1] for i in range(n)]
    item = kit.from_data("prism", verts, faces, stone(), False)
    return tinted(upright(item), color)


def upright(item):
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return item


def arch(width, spring, rise, steps=8, base=0.0):
    """Door or window outline: up one side, over a round or pointed head, down."""
    half = width / 2
    head = []
    for i in range(steps + 1):
        a = math.pi * i / steps
        head.append((half * math.cos(a), spring + rise * math.sin(a) ** (0.8 if rise > half else 1)))
    return [(half, base), *head, (-half, base)]


def band(outline, thick, y0, y1, color):
    """A moulding that follows an arch outline; the foot stays open."""
    middle = sum(x for x, _ in outline) / len(outline)
    low = min(z for _, z in outline)
    outer = []
    for i, (x, z) in enumerate(outline):
        a = Vector(outline[max(0, i - 1)])
        b = Vector(outline[min(len(outline) - 1, i + 1)])
        d = (b - a).normalized()
        n = Vector((d.y, -d.x))
        q = Vector((x, z)) + n * thick
        if (q - Vector((middle, low))).length < (Vector((x, z)) - Vector((middle, low))).length:
            q = Vector((x, z)) - n * thick
        outer.append((q.x, max(low, q.y)))
    verts, faces = [], []
    for (x, z), (u, v) in zip(outline, outer):
        verts += [(x, y0, z), (x, y1, z), (u, y1, v), (u, y0, v)]
    for i in range(len(outline) - 1):
        a, b = i * 4, i * 4 + 4
        faces += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1), (a + 2, a + 3, b + 3, b + 2)]
    return tinted(upright(kit.from_data("band", verts, faces, stone(), False)), color)


def weathered(items, streak=0.12, patch=0.1):
    """Rain streaks and uneven stone, multiplied into the tint."""
    for item in items:
        layer = item.data.color_attributes.get("tint")
        if not layer:
            continue
        for vertex, value in zip(item.data.vertices, layer.data):
            p = vertex.co
            run = noise.noise(Vector((p.x * 0.9, p.y * 0.9, p.z * 0.07))) * 0.5 + 0.5
            blot = noise.noise(p * 0.21) * 0.5 + 0.5
            k = 1 - streak * run - patch * blot
            r, g, b, _ = value.color
            value.color = (r * k, g * k, b * k * (1 - 0.03 * blot), 1)


# --- Cristo Rei -----------------------------------------------------------------


def cristo():
    """Origin on the terrace; the arms open towards Lisbon."""
    items = []
    top = 75.0
    for size, z in ((34, 0.35), (31, 1.05), (28, 1.75)):
        items.append(block((size, size, 0.7), (0, 0, z), CONCRETE if size != 31 else SHADE, 0.08))
    # Four hollow-cornered piers lean together under the platform.
    for sx in (-1, 1):
        for sy in (-1, 1):
            rings = []
            for k in range(9):
                t = k / 8
                c, h = 10.4 - 2.3 * t, 2.9 - 0.75 * t
                n = h * 0.36
                plan = [(-h, -h), (h - n, -h), (h - n, -h + n), (h, -h + n), (h, h), (-h + n, h), (-h + n, h - n), (-h, h - n)]
                rings.append([(sx * (c + x), sy * (c + y), 2.1 + t * (top - 2.1)) for x, y in plan])
            items.append(tinted(loft(rings, stone(), True, 20), SMOOTH))
    # The tall arches between the piers.
    for turn in range(4):
        spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z")
        span = arch(11.6, 62, 5.8, 16, 60)
        half = len(span) // 2
        for side in ([(6.6, 60), (6.6, top), (0, top), *span[: half + 1][::-1]], [(-6.6, 60), (-6.6, top), (0, top), *span[half:]]):
            items.append(kit.transform(prism(side, 8.2, 10.1, SMOOTH), spin))
        items.append(kit.transform(band(span, 0.5, 9.8, 10.5, PALE), spin))
    for size, z, h, color in ((22.4, top + 0.6, 1.2, SHADE), (24.4, top + 1.8, 1.2, CONCRETE), (24.8, top + 2.6, 0.4, PALE), (13, top + 4.4, 3.4, SMOOTH), (10.4, top + 6.8, 1.6, SHADE)):
        items.append(block((size, size, h), (0, 0, z), color, 0.12))
    for turn in range(4):
        spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z")
        for k in range(17):
            items.append(kit.transform(block((0.16, 0.16, 1.2), (-11.8 + k * 1.475, 11.9, top + 3.4), SHADE), spin))
        items.append(kit.transform(block((24, 0.22, 0.18), (0, 11.9, top + 4.0), PALE), spin))
    s = top + 7.6
    # The robe falls in folds; the sleeves hang deep below the open arms.
    rings = []
    for z, rx, ry, fold in ((0, 4.2, 3.4, 0.4), (0.6, 4.1, 3.3, 0.42), (4, 3.55, 2.8, 0.36), (9, 3.1, 2.35, 0.28), (13, 2.9, 2.1, 0.2), (16, 3.0, 2.05, 0.14), (19, 3.1, 1.95, 0.08), (20.6, 2.4, 1.6, 0.04), (21.5, 1.15, 1.1, 0)):
        ring = []
        for i in range(56):
            a = math.tau * i / 56
            k = 1 + fold / rx * (math.sin(a * 11 + z * 0.12) + 0.5 * math.sin(a * 5 + 1.3))
            ring.append((math.cos(a) * rx * k, math.sin(a) * ry * k, s + z))
        rings.append(ring)
    body = [loft(rings, stone(), True, 80)]
    for side in (-1, 1):
        body.append(limb([(side * 1.4, 0, s + 19.6), (side * 5, 0.2, s + 19.7), (side * 9.6, 0.4, s + 19.5)], [(1.45, 1.55), (1.3, 1.5), (1.15, 1.6)], 5, 18))
        for k in range(22):
            x = side * (2.6 + k * 0.33)
            drop = 3.9 * math.sin(math.pi * min(1, 0.1 + k / 23)) ** 0.8 + 0.12 * math.sin(k * 1.9)
            body.append(limb([(x, 0.15, s + 19.4), (x + side * 0.1, 0.15 + 0.12 * math.sin(k * 1.4), s + 19.3 - drop)], [(0.5, 1.05), (0.42, 0.5)], 3, 10))
        body.append(limb([(side * 9.4, 0.4, s + 19.6), (side * 11.4, 0.5, s + 19.7), (side * 12.4, 0.5, s + 19.75)], [0.72, 0.52, 0.5], 4, 12))
        for k in range(4):
            body.append(limb([(side * 12.3, 0.1 + k * 0.28, s + 19.75), (side * 13.9, 0.0 + k * 0.32, s + 19.85 - abs(k - 1.5) * 0.06)], [0.2, 0.13], 3, 8))
        body.append(limb([(side * 12.0, 0.8, s + 20), (side * 12.7, 1.15, s + 20.6)], [0.22, 0.15], 3, 8))
    body.append(limb([(0, 0.05, s + 21), (0, 0.12, s + 23)], [0.95, 0.85], 3, 14))
    body.append(ball((0, 0.2, s + 24.3), (1.22, 1.42, 1.75), 24))
    for side in (-1, 1):
        body.append(limb([(side * 0.35, -0.3, s + 25.7), (side * 1.25, -0.35, s + 24.2), (side * 1.35, -0.3, s + 22.4), (side * 1.0, -0.1, s + 21)], [0.75, 0.7, 0.62, 0.5], 4, 12))
    body.append(ball((0, -0.75, s + 24.2), (1.35, 1.0, 1.85), 18))
    body.append(limb([(0, 1.35, s + 23.6), (0, 1.35, s + 22.4)], [0.62, 0.3], 3, 12))
    body.append(limb([(0, 1.5, s + 24.7), (0, 1.86, s + 24.1)], [0.16, 0.24], 3, 8))
    body.append(limb([(-0.7, 1.35, s + 24.9), (0, 1.5, s + 24.98), (0.7, 1.35, s + 24.9)], [0.16, 0.18, 0.16], 3, 8))
    # The heart, on the breast.
    body.append(ball((0, 2.0, s + 17.4), (0.55, 0.35, 0.65), 12))
    figure = kit.blend(body, "christ", stone(), 0.13, 2, 26000, lambda p: 0.03 * noise.noise(Vector((p.x * 1.4, p.y * 1.4, p.z * 0.25))))
    items.append(tinted(figure, SMOOTH))
    return items


# --- Padrão dos Descobrimentos ----------------------------------------------------


def navigator(seed, height):
    """One carved explorer facing the river (-Y), broad and simplified as on the monument."""
    r = kit.rng(seed)
    s = height / 7.0
    lean = r.uniform(-0.12, 0.22)
    rings = []
    for z, rx, ry in ((0, 0.95, 0.85), (1.6, 0.8, 0.72), (3.4, 0.78, 0.66), (4.6, 0.95, 0.68), (5.4, 0.9, 0.6), (5.85, 0.42, 0.4)):
        rings.append([(math.cos(a) * rx * (1 + 0.07 * math.sin(a * 7 + seed)), math.sin(a) * ry * (1 + 0.07 * math.sin(a * 6)) - lean * z * 0.3, z) for a in [math.tau * i / 22 for i in range(22)]])
    y = -lean * 1.8
    parts = [loft(rings, stone(), True, 80), ball((0, y - 0.05, 6.4), (0.42, 0.5, 0.58), 14)]
    kind = seed % 5
    if kind in (0, 3):
        parts.append(ball((0, y + 0.02, 6.78), (0.6, 0.62, 0.24), 12))
    else:
        parts.append(ball((0, y + 0.12, 6.5), (0.5, 0.5, 0.58), 12))
    for side in (-1, 1):
        hand = [(0.35, -1.1, 4.4), (0.75, -0.95, 3.3), (0.2, -0.95, 5.0), (0.55, -1.15, 5.6), (0.3, -0.9, 3.9)][(kind + (side > 0)) % 5]
        parts.append(limb([(side * 0.85, y, 5.2), (side * 1.02, y - 0.35, 4.2), (side * hand[0], y + hand[1], hand[2])], [0.34, 0.27, 0.2], 4, 10))
    if kind == 1:
        parts.append(tube("staff", [(0.5, y - 1.15, 0.3), (0.5, y - 1.15, 8.4)], [0.1, 0.1], None, 6))
        parts.append(box("arm", (1.3, 0.16, 0.2), (0.5, y - 1.15, 7.6), None))
    elif kind == 2:
        parts.append(ball((0, y - 1.15, 4.3), (0.55, 0.45, 0.55), 12))
    elif kind == 4:
        parts.append(limb([(0, y + 0.4, 5.6), (0, y + 0.95, 3.0), (0, y + 1.0, 0.2)], [(0.95, 0.2), (1.1, 0.2), (1.2, 0.24)], 4, 12))
    figure = kit.blend(parts, "navigator", stone(), 0.09, 2, 950)
    return tinted(kit.transform(figure, Matrix.Scale(s, 4)), DEEP if seed % 2 else STONE)


def padrao():
    """Origin at the centre of the platform; the prow points at the river (-Y)."""
    items = []
    # Steps and the mosaic-paved platform.
    for grow, z in ((1.6, 0.3), (0.8, 0.9), (0, 1.5)):
        items.append(block((22 + grow, 54 + grow, 0.6), (0, 0, z), CONCRETE if grow else PALE, 0.06))
    base = 1.8
    # The caravel's hull: sides rising towards a sharp bow.
    def side_height(t):
        return 5.5 + 9.5 * t ** 1.25
    n = 26
    rings = []
    for i in range(n + 1):
        t = i / n
        y = 14 - t * 37
        half = 6.6 * (1 - t ** 2.6) ** 0.75 + 0.12
        h = side_height(t)
        flare = 1 + 0.1 * t
        rings.append([(half, y, base), (half * flare, y - t * 1.2, base + h), (-half * flare, y - t * 1.2, base + h), (-half, y, base)])
    items.append(tinted(loft(rings, stone(), True, 25), STONE))
    # A plinth rail along each side, on which the explorers climb.
    figures = []
    for s in (-1, 1):
        rail = []
        for i in range(n + 1):
            t = i / n
            half = 6.6 * (1 - t ** 2.6) ** 0.75 + 0.12
            rail.append((s * (half * (1 + 0.1 * t) + 0.75), 14 - t * 37 - t * 1.2, base + side_height(t) - 3.6))
        items.append(tinted(tube("ramp", rail[:-1], [(0.95, 0.42)] * n, stone(), 8, up=(0, 0, 1)), PALE))
        for k in range(16):
            t = 0.03 + k / 16 * 0.93
            half = 6.6 * (1 - t ** 2.6) ** 0.75 + 0.12
            height = 5.2 if k in (13, 14) else 6.3 + 0.5 * math.sin(k * 2.3)
            figure = navigator(k * 2 + (s > 0), height)
            kit.transform(figure, Matrix.Translation((s * (half * (1 + 0.1 * t) + 0.45), 14 - t * 37 - t * 1.2, base + side_height(t) - 3.3)))
            figures.append(figure)
    # Prince Henry at the tip with a caravel in his hands.
    henry = navigator(5, 9.2)
    figures.append(kit.transform(henry, Matrix.Translation((0, -23.3, base + 13.2))))
    ship = [tinted(ball((0, -25.6, base + 19.2), (0.55, 1.1, 0.4), 12), PALE)]
    ship.append(tinted(ball((0, -25.6, base + 20.3), (0.7, 0.35, 0.85), 10), PALE))
    items += figures + ship
    # Three billowing sails, one above another, tapering to the shaft at the back.
    for low, high, depth, half in ((12, 27.5, 23, 5.4), (25.5, 38.5, 17, 4.9), (36.5, 50.5, 11, 4.4)):
        rings = []
        for k in range(13):
            t = k / 12
            belly = math.sin(math.pi * min(1, t * 0.86 + 0.12)) ** 0.7
            reach = depth * (0.35 + 0.65 * belly) * (1 - 0.18 * t)
            ring = []
            for i in range(17):
                u = i / 16 * 2 - 1
                w = half * (0.72 + 0.28 * belly)
                ring.append((w * u, 12 - reach * (1 - abs(u) ** 1.7), base + low + (high - low) * t))
            ring += [(-half * u, 12.5, base + low + (high - low) * t) for u in (-1, 0, 1)]
            rings.append(ring)
        items.append(tinted(loft(rings, stone(), True, 32), PALE))
        for u in (-0.55, 0.55):
            line = [(half * u * (0.74 + 0.28 * math.sin(math.pi * t)), 12 - depth * (0.35 + 0.65 * math.sin(math.pi * min(1, t * 0.86 + 0.12)) ** 0.7) * (1 - 0.18 * t) * (1 - abs(u) ** 1.7) - 0.05, base + low + (high - low) * t) for t in [k / 10 for k in range(11)]]
            items.append(rod(line, 0.16, STONE, 5))
    # The shaft: ashlar courses, its landward face carrying the great sword.
    rings = [[(x * w, y, base + z) for x, y in ((-1, 11.6), (1, 11.6), (1, 15.6), (-1, 15.6))] for z, w in ((0, 7.4), (30, 6.5), (49.4, 5.9), (51, 5.4))]
    items.append(tinted(loft(rings, stone(), True, 20), STONE))
    items.append(prism([(0, base + 5), (1.0, base + 9), (1.0, base + 33), (-1.0, base + 33), (-1.0, base + 9)], 15.5, 16.3, PALE))
    items.append(block((9.4, 1.0, 1.5), (0, 15.9, base + 33.7), PALE, 0.2))
    for x in (-4.7, 4.7):
        items.append(tinted(ball((x, 15.9, base + 33.7), (0.95, 0.6, 0.95), 12), PALE))
    items.append(block((1.2, 0.9, 6), (0, 15.9, base + 37.4), PALE, 0.2))
    items.append(tinted(ball((0, 15.9, base + 41.3), (1.25, 0.7, 1.25), 14), PALE))
    # Doorway below the point, with the entrance steps.
    door = arch(2.6, 3.6, 1.3, 8)
    items.append(prism([(x, z + base) for x, z in door], 15.6, 15.72, DARK))
    items.append(band([(x, z + base) for x, z in door], 0.5, 15.5, 16.0, PALE))
    # Shields with the five quinas on both flanks.
    for s in (-1, 1):
        turn = Matrix.Rotation(-s * math.pi / 2, 4, "Z")
        place = Matrix.Translation((s * 6.3, 13.6, base + 40)) @ turn
        shield = [(-1.5, 2), (1.5, 2), (1.5, 0), (1.1, -1.2), (0, -2), (-1.1, -1.2), (-1.5, 0)]
        items.append(kit.transform(prism(shield, -0.4, 0.25, PALE), place))
        for x, z in ((0, 0.1), (0, 1.2), (0, -1.0), (-0.85, 0.1), (0.85, 0.1)):
            items.append(kit.transform(block((0.45, 0.2, 0.6), (x, 0.3, z), DEEP, 0.06), place))
    return items


# --- Elevador de Santa Justa ------------------------------------------------------


def santa_justa():
    """Origin at the pavement; the walkway to the Carmo runs west (-X)."""
    items = []
    half = 4.1
    for sx in (-1, 1):
        for sy in (-1, 1):
            items.append(block((1.1, 1.1, 1.2), (sx * half, sy * half, 0.6), SHADE, 0.08))
            for dx in (-0.28, 0.28):
                for dy in (-0.28, 0.28):
                    items.append(rod([(sx * half + dx, sy * half + dy, 1.1), (sx * half + dx, sy * half + dy, 41.8)], 0.11, IRON, 6))
            for k in range(28):
                items.append(block((0.74, 0.74, 0.1), (sx * half, sy * half, 1.6 + k * 1.48), IRON_LIGHT if k % 4 == 0 else IRON))
    span = 2 * half - 0.8
    for level in range(7):
        z = 1.2 + level * 5.8
        for turn in range(4):
            spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z") @ Matrix.Translation((0, half, z))
            made = [block((span, 0.4, 0.34), (0, 0, 5.62), IRON_LIGHT, 0.04), block((span, 0.5, 0.08), (0, 0, 5.36), IRON)]
            # Paired lancets under a wheel, the tower's neo-Gothic pattern.
            for x in (-span / 4, span / 4):
                lancet = [(x + u, v) for u, v in arch(span / 2 - 0.3, 2.9, 1.75, 8)]
                made.append(band(lancet, 0.13, -0.12, 0.12, IRON))
                inner = [(x + u, v) for u, v in arch(span / 2 - 1.0, 2.6, 1.2, 6)]
                made.append(band(inner, 0.07, -0.07, 0.07, IRON_LIGHT))
                made.append(rod([(x, 0, 0), (x, 0, 3.6)], 0.05, IRON))
                made.append(block((span / 2 - 0.3, 0.08, 0.08), (x, 0, 1.3), IRON))
            made.append(rod([(0, 0, 0), (0, 0, 5.4)], 0.1, IRON_LIGHT))
            circle = [(0.62 * math.cos(a), 0, 4.55 + 0.62 * math.sin(a)) for a in [math.tau * i / 14 for i in range(15)]]
            made.append(rod(circle, 0.06, IRON_LIGHT, 5))
            for i in range(4):
                a = math.pi * i / 4
                made.append(rod([(-0.6 * math.cos(a), 0, 4.55 - 0.6 * math.sin(a)), (0.6 * math.cos(a), 0, 4.55 + 0.6 * math.sin(a))], 0.03, IRON, 4))
            for k in range(9):
                made.append(rod([(-span / 2 + k * span / 8, 0, 5.75), (-span / 2 + k * span / 8 + 0.4, 0, 5.75 + 0.55)], 0.025, IRON, 4))
            items += [kit.transform(item, spin) for item in made]
    # Machinery floor, flared lookout, and the cast-iron spiral stairs beside it.
    deck = 42.0
    for size, z, h, color in ((9.4, deck, 0.4, IRON_LIGHT), (10.6, deck + 0.45, 0.35, IRON), (11.8, deck + 0.85, 0.3, IRON_LIGHT)):
        items.append(block((size, size, h), (0, 0, z), color, 0.05))
    for turn in range(4):
        spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z")
        made = []
        for k in range(5):
            x = -2.9 + k * 1.45
            made.append(band([(x + u, deck + 1 + v) for u, v in arch(1.15, 2.1, 1.0, 6)], 0.12, 3.05, 3.3, IRON))
            made.append(prism([(x + u, deck + 1 + v) for u, v in arch(1.12, 2.1, 0.98, 6)], 3.1, 3.14, "#34424a"))
        made.append(block((7, 0.5, 0.35), (0, 3.2, deck + 4.4), IRON_LIGHT, 0.04))
        for z in (deck + 1.5, deck + 2.05):
            made.append(rod([(-5.8, 5.8, z), (5.8, 5.8, z)], 0.045, IRON_LIGHT))
        for k in range(25):
            made.append(rod([(-5.8 + k * 0.483, 5.8, deck + 1), (-5.8 + k * 0.483, 5.8, deck + 2.05)], 0.025, IRON, 4))
        for x in (-4, -1.4, 1.4, 4):
            made.append(rod([(x, 4.2, deck - 1.6), (x, 5.0, deck - 0.6), (x, 5.7, deck + 0.7)], 0.09, IRON, 5))
        items += [kit.transform(item, spin) for item in made]
    top = deck + 4.6
    items.append(block((8.2, 8.2, 0.3), (0, 0, top), IRON_LIGHT, 0.05))
    for turn in range(4):
        spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z")
        items.append(kit.transform(rod([(-4, 4, top + 1.05), (4, 4, top + 1.05)], 0.045, IRON_LIGHT), spin))
        for k in range(17):
            items.append(kit.transform(rod([(-4 + k * 0.5, 4, top), (-4 + k * 0.5, 4, top + 1.05)], 0.025, IRON, 4), spin))
        items.append(kit.transform(rod([(2.2, 2.2, top), (2.2, 2.2, top + 3)], 0.09, IRON), spin))
    items.append(tinted(lathe("canopy", [(3.6, 0), (3.6, 0.12), (2.6, 0.7), (1.2, 1.15), (0.3, 1.5), (0.12, 2.6), (0.001, 3.2)], stone(), 8, at=(0, 0, top + 3)), IRON_LIGHT))
    for sx in (-1, 1):
        path = [(sx * 5.0 + 0.75 * math.cos(a), 0.75 * math.sin(a), deck + 1 + a / math.tau * 1.75) for a in [i / 14 * math.tau for i in range(31)]]
        items.append(rod(path, 0.05, IRON_LIGHT, 5))
        items.append(rod([(sx * 5.0, 0, deck + 1), (sx * 5.0, 0, deck + 5.8)], 0.09, IRON))
        for i in range(30):
            a = i / 14 * math.tau
            items.append(block((0.72, 0.24, 0.05), (sx * 5.0 + 0.38 * math.cos(a), 0.38 * math.sin(a), deck + 1 + a / math.tau * 1.75 - 0.6), IRON, 0, Matrix.Rotation(a, 4, "Z")))
    # The walkway: a trussed gallery on one tall pier.
    walk = 32.0
    length = 26.0
    x0 = -half - 0.5
    items.append(block((length, 3.2, 0.3), (x0 - length / 2, 0, walk), IRON_LIGHT, 0.04))
    items.append(block((length, 3.5, 0.2), (x0 - length / 2, 0, walk + 3.3), IRON_LIGHT, 0.04))
    for s in (-1.55, 1.55):
        for z in (walk - 1.7, walk + 1.1):
            items.append(rod([(x0, s, z), (x0 - length, s, z)], 0.08, IRON))
        bays = 10
        for k in range(bays + 1):
            x = x0 - length * k / bays
            items.append(rod([(x, s, walk - 1.7), (x, s, walk + 3.3)], 0.07, IRON_LIGHT))
            if k == bays:
                continue
            x1 = x0 - length * (k + 1) / bays
            items.append(rod([(x, s, walk - 1.7), (x1, s, walk)], 0.05, IRON, 5))
            items.append(rod([(x1, s, walk - 1.7), (x, s, walk)], 0.05, IRON, 5))
            head = [((x + x1) / 2 + u, walk + 1.1 + v) for u, v in arch(abs(x1 - x) - 0.15, 1.1, 0.9, 6)]
            items.append(kit.transform(band(head, 0.07, -0.05, 0.05, IRON), Matrix.Translation((0, s, 0))))
            for j in range(1, 5):
                q = x + (x1 - x) * j / 5
                items.append(rod([(q, s, walk + 0.15), (q, s, walk + 1.1)], 0.022, IRON, 4))
    for s in (-1.3, 1.3):
        for dx in (-0.8, 0.8):
            items.append(rod([(x0 - 15 + dx * 1.6, s * 1.5, 0), (x0 - 15 + dx, s, walk)], 0.16, IRON, 8))
    for k in range(7):
        z = 2 + k * 4.2
        for s in (-1.75, 1.75):
            items.append(rod([(x0 - 16.2, s, z), (x0 - 13.8, s, z + 4)], 0.06, IRON, 5))
            items.append(rod([(x0 - 13.8, s, z), (x0 - 16.2, s, z + 4)], 0.06, IRON, 5))
    return items


def lift_cabin():
    """Panelled wood with brass and glass; origin on its floor."""
    brass = "#cca65f"
    items = [block((2.9, 2.5, 0.16), (0, 0, -0.08), "#4b2f1c"), block((3.0, 2.6, 0.2), (0, 0, 2.95), "#5e3b22", 0.04)]
    for i in range(-5, 6):
        items.append(block((0.24, 2.35, 0.012), (i * 0.245, 0, 0.006), "#875333" if i % 2 else "#97623e"))
    items.append(tinted(lathe("ceiling-rose", [(0, 0), (0.28, 0), (0.34, 0.06), (0.34, 0.09), (0, 0.09)], stone(), 16, "Z", (0, 0, 2.76)), brass))
    items.append(tinted(lathe("opal", [(0, 0), (0.12, 0.025), (0.18, 0.09), (0.18, 0.14), (0, 0.14)], stone(), 16, "Z", (0, 0, 2.62)), "#fff1cd"))
    for sx in (-1, 1):
        items.append(block((0.1, 2.5, 1.1), (sx * 1.4, 0, 0.6), "#6e4426", 0.02))
        items.append(rod([(sx * 1.36, -1.05, 1.08), (sx * 1.25, -1.05, 1.08), (sx * 1.25, 1.05, 1.08), (sx * 1.36, 1.05, 1.08)], 0.03, brass, 8))
        for y in (-0.8, 0, 0.8):
            items.append(block((0.14, 0.66, 0.79), (sx * 1.4, y, 0.57), "#9d673b", 0.035))
            items.append(block((0.15, 0.52, 0.64), (sx * 1.4, y, 0.57), "#59341f", 0.025))
            items.append(block((0.14, 0.72, 0.11), (sx * 1.4, y, 2.68), brass, 0.012))
        for y in (-1.2, -0.4, 0.4, 1.2):
            items.append(block((0.13, 0.09, 2.8), (sx * 1.41, y, 1.5), "#5e3b22", 0.02))
    for sy in (-1, 1):
        for x in (-1.0, 1.0):
            items.append(block((0.8, 0.1, 1.1), (x, sy * 1.22, 0.6), "#6e4426", 0.02))
            items.append(block((0.78, 0.14, 0.07), (x, sy * 1.22, 1.16), brass, 0.012))
            items.append(block((0.65, 0.13, 0.76), (x, sy * 1.22, 0.57), "#985c35", 0.025))
        for x in (-1.4, -0.6, 0.6, 1.4):
            items.append(block((0.09, 0.13, 2.8), (x, sy * 1.22, 1.5), "#5e3b22", 0.02))
        for h in (0.11, 1.12, 2.32, 2.72):
            items.append(block((1.22, 0.07, 0.07), (0, sy * 1.2, h), brass))
        for i in range(-3, 4):
            x = i * 0.156
            items.append(rod([(x, sy * 1.2, 0.1), (x, sy * 1.2, 2.32)], 0.016, DARK, 5))
            items.append(rod([(x - 0.078, sy * 1.2, 2.32), (x, sy * 1.2, 2.66), (x + 0.078, sy * 1.2, 2.32)], 0.018, brass, 5))
    return items


# --- Jerónimos --------------------------------------------------------------------


def pinnacle(x, y, z, scale=1.0, color=PALE):
    made = [tinted(lathe("pinnacle", [(0.42, 0), (0.42, 1.2), (0.54, 1.3), (0.54, 1.45), (0.34, 1.6), (0.24, 2.4), (0.3, 2.5), (0.16, 2.75), (0.07, 3.7), (0.15, 3.85), (0.001, 4.15)], stone(), 8), color)]
    return [kit.transform(item, Matrix.Translation((x, y, z)) @ Matrix.Scale(scale, 4)) for item in made]


def parapet(width, z, y=0.18):
    """Open tracery between two rails: a row of circles on a rope moulding."""
    items = [block((width, 0.4, 0.28), (0, y, z), PALE, 0.08), block((width, 0.3, 0.2), (0, y, z + 1.45), PALE, 0.05)]
    count = max(2, round(width / 1.05))
    for k in range(count):
        x = -width / 2 + (k + 0.5) * width / count
        circle = [(x + 0.42 * math.cos(a), y, z + 0.76 + 0.5 * math.sin(a)) for a in [math.tau * i / 8 for i in range(9)]]
        items.append(rod(circle, 0.08, STONE, 4))
        items.append(block((0.12, 0.16, 1.2), (x - width / count / 2, y, z + 0.75), STONE))
    return items


def window(width, base, spring, rise, y=0.0, mullions=1):
    """A deep-set opening: dark glass, three stepped mouldings, tracery, a sill."""
    shape = [(x, z) for x, z in arch(width, spring, rise, 10, base)]
    items = [prism(shape, y - 0.02, y + 0.03, DARK)]
    items.append(band(shape, 0.2, y, y + 0.2, STONE))
    wide = [(x * (1 + 0.4 / width), z) for x, z in arch(width, spring, rise + 0.2, 10, base)]
    items.append(band(wide, 0.26, y, y + 0.36, PALE))
    for k in range(mullions):
        x = -width / 2 + width * (k + 1) / (mullions + 1)
        items.append(block((0.12, 0.14, spring - base + rise * 0.35), (x, y + 0.09, base + (spring - base + rise * 0.35) / 2), PALE))
    circle = [(width * 0.2 * math.cos(a), y + 0.09, spring + rise * 0.42 + width * 0.2 * math.sin(a)) for a in [math.tau * i / 10 for i in range(11)]]
    items.append(rod(circle, 0.07, PALE, 4))
    items.append(block((width + 1.0, 0.5, 0.26), (0, y + 0.22, base - 0.1), PALE, 0.06))
    return items


def monastery_bay():
    """5.2 m of the long west wing: gallery arch below, paired window above."""
    w = 5.2
    items = window(3.2, 1.0, 3.9, 1.5, 0, 2)
    items += window(2.0, 9.0, 12.2, 1.05, 0, 1)
    items.append(block((w, 0.36, 0.34), (0, 0.16, 7.2), PALE, 0.08))
    items.append(block((w, 0.24, 0.5), (0, 0.1, 0.25), STONE))
    items.append(block((0.8, 0.8, 15.2), (w / 2, 0.3, 7.6), STONE, 0.06))
    items.append(block((1.0, 1.0, 0.4), (w / 2, 0.35, 7.2), PALE, 0.08))
    items.append(block((w, 0.5, 0.4), (0, 0.2, 15.6), PALE, 0.1))
    return items + parapet(w, 16.1) + pinnacle(w / 2, 0.35, 15.6, 0.95)


def church_bay():
    """6.4 m of Santa Maria: one tall window between buttresses."""
    w = 6.4
    items = window(2.7, 7.4, 16.2, 1.5, 0, 2)
    items.append(block((w, 0.4, 0.4), (0, 0.18, 5.6), PALE, 0.1))
    items.append(block((w, 0.3, 0.7), (0, 0.12, 0.35), STONE))
    items.append(block((w, 0.44, 0.36), (0, 0.2, 20.4), PALE, 0.1))
    for z, d in ((0, 1.5), (9, 1.2), (17, 0.9)):
        items.append(block((1.1, d, 9 if z < 17 else 6.4), (w / 2, d / 2 - 0.1, z + (4.5 if z < 17 else 3.2)), STONE, 0.08))
        items.append(block((1.3, d + 0.24, 0.35), (w / 2, d / 2, z + (9 if z < 17 else 6.4)), PALE, 0.08))
    items.append(block((w, 0.6, 0.5), (0, 0.22, 23.4), PALE, 0.12))
    return items + parapet(w, 24.0) + pinnacle(w / 2, 0.4, 23.6, 1.35)


def saint(x, y, z, scale, seed):
    figure = navigator(seed, 7)
    kit.transform(figure, Matrix.Rotation(math.pi, 4, "Z"))
    kit.decimate(figure, 260)
    kit.set_tint(figure, srgb(PALE))
    items = [kit.transform(figure, Matrix.Translation((x, y, z)) @ Matrix.Scale(scale, 4))]
    items.append(tinted(lathe("corbel", [(0.05, -0.8), (0.35, -0.3), (0.42, 0)], stone(), 8, at=(x, y, z)), STONE))
    items.append(tinted(lathe("canopy", [(0.42, 0), (0.46, 0.2), (0.28, 0.4), (0.2, 0.9), (0.001, 1.6)], stone(), 8, at=(x, y, z + 7 * scale + 0.25)), PALE))
    return items


def portal():
    """The south portal, 32 m high: two doors, a tympanum, and tiers of saints."""
    items = []
    for x in (-1.5, 1.5):
        door = [(x + u, v) for u, v in arch(2.4, 4.6, 1.2, 8)]
        items.append(prism(door, 0.55, 0.62, "#4d3826"))
        items.append(band(door, 0.3, 0.5, 1.0, PALE))
        for k in range(4):
            items.append(block((2.0, 0.05, 0.07), (x, 0.65, 1 + k * 1.1), DARK))
    items.append(block((0.6, 0.7, 5.6), (0, 0.8, 2.8), PALE, 0.08))
    items += saint(0, 1.3, 3.0, 0.32, 5)
    for grow, y in ((0, 1.0), (0.9, 1.35), (1.8, 1.7)):
        items.append(band(arch(6.6 + grow, 6.0, 4.4 + grow * 0.6, 14), 0.5, 0, y, PALE if grow != 0.9 else STONE))
    items.append(prism([*arch(6.6, 6.0, 4.4, 14, 5.9)], 0.3, 0.6, STONE))
    items.append(block((13.4, 1.4, 1.0), (0, 0.7, 0.5), STONE, 0.08))
    # The great window above the doors, and the gable of niches around it.
    items += window(3.0, 13.4, 19.6, 1.7, 0.5, 2)
    backing = [(-5.6, 0), (5.6, 0), (5.6, 21), (4.0, 24), (2.2, 26.4), (0, 29), (-2.2, 26.4), (-4.0, 24), (-5.6, 21)]
    items.append(prism(backing, -0.2, 0.48, STONE))
    for a, b in zip(backing[2:8], backing[3:9]):
        items.append(rod([(a[0], 0.5, a[1]), (b[0], 0.5, b[1])], 0.24, PALE, 6))
    items += saint(0, 0.9, 23.2, 0.42, 7)
    for s in (-1, 1):
        for x, top in ((4.4, 24.5), (6.1, 21)):
            items.append(tinted(lathe("shaft", [(0.62, 0), (0.62, 1), (0.46, 1.2), (0.44, top), (0.6, top + 0.2), (0.6, top + 0.5)], stone(), 8, at=(s * x, 0.7, 0)), STONE))
            items += pinnacle(s * x, 0.7, top + 0.5, 1.5 if x < 5 else 1.2)
        for k in range(4):
            items += saint(s * 5.25, 1.15, 3.4 + k * 4.7, 0.34, k * 3 + (s > 0))
        for k in range(3):
            items += saint(s * 2.75, 1.05, 13.2 + k * 3.5, 0.26, k * 5 + 2 + (s > 0))
    return items


def bell_tower():
    """The south-west tower with its mitre-shaped dome; 12 m square at the foot."""
    items = [block((11, 11, 27), (0, 0, 13.5), STONE), block((11.8, 11.8, 0.7), (0, 0, 5.6), PALE, 0.12)]
    for z in (20.4, 27.0):
        items.append(block((11.9, 11.9, 0.8), (0, 0, z), PALE, 0.15))
    items.append(block((9.4, 9.4, 11.5), (0, 0, 33), STONE))
    for sx in (-1, 1):
        for sy in (-1, 1):
            for low, high, r in ((0, 27, 1.25), (27, 38.5, 0.85)):
                c = 5.4 if low == 0 else 4.6
                items.append(tinted(lathe("turret", [(r * 1.15, 0), (r * 1.15, 0.8), (r, 1), (r, high - low - 0.5), (r * 1.2, high - low), (r * 1.2, high - low + 0.4)], stone(), 8, at=(sx * c, sy * c, low)), STONE))
                items += pinnacle(sx * c, sy * c, high + 0.4, 1.5 if low == 0 else 1.25)
    for turn in range(4):
        spin = Matrix.Rotation(turn * math.pi / 2, 4, "Z")
        made = []
        for x in (-2.0, 2.0):
            made += [kit.transform(item, Matrix.Translation((x, 4.72, 0))) for item in window(1.9, 29.0, 34.4, 1.2, 0, 1)]
        made += [kit.transform(item, Matrix.Translation((0, 5.52, 0))) for item in window(2.6, 8.5, 16, 1.5, 0, 2)]
        made += [kit.transform(item, Matrix.Translation((0, 4.6, 0))) for item in parapet(8.4, 38.9)]
        items += [kit.transform(item, spin) for item in made]
    # Ribbed dome with a lantern.
    rings = []
    for k in range(15):
        t = k / 14
        r = 4.3 * math.cos(t * math.pi / 2) ** 0.72 + 0.75 * t
        rings.append([(r * (1 + 0.035 * math.cos(a * 8)) * math.cos(a), r * (1 + 0.035 * math.cos(a * 8)) * math.sin(a), 38.8 + 8.4 * math.sin(t * math.pi / 2)) for a in [math.tau * i / 48 for i in range(48)]])
    items.append(tinted(loft(rings, stone(), True, 50), PALE))
    items.append(tinted(lathe("lantern", [(0.95, 0), (0.95, 0.3), (0.62, 0.5), (0.62, 2.3), (0.9, 2.5), (0.7, 2.9), (0.3, 3.5), (0.1, 4.6), (0.22, 4.8), (0.001, 5.2)], stone(), 12, at=(0, 0, 47)), PALE))
    return items


# --- Ponte 25 de Abril ------------------------------------------------------------
# Tower, stiffening-truss panels, anchorages and approach piers. Origin on the deck
# centreline: +X to the right facing along the bridge, +Y along the bridge, +Z up
# from the deck surface. The road deck, cables and hangers are swept in the game.

BRIDGE_RED = "#c43d2d"
BRIDGE_RED_DARK = "#a33326"
BRIDGE_RED_DEEP = "#852e1f"
BRIDGE_GREY = "#a9a59b"
BRIDGE_GREY_DARK = "#86827a"
BRIDGE_GREY_PALE = "#bcb8ad"
BRIDGE_STEEL = "#6c6962"
BRIDGE_PAINT = "#d8d2c4"


def bar_between(a, b, width, depth, color, bevel=0.05):
    """A rectangular member from a to b."""
    a, b = Vector(a), Vector(b)
    along = b - a
    if along.length < 1e-4:
        return None
    turn = along.to_track_quat("Z", "Y").to_matrix().to_4x4()
    item = box("bar", (width, depth, along.length), (0, 0, 0), stone(), bevel)
    kit.transform(item, Matrix.Translation((a + b) / 2) @ turn)
    return tinted(item, color)


def chamfer_ring(hx, hy, cut, z):
    """Rectangle with clipped corners, anticlockwise seen from above."""
    c = min(cut, hx * 0.48, hy * 0.48)
    return [
        (-hx + c, -hy, z),
        (hx - c, -hy, z),
        (hx, -hy + c, z),
        (hx, hy - c, z),
        (hx - c, hy, z),
        (-hx + c, hy, z),
        (-hx, hy - c, z),
        (-hx, -hy + c, z),
    ]


def bridge_tower():
    """One main tower: battered legs, portal floors, X bracing, saddles and caisson."""
    items = []
    leg_x = 13.8
    # Legs taper from the pier top up to the cable saddles.
    levels = [
        (-55.0, 2.85, 3.85, 0.55),
        (-42.0, 2.75, 3.75, 0.55),
        (-26.0, 2.6, 3.65, 0.52),
        (-13.0, 2.5, 3.55, 0.5),
        (0.0, 2.4, 3.45, 0.48),
        (18.0, 2.3, 3.3, 0.46),
        (39.0, 2.15, 3.1, 0.44),
        (62.0, 2.0, 2.95, 0.42),
        (84.0, 1.9, 2.75, 0.4),
        (104.0, 1.8, 2.55, 0.38),
        (121.0, 1.65, 2.35, 0.34),
        (126.0, 1.55, 2.2, 0.32),
    ]
    for side in (-1, 1):
        rings = []
        for z, hx, hy, cut in levels:
            ring = chamfer_ring(hx, hy, cut, z)
            rings.append([(side * leg_x + x, y, zz) for x, y, zz in ring])
        items.append(tinted(loft(rings, stone(), True, 26), BRIDGE_RED))
        # Lift bands and cover plates make the steelwork read as riveted plates.
        for index, (z, hx, hy, cut) in enumerate(levels[1:-1]):
            band = chamfer_ring(hx + 0.11, hy + 0.11, cut, 0)
            rings = [
                [(side * leg_x + x, y, z - 0.22) for x, y, _ in band],
                [(side * leg_x + x, y, z + 0.22) for x, y, _ in band],
            ]
            items.append(tinted(loft(rings, stone(), True, 26), BRIDGE_RED_DARK))
        # Outer vertical cover strip from the pier to the saddle.
        for y in (-2.4, 2.4):
            items.append(bar_between((side * (leg_x + 2.72), y, -54.0), (side * (leg_x + 1.48), y * 0.7, 125.0), 0.3, 0.55, BRIDGE_RED_DEEP, 0.05))
        # Riveted foot on the pier.
        items.append(block((7.4, 9.4, 2.4), (side * leg_x, 0, -53.8), BRIDGE_GREY_DARK, 0.18))

    # Portal beams, stepped art-deco profiles with recessed panels.
    for z in (-13.0, 39.0, 84.0, 123.0):
        items.append(block((27.6, 5.0, 3.4), (0, 0, z), BRIDGE_RED, 0.16))
        items.append(block((28.8, 5.6, 0.5), (0, 0, z + 1.85), BRIDGE_RED_DARK, 0.12))
        items.append(block((28.8, 5.6, 0.5), (0, 0, z - 1.85), BRIDGE_RED_DARK, 0.12))
        for face in (-1, 1):
            items.append(block((19.5, 0.22, 1.55), (0, face * 2.52, z), BRIDGE_RED_DEEP, 0.05))
            for x in (-7.4, -2.5, 2.5, 7.4):
                items.append(block((0.42, 0.3, 2.2), (x, face * 2.56, z), BRIDGE_RED_DARK, 0.04))
            items.append(block((4.6, 0.34, 2.2), (0, face * 2.62, z), BRIDGE_RED_DARK, 0.08))
        # Haunches under and over the beam at each leg.
        for side in (-1, 1):
            items.append(bar_between((side * (leg_x - 4.4), 0, z - 2.2), (side * leg_x, 0, z - 0.4), 1.1, 3.6, BRIDGE_RED, 0.08))
            items.append(bar_between((side * (leg_x - 3.4), 0, z + 2.2), (side * leg_x, 0, z + 0.4), 1.0, 3.2, BRIDGE_RED, 0.08))

    # X bracing in three bays above the deck and one below it.
    for low, high in ((-50.0, -17.0), (8.0, 37.0), (41.0, 82.0), (86.0, 121.0)):
        inner = 12.1
        for lift in (0.0,):
            items.append(bar_between((-inner, 0, low + lift), (inner, 0, high), 1.05, 1.5, BRIDGE_RED_DARK, 0.09))
            items.append(bar_between((inner, 0, low + lift), (-inner, 0, high), 1.05, 1.5, BRIDGE_RED_DARK, 0.09))
        middle = (low + high) / 2
        items.append(block((2.6, 2.2, 2.6), (0, 0, middle), BRIDGE_RED_DEEP, 0.18))
        for side in (-1, 1):
            for z in (low, high):
                items.append(block((2.4, 4.6, 2.0), (side * (leg_x - 1.3), 0, z), BRIDGE_RED_DEEP, 0.14))

    # Cable saddles and their maintenance walkways on top of each leg.
    for side in (-1, 1):
        items.append(block((3.5, 5.4, 2.5), (side * leg_x, 0, 126.75), BRIDGE_RED_DARK, 0.22))
        items.append(block((4.1, 6.2, 0.42), (side * leg_x, 0, 128.15), BRIDGE_RED, 0.12))
        for y in (-2.3, 2.3):
            items.append(lathe("sheave", [(0.3, 0), (1.05, 0), (1.05, 0.26), (0.3, 0.26)], stone(), 16, "Y", (side * leg_x, y, 129.0)))
        # Rim walkway with railing.
        ring = chamfer_ring(3.1, 4.3, 0.8, 0)
        for x, y, _ in ring:
            items.append(block((0.09, 0.09, 1.35), (side * leg_x + x, y, 128.8), BRIDGE_RED_DARK, 0.02))
        for level in (128.55, 129.4):
            points = [(side * leg_x + x, y, level) for x, y, _ in ring]
            items.append(rod(points + [points[0]], 0.045, BRIDGE_RED_DARK, 5))

    # Concrete caisson and pier top below the deck.
    sections = [
        (-78.0, 21.5, 12.8, 4.4),
        (-74.0, 20.6, 12.2, 4.2),
        (-64.0, 19.8, 11.5, 4.0),
        (-56.5, 19.2, 11.0, 3.8),
    ]
    rings = [chamfer_ring(hx, hy, cut, z) for z, hx, hy, cut in sections]
    items.append(tinted(loft(rings, stone(), True, 20), BRIDGE_GREY))
    items.append(block((40.4, 25.4, 1.3), (0, 0, -55.0), BRIDGE_GREY_PALE, 0.2))
    # Formwork bands and buttress ribs.
    for z in (-73.0, -67.0, -61.0):
        items.append(block((39.4, 24.4, 0.42), (0, 0, z), BRIDGE_GREY_DARK, 0.08))
    for face in (-1, 1):
        for x in (-15.5, -9.2, -3.1, 3.1, 9.2, 15.5):
            items.append(block((1.5, 0.75, 20.5), (x, face * 10.6, -67.0), BRIDGE_GREY_DARK, 0.1))
        items.append(block((22.0, 0.5, 1.6), (0, face * 11.8, -57.2), BRIDGE_GREY_PALE, 0.1))
    for side in (-1, 1):
        for y in (-3.2, 3.2):
            items.append(block((1.3, 0.9, 20.5), (side * 19.5, y, -67.0), BRIDGE_GREY_DARK, 0.1))
    return items


def bridge_truss(diagonal_from_top=True):
    """One 11.2 m stiffening-truss panel, centred on its span, with the lower rail deck."""
    items = []
    half = 5.6
    chord_x = 12.6
    top_z, bottom_z = -0.6, -11.1
    for side in (-1, 1):
        x = side * chord_x
        # Built-up chords with flange plates.
        for z in (top_z, bottom_z):
            items.append(block((0.74, 2 * half, 0.86), (x, 0, z), BRIDGE_RED, 0.1))
            for dz in (-0.47, 0.47):
                items.append(block((0.98, 2 * half, 0.14), (x, 0, z + dz), BRIDGE_RED_DARK))
        # Vertical at the back edge of the panel.
        items.append(block((0.68, 0.56, 10.5), (x, -half + 0.28, (top_z + bottom_z) / 2), BRIDGE_RED_DARK, 0.07))
        for z in (top_z, bottom_z):
            items.append(block((1.3, 0.18, 1.5), (x, -half + 0.65, z + (0.75 if z == top_z else -0.75)), BRIDGE_RED_DEEP, 0.06))
        # Alternating diagonals with gusset plates at both ends.
        top_y, bottom_y = (-half + 0.5, half - 0.4) if diagonal_from_top else (half - 0.5, -half + 0.4)
        high_z = top_z - 0.5 if diagonal_from_top else bottom_z + 0.5
        low_z = bottom_z + 0.5 if diagonal_from_top else top_z - 0.5
        items.append(bar_between((x, top_y, high_z), (x, bottom_y, low_z), 0.42, 0.56, BRIDGE_RED, 0.06))
        items.append(block((0.16, 1.5, 1.5), (x, top_y + (0.35 if diagonal_from_top else -0.35), top_z + (0.9 if diagonal_from_top else -0.9)), BRIDGE_RED_DEEP, 0.05))
        items.append(block((0.16, 1.5, 1.5), (x, bottom_y + (-0.35 if diagonal_from_top else 0.35), bottom_z + (-0.9 if diagonal_from_top else 0.9)), BRIDGE_RED_DEEP, 0.05))
    # Floor beam at the panel joint.
    items.append(block((2 * chord_x + 0.9, 0.62, 0.86), (0, -half + 0.28, bottom_z), BRIDGE_RED_DARK, 0.08))
    for side in (-1, 1):
        items.append(bar_between((side * (chord_x - 0.4), -half + 0.28, bottom_z), (side * 12.0, -half + 2.0, bottom_z + 0.5), 0.4, 0.5, BRIDGE_RED_DARK, 0.05))
    # Lower rail deck on its stringers, with rails and sleepers.
    items.append(block((18.0, 2 * half, 0.34), (0, 0, -10.45), BRIDGE_GREY_DARK))
    for x in (-6.6, -3.3, 0.0, 3.3, 6.6):
        items.append(block((0.34, 2 * half, 0.52), (x, 0, -10.89), BRIDGE_GREY))
    for track in (-3.2, 3.2):
        for dx in (-0.835, 0.835):
            items.append(block((0.09, 2 * half, 0.16), (track + dx, 0, -10.16), BRIDGE_STEEL))
        for k in range(8):
            y = -half + 0.7 + k * 1.4
            items.append(block((2.0, 0.24, 0.08), (track, y, -10.25), "#5f574d"))
    # Bottom lateral cross bracing under the deck.
    items.append(bar_between((-chord_x, -half + 0.28, bottom_z), (chord_x, half - 0.28, bottom_z), 0.24, 0.32, BRIDGE_RED_DARK, 0.04))
    if diagonal_from_top:
        items.append(bar_between((chord_x, -half + 0.28, bottom_z), (-chord_x, half - 0.28, bottom_z), 0.24, 0.32, BRIDGE_RED_DARK, 0.04))
    return items


def bridge_anchorage():
    """Concrete cable anchorage under the deck at each end of the suspension span."""
    items = []
    sections = [
        (-30.0, 21.0, 14.0, 3.6),
        (-18.0, 20.4, 13.6, 3.5),
        (-6.0, 19.6, 12.8, 3.3),
        (-1.4, 19.0, 12.0, 3.1),
        (1.8, 17.6, 10.8, 2.8),
    ]
    rings = [chamfer_ring(hx, hy, cut, z) for z, hx, hy, cut in sections]
    items.append(tinted(loft(rings, stone(), True, 20), BRIDGE_GREY))
    items.append(block((36.4, 22.8, 1.0), (0, 0, 2.3), BRIDGE_GREY_PALE, 0.18))
    for z in (-25.0, -19.0, -13.0, -7.0):
        items.append(block((41.2, 27.2, 0.42), (0, 0, z), BRIDGE_GREY_DARK, 0.08))
    # Stepped buttresses on the two long faces.
    for face in (-1, 1):
        for x in (-14.0, -7.0, 0.0, 7.0, 14.0):
            for step, (w, h, y) in enumerate(((2.4, 8.6, 12.4), (1.9, 7.0, 13.0), (1.4, 5.2, 13.5))):
                items.append(block((w, 1.1, h), (x, face * y, -24.0 + h / 2 + step * 0), BRIDGE_GREY_DARK, 0.12))
        items.append(block((34.0, 0.7, 2.4), (0, face * 12.2, 1.0), BRIDGE_GREY_DARK, 0.12))
    # Cable sockets and steel anchor frames on top, where the main cables tie down.
    for side in (-1, 1):
        items.append(block((3.6, 5.0, 2.4), (side * 13.8, 0, 3.6), BRIDGE_RED_DARK, 0.2))
        items.append(block((4.4, 5.8, 0.45), (side * 13.8, 0, 5.0), BRIDGE_RED, 0.12))
        for y in (-1.7, 0, 1.7):
            items.append(lathe("socket", [(0.45, 0), (1.15, 0), (1.15, 0.4), (0.45, 0.4)], stone(), 16, "Y", (side * 13.8, y, 5.6)))
        items.append(bar_between((side * 13.8, 2.6, 4.4), (side * 13.8, 9.0, 2.6), 0.5, 0.6, BRIDGE_RED, 0.06))
    # Parapet posts and rails around the deck-level platform.
    outline = chamfer_ring(17.2, 10.4, 2.6, 0)
    for x, y, _ in outline:
        items.append(block((0.12, 0.12, 1.25), (x, y, 3.4), BRIDGE_PAINT, 0.02))
    for level in (3.25, 4.0):
        points = [(x, y, level) for x, y, _ in outline]
        items.append(rod(points + [points[0]], 0.055, BRIDGE_PAINT, 5))
    return items


def bridge_pier():
    """Twin-column approach viaduct pier, origin on the deck at its centre."""
    items = []
    # Hammerhead crosshead with haunches.
    rings = [
        chamfer_ring(7.6, 2.5, 0.6, -0.9),
        chamfer_ring(7.4, 2.4, 0.6, -1.8),
        chamfer_ring(5.6, 2.2, 0.5, -3.4),
        chamfer_ring(4.9, 2.1, 0.5, -5.1),
    ]
    items.append(tinted(loft(rings, stone(), True, 20), BRIDGE_GREY))
    items.append(block((15.6, 5.4, 0.5), (0, 0, -1.0), BRIDGE_GREY_PALE, 0.12))
    for side in (-1, 1):
        # Battered column from the crosshead down into the ground.
        levels = [(-5.1, 1.6, 2.3, 0.35), (-18.0, 1.65, 2.35, 0.35), (-38.0, 1.75, 2.45, 0.38), (-58.0, 1.85, 2.55, 0.4), (-62.0, 1.95, 2.7, 0.42)]
        rings = [[(side * 4.2 + x, y, z) for x, y, z in chamfer_ring(hx, hy, cut, z)] for z, hx, hy, cut in levels]
        items.append(tinted(loft(rings, stone(), True, 20), BRIDGE_GREY))
        for z in (-14.0, -30.0, -46.0):
            items.append(block((3.8, 5.3, 0.5), (side * 4.2, 0, z), BRIDGE_GREY_DARK, 0.1))
        items.append(block((4.6, 6.0, 1.2), (side * 4.2, 0, -61.4), BRIDGE_GREY_DARK, 0.16))
    # Tie beam between the columns.
    items.append(block((11.4, 2.6, 1.4), (0, 0, -24.0), BRIDGE_GREY_DARK, 0.16))
    return items


# --- Castelo de São Jorge ---------------------------------------------------------
# The curtain wall follows the mapped OSM outline (relation/19072300 and the outer
# wall way/27022973, © OpenStreetMap contributors, ODbL 1.0), in Blender axes
# relative to CASTLE_CENTRE: +X east, +Y north, +Z up.

CASTLE_STONE = "#bcae93"
CASTLE_PALE = "#d0c3a8"
CASTLE_SHADE = "#9d9078"
CASTLE_DEEP = "#877b66"
CASTLE_DARK = "#2e2a24"
CASTLE_CLAY = "#a8573a"
CASTLE_GRAVEL = "#b9ad94"
CASTLE_GREEN = "#1f6b3a"
CASTLE_RED = "#c22c2c"

CASTLE_OUTER = [
    (0.49, 37.58), (-0.0, 38.87), (-0.4, 39.94), (-7.98, 40.81), (-14.18, 41.51),
    (-16.87, 41.24), (-19.78, 39.94), (-24.14, 35.05), (-26.09, 33.05), (-27.73, 31.34),
    (-29.93, 28.78), (-31.24, 24.65), (-34.26, 10.26), (-34.83, 5.96), (-35.46, -3.37),
    (-35.93, -8.41), (-37.57, -19.07), (-32.75, -19.96), (-17.36, -21.71), (-9.11, -21.68),
    (-3.6, -21.59), (0.79, -21.5), (2.15, -21.36), (23.02, -18.98), (25.29, -18.74),
    (25.12, -17.14), (24.92, -15.4), (27.59, -15.11), (27.64, -4.01), (27.67, 4.77),
    (25.21, 4.73), (25.08, 13.75), (27.28, 13.78), (26.9, 29.38), (26.95, 33.28),
    (13.16, 37.54), (6.08, 39.08), (5.86, 38.14), (5.58, 36.94),
]

CASTLE_KEEP_AT = (-2.0, 18.3)


def castle_area(ring):
    return sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring))) / 2


def inward_of(a, b, ccw):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy) or 1.0
    return (dy / length, -dx / length) if ccw else (-dy / length, dx / length)


def wall_segment(a, b, thickness, z0, z1, color, ccw=True, bevel=0.1):
    """One straight stretch of wall whose outer face runs a→b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 0.2:
        return None
    nx, ny = inward_of(a, b, ccw)
    cx = (a[0] + b[0]) / 2 + nx * thickness / 2
    cy = (a[1] + b[1]) / 2 + ny * thickness / 2
    yaw = math.atan2(dy, dx)
    return block((length + 0.55, thickness, z1 - z0), (cx, cy, (z0 + z1) / 2), color, bevel, Matrix.Rotation(yaw, 4, "Z"))


def merlons_edge(a, b, z, inward, color, spacing=2.3, height=1.15, depth=0.52, width=0.68):
    """Crenellation blocks along the outer face of a wall edge at height z."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 1.0:
        return []
    yaw = math.atan2(dy, dx)
    turn = Matrix.Rotation(yaw, 4, "Z")
    count = max(1, int(round(length / spacing)))
    items = []
    for k in range(count):
        t = (k + 0.5) / count
        px = a[0] + dx * t + inward[0] * (depth / 2 + 0.02)
        py = a[1] + dy * t + inward[1] * (depth / 2 + 0.02)
        items.append(block((width, depth, height), (px, py, z + height / 2), color, 0.0, turn))
    return items


def slits_edge(a, b, z, inward, spacing=5.2, height=1.15):
    """Arrow loops cut dark into the outer wall face."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 2.0:
        return []
    yaw = math.atan2(dy, dx)
    turn = Matrix.Rotation(yaw, 4, "Z")
    count = max(1, int(length / spacing))
    items = []
    for k in range(count):
        t = (k + 0.5) / count
        px = a[0] + dx * t + inward[0] * 0.03
        py = a[1] + dy * t + inward[1] * 0.03
        items.append(block((0.22, 0.09, height), (px, py, z), CASTLE_DARK, 0.0, turn))
        items.append(block((0.42, 0.14, 0.17), (px + inward[0] * 0.02, py + inward[1] * 0.02, z + height / 2 + 0.08), CASTLE_PALE, 0.0, turn))
    return items


def corbels_edge(a, b, z, inward, spacing=1.7):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 1.2:
        return []
    yaw = math.atan2(dy, dx)
    turn = Matrix.Rotation(yaw, 4, "Z")
    count = max(1, int(length / spacing))
    items = []
    for k in range(count):
        t = (k + 0.5) / count
        px = a[0] + dx * t + inward[0] * 0.16
        py = a[1] + dy * t + inward[1] * 0.16
        items.append(block((0.3, 0.42, 0.42), (px, py, z), CASTLE_PALE, 0.0, turn))
    return items


def castle_tower_items(cx, cy, half, top_z, yaw=0.0, base_z=-8.0, color=CASTLE_STONE, keep=False):
    """A square stone tower with a battered body and crenellated parapet."""
    items = []
    turn = Matrix.Rotation(yaw, 4, "Z")

    def local(lx, ly):
        return (
            cx + lx * math.cos(yaw) - ly * math.sin(yaw),
            cy + lx * math.sin(yaw) + ly * math.cos(yaw),
        )

    def lb(sx, sy, sz, lx, ly, z, tone, bevel=0.06, spin=0.0):
        x, y = local(lx, ly)
        return block((sx, sy, sz), (x, y, z), tone, bevel, turn @ Matrix.Rotation(spin, 4, "Z"))

    def spin_xy(u, v, spin):
        return (u * math.cos(spin) - v * math.sin(spin), u * math.sin(spin) + v * math.cos(spin))

    # Battered body lofted between chamfered square rings.
    rings = []
    for z, grow, cut in ((base_z, 0.45, 0.85), (top_z - 4.0, 0.12, 0.7), (top_z, 0.0, 0.6)):
        ring = chamfer_ring(half + grow, half + grow, cut, z)
        rings.append([(*local(x, y), zz) for x, y, zz in ring])
    items.append(tinted(loft(rings, stone(), True, 20), color))
    # Plinth, string course and corbelled parapet ledge.
    items.append(lb(2 * half + 1.0, 2 * half + 1.0, 1.5, 0, 0, base_z + 0.75, CASTLE_SHADE, 0.14))
    items.append(lb(2 * half + 0.45, 2 * half + 0.45, 0.38, 0, 0, top_z - 3.8, CASTLE_PALE, 0.06))
    items.append(lb(2 * half + 0.75, 2 * half + 0.75, 0.42, 0, 0, top_z - 0.88, CASTLE_PALE, 0.08))
    # Four parapet walls with merlons and corbels.
    for k in range(4):
        spin = k * math.pi / 2
        ux, uy = spin_xy(0, half - 0.32, spin)
        items.append(lb(2 * half + 0.5, 0.62, 0.86, ux, uy, top_z + 0.43, CASTLE_PALE, 0.06, spin))
        count = max(2, int(round((2 * half) / 2.2)))
        for m in range(count):
            u = -half + (m + 0.5) * (2 * half / count)
            mx, my = spin_xy(u, half - 0.34, spin)
            items.append(lb(0.68, 0.5, 0.86, mx, my, top_z + 1.29, CASTLE_PALE, 0.0, spin))
        # Corbels under the parapet on the outside face.
        for m in range(max(2, int(2 * half / 1.6))):
            u = -half + (m + 0.5) * (2 * half / max(2, int(2 * half / 1.6)))
            mx, my = spin_xy(u, half - 0.04, spin)
            items.append(lb(0.28, 0.34, 0.4, mx, my, top_z - 1.18, CASTLE_SHADE, 0.0, spin))
        # Arrow loops on each face.
        rows = (-3.5, 4.6) if keep else (2.4,)
        for z in rows:
            if z > top_z - 4.5:
                continue
            for u in ((0.0,) if keep else (0.0,)):
                mx, my = spin_xy(u, half - 0.02, spin)
                items.append(lb(0.24, 0.1, 1.25, mx, my, z, CASTLE_DARK, 0.0, spin))
                items.append(lb(0.44, 0.16, 0.16, mx, my, z + 0.7, CASTLE_PALE, 0.0, spin))
    if keep:
        # Tall arched windows over the south face and a doorway at the foot.
        for u in (-half * 0.42, half * 0.42):
            x, y = local(u, -half + 0.03)
            items.append(block((1.05, 0.16, 2.5), (x, y, top_z - 6.2), CASTLE_DARK, 0.02, turn))
            items.append(block((1.45, 0.24, 0.3), (x, y - 0.03, top_z - 4.82), CASTLE_PALE, 0.04, turn))
            items.append(block((1.25, 0.22, 0.26), (x, y - 0.03, top_z - 7.52), CASTLE_PALE, 0.04, turn))
        x, y = local(0, -half - 0.02)
        door = [(u, v) for u, v in arch(2.5, 3.2, 1.15, 8, base=-7.0)]
        items.append(prism([(x + u, z) for u, z in door], y - 0.16, y + 0.04, CASTLE_DARK))
        items.append(band([(x + u, z) for u, z in arch(2.95, 3.3, 1.4, 8, base=-7.0)], 0.3, y - 0.2, y + 0.02, CASTLE_PALE))
        # Corner bartizans on corbels, each with a stone cone.
        for sx in (-1, 1):
            for sy in (-1, 1):
                bx, by = local(sx * (half - 0.25), sy * (half - 0.25))
                items.append(tinted(lathe("bartizan", [(0.12, 0), (0.62, 0.75), (1.02, 1.15), (1.0, 3.6), (1.12, 3.72), (1.12, 4.05), (0.12, 4.25)], stone(), 12, "Z", (bx, by, top_z - 4.3)), CASTLE_PALE))
                items.append(tinted(lathe("cone", [(1.24, 0), (0.12, 2.5), (0.01, 2.8)], stone(), 12, "Z", (bx, by, top_z - 0.25)), CASTLE_CLAY))
                items.append(block((0.16, 0.16, 0.9), (bx, by, top_z + 2.85), CASTLE_DEEP, 0.0))
        # Original two-field banner on a staff at the keep top.
        x, y = local(0, 0)
        items.append(block((0.13, 0.13, 7.4), (x, y, top_z + 5.3), CASTLE_PALE, 0.02))
        items.append(block((2.1, 0.07, 1.5), (x + 1.15, y, top_z + 8.1), CASTLE_GREEN, 0.02))
        items.append(block((2.0, 0.07, 1.5), (x + 3.22, y, top_z + 8.1), CASTLE_RED, 0.02))
        items.append(block((0.34, 0.14, 0.34), (x, y, top_z + 9.1), CASTLE_PALE, 0.04))
    return items


def castelo():
    """Castelo de São Jorge: mapped curtain wall, barbican, towers, gate and keep."""
    items = []
    ccw = castle_area(CASTLE_OUTER) > 0
    top = 10.8
    base_z = -9.0
    thickness = 4.6
    # Ground of the bailey so the courtyard is walkable and paved.
    from mathutils.geometry import tessellate_polygon

    ground = [Vector((x, y, 0.12)) for x, y in CASTLE_OUTER]
    for tri in tessellate_polygon([ground]):
        pts = [CASTLE_OUTER[i] for i in tri]
        cross = (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0])
        ring = pts if cross > 0 else pts[::-1]
        top_verts = [(p[0], p[1], 0.12) for p in ring]
        items.append(tinted(kit.from_data("bailey", top_verts, [(0, 1, 2)], stone(), False), CASTLE_GRAVEL))
    # Curtain wall segments with crenellations, arrow loops and corbel bands.
    for i in range(len(CASTLE_OUTER)):
        a = CASTLE_OUTER[i]
        b = CASTLE_OUTER[(i + 1) % len(CASTLE_OUTER)]
        inward = inward_of(a, b, ccw)
        items.append(wall_segment(a, b, thickness, base_z, top, CASTLE_STONE, ccw))
        items.append(wall_segment(a, b, 0.36, top, top + 0.42, CASTLE_PALE, ccw, 0.0))
        # Battered plinth, string course and a buttress at each bend.
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        yaw = math.atan2(b[1] - a[1], b[0] - a[0])
        out = (-inward[0], -inward[1])
        mx = (a[0] + b[0]) / 2 + out[0] * 0.28 + inward[0] * 0.3
        my = (a[1] + b[1]) / 2 + out[1] * 0.28 + inward[1] * 0.3
        items.append(block((length + 0.5, 0.7, 1.9), (mx, my, 1.15), CASTLE_SHADE, 0.1, Matrix.Rotation(yaw, 4, "Z")))
        sx = (a[0] + b[0]) / 2 + out[0] * 0.2 + inward[0] * 0.14
        sy = (a[1] + b[1]) / 2 + out[1] * 0.2 + inward[1] * 0.14
        items.append(block((length, 0.34, 0.36), (sx, sy, 6.35), CASTLE_PALE, 0.05, Matrix.Rotation(yaw, 4, "Z")))
        items.append(block((1.3, 1.25, top - base_z + 0.4), (a[0] + inward[0] * 0.55, a[1] + inward[1] * 0.55, (top + base_z) / 2), CASTLE_SHADE, 0.12, Matrix.Rotation(yaw, 4, "Z")))
        items += merlons_edge(a, b, top + 0.42, inward, CASTLE_PALE)
        items += slits_edge(a, b, 5.2, inward)
        items += corbels_edge(a, b, top - 0.55, inward)
    # Towers set into the wall at the main bends.
    for (vx, vy), half, height in (
        ((-34.6, 9.6), 4.1, 13.6),
        ((-36.1, -18.4), 4.2, 14.6),
        ((24.2, -17.6), 4.1, 15.0),
        ((26.4, -4.2), 3.7, 14.0),
        ((25.9, 28.6), 4.0, 14.4),
        ((-18.6, 39.0), 3.8, 13.2),
        ((-8.2, -21.3), 3.6, 13.0),
    ):
        cx = vx + (CASTLE_KEEP_AT[0] - vx) * 0.035
        cy = vy + (CASTLE_KEEP_AT[1] - vy) * 0.035
        items += castle_tower_items(cx, cy, half, height, base_z=base_z - 1.0)
    # Keep (Torre de Menagem) on the mapped tower footprint inside the bailey.
    items += castle_tower_items(*CASTLE_KEEP_AT, 5.5, 21.5, base_z=base_z - 1.0, color="#c4b69a", keep=True)
    # South gatehouse facing the city, with flanking towers and a stair down the hill.
    gx = 5.6
    for tx in (1.4, 9.8):
        items += castle_tower_items(tx, -21.4, 2.8, 12.7, base_z=base_z - 1.0, color="#b6a98f")
    items.append(block((7.6, 3.6, 19.5), (gx, -22.0, 0.75), CASTLE_STONE, 0.16))
    items.append(block((8.4, 4.1, 0.5), (gx, -22.0, 6.35), CASTLE_PALE, 0.1))
    items.append(block((8.0, 3.8, 0.86), (gx, -22.1, 10.93), CASTLE_PALE, 0.08))
    for k in range(3):
        items.append(block((0.75, 0.6, 0.86), (gx - 2.2 + k * 2.2, -23.75, 11.79), CASTLE_PALE, 0.0))
    gate = arch(4.3, 3.3, 1.55, 10, base=-6.6)
    items.append(prism([(gx + u, z) for u, z in gate], -23.92, -23.74, CASTLE_DARK))
    items.append(band([(gx + u, z) for u, z in arch(4.8, 3.4, 1.8, 10, base=-6.6)], 0.36, -24.02, -23.7, CASTLE_PALE))
    for k in range(5):
        bx = gx - 1.7 + k * 0.85
        items.append(block((0.11, 0.12, 4.6), (bx, -23.86, -2.1), CASTLE_DEEP, 0.0))
    for z in (-0.6, -2.2, -3.8):
        items.append(block((3.8, 0.12, 0.12), (gx, -23.86, z), CASTLE_DEEP, 0.0))
    # Stair down the slope through the barbican gate.
    for k in range(10):
        step_top = -0.38 * k
        sy = -24.4 - 1.08 * k
        items.append(block((5.0, 1.22, step_top + 10.0), (gx, sy, (step_top - 10.0) / 2), CASTLE_SHADE if k % 2 else CASTLE_PALE, 0.08))
    for side in (-1, 1):
        items.append(block((0.55, 11.0, 1.15), (gx + side * 2.75, -29.5, -1.9), CASTLE_STONE, 0.08))
    # Outer barbican wall along the south face and the lower east return.
    def ribbon(points, thick, wall_top, color=CASTLE_STONE, both=True):
        made = []
        for a, b in zip(points, points[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy)
            if length < 0.5:
                continue
            yaw = math.atan2(dy, dx)
            turn = Matrix.Rotation(yaw, 4, "Z")
            nx, ny = dy / length, -dx / length
            cx, cy = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            made.append(block((length + 0.6, thick, wall_top - base_z), (cx, cy, (wall_top + base_z) / 2), color, 0.12, turn))
            inward = (nx, ny) if nx * (0 - cx) + ny * (0 - cy) > 0 else (-nx, -ny)
            made.append(block((length + 0.4, thick + 0.2, 0.42), (cx + inward[0] * 0.04, cy + inward[1] * 0.04, wall_top + 0.21), CASTLE_PALE, 0.05, turn))
            made += merlons_edge(a, b, wall_top + 0.42, inward, CASTLE_PALE)
            if both:
                made += slits_edge(a, b, wall_top - 5.4, inward, spacing=6.4)
            px, py = a
            made.append(block((thick + 0.5, thick + 0.5, wall_top - base_z + 0.9), (px, py, (wall_top + base_z) / 2 + 0.45), CASTLE_SHADE, 0.1))
        return made

    items += ribbon([(-33.6, -26.4), (-21.0, -28.6), (-9.6, -30.4), (-0.6, -30.6)], 3.2, 6.6)
    items += ribbon([(11.8, -29.0), (21.9, -26.7), (36.6, -25.8)], 3.2, 6.6)
    items += ribbon([(36.6, -25.8), (35.7, -16.0), (34.3, -7.8), (33.9, 12.0), (33.9, 29.2)], 3.1, 6.6)
    # Inner bailey details: stone cistern, a low ruin wall and a garden terrace.
    items.append(tinted(lathe("cistern", [(2.3, 0.05), (2.3, 0.75), (2.0, 0.95), (1.72, 0.95), (1.72, 0.05)], stone(), 20, "Z", (-9.5, 2.5, 0)), CASTLE_PALE))
    items.append(tinted(lathe("water", [(1.66, 0.35), (1.66, 0.62), (0.0, 0.62)], stone(), 20, "Z", (-9.5, 2.5, 0)), "#35565c"))
    items.append(block((16.5, 0.9, 1.9), (-16.0, 12.4, 1.15), CASTLE_SHADE, 0.1))
    items.append(block((0.9, 11.0, 1.6), (-24.0, 17.4, 1.0), CASTLE_SHADE, 0.1))
    items.append(block((9.0, 6.4, 0.12), (13.6, 6.0, 0.16), "#7a8654", 0.04))
    items.append(block((9.6, 7.0, 0.1), (13.6, 6.0, 0.1), CASTLE_GRAVEL, 0.04))
    items.append(block((4.2, 25.0, 0.1), (2.0, 2.0, 0.19), CASTLE_PALE, 0.04))
    return items


def castelo_tower():
    """A standalone defensive tower, origin at the centre of its footprint."""
    return castle_tower_items(0, 0, 4.8, 12.8, base_z=-4.0, color=CASTLE_STONE)


def castelo_belltower():
    """Whitewashed bell tower with a terracotta pyramid roof, origin at its foot."""
    items = []
    half = 2.8
    height = 12.4
    body_rings = [
        [(x, y, 0.0) for x, y, _ in chamfer_ring(half + 0.25, half + 0.25, 0.3, 0)],
        [(x, y, height) for x, y, _ in chamfer_ring(half, half, 0.25, 0)],
    ]
    items.append(tinted(loft(body_rings, stone(), True, 20), "#ece3d0"))
    items.append(block((2 * half + 0.5, 2 * half + 0.5, 0.6), (0, 0, height - 0.5), CASTLE_PALE, 0.1))
    for k in range(4):
        spin = k * math.pi / 2
        for u in (-1.15, 1.15):
            lx = u * math.cos(spin) - (half - 0.02) * math.sin(spin)
            ly = u * math.sin(spin) + (half - 0.02) * math.cos(spin)
            items.append(block((0.95, 0.14, 2.1), (lx, ly, height - 2.6), CASTLE_DARK, 0.02, Matrix.Rotation(spin, 4, "Z")))
            items.append(block((1.25, 0.2, 0.24), (lx, ly, height - 1.44), CASTLE_PALE, 0.03, Matrix.Rotation(spin, 4, "Z")))
    # Corner pilasters.
    for sx in (-1, 1):
        for sy in (-1, 1):
            items.append(block((0.42, 0.42, height - 0.6), (sx * half, sy * half, (height - 0.6) / 2), CASTLE_PALE, 0.04))
    # Terracotta pyramid roof and a finial cross.
    apex = 3.8
    roof_rings = [
        [(x, y, height + 0.1) for x, y, _ in chamfer_ring(half + 0.55, half + 0.55, 0.35, 0)],
        [(x, y, height + 0.1 + apex) for x, y, _ in chamfer_ring(0.16, 0.16, 0.05, 0)],
    ]
    items.append(tinted(loft(roof_rings, stone(), True, 30), CASTLE_CLAY))
    items.append(block((0.12, 0.12, 1.5), (0, 0, height + 0.1 + apex + 0.6), CASTLE_PALE, 0.02))
    items.append(block((0.62, 0.12, 0.12), (0, 0, height + 0.1 + apex + 0.95), CASTLE_PALE, 0.02))
    return items


# --------------------------------------------------------------------------------

# name: (parts, reach of the shade, longest edge, far triangles, smallest far piece)
MODELS = {
    "cristo-rei": {"cristo-rei": (cristo, 5.0, 6.0, 5000, 1.5)},
    "padrao": {"padrao": (padrao, 3.0, 3.2, 7000, 0.8)},
    "santa-justa": {"santa-justa": (santa_justa, 1.2, 8.0, 9000, 1.4), "santa-justa-cabin": (lift_cabin, 0.6, 1.0, 0, 0)},
    "jeronimos": {
        "jeronimos-bay": (monastery_bay, 1.2, 3.0, 420, 1.0),
        "jeronimos-church": (church_bay, 1.6, 3.0, 420, 1.0),
        "jeronimos-portal": (portal, 1.4, 2.5, 3000, 0.9),
        "jeronimos-tower": (bell_tower, 2.0, 3.0, 3000, 0.9),
    },
    "bridge": {
        "ponte-tower": (bridge_tower, 16.0, 14.0, 2200, 1.2),
        "ponte-truss-a": (lambda: bridge_truss(True), 6.0, 4.8, 150, 0.55),
        "ponte-truss-b": (lambda: bridge_truss(False), 6.0, 4.8, 150, 0.55),
        "ponte-anchorage": (bridge_anchorage, 10.0, 10.0, 900, 1.0),
        "ponte-pier": (bridge_pier, 10.0, 8.0, 420, 1.0),
    },
    "castle": {
        "castelo": (castelo, 9.0, 9.0, 3200, 0.95),
        "castelo-tower": (castelo_tower, 6.0, 5.0, 500, 0.8),
        "castelo-belltower": (castelo_belltower, 5.0, 4.0, 500, 0.7),
    },
}


def pane(piece):
    """Window glass: thin across the wall. Thinned, it would fade into the stone."""
    spans = sorted(max(v.co[i] for v in piece) - min(v.co[i] for v in piece) for i in range(3))
    return spans[0] < 0.08 and spans[1] > 1.2


def build(name, out, preview=None):
    kit.reset()
    models = []
    for part, (shape, reach, longest, far, smallest) in MODELS[name].items():
        for model in models:
            model.hide_render = True
        items = shape()
        for item in items:
            kit.refine(item, longest)
            if not item.data.color_attributes.get("tint"):
                kit.set_tint(item, srgb(STONE))
        weathered(items, *((0.06, 0.05) if "santa" in part else (0.13, 0.11)))
        whole = kit.join(items, part)
        floor = 0.72 if "portal" in part else 0.38
        ground = None if "bay" in part or "church" in part or name == "bridge" else 0.0
        kit.bake_ao([whole], reach, 40, floor, ground, 1.0)
        if preview:
            low = [min(v.co[i] for v in whole.data.vertices) for i in range(3)]
            high = [max(v.co[i] for v in whole.data.vertices) for i in range(3)]
            size = max(high[i] - low[i] for i in range(3))
            middle = [(a + b) / 2 for a, b in zip(low, high)]
            south = -1 if part == "padrao" else 1
            eye = (middle[0] + size * 0.95, middle[1] + south * size * 1.15, middle[2] + size * 0.05)
            kit.preview(f"{preview}/{part}.png", middle, eye, 35, (720, 900), 12, (48, 0, 150 if south > 0 else 20), baked=True)
        models.append(whole)
        if far:
            models.append(
                simplify(
                    whole,
                    f"{part}-far",
                    far,
                    smallest,
                    spare=pane if name == "jeronimos" else None,
                    relight_longest=0 if name in ("bridge", "castle") else 2.6,
                )
            )
    kit.export(f"{out}/{name}.glb", models)


SKYLINE = {name: build for name in MODELS}
