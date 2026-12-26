"""Harbour sculpts for the Tagus: the Cacilhas frigate, the Barracuda submarine and a tower crane.

Original sculpts in the arrangement of the real ships moored at Cacilhas, plus the tower
crane that stands on Lisbon's building sites. Blender's +Y is forward (bow / jib); the
ships float at z = 0. Every file holds `<name>` and a lighter `<name>-far`; all parts of
one kind share `harbour.glb`.
"""

import math

from mathutils import Matrix, Vector

import kit
from far import simplify
from kit import box, lathe, material, srgb, tube
from transit import loft

YELLOW, YELLOW_DARK = "#e3a41f", "#bb8312"
DECK, DARK, GLASS = "#b89b6f", "#22262a", "#1a2228"
CONCRETE, STONE_GREY = "#a5a196", "#6f6d68"


def paint():
    return material("harbour", (1, 1, 1), 0.72, 0.08)


def tinted(item, color):
    if not item.data.materials:
        item.data.materials.append(paint())
    kit.set_tint(item, srgb(color) if isinstance(color, str) else color)
    return item


def block(size, at, color, bevel=0.0, turn=None):
    return tinted(box("block", size, at, paint(), bevel, 1, turn), color)


def rod(points, radius, color, sides=5):
    return tinted(tube("rod", points, [radius] * len(points), paint(), sides), color)


def arc_ring(radius, z, n=12, cx=0.0, cy=0.0, rz=None):
    rz = radius if rz is None else rz
    return [(cx + radius * math.cos(2 * math.pi * i / n), cy + rz * math.sin(2 * math.pi * i / n), z) for i in range(n)]


def station(table, y):
    """Linear interpolation over a table of (y, ...) tuples sorted by y."""
    if y <= table[0][0]:
        return table[0][1:]
    if y >= table[-1][0]:
        return table[-1][1:]
    for low, high in zip(table, table[1:]):
        if low[0] <= y <= high[0]:
            f = (y - low[0]) / (high[0] - low[0])
            return tuple(a + (b - a) * f for a, b in zip(low[1:], high[1:]))
    return table[-1][1:]


# --- Fragata Dom Fernando II e Glória ----------------------------------------------
# Bow +Y, 64 m from stern to bowsprit heel, 12 m beam, waterline z = 0.
FRIGATE = [
    (-32.0, 4.25, 5.25, 0.65),
    (-30.0, 4.55, 5.05, -0.85),
    (-26.0, 5.10, 4.85, -2.05),
    (-21.0, 5.62, 4.60, -2.75),
    (-15.0, 5.88, 4.42, -3.15),
    (-8.0, 6.02, 4.30, -3.40),
    (0.0, 6.05, 4.30, -3.50),
    (8.0, 6.02, 4.42, -3.45),
    (14.0, 5.86, 4.62, -3.25),
    (19.0, 5.50, 4.90, -2.95),
    (23.0, 4.85, 5.25, -2.45),
    (26.5, 3.90, 5.62, -1.75),
    (29.0, 2.85, 5.90, -1.15),
    (30.8, 1.85, 6.05, -0.55),
    (32.0, 0.35, 6.15, 0.25),
]


def f_beam(y):
    return station(FRIGATE, y)[0]


def f_top(y):
    return station(FRIGATE, y)[1]


def f_bottom(y):
    return station(FRIGATE, y)[2]


def hull_tint(co):
    x, y, z = co
    b, t = f_beam(y), f_top(y)
    if z > t - 0.32 and abs(x) < b * 0.8:
        return srgb(DECK)
    if z < 0.25:
        return srgb("#743f2d")
    if z < 1.25:
        return srgb("#1e2225")
    if z < 2.18:
        return srgb("#bf9548")
    return srgb("#1b1f22")


def frigate_hull():
    items = []
    rings = []
    stations = [-32, -30.4, -28, -25, -21, -17, -12, -7, -2, 3, 8, 13, 17.5, 21.5, 24.5, 27, 29, 30.5, 31.4, 32]
    for y in stations:
        b, t, k = f_beam(y), f_top(y), f_bottom(y)
        d = t - k
        ring = [
            (b, y, t),
            (b * 1.02, y, t - 0.22 * d),
            (b * 0.99, y, t - 0.48 * d),
            (b * 0.84, y, k + 0.40 * d),
            (b * 0.54, y, k + 0.14 * d),
            (b * 0.20, y, k + 0.025 * d),
            (0, y, k),
            (-b * 0.20, y, k + 0.025 * d),
            (-b * 0.54, y, k + 0.14 * d),
            (-b * 0.84, y, k + 0.40 * d),
            (-b * 0.99, y, t - 0.48 * d),
            (-b * 1.02, y, t - 0.22 * d),
            (-b, y, t),
            (-b * 0.72, y, t - 0.14),
            (0, y, t - 0.04),
            (b * 0.72, y, t - 0.14),
        ]
        rings.append(ring)
    hull = loft(rings, paint(), True, 30)
    kit.set_tint(hull, hull_tint)
    items.append(hull)

    # Sheer wales and the pale line at the top of the gun band.
    for side in (-1, 1):
        line = [(side * (f_beam(y) + 0.03), y, 1.28) for y in (-31.2, -26, -20, -13, -6, 1, 8, 15, 21, 26, 29.5)]
        items.append(rod(line, 0.11, "#15181a"))
        line = [(side * (f_beam(y) + 0.04), y, 2.24) for y in (-31.0, -26, -20, -13, -6, 1, 8, 15, 21, 26, 29.5)]
        items.append(rod(line, 0.07, "#e6dcc3"))
        # Gun ports along the ochre band.
        y = -21.5
        index = 0
        while y < 20.5:
            x = side * (f_beam(y) + 0.015)
            items.append(block((0.14, 0.82, 0.74), (x, y, 1.76), "#141719"))
            items.append(block((0.18, 0.98, 0.1), (x, y, 2.16), "#a67b32"))
            if index % 2 == 0:
                items.append(block((0.17, 0.82, 0.1), (x, y, 1.36), "#a67b32"))
            y += 2.95
            index += 1
        # Rails along the gunwale with posts.
        rail = [(side * (f_beam(y) - 0.05), y, f_top(y) + 0.62) for y in (-31.0, -24, -16, -8, 0, 8, 16, 23, 28.5, 31.0)]
        items.append(rod(rail, 0.055, "#3f3325"))
        for y in (-30, -27, -24, -21, -18, -15, -12, -9, -6, -3, 0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29.5):
            items.append(rod([(side * (f_beam(y) - 0.05), y, f_top(y) - 0.1), (side * (f_beam(y) - 0.05), y, f_top(y) + 0.62)], 0.04, "#3f3325", 4))
        # Shroud channels at the three masts.
        for my in (17.0, 1.5, -16.5):
            items.append(block((0.46, 4.6, 0.22), (side * (f_beam(my) + 0.16), my, f_top(my) + 0.12), "#2a2622", 0.03))
    return items


