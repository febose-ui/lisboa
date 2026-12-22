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
    items = [block((2.9, 2.5, 0.16), (0, 0, 0.08), "#4b2f1c"), block((3.0, 2.6, 0.2), (0, 0, 2.95), "#5e3b22", 0.04)]
    for sx in (-1, 1):
        items.append(block((0.1, 2.5, 1.1), (sx * 1.4, 0, 0.6), "#6e4426", 0.02))
        items.append(block((0.05, 2.3, 1.5), (sx * 1.39, 0, 1.95), "#8fa6ad"))
        for y in (-1.2, -0.4, 0.4, 1.2):
            items.append(block((0.13, 0.09, 2.8), (sx * 1.41, y, 1.5), "#5e3b22", 0.02))
    for sy in (-1, 1):
        for x in (-1.0, 1.0):
            items.append(block((0.8, 0.1, 1.1), (x, sy * 1.22, 0.6), "#6e4426", 0.02))
            items.append(block((0.7, 0.05, 1.5), (x, sy * 1.21, 1.95), "#8fa6ad"))
        for x in (-1.4, -0.6, 0.6, 1.4):
            items.append(block((0.09, 0.13, 2.8), (x, sy * 1.22, 1.5), "#5e3b22", 0.02))
        items.append(block((1.1, 0.04, 2.5), (0, sy * 1.2, 1.4), "#a58a52"))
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
        kit.bake_ao([whole], reach, 40, 0.72 if "portal" in part else 0.38, None if "bay" in part or "church" in part else 0.0, 1.0)
        if preview:
            low = [min(v.co[i] for v in whole.data.vertices) for i in range(3)]
            high = [max(v.co[i] for v in whole.data.vertices) for i in range(3)]
            size = max(high[i] - low[i] for i in range(3))
            middle = [(a + b) / 2 for a, b in zip(low, high)]
            south = -1 if part == "padrao" else 1
            eye = (middle[0] + size * 0.95, middle[1] + south * size * 1.15, middle[2] + size * 0.05)
            kit.preview(f"{preview}/{part}.png", middle, eye, 42, (720, 900), 12, (48, 0, 150 if south > 0 else 20))
        models.append(whole)
        if far:
            models.append(simplify(whole, f"{part}-far", far, smallest, spare=pane if name == "jeronimos" else None))
    kit.export(f"{out}/{name}.glb", models)


SKYLINE = {name: build for name in MODELS}
