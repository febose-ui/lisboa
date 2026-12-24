"""Lisbon street furniture: lanterns, street lamps, signals, seats and a quiosque.

Every piece faces Blender -Y, which is +Z in the game. Lit parts are separate
objects so the game can switch them on after dark.
"""

import math

import bpy
from mathutils import Matrix, Vector

import kit
from far import check, simplify
from kit import ball, box, lathe, material, srgb, tube

IRON = "#2f3a35"
IRON_DARK = "#1f2624"
GREEN = "#24503d"
GREEN_DARK = "#173629"
GOLD = "#a98a45"
CREAM = "#e6dcc3"
WOOD = "#8a5a37"
STEEL = "#6d7472"


def paint():
    return material("street", (1, 1, 1), 0.55)


def tinted(item, color):
    kit.set_tint(item, srgb(color))
    return item


def turned(profile, color, segments=20, at=(0, 0, 0)):
    return tinted(lathe("turned", profile, paint(), segments, at=at), color)


def rod(points, radius, color, sides=7):
    radii = radius if isinstance(radius, list) else [radius] * len(points)
    return tinted(tube("rod", points, radii, paint(), sides, up=(1, 0, 0)), color)


def block(size, at, color, bevel=0.01, rotation=None, segments=2):
    return tinted(box("block", size, at, paint(), bevel, segments, rotation), color)


def bead(at, size, color, segments=10):
    item = ball(at, size, segments)
    item.data.materials.append(paint())
    return tinted(item, color)


def around(count, make, phase=0.0):
    """Repeat a part about the vertical axis."""
    made = []
    for i in range(count):
        spin = Matrix.Rotation(phase + i / count * math.tau, 4, "Z")
        for item in make():
            made.append(kit.transform(item, spin))
    return made


def scroll(turns=1.35, size=0.2, steps=22):
    """Points of a flat volute in the XZ plane, wound inwards from (0, 0)."""
    points = []
    for i in range(steps + 1):
        t = i / steps
        a = -math.pi / 2 + t * turns * math.tau
        r = size * (1 - t) ** 0.8 + 0.018
        points.append(Vector((math.cos(a) * r, 0, size + math.sin(a) * r)))
    return points


def curve(points, steps=9):
    """A cubic bezier through four control points."""
    a, b, c, d = (Vector(p) for p in points)
    return [a * (1 - t) ** 3 + b * 3 * t * (1 - t) ** 2 + c * 3 * t * t * (1 - t) + d * t**3 for t in (i / steps for i in range(steps + 1))]


# --- lanterns -------------------------------------------------------------------


def lantern(at, size=1.0):
    """The six-sided Lisbon lantern: frame parts and glass parts."""
    x, y, z = at
    s = size
    low, high, tall = 0.155 * s, 0.25 * s, 0.52 * s
    iron = [
        turned([(0.001, -0.1 * s), (0.05 * s, -0.09 * s), (0.035 * s, -0.04 * s), (low * 1.12, 0), (low * 1.12, 0.03 * s), (0.001, 0.03 * s)], IRON, 6, at),
        turned([(high * 0.9, tall), (high * 1.18, tall + 0.015 * s), (high * 1.18, tall + 0.05 * s), (high * 0.86, tall + 0.1 * s), (high * 0.52, tall + 0.2 * s), (high * 0.42, tall + 0.24 * s), (high * 0.46, tall + 0.26 * s), (high * 0.3, tall + 0.31 * s), (0.001, tall + 0.36 * s)], IRON, 6, at),
        bead((x, y, z + tall + 0.39 * s), 0.035 * s, GOLD, 8),
    ]
    for i in range(6):
        a = i / 6 * math.tau
        c, d = math.cos(a), math.sin(a)
        iron.append(rod([(x + c * low * 1.04, y + d * low * 1.04, z + 0.02 * s), (x + c * high * 1.02, y + d * high * 1.02, z + tall + 0.02 * s)], 0.012 * s, IRON_DARK, 5))
        # A small crest over each pane.
        iron.append(bead((x + c * high * 1.12, y + d * high * 1.12, z + tall + 0.07 * s), (0.018 * s, 0.018 * s, 0.035 * s), GOLD, 6))
    glass = [turned([(low * 0.98, 0.03 * s), (high * 0.97, tall)], "#fff3d6", 6, at)]
    return iron, glass


