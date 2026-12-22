"""Facade and roof parts for the city's ordinary buildings, and the atlas baked from them.

    blender -b -P tools/blender/facades.py -- [--preview DIR] [--parts] [--atlas]

Writes
  src/assets/models/facades.glb       one mesh per part, instanced near the player
  src/assets/facades/{colour,relief,masks}.png
                                      the same parts seen square on, for every wall

A cell is one window bay by one storey, centred on X = 0 with its floor on Z = 0
and the wall on Y = 0 facing -Y. Glass is only drawn in the atlas: near the
player the wall behind a part still shows it, with its reflections and lights.
"""

import math
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import kit  # noqa: E402
from kit import material, srgb  # noqa: E402
from pombaline import arc, plate, run  # noqa: E402

SIZE = 256
COLUMNS = 8

PALETTE = {
    # name: (colour, roughness)
    "wall": ("#ffffff", 0.9),  # painted at runtime with the building's plaster
    "wood": ("#ffffff", 0.6),  # painted at runtime with the building's joinery
    "stone": ("#e6dece", 0.85),
    "stone2": ("#d0c7b3", 0.88),
    "sash": ("#e8e5da", 0.6),
    "alu": ("#b9bcbd", 0.4),
    "darkalu": ("#4a4f52", 0.4),
    "iron": ("#23292a", 0.5),
    "pane": ("#46565e", 0.1),
    "dark": ("#17191a", 0.95),
    "metal": ("#b4b8b8", 0.5),
    "concrete": ("#b5b0a5", 0.9),
    "clay": ("#ab644a", 0.9),
    "clay2": ("#8f5240", 0.9),
    "brass": ("#a98c52", 0.4),
    "shutter": ("#d5d1c6", 0.7),
    "solar": ("#17233a", 0.25),
    "canvas": ("#e9e0c8", 0.9),
}


def mat(name):
    colour, rough = PALETTE[name]
    return material(name, srgb(colour), rough)


def box(size, at, name):
    return kit.box(name, size, at, mat(name))


def slab(x0, x1, z0, z1, out, name, back=0.0):
    """A block standing `out` metres proud of the wall; its hidden back is left off."""
    item = box((x1 - x0, out - back, z1 - z0), ((x0 + x1) / 2, -(out + back) / 2, (z0 + z1) / 2), name)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y > 0.9], context="FACES")
    bm.to_mesh(item.data)
    bm.free()
    return item


def pane(x0, x1, z0, z1, out=0.006):
    return kit.from_data(
        "pane", [(x0, -out, z0), (x1, -out, z0), (x1, -out, z1), (x0, -out, z1)], [(0, 1, 2, 3)], mat("pane"), False
    )


def surround(w, z0, h, t, out=0.1, sill=True, name="stone", ears=0.0):
    top = z0 + h
    items = [
        slab(-w / 2 - t, -w / 2, z0, top, out, name),
        slab(w / 2, w / 2 + t, z0, top, out, name),
        slab(-w / 2 - t - ears, w / 2 + t + ears, top, top + t, out + 0.02, name),
    ]
    if sill:
        items.append(slab(-w / 2 - t - 0.05, w / 2 + t + 0.05, z0 - 0.13, z0, out + 0.08, name))
    return items


def sash(w, z0, h, columns, rows, transom=0.66, inner="sash", outer="wood"):
    """Double casement: a painted frame, white glazing bars and a transom."""
    items = [pane(-w / 2, w / 2, z0, z0 + h)]
    t = 0.055
    for s in (-1, 1):
        x = s * (w / 2 - t / 2)
        items.append(slab(x - t / 2, x + t / 2, z0, z0 + h, 0.05, outer))
    for z in (z0, z0 + h - t):
        items.append(slab(-w / 2 + t, w / 2 - t, z, z + t, 0.05, outer))
    if transom:
        z = z0 + h * transom
        items.append(slab(-w / 2 + t, w / 2 - t, z - 0.035, z + 0.035, 0.055, inner))
    items.append(slab(-0.045, 0.045, z0 + t, z0 + h - t, 0.045, inner))
    for i in range(1, columns):
        x = -w / 2 + w * i / columns
        if abs(x) > 0.06:
            items.append(slab(x - 0.014, x + 0.014, z0 + t, z0 + h - t, 0.035, inner))
    for i in range(1, rows):
        z = z0 + h * i / rows
        if not transom or abs(z - z0 - h * transom) > 0.13:
            items.append(slab(-w / 2 + t, w / 2 - t, z - 0.014, z + 0.014, 0.031, inner))
    return items


def railing(w, z0, h, reach, bars, belly=0.0):
    """Wrought-iron balcony front and sides."""
    items = []
    for z, r in ((z0 + h, 0.022), (z0 + 0.09, 0.014), (z0 + h - 0.13, 0.01)):
        items.append(box((w + 2 * r, 2 * r, 2 * r), (0, -reach, z), "iron"))
        for s in (-1, 1):
            items.append(box((2 * r, reach - r, 2 * r), (s * w / 2, -(reach - r) / 2, z), "iron"))

    def bar(x, y, dx, dy):
        if belly:
            points = [(x, y, z0 + 0.09), (x + dx * belly, y + dy * belly, z0 + h * 0.32), (x, y, z0 + h * 0.66), (x, y, z0 + h)]
            return kit.tube("bar", points, [0.011] * 4, mat("iron"), 3, (0, 1, 0) if dy else (1, 0, 0), False)
        return box((0.018, 0.018, h - 0.09), (x, y, z0 + h / 2 + 0.045), "iron")

    for i in range(bars + 1):
        items.append(bar(-w / 2 + w * i / bars, -reach, 0, -1))
    for s in (-1, 1):
        for y in (0.33, 0.66):
            items.append(bar(s * w / 2, -reach * y, s, 0))
    return items


def leaf_door(w, h, z0=0.0, leaves=2, name="wood", knob=True):
    """Panelled timber door leaves."""
    items = [slab(-w / 2, w / 2, z0, z0 + h, 0.03, name)]
    each = w / leaves
    for i in range(leaves):
        cx = -w / 2 + each * (i + 0.5)
        for a, b in ((0.05, 0.3), (0.35, 0.68), (0.73, 0.95)):
            items.append(slab(cx - each * 0.35, cx + each * 0.35, z0 + h * a, z0 + h * b, 0.055, name, 0.029))
    if leaves == 2:
        items.append(slab(-0.02, 0.02, z0, z0 + h, 0.06, name, 0.029))
    if knob:
        items.append(box((0.05, 0.06, 0.05), (0.1, -0.08, z0 + 1.05), "brass"))
    return items


