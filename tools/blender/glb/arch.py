"""The Arco da Rua Augusta: triumphal arch, clock elevation and statuary.

Modelled about its footprint centre with the river front facing -Y (game +Z).
Plan dimensions match src/world/landmarks/arch.ts, whose plain block still
serves as the physics shape.
"""

import math

import bpy
from mathutils import Matrix, Vector

import kit
from far import check, simplify
from kit import ball, blend, limb, material, srgb
from monuments import figure, rough, shade
from pombaline import box, plate, run

HALF, FRONT, BACK = 10.2, -6.92, 8.37
OPENING, SPRING = 4.21, 10.3
ORDER, ATTIC = 16.35, 23.95
COLUMNS = (5.75, 8.35)
OUT = FRONT - 1.05  # column axis


def turned(items):
    """The same work on the Rua Augusta side."""
    for item in items:
        kit.transform(item, Matrix.Translation((0, FRONT + BACK, 0)) @ Matrix.Rotation(math.pi, 4, "Z"))
    return items


def ring(profile, y, mat, steps=34):
    """Moulded arch ring; profile holds (radius beyond the opening, projection)."""
    verts, faces = [], []
    for i in range(steps + 1):
        a = math.pi * i / steps
        for r, d in profile:
            verts.append(((OPENING + r) * math.cos(a), y - d, SPRING + (OPENING + r) * math.sin(a)))
    n = len(profile)
    for i in range(steps):
        for j in range(n - 1):
            faces.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j))
    item = kit.from_data("ring", verts, faces, mat)
    if sum(p.normal.y * p.area for p in item.data.polygons) > 0:
        item.data.flip_normals()
    return kit.smooth_by_angle(item, 30)