def candelabra():
    """Praça do Comércio: fluted cast-iron column with three lanterns."""
    iron = [
        block((0.86, 0.86, 0.16), (0, 0, 0.08), "#b8b1a2", 0.03),
        turned([(0.36, 0.16), (0.36, 0.24), (0.3, 0.29), (0.31, 0.36), (0.25, 0.45), (0.2, 0.75), (0.21, 0.98), (0.26, 1.03), (0.26, 1.1), (0.18, 1.16), (0.13, 1.28), (0.12, 1.34)], IRON, 24),
        turned([(0.082, 1.3), (0.066, 3.25)], IRON, 20),
        turned([(0.07, 3.22), (0.12, 3.27), (0.12, 3.31), (0.085, 3.36), (0.11, 3.46), (0.15, 3.52), (0.15, 3.56), (0.07, 3.6), (0.05, 4.02), (0.08, 4.06), (0.08, 4.1), (0.03, 4.13)], IRON, 20),
        turned([(0.09, 2.2), (0.105, 2.23), (0.105, 2.27), (0.09, 2.3)], GOLD, 20),
    ]
    iron += around(10, lambda: [rod([(0.076, 0, 1.36), (0.068, 0, 2.18)], 0.0125, IRON_DARK, 5)])
    iron += around(10, lambda: [rod([(0.07, 0, 2.32), (0.062, 0, 3.2)], 0.0115, IRON_DARK, 5)])
    # Acanthus round the pedestal.
    iron += around(8, lambda: [tinted(tube("leaf", [(0.24, 0, 0.42), (0.225, 0, 0.62), (0.235, 0, 0.8), (0.29, 0, 0.86)], [(0.075, 0.016), (0.065, 0.016), (0.04, 0.014), (0.008, 0.008)], paint(), 6, up=(1, 0, 0)), IRON_DARK)])
    glass = []
    for side in (-1, 1):
        arm = curve([(0.05 * side, 0, 3.54), (0.3 * side, 0, 3.4), (0.6 * side, 0, 3.44), (0.66 * side, 0, 3.76)])
        iron.append(rod(arm, [0.034 - 0.012 * i / (len(arm) - 1) for i in range(len(arm))], IRON))
        curl = [Vector((0.08 * side + p.x * side * 0.9, 0, 3.52 + p.z * 0.9 - 0.02)) for p in scroll(1.3, 0.13)]
        iron.append(rod(curl, 0.014, IRON_DARK, 5))
        curl = [Vector((0.42 * side - p.x * side * 0.6, 0, 3.4 - p.z * 0.7)) for p in scroll(1.2, 0.1)]
        iron.append(rod(curl, 0.012, IRON_DARK, 5))
        frame, panes = lantern((0.66 * side, 0, 3.83), 0.92)
        iron += frame
        glass += panes
    frame, panes = lantern((0, 0, 4.22), 1.08)
    return iron + frame, glass + panes


def street_lamp():
    """Municipal column: octagonal post, swept arm and a flat luminaire."""
    post = [
        turned([(0.17, 0), (0.17, 0.05), (0.13, 0.08), (0.125, 0.95), (0.1, 1.0), (0.085, 1.05), (0.058, 4.7)], IRON, 8),
        turned([(0.105, 0.98), (0.118, 1.0), (0.118, 1.04), (0.1, 1.06)], IRON_DARK, 8),
        block((0.12, 0.012, 0.3), (0, -0.118, 0.52), IRON_DARK, 0.004),
        rod([(0, 0, 4.65), (0, -0.03, 4.95), (0, -0.16, 5.14), (0, -0.4, 5.23), (0, -0.62, 5.24)], [0.055, 0.05, 0.042, 0.036, 0.033], IRON, 9),
        tinted(tube("head", [(0, -0.52, 5.235), (0, -0.62, 5.245), (0, -0.85, 5.25), (0, -1.12, 5.235), (0, -1.2, 5.225)], [(0.05, 0.035), (0.11, 0.05), (0.145, 0.055), (0.12, 0.04), (0.05, 0.02)], paint(), 14, up=(0, 0, 1)), STEEL),
    ]
    lens = [tinted(tube("lens", [(0, -0.66, 5.203), (0, -0.75, 5.197), (0, -1.0, 5.196), (0, -1.09, 5.203)], [(0.05, 0.008), (0.1, 0.014), (0.1, 0.014), (0.05, 0.008)], paint(), 10, up=(0, 0, 1)), "#fff3d6")]
    return post, lens


