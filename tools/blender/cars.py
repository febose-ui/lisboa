"""LISBOA vehicles: hatchback, saloon (taxi and police), delivery van, city bus and scooter.

Original designs in the spirit of late-1980s European cars. No manufacturer's
shape, badge or name is reproduced. The origin is the chassis centre used by the
physics; wheels are exported once, centred on their hub with the outside at +X.

Every vehicle is built three times from the same measurements: `name` for close
up, `name-mid` without an interior or shut lines, and `name-far` as one small
mesh with its wheels fused in. `wheel-mid` goes with the middle version.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit
from kit import box, lathe, material, rounded, srgb

# Detail of the version being built: 2 close, 1 middle, 0 far.
DETAIL = {"level": 2}


def close_up():
    return DETAIL["level"] == 2


def paints():
    return {
        "body": material("body", (0.02, 0.16, 0.15), 0.28, 0.3),
        "roof": material("roof", srgb("#1f6a44"), 0.28, 0.3),
        "helmet": material("helmet", (0.62, 0.6, 0.55), 0.3),
        "denim": material("denim", (0.045, 0.075, 0.13), 0.9),
        "well": material("well", (0.01, 0.01, 0.011), 0.95),
        "trim": material("trim", (0.022, 0.023, 0.025), 0.62),
        "glass": material("glass", (0.05, 0.08, 0.09), 0.05, 0.5),
        "pane": material("pane", (0.022, 0.03, 0.034), 0.08, 0.3),
        "chrome": material("chrome", (0.75, 0.76, 0.77), 0.16, 1),
        "headlight": material("headlight", (0.9, 0.88, 0.8), 0.12),
        "taillight": material("taillight", (0.5, 0.012, 0.01), 0.2),
        "amber": material("amber", (0.78, 0.2, 0.012), 0.22),
        "reverse": material("reverse", (0.62, 0.62, 0.6), 0.2),
        "plate": material("plate", (0.82, 0.82, 0.78), 0.5),
        "ink": material("ink", (0.012, 0.012, 0.014), 0.6),
        "blue": material("blue", (0.01, 0.05, 0.42), 0.5),
        "interior": material("interior", (0.035, 0.034, 0.036), 0.9),
        "seat": material("seat", (0.085, 0.08, 0.078), 0.95),
        "rubber": material("rubber", (0.014, 0.014, 0.015), 0.9),
        "alloy": material("alloy", (0.52, 0.53, 0.54), 0.32, 0.85),
        "skin": material("skin", (0.55, 0.3, 0.18), 0.7),
        "coat": material("coat", (0.06, 0.09, 0.14), 0.9),
        "hair": material("hair", (0.03, 0.018, 0.012), 0.9),
        "sign": material("sign", (0.85, 0.72, 0.4), 0.5),
        "enamel": material("enamel", (0.78, 0.76, 0.7), 0.3),
        "accent": material("accent", (0.02, 0.09, 0.6), 0.3),
    }


# The wheel-well slot must stay second: `cut_arches` numbers it.
BODY = ["body", "well", "trim", "glass", "chrome", "headlight", "taillight", "amber", "accent", "roof", "pane", "reverse", "enamel"]


# --- the shell -------------------------------------------------------------------


def line(points, radius=0.0):
    """A polyline as a function, its corners eased over `radius` either way."""

    def raw(t):
        if t <= points[0][0]:
            return points[0][1]
        for (a, va), (b, vb) in zip(points, points[1:]):
            if t <= b:
                return va + (vb - va) * (t - a) / (b - a)
        return points[-1][1]

    if not radius:
        return raw
    weights = [(k / 8, 1 - abs(k) / 9) for k in range(-8, 9)]
    total = sum(w for _, w in weights)
    return lambda t: sum(raw(t + radius * k) * w for k, w in weights) / total


def hull(name, c, inset=0.0):
    """A pressed-steel body from its side view, plan and cross-section.

    `top` and `floor` are heights along the car, `side` is how far the flank sits
    inside the full width at each height, `corner` rounds the plan at both ends
    and `lip` rounds the edge where the top turns down into the end faces.
    """
    level = DETAIL["level"]
    step, turns, across = {2: (0.045, 5, 6), 1: (0.11, 3, 4), 0: (0.2, 2, 2)}[level]
    if inset:
        step, turns, across = 0.09, 3, 4
    nose, tail = c["nose"] - inset, c["tail"] + inset
    top = line(sorted(c["top"]), c.get("ease", 0.05))
    side = line(sorted(c["side"]))
    taper = line(sorted(c.get("taper", [(0, 0), (1, 0)])), 0.12)
    edge = line(sorted(c["edge"]), 0.06) if isinstance(c["edge"], list) else (lambda y: c["edge"])
    corner, lip = c["corner"], c["lip"]
    columns = {2: 8, 1: 4, 0: 2}[level]

    def rounding(y, radii):
        """How far an end of the body has turned in at `y`."""
        out = 0.0
        for end, sign, radius in ((nose, 1, radii[0]), (tail, -1, radii[1])):
            t = (radius - sign * (end - y)) / radius
            if t > 0:
                out += radius * (1 - math.sqrt(max(0.0, 1 - min(1, t) ** 2)))
        return out

    stations = {round(tail + (nose - tail) * i / math.ceil((nose - tail) / step), 5) for i in range(math.ceil((nose - tail) / step) + 1)}
    for end, sign, index in ((nose, -1, 0), (tail, 1, 1)):
        for radius in (corner[index], lip[index]):
            count = {2: 7, 1: 4, 0: 2}[level]
            for i in range(count):
                stations.add(round(end + sign * radius * (1 - math.sin(math.radians(80 * i / (count - 1 or 1)))), 5))
        stations = {y for y in stations if abs(y - end) > 0.0004}
    for y, _ in c["top"]:
        if tail + 0.02 < y < nose - 0.02:
            for k in (-0.6, -0.2, 0.2, 0.6) if level == 2 else (0,):
                stations.add(round(y + k * c.get("ease", 0.05), 5))
    stations = sorted(stations)
    if level < 2:
        thin = [stations[0]]
        for y in stations[1:-1]:
            if y - thin[-1] > (0.012 if level else 0.03):
                thin.append(y)
        stations = [*thin, stations[-1]]
    heights = sorted({z for z, _ in c["side"]} | ({(a[0] + b[0]) / 2 for a, b in zip(sorted(c["side"]), sorted(c["side"])[1:]) if b[0] - a[0] > 0.12} if level else set()))

    def section(y):
        drawn_in = taper(y) + rounding(y, corner) + inset
        width = lambda z: max(0.02, c["width"] - side(z) - drawn_in)
        roof = top(y) - rounding(y, lip) - inset
        low = c["floor"] + 0.6 * rounding(y, (corner[0] * 0.6, corner[1] * 0.6)) + inset
        r = min(0.045, (roof - low) * 0.3)
        out = width(low + r)
        half = [((out - r) * k * 2 / columns, low) for k in range(columns // 2 + 1)]
        half += [(out - r + r * math.sin(a), low + r - r * math.cos(a)) for a in [math.pi / 2 * k / turns for k in range(1, turns + 1)]]
        big = min(edge(y), (roof - low) * 0.4)
        slope = (width(roof - big) - width(roof - big * 0.5)) / (big * 0.5)
        lean = math.atan(max(0.0, slope))
        turn_at = roof - big * (1 - math.sin(lean))
        half += [(width(min(max(z, low + r), turn_at)), min(max(z, low + r), turn_at)) for z in heights]
        half.append((width(turn_at), turn_at))
        cx, cz = width(turn_at) - big * math.cos(lean), turn_at - big * math.sin(lean)
        for k in range(1, turns + 1):
            a = lean + (math.pi / 2 - lean) * k / turns
            half.append((cx + big * math.cos(a), cz + big * math.sin(a)))
        crown = c.get("crown", 0.015)
        for k in range(1, across + 1):
            t = 1 - k / across
            half.append((cx * t, cz + big + crown * (1 - t * t)))
        return half

    def bowed(x, y, z):
        """Ends curve gently in plan instead of being cut off flat."""
        for end, sign, amount in ((nose, -1, c["bow"][0]), (tail, 1, c["bow"][1])):
            near = 1 - min(1, abs(y - end) / 0.5)
            y += sign * amount * near * near * (3 - 2 * near) * (x / c["width"]) ** 2
        return x, y, z

    verts, faces = [], []
    rows = [(y, section(y)) for y in stations]
    size = len(rows[0][1])
    ring = 2 * size - 2
    for y, half in rows:
        verts += [bowed(x, y, z) for x, z in half]
        verts += [bowed(-x, y, z) for x, z in reversed(half[1:-1])]
    for s in range(len(rows) - 1):
        for i in range(ring):
            j = (i + 1) % ring
            faces.append((s * ring + i, s * ring + j, (s + 1) * ring + j, (s + 1) * ring + i))
    for end in (0, len(rows) - 1):
        y, half = rows[end]
        base = len(verts)
        for x, z in half:
            verts += [bowed(x * (1 - 2 * k / columns), y, z) for k in range(columns + 1)]
        # The underside is one edge of the end face, already cut into `columns`.
        for i in range(columns // 2, size - 1):
            for k in range(columns):
                a = base + i * (columns + 1) + k
                faces.append((a, a + 1, a + columns + 2, a + columns + 1))
    item = kit.from_data(name, verts, faces, None)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=2e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    if open_edges:
        raise RuntimeError(f"{name}: {open_edges} open edges in the hull")
    bm.to_mesh(item.data)
    bm.free()
    item.data.shade_smooth()
    return item


def cut_arches(item, wheels, radius, inner, mats):
    item.data.materials.clear()
    item.data.materials.append(mats["body"])
    item.data.materials.append(mats["well"])
    cutters = []
    for y, z in wheels:
        for side in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(
                vertices={2: 40, 1: 20, 0: 12}[DETAIL["level"]],
                radius=radius,
                depth=1.0,
                location=(side * (inner + 0.5), y, z),
                rotation=(0, math.pi / 2, 0),
            )
            cutter = bpy.context.object
            cutter.data.materials.append(mats["body"])
            cutter.data.materials.append(mats["well"])
            for polygon in cutter.data.polygons:
                polygon.material_index = 1
            cutters.append(cutter)
    for cutter in cutters:
        modifier = item.modifiers.new("arch", "BOOLEAN")
        modifier.object = cutter
        modifier.operation = "DIFFERENCE"
        modifier.solver = "EXACT"
    kit.apply_modifiers(item)
    for cutter in cutters:
        bpy.data.objects.remove(cutter)


def stroke(points, width):
    """Thicken a path into a narrow closed ring, for shut lines."""
    left, right = [], []
    points = [Vector(p) for p in points]
    for i, p in enumerate(points):
        tangent = (points[min(len(points) - 1, i + 1)] - points[max(0, i - 1)]).normalized()
        normal = Vector((-tangent.y, tangent.x)) * width / 2
        left.append(tuple(p + normal))
        right.append(tuple(p - normal))
    return left + right[::-1]


def score(shell, axis, path, width, side, limit, where=None):
    """Press a shut line into the body, one groove per run between sharp corners."""
    runs, run = [], [Vector(path[0])]
    for a, b, c in zip(path, path[1:], [*path[2:], None]):
        run.append(Vector(b))
        if c is None or (Vector(b) - Vector(a)).angle(Vector(c) - Vector(b)) > math.radians(38):
            runs.append(run)
            run = [Vector(b)]
    for run in runs:
        run[-1] = run[-1] + (run[-1] - run[-2]).normalized() * width / 2
        shell.panel(axis, stroke(run, width), "well", -0.014, side, limit, where)


def arc(cy, cz, radius, start, end, steps=8):
    return [
        (
            cy + radius * math.cos(math.radians(start + (end - start) * i / steps)),
            cz + radius * math.sin(math.radians(start + (end - start) * i / steps)),
        )
        for i in range(steps + 1)
    ]


def arch_lips(shell, wheels, radius, name_mat, thickness=0.012):
    """Rolled lips that follow the bodywork around each wheel opening."""
    lips = []
    steps, sides = (24, 6) if close_up() else (10, 4)
    for y, z in wheels:
        for side in (-1, 1):
            path = []
            for i in range(steps + 1):
                a = math.radians(-10 + 200 * i / steps)
                py, pz = y + radius * math.cos(a), z + radius * math.sin(a)
                hit = shell.surface((side * 3, py, pz), (-side, 0, 0))
                if hit:
                    path.append((hit.x - side * 0.004, py, pz))
            lips.append(
                kit.tube("lip", path, [thickness] * len(path), name_mat, sides=sides, up=(1, 0, 0))
            )
    return lips


def lens(shell, face, x0, x1, z0, z1, mat, ribs=0, proud=0.014):
    """A moulded lamp lens laid over the bodywork, with ribs pressed into it.

    Vertex tints darken the rim and the grooves, so the lens keeps its form by
    day and glows from the middle at night.
    """
    columns, rows = 10, max(6, ribs * 2 + 2)
    verts, faces, glow = [], [], []
    for r in range(rows + 1):
        v = r / rows
        for k in range(columns + 1):
            u = k / columns
            x, z = x0 + (x1 - x0) * u, z0 + (z1 - z0) * v
            hit = shell.surface((x, face * 9, z), (0, -face, 0))
            if hit is None:
                raise RuntimeError("a lens hangs over the edge of the body")
            rim = r in (0, rows) or k in (0, columns)
            groove = ribs and r % 2 == 1
            lift = -0.004 if rim else proud - (0.004 if groove else 0)
            verts.append((x, hit.y + face * lift, z))
            middle = 1 - max(abs(u - 0.5), abs(v - 0.5)) * 2
            glow.append(0.42 if rim else (0.62 if groove else 0.85) + 0.15 * middle)
    n = columns + 1
    for r in range(rows):
        for k in range(columns):
            a = r * n + k
            quad = (a, a + 1, a + n + 1, a + n)
            faces.append(quad if (x1 > x0) == (face < 0) else quad[::-1])
    item = kit.from_data("lens", verts, faces, mat)
    layer = item.data.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
    for value, g in zip(layer.data, glow):
        value.color = (g, g, g, 1)
    return kit.smooth_by_angle(item, 60)


def lining(c, mats, cuts, bounds, wheels, arch):
    """The inside of the roof, pillars and doors: the hull again, a hand narrower."""
    smooth = hull("lining", c, 0.035)
    shell = kit.Shell(smooth, [mats["interior"], mats["glass"]], None, None, 28)
    for axis, ring, side, where in cuts:
        shell.panel(axis, rounded(kit.grown(ring, 0.004), 0.03, 3), "glass", 0, side, 0.12, where)
    for side in (-1, 1):
        for y, z in wheels:
            shell.panel("X", arc(y, z, arch + 0.02, 0, 345, 15), "glass", 0, side, 0.12)
    low, back, front = bounds
    shell.cut([((0, 0, low), (0, 0, 1)), ((0, back, 0), (0, 1, 0)), ((0, front, 0), (0, 1, 0))], lambda f: True)
    drop = [f for f in shell.bm.faces if f.material_index == 1 or f.calc_center_median().z < low or not back < f.calc_center_median().y < front]
    bmesh.ops.delete(shell.bm, geom=drop, context="FACES")
    made = shell.finish(6)
    made.data.flip_normals()
    return made


def floors(mats, wide, narrow, y0, y1, z, wheels, arch):
    """A cabin floor that narrows between the wheel wells, with their tops boxed in."""
    marks, parts = [y1], []
    for y, _ in sorted(wheels):
        marks += [y - arch - 0.02, y + arch + 0.02]
    marks.append(y0)
    for i, (a, b) in enumerate(zip(marks, marks[1:])):
        a, b = max(a, y1), min(b, y0)
        if b - a < 0.02:
            continue
        parts.append(box("floor", (narrow if i % 2 else wide, b - a, 0.03), (0, (a + b) / 2, z), mats["interior"]))
        if i % 2:
            height = max(0.03, wheels[0][1] + arch + 0.03 - z)
            for side in (-1, 1):
                parts.append(box("well-side", (0.02, b - a, height), (side * narrow / 2, (a + b) / 2, z + height / 2), mats["interior"]))
                parts.append(box("well-top", ((wide - narrow) / 2 - 0.02, b - a, 0.02), (side * (wide + narrow) / 4, (a + b) / 2, z + height), mats["interior"]))
    return parts


def seat(mats, x, y, z, scale=1.0):
    """A bucket seat with side bolsters and a headrest on two posts."""
    s = scale
    tilt = Matrix.Translation((x, y - 0.2 * s, z + 0.02)) @ Matrix.Rotation(math.radians(13), 4, "X")
    parts = [
        box("cushion", (0.47 * s, 0.5 * s, 0.14), (x, y + 0.02, z), mats["seat"], 0.045, 2),
        box("back", (0.45 * s, 0.11, 0.6 * s), tilt @ Vector((0, 0, 0.3 * s)), mats["seat"], 0.04, 2, tilt.to_3x3().to_4x4()),
        box("rest", (0.25 * s, 0.075, 0.16), tilt @ Vector((0, 0, 0.72 * s)), mats["seat"], 0.03, 2, tilt.to_3x3().to_4x4()),
    ]
    for side in (-1, 1):
        parts.append(box("post", (0.012, 0.012, 0.14), tilt @ Vector((side * 0.06, 0, 0.62 * s)), mats["chrome"], 0, 1, tilt.to_3x3().to_4x4()))
        parts.append(box("bolster", (0.06, 0.14, 0.42 * s), tilt @ Vector((side * 0.2 * s, 0.03, 0.27 * s)), mats["seat"], 0.028, 2, tilt.to_3x3().to_4x4()))
    return parts


def driver(mats, x, y, z):
    """A simple seated figure. Hidden when the player's car is empty."""
    parts = [
        kit.limb([(x, y - 0.12, z), (x, y - 0.17, z + 0.26), (x, y - 0.19, z + 0.46)], [(0.17, 0.12), (0.2, 0.13), (0.15, 0.1)], 3, 10),
        kit.limb([(x - 0.2, y - 0.18, z + 0.42), (x - 0.24, y + 0.02, z + 0.22), (x - 0.13, y + 0.27, z + 0.3)], [0.06, 0.05, 0.042], 3, 8),
        kit.limb([(x + 0.2, y - 0.18, z + 0.42), (x + 0.24, y + 0.02, z + 0.22), (x + 0.13, y + 0.27, z + 0.3)], [0.06, 0.05, 0.042], 3, 8),
    ]
    for part in parts:
        part.data.materials.append(mats["coat"])
    head = [
        kit.ball((x, y - 0.17, z + 0.66), (0.082, 0.1, 0.12), 12),
        kit.limb([(x, y - 0.18, z + 0.46), (x, y - 0.17, z + 0.6)], [0.055, 0.052], 2, 8),
        kit.ball((x - 0.13, y + 0.29, z + 0.31), 0.045, 8),
        kit.ball((x + 0.13, y + 0.29, z + 0.31), 0.045, 8),
    ]
    for part in head:
        part.data.materials.append(mats["skin"])
    hair = kit.ball((x, y - 0.188, z + 0.69), (0.09, 0.102, 0.11), 12)
    hair.data.materials.append(mats["hair"])
    return kit.join([*parts, *head, hair], "driver")