def bars_grille(w, z0, h, count):
    items = [box((0.018, 0.018, h), (-w / 2 + w * (i + 0.5) / count, -0.085, z0 + h / 2), "iron") for i in range(count)]
    for f in (0.2, 0.8):
        items.append(box((w, 0.012, 0.03), (0, -0.075, z0 + h * f), "iron"))
    return items


# --- cells ------------------------------------------------------------------------


def pom_sash():
    return surround(1.16, 0.72, 1.9, 0.17) + sash(1.16, 0.72, 1.9, 4, 5)


def pom_balcony():
    items = surround(1.16, 0.12, 2.56, 0.17, sill=False, ears=0.05) + sash(1.16, 0.12, 2.56, 4, 6, 0.7)
    items += [slab(-0.98, 0.98, 0.0, 0.12, 0.62, "stone"), slab(-0.85, 0.85, -0.1, 0.0, 0.42, "stone")]
    items.append(slab(-0.86, 0.86, 2.9, 2.99, 0.22, "stone"))
    return items + railing(1.88, 0.12, 0.98, 0.57, 14)


def pom_door():
    w, h = 1.3, 3.3
    items = surround(w, 0, h, 0.22, 0.12, False)
    items += leaf_door(w, 2.45) + [pane(-w / 2, w / 2, 2.52, h), slab(-w / 2, w / 2, 2.45, 2.55, 0.08, "wood")]
    for x in (-0.33, 0, 0.33):
        items.append(slab(x - 0.016, x + 0.016, 2.55, h, 0.04, "wood"))
    items.append(slab(-w / 2 - 0.1, w / 2 + 0.1, -0.02, 0.09, 0.3, "stone2"))
    items.append(slab(-0.95, 0.95, h + 0.22, h + 0.31, 0.24, "stone"))
    return items


def pom_street():
    return surround(1.16, 1.05, 2.05, 0.18) + sash(1.16, 1.05, 2.05, 4, 5) + bars_grille(1.16, 1.05, 2.05, 7)


def pom_shop():
    """Stone piers and lintel around a timber shopfront. It fills the bay."""
    half, h = 1.45, 3.35
    items = []
    for s in (-1, 1):
        x = s * (half - 0.14)
        items.append(slab(x - 0.14, x + 0.14, 0, h, 0.12, "stone"))
        items.append(slab(x - 0.14, x + 0.14, 0, 0.42, 0.16, "stone2", 0.119))
    items.append(slab(-half, half, h, h + 0.3, 0.14, "stone"))
    w = 2 * half - 0.56
    items.append(pane(-w / 2, w / 2, 0.45, h - 0.52))
    items.append(slab(-w / 2, w / 2, 0.0, 0.45, 0.07, "wood"))
    items.append(slab(-w / 2 + 0.08, -0.08, 0.1, 0.36, 0.09, "wood", 0.069))
    items.append(slab(0.08, w / 2 - 0.08, 0.1, 0.36, 0.09, "wood", 0.069))
    items.append(slab(-w / 2, w / 2, h - 0.52, h, 0.1, "wood"))
    items.append(slab(-w / 2, w / 2, h - 0.56, h - 0.5, 0.16, "wood", 0.0))
    for x in (-w / 2 + 0.035, 0.0, w / 2 - 0.035):
        items.append(slab(x - 0.035, x + 0.035, 0.45, h - 0.56, 0.075, "wood"))
    items.append(slab(-w / 2, w / 2, 2.2, 2.26, 0.07, "wood"))
    return items


def old_sash():
    return surround(0.94, 0.82, 1.32, 0.13, 0.07) + sash(0.94, 0.82, 1.32, 2, 3, 0.68)


def old_balcony():
    items = surround(0.94, 0.12, 2.06, 0.13, 0.07, False) + sash(0.94, 0.12, 2.06, 2, 4, 0.74)
    items.append(slab(-0.72, 0.72, 0.02, 0.12, 0.4, "stone"))
    return items + railing(1.36, 0.12, 0.92, 0.36, 10)


def old_door():
    w, h = 1.0, 2.25
    items = surround(w, 0, h, 0.15, 0.08, False) + leaf_door(w, h, 0, 1)
    items += [slab(-0.2, 0.2, 1.56, 2.0, 0.062, "wood", 0.054), pane(-0.15, 0.15, 1.6, 1.96, 0.064)]
    for x in (-0.07, 0.07):
        items.append(box((0.014, 0.014, 0.36), (x, -0.078, 1.78), "iron"))
    items.append(slab(-w / 2 - 0.12, w / 2 + 0.12, -0.02, 0.1, 0.28, "stone2"))
    return items


def old_street():
    return surround(0.86, 1.0, 1.2, 0.13, 0.07) + sash(0.86, 1.0, 1.2, 2, 3, 0) + bars_grille(0.86, 1.0, 1.2, 6)


def old_shop():
    items = surround(1.9, 0, 2.35, 0.15, 0.08, False)
    items += [pane(-0.95, 0.95, 0.5, 2.35), slab(-0.95, 0.95, 0, 0.5, 0.05, "wood"), slab(-0.95, 0.95, 1.86, 1.93, 0.062, "wood")]
    for x in (-0.915, -0.02, 0.915):
        items.append(slab(x - 0.035, x + 0.035, 0.5, 2.35, 0.07, "wood"))
    items.append(slab(-1.05, 1.05, 2.56, 2.86, 0.06, "wood"))
    return items


def ave_sash():
    items = surround(1.12, 0.3, 2.48, 0.18, 0.12, True, "stone", 0.06) + sash(1.12, 0.3, 2.48, 2, 4, 0.7)
    items.append(slab(-0.86, 0.86, 3.02, 3.11, 0.26, "stone"))
    items.append(slab(-0.13, 0.13, 2.7, 3.02, 0.19, "stone", 0.0))
    for s in (-1, 1):
        items.append(slab(s * 0.75 - 0.07, s * 0.75 + 0.07, 2.7, 3.02, 0.2, "stone", 0.0))
    # Low guard across the opening, as the sill is near the floor.
    for z in (0.62, 0.98):
        items.append(box((1.12, 0.024, 0.03), (0, -0.09, z), "iron"))
    for i in range(9):
        items.append(box((0.014, 0.014, 0.62), (-0.5 + i * 0.125, -0.09, 0.66), "iron"))
    return items