# --- signals --------------------------------------------------------------------


def disc(at, radius, color, segments=12):
    item = lathe("disc", [(radius, 0), (radius * 0.72, 0.018), (0.001, 0.026)], paint(), segments, "Y", (0, 0, 0))
    kit.transform(item, Matrix.Rotation(math.pi, 4, "Z"))
    return tinted(kit.transform(item, Matrix.Translation(at)), color)


def visor(at, radius, depth=0.17):
    """A hood over the top two thirds of a lens."""
    x, y, z = at
    verts, faces = [], []
    steps = 9
    for i in range(steps + 1):
        a = math.radians(-28 + i / steps * 236)
        reach = depth * (0.55 + 0.45 * max(0.0, math.sin(a)))
        for r in (radius, radius + 0.009):
            verts.append((x + math.cos(a) * r, y, z + math.sin(a) * r))
            verts.append((x + math.cos(a) * r, y - reach, z + math.sin(a) * r))
    for i in range(steps):
        p, q = i * 4, i * 4 + 4
        faces += [(p, q, q + 1, p + 1), (p + 2, p + 3, q + 3, q + 2), (p + 1, q + 1, q + 3, p + 3)]
    return tinted(kit.from_data("visor", verts, faces, paint()), "#151918")


def signal():
    parts = [
        turned([(0.13, 0), (0.13, 0.05), (0.085, 0.09), (0.075, 0.5), (0.06, 0.55), (0.055, 3.5), (0.062, 3.51), (0.062, 3.55), (0.001, 3.58)], "#59625f", 14),
        # Vehicle head on two brackets, clear of the pole.
        block((0.31, 0.2, 0.94), (0, -0.2, 2.95), "#1b201f", 0.045),
        block((0.46, 0.014, 1.1), (0, -0.115, 2.95), "#20262a", 0.006),
        block((0.05, 0.14, 0.05), (0, -0.08, 3.3), "#59625f", 0.008),
        block((0.05, 0.14, 0.05), (0, -0.08, 2.6), "#59625f", 0.008),
        # Pedestrian head and push button.
        block((0.2, 0.15, 0.4), (0.19, 0, 2.2), "#1b201f", 0.03),
        block((0.1, 0.05, 0.05), (0.09, 0, 2.2), "#59625f", 0.008),
        block((0.1, 0.075, 0.16), (0, -0.09, 1.08), "#d8a52a", 0.018),
        disc((0, -0.128, 1.06), 0.026, "#8d2a20", 10),
    ]
    for x in (-0.222, 0.222):
        parts.append(block((0.016, 0.008, 1.1), (x, -0.126, 2.95), "#dcd8cc", 0.002))
    for z in (2.408, 3.492):
        parts.append(block((0.46, 0.008, 0.016), (0, -0.126, z), "#dcd8cc", 0.002))
    # The game lights one lens at a time and tells them apart by height.
    lenses = []
    for z, color in ((3.25, "#5a1712"), (2.95, "#5e3f0c"), (2.65, "#0f4a2f")):
        parts.append(visor((0, -0.3, z), 0.118))
        lenses.append(disc((0, -0.3, z), 0.11, color))
    for z, color in ((2.29, "#5a1712"), (2.11, "#0f4a2f")):
        # The pedestrian head looks across the road.
        lens = disc((0, 0, 0), 0.065, color, 10)
        lenses.append(kit.transform(lens, Matrix.Translation((0.29, 0, z)) @ Matrix.Rotation(math.pi / 2, 4, "Z")))
    return parts, lenses