def frigate_stern():
    items = []
    # Transom galleries with warm-lit windows and gilt trim.
    for z, width, count, wh in ((3.85, 8.3, 5, 1.15), (2.15, 7.4, 4, 0.78)):
        items.append(block((width + 0.5, 0.34, 0.22), (0, -31.9, z + wh / 2 + 0.14), "#d2b171", 0.04))
        items.append(block((width + 0.5, 0.34, 0.22), (0, -31.9, z - wh / 2 - 0.14), "#d2b171", 0.04))
        for k in range(count):
            x = (k - (count - 1) / 2) * (width / count)
            items.append(block((0.98, 0.2, wh + 0.14), (x, -31.98, z), "#d2b171", 0.03))
            w = (width / count) * 0.62
            items.append(block((w, 0.24, wh - 0.12), (x, -32.04, z), "#e8d39b"))
            items.append(block((0.07, 0.26, wh - 0.1), (x, -32.07, z), "#5b4a2c"))
    items.append(block((9.5, 0.8, 0.3), (0, -32.05, 5.15), "#d2b171", 0.06))
    items.append(block((8.9, 0.42, 0.5), (0, -31.98, 4.82), "#1c2023"))
    items.append(block((3.4, 0.2, 0.44), (0, -32.45, 4.58), "#d2b171", 0.05))
    items.append(block((0.32, 1.7, 4.9), (0, -32.35, -0.85), "#5f3426", 0.05))
    # Quarter lanterns on the taffrail.
    for side in (-1, 1):
        x = side * 2.75
        items.append(rod([(x, -32.1, 5.2), (x, -32.25, 6.25)], 0.08, "#d2b171"))
        items.append(tinted(lathe("lantern", [(0.08, 0), (0.3, 0.08), (0.34, 0.62), (0.16, 0.86), (0.04, 0.95)], paint(), 10, "Z", (x, -32.28, 6.25)), "#f0e0ac"))
        items.append(tinted(lathe("lantern-cap", [(0.1, 0.95), (0.34, 1.05), (0.06, 1.35)], paint(), 10, "Z", (x, -32.28, 6.25)), "#c9a45a"))
    return items


def frigate_bow():
    items = []
    # Bowsprit, jibboom and their rigging.
    items.append(tinted(tube("bowsprit", [(0, 28.4, 4.7), (0, 38, 7.5), (0, 46.5, 10.25), (0, 55.5, 12.1)], [0.44, 0.36, 0.26, 0.12], paint(), 8), "#4c3d2c"))
    items.append(tinted(tube("jibboom", [(0, 45.5, 10.15), (0, 56.5, 12.45), (0, 61.5, 13.2)], [0.17, 0.11, 0.06], paint(), 8), "#e6dcc3"))
    items.append(tinted(tube("sprit-tip", [(0, 54.8, 12.0), (0, 58, 12.7)], [0.1, 0.04], paint(), 6), "#c9a45a"))
    # Gammoning lashings round the bowsprit heel.
    for y in (30.0, 30.9):
        items.append(rod([(-0.9, y, 5.75), (0.9, y, 5.75)], 0.07, "#3a3027"))
        items.append(rod([(-0.72, y - 0.4, 5.15), (-0.55, y + 0.3, 6.45)], 0.07, "#3a3027"))
        items.append(rod([(0.72, y - 0.4, 5.15), (0.55, y + 0.3, 6.45)], 0.07, "#3a3027"))
    items.append(rod([(0, 30.3, 4.0), (0, 41.5, 9.0)], 0.045, "#2c2820"))
    items.append(rod([(0, 30.8, 5.5), (0, 47, 10.9)], 0.045, "#2c2820"))
    # Figurehead under the bowsprit.
    items.append(tinted(kit.ball((0, 32.1, 4.85), 0.46, 12), "#d2b171"))
    items.append(tinted(tube("figurehead", [(0, 31.2, 4.35), (0, 32.3, 4.7), (0, 33.1, 5.15)], [0.3, 0.34, 0.18], paint(), 8), "#d2b171"))
    # Catheads and anchors at the bow.
    for side in (-1, 1):
        x = side * (f_beam(27) + 0.25)
        items.append(block((1.3, 0.34, 0.34), (side * (f_beam(27) + 0.1), 27.2, f_top(27) + 0.3), "#3f3325", 0.04))
        items.append(rod([(x, 27.4, f_top(27) + 0.1), (x + side * 0.35, 27.0, 1.4)], 0.06, "#2c2a26"))
        items.append(rod([(x + side * 0.35, 27.0, 1.4), (x + side * 0.3, 27.5, 0.7)], 0.11, "#1f1f1d"))
        items.append(rod([(x + side * 0.35, 27.0, 1.4), (x + side * 0.35, 25.9, 1.6)], 0.1, "#1f1f1d"))
    return items