def column(x, y, low, high, radius, mat):
    """Fluted composite column: moulded base, swelling shaft, two tiers of leaves."""
    items = [box("block", (radius * 2.9, radius * 2.9, 0.24), (x, y, low + 0.12), mat, 0.03)]
    items.append(kit.lathe("base", [(radius * 1.38, 0.0), (radius * 1.42, 0.1), (radius * 1.36, 0.2), (radius * 1.14, 0.24), (radius * 1.12, 0.32), (radius * 1.24, 0.36), (radius * 1.24, 0.44), (radius * 1.02, 0.5)], mat, 24, "Z", (x, y, low + 0.24), 50))
    bottom, top = low + 0.72, high - 1.12
    flutes, per = 18, 4
    sides = flutes * per
    rows = [(0.0, 1.0, 0.0), (0.03, 1.0, 1.0), (0.35, 1.0, 1.0), (0.7, 0.95, 1.0), (0.96, 0.87, 1.0), (1.0, 0.87, 0.0)]
    verts, faces = [], []
    for t, swell, cut in rows:
        for i in range(sides):
            a = i / sides * math.tau
            groove = (0.0, 0.075, 0.1, 0.075)[i % per] * cut
            r = radius * (swell - groove)
            verts.append((x + r * math.cos(a), y + r * math.sin(a), bottom + (top - bottom) * t))
    for row in range(len(rows) - 1):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((row * sides + i, row * sides + j, (row + 1) * sides + j, (row + 1) * sides + i))
    items.append(kit.smooth_by_angle(kit.from_data("shaft", verts, faces, mat), 28))
    items.append(kit.lathe("bell", [(radius * 0.9, 0), (radius * 1.0, 0.05), (radius * 0.9, 0.1), (radius * 0.86, 0.5), (radius * 1.12, 0.92)], mat, 18, "Z", (x, y, top), 60))
    for tier, (count, foot, length, spread) in enumerate(((8, 0.08, 0.44, 0.2), (8, 0.34, 0.46, 0.27))):
        for i in range(count):
            a = (i + tier * 0.5) / count * math.tau
            d = Vector((math.cos(a), math.sin(a), 0))
            root = Vector((x, y, top + foot)) + d * radius * 0.88
            leaf = kit.tube("leaf", [root, root + d * 0.05 + Vector((0, 0, length * 0.6)), root + d * spread + Vector((0, 0, length)), root + d * (spread + 0.07) + Vector((0, 0, length * 0.82))], [(0.13, 0.03), (0.13, 0.035), (0.085, 0.03), (0.03, 0.02)], mat, 5, tuple(d))
            items.append(kit.smooth_by_angle(leaf, 60))
    for sx in (-1, 1):
        for sy in (-1, 1):
            at = Vector((x + sx * radius * 0.98, y + sy * radius * 0.98, top + 0.86))
            volute = kit.lathe("volute", [(0.0, 0.1), (0.13, 0.08), (0.17, 0.0), (0.13, -0.08), (0.0, -0.1)], mat, 12, "Z", (0, 0, 0), 60)
            kit.transform(volute, Matrix.Translation(at) @ Matrix.Rotation(math.atan2(sy, sx), 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X"))
            items.append(volute)
    items.append(box("abacus", (radius * 2.75, radius * 2.75, 0.2), (x, y, high - 0.1), mat, 0.05))
    return items


def tiers(cx, width, back, front, levels, mat):
    """Stacked mouldings that break forward: (bottom, top, projection, bevel)."""
    items = []
    for i, (low, high, out, bevel) in enumerate(levels):
        w, y0, y1 = width + 2 * out, front - out, back
        lower = levels[i - 1] if i else None
        upper = levels[i + 1] if i + 1 < len(levels) else None
        items.append(kit.moulded_tier(
            (w, y1 - y0, high - low), (cx, (y0 + y1) / 2, (low + high) / 2), mat, bevel, 3.1,
            bottom=low > 0 and not (lower and lower[1] == low and lower[2] - lower[3] >= out),
            top=not (upper and upper[0] == high and upper[2] - upper[3] >= out),
            back=abs(cx) + w / 2 > HALF or abs(cx) - w / 2 < OPENING,
        ))
    return items


ENTABLATURE = [
    (13.95, 14.2, 0.0, 0.03),
    (14.2, 14.5, 0.06, 0.03),
    (14.5, 14.62, 0.16, 0.05),
    (14.62, 15.3, 0.02, 0.02),
    (15.3, 15.46, 0.14, 0.06),
    (15.62, 15.84, 0.5, 0.05),
    (15.84, 16.08, 0.64, 0.1),
    (16.08, 16.35, 0.56, 0.05),
]


def swag(x0, x1, z, y, drop, mat, bead=0.09):
    items = []
    count = 13
    for i in range(count):
        t = i / (count - 1) * 2 - 1
        x = (x0 + x1) / 2 + t * (x1 - x0) / 2
        items.append(ball((x, y, z - drop * (1 - t * t)), bead * (1.5 - 0.7 * abs(t)), 8))
        items[-1].data.materials.append(mat)
    for x in (x0, x1):
        items.append(limb([(x, y, z + 0.1), (x, y - 0.02, z - 0.3), (x, y, z - 0.75)], [bead * 0.9, bead * 1.2, bead * 0.3], 3, 7))
        items[-1].data.materials.append(mat)
    return items


def wings(at, facing, scale, spread=0.55):
    parts = []
    for s in (-1, 1):
        for i in range(7):
            t = i / 6
            root = Vector((s * 0.1, -0.14, 1.32))
            tip = Vector((s * (0.65 + 0.6 * math.sin(t * 2.0)), -0.3 - spread * 0.3, 2.35 - 1.7 * t))
            parts.append(limb([root, root.lerp(tip, 0.45) + Vector((s * 0.16, -0.1, 0.2)), tip], [(0.09, 0.05), (0.12, 0.045), (0.04, 0.03)], 4, 7))
    place = Matrix.Translation(at) @ Matrix.Rotation(facing, 4, "Z") @ Matrix.Scale(scale, 4)
    for part in parts:
        kit.transform(part, place)
    return parts


def crown(mat):
    """Glory rewarding Valour and Genius, about seven metres to the wing tips."""
    base, y, turn = 24.75, -3.6, math.pi
    parts = [
        *figure((0, y, base + 0.8), turn, 2.9, 0.0, (0.72, 0.1, 1.0)),
        *wings((0, y, base + 0.8), turn, 2.9),
        # Glory's other arm, also raised with a wreath.
        limb([(0.52, y - 0.05, base + 4.85), (1.35, y - 0.3, base + 5.1), (2.05, y - 0.4, base + 5.35)], [0.2, 0.16, 0.11], 4, 9),
        ball((0, y, base + 0.45), (1.5, 1.2, 0.55), 18),
        *figure((-2.75, y - 0.2, base), turn + 0.35, 2.15, 0.0, (0.35, 0.35, 0.75)),
        *figure((2.75, y - 0.2, base), turn - 0.35, 2.15, 0.0, (0.35, 0.3, 0.9)),
        limb([(-3.7, y - 0.4, base), (-3.8, y - 0.45, base + 2.0), (-3.75, y - 0.4, base + 4.6)], [0.06, 0.05, 0.03], 3, 7),
        ball((3.5, y - 0.3, base + 0.8), (0.32, 0.6, 0.75), 14),
    ]
    items = [blend(parts, "crown", mat, 0.062, 1, 15000, rough(0.03, 3.4))]
    for x, z in ((-2.12, base + 5.35), (2.12, base + 5.4)):
        loop = [Vector((x + 0.46 * math.cos(a), y - 0.4, z + 0.3 + 0.46 * math.sin(a))) for a in [i / 16 * math.tau for i in range(17)]]
        items.append(kit.tube("wreath", loop, [0.085] * 17, mat, 7, (0, 1, 0), False))
    return items


def standing(x, seed, mat):
    """One of the four heroes over the columns, each with a different attribute."""
    y, base = OUT + 0.15, ORDER + 0.42
    arm = ((0.42, 0.3, 0.75), (0.3, 0.4, 0.95), (0.5, 0.2, 0.55), (0.36, 0.34, 1.1))[seed]
    parts = figure((x, y, base), math.pi + (-0.25 if x < 0 else 0.25), 1.75, 0.0, arm, True)
    if seed in (0, 3):
        parts.append(limb([(x - 0.85, y - 0.5, base), (x - 0.82, y - 0.5, base + 1.6), (x - 0.8, y - 0.5, base + 3.3)], [0.06, 0.05, 0.03], 3, 7))
    if seed == 1:
        parts.append(ball((x - 0.5, y - 0.4, base + 0.45), (0.33, 0.33, 0.42), 12))
    if seed == 2:
        parts.append(ball((x + 0.55, y - 0.35, base + 0.8), (0.36, 0.1, 0.55), 12))
    return [
        blend(parts, "hero", mat, 0.05, 1, 3000, rough(0.022, 5.0, seed)),
        box("plinth", (1.35, 1.35, 0.42), (x, y, ORDER + 0.21), mat, 0.05),
    ]


def river(side, mat):
    """Reclining Tagus and Douro at the outer ends of the cornice."""
    x, y, z = side * 9.75, FRONT + 0.9, ORDER + 0.05
    parts = [
        ball((x, y, z + 0.35), (0.75, 1.5, 0.45), 16),
        limb([(x, y - 0.2, z + 0.6), (x, y + 0.35, z + 1.2), (x, y + 0.55, z + 1.9)], [(0.42, 0.34), (0.44, 0.34), (0.3, 0.24)], 5, 12),
        ball((x, y + 0.5, z + 2.3), (0.23, 0.26, 0.3), 12),
        ball((x, y + 0.36, z + 2.1), (0.17, 0.16, 0.26), 10),
        limb([(x + side * 0.1, y - 0.2, z + 0.75), (x + side * 0.12, y - 0.95, z + 1.15), (x + side * 0.1, y - 1.55, z + 0.35)], [0.3, 0.22, 0.14], 5, 10),
        limb([(x - side * 0.15, y - 0.2, z + 0.7), (x - side * 0.2, y - 1.1, z + 0.75), (x - side * 0.2, y - 1.9, z + 0.3)], [0.28, 0.2, 0.13], 5, 10),
        limb([(x - side * 0.35, y + 0.45, z + 1.75), (x - side * 0.55, y + 0.1, z + 1.3), (x - side * 0.4, y - 0.4, z + 1.2)], [0.15, 0.12, 0.09], 4, 8),
        limb([(x + side * 0.35, y + 0.5, z + 1.75), (x + side * 0.45, y + 0.9, z + 1.2), (x + side * 0.3, y + 1.15, z + 0.7)], [0.15, 0.12, 0.1], 4, 8),
        ball((x, y + 1.15, z + 0.55), (0.42, 0.5, 0.42), 14),
    ]
    return blend(parts, "river", mat, 0.055, 1, 2600, rough(0.03, 4.0, side))


def fame(side, mat):
    """Winged Fame in the spandrel, lying along the archivolt."""
    parts = [*figure((0, 0, 0), math.pi, 1.0, 0.0, (0.5, 0.1, 0.85)), *wings((0, 0, 0.75), math.pi, 0.5, 0.0)]
    place = (
        Matrix.Translation((side * 4.78, FRONT - 0.3, 12.2))
        @ Matrix.Rotation(-side * 0.62, 4, "Y")
        @ Matrix.Diagonal((side, 0.6, 1, 1))
    )
    for part in parts:
        kit.transform(part, place)
        if side < 0:
            part.data.flip_normals()
    return blend(parts, "fame", mat, 0.036, 1, 1700, rough(0.015, 6.0))


def arms(mat, y):
    """Crowned shield with the five quinas between palms."""
    z = 21.75
    shield = [(-1.05, z + 0.95), (1.05, z + 0.95), (1.05, z - 0.25), (0.8, z - 0.85), (0.0, z - 1.35), (-0.8, z - 0.85), (-1.05, z - 0.25)]
    inner = [(x * 0.74, z + (zz - z) * 0.74 + 0.02) for x, zz in shield]
    items = [plate("shield", shield, [], y - 0.42, y, mat), plate("field", inner, [], y - 0.5, y - 0.4, mat)]
    for px, pz in ((0, 0.42), (-0.36, 0.08), (0, 0.06), (0.36, 0.08), (0, -0.32)):
        items.append(box("quina", (0.24, 0.1, 0.27), (px, y - 0.53, z + pz), mat, 0.03))
    parts = [limb([(-0.75, y - 0.3, z + 1.1), (0, y - 0.45, z + 1.2), (0.75, y - 0.3, z + 1.1)], [0.14, 0.15, 0.14], 5, 8)]
    for i in range(5):
        t = (i - 2) / 2
        parts.append(limb([(t * 0.72, y - 0.38, z + 1.15), (t * 0.92, y - 0.38, z + 1.65), (0, y - 0.38, z + 2.0)], [0.075, 0.085, 0.07], 4, 7))
    parts.append(ball((0, y - 0.38, z + 2.12), 0.14, 10))
    for s in (-1, 1):
        for i in range(12):
            t = i / 11
            c = Vector((s * (0.5 + 1.75 * math.sin(t * 1.9)), y - 0.2, z - 1.45 + 2.5 * t))
            for lean in (-0.6, 0.5):
                parts.append(ball(c, (0.1, 0.07, 0.34), 8, Matrix.Rotation(s * (0.55 + lean), 4, "Y")))
    items.append(blend(parts, "palms", mat, 0.045, 1, 3400))
    return items


def clock(mats):
    """The clock that faces Rua Augusta, authored on the front plane then turned."""
    stone, dark, dial = mats["stone"], mats["dark"], mats["dial"]
    y, z = FRONT + 0.1, 20.0
    items = []

    def disc(profile, mat):
        item = kit.lathe("disc", profile, mat, 48, "Z", (0, 0, 0), 40)
        items.append(kit.transform(item, Matrix.Translation((0, y, z)) @ Matrix.Rotation(math.pi / 2, 4, "X")))

    disc([(2.2, 0.0), (2.2, 0.22), (2.32, 0.34), (2.62, 0.34), (2.78, 0.2), (2.84, 0.0)], stone)
    disc([(0.0, 0.1), (2.22, 0.1)], dial)
    disc([(1.98, 0.115), (2.1, 0.115)], dark)
    for i in range(60):
        a = i / 60 * math.tau
        long = 0.42 if i % 5 == 0 else 0.12
        r = 1.92 - long / 2
        mark = box("mark", (0.11 if i % 5 == 0 else 0.035, 0.03, long), (0, 0, 0), dark)
        items.append(kit.transform(mark, Matrix.Translation((r * math.sin(a), y - 0.12, z + r * math.cos(a))) @ Matrix.Rotation(a, 4, "Y")))
    for a, length, wide in ((-1.04, 1.05, 0.15), (0.87, 1.6, 0.1)):
        hand = plate("hand", [(-wide / 2, -0.3), (wide / 2, -0.3), (wide * 0.7, length * 0.6), (0, length), (-wide * 0.7, length * 0.6)], [], -0.03, 0.0, dark)
        items.append(kit.transform(hand, Matrix.Translation((0, y - 0.15, z)) @ Matrix.Rotation(a, 4, "Y")))
    items += swag(-5.4, -3.1, z + 1.3, y - 0.12, 0.8, stone, 0.13)
    items += swag(3.1, 5.4, z + 1.3, y - 0.12, 0.8, stone, 0.13)
    return items


def lettering(piece):
    """The inscription stays readable from across the square."""
    z = piece[0].co.z
    return 18.0 < z < 19.8 and piece[0].co.y < 0 and abs(piece[0].co.x) < 5.2


def build(name, out, preview=None):
    kit.reset()
    mats = {
        "stone": material("stone", srgb("#f3e8d2"), 0.84),
        "dark": material("ink", srgb("#2a2621"), 0.6),
        "dial": material("dial", srgb("#fffaf0"), 0.5),
        "panel": material("panel", srgb("#ddcfb4"), 0.86),
    }
    stone = mats["stone"]
    items = []
    arch = [(OPENING * math.cos(math.pi * i / 32), SPRING + OPENING * math.sin(math.pi * i / 32)) for i in range(33)]
    outline = [(-HALF, 0), (-OPENING, 0), *reversed(arch), (OPENING, 0), (HALF, 0), (HALF, ORDER), (-HALF, ORDER)]
    items.append(kit.refine(plate("mass", outline, [], FRONT, BACK, stone), 1.7))
    # Coffered barrel vault: ribs across, bands along.
    for i in range(7):
        y = FRONT + 0.7 + i * (BACK - FRONT - 1.4) / 6
        rib = ring([(-0.02, -0.28), (-0.2, -0.28), (-0.2, 0.28), (-0.02, 0.28)], y, stone, 26)
        rib.data.materials[0] = mats["panel"]
        solid = rib
        solid.data.flip_normals() if sum((p.center - Vector((0, y, SPRING))).dot(p.normal) for p in solid.data.polygons) > 0 else None
        items.append(rib)
    for i in range(1, 10):
        a = math.pi * i / 10
        bar = box("band", (0.2, BACK - FRONT - 1.0, 0.16), (0, 0, 0), mats["panel"])
        items.append(kit.transform(bar, Matrix.Translation(((OPENING - 0.06) * math.cos(a), (FRONT + BACK) / 2, SPRING + (OPENING - 0.06) * math.sin(a))) @ Matrix.Rotation(math.pi / 2 - a, 4, "Y")))
    for s in (-1, 1):
        items.append(kit.refine(box("impost", (0.42, BACK - FRONT + 0.5, 0.2), (s * (OPENING + 0.02), (FRONT + BACK) / 2, SPRING - 0.1), stone, 0.05), 1.6))
        items.append(kit.refine(box("impost", (0.26, BACK - FRONT + 0.3, 0.2), (s * (OPENING + 0.02), (FRONT + BACK) / 2, SPRING - 0.32), stone, 0.05), 1.6))
        items.append(kit.refine(box("dado", (0.3, BACK - FRONT + 0.3, 1.5), (s * (OPENING + 0.02), (FRONT + BACK) / 2, 0.75), stone, 0.04), 1.6))
        for i in range(3):
            y = FRONT + 2.9 + i * 4.7
            items.append(box("sunk", (0.1, 3.3, 6.6), (s * (OPENING - 0.0), y, 5.6), mats["panel"], 0.04))

    def face(columns):
        made = [ring([(0.0, 0.0), (0.0, 0.2), (0.24, 0.2), (0.28, 0.3), (0.55, 0.3), (0.62, 0.42), (0.86, 0.42), (0.96, 0.2), (0.96, 0.0)], FRONT, stone)]
        for s in (-1, 1):
            made.append(box("jamb", (0.7, 0.24, SPRING - 1.9), (s * (OPENING + 0.38), FRONT - 0.06, (SPRING + 1.5) / 2), stone, 0.03))
        z = SPRING + OPENING
        made.append(plate("key", [(-0.42, z - 0.12), (0.42, z - 0.12), (0.72, 14.0 + 0.25), (-0.72, 14.0 + 0.25)], [], FRONT - 0.95, FRONT, stone))
        made.append(kit.tube("scroll", [(-0.62, FRONT - 0.92, 13.95), (0.62, FRONT - 0.92, 13.95)], [0.24, 0.24], stone, 16))
        made += tiers(0, 2 * HALF, FRONT + 0.4, FRONT - 0.12, ENTABLATURE, stone)
        for i in range(43):
            made.append(box("dentil", (0.2, 0.26, 0.16), (-HALF + 0.3 + i * (2 * HALF - 0.6) / 42, FRONT - 0.38, 15.54), stone))
        for s in (-1, 1):
            cx = s * sum(COLUMNS) / 2
            if columns:
                made += tiers(cx, 3.9, FRONT + 0.2, OUT - 0.72, ENTABLATURE, stone)
                made += tiers(cx, 4.05, FRONT + 0.2, OUT - 0.85, [(0.0, 0.34, 0.24, 0.03), (0.34, 0.66, 0.1, 0.04), (0.66, 2.2, 0.0, 0.03), (2.2, 2.36, 0.07, 0.05), (2.36, 2.5, 0.14, 0.05)], stone)
                made.append(box("sunk", (3.1, 0.12, 0.95), (cx, OUT - 0.87, 1.42), mats["panel"], 0.05))
                for x in COLUMNS:
                    made += column(s * x, OUT, 2.5, 13.95, 0.56, stone)
                    made.append(box("respond", (1.1, 0.24, 11.45), (s * x, FRONT - 0.06, 8.22), stone, 0.03))
                    for i in range(3):
                        made.append(box("dentil", (0.26, 0.24, 0.16), (s * x + (i - 1) * 0.55, OUT - 0.96, 15.54), stone))
                # Trophy panel between the columns.
                made.append(box("panel", (1.05, 0.14, 5.6), (cx, FRONT - 0.05, 7.6), mats["panel"], 0.05))
                made += swag(cx - 0.42, cx + 0.42, 11.6, FRONT - 0.16, 0.5, stone, 0.1)
                made += swag(cx - 0.42, cx + 0.42, 9.2, FRONT - 0.18, 0.5, stone, 0.1)
                shield = ball((cx, FRONT - 0.16, 7.4), (0.42, 0.14, 0.6), 14)
                shield.data.materials.append(stone)
                made.append(shield)
            else:
                for x in COLUMNS:
                    made += tiers(s * x, 1.2, FRONT + 0.2, FRONT - 0.3, [(0.0, 1.9, 0.16, 0.05), (1.9, 2.1, 0.24, 0.06), (2.1, 12.9, 0.0, 0.03), (12.9, 13.1, 0.1, 0.05), (13.1, 13.7, 0.05, 0.05), (13.7, 13.95, 0.2, 0.05)], stone)
                made.append(box("panel", (0.95, 0.14, 8.6), (cx, FRONT - 0.03, 7.4), mats["panel"], 0.05))
        return made

    items += face(True)
    items += turned(face(False))
    # Attic: full depth, so both elevations share one cornice.
    front, rear = FRONT + 0.5, BACK - 0.3
    middle, deep = (front + rear) / 2, rear - front
    items.append(kit.refine(box("attic", (19.4, deep, ATTIC - ORDER), (0, middle, (ATTIC + ORDER) / 2), stone), 1.7))
    ledges = (
        (ORDER, ORDER + 0.5, 0.22, 0.05),
        (ORDER + 0.5, ORDER + 0.66, 0.12, 0.05),
        (22.7, 22.86, 0.1, 0.04),
        (23.2, 23.42, 0.2, 0.06),
        (23.42, 23.72, 0.55, 0.09),
        (23.72, 23.98, 0.68, 0.06),
        (23.98, 24.3, -0.3, 0.04),
    )
    for i, (low, high, reach, bevel) in enumerate(ledges):
        size = (19.4 + 2 * reach, deep + 2 * reach, high - low)
        items.append(kit.moulded_tier(
            size, (0, middle, (low + high) / 2), stone, bevel, 3.1,
            bottom=not (i and ledges[i - 1][1] == low and ledges[i - 1][2] - ledges[i - 1][3] >= reach),
            top=not (i + 1 < len(ledges) and ledges[i + 1][0] == high and ledges[i + 1][2] - ledges[i + 1][3] >= reach),
        ))
    for s in (-1, 1):
        for x in (5.75, 8.9):
            items.append(box("strip", (0.95, 0.24, 5.7), (s * x, front - 0.06, 19.85), stone, 0.04))
            items.append(box("strip", (0.95, 0.24, 5.7), (s * x, rear + 0.06, 19.85), stone, 0.04))
        items.append(box("sunk", (1.75, 0.12, 4.6), (s * 7.32, front - 0.02, 19.85), mats["panel"], 0.05))
        items.append(box("sunk", (1.75, 0.12, 4.6), (s * 7.32, rear + 0.02, 19.85), mats["panel"], 0.05))
    items.append(kit.refine(box("tablet", (10.3, 0.2, 2.25), (0, front - 0.04, 18.75), mats["panel"], 0.05), 1.7))
    upright = Matrix.Rotation(math.pi / 2, 4, "X")
    for line, z, size in (("VIRTVTIBVS MAIORVM", 19.32, 0.72), ("VT SIT OMNIBVS DOCVMENTO · P P D", 18.32, 0.52)):
        items.append(kit.text("inscription", line, size, mats["dark"], Matrix.Translation((0, front - 0.16, z)) @ upright, 0.015))
    items += arms(stone, front)
    items += turned(clock(mats))
    # Sculpture.
    items.append(kit.refine(box("socle", (9.4, 4.4, 0.5), (0, -3.4, 24.5), stone, 0.06), 1.7))
    items.append(box("socle", (4.0, 3.2, 0.8), (0, -3.5, 25.1), stone, 0.06))
    items += crown(stone)
    for index, x in enumerate((-COLUMNS[1], -COLUMNS[0], COLUMNS[0], COLUMNS[1])):
        items += standing(x, index, stone)
    for s in (-1, 1):
        items.append(river(s, stone))
        items.append(fame(s, stone))
    kit.bake_ao(items, 1.6, 48, 0.56, 0.0, 0.7)
    weight = {}
    for item in items:
        key = item.name.split(".")[0]
        weight[key] = weight.get(key, 0) + kit.triangles(item)
    print("[asset] arch parts:", sorted(weight.items(), key=lambda entry: -entry[1])[:14])
    whole = kit.join(items, name)
    levels = [whole, simplify(whole, f"{name}-1", 22000, 0.45, lettering, relight_longest=3.6),
              simplify(whole, f"{name}-2", 5200, 1.3, relight_longest=5.0)]
    check(levels)
    kit.export(f"{out}/{name}.glb", levels[1:])
    kit.export(f"{out}/{name}-near.glb", [whole])
    if preview:
        shade([whole])
        for level in levels[1:]:
            level.hide_render = True
        box("stage", (160, 160, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
        kit.preview(f"{preview}/{name}.png", (0, 0, 14.5), (13, -39, 5), 32, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-top.png", (0, -3, 23), (8, -24, 20), 36, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-rear.png", (0, 0, 13.5), (-14, 36, 5), 32, sun=(48, 0, 150))
        for rank, level in enumerate(levels[1:], 1):
            whole.hide_render = True
            for other in levels[1:]:
                other.hide_render = other is not level
            kit.preview(f"{preview}/{name}-level{rank}.png", (0, 0, 14.5), (13, -39, 5), 32, sun=(48, 0, 30))


ARCH = {"arch": build}