# --- seats, bins and bollards ---------------------------------------------------


def bench():
    parts = []
    for x in (-0.82, 0, 0.82):
        parts += [
            rod([(x, -0.33, 0.02), (x, -0.27, 0.2), (x, -0.22, 0.41)], [0.026, 0.02, 0.022], IRON),
            rod([(x, 0.34, 0.02), (x, 0.24, 0.2), (x, 0.2, 0.41), (x, 0.27, 0.66), (x, 0.34, 0.9)], [0.026, 0.021, 0.022, 0.019, 0.016], IRON),
            rod([(x, -0.27, 0.41), (x, 0, 0.395), (x, 0.21, 0.41)], 0.02, IRON),
            rod([(x, -0.24, 0.24), (x, 0, 0.17), (x, 0.24, 0.24)], 0.014, IRON_DARK, 6),
            bead((x, -0.34, 0.02), (0.035, 0.05, 0.022), IRON, 8),
            bead((x, 0.35, 0.02), (0.035, 0.05, 0.022), IRON, 8),
        ]
    for x in (-0.82, 0.82):
        parts.append(rod([(x, 0.25, 0.63), (x, 0.02, 0.665), (x, -0.22, 0.645), (x, -0.29, 0.58), (x, -0.26, 0.5), (x, -0.22, 0.42)], 0.017, IRON))
    for i in range(6):
        y = -0.265 + i * 0.088
        dip = -0.012 * math.sin(math.pi * i / 5)
        parts.append(block((1.86, 0.07, 0.032), (0, y, 0.435 + dip), WOOD if i % 2 else "#94633e", 0.009))
    for i in range(4):
        t = i / 3
        lean = Matrix.Rotation(-0.27, 4, "X")
        parts.append(block((1.86, 0.03, 0.082), (0, 0.205 + 0.095 * t, 0.56 + 0.3 * t), WOOD if i % 2 else "#94633e", 0.009, lean))
    return parts


def bin_():
    parts = [
        turned([(0.001, 0.05), (0.22, 0.05), (0.24, 0.08), (0.235, 0.12), (0.26, 0.16), (0.285, 0.76), (0.3, 0.78), (0.3, 0.82), (0.27, 0.84)], GREEN, 24),
        turned([(0.25, 0.83), (0.235, 0.81), (0.2, 0.55), (0.001, 0.54)], "#101412", 24),
        turned([(0.31, 1.0), (0.318, 1.02), (0.3, 1.05), (0.2, 1.13), (0.08, 1.17), (0.001, 1.18)], GREEN, 24),
        turned([(0.001, 0.99), (0.31, 1.0)], GREEN_DARK, 24),
        bead((0, 0, 1.2), 0.032, GOLD, 8),
        turned([(0.289, 0.56), (0.296, 0.57), (0.296, 0.6), (0.29, 0.61)], GOLD, 24),
        turned([(0.2, 0), (0.2, 0.03), (0.12, 0.06)], IRON_DARK, 16),
    ]
    parts += around(16, lambda: [rod([(0.262, 0, 0.17), (0.283, 0, 0.55)], 0.011, GREEN_DARK, 5)])
    parts += around(4, lambda: [rod([(0.28, 0, 0.8), (0.29, 0, 1.01)], 0.014, IRON, 6)], 0.4)
    return parts


def bollard():
    return [
        turned([(0.16, 0), (0.16, 0.05), (0.13, 0.08), (0.12, 0.14), (0.098, 0.18), (0.085, 0.62), (0.095, 0.64), (0.115, 0.67), (0.115, 0.71), (0.08, 0.74), (0.062, 0.78), (0.09, 0.82), (0.1, 0.87), (0.085, 0.93), (0.045, 0.965), (0.001, 0.975)], IRON, 18),
        turned([(0.09, 0.5), (0.098, 0.51), (0.098, 0.55), (0.088, 0.56)], GOLD, 18),
    ]