def ave_balcony():
    items = surround(1.12, 0.12, 2.66, 0.18, 0.12, False, "stone", 0.06) + sash(1.12, 0.12, 2.66, 2, 4, 0.72)
    items.append(slab(-0.86, 0.86, 3.02, 3.11, 0.26, "stone"))
    items += [slab(-1.08, 1.08, -0.02, 0.12, 0.72, "stone"), slab(-0.96, 0.96, -0.12, -0.02, 0.56, "stone")]
    for s in (-1, 1):
        items.append(slab(s * 0.78 - 0.08, s * 0.78 + 0.08, -0.46, -0.12, 0.3, "stone"))
    return items + railing(2.08, 0.12, 0.98, 0.66, 14, 0.09)


def ave_door():
    w, spring = 1.5, 2.75
    r = w / 2
    ring = [(r + 0.24, 0), (r + 0.24, spring), *arc(r + 0.24, spring, steps=12)[1:-1], (-r - 0.24, spring), (-r - 0.24, 0)]
    hole = [(r, 0.002), (r, spring), *arc(r, spring, steps=12)[1:-1], (-r, spring), (-r, 0.002)]
    items = [plate("stone", ring, [hole], -0.14, -0.0005, mat("stone"))]
    items.append(slab(-0.16, 0.16, spring + r - 0.02, spring + r + 0.36, 0.2, "stone"))
    items += leaf_door(w, spring - 0.05)
    items.append(slab(-r, r, spring - 0.06, spring + 0.05, 0.08, "wood"))
    fan = [(r, spring + 0.05), *arc(r, spring, 0.07, math.pi - 0.07, 12), (-r, spring + 0.05)]
    items.append(kit.from_data("pane", [(x, -0.006, z) for x, z in fan], [tuple(range(len(fan)))[::-1]], mat("pane"), False))
    for a in (0.25, 0.5, 0.75):
        x, z = math.cos(a * math.pi) * r, math.sin(a * math.pi) * r
        items.append(kit.tube("wood", [(0, -0.03, spring + 0.05), (x, -0.03, spring + z)], [0.02, 0.02], mat("wood"), 4, cap=False))
    items.append(slab(-r - 0.2, r + 0.2, -0.02, 0.1, 0.32, "stone2"))
    return items


def ave_street():
    items = surround(1.12, 0.95, 2.3, 0.2, 0.12, True, "stone") + sash(1.12, 0.95, 2.3, 2, 4, 0.72)
    return items + bars_grille(1.12, 0.95, 2.3, 7)


def modern_sash():
    """Sliding aluminium window under a roller-shutter slot, its shutter part lowered."""
    w, z0, h = 1.72, 0.95, 1.35
    items = [pane(-w / 2, w / 2, z0, z0 + h - 0.28)]
    items.append(slab(-w / 2, w / 2, z0 + h - 0.28, z0 + h, 0.03, "shutter"))
    for i in range(4):
        items.append(slab(-w / 2 + 0.04, w / 2 - 0.04, z0 + h - 0.27 + i * 0.065, z0 + h - 0.22 + i * 0.065, 0.045, "shutter", 0.029))
    for x in (-w / 2 + 0.03, 0.0, w / 2 - 0.03):
        items.append(slab(x - 0.03, x + 0.03, z0, z0 + h - 0.28, 0.045, "alu"))
    for z in (z0, z0 + h - 0.34):
        items.append(slab(-w / 2 + 0.06, w / 2 - 0.06, z, z + 0.05, 0.04, "alu"))
    items.append(slab(-w / 2 - 0.05, w / 2 + 0.05, z0 - 0.07, z0, 0.12, "stone"))
    return items


def modern_balcony():
    """Balcony across the bay: slab, painted parapet with a handrail, sliding doors behind."""
    half, w, h = 1.72, 2.3, 2.2
    items = [pane(-w / 2, w / 2, 0.06, h)]
    for x in (-w / 2 + 0.035, -0.02, w / 2 - 0.035):
        items.append(slab(x - 0.035, x + 0.035, 0.06, h, 0.05, "alu"))
    items.append(slab(-w / 2, w / 2, h, h + 0.22, 0.05, "shutter"))
    items.append(box((2 * half, 1.1, 0.16), (0, -0.55, -0.02), "concrete"))
    items.append(box((2 * half - 0.02, 0.09, 0.78), (0, -1.04, 0.45), "wall"))
    for s in (-1, 1):
        items.append(box((0.09, 1.0, 0.78), (s * (half - 0.055), -0.5, 0.45), "wall"))
        items.append(box((0.04, 0.04, 0.2), (s * (half - 0.2), -1.04, 0.94), "darkalu"))
    items.append(box((2 * half - 0.1, 0.05, 0.05), (0, -1.04, 1.06), "darkalu"))
    return items


def modern_door():
    w, h = 1.9, 2.4
    items = [pane(-w / 2, w / 2, 0.02, h)]
    for x in (-w / 2 + 0.04, -0.28, w / 2 - 0.04):
        items.append(slab(x - 0.04, x + 0.04, 0, h, 0.07, "darkalu"))
    for z in (0.0, 2.06, h - 0.07):
        items.append(slab(-w / 2, w / 2, z, z + 0.07, 0.06, "darkalu"))
    items.append(box((0.03, 0.03, 0.6), (-0.16, -0.1, 1.1), "alu"))
    for s in (-1, 1):
        items.append(slab(s * (w / 2 + 0.16) - 0.16, s * (w / 2 + 0.16) + 0.16, 0, h, 0.05, "stone"))
    items.append(box((w + 1.0, 1.0, 0.14), (0, -0.5, h + 0.2), "concrete"))
    return items


def modern_shop():
    half, h = 1.75, 2.62
    items = [pane(-half + 0.12, half - 0.12, 0.2, h)]
    for s in (-1, 1):
        items.append(slab(s * (half - 0.06) - 0.06, s * (half - 0.06) + 0.06, 0, h + 0.5, 0.08, "concrete"))
    for x in (-half + 0.16, -0.55, 0.55, half - 0.16):
        items.append(slab(x - 0.03, x + 0.03, 0.2, h, 0.06, "darkalu"))
    items.append(slab(-half + 0.12, half - 0.12, 0, 0.2, 0.06, "stone2"))
    items.append(slab(-half + 0.12, half - 0.12, h, h + 0.5, 0.14, "wood"))
    return items


