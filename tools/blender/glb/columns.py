"""Lisbon's column, obelisk and pedestal monuments, original sculpts.

Four designs share one file: the column of Pedro IV at Rossio (1870), the
Restauradores obelisk (1886), the pillar of the Marquês de Pombal (1934) and a
statue on a pedestal for the other squares. Overall heights and arrangement
follow the originals; figures and mouldings are simplified and our own.
They are modelled facing +Y and turned to the river on export.
"""

import math

from mathutils import Matrix, Vector

import kit
from far import check, simplify
from kit import ball, blend, box, limb, material, srgb
from monuments import animal, figure, rough, shade


def tiers(levels, mat):
    """Square mouldings: (half width, bottom, top, bevel)."""
    items = []
    for i, (half, low, high, bevel) in enumerate(levels):
        lower = levels[i - 1] if i else None
        upper = levels[i + 1] if i + 1 < len(levels) else None
        items.append(kit.moulded_tier(
            (2 * half, 2 * half, high - low), (0, 0, (low + high) / 2), mat, bevel, 1.6,
            bottom=low > 0 and not (lower and lower[2] == low and lower[0] - lower[3] >= half),
            top=not (upper and upper[1] == high and upper[0] - upper[3] >= half),
        ))
    return items


def fluted(bottom, top, low, high, mat, flutes=20):
    """A column shaft with its swelling and grooves."""
    sides, rings = flutes * 4, 9
    verts, faces = [], []
    for ring in range(rings):
        t = ring / (rings - 1)
        radius = bottom + (top - bottom) * t**1.5
        for side in range(sides):
            a = side / sides * math.tau
            groove = 1 - 0.07 * max(0, math.cos(a * flutes))
            verts.append((math.cos(a) * radius * groove, math.sin(a) * radius * groove, low + (high - low) * t))
    for ring in range(rings - 1):
        for side in range(sides):
            a, b = ring * sides + side, ring * sides + (side + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    item = kit.from_data("shaft", verts, faces, mat)
    kit.smooth_by_angle(item, 50)
    return item


def capital(low, high, inner, outer, mat):
    """Corinthian: a flaring bell, two rows of leaves and scrolls under a square slab."""
    tall = high - low
    bell = kit.lathe("bell", [(inner, low), (inner * 1.02, low + tall * 0.6), (outer * 0.92, high)], mat, 32)
    leaves = []
    for row, (count, start, reach) in enumerate(((8, 0.0, 0.42), (8, 0.3, 0.72))):
        for i in range(count):
            a = (i + row / 2) / count * math.tau
            out = Vector((math.cos(a), math.sin(a), 0))
            root = out * inner * 1.02 + Vector((0, 0, low + tall * start))
            tip = out * inner * 1.38 + Vector((0, 0, low + tall * reach))
            leaves.append(limb([root, (root + tip) / 2 + out * 0.02, tip, tip + out * 0.08 - Vector((0, 0, tall * 0.08))], [(0.24, 0.08), (0.27, 0.08), (0.2, 0.07), (0.09, 0.05)], 4, 8))
    for i in range(4):
        a = (i + 0.5) / 4 * math.tau
        leaves.append(ball((math.cos(a) * outer * 1.22, math.sin(a) * outer * 1.22, high - tall * 0.13), (0.2, 0.2, 0.2), 10))
    for leaf in leaves:
        leaf.data.materials.append(mat)
    slab = kit.refine(box("abacus", (outer * 2.1, outer * 2.1, tall * 0.18), (0, 0, high + tall * 0.09), mat, 0.05, 2), 0.75)
    return [bell, *leaves, slab]


def wings(at, facing, scale):
    parts = []
    for side in (-1, 1):
        for i in range(5):
            t = i / 4
            parts.append(limb([(side * 0.08, -0.14, 1.34 - 0.06 * i), (side * (0.42 + 0.12 * t), -0.26, 1.62 - 0.2 * t), (side * (0.72 - 0.1 * t), -0.3, 2.2 - 0.62 * t)], [(0.1, 0.05), (0.13, 0.04), (0.04, 0.02)], 4, 7))
    place = Matrix.Translation(at) @ Matrix.Rotation(facing, 4, "Z") @ Matrix.Scale(scale, 4)
    return [kit.transform(part, place) for part in parts]


def coat(at, scale):
    """A standing man in a long coat, one arm out, with a cloak down his back."""
    parts = figure((0, 0, 0), 0, 1, 0, (0.46, 0.42, 0.86), robe=False)
    for side in (-1, 1):
        parts.append(limb([(side * 0.1, 0, 0.98), (side * 0.12, 0.05, 0.52), (side * 0.12, 0.0, 0.08)], [(0.12, 0.13), (0.085, 0.095), 0.06], 5, 10))
        parts.append(limb([(side * 0.12, -0.04, 0.05), (side * 0.14, 0.2, 0.04)], [0.065, 0.055], 3, 8))
        parts.append(limb([(side * 0.15, 0.08, 1.2), (side * 0.21, 0.08, 0.85), (side * 0.24, 0.02, 0.5)], [(0.08, 0.06), (0.1, 0.06), (0.09, 0.04)], 4, 8))
    for i in range(5):
        x = (i - 2) / 2
        parts.append(limb([(x * 0.16, -0.1, 1.46), (x * 0.24, -0.2, 0.9), (x * 0.3, -0.26, 0.12)], [(0.07, 0.05), (0.09, 0.05), (0.08, 0.05)], 5, 8))
    place = Matrix.Translation(at) @ Matrix.Scale(scale, 4)
    return [kit.transform(part, place) for part in parts]


def lion(at, scale):
    parts = [
        ball((0, -0.1, 0.62), (0.24, 0.52, 0.26), 14),
        ball((0, 0.42, 0.82), (0.3, 0.27, 0.34), 14),
        ball((0, 0.62, 1.0), (0.17, 0.2, 0.18), 12),
        ball((0, 0.8, 0.94), (0.09, 0.1, 0.08), 8),
        limb([(0, -0.6, 0.65), (0.1, -0.85, 0.4), (0.2, -0.8, 0.12)], [0.05, 0.035, 0.06], 5, 7),
    ]
    for side in (-1, 1):
        parts.append(limb([(side * 0.17, 0.35, 0.62), (side * 0.18, 0.42, 0.3), (side * 0.18, 0.5, 0.05)], [0.12, 0.08, 0.09], 4, 9))
        parts.append(limb([(side * 0.18, -0.42, 0.58), (side * 0.2, -0.5, 0.3), (side * 0.2, -0.4, 0.05)], [0.15, 0.08, 0.09], 4, 9))
    place = Matrix.Translation(at) @ Matrix.Scale(scale, 4)
    return [kit.transform(part, place) for part in parts]


def rossio(stone, bronze):
    """27.5 m: four virtues round the pedestal, a Corinthian column, the king on top."""
    items = tiers([(4.2, 0, 0.3, 0.03), (3.8, 0.3, 0.6, 0.03), (3.4, 0.6, 0.9, 0.03), (2.7, 0.9, 1.35, 0.05), (2.55, 1.35, 1.6, 0.08), (1.95, 1.6, 5.1, 0.04), (2.1, 5.1, 5.25, 0.05), (2.35, 5.25, 5.55, 0.07), (1.7, 5.55, 5.9, 0.05)], stone)
    items.append(kit.lathe("base", [(1.5, 5.9), (1.55, 6.05), (1.5, 6.22), (1.25, 6.3), (1.22, 6.42), (1.32, 6.5), (1.32, 6.62), (1.1, 6.72)], stone, 40))
    items.append(fluted(1.08, 0.9, 6.7, 20.5, stone))
    # Garlanded band low on the shaft.
    items.append(kit.lathe("band", [(1.08, 9.7), (1.2, 9.8), (1.17, 10.0), (1.17, 10.7), (1.2, 10.9), (1.06, 11.0)], stone, 40))
    items += capital(20.5, 22.4, 0.93, 1.35, stone)
    items.append(kit.lathe("drum", [(1.15, 22.7), (1.05, 22.85), (0.95, 23.0), (0.95, 23.8), (1.08, 23.95), (0, 23.98)], stone, 32))
    virtues = []
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        x, y = math.cos(a) * 2.95, math.sin(a) * 2.95
        items.append(kit.refine(box("seat", (1.15, 1.15, 0.8), (x, y, 1.3), stone, 0.05, 2, Matrix.Rotation(a, 4, "Z")), 0.6))
        virtues += figure((x, y, 1.65), a - math.pi / 2, 1.5, 0.0, (0.4, 0.3, 0.7 + 0.12 * i))
    items.append(blend(virtues, "virtues", stone, 0.045, 1, 9000, rough(0.012, 6)))
    king = blend(coat((0, 0, 23.95), 1.96), "king", bronze, 0.04, 1, 5000)
    return items, [king], [(4.2, 0.3, 0), (3.8, 0.6, 0), (3.4, 0.9, 0), (2.7, 5.6, 0), (1.2, 22, 0)]


def obelisk(stone, bronze):
    """30 m: Victory and Liberty in bronze on a pedestal under a plain needle."""
    items = tiers([(5.4, 0, 0.35, 0.04), (4.9, 0.35, 0.7, 0.04), (4.4, 0.7, 1.05, 0.04), (3.2, 1.05, 1.7, 0.06), (3.0, 1.7, 2.0, 0.1), (2.2, 2.0, 7.0, 0.04), (2.35, 7.0, 7.2, 0.05), (2.7, 7.2, 7.6, 0.08), (1.85, 7.6, 8.4, 0.05), (1.6, 8.4, 8.9, 0.05)], stone)
    half, slim = 1.3, 0.86
    levels = [(half, 8.9), *[(half + (slim - half) * i / 8, 8.9 + (28.2 - 8.9) * i / 8) for i in range(1, 9)], (0.02, 30)]
    verts = [(sx * w, sy * w, z) for w, z in levels for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    faces = [(r * 4 + i, r * 4 + (i + 1) % 4, r * 4 + 4 + (i + 1) % 4, r * 4 + 4 + i) for r in range(len(levels) - 1) for i in range(4)]
    needle = kit.from_data("needle", verts, faces, stone, False)
    items.append(needle)
    for z in (11.2, 14.4, 17.6, 20.8, 24.0):
        w = half + (slim - half) * (z - 8.9) / 19.3
        items.append(box("inscription", (w * 1.3, w * 2 + 0.08, 1.5), (0, 0, z), stone, 0.02))
    spirits = []
    for side, arm in ((1, (0.36, 0.3, 1.5)), (-1, (0.45, 0.25, 1.1))):
        at = (0, side * 2.75, 2.0)
        facing = 0 if side > 0 else math.pi
        spirits += figure(at, facing, 2.1, 0.0, arm) + wings(at, facing, 2.1)
    trophies = [ball((s * 2.35, 0, 3.0), (0.3, 1.1, 0.75), 14) for s in (-1, 1)]
    return items, [blend(spirits, "spirits", bronze, 0.045, 1, 9000), blend(trophies, "trophies", bronze, 0.06, 1, 700, rough(0.09, 4))], [(5.4, 0.35, 0), (4.9, 0.7, 0), (4.4, 1.05, 0), (3.1, 7.6, 0), (1.5, 28, 0)]


def marques(stone, bronze):
    """40 m: reformer and lion on a pillar that rises from groups of working figures."""
    items = tiers([(7.0, 0, 0.4, 0.05), (6.5, 0.4, 0.8, 0.05), (6.0, 0.8, 1.2, 0.05), (4.9, 1.2, 2.0, 0.08), (4.7, 2.0, 4.6, 0.05), (4.9, 4.6, 5.0, 0.09), (3.7, 5.0, 8.6, 0.05), (3.9, 8.6, 9.0, 0.09), (2.75, 9.0, 10.2, 0.08), (2.35, 10.2, 27.2, 0.05), (2.55, 27.2, 27.6, 0.06), (2.4, 27.6, 28.6, 0.05), (2.9, 28.6, 29.2, 0.1), (3.2, 29.2, 29.7, 0.08), (2.5, 29.7, 30.6, 0.06)], stone)
    for x in (-1, 1):
        for y in (-1, 1):
            items.append(kit.refine(box("rib", (0.6, 0.6, 16.6), (x * 2.12, y * 2.12, 18.8), stone, 0.06, 2), 1.5))
    carved = []
    for side in range(4):
        turn = side * math.pi / 2
        spin = Matrix.Rotation(turn, 4, "Z")
        for x, lift, size, lean in ((-2.4, 1.95, 1.55, 0.12), (0, 5.0, 1.75, 0), (2.5, 1.95, 1.5, -0.1)):
            depth = 4.05 if lift > 4 else 5.05
            at = spin @ Vector((x, depth, lift))
            carved += figure(at, turn, size, lean, (0.42, 0.34, 0.8 + 0.2 * (x == 0)), robe=x == 0 or side % 2 == 0)
            if x:
                foot = spin @ Vector((x, depth, 1.6))
                carved.append(ball(foot, (0.7, 0.7, 0.5), 12))
    for side in (-1, 1):
        beast = animal((0, 0, 0), 0, False)
        place = Matrix.Translation((side * 4.4, 1.2, 1.9)) @ Matrix.Rotation(-side * math.pi / 2, 4, "Z") @ Matrix.Scale(1.1, 4)
        carved += [kit.transform(part, place) for part in beast]
    items.append(blend(carved, "carved", stone, 0.075, 1, 16000, rough(0.02, 4)))
    # The original figure stands about nine metres tall.
    man = blend(coat((-0.35, 0.1, 30.55), 5.05), "man", bronze, 0.08, 1, 6000)
    beast = blend(lion((1.5, 0.15, 30.55), 2.5), "lion", bronze, 0.06, 1, 4000)
    return items, [man, beast], [(7.0, 0.4, 0), (6.5, 0.8, 0), (6.0, 1.2, 0), (5.2, 5.0, 0), (3.9, 9.0, 0), (2.5, 30, 0)]


def pedestal(stone, bronze):
    """12 m, scaled to each square: a standing bronze, and a winged one at its feet."""
    items = tiers([(4.0, 0, 0.3, 0.03), (3.6, 0.3, 0.6, 0.03), (3.2, 0.6, 0.9, 0.03), (2.1, 0.9, 1.5, 0.05), (1.95, 1.5, 1.8, 0.08), (1.45, 1.8, 6.9, 0.04), (1.55, 6.9, 7.1, 0.04), (1.85, 7.1, 7.5, 0.07), (1.35, 7.5, 8.1, 0.05)], stone)
    for x in (-1, 1):
        for y in (-1, 1):
            items.append(kit.refine(box("pilaster", (0.34, 0.34, 4.9), (x * 1.35, y * 1.35, 4.4), stone, 0.03), 0.8))
    at = (0, 2.25, 0.9)
    spirit = blend(figure(at, 0, 1.75, 0.0, (0.36, 0.3, 1.45)) + wings(at, 0, 1.75), "spirit", bronze, 0.04, 1, 4500)
    man = blend(coat((0, 0, 8.05), 2.18), "man", bronze, 0.045, 1, 5000)
    return items, [spirit, man], [(4.0, 0.3, 0), (3.6, 0.6, 0), (3.2, 0.9, 0), (2.0, 8.0, 0)]


DESIGNS = {"rossio": rossio, "obelisk": obelisk, "marques": marques, "pedestal": pedestal}


def build_columns(name, out, preview=None):
    kit.reset()
    stone = material("stone", srgb("#e2d8c4"), 0.82)
    bronze = material("bronze", srgb("#56786a"), 0.5, 0.35)
    done, shown = [], []
    for design, make in DESIGNS.items():
        groups = make(stone, bronze)
        kit.bake_ao([*groups[0], *groups[1]], 1.4, 48, 0.34, 0.0, 0.9)
        full = []
        for label, group in zip(("stone", "bronze"), groups):
            joined = kit.join(group, f"{design}_{label}")
            # The river lies towards game +Z, Blender -Y.
            full.append(kit.transform(joined, Matrix.Rotation(math.pi, 4, "Z")))
        middle = min(4500, kit.triangles(full[0]) * 2 // 3)
        levels = [simplify(full[0], f"{design}_stone-1", middle, 0.2), simplify(full[1], f"{design}_bronze-1", 4000), simplify(full[0], f"{design}_stone-2", 900, 0.8), simplify(full[1], f"{design}_bronze-2", 700)]
        blocks = [box("block", (half * 2, half * 2, top - low), (0, 0, (top + low) / 2), stone) for half, top, low in groups[2]]
        solid = kit.join(blocks, f"{design}_collider")
        made = [*full, *levels, solid]
        check(made)
        # Bakes must not see the design before.
        for item in made:
            item.hide_render = True
        done += made
        shown.append((design, full, levels))
    kit.export(f"{out}/{name}.glb", done)
    if preview:
        shade([item for _, full, _ in shown for item in full])
        box("stage", (200, 200, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
        for design, full, levels in shown:
            tall = {"rossio": 27.5, "obelisk": 30, "marques": 40, "pedestal": 12}[design]
            for rank, group in enumerate((full, levels[:2], levels[2:])):
                for item in done:
                    item.hide_render = item not in group
                kit.preview(f"{preview}/{name}-{design}-{rank}.png", (0, 0, tall * 0.48), (tall * 0.75, -tall * 1.25, tall * 0.3), 34, (700, 1000), 16, (48, 0, 40))


COLUMNS = {"columns": build_columns}