# --- quiosque -------------------------------------------------------------------


def panel(width, height, thick, at_radius, z, angle, color, bevel=0.012, lift=0.0):
    item = block((width, thick, height), (0, -at_radius - lift, z), color, bevel)
    return kit.transform(item, Matrix.Rotation(angle, 4, "Z"))


def kiosk():
    """An Art Nouveau quiosque: hexagonal, panelled, with a scalloped canopy."""
    sides = 6
    inner = 1.42  # Distance from the middle to a face.
    corner = inner / math.cos(math.pi / sides)
    face = 2 * inner * math.tan(math.pi / sides)
    parts = [
        turned([(corner + 0.28, 0), (corner + 0.28, 0.1), (corner + 0.14, 0.13), (corner + 0.14, 0.2), (0.001, 0.2)], "#a7a093", sides),
        turned([(corner + 0.02, 2.66), (corner + 0.1, 2.7), (corner + 0.1, 2.78), (corner + 0.02, 2.82), (corner + 0.06, 2.92), (0.001, 2.93)], CREAM, sides),
        # Swept roof, drum, dome and finial.
        turned([(corner + 0.22, 3.02), (corner + 0.24, 3.06), (corner * 0.86, 3.2), (corner * 0.62, 3.42), (corner * 0.44, 3.72), (corner * 0.38, 3.86), (corner * 0.42, 3.9), (corner * 0.42, 3.96)], GREEN, sides),
        turned([(corner * 0.36, 3.94), (corner * 0.36, 4.2), (corner * 0.42, 4.23), (corner * 0.42, 4.28), (corner * 0.36, 4.3)], CREAM, sides),
        turned([(corner * 0.38, 4.29), (corner * 0.4, 4.42), (corner * 0.33, 4.6), (corner * 0.18, 4.75), (0.06, 4.83), (0.05, 4.92), (0.085, 4.97), (0.03, 5.03), (0.012, 5.4), (0.001, 5.42)], GREEN, 18),
        bead((0, 0, 5.12), 0.05, GOLD, 10),
        turned([(corner + 0.02, 2.92), (corner + 0.22, 3.02)], GREEN_DARK, sides),
    ]
    glass = []
    for i in range(sides):
        a = i / sides * math.tau
        spin = Matrix.Rotation(a, 4, "Z")
        # Corner post with a turned capital, at the vertices of the hexagon.
        c = a + math.pi / sides - math.pi / 2
        px, py = math.cos(c) * corner, math.sin(c) * corner
        parts.append(turned([(0.075, 0.2), (0.075, 0.34), (0.052, 0.38), (0.046, 2.36), (0.07, 2.42), (0.07, 2.46), (0.05, 2.5), (0.09, 2.64)], GREEN_DARK, 10, (px, py, 0)))
        bracket = [Vector((0, -corner - 0.02 - p.x, 2.34 + p.z)) for p in scroll(1.2, 0.13, 11)]
        parts.append(kit.transform(rod(bracket, 0.013, GOLD, 5), Matrix.Rotation(c + math.pi / 2, 4, "Z")))
        # Dado: frame, field and a raised lozenge.
        parts.append(panel(face - 0.1, 0.9, 0.07, inner - 0.02, 0.65, a, GREEN))
        parts.append(panel(face - 0.42, 0.6, 0.03, inner + 0.01, 0.65, a, GREEN_DARK, 0.01))
        lozenge = block((0.3, 0.03, 0.3), (0, 0, 0), GOLD, 0.008, Matrix.Rotation(math.pi / 4, 4, "Y"))
        parts.append(kit.transform(lozenge, spin @ Matrix.Translation((0, -inner - 0.025, 0.65)) @ Matrix.Diagonal((0.62, 1, 1, 1))))
        # Frieze with a line of studs.
        parts.append(panel(face - 0.08, 0.24, 0.06, inner - 0.01, 2.55, a, GREEN))
        for k in range(5):
            stud = bead((-0.52 + k * 0.26, -inner - 0.025, 2.55), 0.022, GOLD, 6)
            parts.append(kit.transform(stud, spin))
        serving = i % 2 == 0
        if serving:
            parts.append(kit.transform(block((face + 0.02, 0.46, 0.05), (0, -inner - 0.12, 1.14), CREAM, 0.015), spin))
            for x in (-0.55, 0.55):
                parts.append(kit.transform(rod([(x, -inner, 0.86), (x, -inner - 0.2, 0.96), (x, -inner - 0.3, 1.11)], 0.014, IRON, 5), spin))
            # Open hatch: warm interior, back bar with bottles and cups.
            glass.append(panel(face - 0.12, 1.2, 0.02, inner - 0.62, 1.78, a, "#fbe6b8", 0.0))
            parts.append(kit.transform(block((face - 0.42, 0.18, 0.03), (0, -inner + 0.48, 1.62), WOOD, 0.006), spin))
            for k in range(8):
                x = -0.5 + k * 0.143
                tone = ("#3c6b45", "#8a3b26", "#c9a24a", "#e9e3d2")[(k + i) % 4]
                bottle = turned([(0.034, 0), (0.036, 0.14), (0.013, 0.2), (0.013, 0.26)], tone, 6, (x, -inner + 0.46, 1.635))
                parts.append(kit.transform(bottle, spin))
            # Raised shutter doubles as the canopy, with a scalloped valance.
            tilt = spin @ Matrix.Translation((0, -inner - 0.02, 2.42)) @ Matrix.Rotation(0.32, 4, "X")
            parts.append(kit.transform(block((face - 0.06, 0.84, 0.028), (0, -0.42, 0), GREEN, 0.008), tilt))
            for k in range(9):
                x = -face / 2 + 0.11 + k * (face - 0.22) / 8
                tone = CREAM if k % 2 else GREEN
                scallop = tinted(ball((x, -0.84, -0.05), (0.083, 0.012, 0.1), 8), tone)
                scallop.data.materials.append(paint())
                parts.append(kit.transform(scallop, tilt))
            for x in (-face / 2 + 0.1, face / 2 - 0.1):
                parts.append(kit.transform(rod([(x, -inner - 0.05, 1.95), (x, -inner - 0.72, 2.2)], 0.01, IRON, 5), spin))
        else:
            glass.append(panel(face - 0.2, 1.24, 0.02, inner - 0.03, 1.76, a, "#fbe6b8", 0.0))
            for x in (-0.36, 0.0, 0.36):
                parts.append(kit.transform(block((0.035, 0.05, 1.28), (x, -inner + 0.0, 1.76), GREEN_DARK, 0.006), spin))
            for z in (1.14, 1.98, 2.4):
                parts.append(kit.transform(block((face - 0.14, 0.05, 0.04), (0, -inner + 0.0, z), GREEN_DARK, 0.006), spin))
    # Floor so the hatch is not see-through, and rosettes along the eaves.
    parts.append(turned([(corner - 0.05, 1.08), (0.001, 1.09)], IRON_DARK, sides))
    edge = (corner + 0.24) * math.cos(math.pi / sides)
    for x in (-0.6, -0.2, 0.2, 0.6):
        parts += around(sides, lambda: [bead((x, -edge, 3.04), (0.05, 0.022, 0.045), GOLD, 6)])
    return [kit.transform(p, Matrix.Identity(4)) for p in parts], glass