def office_upper():
    half = 0.8
    items = [pane(-half, half, 0.5, 3.45)]
    items.append(slab(-half, half, 0, 0.5, 0.02, "wall"))
    items.append(slab(-half, half, 3.45, 3.6, 0.02, "wall"))
    for z in (0.5, 1.35, 3.42):
        items.append(slab(-half, half, z - 0.025, z + 0.025, 0.06, "alu"))
    items.append(slab(-0.03, 0.03, 0, 3.6, 0.13, "alu"))
    return items


def office_lobby():
    half = 0.8
    items = [pane(-half, half, 0.15, 3.7)]
    items += [slab(-half, half, 0, 0.15, 0.05, "stone2"), slab(-half, half, 3.7, 4.4, 0.05, "wall")]
    items += [slab(-0.035, 0.035, 0.15, 3.7, 0.12, "darkalu"), slab(-half, half, 2.45, 2.51, 0.07, "darkalu")]
    return items


def ribs(half, z0, z1, pitch=0.3):
    items = []
    count = round(2 * half / pitch)
    for i in range(count):
        x = -half + (i + 0.5) * pitch
        items.append(slab(x - 0.07, x + 0.07, z0, z1, 0.035, "wall"))
    return items


def hall_panel():
    return ribs(3.0, 0, 4.2) + [slab(-3, 3, 4.1, 4.205, 0.045, "metal")]


def hall_door():
    items = ribs(3.0, 4.3, 6.0) + [slab(-3, 3, 5.88, 6.005, 0.045, "metal")]
    for s in (-1, 1):
        items.append(slab(s * 2.6 - 0.4, s * 2.6 + 0.4, 0, 4.3, 0.04, "concrete"))
        items.append(slab(s * 2.13 - 0.07, s * 2.13 + 0.07, 0, 4.3, 0.12, "darkalu"))
    items.append(slab(-2.2, 2.2, 3.9, 4.3, 0.16, "darkalu"))
    for i in range(26):
        items.append(slab(-2.06, 2.06, i * 0.15, i * 0.15 + 0.12, 0.05, "metal"))
    return items


def hall_entrance():
    items = [pane(-2.85, 2.85, 0.1, 4.2), slab(-3, 3, 4.2, 6, 0.09, "wall")]
    items.append(slab(-3, 3, 0, 0.1, 0.09, "concrete"))
    for i in range(6):
        x = -2.88 + i * 5.76 / 5
        items.append(slab(x - 0.05, x + 0.05, 0.1, 4.2, 0.1, "alu"))
    for z in (2.4, 4.13):
        items.append(slab(-2.95, 2.95, z, z + 0.08, 0.095, "alu"))
    return items


def arched(w, z0, spring, frame, out, bars=0):
    r = w / 2
    ring = [(r + frame, z0), (r + frame, spring), *arc(r + frame, spring, steps=12)[1:-1], (-r - frame, spring), (-r - frame, z0)]
    hole = [(r, z0 + 0.002), (r, spring), *arc(r, spring, steps=12)[1:-1], (-r, spring), (-r, z0 + 0.002)]
    items = [plate("stone", ring, [hole], -out, -0.0005, mat("stone"))]
    shape = [(r, z0), *arc(r, spring, steps=12), (-r, z0)]
    items.append(kit.from_data("pane", [(x, -0.006, z) for x, z in shape], [tuple(range(len(shape)))[::-1]], mat("pane"), False))
    for i in range(1, bars + 1):
        z = z0 + (spring - z0) * i / bars
        items.append(slab(-r, r, z - 0.02, z + 0.02, 0.026, "iron"))
    if bars:
        for x in (-r / 3, r / 3):
            items.append(slab(x - 0.015, x + 0.015, z0, spring + r * 0.92, 0.03, "iron"))
    return items


def monument_window():
    return arched(1.24, 1.8, 3.5, 0.24, 0.12, 4) + [slab(-0.95, 0.95, 1.62, 1.8, 0.2, "stone")]


def monument_door():
    items = arched(1.9, 0, 2.9, 0.34, 0.2) + leaf_door(1.9, 2.9)
    items.append(slab(-0.95, 0.95, 2.86, 2.98, 0.09, "wood"))
    items += [slab(-1.5, 1.5, 4.5, 4.66, 0.4, "stone"), slab(-1.4, 1.4, 0, 0.14, 0.4, "stone2")]
    return items


def annex_window():
    w, z0, h = 0.84, 1.05, 0.95
    return surround(w, z0, h, 0.06, 0.04, True, "concrete") + sash(w, z0, h, 2, 1, 0, "alu", "alu")


def annex_door():
    items = surround(2.3, 0, 2.2, 0.1, 0.05, False, "concrete")
    for i in range(11):
        items.append(slab(-1.15, 1.15, i * 0.2, i * 0.2 + 0.17, 0.035, "wood"))
    items.append(box((0.16, 0.03, 0.03), (0, -0.05, 0.9), "alu"))
    return items


def praca_arch():
    """Blind arch with a door and fanlight, for the ministries' street and court fronts."""
    items = arched(2.3, 0, 3.9, 0.36, 0.12)
    r = 1.15
    items += leaf_door(2.3, 2.9) + [slab(-r, r, 2.9, 3.02, 0.09, "wood")]
    for x in (-0.575, 0, 0.575):
        items.append(slab(x - 0.025, x + 0.025, 3.02, 3.9 + math.sqrt(r * r - x * x) - 0.02, 0.04, "wood"))
    items.append(slab(-r, r, 3.88, 3.94, 0.034, "wood"))
    items.append(slab(-0.2, 0.2, 5.0, 5.6, 0.2, "stone"))
    items.append(slab(-2.3, 2.3, 6.6, 6.9, 0.16, "stone"))
    return items


def polygon(points, colour, lift):
    name = f"glaze-{colour}"
    return kit.from_data(name, [(x, -lift, z) for x, z in points], [tuple(range(len(points)))], material(name, srgb(colour), 0.2), False)