def steering(mats, x, y, z):
    tilt = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(62), 4, "X")
    bpy.ops.mesh.primitive_torus_add(
        major_segments=20, minor_segments=6, major_radius=0.175, minor_radius=0.014
    )
    rim = bpy.context.object
    rim.data.materials.append(mats["interior"])
    kit.transform(rim, tilt)
    hub = box("hub", (0.3, 0.05, 0.02), (0, 0, 0), mats["interior"], 0.008)
    kit.transform(hub, tilt)
    return [rim, hub]


def plate(mats, at, front, code):
    """A Portuguese-style plate: white, black characters and a blue strip."""
    turn = Matrix.Rotation(0 if not front else math.pi, 4, "Z")
    matrix = Matrix.Translation(at) @ turn @ Matrix.Rotation(math.pi / 2, 4, "X")
    items = [
        box("plate", (0.52, 0.11, 0.012), (0, 0, 0), mats["plate"], 0.004 if close_up() else 0, 1),
        box("strip", (0.044, 0.102, 0.006), (-0.234, 0, 0.0045), mats["blue"]),
    ]
    for item in items:
        kit.transform(item, matrix)
    if not close_up():
        return items
    items.append(
        kit.text("code", code, 0.092, mats["ink"], matrix @ Matrix.Translation((0.02, 0, 0.007)), 0.0008)
    )
    return items