def frigate_rig():
    items = []
    masts = [
        ("fore", 17.0, 24.5, 36.5, 0.44, [(15.0, 19.0), (23.5, 15.5), (30.8, 11.2), (35.2, 6.8)]),
        ("main", 1.5, 28.0, 42.0, 0.48, [(16.0, 22.0), (25.8, 18.0), (33.8, 13.2), (40.0, 8.0)]),
        ("mizzen", -16.5, 20.5, 31.0, 0.36, [(13.8, 15.0), (20.0, 11.5), (26.0, 8.0)]),
    ]
    for name, y, low_top, top, r, yards in masts:
        deck = f_top(y) - 0.1
        items.append(tinted(tube("mast", [(0, y, deck - 0.5), (0, y, low_top)], [r, r * 0.68], paint(), 10), "#a58756"))
        items.append(tinted(tube("topmast", [(0, y, low_top - 0.4), (0, y, (low_top + top) / 2), (0, y, top)], [r * 0.52, r * 0.34, r * 0.16], paint(), 8), "#a58756"))
        items.append(block((r * 2.6, r * 2.2, 0.42), (0, y, low_top + 0.05), "#3a3027", 0.04))
        # Top platform with a rail.
        platform = [arc_ring(1.52, low_top + 0.12, 10, 0, y), arc_ring(1.58, low_top + 0.3, 10, 0, y)]
        items.append(tinted(loft(platform, paint(), True, 30), "#8f744c"))
        ring = arc_ring(1.5, low_top + 0.92, 10, 0, y)
        items.append(rod(ring + [ring[0]], 0.04, "#3a3027", 4))
        for k in range(5):
            a = 2 * math.pi * k / 5
            px, py = math.cos(a) * 1.46, y + math.sin(a) * 1.46
            items.append(rod([(px, py, low_top + 0.3), (px, py, low_top + 0.92)], 0.04, "#3a3027", 4))
        for z, length in yards:
            half = length / 2
            yard = [(-half, y, z), (-half * 0.55, y, z), (0, y, z), (half * 0.55, y, z), (half, y, z)]
            items.append(tinted(tube("yard", yard, [0.055, 0.13, 0.17, 0.13, 0.055], paint(), 8), "#4c3d2c"))
            items.append(block((0.34, 0.34, 0.5), (0, y, z), "#2c2620"))
            # Furled sail hanging below the yard.
            bulge = min(0.72, max(0.44, length * 0.036))
            xs = [-half * 0.86, -half * 0.6, -half * 0.26, 0, half * 0.26, half * 0.6, half * 0.86]
            scales = [0.12, 0.68, 0.94, 1.0, 0.94, 0.68, 0.12]
            sail_rings = []
            for x, s in zip(xs, scales):
                r_s = bulge * s
                ring = []
                for j in range(8):
                    a = 2 * math.pi * j / 8
                    ring.append((x, y + math.cos(a) * r_s * 1.2, z - 0.62 + math.sin(a) * r_s * 0.82))
                sail_rings.append(ring)
            items.append(tinted(loft(sail_rings, paint(), True, 22), "#e7dfcb"))
            for tx in (-half * 0.34, half * 0.34):
                sc = 0.9
                r_t = bulge * sc + 0.05
                tie = [[(x, y + math.cos(2 * math.pi * j / 8) * r_t * 1.2, z - 0.62 + math.sin(2 * math.pi * j / 8) * r_t * 0.82) for j in range(8)] for x in (tx - 0.05, tx + 0.05)]
                items.append(tinted(loft(tie, paint(), True, 20), "#6b5d47"))
        # Shrouds and ratlines.
        for side in (-1, 1):
            feet = []
            for k, dy in enumerate((-1.8, -0.6, 0.6, 1.8)):
                fy = y + dy
                foot = (side * (f_beam(fy) + 0.34), fy, f_top(fy) + 0.2)
                feet.append(foot)
                items.append(rod([foot, (side * (0.28 + k * 0.05), y, low_top - 0.9)], 0.042, "#2c2820", 4))
            outer = feet[0]
            for z in (8.5, 9.8, 11.1, 12.4):
                f = (z - outer[2]) / (low_top - 0.9 - outer[2])
                if 0.05 < f < 0.95:
                    q = Vector((side * (f_beam(y) + 0.34), y + (outer[1] - y) * (1 - f), z))
                    items.append(rod([q, (side * 0.3, y, z)], 0.025, "#40392f", 4))
        # Backstays to the hull aft of the mast.
        for side in (-1, 1):
            for dy in (-7.5, -8.8):
                by = y + dy
                items.append(rod([(0, y, top - 1.4), (side * (f_beam(by) + 0.3), by, f_top(by) + 0.2)], 0.04, "#2c2820", 4))
    # Stays.
    items.append(rod([(0, 17, 35.6), (0, 46.8, 10.6)], 0.06, "#2c2820"))
    items.append(rod([(0, 17, 35.2), (0, 54.8, 12.2)], 0.05, "#2c2820"))
    items.append(rod([(0, 1.5, 41.0), (0, 17.0, 9.4)], 0.07, "#2c2820"))
    items.append(rod([(0, -16.5, 30.2), (0, 1.5, 25.6)], 0.055, "#2c2820"))
    items.append(rod([(0, -16.5, 29.8), (0, -31.5, 5.6)], 0.05, "#2c2820"))
    # Gaff and boom on the mizzen with a furled spanker.
    items.append(rod([(0, -16.5, 11.5), (0, -29.6, 15.8)], 0.12, "#4c3d2c"))
    items.append(rod([(0, -16.5, 7.0), (0, -31.2, 7.4)], 0.13, "#4c3d2c"))
    items.append(rod([(0, -29.6, 15.8), (0, -31.2, 7.4)], 0.04, "#2c2820"))
    # Masts' iron trucks and pennants.
    for y, top, color in ((17.0, 36.7, "#e7dfcb"), (1.5, 42.2, "#1d6a4c"), (-16.5, 31.2, "#b23a34")):
        items.append(tinted(lathe("truck", [(0.0, 0.0), (0.22, 0.05), (0.22, 0.22), (0.0, 0.26)], paint(), 10, "Z", (0, y, top)), "#c9a45a"))
        if y == 1.5:
            items.append(block((0.06, 3.2, 1.05), (0, y - 1.9, top - 0.25), color))
            items.append(block((0.06, 1.4, 0.7), (0, y - 4.0, top - 0.12), "#e7dfcb"))
        elif y == -16.5:
            items.append(block((0.06, 2.5, 1.5), (0, y - 1.6, top - 0.7), color))
        else:
            items.append(block((0.05, 3.4, 0.5), (0, y - 2.1, top - 0.15), color))
    return items