def azulejo(ground, main, accent, motif):
    """Four by four hand-painted tiles, 14 cm each, on a 0.56 m cell."""
    items = []
    size = 0.14
    for i in range(4):
        for j in range(4):
            cx, cz = -0.21 + i * size, 0.07 + j * size
            half = size / 2 - 0.003
            items.append(slab(cx - half, cx + half, cz - half, cz + half, 0.004, "sash"))
            items[-1].data.materials[0] = material(f"glaze-{ground}", srgb(ground), 0.2)
            flip = 1 if (i + j) % 2 else -1

            def put(points, colour, lift):
                ring = [(cx + x * size, cz + z * size) for x, z in points]
                area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))
                items.append(polygon(ring if area > 0 else ring[::-1], colour, lift))

            if motif == 0:  # quarter circles and a star
                for sx in (-1, 1):
                    for sz in (-1, 1):
                        put([(sx * 0.48, sz * 0.48)] + [(sx * (0.48 - 0.3 * math.cos(a)), sz * (0.48 - 0.3 * math.sin(a))) for a in np.linspace(0, math.pi / 2, 6)], main, 0.006)
                put([(0.2 * (1 if k % 2 else 0.45) * math.cos(k * math.pi / 4), 0.2 * (1 if k % 2 else 0.45) * math.sin(k * math.pi / 4)) for k in range(8)], accent, 0.006)
            elif motif == 1:  # chequered diamonds
                put([(0, -0.46), (0.46, 0), (0, 0.46), (-0.46, 0)], main, 0.006)
                put([(0, -0.24), (0.24, 0), (0, 0.24), (-0.24, 0)], accent, 0.008)
            else:  # diagonal ribbons
                put([(-0.48, -0.48 * flip), (-0.18, -0.48 * flip), (0.48, 0.18 * flip), (0.48, 0.48 * flip)], main, 0.006)
                put([(0.12, -0.42 * flip), (0.42, -0.42 * flip), (0.42, -0.12 * flip)], accent, 0.006)
    return items


def clay_field():
    """Two metres square of barrel tiles, seen from above. Copies beyond the edge make it tile."""
    rows, columns = 5, 8
    pitch, lap = 2 / columns, 2 / rows
    shades = [material(f"fired-{i}", (v, v, v), 0.9) for i, v in enumerate((0.72, 0.84, 0.94, 1.0))]
    random = kit.rng(5)
    table = [[shades[random.randrange(4)] for _ in range(columns)] for _ in range(rows)]
    items = [box((4, 0.02, 4), (0, 0.05, 1), "dark")]
    items[0].data.materials[0] = material("fired-low", (0.42, 0.42, 0.42), 0.9)
    for row in range(-2, rows + 2):
        for column in range(-2, columns + 2):
            x, z = -1 + (column + 0.5) * pitch, row * lap
            verts, faces = [], []
            for t, (zz, r, lift) in enumerate(((z - 0.05, 0.1, 0.055), (z + lap, 0.078, 0.0))):
                for k in range(9):
                    a = math.pi * k / 8
                    verts.append((x + r * math.cos(a), -lift - r * 0.8 * math.sin(a), zz))
            for k in range(8):
                faces.append((k, k + 9, k + 10, k + 1))
            faces.append(tuple(range(9)))
            items.append(kit.from_data("tile", verts, faces, table[row % rows][column % columns]))
    return items


# name: (cell width, cell height, builder). The order is the layer order in the atlas,
# repeated in src/world/buildings/cells.ts.
CELLS = {
    "pom_sash": (2.9, 3.15, pom_sash),
    "pom_balcony": (2.9, 3.15, pom_balcony),
    "pom_door": (2.9, 4.1, pom_door),
    "pom_shop": (2.9, 4.1, pom_shop),
    "pom_street": (2.9, 4.1, pom_street),
    "old_sash": (2.7, 2.75, old_sash),
    "old_balcony": (2.7, 2.75, old_balcony),
    "old_door": (2.7, 3.2, old_door),
    "old_street": (2.7, 3.2, old_street),
    "old_shop": (2.7, 3.2, old_shop),
    "ave_sash": (2.75, 3.45, ave_sash),
    "ave_balcony": (2.75, 3.45, ave_balcony),
    "ave_door": (2.75, 4.2, ave_door),
    "ave_street": (2.75, 4.2, ave_street),
    "modern_sash": (3.5, 2.9, modern_sash),
    "modern_balcony": (3.5, 2.9, modern_balcony),
    "modern_door": (3.5, 3.3, modern_door),
    "modern_shop": (3.5, 3.3, modern_shop),
    "office_upper": (1.6, 3.6, office_upper),
    "office_lobby": (1.6, 4.4, office_lobby),
    "hall_panel": (6.0, 4.2, hall_panel),
    "hall_door": (6.0, 6.0, hall_door),
    "hall_entrance": (6.0, 6.0, hall_entrance),
    "monument_window": (5.4, 5.0, monument_window),
    "monument_door": (5.4, 6.0, monument_door),
    "annex_window": (3.2, 2.7, annex_window),
    "annex_door": (3.2, 2.9, annex_door),
    "praca_arch": (4.6, 7.1, praca_arch),
    "azulejo_blue": (0.56, 0.56, lambda: azulejo("#e6e6dd", "#3f6796", "#c9a24f", 0)),
    "azulejo_green": (0.56, 0.56, lambda: azulejo("#dfe0d2", "#5f8a72", "#e9e6d8", 1)),
    "azulejo_ochre": (0.56, 0.56, lambda: azulejo("#e8e2cf", "#b98a43", "#47688f", 2)),
    "clay": (2.0, 2.0, clay_field),
}
# Cells whose relief is too flat to be worth instancing stay in the atlas only.
FLAT = {"office_upper", "hall_panel", "azulejo_blue", "azulejo_green", "azulejo_ochre", "clay"}


# --- strips and roof furniture ----------------------------------------------------


def cornice():
    """One metre of moulded stone cornice; its top edge is on Z = 0."""
    return [run("cornice", [(0, -0.46), (0.06, -0.44), (0.08, -0.3), (0.16, -0.24), (0.3, -0.14), (0.34, -0.03), (0.34, 0.0), (0, 0.0)], -0.5, 0.5, mat("stone"))]


