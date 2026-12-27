"""The 25 de Abril and Cristo Rei seen from the other bank, in Lisbon world metres.

Build just these silhouettes with:
    blender -b -P tools/blender/glb/build.py -- estuary
"""

from mathutils import Matrix, Vector

import kit
import skyline
from far import simplify
from skyline import BRIDGE_GREY, BRIDGE_RED, BRIDGE_RED_DARK, bar_between, block, rod


# Samples of bridgeAlignment() in bridge.ts. Keep the curved Alcântara approach
# and the exact four OSM suspension stations. Blender's north is game -Z.
APPROACH = [
    (-3604.64, 89.73, 46.40), (-3642.61, -55.00, 47.21),
    (-3687.14, -198.23, 48.55), (-3730.30, -341.75, 50.22),
    (-3756.91, -489.20, 52.05), (-3759.38, -638.93, 53.84),
    (-3740.83, -787.69, 55.41), (-3714.99, -935.44, 56.57),
]
SPANS = [
    (-3698.95, -1027.00, 57), (-3618.85, -1504.98, 64),
    (-3448.09, -2503.42, 64), (-3366.10, -2978.53, 66),
]
SOUTH = (-3340.46, -3117.29, 71.88)
UP = Vector((0, 0, 1))


def crossing():
    pieces = []
    for a, b in zip(APPROACH + [SPANS[-1]], APPROACH[1:] + [SPANS[0], SOUTH]):
        a, b = Vector(a), Vector(b)
        pieces.append(bar_between(a - UP * 3, b - UP * 3, 24, 7, BRIDGE_GREY, 0))
        count = round((b - a).length / 62)
        for i in range(count):
            p = a.lerp(b, (i + 0.5) / count)
            pieces.append(block((9, 5, p.z), (p.x, p.y, p.z / 2 - 2), BRIDGE_GREY))

    cross = (Vector(SPANS[-1]) - Vector(SPANS[0])).cross(UP).normalized()
    for index, station in enumerate(SPANS):
        centre = Vector(station)
        if index in (0, 3):
            pieces.append(block((38, 28, centre.z), centre - UP * (centre.z / 2 + 1), BRIDGE_GREY))
            continue
        centre.z = 0
        pieces.append(block((48, 20, 15), centre + UP * 3, BRIDGE_GREY))
        for side in (-1, 1):
            foot = centre + cross * (13.8 * side)
            pieces.append(block((6.2, 8.6, 184), foot + UP * 100, BRIDGE_RED))
        for z in (51, 103, 148, 187):
            p = centre + UP * z
            pieces.append(bar_between(p - cross * 14, p + cross * 14, 5, 4, BRIDGE_RED, 0))
        for z in (64, 103, 148):
            for side in (-1, 1):
                p = centre + cross * (13.8 * side) + UP * z
                pieces.append(bar_between(p, p - cross * (27.6 * side) + UP * 40, 1.8, 2, BRIDGE_RED_DARK, 0))

    for span, (a, b) in enumerate(zip(SPANS, SPANS[1:])):
        a, b = Vector(a), Vector(b)
        main = span == 1
        count = 32 if main else 16
        decks, cables = [], []
        for i in range(count + 1):
            t = i / count
            arch = 4 * t * (1 - t)
            point = a.lerp(b, t)
            point.z += 4 * arch if main else 0
            decks.append(point)
            cable = point.copy()
            start = 190 if span else a.z + 2.5
            end = 190 if span != 2 else b.z + 2.5
            cable.z = start + (end - start) * t - (119 if main else 14) * arch
            cables.append(cable)
        for side in (-1, 1):
            edge = cross * (13.8 * side)
            # One low-resolution pixel at the opposite waterfront. Thinner
            # wires break into a dotted line as the eye moves along the quay.
            pieces.append(rod([p + edge for p in cables], 3.7, BRIDGE_RED, 4))
            for i in range(1, count):
                pieces.append(bar_between(decks[i] + edge, cables[i] + edge, 3, 3, BRIDGE_RED_DARK, 0))
        for i in range(0, count, 4):
            p, q = decks[i], decks[i + 4]
            pieces.append(bar_between(p - UP * 2, q - UP * 2, 25, 6.8, BRIDGE_RED, 0))
            pieces.append(bar_between(p - UP * 10, q - UP * 10, 24, 4, BRIDGE_RED_DARK, 0))
        for i in range(count):
            p, q = decks[i], decks[i + 1]
            pieces.append(bar_between(p - UP * (10 if i % 2 else 1), q - UP * (1 if i % 2 else 10), 2, 2, BRIDGE_RED, 0))
    return kit.join(pieces, "estuary-bridge")


def sanctuary():
    # The terrace is 111.69 m on the Almada tiles. Keep the open arches and
    # the sculpt's own outstretched hands instead of reducing it to a cross.
    original = kit.join(skyline.cristo(), "sanctuary")
    statue = simplify(original, "estuary-cristo", 1800, smallest=1.8, relight_longest=0)
    kit.transform(statue, Matrix.Translation((-3035.86, -3214.01, 111.99)))
    return statue


def bluff():
    # A low skirt under the sanctuary outside terrain streaming range. Sampled
    # from the south-bank height field, including the notch at the A2.
    ridge = [
        (-4110, 3200, 3), (-3790, 3230, 32), (-3640, 3190, 58),
        (-3490, 3080, 84), (-3370, 3110, 65), (-3250, 3150, 75),
        (-3150, 3150, 92), (-3070, 3190, 112), (-3000, 3190, 112),
        (-2920, 3140, 108), (-2850, 3100, 109), (-2690, 3000, 90),
        (-2530, 2940, 80), (-2340, 2880, 64), (-2150, 2780, 75),
        (-1970, 2680, 65), (-1680, 2610, 44), (-1330, 2470, 2),
    ]
    vertices, faces = [], []
    for i, (x, z, y) in enumerate(ridge):
        vertices.extend([(x, -z + 200, -3), (x, -z + 80, y * 0.62), (x, -z, y),
                         (x, -z - 110, y), (x, -z - 300, -3)])
        if i:
            for j in range(4):
                k = 5 * i + j
                faces.append((k - 5, k - 4, k + 1, k))
    item = kit.from_data("estuary-bluff", vertices, faces, skyline.stone(), False)
    kit.set_tint(item, lambda p: kit.srgb("#717556" if p.z > 70 else "#646557"))
    return item


def build(name, out, preview=None):
    kit.reset()
    parts = [crossing(), sanctuary(), bluff()]
    for item in parts:
        colors = item.data.color_attributes
        colors.active_color = colors["tint"]
        colors.render_color_index = colors.find("tint")
    kit.export(f"{out}/{name}.glb", parts)