def far_candelabra():
    """The lamp's outline alone, for where its castings are under a pixel."""
    parts = [
        turned([(0.43, 0.0), (0.4, 0.16), (0.32, 0.4), (0.21, 0.8), (0.1, 1.35), (0.07, 3.3), (0.13, 3.5), (0.05, 3.7), (0.04, 4.2)], IRON, 5),
        rod([(-0.66, 0, 3.8), (-0.4, 0, 3.45), (0.4, 0, 3.45), (0.66, 0, 3.8)], 0.028, IRON, 3),
    ]
    for x, z, s in ((-0.66, 3.83, 0.92), (0.66, 3.83, 0.92), (0, 4.22, 1.08)):
        parts.append(turned([(0.3 * s, 0.52 * s), (0.12 * s, 0.75 * s), (0.001, 0.92 * s)], IRON, 5, (x, 0, z)))
    return parts


def far_bollard():
    return [turned([(0.16, 0), (0.1, 0.18), (0.085, 0.62), (0.11, 0.7), (0.065, 0.78), (0.1, 0.87), (0.001, 0.975)], IRON, 5)]


PLAIN = {"lamp": far_candelabra, "bollard": far_bollard}

# Triangles and smallest kept part of each distance level, nearest first.
LEVELS = {
    "lamp": ((1100, 0.12), None),
    "street-lamp": ((110, 0.3),),
    "bench": ((420, 0.15), (90, 0.3)),
    "bin": ((260, 0.12), (60, 0.4)),
    "bollard": ((150, 0.0), None),
    "kiosk": ((2400, 0.3), (900, 0.7)),
    "signal": ((420, 0.2), (90, 0.4)),
}