def frigate_deck():
    items = []
    deck_y = 0.5
    # Deck hatches, gratings and the capstan.
    for y in (9.5, -8.0):
        z = f_top(y) - 0.08
        items.append(block((3.0, 3.2, 0.34), (0, y, z + 0.18), "#705a3d", 0.04))
        items.append(block((2.5, 2.7, 0.14), (0, y, z + 0.4), "#3c3330"))
        for k in range(4):
            items.append(block((2.6, 0.08, 0.06), (0, y - 0.9 + k * 0.6, z + 0.48), "#a58c5f"))
    items.append(tinted(lathe("capstan", [(0.62, 0), (0.52, 0.35), (0.36, 0.9), (0.5, 1.12), (0.3, 1.25), (0, 1.28)], paint(), 12, "Z", (0, -20.0, f_top(-20) + 0.1)), "#6b5438"))
    for k in range(6):
        a = k * math.pi / 3
        items.append(block((0.16, 0.16, 1.05), (math.cos(a) * 0.52, -20 + math.sin(a) * 0.52, f_top(-20) + 0.75), "#4c3d2c"))
    # Ship's wheel and binnacle on the quarterdeck.
    wz = f_top(-24.5) + 0.85
    wheel_ring = [(math.cos(2 * math.pi * i / 14) * 0.78, -24.5 + 0.06, wz + math.sin(2 * math.pi * i / 14) * 0.78) for i in range(14)]
    items.append(rod(wheel_ring + [wheel_ring[0]], 0.07, "#6b4b2a"))
    for k in range(8):
        a = k * math.pi / 4
        items.append(rod([(math.cos(a) * 0.16, -24.5, wz + math.sin(a) * 0.16), (math.cos(a) * 0.98, -24.5, wz + math.sin(a) * 0.98)], 0.04, "#6b4b2a", 4))
    items.append(block((0.3, 0.5, 1.0), (0, -24.7, wz - 0.55), "#4c3d2c", 0.04))
    items.append(block((0.75, 0.75, 1.0), (0, -22.8, f_top(-22.8) + 0.55), "#6b5438", 0.05))
    items.append(tinted(lathe("compass", [(0.32, 0), (0.36, 0.3), (0.24, 0.46), (0.0, 0.5)], paint(), 12, "Z", (0, -22.8, f_top(-22.8) + 1.05)), "#c9a45a"))
    # Ship's boats stowed amidships.
    for x, y, tilt in ((3.3, -1.5, 0.12), (-3.3, 5.5, -0.1)):
        rings = []
        for dy, half, depth in ((-3.2, 0.18, 0.35), (-2.4, 0.65, 0.65), (-1.0, 0.88, 0.78), (1.0, 0.88, 0.78), (2.4, 0.65, 0.65), (3.2, 0.18, 0.35)):
            z = f_top(y + dy) + 0.55
            rings.append([
                (x - half, y + dy, z + depth),
                (x - half * 0.8, y + dy, z + depth * 0.2),
                (x, y + dy, z),
                (x + half * 0.8, y + dy, z + depth * 0.2),
                (x + half, y + dy, z + depth),
                (x + half * 0.82, y + dy, z + depth * 0.9),
                (x, y + dy, z + depth * 0.65),
                (x - half * 0.82, y + dy, z + depth * 0.9),
            ])
        items.append(tinted(loft(rings, paint(), True, 28), "#e2d8c1"))
        for s in (-1, 1):
            items.append(rod([(x + s * 0.86, y - 1.4, f_top(y) + 0.6), (x + s * 0.86, y + 1.4, f_top(y) + 0.6)], 0.05, "#5a4b36"))
        items.append(block((1.8, 0.16, 0.16), (x, y - 2.4, f_top(y) + 0.45), "#5a4b36"))
        items.append(block((1.8, 0.16, 0.16), (x, y + 2.4, f_top(y) + 0.45), "#5a4b36"))
    # Gun breeches visible at the ports would be hidden; add a stern ensign staff.
    items.append(rod([(0, -32.2, 5.2), (0, -34.0, 8.4)], 0.06, "#4c3d2c"))
    def flag(u, v):
        return (0.35 * math.sin(u * 9) * u, -34.0 + 0.8 * v - 3.6 * u, 8.4 - 1.45 * v - 0.35 * u)

    for i in range(10):
        a, b = i / 10, (i + 1) / 10
        verts = [flag(a, 0), flag(b, 0), flag(b, 1), flag(a, 1)]
        verts.extend([(x - 0.012, y, z) for x, y, z in verts])
        items.append(tinted(kit.from_data("ensign", verts, [(0, 1, 2, 3), (7, 6, 5, 4)], paint(), False), "#1d6a4c" if i < 4 else "#b23a34"))
    return items