def mirrors(mats, y, z, x):
    parts = []
    if not close_up():
        return [box("shell", (0.17, 0.09, 0.12), (side * (x + 0.095), y, z + 0.015), mats["body"]) for side in (-1, 1)]
    for side in (-1, 1):
        parts.append(box("arm", (0.09, 0.05, 0.035), (side * (x + 0.01), y, z - 0.02), mats["trim"], 0.012))
        shell = box("shell", (0.19, 0.1, 0.125), (side * (x + 0.105), y + 0.012, z + 0.015), mats["body"], 0.034, 4)
        for vertex in shell.data.vertices:
            # Taper forwards and outwards like a moulded cap.
            ahead = max(0.0, (vertex.co.y - y + 0.02) / 0.09)
            vertex.co.z = z + 0.015 + (vertex.co.z - z - 0.015) * (1 - 0.32 * ahead)
            vertex.co.y -= 0.03 * max(0.0, (abs(vertex.co.x) - x - 0.06) / 0.14)
        parts.append(shell)
        parts.append(
            box("glass", (0.155, 0.006, 0.092), (side * (x + 0.105), y - 0.048, z + 0.015), mats["chrome"], 0.002, 1)
        )
    return parts


def handles(mats, shell, spots):
    parts = []
    for y, z in spots:
        for side in (-1, 1):
            hit = shell.surface((side * 3, y, z), (-side, 0, 0))
            parts.append(box("handle", (0.02, 0.15, 0.03), (hit.x + side * 0.011, y, z), mats["trim"], 0.009))
            parts.append(box("recess", (0.006, 0.17, 0.05), (hit.x + side * 0.001, y, z), mats["well"], 0.002, 1))
    return parts


def wipers(mats, shell, y, reach, z):
    parts = []
    for x in (-0.36, 0.1):
        path = []
        for i in range(6):
            t = i / 5
            px = x + reach * t
            hit = shell.surface((px, 4, z + 0.035 + 0.05 * t), (0, -1, 0))
            if hit:
                path.append((hit.x, hit.y + 0.012, hit.z))
        if len(path) > 2:
            parts.append(kit.tube("wiper", path, [0.007] * len(path), mats["trim"], 5))
    return parts


def lamps(mats, shell, c):
    """Two round reflectors behind each headlamp opening."""
    parts = []
    x0, x1, z0, z1 = c["lamp"]
    middle = (z0 + z1) / 2
    radius = min((z1 - z0) * 0.44, (x1 - x0) * 0.235)
    for t in (0.26, 0.74):
        for side in (-1, 1):
            x = x0 + (x1 - x0) * t
            hit = shell.surface((side * x, 9, middle), (0, -1, 0))
            at = (side * x, hit.y - 0.03, middle)
            parts.append(lathe("bezel", [(radius, 0.0), (radius, 0.024), (radius * 0.93, 0.027), (radius * 0.88, 0.012)], mats["chrome"], 22, "Y", at, 40))
            bulb = lathe("lens", [(0, 0.024), (radius * 0.3, 0.0225), (radius * 0.62, 0.018), (radius * 0.89, 0.01)], mats["headlight"], 22, "Y", at, 60)
            reach = radius * 0.9
            kit.set_tint(bulb, lambda p, a=at: (1 - 0.45 * min(1, math.hypot(p.x - a[0], p.z - a[2]) / reach),) * 3)
            parts.append(bulb)
    return parts


def assemble(name, mats, body, extras):
    """Join, after giving every part the tint layer that `lens` relies on."""
    items = [body, *extras]
    for item in items:
        if "tint" not in item.data.color_attributes:
            kit.set_tint(item, (1, 1, 1))
    return kit.join(items, name)


def quad_ring(side, x0, x1, z0, z1):
    return [(side * x0, z0), (side * x1, z0), (side * x1, z1), (side * x0, z1)]


def build_car(mats, name, c):
    """Hatchback or saloon from a table of measurements."""
    level, fine = DETAIL["level"], close_up()
    glass = "glass" if fine else "pane"
    h = c["hull"]
    smooth = hull(name, h)
    reference = kit.copy(smooth, "reference")
    cut_arches(smooth, c["wheels"], c["arch"], 0.44, mats)
    shell = kit.Shell(smooth, [mats[m] for m in BODY], reference, 1, 27)
    relief = 1.0 if fine else 0.0
    front, rear = c["wheels"][0][0], c["wheels"][1][0]
    r, belt = c["arch"], c["belt"]
    high = lambda p: p.z > belt - 0.02

    if c.get("two_tone"):
        line_at, behind = belt + 0.012, c["screen_foot"]
        shell.band([((0, 0, line_at), (0, 0, 1)), ((0, behind, 0), (0, 1, 0))], lambda p, n: p.z > line_at and p.y > behind, "roof")
    # Black sills, then moulded bumpers that wrap the corners.
    shell.band([((0, 0, -0.335), (0, 0, 1))], lambda p, n: p.z < -0.335, "trim")
    top, bottom = c["bumper"]
    for lo, hi in ((front + r + 0.03, 9), (-9, rear - r - 0.03)):
        shell.band(
            [((0, 0, top), (0, 0, 1)), ((0, 0, bottom), (0, 0, 1)), ((0, lo if hi == 9 else hi, 0), (0, 1, 0))],
            lambda p, n: bottom < p.z < top and lo < p.y < hi,
            "trim",
            0.036,
        )
    for side in (-1, 1):
        shell.panel("X", rounded(c["daylight"], 0.04, 4 if fine else 1), "trim", 0.002 * relief, side)
        for pane in c["panes"]:
            shell.panel("X", rounded(pane, 0.03, 4 if fine else 1), glass, -0.01 * relief, side)
        if fine:
            lo, hi = rear + r + 0.05, front - r - 0.05
            shell.panel("X", rounded([(lo, -0.11), (hi, -0.11), (hi, -0.065), (lo, -0.065)], 0.012, 2), "trim", 0.01, side)
            for path in c["shuts"]:
                score(shell, "X", path, 0.008, side, 0.2)
    if fine:
        for path in c["lids"]:
            for side in (-1, 1):
                score(shell, "Z", [(side * x, y) for x, y in path], 0.008, 1, 0.35)
        for path in c["gate"]:
            for side in (-1, 1):
                score(shell, "Y", [(side * x, z) for x, z in path], 0.008, -1, 0.2)
    # The black scuttle under the windscreen, then the glass in its rubber.
    y0, y1, x = c["scuttle"]
    if level:
        shell.panel("Z", [(-x, y0), (x, y0), (x, y1), (-x, y1)], "trim", 0, 1, 0.3)
    screen, back = c["screen"], c["back"]
    corners = 4 if fine else 1
    shell.panel("Y", rounded(kit.grown(screen, 0.02), 0.05, corners), "trim", 0.002 * relief, 1, 0.2, high)
    shell.panel("Y", rounded(screen, 0.04, corners), glass, -0.007 * relief, 1, 0.2, high)
    shell.panel("Y", rounded(kit.grown(back, 0.018), 0.05, corners), "trim", 0.002 * relief, -1, 0.2, high)
    shell.panel("Y", rounded(back, 0.04, corners), glass, -0.007 * relief, -1, 0.2, high)

    # Face: a dark grille between the lamps.
    g = c["grille"]
    shell.panel("Y", rounded([(-g[0], g[1]), (g[0], g[1]), (g[0], g[2]), (-g[0], g[2])], 0.012, 2), "trim", -0.022 * relief, 1, 0.3)
    t0, t1, u0, u1 = c["tail"]
    split = u0 + (u1 - u0) * 0.36
    for side in (-1, 1):
        x0, x1, z0, z1 = c["lamp"]
        a0, a1, b0, b1 = c["blinker"]
        if fine:
            ring = quad_ring(side, x0, x1, z0, z1)
            shell.panel("Y", rounded(kit.grown(ring, 0.009), 0.022, 4), "chrome", 0.003, 1, 0.12)
            shell.panel("Y", rounded(ring, 0.016, 4), "well", -0.034, 1, 0.12)
            shell.panel("Y", rounded(quad_ring(side, a0, a1, b0, b1), 0.01, 2), "amber", 0.004, 1, 0.1)
            shell.panel("Y", rounded(kit.grown(quad_ring(side, t0, t1, u0, u1), 0.012), 0.02, 3), "trim", 0.003, -1, 0.1)
        else:
            shell.panel("Y", quad_ring(side, x0, x1, z0, z1), "headlight", 0, 1, 0.12)
            shell.panel("Y", quad_ring(side, a0, a1, b0, b1), "amber", 0, 1, 0.05)
            shell.panel("Y", quad_ring(side, t0, t1, split, u1), "taillight", 0, -1, 0.05)
            shell.panel("Y", quad_ring(side, t0, t1, u0, split), "amber", 0, -1, 0.05)
    p = c["rear_plate"]
    if fine:
        shell.panel("Y", rounded([(-0.3, p - 0.075), (0.3, p - 0.075), (0.3, p + 0.095), (-0.3, p + 0.095)], 0.02, 3), "trim", -0.014, -1, 0.2)

    extras = mirrors(mats, c["mirror"][0], c["mirror"][1], c["mirror"][2]) if level else []
    if level:
        extras += arch_lips(shell, c["wheels"], r + 0.004, mats["body"])
    zf = (top + bottom) / 2 + 0.01
    if level:
        hit = shell.surface((0, 4, zf), (0, -1, 0))
        extras += plate(mats, (0, hit.y + 0.043, zf), True, c["code"])
        hit = shell.surface((0, -4, p), (0, 1, 0))
        extras += plate(mats, (0, hit.y + 0.004 if fine else hit.y - 0.006, p), False, c["code"])
    if fine:
        extras += lamps(mats, shell, c)
        gap = 0.004
        middle = t0 + (t1 - t0) * 0.45
        for side in (-1, 1):
            # Brake and tail lamp over a reversing lamp and an indicator.
            extras.append(lens(shell, -1, side * t0, side * t1, split + gap, u1, mats["taillight"], 5))
            extras.append(lens(shell, -1, side * t0, side * (middle - gap), u0, split - gap, mats["reverse"], 3, 0.012))
            extras.append(lens(shell, -1, side * (middle + gap), side * t1, u0, split - gap, mats["amber"], 3, 0.012))
        extras += handles(mats, shell, c["handles"])
        extras += wipers(mats, shell, front, 0.42, screen[0][1] - 0.01)
        for i in range(4):
            z = g[1] + (g[2] - g[1]) * (i + 0.5) / 4
            path = []
            for k in range(7):
                x = g[0] * 0.985 * (k / 3 - 1)
                path.append((x, shell.surface((x, 4, z), (0, -1, 0)).y - 0.008, z))
            extras.append(kit.tube("slat", path, [(0.008, 0.007)] * 7, mats["trim"], 6))
        middle = (g[1] + g[2]) / 2
        hit = shell.surface((0, 4, middle), (0, -1, 0))
        extras.append(lathe("roundel", [(0, 0.0), (0.028, 0.0), (0.034, 0.008), (0.028, 0.013), (0, 0.015)], mats["chrome"], 20, "Y", (0, hit.y - 0.003, middle)))
        # Tailgate handle, high brake lamp, exhaust and aerial.
        hit = shell.surface((0, -4, p + 0.075), (0, 1, 0))
        extras.append(box("lift", (0.42, 0.024, 0.024), (0, hit.y + 0.002, p + 0.078), mats["trim"], 0.008))
        extras.append(lathe("exhaust", [(0.0, 0.03), (0.02, 0.03), (0.02, 0.0), (0.026, 0.0), (0.026, 0.2)], mats["chrome"], 14, "Y", (-0.44, h["tail"] - 0.01, -0.385)))
        roof = shell.surface((0, c["aerial"], 4), (0, 0, -1))
        extras.append(lathe("foot", [(0, 0.016), (0.012, 0.014), (0.02, 0.0)], mats["trim"], 10, "Z", roof))
        extras.append(kit.tube("aerial", [roof, roof + Vector((0, -0.09, 0.17)), roof + Vector((0, -0.18, 0.34))], [0.005, 0.0035, 0.0025], mats["trim"], 5))
    for extra in c.get("extra", lambda *_: [])(mats, shell):
        extras.append(extra)
    body = shell.finish({2: 2.2, 1: 7, 0: 12}[level])
    bpy.data.objects.remove(reference)
    if not fine:
        return assemble(name, mats, body, extras), None

    cuts = [("X", pane, side, None) for side in (-1, 1) for pane in c["panes"]]
    cuts += [("Y", screen, 1, high), ("Y", back, -1, high)]
    y0, y1 = c["cabin"]
    inside = [lining(h, mats, cuts, (-0.2, y1, y0), c["wheels"], r), *floors(mats, 1.5, 0.86, y0, y1, -0.2, c["wheels"], r)]
    inside.append(box("dash", (1.44, 0.34, 0.2), (0, y0 - 0.2, belt - 0.1), mats["interior"], 0.05, 3))
    inside.append(box("firewall", (1.5, 0.03, 0.42), (0, y0 - 0.03, belt - 0.23), mats["interior"]))
    inside.append(box("binnacle", (0.34, 0.16, 0.09), (-0.36, y0 - 0.27, belt + 0.02), mats["interior"], 0.03))
    s0, s1 = c["seats"]
    for x in (-0.36, 0.36):
        inside += seat(mats, x, s0, -0.05)
    inside.append(box("bench", (1.26, 0.48, 0.15), (0, s1, -0.05), mats["seat"], 0.045))
    lean = Matrix.Rotation(math.radians(15), 4, "X")
    inside.append(box("bench-back", (1.26, 0.12, 0.52), (0, s1 - 0.29, 0.2), mats["seat"], 0.045, 2, lean))
    for x in (-0.36, 0.36):
        inside.append(box("bench-rest", (0.24, 0.07, 0.13), (x, s1 - 0.345, 0.45), mats["seat"], 0.03, 2, lean))
    # Parcel shelf at the waist, closing off the boot.
    shelf = s1 - 0.36
    inside.append(box("shelf", (1.36, shelf - y1, 0.02), (0, (shelf + y1) / 2, belt - 0.03), mats["interior"]))
    inside += steering(mats, -0.36, s0 + 0.43, 0.2)
    person = driver(mats, -0.36, s0, -0.02)
    return assemble(name, mats, body, [*extras, *inside]), person