PIECES = {
    "lamp": candelabra,
    "street-lamp": street_lamp,
    "signal": signal,
    "bench": lambda: (bench(), []),
    "bin": lambda: (bin_(), []),
    "bollard": lambda: (bollard(), []),
    "kiosk": kiosk,
}


def build(name, out, preview=None):
    kit.reset()
    result, solids = [], []
    for label, make in PIECES.items():
        parts, lit = make()
        others = [item for item in result]
        for item in others:
            item.hide_render = True
        kit.bake_ao(parts, 0.7, 48, 0.3, 0.0, 0.9)
        for item in others:
            item.hide_render = False
        solids.append(kit.join(parts, label))
        result.append(solids[-1])
        for level, budget in enumerate(LEVELS[label], 1):
            if budget:
                result.append(simplify(solids[-1], f"{label}-{level}", *budget))
                continue
            plain = PLAIN[label]()
            for item in result:
                item.hide_render = True
            kit.bake_ao(plain, 0.7, 48, 0.3, 0.0, 0.9)
            for item in result:
                item.hide_render = False
            result.append(kit.join(plain, f"{label}-{level}"))
        if lit:
            for item in lit:
                # Lit faces keep their flat colour.
                layer = item.data.color_attributes["tint"]
                layer.name = "ao"
                item.data.color_attributes.active_color = item.data.color_attributes["ao"]
                item.data.color_attributes.render_color_index = 0
            result.append(kit.join(lit, f"{label}-glass"))
    check(result)
    kit.export(f"{out}/{name}.glb", result)
    if not preview:
        return
    mat = bpy.data.materials["street"]
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "ao"
    links.new(colour.outputs[0], nodes.get("Principled BSDF").inputs["Base Color"])
    spots = {"lamp": -4.4, "street-lamp": -2.7, "signal": -1.5, "bench": 0.2, "bin": 1.8, "bollard": 2.6, "kiosk": 5.0}
    ranks = {}
    for item in result:
        label = item.name.replace("-glass", "")
        rank = int(label[-1]) if label[-1].isdigit() else 0
        label = label[:-2] if rank else label
        item.location.x = spots[label]
        ranks.setdefault(rank, []).append(item)
        item.hide_render = rank > 0
    kit.box("stage", (80, 80, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
    kit.preview(f"{preview}/{name}.png", (0.6, 0, 2.5), (3.4, -15, 2.4), 42, sun=(48, 0, 30), samples=16)
    kit.preview(f"{preview}/{name}-near.png", (5.0, 0, 2.2), (7.6, -6.4, 1.9), 32, sun=(48, 0, 30), samples=16)
    kit.preview(f"{preview}/{name}-lamp.png", (-3.2, 0, 3.6), (-1.6, -5.2, 3.0), 36, sun=(48, 0, 30), samples=16)
    for rank in (1, 2):
        for item in result:
            item.hide_render = item not in ranks[rank]
        kit.preview(f"{preview}/{name}-level{rank}.png", (0.6, 0, 2.5), (3.4, -15, 2.4), 42, sun=(48, 0, 30), samples=16)