def fragata():
    items = []
    items += frigate_hull()
    items += frigate_stern()
    items += frigate_bow()
    items += frigate_rig()
    items += frigate_deck()
    return items


# --- Submarino Barracuda -----------------------------------------------------------
# Bow +Y, 57.8 m long, 6.7 m beam, waterline z = 0, museum trim.
SUBMARINE = [
    (-28.9, 0.2, 0.0),
    (-28.2, 0.52, -0.08),
    (-27.0, 1.05, -0.2),
    (-25.0, 1.75, -0.36),
    (-22.0, 2.4, -0.44),
    (-18.0, 2.86, -0.45),
    (-12.0, 3.12, -0.45),
    (-5.0, 3.3, -0.45),
    (3.0, 3.3, -0.45),
    (11.0, 3.26, -0.45),
    (17.0, 3.1, -0.43),
    (22.0, 2.78, -0.4),
    (25.5, 2.2, -0.32),
    (27.6, 1.42, -0.2),
    (28.6, 0.72, -0.08),
    (28.9, 0.2, 0.0),
]


def sub_tint(co):
    x, y, z = co
    if z < -0.18:
        return srgb("#5c3128")
    if z < 0.12:
        return srgb("#9c9a92")
    if z > 2.42 and abs(x) < 1.8 and -17 < y < 23:
        return srgb("#3c4245")
    return srgb("#2d3235")


def sub_hull():
    items = []
    rings = []
    stations = [-28.9, -28.2, -27.2, -25.8, -23.8, -21.0, -18.0, -14.5, -10.5, -6.0, -1.0, 4.0, 9.0, 13.5, 17.5, 21.0, 23.8, 25.8, 27.2, 28.2, 28.9]
    for y in stations:
        r, cz = station(SUBMARINE, y)
        ring = []
        n = 20
        for i in range(n):
            a = 2 * math.pi * i / n
            cx = math.cos(a)
            sz = math.sin(a)
            x = r * math.copysign(abs(cx) ** 0.82, cx)
            z = cz + r * 1.0 * math.copysign(abs(sz) ** 0.9, sz)
            ring.append((x, y, z))
        rings.append(ring)
    hull = loft(rings, paint(), True, 36)
    kit.set_tint(hull, sub_tint)
    items.append(hull)
    # Deck casing running fore and aft over the pressure hull.
    casing_stations = [(-17.5, 1.05, 0.1), (-14.0, 1.55, 0.36), (-8.0, 1.72, 0.44), (0.0, 1.76, 0.46), (9.0, 1.76, 0.46), (16.0, 1.66, 0.42), (20.5, 1.42, 0.34), (23.0, 1.02, 0.22), (24.2, 0.55, 0.12)]
    case_rings = []
    for y, w, h in casing_stations:
        z0 = 2.5
        case_rings.append([
            (-w, y, z0),
            (-w * 0.82, y, z0 + h * 0.76),
            (-w * 0.5, y, z0 + h),
            (w * 0.5, y, z0 + h),
            (w * 0.82, y, z0 + h * 0.76),
            (w, y, z0),
            (w, y, z0 - 0.18),
            (-w, y, z0 - 0.18),
        ])
    items.append(tinted(loft(case_rings, paint(), True, 32), "#3c4245"))
    return items


def sub_tower():
    items = []
    cy = 6.8

    def chamfer(hx, hy, cut, z):
        c = min(cut, hx * 0.45, hy * 0.45)
        return [
            (-hx + c, cy - hy, z), (hx - c, cy - hy, z),
            (hx, cy - hy + c, z), (hx, cy + hy - c, z),
            (hx - c, cy + hy, z), (-hx + c, cy + hy, z),
            (-hx, cy + hy - c, z), (-hx, cy - hy + c, z),
        ]

    levels = [
        (2.35, 1.8, 5.0, 0.75),
        (4.8, 1.72, 4.92, 0.72),
        (6.8, 1.58, 4.6, 0.68),
        (8.2, 1.38, 4.12, 0.62),
        (9.1, 1.16, 3.7, 0.56),
        (9.55, 0.94, 3.2, 0.48),
    ]
    rings = [chamfer(hx, hy, cut, z) for z, hx, hy, cut in levels]
    items.append(tinted(loft(rings, paint(), True, 28), "#2c3235"))
    # Sail top fairing and bridge windows.
    items.append(block((1.72, 3.6, 0.26), (0, cy - 0.1, 9.68), "#444b4e", 0.06))
    for x in (-0.72, 0.0, 0.72):
        items.append(block((0.5, 0.12, 0.38), (x, cy + 3.55, 8.1), GLASS))
    for side in (-1, 1):
        items.append(block((0.12, 0.48, 0.36), (side * 1.46, cy + 2.7, 8.1), GLASS))
        items.append(block((0.12, 0.48, 0.36), (side * 1.46, cy - 0.4, 8.1), GLASS))
    # Periscopes, snorkel and whip antenna.
    items.append(rod([(0.42, cy - 0.8, 9.5), (0.42, cy - 0.8, 13.3)], 0.1, "#22272a", 8))
    items.append(block((0.2, 0.5, 0.18), (0.42, cy - 0.72, 13.38), "#22272a", 0.03))
    items.append(rod([(-0.36, cy - 1.5, 9.5), (-0.36, cy - 1.5, 12.5)], 0.09, "#22272a", 8))
    items.append(block((0.18, 0.44, 0.16), (-0.36, cy - 1.42, 12.58), "#22272a", 0.03))
    items.append(tinted(tube("snorkel", [(-0.05, cy - 3.0, 9.4), (-0.05, cy - 3.0, 11.5), (-0.05, cy - 2.55, 11.8)], [0.15, 0.14, 0.12], paint(), 8), "#22272a"))
    items.append(rod([(0.8, cy - 1.9, 9.5), (0.8, cy - 2.1, 13.0)], 0.035, "#3a4042", 5))
    # Fairwater planes.
    for side in (-1, 1):
        items.append(block((2.4, 1.75, 0.18), (side * (1.5 + 1.15), cy - 0.2, 5.9), "#2c3235", 0.05))
    return items