def eave():
    """One metre of tiled eave over a plain fascia, its tiles draining over the street."""
    items = [run("eave", [(0, -0.3), (0.1, -0.28), (0.12, -0.14), (0.22, -0.1), (0.24, -0.02), (0, 0.0)], -0.5, 0.5, mat("stone"))]
    # Bed of channel tiles below the covers, so no fascia shows between them.
    items.append(kit.from_data("bed", [(-0.5, -0.31, 0.01), (0.5, -0.31, 0.01), (0.5, 0.12, 0.13), (-0.5, 0.12, 0.13), (-0.5, -0.31, -0.03), (0.5, -0.31, -0.03)], [(0, 1, 2, 3), (4, 5, 1, 0)], mat("clay2"), False))
    verts, faces = [], []
    for i in range(4):
        x = -0.375 + i * 0.25
        n = len(verts)
        for y, lift, r in ((-0.36, 0.0, 0.1), (0.12, 0.14, 0.085)):
            verts += [(x + r * math.cos(math.pi * k / 4), y, lift + r * 0.8 * math.sin(math.pi * k / 4)) for k in range(5)]
        faces += [(n + k, n + k + 1, n + k + 6, n + k + 5) for k in range(4)]
        faces.append(tuple(n + k for k in reversed(range(5))))
    items.append(kit.from_data("eave", verts, faces, mat("clay")))
    return items


def ridge():
    """One metre of half-round ridge tiles; the ridge line of the roof is on Z = 0."""
    items = []
    for i in range(3):
        x0, x1 = -0.5 + i / 3, -0.5 + (i + 1) / 3
        verts = []
        for x, r in ((x0, 0.15), (x1, 0.125)):
            verts += [(x, -r * math.cos(math.pi * k / 6), r * math.sin(math.pi * k / 6) - 0.03) for k in range(7)]
        items.append(kit.from_data("ridge", verts, [(k, k + 7, k + 8, k + 1) for k in range(6)] + [tuple(range(7))], mat("clay")))
        bm = bmesh.new()
        bm.from_mesh(items[-1].data)
        bm.faces.ensure_lookup_table()
        if bm.faces[2].normal.z < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(items[-1].data)
        bm.free()
    return items


def band():
    return [slab(-0.5, 0.5, -0.1, 0.08, 0.07, "stone")]


def coping():
    """One metre of parapet coping, seen from the street and from above."""
    return [box((1.0, 0.3, 0.09), (0, 0.06, 0.045), "stone")]


def awning():
    """Rolled-out shop awning, one metre wide; the hem hangs at its front."""
    verts, faces = [], []
    stripes = 5
    for i in range(stripes + 1):
        x = -0.5 + i / stripes
        verts += [(x, -0.02, 0.0), (x, -1.12, -0.42), (x, -1.12, -0.6)]
    for i in range(stripes):
        a = i * 3
        for k in (0, 1):
            faces.append((a + k + 1, a + k + 4, a + k + 3, a + k))
    item = kit.from_data("awning", verts, faces, mat("canvas"), False)
    item.data.materials.append(mat("wood"))
    for index, polygon_ in enumerate(item.data.polygons):
        polygon_.material_index = (index // 2) % 2
    under = kit.copy(item)
    under.data.flip_normals()
    under.data.transform(Matrix.Translation((0, 0.004, -0.006)))
    return [item, under, box((1.0, 0.05, 0.06), (0, -0.03, 0.0), "metal")]


def sign():
    """Blade sign on an iron bracket."""
    return [box((0.03, 0.62, 0.03), (0, -0.33, 0.3), "iron"), box((0.05, 0.5, 0.42), (0, -0.36, 0.04), "wood"), box((0.056, 0.42, 0.06), (0, -0.36, 0.06), "canvas")]


def dormer():
    """Tiled dormer; its sill is on Z = 0 at the front and it runs back into the slope."""
    w, h, d = 1.3, 1.45, 2.6
    items = [plate("wall", [(-w / 2, -0.5), (w / 2, -0.5), (w / 2, h), (0, h + 0.42), (-w / 2, h)], [], 0.0, d, mat("wall"))]
    items += [i for i in surround(0.8, 0.12, 1.15, 0.09, 0.05)]
    items += sash(0.8, 0.12, 1.15, 2, 3, 0)
    for s in (-1, 1):
        a, b = Vector((0, 0, h + 0.5)), Vector((s * (w / 2 + 0.2), 0, h - 0.06))
        verts = [(a.x, -0.18, a.z), (b.x, -0.18, b.z), (b.x, d, b.z), (a.x, d, a.z), (a.x, -0.18, a.z - 0.09), (b.x, -0.18, b.z - 0.09), (b.x, d, b.z - 0.09)]
        faces = [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2)]
        if s < 0:
            faces = [f[::-1] for f in faces]
        items.append(kit.from_data("clay", verts, faces, mat("clay"), False))
        bm = bmesh.new()
        bm.from_mesh(items[-1].data)
        bm.faces.ensure_lookup_table()
        if bm.faces[0].normal.z < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(items[-1].data)
        bm.free()
    return items


def chimney():
    """Rendered stack with a stone cap and clay pots. Z = 0 is where it leaves the roof."""
    items = [box((0.95, 0.55, 3.0), (0, 0, 0.0), "wall"), box((1.1, 0.7, 0.12), (0, 0, 1.56), "stone")]
    for x in (-0.25, 0.25):
        items.append(kit.lathe("pot", [(0.13, 0), (0.1, 0.32), (0.13, 0.38), (0.0, 0.38)], mat("clay"), 7, "Z", (x, 0, 1.62)))
    return items


def vent():
    """Slim flue of a concrete block, under a slab cap."""
    items = [box((0.6, 0.6, 2.0), (0, 0, 0.0), "wall"), box((0.85, 0.85, 0.08), (0, 0, 1.24), "concrete")]
    for x in (-0.25, 0.25):
        for y in (-0.25, 0.25):
            items.append(box((0.08, 0.08, 0.2), (x, y, 1.1), "concrete"))
    return items


def skylight():
    items = [box((1.5, 2.4, 0.4), (0, 0, 0.18), "metal")]
    items.append(box((1.36, 1.08, 0.06), (0, -0.57, 0.4), "solar"))
    items.append(box((1.36, 1.08, 0.06), (0, 0.57, 0.4), "solar"))
    return items


def plant():
    """Packaged air-handling unit with a duct, on a frame."""
    items = [box((3.0, 1.8, 0.12), (0, 0, 0.24), "darkalu"), box((2.8, 1.6, 1.35), (0, 0, 0.98), "metal")]
    for x in (-1.2, 1.2):
        items.append(box((0.15, 1.7, 0.2), (x, 0, 0.08), "darkalu"))
    for x in (-0.7, 0.7):
        items.append(kit.lathe("fan", [(0.52, 0), (0.52, 0.16), (0.44, 0.16), (0.4, 0.05), (0, 0.05)], mat("darkalu"), 12, "Z", (x, 0, 1.65)))
    for i in range(5):
        items.append(box((2.5, 0.04, 0.08), (0, -0.82, 0.55 + i * 0.2), "darkalu"))
    items += [box((0.6, 1.2, 0.5), (1.0, 1.35, 0.7), "metal"), box((0.62, 0.5, 0.95), (1.0, 2.2, 0.475), "metal")]
    return items


