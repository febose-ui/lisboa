"""One bay of the Praça do Comércio wings, repeated along each facade.

The bay is 4.6 m wide, 16.6 m to the cornice and 3.2 m deep, with its facade on
Y = 0 facing -Y (game +Z). It is closed behind, so the wings also look right
from the streets of the Baixa. `end` closes the first and last bay.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

import kit
from kit import ball, material, srgb

W, D = 4.6, 3.2
GROUND = 7.1  # top of the arcade storey
TOP = 16.6
RADIUS, SPRING = 1.68, 4.62


def box(name, size, at, mat, bevel=0.0, segments=1):
    """Single-segment bevels: the bay repeats dozens of times around the square."""
    return kit.box(name, size, at, mat, bevel if bevel >= 0.02 else 0.0, segments)


def plate(name, outline, holes, y0, y1, mat):
    """An XZ polygon with holes, extruded along Y."""
    rings = [[Vector((x, 0, z)) for x, z in ring] for ring in [outline, *holes]]
    flat = [p for ring in rings for p in ring]
    triangles = tessellate_polygon(rings)
    verts = [(p.x, y0, p.z) for p in flat] + [(p.x, y1, p.z) for p in flat]
    n = len(flat)
    faces = [tuple(t) for t in triangles] + [tuple(i + n for i in reversed(t)) for t in triangles]
    start = 0
    for ring in rings:
        size = len(ring)
        for i in range(size):
            a, b = start + i, start + (i + 1) % size
            faces.append((a, b, b + n, a + n))
        start += size
    item = kit.from_data(name, verts, faces, mat, False)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return item


def arc(radius, z, start=0.0, end=math.pi, steps=18):
    return [(radius * math.cos(start + (end - start) * i / steps), z + radius * math.sin(start + (end - start) * i / steps)) for i in range(steps + 1)]


def run(name, profile, x0, x1, mat):
    """A straight moulding: a (depth, height) profile swept along X. Depth grows outwards."""
    verts = [(x, -d, z) for x in (x0, x1) for d, z in profile]
    n = len(profile)
    faces = [(i, i + 1, i + 1 + n, i + n) for i in range(n - 1)]
    item = kit.from_data(name, verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bm.faces.ensure_lookup_table()
    # The back is open against the wall, so orient by the outward direction.
    if sum(face.normal.y * face.calc_area() for face in bm.faces) > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return kit.smooth_by_angle(item, 40)


def archivolt(mat):
    """Two-step moulded ring around the arch."""
    profile = [(RADIUS, 0.0), (RADIUS, 0.1), (RADIUS + 0.16, 0.1), (RADIUS + 0.2, 0.16), (RADIUS + 0.34, 0.16), (RADIUS + 0.4, 0.06), (RADIUS + 0.4, 0.0)]
    steps, verts, faces = 22, [], []
    for i in range(steps + 1):
        a = math.pi * i / steps
        for r, d in profile:
            verts.append((r * math.cos(a), -d, SPRING + r * math.sin(a)))
    n = len(profile)
    for i in range(steps):
        for j in range(n - 1):
            faces.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j))
    item = kit.from_data("archivolt", verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    if sum(face.normal.y * face.calc_area() for face in bm.faces) > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return kit.smooth_by_angle(item, 30)


def sash(cx, z0, w, h, columns, rows, mats, y=0.2):
    """A recessed timber window: frame, glazing bars and one pane."""
    white, glass = mats["sash"], mats["pane"]
    items = [box("pane", (w, 0.02, h), (cx, y + 0.05, z0 + h / 2), glass)]
    t = 0.075
    for s in (-1, 1):
        items.append(box("stile", (t, 0.08, h), (cx + s * (w / 2 - t / 2), y, z0 + h / 2), white, 0.012, 1))
    for z in (z0 + t / 2, z0 + h - t / 2, z0 + h * 0.62):
        items.append(box("rail", (w - 2 * t, 0.075, t), (cx, y, z), white, 0.012, 1))
    items.append(box("meeting", (0.07, 0.075, h * 0.62), (cx, y, z0 + h * 0.31), white, 0.012, 1))
    for i in range(1, columns):
        if columns % 2 == 0 and i == columns // 2:
            items.append(box("bar", (0.035, 0.05, h * 0.38), (cx, y, z0 + h * 0.81), white))
            continue
        items.append(box("bar", (0.03, 0.05, h), (cx - w / 2 + w * i / columns, y, z0 + h / 2), white))
    for i in range(1, rows):
        z = z0 + h * i / rows
        if abs(z - (z0 + h * 0.62)) > 0.12:
            items.append(box("bar", (w - 2 * t, 0.05, 0.03), (cx, y, z), white))
    return items


def surround(z0, w, h, mat, ears=0.0):
    """Stone architrave around an opening."""
    t = 0.2
    outer = [(-w / 2 - t, z0), (w / 2 + t, z0), (w / 2 + t, z0 + h), (w / 2 + t + ears, z0 + h), (w / 2 + t + ears, z0 + h + t), (-w / 2 - t - ears, z0 + h + t), (-w / 2 - t - ears, z0 + h), (-w / 2 - t, z0 + h)]
    if not ears:
        outer = [(-w / 2 - t, z0), (w / 2 + t, z0), (w / 2 + t, z0 + h + t), (-w / 2 - t, z0 + h + t)]
    hole = [(-w / 2, z0 + 0.001), (w / 2, z0 + 0.001), (w / 2, z0 + h), (-w / 2, z0 + h)]
    return plate("surround", outer, [hole], -0.09, 0.2, mat)


def bay(mats):
    stone, wall, shade, iron, tile = mats["stone"], mats["wall"], mats["shade"], mats["iron"], mats["tile"]
    half = W / 2
    items = []
    # --- arcade storey
    opening = [(-RADIUS, 0.0), (-RADIUS, SPRING), *reversed(arc(RADIUS, SPRING)), (RADIUS, SPRING), (RADIUS, 0.0)]
    outline = [(-half, 0), *opening, (half, 0), (half, GROUND), (-half, GROUND)]
    clean = [p for i, p in enumerate(outline) if i == 0 or (abs(p[0] - outline[i - 1][0]) + abs(p[1] - outline[i - 1][1])) > 1e-6]
    items.append(kit.refine(plate("arcade", clean, [], 0.0, 0.8, stone), 1.3))
    items.append(archivolt(stone))
    # Channelled joints on the piers.
    for s in (-1, 1):
        x = s * (half - (half - RADIUS) / 2)
        for i in range(8):
            items.append(box("course", (half - RADIUS - 0.02, 0.06, 0.46), (x, -0.02, 0.86 + i * 0.5), stone, 0.022, 1))
        items.append(box("plinth", (half - RADIUS + 0.1, 0.95, 0.56), (x, 0.36, 0.28), stone, 0.03))
        items.append(box("impost", (half - RADIUS + 0.12, 0.98, 0.13), (x, 0.36, SPRING - 0.02), stone, 0.035))
        items.append(box("impost", (half - RADIUS + 0.05, 0.92, 0.09), (x, 0.36, SPRING - 0.13), stone, 0.02))
        # Footings reach below the paving where the square slopes.
        items.append(box("footing", (half - RADIUS + 0.06, 0.9, 0.9), (x, 0.36, -0.46), stone))
    items.append(box("footing", (W, 0.3, 0.9), (0, D - 0.12, -0.46), stone))
    # Keystone with a scroll.
    key = plate("key", [(-0.19, SPRING + RADIUS - 0.08), (0.19, SPRING + RADIUS - 0.08), (0.3, SPRING + RADIUS + 0.62), (-0.3, SPRING + RADIUS + 0.62)], [], -0.27, 0.0, stone)
    items.append(key)
    items.append(kit.tube("scroll", [(-0.27, -0.26, SPRING + RADIUS + 0.5), (0.27, -0.26, SPRING + RADIUS + 0.5)], [0.1, 0.1], stone, 12))
    # Shallow panels in the spandrels.
    # Inside the arcade: ceiling, rib, back wall with a panelled door and fanlight.
    items.append(kit.refine(box("ceiling", (W, D - 0.9, 0.12), (0, 0.8 + (D - 0.9) / 2 - 0.1, GROUND - 0.25), shade), 1.0))
    door = [(-0.95, 0.02), (0.95, 0.02), (0.95, 2.95), *arc(0.95, 2.95, 0, math.pi, 12)[1:-1], (-0.95, 2.95)]
    back_outer = [(-half, 0), (half, 0), (half, GROUND), (-half, GROUND)]
    items.append(kit.refine(plate("back", back_outer, [door], D - 0.55, D - 0.35, shade), 1.5))
    items.append(plate("doorway", [(-1.13, 0), (1.13, 0), (1.13, 2.95), *arc(1.13, 2.95, 0, math.pi, 12)[1:-1], (-1.13, 2.95)], [door], D - 0.66, D - 0.5, stone))
    for s in (-1, 1):
        items.append(box("leaf", (0.93, 0.07, 2.88), (s * 0.475, D - 0.42, 1.46), mats["door"], 0.015, 1))
        for z, h in ((0.62, 0.8), (1.68, 0.95), (2.5, 0.4)):
            items.append(box("panel", (0.62, 0.05, h), (s * 0.475, D - 0.465, z), mats["door"], 0.02, 1))
    items.append(box("fan", (1.86, 0.03, 0.98), (0, D - 0.4, 3.42), mats["pane"]))
    items.append(box("transom", (1.86, 0.1, 0.09), (0, D - 0.44, 2.94), mats["door"], 0.015, 1))
    for a in (0.25, 0.5, 0.75):
        end = Vector((math.cos(a * math.pi) * 0.92, 0, math.sin(a * math.pi) * 0.92))
        items.append(kit.tube("ray", [(0, D - 0.43, 2.97), (end.x, D - 0.43, 2.97 + end.z)], [0.022, 0.022], mats["door"], 5))
    # Hanging lantern under the vault.
    items.append(kit.tube("chain", [(0, 1.5, GROUND - 0.3), (0, 1.5, 5.35)], [0.014, 0.014], iron, 5))
    items.append(kit.lathe("lantern", [(0.0, 0.2), (0.17, 0.05), (0.19, 0.0), (0.15, -0.02)], iron, 6, "Z", (0, 1.5, 5.2), 20))
    items.append(kit.lathe("lamp", [(0.14, 0.0), (0.09, -0.4), (0.0, -0.42)], mats["lamp"], 6, "Z", (0, 1.5, 5.19), 20))
    # --- string course and balcony storey
    items.append(run("string", [(0, GROUND - 0.26), (0.1, GROUND - 0.22), (0.12, GROUND - 0.1), (0.24, GROUND - 0.02), (0.28, GROUND + 0.08), (0.28, GROUND + 0.2), (0.0, GROUND + 0.24)], -half, half, stone))
    floors = [(GROUND + 0.42, 1.36, 2.62), (GROUND + 4.02, 1.3, 1.92), (GROUND + 7.02, 1.22, 1.3)]
    holes = [[(-w / 2, z), (w / 2, z), (w / 2, z + h), (-w / 2, z + h)] for z, w, h in floors]
    items.append(kit.refine(plate("wall", [(-half, GROUND), (half, GROUND), (half, TOP), (-half, TOP)], holes, 0.0, 0.32, wall), 1.2))
    for index, (z, w, h) in enumerate(floors):
        items.append(surround(z, w, h, stone, 0.09 if index == 0 else 0.0))
        items += sash(0, z, w, h, 4, (5, 4, 3)[index], mats)
        items.append(box("reveal", (w + 0.1, 0.02, h + 0.1), (0, 0.34, z + h / 2), mats["dark"]))
        if index:
            items.append(box("sill", (w + 0.62, 0.36, 0.13), (0, -0.05, z - 0.07), stone, 0.035))
            for s in (-1, 1):
                items.append(box("bracket", (0.15, 0.2, 0.26), (s * (w / 2 + 0.1), -0.04, z - 0.26), stone, 0.05))
    # Pediment over the tall window: segmental hood on consoles.
    z, w, h = floors[0]
    hood = z + h + 0.34
    items.append(run("hood", [(0, hood), (0.16, hood + 0.03), (0.3, hood + 0.1), (0.34, hood + 0.2), (0, hood + 0.24)], -w / 2 - 0.42, w / 2 + 0.42, stone))
    curve = [(x, hood + 0.22 + 0.32 * (1 - (x / (w / 2 + 0.42)) ** 2)) for x in [(-1 + 2 * i / 12) * (w / 2 + 0.42) for i in range(13)]]
    items.append(kit.tube("arc", [(x, -0.17, zz) for x, zz in curve], [(0.055, 0.16)] * 13, stone, 6, (0, 1, 0)))
    items.append(plate("tympanum", [(-w / 2 - 0.4, hood + 0.2), *curve[1:-1], (w / 2 + 0.4, hood + 0.2)], [], -0.1, 0.0, stone))
    for s in (-1, 1):
        items.append(box("console", (0.15, 0.24, 0.42), (s * (w / 2 + 0.27), -0.08, hood - 0.18), stone, 0.06))
    # Balcony with a turned-iron railing.
    items.append(box("slab", (w + 1.15, 0.78, 0.15), (0, -0.36, z - 0.1), stone, 0.04))
    items.append(box("slab", (w + 0.95, 0.62, 0.1), (0, -0.28, z - 0.21), stone, 0.04))
    for s in (-1, 1):
        items.append(box("corbel", (0.2, 0.5, 0.32), (s * (w / 2 + 0.14), -0.2, z - 0.36), stone, 0.08))
    reach, wide = 0.68, w / 2 + 0.5
    rail = [(-wide, 0.0, z + 0.98), (-wide, -reach, z + 0.98), (wide, -reach, z + 0.98), (wide, 0.0, z + 0.98)]
    for lift, thick in ((0.0, 0.026), (-0.88, 0.016), (-0.17, 0.012)):
        for a, b in zip(rail, rail[1:]):
            items.append(box("bar", (abs(b[0] - a[0]) + 2 * thick, abs(b[1] - a[1]) + 2 * thick, thick * 1.7), ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2] + lift), iron))
    for i in range(13):
        x = -wide + 2 * wide * i / 12
        items.append(kit.tube("baluster", [(x, -reach, z + 0.1), (x, -reach, z + 0.5), (x, -reach, z + 0.96)], [0.01, 0.024, 0.01], iron, 3, (0, 1, 0), False))
    for s in (-1, 1):
        for y in (-0.2, -0.44):
            items.append(box("baluster", (0.02, 0.02, 0.88), (s * wide, y, z + 0.54), iron))
        items.append(ball((s * wide, -reach, z + 1.04), 0.045, 8))
        items[-1].data.materials.append(iron)
    # Giant pilasters straddle the bay joints; each bay carries one half of each.
    for s in (-1, 1):
        x = s * (half - 0.16)
        items.append(kit.refine(box("pilaster", (0.32, 0.17, TOP - GROUND - 1.3), (x, -0.05, (TOP + GROUND) / 2 - 0.1), stone), 1.6))
        items.append(box("base", (0.37, 0.26, 0.3), (s * (half - 0.185), -0.07, GROUND + 0.36), stone, 0.04))
        items.append(box("capital", (0.38, 0.28, 0.2), (s * (half - 0.19), -0.08, TOP - 0.86), stone, 0.05))
    # --- entablature, balustrade and roof
    items.append(run("cornice", [(0, TOP - 0.72), (0.1, TOP - 0.7), (0.12, TOP - 0.5), (0.22, TOP - 0.44), (0.26, TOP - 0.34), (0.58, TOP - 0.24), (0.62, TOP - 0.12), (0.72, TOP - 0.04), (0.72, TOP + 0.03), (0.0, TOP + 0.08)], -half, half, stone))
    for i in range(9):
        items.append(box("modillion", (0.17, 0.28, 0.13), (-half + (i + 0.5) * W / 9, -0.36, TOP - 0.32), stone, 0.03, 1))
    items.append(box("blocking", (W, 0.34, 0.24), (0, 0.17, TOP + 0.15), stone))
    items.append(box("coping", (W, 0.42, 0.13), (0, 0.17, TOP + 1.07), stone, 0.03))
    for i in range(11):
        x = -half + 0.62 + i * (W - 1.24) / 10
        items.append(kit.lathe("baluster", [(0.075, 0.0), (0.045, 0.12), (0.085, 0.3), (0.05, 0.56), (0.075, 0.76)], stone, 6, "Z", (x, 0.17, TOP + 0.26), 50))
    for s in (-1, 1):
        items.append(box("die", (0.38, 0.4, 0.82), (s * (half - 0.19), 0.17, TOP + 0.62), stone, 0.02, 1))
    # Clay roof: ridged pantiles falling to the front and the back.
    slope = 14
    for front in (True, False):
        y0, y1 = (0.42, D / 2 + 0.25) if front else (D + 0.12, D / 2 + 0.25)
        z0, z1 = (TOP + 0.35, TOP + 1.5) if front else (TOP + 0.12, TOP + 1.5)
        verts, faces = [], []
        for y, zz in ((y0, z0), ((y0 + y1) / 2, (z0 + z1) / 2), (y1, z1)):
            for i in range(slope * 2 + 1):
                x = -half + W * i / (slope * 2)
                verts.append((x, y, zz + (0.045 if i % 2 else -0.02)))
        n = slope * 2 + 1
        for row in range(2):
            for i in range(slope * 2):
                a = row * n + i
                quad = (a, a + 1, a + n + 1, a + n)
                faces.append(quad if front else quad[::-1])
        items.append(kit.from_data("roof", verts, faces, tile))
    items.append(kit.tube("ridge", [(-half, D / 2 + 0.25, TOP + 1.5), (half, D / 2 + 0.25, TOP + 1.5)], [0.12, 0.12], tile, 8))
    # --- rear elevation, plainer but complete
    rear_holes = [[(-0.6, z0), (0.6, z0), (0.6, z0 + h0), (-0.6, z0 + h0)] for z0, h0 in ((1.1, 1.9), (4.4, 1.5), (GROUND + 0.9, 1.9), (GROUND + 4.0, 1.8), (GROUND + 7.0, 1.3))]
    items.append(kit.refine(plate("rear", [(-half, 0), (half, 0), (half, TOP), (-half, TOP)], rear_holes, D - 0.3, D, wall), 1.1))
    for ring in rear_holes:
        z0, z1 = ring[0][1], ring[2][1]
        items.append(box("pane", (1.2, 0.02, z1 - z0), (0, D - 0.2, (z0 + z1) / 2), mats["pane"]))
        items.append(box("bar", (0.06, 0.06, z1 - z0), (0, D - 0.17, (z0 + z1) / 2), mats["sash"]))
        items.append(box("bar", (1.2, 0.06, 0.05), (0, D - 0.17, z0 + (z1 - z0) * 0.6), mats["sash"]))
        frame = plate("frame", [(-0.76, z0 - 0.14), (0.76, z0 - 0.14), (0.76, z1 + 0.16), (-0.76, z1 + 0.16)], [ring], D - 0.02, D + 0.07, stone)
        items.append(frame)
    items.append(box("eaves", (W, 0.3, 0.26), (0, D + 0.05, TOP + 0.0), stone, 0.0))
    items.append(box("skirting", (W, 0.12, 0.7), (0, D + 0.02, 0.35), stone))
    return items


def end(mats):
    """Flank wall for the outer side of a last bay, authored on X = 0 facing +X."""
    stone, wall = mats["stone"], mats["wall"]
    # Stop short of the rear wall so the two faces never share a plane.
    depth = D - 0.02
    # Modelled as an XZ plate, then turned to face sideways.
    items = [
        kit.refine(plate("flank", [(0, GROUND), (depth, GROUND), (depth, TOP), (0, TOP)], [], -0.02, 0.2, wall), 0.8),
        kit.refine(plate("flank", [(0, 0), (depth, 0), (depth, GROUND), (0, GROUND)], [], -0.02, 0.2, stone), 0.8),
        plate("gable", [(0.0, TOP), (depth + 0.1, TOP), (depth / 2 + 0.25, TOP + 1.52), (0.0, TOP + 0.3)], [], -0.03, 0.2, stone),
        run("cornice", [(0, TOP - 0.72), (0.12, TOP - 0.5), (0.26, TOP - 0.34), (0.58, TOP - 0.24), (0.72, TOP - 0.04), (0.72, TOP + 0.03), (0, TOP + 0.08)], -0.7, depth + 0.2, stone),
        run("string", [(0, GROUND - 0.26), (0.12, GROUND - 0.1), (0.28, GROUND + 0.08), (0.28, GROUND + 0.2), (0, GROUND + 0.24)], -0.28, depth, stone),
        kit.refine(box("quoin", (0.5, 0.12, TOP - GROUND - 0.9), (0.22, -0.02, (TOP + GROUND) / 2 - 0.2), stone), 0.6),
        kit.refine(box("quoin", (0.5, 0.12, TOP - GROUND - 0.9), (depth - 0.25, -0.02, (TOP + GROUND) / 2 - 0.2), stone), 0.6),
        box("plinth", (depth, 0.12, 0.56), (depth / 2, -0.02, 0.28), stone, 0.0),
    ]
    turn = Matrix.Rotation(math.pi / 2, 4, "Z")
    for item in items:
        kit.transform(item, turn)
    return items


def build(name, out, preview=None):
    kit.reset()

    def m(label, colour, rough=0.85, metal=0.0):
        return material(label, srgb(colour), rough, metal)

    mats = {
        "stone": m("stone", "#eae1ce"),
        "wall": m("wall", "#ecb851", 0.9),
        "shade": m("shade", "#d8c9a6", 0.92),
        "sash": m("sash", "#e9e6dc", 0.6),
        "pane": m("pane", "#56738c", 0.12),
        "dark": m("dark", "#1a1c1e", 0.95),
        "door": m("door", "#2f5c4d", 0.55),
        "iron": m("iron", "#23282a", 0.55, 0.3),
        "tile": m("tile", "#ab6650", 0.88),
        "lamp": m("lamp", "#ffe2ab", 0.3),
    }
    centre = bay(mats)
    # Neighbours keep the joints from baking as if they were open corners.
    around = []
    for s in (-1, 1):
        for item in list(centre):
            twin = kit.copy(item)
            twin.location.x += s * W
            around.append(twin)
    bpy.context.view_layer.update()
    kit.bake_ao(centre, 1.5, 56, 0.42, 0.0, 0.8)
    for twin in around:
        bpy.data.objects.remove(twin)
    module = kit.join(centre, "bay")
    module.hide_render = True
    flank = end(mats)
    kit.bake_ao(flank, 1.2, 32, 0.45, 0.0, 0.8)
    side = kit.join(flank, "end")
    module.hide_render = False
    kit.export(f"{out}/{name}.glb", [module, side])
    if preview:
        from monuments import shade as tint

        tint([module, side])
        for i in range(-3, 4):
            if i:
                twin = kit.copy(module)
                twin.location.x = i * W
        side.location.x = 3.5 * W
        box("stage", (160, 160, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
        kit.preview(f"{preview}/{name}.png", (1, 0, 8), (12, -24, 3), 30, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-near.png", (0, 0, 7.4), (4.5, -9.5, 2.0), 24, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-rear.png", (16, 2, 8), (32, 14, 9), 34, sun=(48, 0, 150))


# --- the corner towers --------------------------------------------------------------

SIDE = 23.6
ATTIC = 23.0  # top of the main cornice


def mitred(name, profile, mat):
    """A moulding round all of one side, its ends cut at 45 degrees for the next side."""
    item = run(name, profile, -SIDE / 2, SIDE / 2, mat)
    for vert in item.data.vertices:
        vert.co.x += math.copysign(-vert.co.y, vert.co.x)
    item.data.update()
    return item


def tower_side(mats):
    """One facade of a torreão on Y = 0 facing -Y: arcade, noble floor, mezzanine, attic."""
    stone, wall, shade, iron = mats["stone"], mats["wall"], mats["shade"], mats["iron"]
    half, pitch, radius, spring = SIDE / 2, 4.1, 1.28, 4.5
    centres = [(i - 2) * pitch for i in range(5)]
    items = []
    arches = [[(c - radius, 0.001), (c - radius, spring), *[(c + x, z) for x, z in reversed(arc(radius, spring, steps=14))][1:-1], (c + radius, spring), (c + radius, 0.001)] for c in centres]
    items.append(kit.refine(plate("arcade", [(-half, 0), (half, 0), (half, GROUND), (-half, GROUND)], arches, 0.0, 0.7, stone), 1.6))
    items.append(box("footing", (SIDE - 0.2, 0.5, 1.6), (0, 0.45, -0.82), stone))
    items.append(kit.refine(box("back", (SIDE - 1.6, 0.1, GROUND), (0, 0.76, GROUND / 2), shade), 1.6))
    for c in centres:
        ring = [(radius + 0.26, 0.6), (radius + 0.26, spring), *arc(radius + 0.26, spring, steps=14)[1:-1], (-radius - 0.26, spring), (-radius - 0.26, 0.6)]
        hole = [(radius, 0.601), (radius, spring), *arc(radius, spring, steps=14)[1:-1], (-radius, spring), (-radius, 0.601)]
        items.append(kit.transform(plate("archivolt", ring, [hole], -0.1, 0.0005, stone), Matrix.Translation((c, 0, 0))))
        items.append(box("key", (0.42, 0.34, 0.85), (c, -0.1, spring + radius + 0.3), stone, 0.04))
        # Glazed doors set back inside each arch.
        items.append(box("pane", (2 * radius - 0.3, 0.03, 5.0), (c, 0.68, 2.6), mats["pane"]))
        for x in (-1.05, -0.36, 0.36, 1.05):
            items.append(box("bar", (0.09, 0.1, 5.0), (c + x, 0.64, 2.6), mats["door"]))
        for z in (0.35, 3.1, 4.55):
            items.append(box("bar", (2 * radius - 0.3, 0.08, 0.6 if z < 1 else 0.12), (c, 0.63, z), mats["door"]))
    # Rusticated corner piers.
    for s in (-1, 1):
        for i in range(12):
            items.append(box("course", (1.62, 0.1, 0.46), (s * (half - 0.78), -0.03, 0.9 + i * 0.5), stone, 0.022))
    items.append(mitred("plinth", [(0.0, 0.0), (0.1, 0.0), (0.1, 0.55), (0.0, 0.62)], stone))
    items.append(mitred("string", [(0, GROUND - 0.26), (0.1, GROUND - 0.22), (0.12, GROUND - 0.1), (0.24, GROUND - 0.02), (0.28, GROUND + 0.08), (0.28, GROUND + 0.2), (0.0, GROUND + 0.24)], stone))
    # Upper wall. Rows: noble floor, mezzanine, attic.
    rows = [(GROUND + 0.62, 1.5, 3.5, 5), (GROUND + 6.2, 1.4, 1.75, 3), (18.1, 1.4, 2.6, 4)]
    holes = [[(c - w / 2, z), (c + w / 2, z), (c + w / 2, z + h), (c - w / 2, z + h)] for z, w, h, _ in rows for c in centres]
    items.append(kit.refine(plate("wall", [(-half, GROUND), (half, GROUND), (half, ATTIC), (-half, ATTIC)], holes, 0.0, 0.32, wall), 1.6))
    for index, (z, w, h, panes) in enumerate(rows):
        for c in centres:
            move = Matrix.Translation((c, 0, 0))
            parts = [surround(z, w, h, stone, 0.09 if index == 0 else 0.0)]
            parts += sash(0, z, w, h, 4, panes, mats)
            parts.append(box("reveal", (w + 0.1, 0.02, h + 0.1), (0, 0.34, z + h / 2), mats["dark"]))
            if index:
                parts.append(box("sill", (w + 0.62, 0.36, 0.13), (0, -0.05, z - 0.07), stone, 0.03))
            else:
                hood = z + h + 0.34
                parts.append(run("hood", [(0, hood), (0.16, hood + 0.03), (0.3, hood + 0.1), (0.36, hood + 0.2), (0, hood + 0.24)], -w / 2 - 0.46, w / 2 + 0.46, stone))
                parts.append(plate("pediment", [(-w / 2 - 0.44, hood + 0.22), (w / 2 + 0.44, hood + 0.22), (0, hood + 0.72)], [], -0.24, 0.0, stone))
                parts.append(box("slab", (w + 1.1, 0.7, 0.16), (0, -0.33, z - 0.12), stone, 0.03))
                for s in (-1, 1):
                    parts.append(box("corbel", (0.2, 0.42, 0.3), (s * (w / 2 + 0.14), -0.18, z - 0.34), stone, 0.05))
                    parts.append(box("rail", (0.04, 0.6, 0.05), (s * (w / 2 + 0.48), -0.33, z + 0.95), iron))
                for lift in (0.04, 0.95):
                    parts.append(box("rail", (w + 1.0, 0.045, 0.045), (0, -0.63, z + lift), iron))
                for i in range(15):
                    parts.append(box("baluster", (0.022, 0.022, 0.9), (-w / 2 - 0.46 + i * (w + 0.92) / 14, -0.63, z + 0.5), iron))
            for part in parts:
                kit.transform(part, move)
            items += parts
    # Paired pilasters at the corners, single ones between the bays.
    shafts = [s * x for s in (-1, 1) for x in (half - 0.17, half - 1.1)] + [(i - 1.5) * pitch for i in range(4)]
    for x in shafts:
        for z0, z1 in ((GROUND + 0.24, 15.9), (17.0, ATTIC - 1.25)):
            items.append(kit.refine(box("pilaster", (0.62, 0.2, z1 - z0), (x, -0.05, (z0 + z1) / 2), stone), 2.2))
            items.append(box("base", (0.74, 0.3, 0.3), (x, -0.07, z0 + 0.15), stone, 0.03))
            items.append(box("capital", (0.76, 0.32, 0.32), (x, -0.08, z1 - 0.1), stone, 0.04))
    items.append(mitred("belt", [(0, 16.0), (0.24, 16.03), (0.26, 16.3), (0.36, 16.38), (0.6, 16.5), (0.64, 16.66), (0, 16.74)], stone))
    items.append(mitred("cornice", [(0, ATTIC - 1.0), (0.24, ATTIC - 0.98), (0.26, ATTIC - 0.6), (0.4, ATTIC - 0.5), (0.86, ATTIC - 0.26), (0.9, ATTIC - 0.1), (1.0, ATTIC), (1.0, ATTIC + 0.08), (0, ATTIC + 0.16)], stone))
    for i in range(27):
        items.append(box("modillion", (0.24, 0.4, 0.17), (-half + 0.6 + i * (SIDE - 1.2) / 26, -0.5, ATTIC - 0.43), stone))
    # Balustrade between dies.
    dies = [-half + 0.32, *[(i - 1.5) * pitch for i in range(4)], half - 0.32]
    items.append(box("blocking", (SIDE - 0.9, 0.36, 0.3), (0, 0.32, ATTIC + 0.25), stone))
    items.append(box("coping", (SIDE - 0.9, 0.44, 0.15), (0, 0.32, ATTIC + 1.23), stone, 0.03))
    for x in dies[1:-1]:
        items.append(box("die", (0.6, 0.5, 1.12), (x, 0.32, ATTIC + 0.6), stone, 0.02))
    items.append(box("die", (0.66, 0.66, 1.3), (dies[0], 0.32, ATTIC + 0.72), stone, 0.02))
    items.append(kit.lathe("urn", [(0.0, 0.0), (0.2, 0.0), (0.11, 0.16), (0.34, 0.5), (0.36, 0.72), (0.2, 0.86), (0.1, 1.05), (0.0, 1.2)], stone, 10, "Z", (dies[0], 0.32, ATTIC + 1.36), 45))
    for a, b in zip(dies, dies[1:]):
        count = int((b - a - 0.8) / 0.36)
        for i in range(count + 1):
            x = a + 0.4 + i * (b - a - 0.8) / count
            items.append(kit.lathe("baluster", [(0.09, 0.0), (0.055, 0.12), (0.1, 0.32), (0.055, 0.58), (0.09, 0.78)], stone, 5, "Z", (x, 0.32, ATTIC + 0.38), 50))
    # A quarter of the low roof, with raised tile rows.
    base, z0, z1 = half - 0.9, ATTIC + 0.1, ATTIC + 3.4
    count = 44
    verts, faces = [], []
    for row in range(9):
        t = row / 8 * 0.985
        for i in range(count + 1):
            verts.append(((-base + 2 * base * i / count) * (1 - t), half - base * (1 - t), z0 + (z1 - z0) * t + (0.05 if i % 2 else 0.0)))
    n = count + 1
    for row in range(8):
        for i in range(count):
            a = row * n + i
            faces.append((a, a + 1, a + n + 1, a + n))
    items.append(kit.from_data("roof", verts, faces, mats["tile"]))
    items.append(kit.tube("hip", [(-base, half - base, z0 + 0.03), (0, half, z1 + 0.03)], [0.13, 0.13], mats["tile"], 6, (0, 0, 1)))
    for item in items:
        # Side ends would share a plane with the next facade.
        bm = bmesh.new()
        bm.from_mesh(item.data)
        ends = [f for f in bm.faces if abs(f.normal.x) > 0.9 and all(abs(abs(v.co.x) - half) < 1e-3 for v in f.verts)]
        bmesh.ops.delete(bm, geom=ends, context="FACES")
        bm.to_mesh(item.data)
        bm.free()
    return items


def palette():
    def m(label, colour, rough=0.85, metal=0.0):
        return material(label, srgb(colour), rough, metal)

    return {
        "stone": m("stone", "#eae1ce"),
        "wall": m("wall", "#ecb851", 0.9),
        "shade": m("shade", "#d8c9a6", 0.92),
        "sash": m("sash", "#e9e6dc", 0.6),
        "pane": m("pane", "#56738c", 0.12),
        "dark": m("dark", "#1a1c1e", 0.95),
        "door": m("door", "#2f5c4d", 0.55),
        "iron": m("iron", "#23282a", 0.55, 0.3),
        "tile": m("tile", "#ab6650", 0.88),
        "lamp": m("lamp", "#ffe2ab", 0.3),
    }


def build_tower(name, out, preview=None):
    """A torreão of the Praça do Comércio, 23.6 m square, its centre on the origin."""
    kit.reset()
    side = kit.join(tower_side(palette()), "side")
    kit.transform(side, Matrix.Translation((0, -SIDE / 2, 0)))
    around = []
    for turn in range(1, 4):
        around.append(kit.transform(kit.copy(side), Matrix.Rotation(turn * math.pi / 2, 4, "Z")))
    bpy.context.view_layer.update()
    kit.bake_ao([side], 1.6, 48, 0.42, 0.0, 0.8)
    for item in around:
        bpy.data.objects.remove(item)
    # One side is exported; the game sets it four times round the square.
    kit.export(f"{out}/{name}.glb", [side])
    if preview:
        from monuments import shade as tint

        tint([side])
        for turn in range(1, 4):
            kit.transform(kit.copy(side), Matrix.Rotation(turn * math.pi / 2, 4, "Z"))
        box("stage", (260, 260, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
        kit.preview(f"{preview}/{name}.png", (0, 0, 12), (30, -44, 6), 32, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-top.png", (0, 0, 14), (34, -34, 44), 34, sun=(48, 0, 30))
        kit.preview(f"{preview}/{name}-near.png", (-6, -11.8, 9), (2, -28, 2), 28, sun=(48, 0, 30))


POMBALINE = {"arcade": build, "torreao": build_tower}