def sub_fins():
    items = []
    # Bow hydroplanes.
    for side in (-1, 1):
        items.append(block((3.1, 2.2, 0.17), (side * (3.1 + 1.5), 21.2, -0.15), "#2d3235", 0.06))
    # Stern planes, vertical fin and a spare rudder.
    for side in (-1, 1):
        items.append(block((2.7, 2.05, 0.17), (side * (2.3 + 1.3), -26.4, -0.35), "#2d3235", 0.06))
    fin = [
        [(-0.2, -25.6, -2.2), (0.2, -25.6, -2.2), (0.2, -25.6, 4.2), (0.06, -26.6, 5.6), (-0.06, -26.6, 5.6), (-0.2, -25.6, 4.2)],
        [(0.0, -25.6, -2.2), (0.0, -27.4, -2.0), (0.0, -28.1, 4.0), (0.0, -27.2, 5.4), (0.0, -26.6, 5.6), (0.0, -25.6, 4.2)],
    ]
    items.append(tinted(loft(fin, paint(), True, 24), "#2d3235"))
    items.append(block((0.2, 1.5, 2.8), (0, -29.6, -0.4), "#2a3033", 0.05))
    # Propeller: bronze hub and five pitched blades.
    items.append(tinted(lathe("hub", [(0.0, -0.9), (0.42, -0.75), (0.55, -0.3), (0.55, 0.3), (0.42, 0.75), (0.0, 0.9)], paint(), 14, "Y", (0, -29.35, -0.35)), "#8d7048"))
    for k in range(5):
        blade = box("blade", (0.92, 0.14, 1.85), (0, 0, 1.25), paint(), 0.04, 1)
        kit.transform(blade, Matrix.Translation((0, -29.45, -0.35)) @ Matrix.Rotation(2 * math.pi * k / 5, 4, "Y") @ Matrix.Rotation(0.5, 4, "Z") @ Matrix.Translation((0, 0, 1.25)) @ Matrix.Translation((0, 0, -1.25)))
        items.append(tinted(blade, "#96784c"))
    return items


def sub_fittings():
    items = []
    # Deck hatches and cleats on the casing.
    for y, w, l in ((-11.5, 1.15, 1.5), (-3.5, 1.2, 1.3), (3.0, 1.25, 1.4), (15.5, 1.05, 1.3), (19.5, 0.85, 1.1)):
        items.append(block((w, l, 0.2), (0, y, 2.98), "#4a5255", 0.04))
        items.append(block((w * 0.78, l * 0.72, 0.1), (0, y, 3.11), "#353c3f", 0.03))
        items.append(block((w * 1.02, 0.14, 0.22), (0, y, 2.99), "#1f2426", 0.02))
    for side in (-1, 1):
        for y in (-14.5, -6.5, 1.5, 10.5, 18.5):
            items.append(tinted(lathe("cleat", [(0.0, 0), (0.13, 0.02), (0.1, 0.3), (0.17, 0.36), (0.17, 0.42), (0.0, 0.44)], paint(), 8, "Z", (side * 1.3, y, 2.95)), "#22272a"))
        # Stanchions and life lines along the casing.
        posts = []
        for y in (-14.0, -10.5, -7.0, -3.5, 0.0, 3.5, 7.0, 10.5, 14.0, 17.5, 20.5):
            px = side * 1.52
            pz = 3.05
            items.append(rod([(px, y, pz), (px, y, pz + 0.78)], 0.035, "#22272a", 5))
            posts.append((px, y, pz + 0.78))
        items.append(rod(posts, 0.035, "#3a4144", 5))
        items.append(rod([(p[0], p[1], p[2] - 0.38) for p in posts], 0.028, "#3a4144", 5))
    # A small gangway boarding platform abreast the sail.
    items.append(block((1.7, 2.4, 0.14), (2.15, -1.5, 2.45), "#6f6653", 0.04))
    for y in (-2.55, -0.45):
        items.append(rod([(1.55, y, 3.78), (2.9, y, 3.45), (2.9, y, 2.51)], 0.042, "#939797"))
    for y in (-9, 13):
        for side in (-1, 1):
            for i in range(8):
                points = [(side * 1.61, y + 0.31 * math.cos(a * math.pi / 16), 3.45 + 0.31 * math.sin(a * math.pi / 16)) for a in range(i * 4, i * 4 + 5)]
                items.append(rod(points, 0.067, "#ee632d" if i % 2 else "#f1e6cd", 6))
    return items


def submarino():
    items = []
    items += sub_hull()
    items += sub_tower()
    items += sub_fins()
    items += sub_fittings()
    return items


# --- Tower crane --------------------------------------------------------------------
# Origin at the mast foot on the ground; jib along +Y, tower 30 m, peak 36 m, jib tip 38 m.
CRANE_H = 30.0