def stairhead():
    """Lift and stair housing on a flat roof."""
    items = [box((3.4, 4.6, 2.7), (0, 0, 1.3), "wall"), box((3.7, 4.9, 0.14), (0, 0, 2.7), "concrete")]
    items += [box((0.9, 0.06, 2.0), (-0.7, -2.31, 1.0), "darkalu"), box((1.0, 0.06, 0.5), (0.7, -2.31, 1.9), "dark")]
    items.append(box((1.0, 1.0, 0.5), (0.6, 0.8, 3.0), "metal"))
    return items


def solar():
    """Three rows of panels tilted to the sun; the low edge faces -Y (south in place)."""
    items = []
    tilt = Matrix.Rotation(math.radians(24), 4, "X")
    for row in range(3):
        y = -2.1 + row * 2.1
        for i in range(4):
            items.append(kit.box("solar", (1.0, 1.65, 0.04), (-1.56 + i * 1.04, y, 0.52), mat("solar"), rotation=tilt))
        items.append(kit.box("rail", (4.2, 0.05, 0.05), (0, y + 0.55, 0.7), mat("alu"), rotation=tilt))
        for x in (-1.5, 1.5):
            items.append(box((0.05, 0.05, 0.75), (x, y + 0.6, 0.37), "alu"))
    return items


def post():
    """Steel column with a base plate, one metre tall; stretched under canopies."""
    return [kit.lathe("post", [(0.11, 0), (0.11, 1.0)], mat("metal"), 8, "Z"), box((0.4, 0.4, 0.03), (0, 0, 0.015), "darkalu")]


STRIPS = {
    "cornice": cornice, "eave": eave, "band": band, "coping": coping, "awning": awning, "sign": sign,
    "ridge": ridge, "dormer": dormer, "chimney": chimney, "vent": vent, "skylight": skylight, "plant": plant,
    "stairhead": stairhead, "solar": solar, "post": post,
}


# --- checks, export and the atlas ---------------------------------------------------


def clean(item):
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    thin = [f for f in bm.faces if f.calc_area() < 1e-8]
    if thin:
        bmesh.ops.delete(bm, geom=thin, context="FACES_ONLY")
    bm.to_mesh(item.data)
    bm.free()
    return item


def check(name, item):
    """Fails the build on overlapping coplanar faces that both look the same way."""
    planes = {}
    for polygon_ in item.data.polygons:
        n = polygon_.normal
        if abs(n.length - 1) > 0.01:
            raise RuntimeError(f"{name}: bad normal")
        d = n.dot(polygon_.center)
        planes.setdefault((round(n.x, 2), round(n.y, 2), round(n.z, 2), round(d, 4)), []).append(polygon_)
    axis = {0: (1, 2), 1: (0, 2), 2: (0, 1)}
    clashes = 0
    for (nx, ny, nz, _), faces in planes.items():
        # Undersides rest on the ground or another block and are never seen.
        if max(abs(nx), abs(ny), abs(nz)) < 0.99 or nz < -0.9:
            continue
        i, j = axis[max(range(3), key=lambda k: abs((nx, ny, nz)[k]))]
        rects = []
        for face in faces:
            if len(face.vertices) != 4:
                continue
            co = [item.data.vertices[v].co for v in face.vertices]
            rects.append((min(c[i] for c in co), max(c[i] for c in co), min(c[j] for c in co), max(c[j] for c in co), face.material_index))
        for a in range(len(rects)):
            for b in range(a):
                p, q = rects[a], rects[b]
                if min(p[1], q[1]) - max(p[0], q[0]) > 4e-3 and min(p[3], q[3]) - max(p[2], q[2]) > 4e-3 and (p[4] != q[4] or max(abs(nx), abs(nz)) < 0.5):
                    clashes += 1
                    print(f"[clash] {name} n=({nx},{ny},{nz})", [round(v, 3) for v in p[:4]], [round(v, 3) for v in q[:4]], item.data.materials[p[4]].name, item.data.materials[q[4]].name)
    if clashes:
        print(f"[check] {name}: {clashes} overlapping coplanar faces")
    return clashes


def tile_items(name, spec):
    return [clean(item) for item in spec()]


def build_parts(out, preview):
    parts, clashes = [], 0
    kit.reset()
    for name, spec in [*((n, c[2]) for n, c in CELLS.items() if n not in FLAT), *STRIPS.items()]:
        items = tile_items(name, spec)
        # Panes belong to the wall behind, except on dormers, which have no wall.
        solid = [i for i in items if name == "dormer" or not i.data.materials[0].name.startswith("pane")]
        for item in items:
            if item not in solid:
                bpy.data.objects.remove(item)
        for item in solid:
            kit.set_tint(item, (1, 1, 1))
        joined = kit.join(solid, name)
        clashes += check(name, joined)
        parts.append(joined)
    # Occlusion is baked one part at a time, against the wall it hangs on.
    for item in parts:
        item.hide_render = True
    for item in parts:
        item.hide_render = False
        wall = None
        if item.name in CELLS:
            w, h, _ = CELLS[item.name]
            wall = kit.box("blocker", (w, 0.02, h + 1), (0, 0.012, h / 2), mat("stone"))
        kit.bake_ao([item], 0.45, 40, 0.5, None, 0.85)
        if wall:
            bpy.data.objects.remove(wall)
        item.hide_render = True
    for item in parts:
        item.hide_render = False
    kit.export(f"{out}/models/facades.glb", parts)
    print(f"[check] {len(parts)} parts, {clashes} clashes")


