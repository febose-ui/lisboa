"""The 28E tram and the Tagus ferry: original models in the arrangement of the real ones.

Forward is +Y. The tram stands on the rail tops, the ferry floats at z = 0. Each file
holds the model and a `-far` version with dark windows and no interior.
"""

import math

from mathutils import Matrix, Vector

import kit
from kit import box, lathe, material, srgb, tube


def paints():
    def m(name, colour, roughness=0.5, metal=0.0):
        return material(name, srgb(colour), roughness, metal)

    return {
        "yellow": m("body", "#eeb111", 0.3),
        "white": m("cream", "#f1ede2", 0.4),
        "roof": m("roof", "#d9d5c9", 0.6),
        "dark": m("frame", "#24231f", 0.7),
        "glass": m("glass", "#1c2a30", 0.06),
        "pane": m("pane", "#22313a", 0.1),
        "chrome": m("chrome", "#c9ccd0", 0.2, 0.9),
        "steel": m("steel", "#6d6e70", 0.4, 0.8),
        "brass": m("brass", "#b98d3e", 0.3, 0.85),
        "lamp": m("headlight", "#fff4d8", 0.2),
        "red": m("taillight", "#8d1712", 0.3),
        "wood": m("cabin-wood", "#8a5530", 0.5),
        "lining": m("cabin-lining", "#d8c8a4", 0.6),
        "blind": m("cabin-blind", "#f4e6c0", 0.5),
        "ink": m("ink", "#1d1c1a", 0.6),
        "orange": m("hull", "#e2611c", 0.35),
        "keel": m("keel", "#7a2417", 0.7),
        "deck": m("deck", "#7f8a86", 0.85),
        "bench": m("bench", "#2f5d7c", 0.5),
    }


def face(ring, mat, away=(0, 0, 0), flip=False):
    """One flat face turned away from a point, or towards it when flipped."""
    a, b, c = (Vector(p) for p in ring[:3])
    normal = (b - a).cross(c - a)
    middle = sum((Vector(p) for p in ring), Vector()) / len(ring)
    outward = normal.dot(middle - Vector(away)) > 0
    if outward == flip:
        ring = ring[::-1]
    return kit.from_data("face", ring, [tuple(range(len(ring)))], mat, False)


def bar(a, b, z, height, depth, mat, out=0.0, bevel=0.0, trim=0.0):
    """A beam along the wall from a to b, standing `out` proud of it."""
    a, b = Vector((*a, 0)), Vector((*b, 0))
    along = b - a
    normal = Vector((along.y, -along.x, 0)).normalized()
    at = (a + b) / 2 + normal * out + Vector((0, 0, z))
    turn = Matrix.Rotation(math.atan2(along.y, along.x), 4, "Z")
    return box("bar", (along.length - trim, depth, height), at, mat, bevel, 2, turn)