def spoiler(mats, shell):
    """A short lip that carries the roof line over the tailgate, and a fuel flap."""
    if not close_up():
        return []
    path = []
    for k in range(9):
        x = 0.54 * (k / 4 - 1)
        hit = shell.surface((x, -1.49, 4), (0, 0, -1))
        path.append((x, hit.y - 0.012, hit.z - 0.002))
    lip = kit.tube("spoiler", path, [(0.045, 0.011)] * 9, mats["body"], 10, (0, 0, 1))
    hit = shell.surface((3, -1.56, 0.19), (-1, 0, 0))
    flap = lathe("flap", [(0, 0.003), (0.056, 0.003), (0.06, 0.0)], mats["body"], 24, "X", (hit.x - 0.001, -1.56, 0.19), 60)
    gap = lathe("gap", [(0.058, 0.001), (0.066, 0.0012)], mats["well"], 24, "X", (hit.x, -1.56, 0.19), 60)
    return [lip, flap, gap]


def around_arch(wheel, radius, start, end):
    return arc(wheel[0], wheel[1], radius, start, end, 7)


def hatchback():
    # Forward is +Y. A supermini of 3.82 x 1.70 x 1.43 m on a 2.42 m wheelbase.
    wheels = [(1.20, -0.26), (-1.22, -0.26)]
    return {
        "hull": {
            "nose": 1.91, "tail": -1.91, "width": 0.85, "floor": -0.41,
            "top": [(-1.92, 0.285), (-1.845, 0.315), (-1.52, 0.815), (-1.40, 0.838), (-0.7, 0.85), (0.02, 0.84), (0.13, 0.825), (0.80, 0.315), (0.93, 0.285), (1.6, 0.21), (1.92, 0.142)],
            "side": [(-0.41, 0.06), (-0.34, 0.022), (-0.2, 0.006), (0.0, 0.0), (0.085, 0.0), (0.1, 0.011), (0.2, 0.016), (0.272, 0.032), (0.29, 0.054), (0.85, 0.225)],
            "taper": [(-1.95, 0.035), (-1.3, 0.0), (1.0, 0.0), (1.9, 0.055)],
            "corner": (0.17, 0.13), "lip": (0.05, 0.04), "bow": (0.05, 0.03),
            "edge": [(-1.9, 0.045), (0.3, 0.06), (1.9, 0.045)], "ease": 0.08, "crown": 0.014,
        },
        "wheels": wheels,
        "arch": 0.36,
        "belt": 0.29,
        "bumper": (-0.095, -0.315),
        "daylight": [(0.665, 0.312), (0.635, 0.345), (0.125, 0.748), (-1.27, 0.75), (-1.545, 0.345), (-1.53, 0.312)],
        "panes": [
            [(0.60, 0.33), (0.60, 0.35), (0.115, 0.73), (-0.325, 0.732), (-0.325, 0.33)],
            [(-0.395, 0.33), (-0.395, 0.732), (-1.035, 0.732), (-1.035, 0.33)],
            [(-1.085, 0.33), (-1.085, 0.732), (-1.255, 0.732), (-1.515, 0.345), (-1.505, 0.33)],
        ],
        "shuts": [
            [(0.70, 0.30), (0.715, 0.1), (0.72, -0.16), (0.70, -0.325)],
            [(-0.36, 0.31), (-0.36, -0.325)],
            [(-1.06, 0.31), (-1.045, 0.16), *around_arch(wheels[1], 0.42, 62, 4), (-0.80, -0.325)],
            [(0.70, -0.325), (-0.80, -0.325)],
        ],
        "lids": [[(0.0, 1.845), (0.64, 1.80), (0.725, 1.6), (0.755, 0.92)]],
        "gate": [[(0.0, -0.078), (0.44, -0.078), (0.46, 0.255), (0.735, 0.285), (0.60, 0.79)]],
        "scuttle": (0.80, 0.885, 0.72),
        "screen": [(-0.715, 0.345), (0.715, 0.345), (0.585, 0.775), (-0.585, 0.775)],
        "back": [(-0.655, 0.375), (0.655, 0.375), (0.55, 0.745), (-0.55, 0.745)],
        "grille": (0.36, -0.062, 0.07),
        "lamp": (0.385, 0.675, -0.062, 0.076),
        "blinker": (0.69, 0.785, -0.056, 0.068),
        "tail": (0.485, 0.765, -0.055, 0.225),
        "handles": [(-0.23, 0.225), (-0.92, 0.225)],
        "mirror": (0.60, 0.36, 0.79),
        "rear_plate": 0.075,
        "code": "28-LX-75",
        "aerial": -1.15,
        "cabin": (0.80, -1.74),
        "seats": (-0.02, -0.90),
        "extra": spoiler,
    }