def crane_mast():
    items = []
    yellow, dark = "#e3a41f", "#b47d10"
    for sx in (-1, 1):
        for sy in (-1, 1):
            items.append(block((0.17, 0.17, CRANE_H), (sx * 0.95, sy * 0.95, CRANE_H / 2), yellow))
    levels = [i * 2.5 for i in range(1, 13)]
    for index, z in enumerate(levels):
        for sy in (-1, 1):
            items.append(block((1.9, 0.075, 0.075), (0, sy * 0.95, z), dark))
        for sx in (-1, 1):
            items.append(block((0.075, 1.9, 0.075), (sx * 0.95, 0, z), dark))
        lo = z - 2.5
        for sx in (-1, 1):
            if index % 2 == 0:
                items.append(rod([(sx * 0.95, -0.95, lo), (sx * 0.95, 0.95, z)], 0.045, yellow, 4))
            else:
                items.append(rod([(sx * 0.95, 0.95, lo), (sx * 0.95, -0.95, z)], 0.045, yellow, 4))
        for sy in (-1, 1):
            if index % 2 == 0:
                items.append(rod([(-0.95, sy * 0.95, lo), (0.95, sy * 0.95, z)], 0.045, yellow, 4))
            else:
                items.append(rod([(0.95, sy * 0.95, lo), (-0.95, sy * 0.95, z)], 0.045, yellow, 4))
    # Concrete ballast pad and anchor shoes.
    items.append(block((4.6, 4.6, 0.42), (0, 0, 0.21), CONCRETE, 0.06))
    for sx in (-1, 1):
        for sy in (-1, 1):
            items.append(block((0.66, 0.66, 0.34), (sx * 0.95, sy * 0.95, 0.58), STONE_GREY, 0.04))
    return items


def crane_top():
    items = []
    yellow, dark, white = "#e3a41f", "#b47d10", "#e9e4d5"
    # Slewing ring, machinery deck and tower peak.
    items.append(tinted(lathe("slew", [(0.0, 0), (1.25, 0), (1.35, 0.16), (1.35, 0.5), (0.0, 0.5)], paint(), 14, "Z", (0, 0, 30.0)), STONE_GREY))
    items.append(block((2.5, 2.6, 0.26), (0, 0, 30.58), "#6b6964", 0.04))
    items.append(block((2.2, 4.0, 1.9), (0, -3.7, 31.65), white, 0.08))
    items.append(block((2.26, 2.8, 0.5), (0, -3.9, 32.35), "#d8d2c0", 0.04))
    items.append(block((1.9, 0.12, 1.0), (0, -5.74, 31.75), dark))
    for x in (-0.86, 0.86):
        items.append(block((0.16, 0.16, 1.3), (x, -8.4, 31.2), yellow))
    items.append(tinted(lathe("winch", [(0.36, -0.8), (0.52, -0.72), (0.52, 0.72), (0.36, 0.8), (0, 0.8), (0, -0.8)], paint(), 12, "X", (0, -6.6, 31.75)), "#3e4346"))
    # Operator's cab on the jib side.
    items.append(block((0.95, 2.0, 0.24), (1.15, 0.6, 30.15), white, 0.03))
    items.append(block((1.5, 2.2, 2.35), (1.78, 0.65, 31.35), white, 0.09))
    items.append(block((1.24, 0.08, 1.05), (1.78, 1.78, 31.75), GLASS))
    items.append(block((0.08, 1.72, 1.0), (2.55, 0.65, 31.75), GLASS))
    items.append(block((1.34, 0.1, 0.18), (1.78, 1.78, 32.45), "#c9c4b6", 0.02))
    items.append(block((0.1, 1.84, 0.16), (2.56, 0.65, 32.45), "#c9c4b6", 0.02))
    # A-frame peak with tie rods.
    peak = (0, 0, 36.1)
    for sx in (-1, 1):
        for sy in (-1, 1):
            items.append(rod([(sx * 0.82, sy * 0.88, 30.9), peak], 0.085, yellow, 6))
    items.append(block((1.5, 1.55, 0.14), (0, 0, 33.5), dark))
    items.append(rod([(0, 0, 33.5), (0, 0, 36.3)], 0.11, yellow, 6))
    items.append(block((0.34, 0.34, 0.34), (0, 0, 36.3), "#c9a12a", 0.03))
    return items