def pass_material(source, mode):
    """Emission version of a material for one bake pass."""
    label = f"{mode}:{source.name}"
    made = bpy.data.materials.get(label)
    if made:
        return made
    made = bpy.data.materials.new(label)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    glow = nodes.new("ShaderNodeEmission")
    links.new(glow.outputs[0], out.inputs[0])
    name = source.name
    if mode == "colour":
        occlusion = nodes.new("ShaderNodeAmbientOcclusion")
        occlusion.inputs["Distance"].default_value = 0.4
        occlusion.samples = 8
        occlusion.inputs["Color"].default_value = source.diffuse_color
        links.new(occlusion.outputs["Color"], glow.inputs[0])
    elif mode == "relief":
        geometry = nodes.new("ShaderNodeNewGeometry")
        split = nodes.new("ShaderNodeSeparateXYZ")
        join = nodes.new("ShaderNodeCombineXYZ")
        links.new(geometry.outputs["Normal"], split.inputs[0])
        for axis, target in ((0, 0), (2, 1)):
            scale = nodes.new("ShaderNodeMath")
            scale.operation = "MULTIPLY_ADD"
            scale.inputs[1].default_value = scale.inputs[2].default_value = 0.5
            links.new(split.outputs[axis], scale.inputs[0])
            links.new(scale.outputs[0], join.inputs[target])
        join.inputs[2].default_value = 1.0 if name == "pane" else 0.0
        links.new(join.outputs[0], glow.inputs[0])
    else:
        paint = 1.0 if name == "wall" or name.startswith("fired") else 0.0
        glow.inputs[0].default_value = (paint, 1.0 if name == "wood" else 0.0, 0.0, 1)
    return made


def build_atlas(out, preview):
    rows = math.ceil(len(CELLS) / COLUMNS)
    passes = {mode: np.zeros((rows * SIZE, COLUMNS * SIZE, 3), np.float32) for mode in ("colour", "relief", "masks")}
    for index, (name, (w, h, spec)) in enumerate(CELLS.items()):
        kit.reset()
        scene = bpy.context.scene
        items = tile_items(name, spec)
        if name != "clay":
            items.append(kit.box("wall", (w * 3, 0.02, h * 3), (0, 0.01, h / 2), mat("wall")))
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        scene.collection.objects.link(camera)
        camera.data.type = "ORTHO"
        camera.data.sensor_fit = "HORIZONTAL"
        camera.data.ortho_scale = w
        camera.location = (0, -20, h / 2)
        camera.rotation_euler = (math.pi / 2, 0, 0)
        scene.camera = camera
        scene.render.resolution_x = scene.render.resolution_y = SIZE
        # Squeeze a cell of any proportion into a square layer.
        aspect = h / w
        scene.render.pixel_aspect_x = max(1.0, 1 / aspect)
        scene.render.pixel_aspect_y = max(1.0, aspect)
        scene.render.filter_size = 1.2
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        scene.render.image_settings.color_depth = "8"
        scene.cycles.use_denoising = False
        originals = [[slot.material for slot in item.material_slots] for item in items]
        for mode, target in passes.items():
            scene.view_settings.view_transform = "Standard" if mode == "colour" else "Raw"
            scene.cycles.samples = 48 if mode == "colour" else 24
            for item, sources in zip(items, originals):
                for slot, source in zip(item.material_slots, sources):
                    slot.material = pass_material(source, mode)
            path = f"/tmp/lisboa-facade-{mode}.png"
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            image = bpy.data.images.load(path)
            image.colorspace_settings.name = "Non-Color"
            pixels = np.empty(SIZE * SIZE * 4, np.float32)
            image.pixels.foreach_get(pixels)
            bpy.data.images.remove(image)
            row, column = divmod(index, COLUMNS)
            top = (rows - 1 - row) * SIZE
            target[top : top + SIZE, column * SIZE : (column + 1) * SIZE] = pixels.reshape(SIZE, SIZE, 4)[:, :, :3]
        print(f"[atlas] {index} {name}")
    folder = pathlib.Path(out) / "facades"
    folder.mkdir(exist_ok=True)
    kit.reset()
    for mode, pixels in passes.items():
        height, width, _ = pixels.shape
        image = bpy.data.images.new(mode, width, height)
        image.colorspace_settings.name = "Non-Color"
        full = np.ones((height, width, 4), np.float32)
        full[:, :, :3] = pixels
        image.pixels.foreach_set(full.ravel())
        image.filepath_raw = str(folder / f"{mode}.png")
        image.file_format = "PNG"
        image.save()


def contact_sheet(path):
    """Every part side by side on a wall, for review."""
    kit.reset()
    bpy.ops.import_scene.gltf(filepath=str(HERE.parent.parent / "src/assets/models/facades.glb"))
    items = [i for i in bpy.context.scene.objects if i.type == "MESH"]
    names = [i.name for i in items]
    for made in {slot.material for item in items for slot in item.material_slots}:
        # glTF puts the baked occlusion in the mesh's active colour attribute.
        nodes, links = made.node_tree.nodes, made.node_tree.links
        shader = nodes.get("Principled BSDF")
        colour, mix = nodes.new("ShaderNodeVertexColor"), nodes.new("ShaderNodeMixRGB")
        colour.layer_name = items[0].data.color_attributes[0].name
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        mix.inputs[1].default_value = shader.inputs["Base Color"].default_value
        links.new(colour.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], shader.inputs["Base Color"])
    cells = [i for i in items if i.name in CELLS]
    rest = [i for i in items if i.name not in CELLS]
    x = 0.0
    for item in cells:
        w = CELLS[item.name][0]
        item.location = (x + w / 2, 0, 0)
        x += w + 0.3
    kit.box("stage", (x + 4, 0.02, 7.4), (x / 2, 0.02, 3.4), material("stage", (0.6, 0.45, 0.25), 0.9))
    for i in range(3):
        cx = x * (i + 0.5) / 3
        kit.preview(f"{path}/cells-{i}.png", (cx, 0, 2.3), (cx + 6, -26, 4.5), 36, (1700, 700), 20, (48, 0, 30))
    for item in cells:
        item.hide_render = True
    bpy.data.objects["stage"].hide_render = True
    x = 0.0
    for item in rest:
        item.location = (x + 1.5, 0, 0)
        x += 4.6
    for i in range(3):
        cx = x * (i + 0.5) / 3
        kit.preview(f"{path}/roof-{i}.png", (cx, 0, 0.8), (cx + 7, -20, 9), 38, (1700, 700), 20, (48, 0, 30))
    print("[parts]", names)


if __name__ == "__main__":
    arguments = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    preview = arguments[arguments.index("--preview") + 1] if "--preview" in arguments else None
    out = str(HERE.parent.parent / "src" / "assets")
    everything = "--parts" not in arguments and "--atlas" not in arguments
    if everything or "--parts" in arguments:
        build_parts(out, preview)
    if everything or "--atlas" in arguments:
        build_atlas(out, preview)
    if preview:
        pathlib.Path(preview).mkdir(parents=True, exist_ok=True)
        contact_sheet(preview)