def taxi_sign(mats, shell):
    roof = shell.surface((0, 0.0, 4), (0, 0, -1))
    if not close_up():
        return [box("sign", (0.46, 0.15, 0.14), (0, 0, roof.z + 0.07), mats["sign"])]
    return [
        box("sign-base", (0.5, 0.2, 0.03), (0, 0, roof.z + 0.012), mats["trim"], 0.01),
        box("sign", (0.44, 0.15, 0.12), (0, 0, roof.z + 0.085), mats["sign"], 0.03, 3),
        kit.text("word", "TÁXI", 0.095, mats["ink"], Matrix.Translation((0, -0.0765, roof.z + 0.085)) @ Matrix.Rotation(math.pi / 2, 4, "X"), 0.001),
        kit.text("word", "TÁXI", 0.095, mats["ink"], Matrix.Translation((0, 0.0765, roof.z + 0.085)) @ Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X"), 0.001),
    ]


def light_bar(mats, shell):
    roof = shell.surface((0, 0.0, 4), (0, 0, -1))
    bevel = 0.02 if close_up() else 0
    parts = [box("bar", (1.1, 0.26, 0.05), (0, 0, roof.z + 0.035), mats["trim"], bevel)]
    for side in (-1, 1):
        parts.append(box("beacon", (0.42, 0.22, 0.1), (side * 0.31, 0, roof.z + 0.1), mats["accent"], bevel * 1.7, 3))
    if close_up():
        for side in (-1, 1):
            for y in (-0.06, 0.06):
                parts.append(box("clamp", (0.05, 0.04, 0.04), (side * 0.5, y, roof.z), mats["trim"], 0.008))
            hit = shell.surface((side * 3, -0.36, 0.0), (-side, 0, 0))
            turn = Matrix.Translation((hit.x + side * 0.003, -0.02, 0.005)) @ Matrix.Rotation(side * math.pi / 2, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
            parts.append(kit.text("word", "POLÍCIA", 0.14, mats["accent"], turn, 0.001))
    return parts


def saloon(extra, front=1.26, rear=-1.30, track_z=-0.26):
    wheels = [(front, track_z), (rear, track_z)]
    return {
        "hull": {
            "nose": 2.0, "tail": -2.0, "width": 0.865, "floor": -0.41,
            "top": [(-2.01, 0.265), (-1.95, 0.29), (-1.36, 0.325), (-1.27, 0.34), (-0.86, 0.775), (-0.72, 0.815), (-0.2, 0.84), (0.04, 0.832), (0.15, 0.815), (0.84, 0.305), (0.97, 0.275), (1.7, 0.205), (2.01, 0.138)],
            "side": [(-0.41, 0.06), (-0.34, 0.022), (-0.2, 0.006), (0.0, 0.0), (0.085, 0.0), (0.1, 0.011), (0.2, 0.016), (0.262, 0.032), (0.28, 0.054), (0.84, 0.225)],
            "taper": [(-2.05, 0.05), (-1.4, 0.0), (1.05, 0.0), (2.0, 0.055)],
            "corner": (0.17, 0.15), "lip": (0.05, 0.05), "bow": (0.05, 0.04),
            "edge": [(-2.0, 0.05), (-1.4, 0.05), (-0.9, 0.06), (0.3, 0.06), (2.0, 0.045)], "ease": 0.08, "crown": 0.014,
        },
        "wheels": wheels,
        "arch": 0.36 if track_z == -0.26 else 0.37,
        "belt": 0.28,
        "bumper": (-0.095, -0.315),
        "daylight": [(0.70, 0.302), (0.67, 0.335), (0.145, 0.735), (-0.72, 0.735), (-1.07, 0.345), (-1.05, 0.302)],
        "panes": [
            [(0.635, 0.32), (0.635, 0.34), (0.135, 0.717), (-0.315, 0.717), (-0.315, 0.32)],
            [(-0.385, 0.32), (-0.385, 0.717), (-0.705, 0.717), (-0.80, 0.61), (-0.80, 0.32)],
            [(-0.845, 0.32), (-0.845, 0.565), (-1.035, 0.345), (-1.02, 0.32)],
        ],
        "shuts": [
            [(0.735, 0.29), (0.75, 0.1), (0.755, -0.16), (0.735, -0.325)],
            [(-0.35, 0.30), (-0.35, -0.325)],
            [(-1.09, 0.34), (-1.12, 0.17), *around_arch(wheels[1], 0.42, 64, 4), (rear + 0.42, -0.325)],
            [(0.735, -0.325), (rear + 0.42, -0.325)],
        ],
        "lids": [[(0.0, 1.935), (0.65, 1.89), (0.735, 1.68), (0.765, 0.96)], [(0.0, -1.37), (0.69, -1.40), (0.70, -1.93)]],
        "gate": [[(0.0, -0.078), (0.44, -0.078), (0.455, 0.20), (0.67, 0.215), (0.69, 0.245)]],
        "scuttle": (0.84, 0.925, 0.73),
        "screen": [(-0.73, 0.335), (0.73, 0.335), (0.60, 0.765), (-0.60, 0.765)],
        "back": [(-0.70, 0.375), (0.70, 0.375), (0.60, 0.735), (-0.60, 0.735)],
        "grille": (0.36, -0.062, 0.066),
        "lamp": (0.385, 0.685, -0.062, 0.072),
        "blinker": (0.70, 0.79, -0.056, 0.064),
        "tail": (0.48, 0.765, -0.055, 0.185),
        "handles": [(-0.22, 0.215), (-0.93, 0.215)],
        "mirror": (0.635, 0.35, 0.805),
        "rear_plate": 0.07,
        "code": "71-TX-19",
        "screen_foot": -1.285,
        "aerial": -0.62,
        "cabin": (0.84, -1.30),
        "seats": (0.0, -0.70),
        "extra": extra,
    }


def build_box(mats, name, c):
    """Van and bus: a tall shell with glazing cut into it."""
    level, fine = DETAIL["level"], close_up()
    glass = "glass" if fine else "pane"
    relief = 1.0 if fine else 0.0
    corners = 3 if fine else 1
    h = c["hull"]
    smooth = hull(name, h)
    reference = kit.copy(smooth, "reference")
    cut_arches(smooth, c["wheels"], c["arch"], c["inner"], mats)
    shell = kit.Shell(smooth, [mats[m] for m in BODY], reference, 1, 27)
    front, rear = c["wheels"][0][0], c["wheels"][-1][0]
    r = c["arch"]
    sill, top, bottom = c["sill"], c["bumper"][0], c["bumper"][1]
    shell.band([((0, 0, sill), (0, 0, 1))], lambda p, n: p.z < sill, "trim")
    for lo, hi in ((front + r + 0.03, 99), (-99, rear - r - 0.03)):
        shell.band(
            [((0, 0, top), (0, 0, 1)), ((0, 0, bottom), (0, 0, 1)), ((0, lo if hi == 99 else hi, 0), (0, 1, 0))],
            lambda p, n: bottom < p.z < top and lo < p.y < hi,
            "trim",
            0.035,
        )
    for z0, z1, slot in c.get("stripes", []):
        shell.band(
            [((0, 0, z0), (0, 0, 1)), ((0, 0, z1), (0, 0, 1))],
            lambda p, n: z0 < p.z < z1,
            slot,
        )
    for side in (-1, 1):
        near = side == 1
        for ring in c["surrounds"] + (c["doorways"] if near else []):
            shell.panel("X", rounded(ring, 0.05, corners), "trim", 0.002 * relief, side)
        for ring in c["panes"] + (c["doors"] if near else c["offside"]):
            shell.panel("X", rounded(ring, 0.035, corners), glass, -0.012 * relief, side)
        if fine:
            for path in c["shuts"] + (c["near_shuts"] if near else []):
                score(shell, "X", path, 0.01, side, 0.2)
    shell.panel("Y", rounded(kit.grown(c["screen"], 0.03), 0.07, corners), "trim", 0.002 * relief, 1, 0.2)
    shell.panel("Y", rounded(c["screen"], 0.055, corners), glass, -0.01 * relief, 1, 0.2)
    for ring in c["back"]:
        shell.panel("Y", rounded(kit.grown(ring, 0.022), 0.05, corners), "trim", 0.002 * relief, -1, 0.2)
        shell.panel("Y", rounded(ring, 0.04, corners), glass, -0.01 * relief, -1, 0.2)
    if fine:
        for path in c["rear_shuts"]:
            score(shell, "Y", path, 0.01, -1, 0.3)
    g = c["grille"]
    shell.panel("Y", rounded([(-g[0], g[1]), (g[0], g[1]), (g[0], g[2]), (-g[0], g[2])], 0.03, corners), "trim", -0.015 * relief, 1, 0.25)
    a0, a1, b0, b1 = c["tail"]
    parts = [("taillight", 0.56, 1.0, 5), ("reverse", 0.3, 0.55, 3), ("amber", 0.0, 0.29, 3)]
    for side in (-1, 1):
        ring = quad_ring(side, *c["lamp"])
        if fine:
            shell.panel("Y", rounded(kit.grown(ring, 0.014), 0.04, 4), "chrome", 0.003, 1, 0.12)
            shell.panel("Y", rounded(ring, 0.03, 4), "well", -0.034, 1, 0.12)
            shell.panel("Y", rounded(quad_ring(side, *c["blinker"]), 0.015, 2), "amber", 0.004, 1, 0.1)
            shell.panel("Y", rounded(kit.grown(quad_ring(side, a0, a1, b0, b1), 0.012), 0.02, 3), "trim", 0.003, -1, 0.1)
        else:
            shell.panel("Y", ring, "headlight", 0, 1, 0.1)
            for slot, lo, hi, _ in parts:
                shell.panel("Y", quad_ring(side, a0, a1, b0 + (b1 - b0) * lo, b0 + (b1 - b0) * hi), slot, 0, -1, 0.05)
    extras = mirrors(mats, *c["mirror"]) if level else []
    if level:
        extras += arch_lips(shell, c["wheels"], r + 0.004, mats["trim"], 0.016)
        zf = (top + bottom) / 2
        hit = shell.surface((0, 9, zf), (0, -1, 0))
        extras += plate(mats, (0, hit.y + 0.044, zf), True, c["code"])
        px, pz = c["rear_plate"]
        hit = shell.surface((px, -9, pz), (0, 1, 0))
        extras += plate(mats, (px, hit.y - 0.009, pz), False, c["code"])
    if fine:
        extras += lamps(mats, shell, c)
        for side in (-1, 1):
            for slot, lo, hi, ribs in parts:
                extras.append(lens(shell, -1, side * a0, side * a1, b0 + (b1 - b0) * lo, b0 + (b1 - b0) * hi, mats[slot], ribs))
        for i in range(3):
            z = g[1] + (g[2] - g[1]) * (i + 0.5) / 3
            path = []
            for t in range(9):
                x = g[0] * 0.97 * (t / 4 - 1)
                hit = shell.surface((x, 9, z), (0, -1, 0))
                path.append((x, hit.y - 0.006, z))
            extras.append(kit.tube("slat", path, [0.009] * 9, mats["trim"], 6))
        extras += handles(mats, shell, c["handles"])
        extras += wipers(mats, shell, front, c["wiper"], c["screen"][0][1] + 0.0)
    extras += c.get("extra", lambda *_: [])(mats, shell)
    body = shell.finish({2: 2.2, 1: 7, 0: 12}[level])
    bpy.data.objects.remove(reference)
    if not fine:
        return assemble(name, mats, body, extras), None
    cuts = [("X", ring, side, None) for side in (-1, 1) for ring in c["panes"] + (c["doors"] if side == 1 else c["offside"])]
    cuts += [("Y", c["screen"], 1, None)] + [("Y", ring, -1, None) for ring in c["back"]]
    y0, y1 = c["cabin"]
    inside = [lining(h, mats, cuts, (c["floor"] - 0.05, y1, y0), c["wheels"], r)]
    w = h["width"]
    inside += floors(mats, w * 1.88, c["inner"] * 1.98, y0, y1, c["floor"], c["wheels"], r)
    inside.append(box("dash", (w * 1.82, 0.42, 0.3), (0, y0 - 0.24, c["screen"][0][1] - 0.13), mats["interior"], 0.07, 3))
    for x, y in c["seats"]:
        inside += seat(mats, x, y, c["floor"] + 0.38, 0.92) if name == "van" else [
            box("cushion", (0.42, 0.42, 0.08), (x, y, c["floor"] + 0.42), mats["seat"], 0.02, 1),
            box("back", (0.42, 0.06, 0.62), (x, y - 0.22, c["floor"] + 0.72), mats["seat"], 0.02, 1, Matrix.Rotation(math.radians(9), 4, "X")),
        ]
    for x, y, low, height in c.get("poles", []):
        inside.append(kit.tube("pole", [(x, y, low), (x, y, height)], [0.017, 0.017], mats["sign"], 8))
    if c.get("bulkhead"):
        inside.append(box("bulkhead", (w * 1.62, 0.03, h["top"][4][1] - c["floor"] - 0.08), (0, c["bulkhead"], (h["top"][4][1] + c["floor"]) / 2), mats["interior"]))
    dx, dy = c["driver"]
    inside += seat(mats, dx, dy, c["floor"] + 0.38)
    inside += steering(mats, dx, dy + 0.44, c["floor"] + 0.68)
    person = driver(mats, dx, dy, c["floor"] + 0.42)
    return assemble(name, mats, body, [*extras, *inside]), person


def van():
    # A panel van of 5.2 x 2.0 x 2.15 m on a 3.35 m wheelbase.
    return {
        "hull": {
            "nose": 2.6, "tail": -2.6, "width": 1.0, "floor": -0.45,
            "top": [(-2.62, 1.36), (-2.5, 1.385), (0.0, 1.40), (1.12, 1.385), (1.30, 1.33), (1.98, 0.60), (2.10, 0.53), (2.48, 0.38), (2.62, 0.31)],
            "side": [(-0.45, 0.05), (-0.36, 0.018), (-0.1, 0.0), (0.2, 0.0), (0.215, 0.012), (0.4, 0.012), (0.5, 0.024), (1.0, 0.075), (1.4, 0.13)],
            "taper": [(-2.6, 0.02), (-2.2, 0.0), (1.6, 0.0), (2.6, 0.075)],
            "corner": (0.22, 0.07), "lip": (0.09, 0.05), "bow": (0.07, 0.012),
            "edge": [(-2.6, 0.08), (1.0, 0.09), (2.0, 0.06), (2.6, 0.06)], "ease": 0.07, "crown": 0.03,
        },
        "wheels": [(1.65, -0.40), (-1.70, -0.40)],
        "arch": 0.41,
        "inner": 0.56,
        "sill": -0.36,
        "bumper": (-0.06, -0.36),
        "surrounds": [[(1.80, 0.52), (1.77, 0.57), (1.29, 1.10), (0.62, 1.10), (0.62, 0.52)]],
        "panes": [[(1.735, 0.545), (1.73, 0.565), (1.275, 1.075), (0.665, 1.075), (0.665, 0.545)]],
        "doorways": [],
        "doors": [],
        "offside": [],
        "shuts": [
            [(1.83, 0.52), (1.86, 0.30), *arc(1.65, -0.40, 0.47, 70, 170, 7), (1.18, -0.345), (0.585, -0.345), (0.585, 1.13), (1.28, 1.13), (1.83, 0.53)],
        ],
        "near_shuts": [
            [(0.52, 1.17), (0.52, -0.33), (-0.72, -0.33), (-0.72, 1.17), (0.52, 1.17)],
            [(-0.76, 0.42), (-2.1, 0.42)],
        ],
        "rear_shuts": [[(0, -0.05), (0, 1.27)], [(-0.80, -0.045), (0.80, -0.045)], [(-0.80, -0.045), (-0.79, 0.6), (-0.765, 1.26), (0.765, 1.26), (0.79, 0.6), (0.80, -0.045)]],
        "screen": [(-0.85, 0.63), (0.85, 0.63), (0.745, 1.275), (-0.745, 1.275)],
        "wiper": 0.55,
        "back": [[(-0.72, 0.56), (-0.07, 0.56), (-0.07, 1.12), (-0.69, 1.12)], [(0.07, 0.56), (0.72, 0.56), (0.69, 1.12), (0.07, 1.12)]],
        "grille": (0.44, 0.05, 0.19),
        "lamp": (0.48, 0.775, 0.03, 0.2),
        "blinker": (0.79, 0.88, 0.035, 0.195),
        "tail": (0.835, 0.935, 0.0, 0.46),
        "handles": [(0.72, 0.36)],
        "mirror": (1.62, 0.66, 0.96),
        "rear_plate": (0.38, 0.2),
        "code": "46-VN-02",
        "floor": -0.1,
        "cabin": (2.05, -2.45),
        "seats": [(0.45, 1.02)],
        "driver": (-0.45, 1.02),
        "bulkhead": 0.45,
    }


def bus():
    # A standard 12 x 2.5 x 3 m city bus with doors at the front and the middle.
    y, w, f, top = 6.0, 1.25, -0.68, 2.0
    g0, g1 = 0.62, 1.62
    low = f + 0.22
    doorway = [(5.62, 4.40), (0.72, -0.58)]
    doors, leaves = [], []
    for a, b in doorway:
        middle = (a + b) / 2
        doors.append([(a, low - 0.05), (a, g1 + 0.05), (b, g1 + 0.05), (b, low - 0.05)])
        for lo, hi in ((middle + 0.02, a - 0.05), (b + 0.05, middle - 0.02)):
            leaves.append([(lo, low), (lo, g1), (hi, g1), (hi, low)])

    def bays(start, end, size=1.28):
        count = max(1, round((start - end) / size))
        span = (start - end) / count
        return [[(start - i * span - 0.03, g0), (start - i * span - 0.03, g1), (start - (i + 1) * span + 0.03, g1), (start - (i + 1) * span + 0.03, g0)] for i in range(count)]

    near = bays(4.25, 0.82) + bays(-0.68, -5.55)
    seats = [(side * x, 3.1 - i * 0.92) for side in (-1, 1) for i in range(9) for x in (0.46, 0.9) if not (side == 1 and -1.1 < 3.1 - i * 0.92 < 1.1)]
    poles = [(x, py, f + 0.27, top - 0.06) for x, py in ((0.24, 4.3), (-0.24, 2.6), (0.24, 0.85), (0.24, -0.7), (-0.24, -2.2), (0.24, -3.8))]

    def signage(mats, shell):
        parts = [box("unit", (1.4, 2.0, 0.2), (0, -0.6, top + 0.1), mats["enamel"], 0.06 if close_up() else 0, 3)]
        for direction, turn in ((1, math.pi), (-1, 0)):
            z = top - 0.21
            hit = shell.surface((0, direction * 20, z), (0, -direction, 0))
            matrix = Matrix.Translation((0, hit.y + direction * 0.004, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
            board = box("board", (1.7, 0.24, 0.03), (0, 0, 0), mats["trim"], 0.006 if close_up() else 0, 1)
            parts.append(kit.transform(board, matrix))
            if close_up():
                parts.append(kit.text("route", "728  PRAÇA DO COMÉRCIO" if direction == 1 else "728", 0.115 if direction == 1 else 0.17, mats["sign"], matrix @ Matrix.Translation((0, 0, 0.0165)), 0.001))
        return parts

    return {
        "hull": {
            "nose": y, "tail": -y, "width": w, "floor": f,
            "top": [(-y, top - 0.02), (-5.7, top), (-1, top), (1, top), (5.6, top), (y, top - 0.03)],
            "side": [(f, 0.03), (f + 0.1, 0.008), (f + 0.3, 0.0), (0.3, 0.0), (0.6, 0.0), (1.2, 0.022), (1.7, 0.05), (2.0, 0.085)],
            "taper": [(-y, 0.01), (-5.5, 0.0), (5.3, 0.0), (y, 0.03)],
            "corner": (0.22, 0.14), "lip": (0.12, 0.1), "bow": (0.09, 0.03),
            "edge": 0.13, "ease": 0.05, "crown": 0.03,
        },
        "wheels": [(3.8, -0.53), (-2.4, -0.53), (-3.6, -0.53)],
        "arch": 0.52,
        "inner": 0.76,
        "sill": f + 0.09,
        "bumper": (f + 0.36, f + 0.07),
        # White above the waist and a thin line, over yellow.
        "stripes": [(g0 - 0.10, 3.0, "enamel"), (g0 - 0.17, g0 - 0.10, "trim")],
        "surrounds": [],
        "doorways": doors,
        "panes": [],
        "doors": near + leaves,
        "offside": bays(4.25, -5.55) + [[(5.6, g0 - 0.04), (5.6, g1), (4.42, g1), (4.42, g0 - 0.04)]],
        "shuts": [[(-4.35, f + 0.12), (-4.35, 0.3), (-5.5, 0.3), (-5.5, f + 0.12)]],
        "near_shuts": [],
        "rear_shuts": [[(-0.86, -0.2), (-0.86, 0.5), (0.86, 0.5), (0.86, -0.2), (-0.86, -0.2)]],
        "screen": [(-1.08, g0 - 0.26), (1.08, g0 - 0.26), (1.03, top - 0.38), (-1.03, top - 0.38)],
        "wiper": 0.75,
        "back": [[(-0.9, g0 + 0.12), (0.9, g0 + 0.12), (0.88, g1), (-0.88, g1)]],
        "grille": (0.5, f + 0.44, f + 0.56),
        "lamp": (0.6, 0.93, f + 0.41, f + 0.58),
        "blinker": (0.95, 1.05, f + 0.42, f + 0.57),
        "tail": (0.97, 1.08, f + 0.45, f + 1.0),
        "handles": [],
        "mirror": (y - 0.2, g1 - 0.05, w - 0.02),
        "rear_plate": (0, f + 0.62),
        "code": "09-CR-28",
        "floor": f + 0.24,
        "cabin": (y - 0.14, -y + 0.12),
        "seats": seats,
        "poles": poles,
        "driver": (-0.68, 4.95),
        "extra": signage,
    }


def wheel(mats, name, radius, width, rim, windows=5):
    h = width / 2
    s = radius
    fine = close_up()
    sides = {2: 32, 1: 14, 0: 10}[DETAIL["level"]]
    profile = [
        (rim, -h * 0.86), (rim * 1.06, -h * 0.98), (s * 0.84, -h * 1.02), (s * 0.95, -h * 0.94), (s, -h * 0.62),
        (s, -h * 0.3), (s * 0.972, -h * 0.26), (s * 0.972, h * 0.26), (s, h * 0.3),
        (s, h * 0.62), (s * 0.95, h * 0.94), (s * 0.84, h * 1.02), (rim * 1.06, h * 0.98), (rim, h * 0.86),
    ]
    if not fine:
        profile = [(rim, -h * 0.9), (s * 0.95, -h * 0.95), (s, -h * 0.6), (s, h * 0.6), (s * 0.95, h * 0.95), (rim, h * 0.9)]
    tyre = lathe("tyre", profile, mats["rubber"], sides, "X", sharp=30)
    back = lathe("back", [(0, -h * 0.1), (rim * (0.92 if fine else 1), -h * 0.1 if fine else h * 0.55)], mats["well" if DETAIL["level"] else "alloy"], sides if not fine else 24, "X")
    # `lathe` winds an open disc either way round; this one must face out.
    if back.data.polygons[0].normal.x < 0:
        back.data.flip_normals()
    if not fine:
        parts = [tyre, back, lathe("rim", [(rim * 1.02, h * 0.92), (rim * 0.88, h * 0.75)], mats["alloy"], sides, "X"), lathe("hub", [(0, h * 0.86), (rim * 0.3, h * 0.72)], mats["alloy"], 8, "X")]
        for part in parts[2:]:
            if sum(p.normal.x for p in part.data.polygons) < 0:
                part.data.flip_normals()
        for i in range(windows if DETAIL["level"] else 0):
            a = 2 * math.pi * i / windows
            u, v = Vector((0, math.cos(a), math.sin(a))), Vector((0, -math.sin(a), math.cos(a)))
            lift = Vector((h * 0.76, 0, 0))
            half = rim * 1.1 / windows
            quad = [u * rim * 0.2 - v * half, u * rim * 0.92 - v * half, u * rim * 0.92 + v * half, u * rim * 0.2 + v * half]
            parts.append(kit.from_data("spoke", [lift + p for p in quad], [(0, 1, 2, 3)], mats["alloy"], False))
        return kit.join(parts, name)
    barrel = lathe(
        "barrel",
        [(rim * 1.03, h * 0.9), (rim * 1.02, h * 0.98), (rim * 0.95, h * 0.94), (rim * 0.92, h * 0.6), (rim * 0.9, -h * 0.8)],
        mats["alloy"], sides, "X", sharp=40,
    )
    # Only the inner side of the barrel can be seen.
    barrel.data.flip_normals()
    drum = lathe("drum", [(0, h * 0.16), (rim * 0.66, h * 0.16), (rim * 0.68, h * 0.05), (rim * 0.68, -h * 0.05)], mats["alloy"], 20, "X")
    face = lathe(
        "face",
        [
            (0, h * 0.9), (rim * 0.17, h * 0.9), (rim * 0.24, h * 0.72), (rim * 0.5, h * 0.66), (rim * 0.86, h * 0.8), (rim * 0.94, h * 0.78),
            (rim * 0.94, h * 0.5), (rim * 0.5, h * 0.44), (0, h * 0.44),
        ],
        mats["alloy"], 60, "X", sharp=28,
    )
    cutters = []
    for i in range(windows):
        a = 2 * math.pi * (i + 0.5) / windows
        spread = math.pi / windows
        ring = [
            (rim * 0.36 * math.cos(-spread * 0.3), rim * 0.36 * math.sin(-spread * 0.3)),
            (rim * 0.82 * math.cos(-spread * 0.66), rim * 0.82 * math.sin(-spread * 0.66)),
            (rim * 0.86, 0),
            (rim * 0.82 * math.cos(spread * 0.66), rim * 0.82 * math.sin(spread * 0.66)),
            (rim * 0.36 * math.cos(spread * 0.3), rim * 0.36 * math.sin(spread * 0.3)),
        ]
        ring = rounded(ring, rim * 0.09, 3)
        count = len(ring)
        verts = [(-h, y, z) for y, z in ring] + [(h * 2, y, z) for y, z in ring]
        faces = [tuple(range(count)), tuple(reversed(range(count, 2 * count)))]
        faces += [(k, k + count, (k + 1) % count + count, (k + 1) % count) for k in range(count)]
        cutter = kit.from_data("cutter", verts, faces, mats["alloy"], False)
        kit.select_only([cutter])
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        kit.transform(cutter, Matrix.Rotation(a, 4, "X"))
        cutters.append(cutter)
    for cutter in cutters:
        modifier = face.modifiers.new("window", "BOOLEAN")
        modifier.object = cutter
        modifier.operation = "DIFFERENCE"
        modifier.solver = "EXACT"
    kit.apply_modifiers(face)
    for cutter in cutters:
        bpy.data.objects.remove(cutter)
    kit.smooth_by_angle(face, 28)
    parts = [tyre, barrel, back, drum, face]
    parts.append(lathe("cap", [(0, h * 0.98), (rim * 0.1, h * 0.97), (rim * 0.14, h * 0.88)], mats["trim"], 16, "X"))
    for i in range(windows):
        a = 2 * math.pi * i / windows
        nut = lathe("nut", [(0, h * 0.92), (rim * 0.035, h * 0.92), (rim * 0.04, h * 0.7)], mats["chrome"], 6, "X")
        kit.transform(nut, Matrix.Translation((0, rim * 0.26 * math.cos(a), rim * 0.26 * math.sin(a))))
        parts.append(nut)
    return kit.join(parts, name)


def bike_wheel(mats, name, radius, _width, rim):
    """A scooter wheel that looks the same from both sides."""
    sides = 36 if close_up() else 14
    tyre = lathe("tyre", [(rim, -0.045), (rim * 1.12, -0.058), (radius * 0.9, -0.056), (radius * 0.985, -0.03), (radius, 0), (radius * 0.985, 0.03), (radius * 0.9, 0.056), (rim * 1.12, 0.058), (rim, 0.045)], mats["rubber"], sides, "X", sharp=50)
    parts = [tyre]
    parts.append(lathe("rim", [(rim * 0.86, -0.036), (rim * 1.02, -0.05), (rim * 1.02, 0.05), (rim * 0.86, 0.036), (rim * 0.86, -0.036)], mats["alloy"], sides, "X"))
    parts.append(lathe("hub", [(0, -0.075), (0.042, -0.07), (0.05, -0.03), (0.05, 0.03), (0.042, 0.07), (0, 0.075)], mats["alloy"], sides // 2, "X"))
    parts.append(lathe("disc", [(0.05, 0.05), (rim * 0.5, 0.05), (rim * 0.5, 0.056), (0.05, 0.056)], mats["chrome"], sides, "X"))
    for i in range(5):
        spoke = box("spoke", (0.036, 0.036, rim * 0.92), (0, 0, rim * 0.47), mats["alloy"], 0.01 if close_up() else 0)
        kit.transform(spoke, Matrix.Rotation(2 * math.pi * i / 5, 4, "X"))
        parts.append(spoke)
    return kit.join(parts, name)


def scooter(mats, name):
    """A courier's scooter with its rider. Forward is +Y, the ground is at -0.58."""
    limb, tube = kit.limb, kit.tube
    # Front apron, floor and tail are fused into one painted moulding.
    shape = [
        limb([(0, 0.31, -0.24), (0, 0.4, 0.0), (0, 0.42, 0.24), (0, 0.37, 0.42)], [(0.13, 0.035), (0.2, 0.045), (0.19, 0.05), (0.1, 0.06)], 6, 20),
        limb([(0, 0.36, -0.25), (0, 0.1, -0.29), (0, -0.16, -0.26)], [(0.14, 0.035), (0.17, 0.04), (0.15, 0.05)], 5, 18),
        limb([(0, -0.1, -0.16), (0, -0.3, 0.02), (0, -0.62, 0.14), (0, -0.96, 0.22)], [(0.13, 0.11), (0.17, 0.15), (0.165, 0.11), (0.07, 0.05)], 6, 20),
        limb([(0, 0.34, 0.4), (0, 0.4, 0.5), (0, 0.42, 0.53)], [(0.11, 0.07), (0.13, 0.085), (0.08, 0.05)], 4, 16),
    ]
    body = kit.blend(shape, "fairing", mats["body"], 0.014, 4, 3000)
    fender = kit.tube("fender", [(0, 0.65 + 0.37 * math.cos(a), -0.27 + 0.37 * math.sin(a)) for a in [math.radians(v) for v in range(20, 171, 15)]], [(0.013, 0.07)] * 11, mats["body"], 10, (1, 0, 0))
    parts = [body, fender]
    parts.append(kit.blend([limb([(0, -0.06, 0.24), (0, -0.3, 0.27), (0, -0.55, 0.31), (0, -0.8, 0.33)], [(0.1, 0.045), (0.145, 0.055), (0.14, 0.055), (0.1, 0.035)], 6, 18)], "seat", mats["seat"], 0.012, 3, 700))
    for side in (-1, 1):
        parts.append(tube("fork", [(side * 0.085, 0.65, -0.27), (side * 0.085, 0.53, 0.02), (side * 0.07, 0.44, 0.24)], [0.02, 0.024, 0.026], mats["chrome"], 10))
        parts.append(tube("bar", [(0, 0.39, 0.52), (side * 0.12, 0.38, 0.55), (side * 0.3, 0.31, 0.56)], [0.014] * 3, mats["trim"], 8))
        parts.append(tube("grip", [(side * 0.24, 0.334, 0.56), (side * 0.36, 0.288, 0.56)], [0.021, 0.021], mats["rubber"], 10))
        parts.append(tube("stem", [(side * 0.2, 0.36, 0.56), (side * 0.27, 0.37, 0.74)], [0.006, 0.006], mats["trim"], 6))
        parts.append(box("mirror", (0.13, 0.022, 0.08), (side * 0.29, 0.37, 0.77), mats["trim"], 0.01, 2))
        parts.append(box("mirror-glass", (0.11, 0.004, 0.062), (side * 0.29, 0.357, 0.77), mats["chrome"]))
        parts.append(box("indicator", (0.045, 0.03, 0.05), (side * 0.15, 0.45, 0.36), mats["amber"], 0.012, 2))
        parts.append(box("indicator", (0.04, 0.03, 0.035), (side * 0.1, -0.94, 0.2), mats["amber"], 0.01, 2))
    # Swing arm, engine, silencer and shock.
    parts.append(box("engine", (0.13, 0.42, 0.17), (0.1, -0.44, -0.23), mats["trim"], 0.045, 3))
    parts.append(tube("silencer", [(-0.13, -0.3, -0.3), (-0.15, -0.5, -0.28), (-0.15, -0.9, -0.18)], [0.02, 0.05, 0.045], mats["chrome"], 14))
    parts.append(tube("shock", [(0.11, -0.66, -0.22), (0.11, -0.72, 0.1)], [0.026, 0.026], mats["chrome"], 10))
    parts.append(box("axle", (0.2, 0.05, 0.05), (0, -0.65, -0.27), mats["trim"], 0.012))
    parts.append(lathe("bezel", [(0.074, -0.03), (0.082, 0.0), (0.074, 0.014), (0.068, 0.004)], mats["chrome"], 24, "Y", (0, 0.5, 0.5), 40))
    parts.append(lathe("lens", [(0, 0.02), (0.04, 0.016), (0.07, 0.002)], mats["headlight"], 24, "Y", (0, 0.5, 0.5), 60))
    parts.append(box("tail", (0.13, 0.03, 0.05), (0, -1.0, 0.24), mats["taillight"], 0.012, 2))
    parts.append(kit.from_data("screen", [(x * w, y + abs(x) * -0.05, z) for z, y, w in ((0.56, 0.45, 0.13), (0.7, 0.4, 0.16), (0.84, 0.34, 0.13)) for x in (-1, -0.5, 0, 0.5, 1)], [(r * 5 + i, r * 5 + i + 1, r * 5 + i + 6, r * 5 + i + 5) for r in (0, 1) for i in range(4)], mats["glass"]))
    # The delivery box, and a plate under it.
    parts.append(box("rack", (0.26, 0.3, 0.02), (0, -0.84, 0.37), mats["trim"], 0.006))
    parts.append(box("crate", (0.4, 0.38, 0.36), (0, -0.84, 0.56), mats["sign"], 0.03, 3))
    parts.append(box("lid", (0.415, 0.395, 0.05), (0, -0.84, 0.74), mats["body"], 0.018, 3))
    tag = plate(mats, (0, 0, 0), False, "53-MT-08")
    for item in tag:
        kit.transform(item, Matrix.Translation((0, -1.012, 0.07)) @ Matrix.Rotation(math.radians(-14), 4, "X") @ Matrix.Scale(0.42, 4))
    parts += tag
    parts.append(kit.tube("bracket", [(0, -0.86, 0.2), (0, -0.955, 0.13), (0, -0.985, 0.05)], [(0.012, 0.06), (0.008, 0.08), (0.006, 0.08)], mats["trim"], 8, (1, 0, 0)))

    coat = [
        limb([(0, -0.3, 0.36), (0, -0.33, 0.56), (0, -0.29, 0.76), (0, -0.22, 0.88)], [(0.15, 0.12), (0.15, 0.115), (0.18, 0.12), (0.1, 0.08)], 6, 20),
    ]
    legs = [limb([(0, -0.34, 0.37), (0, -0.24, 0.36)], [(0.16, 0.11), (0.14, 0.09)], 4, 16)]
    hands, boots = [], []
    for side in (-1, 1):
        coat.append(limb([(side * 0.12, -0.24, 0.81), (side * 0.215, -0.2, 0.77), (side * 0.27, 0.0, 0.6), (side * 0.3, 0.22, 0.575)], [0.07, 0.066, 0.052, 0.04], 6, 14))
        legs.append(limb([(side * 0.09, -0.26, 0.36), (side * 0.15, -0.02, 0.37), (side * 0.165, 0.15, 0.32), (side * 0.15, 0.13, 0.08), (side * 0.13, 0.08, -0.17)], [0.092, 0.08, 0.066, 0.055, 0.046], 6, 14))
        hands.append(limb([(side * 0.3, 0.23, 0.575), (side * 0.305, 0.305, 0.57)], [0.036, 0.038], 4, 12))
        boots.append(limb([(side * 0.13, 0.05, -0.205), (side * 0.135, 0.14, -0.215), (side * 0.14, 0.24, -0.225)], [0.045, 0.045, 0.034], 5, 12))
    neck = limb([(0, -0.23, 0.86), (0, -0.2, 0.97)], [0.06, 0.056], 4, 12)
    neck.data.materials.append(mats["skin"])
    face = kit.ball((0, -0.155, 1.05), (0.078, 0.09, 0.1), 16)
    face.data.materials.append(mats["skin"])
    helmet = kit.ball((0, -0.185, 1.085), (0.125, 0.145, 0.135), 24)
    helmet.data.materials.append(mats["helmet"])
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(helmet.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median().y > -0.12 and f.calc_center_median().z < 1.1) or f.calc_center_median().z < 0.985], context="FACES")
    bm.to_mesh(helmet.data)
    bm.free()
    angles = [math.radians(v) for v in range(-64, 65, 16)]
    rows = [(1.012, 0.143), (1.05, 0.152), (1.09, 0.153), (1.12, 0.147)]
    visor = kit.from_data("visor", [(reach * 0.88 * math.sin(a), -0.185 + reach * math.cos(a), z) for z, reach in rows for a in angles], [(r * 9 + i + 1, r * 9 + i, r * 9 + i + 9, r * 9 + i + 10) for r in range(3) for i in range(8)], mats["pane"])
    rider = kit.join([
        kit.blend(coat, "coat", mats["coat"], 0.012, 3, 1500),
        kit.blend(legs, "legs", mats["denim"], 0.012, 3, 1200),
        kit.blend(hands, "gloves", mats["trim"], 0.009, 2, 260),
        kit.blend(boots, "boots", mats["interior"], 0.01, 2, 320),
        neck, face, helmet, visor,
    ], "driver" if close_up() else name.replace("motorbike", "driver"))
    bike = kit.join(parts, name)
    if not close_up():
        level = DETAIL["level"]
        kit.decimate(bike, (700, 2200)[level])
        kit.decimate(rider, (350, 1100)[level])
    return bike, rider


VEHICLES = {
    "motorbike": scooter,
    "hatchback": lambda m, n: build_car(m, n, hatchback()),
    "taxi": lambda m, n: build_car(m, n, {**saloon(taxi_sign), "two_tone": True}),
    "police": lambda m, n: build_car(m, n, {**saloon(light_bar, 1.28, -1.32, -0.25), "code": "10-PS-44"}),
    "van": lambda m, n: build_box(m, n, van()),
    "bus": lambda m, n: build_box(m, n, bus()),
}
GROUND = {"motorbike": -0.58, "hatchback": -0.58, "taxi": -0.58, "police": -0.58, "van": -0.76, "bus": -0.98}
# Radius, width and rim, then the track and the axles of src/vehicles/specs.ts.
WHEELS = {
    "motorbike": ((0.32, 0.116, 0.2), 0, [(0.65, -0.26), (-0.65, -0.26)]),
    "hatchback": ((0.32, 0.19, 0.225), 0.72, [(1.20, -0.26), (-1.22, -0.26)]),
    "taxi": ((0.32, 0.19, 0.225), 0.74, [(1.26, -0.26), (-1.30, -0.26)]),
    "police": ((0.33, 0.2, 0.235), 0.76, [(1.28, -0.25), (-1.32, -0.25)]),
    "van": ((0.36, 0.22, 0.215), 0.86, [(1.65, -0.40), (-1.70, -0.40)]),
    "bus": ((0.45, 0.29, 0.27), 1.02, [(3.8, -0.53), (-2.4, -0.53), (-3.6, -0.53)]),
}


# Height at which paint stops darkening towards the road.
WAIST = {"motorbike": 0.1, "hatchback": 0.1, "taxi": 0.1, "police": 0.1, "van": 0.215, "bus": 0.45}


def clean_paint(item, ground, waist):
    """Replace baked occlusion on large painted panels with an even gradient.

    Panels are a few long triangles, which smear a bake into streaks. A linear
    ramp in height interpolates exactly, whatever the triangles.
    """
    mesh = item.data
    paint = {i for i, m in enumerate(mesh.materials) if m.name in ("body", "roof", "enamel")}
    layer = mesh.color_attributes["ao"].data
    for polygon in mesh.polygons:
        if polygon.material_index in paint:
            for index in polygon.vertices:
                shade = 0.55 + 0.45 * max(0.0, min(1.0, (mesh.vertices[index].co.z - ground) / (waist - ground)))
                layer[index].color = (shade, shade, shade, 1)


def mounted(name, rim):
    """Copies of a wheel on every hub."""
    _, track, axles = WHEELS[name]
    out = []
    for y, z in axles:
        for side in (1,) if not track else (-1, 1):
            item = kit.copy(rim)
            kit.transform(item, Matrix.Translation((side * track, y, z)) @ Matrix.Rotation(math.pi if side < 0 else 0, 4, "Z"))
            out.append(item)
    return out


def build(name, out, preview=None):
    kit.reset()
    mats = paints()
    ground = GROUND[name]
    models = []

    def shade(items, *settings):
        for item in items:
            item.hide_render = False
        kit.bake_ao(items, *settings)
        for item in items:
            clean_paint(item, ground, WAIST[name])
        for item in items:
            item.hide_render = True
        models.extend(items)

    for level, suffix in ((2, ""), (1, "-mid"), (0, "-far")):
        DETAIL["level"] = level
        size = WHEELS[name][0]
        make = bike_wheel if name == "motorbike" else wheel
        rim = make(mats, "wheel" + suffix, *size, **({} if name == "motorbike" else {"windows": 8 if name == "bus" else 5}))
        rim.hide_render = True
        body, person = VEHICLES[name](mats, name + suffix)
        if level == 0:
            body = kit.join([body, *mounted(name, rim)], name + suffix)
            bpy.data.objects.remove(rim)
        shade([item for item in (body, person) if item], 0.9, 40, 0.14, ground, 1.1)
        if level:
            shade([rim], 0.16, 32, 0.12 if level == 2 else 0.55, None)
    DETAIL["level"] = 2
    kit.export(f"{out}/{name}.glb", models)