def crane_jib():
    items = []
    yellow, dark, steel = "#e3a41f", "#b47d10", "#4b5154"
    # Jib chords from the slew ring out to the tip.
    for sx in (-1, 1):
        items.append(rod([(sx * 0.72, 1.3, 31.25), (sx * 0.72, 22.0, 31.25), (sx * 0.42, 37.6, 31.9)], 0.085, yellow, 6))
    items.append(rod([(0, 1.3, 33.15), (0, 22.0, 33.15), (0, 37.6, 32.0)], 0.09, yellow, 6))
    stations = [2.6 + i * 2.0 for i in range(18)]
    for index, y in enumerate(stations):
        items.append(rod([(-0.72, y, 31.25), (0.72, y, 31.25)], 0.045, dark, 4))
        items.append(rod([(0, y, 33.15), (-0.72, y, 31.25)], 0.05, yellow, 4))
        items.append(rod([(0, y, 33.15), (0.72, y, 31.25)], 0.05, yellow, 4))
        if y + 2.0 <= 38.0:
            for sx in (-1, 1):
                items.append(rod([(sx * 0.72, y, 31.25), (0, y + 2.0, 33.15)], 0.042, dark, 4))
    items.append(rod([(0, 37.6, 32.0), (0, 38.6, 31.7)], 0.08, "#c9a12a", 5))
    # Trolley and hoist cable with hook block.
    items.append(block((1.85, 1.55, 0.42), (0, 26.2, 30.92), "#5b6063", 0.05))
    for sx in (-1, 1):
        for sy in (-0.55, 0.55):
            items.append(block((0.2, 0.34, 0.28), (sx * 0.72, 26.2 + sy, 31.22), steel))
    items.append(rod([(0, 26.2, 30.75), (0, 26.2, 11.4)], 0.035, "#2e3234", 4))
    items.append(rod([(0.12, 26.2, 30.75), (0.12, 26.2, 11.4)], 0.03, "#2e3234", 4))
    items.append(block((0.62, 0.48, 0.78), (0, 26.2, 11.05), yellow, 0.06))
    for side in (-1, 1):
        for x in (-0.16, 0.1):
            items.append(block((0.085, 0.016, 0.55), (x, 26.2 + side * 0.244, 11.05), "#262724", turn=Matrix.Rotation(0.35, 4, "Y")))
        items.append(rod([(side * 0.92, -9.6, 31.35), (side * 0.92, -9.6, 32.45), (side * 0.92, -6.1, 32.45), (side * 0.92, -6.1, 31.35)], 0.042, yellow))
    items.append(block((0.46, 0.3, 0.16), (0, 26.2, 11.44), dark, 0.03))
    hook = [(0, 26.2, 10.66), (0.22, 26.2, 10.42), (0.26, 26.2, 10.12), (0.12, 26.2, 9.86), (-0.08, 26.2, 9.84)]
    items.append(rod(hook, 0.07, "#2e3234", 6))
    # Counter-jib, machinery and counterweight slabs.
    for sx in (-1, 1):
        items.append(block((0.15, 9.8, 0.24), (sx * 0.68, -6.4, 31.3), yellow, 0.03))
    for y in (-2.4, -4.4, -6.4, -8.4, -10.4):
        items.append(block((1.5, 0.1, 0.12), (0, y, 31.3), dark))
        items.append(block((0.09, 0.09, 0.95), (0.66, y, 31.88), yellow))
        items.append(block((0.09, 0.09, 0.95), (-0.66, y, 31.88), yellow))
    for z in (31.62, 32.32):
        items.append(rod([(-0.66, -10.4, z), (-0.66, -2.4, z), (0.66, -2.4, z), (0.66, -10.4, z)], 0.04, yellow, 4))
    for y in (-8.9, -9.7, -10.5):
        items.append(block((1.9, 0.68, 2.7), (0, y, 29.92), CONCRETE, 0.07))
    items.append(block((2.0, 2.5, 0.14), (0, -9.7, 28.56), STONE_GREY, 0.03))
    # Tie rods from the peak to jib and counter-jib.
    for y, z in ((12.0, 33.4), (24.0, 33.4), (36.4, 32.4)):
        items.append(rod([(0, 0, 36.1), (0, y, z)], 0.055, steel, 4))
    items.append(rod([(0, 0, 36.1), (0, -10.6, 31.6)], 0.06, steel, 4))
    return items


def guindaste():
    return crane_mast() + crane_top() + crane_jib()


def doca():
    items = []
    for side in (-1, 1):
        x = side * 6
        items.append(block((0.56, 64.56, 4.4), (x, 0, -1.86), "#82796b"))
        items.append(block((11.44, 0.56, 4.4), (0, side * 32, -1.86), "#857f75"))
        items.append(block((0.68, 64.68, 0.2), (x, 0, 0.44), "#e4d7bf"))
        items.append(block((11.32, 0.68, 0.2), (0, side * 32, 0.44), "#e4d7bf"))
        for y in range(-30, 31, 10):
            items.append(block((0.36, 0.45, 4.2), (x + side * 0.3, y, -1.65), "#a69e8e"))
            items.append(block((0.18, 0.2, 0.83), (x, y, 0.94), "#254052"))
        for z in (0.91, 1.36):
            items.append(block((0.08, 60.1, 0.08), (x, 0, z), "#304458"))
        for x in (-4, 4):
            items.append(block((0.3, 0.3, 0.42), (x, side * 32, 0.75), DARK))
            items.append(block((0.53, 0.36, 0.09), (x, side * 32, 0.96), YELLOW))
    return items


# name: (builder, reach, longest edge, far triangles, smallest far piece, ground, relight)
MODELS = {
    "fragata": (fragata, 5.5, 5.0, 2900, 1.05, None, 5.5),
    "submarino": (submarino, 4.0, 4.0, 2000, 0.85, None, 4.5),
    "guindaste": (guindaste, 3.0, 4.0, 1500, 1.15, 0.0, 6.0),
    "doca": (doca, 2, 70, 100, 1, None, 70),
}


def build(name, out, preview=None):
    kit.reset()
    models = []
    for part, (shape, reach, longest, far, smallest, ground, relight) in MODELS.items():
        for model in models:
            model.hide_render = True
        items = shape()
        for item in items:
            kit.refine(item, longest)
            if not item.data.color_attributes.get("tint"):
                kit.set_tint(item, srgb("#808080"))
        whole = kit.join(items, part)
        kit.bake_ao([whole], reach, 40, 0.5 if ground is None else 0.38, ground, 1.0)
        if preview:
            low = [min(v.co[i] for v in whole.data.vertices) for i in range(3)]
            high = [max(v.co[i] for v in whole.data.vertices) for i in range(3)]
            size = max(high[i] - low[i] for i in range(3))
            middle = [(a + b) / 2 for a, b in zip(low, high)]
            eye = (middle[0] + size * 0.95, middle[1] + size * 0.85, middle[2] + size * 0.28)
            kit.preview(f"{preview}/{part}.png", middle, eye, 39, (900, 760), 12, (48, 0, 140), baked=True)
        models.append(whole)
        if far:
            models.append(
                simplify(
                    whole,
                    f"{part}-far",
                    far,
                    smallest,
                    relight_longest=relight,
                )
            )
    kit.export(f"{out}/{name}.glb", models)


HARBOUR = {"harbour": build}