def loft(rings, mat, cap=True, smooth=40):
    """Skin between rings of equal length; the ends may be closed."""
    n = len(rings[0])
    verts = [p for ring in rings for p in ring]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
    if cap:
        faces.append(tuple(range(n))[::-1])
        faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    import bmesh

    item = kit.from_data("loft", verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return kit.smooth_by_angle(item, smooth)


# --- tram -----------------------------------------------------------------------

W, FLOOR, WAIST, HEAD, EAVES = 1.12, 0.82, 1.5, 2.36, 2.58
SIDE, NOSE = 3.02, 4.2
WHEEL, AXLES = 0.36, (-1.3, 1.3)

# Anticlockwise from the rear right corner of the saloon.
OUTLINE = [
    (W, -SIDE), (W, SIDE), (1.0, 3.72), (0.5, NOSE), (-0.5, NOSE), (-1.0, 3.72),
    (-W, SIDE), (-W, -SIDE), (-1.0, -3.72), (-0.5, -NOSE), (0.5, -NOSE), (1.0, -3.72),
]


def tram_end(p, e, fine):
    """What hangs on the driving end: lamp, route board, number and fender."""
    items = []
    y = e * NOSE
    turn = Matrix.Rotation(0 if e > 0 else math.pi, 4, "Z")
    upright = Matrix.Rotation(math.pi if e > 0 else 0, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    items.append(box("board", (0.86, 0.16, 0.27), (0, y + e * 0.03, 2.8), p["ink"], 0.02 if fine else 0))
    items.append(box("blind", (0.78, 0.01, 0.2), (0, y + e * 0.112, 2.8), p["blind"]))
    items.append(box("fender", (1.5, 0.16, 0.1), (0, y + e * 0.06, 0.5), p["dark"], 0.03 if fine else 0))
    if not fine:
        items.append(box("lamp", (0.26, 0.05, 0.26), (0, y + e * 0.05, 1.14), p["lamp"]))
        return items
    items.append(kit.text("route", "28E", 0.205, p["ink"], Matrix.Translation((0, y + e * 0.123, 2.8)) @ upright, 0.002))
    items.append(kit.text("number", "28", 0.17, p["ink"], Matrix.Translation((-e * 0.33, y + e * 0.022, 1.14)) @ upright, 0.001))
    place = Matrix.Translation((0, y + e * 0.01, 1.14)) @ turn
    items += [
        kit.transform(part, place)
        for part in (
            lathe("rim", [(0, 0), (0.16, 0), (0.17, 0.07), (0.15, 0.1), (0.135, 0.075)], p["chrome"], 28, "Y"),
            lathe("lens", [(0, 0.112), (0.07, 0.102), (0.137, 0.075)], p["lamp"], 28, "Y", sharp=60),
        )
    ]
    for s in (-1, 1):
        tail = lathe("tail", [(0, 0.05), (0.04, 0.04), (0.05, 0)], p["red"], 14, "Y", sharp=60)
        items.append(kit.transform(tail, Matrix.Translation((s * 0.4, y + e * 0.01, 0.84)) @ turn))
        # The tray that catches whatever falls in front of the wheels.
        items.append(tube("tray-arm", [(s * 0.62, y - e * 0.3, 0.42), (s * 0.62, y + e * 0.2, 0.2)], [0.022] * 2, p["dark"], 7))
    for i in range(5):
        items.append(tube("tray", [(-0.62, y + e * (0.2 - i * 0.06), 0.2 + i * 0.026), (0.62, y + e * (0.2 - i * 0.06), 0.2 + i * 0.026)], [0.013] * 2, p["dark"], 6))
    items.append(box("coupler", (0.16, 0.3, 0.12), (0, y + e * 0.12, 0.6), p["steel"], 0.02))
    items.append(tube("wiper", [(-0.02, y + e * 0.03, 1.6), (0.2, y + e * 0.035, 2.0)], [0.009] * 2, p["dark"], 6))
    items.append(tube("blade", [(0.2, y + e * 0.05, 1.74), (0.2, y + e * 0.05, 2.23)], [0.012] * 2, p["dark"], 6))
    for s in (-1, 1):
        arm = [(s * 1.05, e * 3.52, 2.27), (s * 1.28, e * 3.67, 2.3), (s * 1.32, e * 3.72, 2.14)]
        items.append(tube("mirror-arm", arm, [0.016] * 3, p["dark"], 7))
        items.append(box("mirror-backing", (0.15, 0.05, 0.24), (s * 1.32, e * 3.72, 2.04), p["dark"], 0.022, 2))
        items.append(box("mirror", (0.13, 0.008, 0.215), (s * 1.32, e * 3.692, 2.04), p["chrome"], 0.003, 1))
    # The driver's stand: controller, brake wheel and a stool.
    items.append(box("controller", (0.34, 0.26, 0.66), (-e * 0.3, y - e * 0.34, FLOOR + 0.33), p["dark"], 0.04))
    items.append(lathe("handle", [(0, 0.03), (0.1, 0.03), (0.11, 0.015), (0.1, 0), (0, 0)], p["brass"], 18, "Z", (-e * 0.3, y - e * 0.34, FLOOR + 0.68)))
    items.append(lathe("brake", [(0.15, 0), (0.165, 0.014), (0.15, 0.028), (0.135, 0.014), (0.15, 0)], p["brass"], 22, "Z", (e * 0.22, y - e * 0.32, FLOOR + 0.72)))
    items.append(tube("brake-post", [(e * 0.22, y - e * 0.32, FLOOR), (e * 0.22, y - e * 0.32, FLOOR + 0.73)], [0.022] * 2, p["steel"], 8))
    return items


def tram_wall(p, a, b, kind, fine):
    """One facet of the car: panel, belt, glazing and lintel."""
    glass = p["glass" if fine else "pane"]
    ends = lambda z0, z1: [(*a, z0), (*b, z0), (*b, z1), (*a, z1)]  # noqa: E731
    low = 0.56
    bevel = 0.012 if fine else 0
    door = kind == "door"
    sill = 1.24 if door else WAIST
    items = [face(ends(low, sill), p["yellow"]), face(ends(sill, HEAD), glass), face(ends(HEAD, EAVES), p["white"])]
    items.append(bar(a, b, 0.57, 0.1, 0.07, p["dark"], 0, bevel))
    items.append(bar(a, b, HEAD + 0.01, 0.07, 0.07, p["white"], 0, bevel))
    items.append(bar(a, b, EAVES - 0.02, 0.07, 0.1, p["white"], 0.01, bevel))
    items.append(bar(a, b, sill, 0.08, 0.08, p["white"], 0.005, bevel))
    if not fine:
        return items
    # Inside: lining below the glass, seen through it.
    items.append(face(ends(FLOOR, sill), p["wood"], flip=True))
    items[-1].data.transform(Matrix.Diagonal((0.975, 0.992, 1, 1)))
    items.append(face(ends(HEAD, EAVES), p["lining"], flip=True))
    items[-1].data.transform(Matrix.Diagonal((0.975, 0.992, 1, 1)))
    va, vb = Vector(a), Vector(b)
    if door:
        middle = (va + vb) / 2
        items.append(box("leaf", (0.06, 0.05, HEAD - 0.62), (*middle, (HEAD + 0.62) / 2), p["white"], 0.01))
        items.append(bar(a, b, 0.4, 0.04, 0.3, p["steel"], 0.12, 0.01, 0.08))
        for q in (va.lerp(vb, 0.15), va.lerp(vb, 0.85)):
            items.append(box("hanger", (0.03, 0.03, 0.22), (q.x, q.y, 0.48), p["dark"]))
        grip = middle.lerp(vb, 0.25)
        out = Vector((math.copysign(0.05, grip.x), 0))
        items.append(tube("grip", [(*(grip + out), 1.0), (*(grip + out * 1.3), 1.25), (*(grip + out), 1.5)], [0.013] * 3, p["brass"], 8))
        return items
    # Coach lines on the enamel.
    for z in (0.7, WAIST - 0.14):
        items.append(bar(a, b, z, 0.014, 0.012, p["white"], 0.004, 0, 0.16))
    return items


def tram_saloon(p, fine):
    items = []
    bays = 6
    ys = [-SIDE + 2 * SIDE * i / bays for i in range(bays + 1)]
    for s in (-1, 1):
        for y in ys:
            items.append(box("post", (0.08, 0.1 if y not in (ys[0], ys[-1]) else 0.14, HEAD - WAIST + 0.06), (s * (W - 0.005), y, (HEAD + WAIST) / 2), p["white"], 0.014 if fine else 0))
        if not fine:
            continue
        for a, b in zip(ys, ys[1:]):
            items.append(box("sash", (0.035, b - a - 0.1, 0.035), (s * W, (a + b) / 2, 2.1), p["white"]))
            # Rounded upper corners, as on the wooden bodies.
            for corner, sign in ((a + 0.05, 1), (b - 0.05, -1)):
                r = 0.11
                ring = [(s * (W + 0.012), corner, HEAD - 0.02)]
                ring += [(s * (W + 0.012), corner + sign * r * (1 - math.sin(t)), HEAD - 0.02 - r * (1 - math.cos(t))) for t in [i / 5 * math.pi / 2 for i in range(6)]]
                items.append(face(ring, p["white"]))
        items.append(kit.text("side", "28E", 0.2, p["ink"], Matrix.Translation((s * (W + 0.004), 0, 1.04)) @ Matrix.Rotation(s * math.pi / 2, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X"), 0.001))
    for x, y in OUTLINE[2:6] + OUTLINE[8:]:
        items.append(box("pillar", (0.07, 0.07, HEAD - 0.6), (x * 0.985, y * 0.996, (HEAD + 0.6) / 2), p["white"], 0.02 if fine else 0, 2, Matrix.Rotation(math.pi / 5, 4, "Z")))
    items.append(face([(x * 0.99, y * 0.995, FLOOR) for x, y in OUTLINE], p["wood"], (0, 0, -9)))
    if not fine:
        return items
    items.append(face([(x * 0.98, y * 0.99, EAVES + 0.02) for x, y in OUTLINE], p["lining"], (0, 0, 9)))
    for i, y in enumerate(ys[:-1]):
        y = y + SIDE / bays
        way = 1 if i < bays / 2 else -1
        for s in (-1, 1):
            items.append(box("seat", (0.74, 0.4, 0.05), (s * 0.66, y, FLOOR + 0.44), p["wood"], 0.015))
            items.append(box("seat-back", (0.74, 0.04, 0.5), (s * 0.66, y - way * 0.2, FLOOR + 0.7), p["wood"], 0.012))
            items.append(box("seat-leg", (0.06, 0.32, 0.42), (s * 0.4, y, FLOOR + 0.21), p["dark"]))
            items.append(tube("seat-rail", [(s * 0.3, y - way * 0.2, FLOOR + 0.46), (s * 0.3, y - way * 0.2, FLOOR + 1.02)], [0.014] * 2, p["brass"], 7))
        items.append(lathe("bulb", [(0, -0.07), (0.05, -0.055), (0.075, -0.02), (0.08, 0)], p["lamp"], 12, "Z", (0, y, EAVES + 0.01), 60))
    for s in (-1, 1):
        items.append(tube("strap-rail", [(s * 0.42, -SIDE, 2.44), (s * 0.42, SIDE, 2.44)], [0.013] * 2, p["brass"], 7))
    return items


def tram_roof(p, fine):
    steps = [(-0.07, 0.0), (-0.08, 0.05), (-0.03, 0.13), (0.1, 0.22), (0.3, 0.3), (0.56, 0.35), (0.85, 0.375)]
    if not fine:
        steps = steps[::2]
    rings = [[(x * (1 - d / W), y * (1 - d / NOSE), EAVES + z) for x, y in OUTLINE] for d, z in steps]
    items = [loft(rings, p["roof"], True, 50)]
    y0 = -0.2
    top = EAVES + 0.36
    items.append(tube("pole", [(0, y0, top + 0.22), (0, y0 - 3.4, 5.52)], [0.028, 0.018], p["dark"], 8 if fine else 4))
    items.append(box("shoe", (0.05, 0.16, 0.07), (0, y0 - 3.44, 5.55), p["steel"]))
    items.append(box("pole-base", (0.44, 0.7, 0.1), (0, y0, top + 0.05), p["dark"], 0.02 if fine else 0))
    if not fine:
        return items
    items.append(lathe("pivot", [(0, 0.2), (0.07, 0.2), (0.1, 0.1), (0.14, 0)], p["steel"], 16, "Z", (0, y0, top + 0.08)))
    for s in (-1, 1):
        items.append(tube("spring", [(s * 0.1, y0 + 0.3, top + 0.14), (s * 0.05, y0 - 0.5, top + 0.52)], [0.024] * 2, p["steel"], 8))
        items.append(tube("walk", [(s * 0.62, -2.6, top - 0.02), (s * 0.62, 2.6, top - 0.02)], [0.02] * 2, p["roof"], 6))
    for y in (-2.3, 1.5, 2.6):
        items.append(box("vent", (0.3, 0.42, 0.13), (0, y, top + 0.05), p["roof"], 0.04))
        for offset in (-0.12, -0.04, 0.04, 0.12):
            items.append(box("louvre", (0.22, 0.03, 0.012), (0, y + offset, top + 0.116), p["dark"]))
    return items


def tram_gear(p, fine):
    items = [box("frame", (1.72, 6.3, 0.2), (0, 0, 0.62), p["dark"], 0.02 if fine else 0)]
    for s in (-1, 1):
        items.append(box("truck", (0.07, 3.6, 0.16), (s * 0.68, 0, WHEEL + 0.06), p["dark"], 0.02 if fine else 0))
        for y in AXLES:
            profile = [(0, 0.05), (0.08, 0.05), (0.1, 0.02), (0.27, 0.02), (0.3, 0.045), (WHEEL, 0.045), (WHEEL, -0.03), (WHEEL + 0.025, -0.036), (WHEEL + 0.025, -0.056), (0, -0.056)]
            rim = lathe("wheel", profile if fine else [(0, 0.05), (WHEEL, 0.05), (WHEEL, -0.05), (0, -0.05)], p["steel"], 28 if fine else 12, "X")
            if s < 0:
                kit.transform(rim, Matrix.Rotation(math.pi, 4, "Z"))
            items.append(kit.transform(rim, Matrix.Translation((s * 0.45, y, WHEEL))))
            if not fine:
                continue
            items.append(box("axle-box", (0.13, 0.2, 0.2), (s * 0.73, y, WHEEL), p["dark"], 0.03))
            for d in (-0.32, 0.32):
                items.append(lathe("coil", [(0.045, 0), (0.06, 0.03), (0.045, 0.06), (0.06, 0.09), (0.045, 0.12), (0.06, 0.15), (0.045, 0.18)], p["steel"], 10, "Z", (s * 0.7, y + d, WHEEL + 0.12)))
        if fine:
            items.append(box("step-guard", (0.03, 1.5, 0.12), (s * 0.95, 0, 0.42), p["dark"], 0.01))
    if fine:
        for y in AXLES:
            items.append(tube("axle", [(-0.7, y, WHEEL), (0.7, y, WHEEL)], [0.05] * 2, p["steel"], 10))
    return items


def tram(p, fine):
    items = tram_gear(p, fine) + tram_saloon(p, fine) + tram_roof(p, fine)
    for i, (a, b) in enumerate(zip(OUTLINE, OUTLINE[1:] + OUTLINE[:1])):
        kind = "side" if i in (0, 6) else "door" if i in (1, 5, 7, 11) else "end"
        items += tram_wall(p, a, b, kind, fine)
    for e in (-1, 1):
        items += tram_end(p, e, fine)
    return items


# --- ferry ----------------------------------------------------------------------

FL, FW, DECK = 20.0, 5.0, 1.5


def beam_at(y, z):
    """Half breadth of the hull: full amidships, fine at both ends and at the keel."""
    t = abs(y) / FL
    plan = max(0.0, 1 - t ** (3.4 if y > 0 else 5)) ** 0.62
    depth = min(1.0, max(0.0, (z + 1.7) / 2.4)) ** 0.35
    return max(0.03, FW * plan * (depth * (1 - 0.18 * t) + 0.18 * t * min(1, (z + 1.7) / 3.2)))


def sheer(y):
    return DECK + 0.85 * max(0.0, y / FL) ** 2.4 + 0.25 * max(0.0, -y / FL) ** 2


def hull(p, fine):
    items = []
    n = 34 if fine else 14
    ys = [-FL + 2 * FL * (0.5 - 0.5 * math.cos(math.pi * i / n)) for i in range(n + 1)]
    def strake(low, high, mat, out=0.0, steps=1):
        verts, faces = [], []
        for s in (1, -1):
            base = len(verts)
            for y in ys:
                for k in range(steps + 1):
                    z = low(y) + (high(y) - low(y)) * k / steps
                    verts.append((s * (beam_at(y, z) + out), y, z))
            row = steps + 1
            for i in range(n):
                for k in range(steps):
                    a = base + i * row + k
                    quad = (a, a + row, a + row + 1, a + 1)
                    faces.append(quad if s > 0 else quad[::-1])
        return kit.smooth_by_angle(kit.from_data("strake", verts, faces, mat), 40)
    items.append(strake(lambda y: -1.6, lambda y: 0.12, p["keel"], 0, 5 if fine else 2))
    items.append(strake(lambda y: 0.12, lambda y: sheer(y) - 0.3, p["orange"], 0, 3 if fine else 1))
    items.append(strake(lambda y: sheer(y) - 0.3, lambda y: sheer(y) + 0.02, p["white"], 0.05))
    # Bulwark, with an inner face.
    items.append(strake(lambda y: sheer(y), lambda y: sheer(y) + 0.75, p["white"]))
    inner = strake(lambda y: sheer(y), lambda y: sheer(y) + 0.75, p["white"], -0.08)
    inner.data.flip_normals()
    items.append(inner)
    deck = []
    for y in ys:
        deck += [(beam_at(y, sheer(y)), y, sheer(y)), (-beam_at(y, sheer(y)), y, sheer(y))]
    items.append(kit.from_data("deck", deck, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1)[::-1] for i in range(n)], p["deck"], False))
    if deck and items[-1].data.polygons[0].normal.z < 0:
        items[-1].data.flip_normals()
    if fine:
        for s in (-1, 1):
            rail = [(s * (beam_at(y, sheer(y) + 0.75) - 0.04), y, sheer(y) + 0.78) for y in ys]
            items.append(tube("cap", rail, [(0.09, 0.04)] * len(rail), p["orange"], 8, up=(0, 0, 1)))
            fender = [(s * (beam_at(y, sheer(y) - 0.32) + 0.07), y, sheer(y) - 0.34) for y in ys[2:-2]]
            items.append(tube("fender", fender, [0.1] * len(fender), p["dark"], 8))
    return items


def cabin(p, half, y0, y1, z, height, nose, windows, fine, sill=0.95, top=0.55):
    """A deckhouse with a raked, faceted front and a row of windows between posts."""
    outline = [(half, y0), (half, y1), (half * 0.55, y1 + nose), (-half * 0.55, y1 + nose), (-half, y1), (-half, y0)]
    items = []
    glass = p["glass" if fine else "pane"]
    lintel = z + height - top
    centre = (0, (y0 + y1) / 2, z + height / 2)
    for i, (a, b) in enumerate(zip(outline, outline[1:] + outline[:1])):
        def ring(low, high):
            return [(*a, low), (*b, low), (*b, high), (*a, high)]
        items.append(face(ring(z, z + sill), p["white"], centre))
        items.append(face(ring(z + sill, lintel), glass, centre))
        items.append(face(ring(lintel, z + height), p["white"], centre))
        length = (Vector(a) - Vector(b)).length
        count = max(1, round(length / windows))
        for k in range(count + 1):
            at = Vector(a).lerp(Vector(b), k / count)
            angle = math.atan2(b[1] - a[1], b[0] - a[0])
            items.append(box("post", (0.34 if fine else 0.4, 0.07, lintel - z - sill + 0.04), (*at, (lintel + z + sill) / 2), p["white"], 0.02 if fine else 0, 2, Matrix.Rotation(angle, 4, "Z")))
        if fine:
            for level in (z + sill, lintel):
                items.append(bar(a, b, level, 0.07, 0.1, p["white"], 0.01, 0.015))
            items.append(face(ring(z, z + sill), p["lining"], centre, True))
            items[-1].data.transform(Matrix.Translation((0, (y0 + y1) / 2, 0)) @ Matrix.Diagonal((0.98, 0.99, 1, 1)) @ Matrix.Translation((0, -(y0 + y1) / 2, 0)))
    roof = [(x * 1.06, y + (0.35 if y > y1 - 0.01 else -0.35 if y < y0 + 0.01 else 0)) for x, y in outline]
    items.append(loft([[(x, y, z + height + d) for x, y in roof] for d in (0, 0.14)], p["roof"], True, 30))
    if fine:
        for k in range(int((y1 - y0) / 2.2)):
            y = y0 + 1.2 + k * 2.2
            for s in (-1, 1):
                items.append(box("bench", (half * 0.62, 0.5, 0.08), (s * half * 0.5, y, z + 0.5), p["bench"], 0.03))
                items.append(box("bench-back", (half * 0.62, 0.07, 0.55), (s * half * 0.5, y - 0.24, z + 0.78), p["bench"], 0.03))
        items.append(box("strip-light", (0.16, y1 - y0 - 1, 0.05), (0, (y0 + y1) / 2, z + height - 0.04), p["lamp"]))
    return items


def railing(p, points, z, closed=False, height=1.0):
    """Stanchions with three rails."""
    items = []
    path = [Vector((*q, z)) for q in points]
    if closed:
        path.append(path[0])
    for level in (0.36, 0.7, height):
        items.append(tube("rail", [q + Vector((0, 0, level)) for q in path], [0.028 if level == height else 0.018] * len(path), p["white"], 6))
    for a, b in zip(path, path[1:]):
        count = max(1, round((b - a).length / 1.5))
        for k in range(count):
            q = a.lerp(b, k / count)
            items.append(tube("stanchion", [q, q + Vector((0, 0, height))], [0.024] * 2, p["white"], 6))
    return items


def ferry(p, fine):
    items = hull(p, fine)
    items += cabin(p, 4.15, -14.5, 9.2, DECK, 2.6, 1.8, 1.55, fine)
    upper = DECK + 2.74
    items += cabin(p, 3.5, -7.5, 6.0, upper, 2.35, 1.4, 1.55, fine)
    bridge = upper + 2.49
    items += cabin(p, 2.1, 2.2, 4.6, bridge, 2.1, 0.8, 1.0, fine, 0.9, 0.35)
    # Funnel with a dark cap, and the mast behind the wheelhouse.
    section = [(math.cos(t) * 0.75, math.sin(t) * 1.25) for t in [i / 20 * 2 * math.pi for i in range(20)]]
    def slice_at(z, scale):
        return [(x * scale, y * scale - 3.4 - z * 0.12, bridge + z) for x, y in section]
    items.append(loft([slice_at(0, 1.05), slice_at(1.5, 0.95)], p["orange"], True))
    items.append(loft([slice_at(1.5, 0.95), slice_at(1.95, 0.92)], p["dark"], True))
    items.append(tube("mast", [(0, 1.0, bridge), (0, 0.6, bridge + 4.6)], [0.09, 0.05], p["white"], 8 if fine else 4))
    items.append(box("masthead", (0.16, 0.16, 0.16), (0, 0.72, bridge + 3.6), p["lamp"]))
    items.append(box("mast-arm", (1.5, 0.07, 0.07), (0, 0.75, bridge + 3.2), p["white"]))
    if not fine:
        return items
    items.append(box("radar", (1.3, 0.12, 0.1), (0, 3.4, bridge + 2.75), p["white"], 0.03))
    items.append(tube("radar-post", [(0, 3.4, bridge + 2.2), (0, 3.4, bridge + 2.72)], [0.06] * 2, p["white"], 8))
    for s in (-1, 1):
        x, y = s * 1.02, 17.55
        base = sheer(y)
        items.append(box("windlass-bed", (0.92, 0.88, 0.12), (x, y, base + 0.065), p["dark"], 0.045, 2))
        items.append(lathe("warping-head", [(0.32, 0.11), (0.32, 0.19), (0.22, 0.23), (0.18, 0.46),
                                             (0.25, 0.53), (0.25, 0.6), (0.21, 0.635), (0, 0.635)],
                           p["steel"], 18, "Z", (x, y, base)))
        coil = [(x + 0.227 * math.cos(t), y + 0.227 * math.sin(t), base + 0.255 + t * 0.009)
                for t in (i * math.pi / 9 for i in range(55))]
        items.append(tube("mooring-line", coil, [0.026] * len(coil), p["lining"], 6, up=(0, 0, 1)))
        items.append(kit.text("hull-name", "MARÉ CLARA", 0.35, p["ink"],
                              Matrix.Translation((s * 3.523, 0.4, upper + 0.45)) @
                              Matrix.Rotation(s * math.pi / 2, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X"), 0.003))
    # Open decks: astern of the upper saloon and beside it.
    items += railing(p, [(3.6, -7.9), (4.05, -14.6), (-4.05, -14.6), (-3.6, -7.9)], upper)
    for s in (-1, 1):
        items += railing(p, [(s * 4.2, -7.9), (s * 4.2, 9.0)], upper, height=0.9)
        for k in range(3):
            items.append(box("deck-bench", (2.2, 0.45, 0.07), (s * 1.7, -9.2 - k * 1.8, upper + 0.46), p["wood"], 0.02))
            items.append(box("deck-back", (2.2, 0.06, 0.45), (s * 1.7, -9.42 - k * 1.8, upper + 0.74), p["wood"], 0.02))
            for d in (-0.9, 0.9):
                items.append(box("deck-leg", (0.07, 0.36, 0.44), (s * 1.7 + d, -9.2 - k * 1.8, upper + 0.22), p["dark"]))
        for y in (-11.5, -4.0, 3.5):
            # Lifebuoys on the deckhouse sides.
            ring = lathe("buoy", [(0.24, -0.05), (0.33, -0.07), (0.4, 0), (0.33, 0.07), (0.24, 0.05), (0.24, -0.05)], p["orange"], 20, "X", (s * 4.24, y, DECK + 0.5))
            items.append(ring)
        # Life rafts in white drums, bollards and an anchor pocket.
        drum = lathe("raft", [(0, -0.7), (0.3, -0.7), (0.34, -0.62), (0.34, 0.62), (0.3, 0.7), (0, 0.7)], p["white"], 18, "Y", (s * 2.9, -1.0, bridge + 0.4))
        items.append(drum)
        items.append(box("cradle", (0.5, 0.9, 0.14), (s * 2.9, -1.0, bridge + 0.07), p["dark"]))
        for y in (-17.2, 14.6):
            for d in (0, 0.5):
                items.append(lathe("bollard", [(0.13, 0), (0.11, 0.05), (0.1, 0.4), (0.15, 0.44), (0.15, 0.5), (0, 0.52)], p["dark"], 14, "Z", (s * 1.7, y + d, sheer(y))))
        items.append(box("side-light", (0.12, 0.3, 0.2), (s * 2.18, 4.0, bridge + 1.95), p["red"] if s < 0 else p["steel"]))
    return items


# --------------------------------------------------------------------------------

SHAPES = {"tram": (tram, 0.5, 0.7, 0.0), "ferry": (ferry, 1.6, 1.6, None)}


def build(name, out, preview=None):
    kit.reset()
    p = paints()
    shape, longest, reach, ground = SHAPES[name]
    models = []
    for fine in (True, False):
        items = shape(p, fine)
        for item in items:
            item.hide_render = False
            kit.refine(item, longest if fine else longest * 6)
        kit.bake_ao(items, reach, 40, 0.25, ground, 1.0)
        for item in items:
            item.hide_render = True
        models.append(kit.join(items, name if fine else f"{name}-far"))
    if preview:
        models[0].hide_render = False
        views = {
            "tram": [("a", (0, 0, 2.3), (7.5, 12.5, 4.6)), ("b", (0, 0, 2.6), (12, -1, 3.8))],
            "ferry": [("a", (0, 0, 3), (26, 40, 11)), ("b", (0, -4, 3), (30, -30, 14))],
        }[name]
        for tag, target, eye in views:
            kit.preview(f"{preview}/{name}-{tag}.png", target, eye, 42, (1100, 700), 16, (50, 0, 60))
        if name == "ferry":
            kit.preview(f"{preview}/ferry-bow.png", (0, 17.5, 2.4), (2.8, 14, 5.8), 36, (900, 560), 12, (45, 0, 30))
        models[0].hide_render = True
    kit.export(f"{out}/{name}.glb", models)


TRANSIT = {name: build for name in SHAPES}
