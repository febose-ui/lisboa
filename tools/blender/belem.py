"""Torre de Belém, sculpted over its real footprint (OSM way/24341353).

Plan coordinates are metres from the tower's landward block: +X towards the
bank, +Y along the bastion into the river. `lay` turns them into Blender axes so
the bastion ends up on +Z in the game.
"""

import math

import bpy
from mathutils import Matrix, Vector, noise

import kit
from far import check, simplify
from kit import ball, box, lathe, material, srgb, tube

LIMESTONE = "#e6d6b6"
PALE = "#f1e5cb"
DEEP = "#bfae8d"
SHADOW = "#2a2b2b"
WOOD = "#5c4433"

BASTION = [(-15.4, 4.4), (-15.35, 29.6), (-7.7, 36.0), (2.0, 36.1), (9.8, 29.8), (9.8, 4.4)]
DECK = 8.6
TOWER = (-2.8, 0.0)
HALF = (6.0, 5.6)
GALLERY = 21.4
TOP = 28.6


def stone():
    return material("stone", (1, 1, 1), 0.86)


def tinted(item, color):
    if not item.data.materials:
        item.data.materials.append(stone())
    kit.set_tint(item, srgb(color))
    return item


def lay(x, y, z=0.0):
    return Vector((x, -y, z))


def facing(at, normal):
    """Local frame on a wall: X along it, Y out of it, Z up. `normal` is in plan axes."""
    out = Vector((normal[0], -normal[1], 0)).normalized()
    along = out.cross(Vector((0, 0, 1))).normalized()
    frame = Matrix((along, out, Vector((0, 0, 1)))).transposed().to_4x4()
    return Matrix.Translation(at) @ frame


def slab(points, low, high, color, grow=0.0):
    """A prism over a convex plan polygon, optionally pushed outwards."""
    if grow:
        points = outset(points, grow)
    count = len(points)
    verts = [lay(x, y, low) for x, y in points] + [lay(x, y, high) for x, y in points]
    faces = [(i, (i + 1) % count, (i + 1) % count + count, i + count) for i in range(count)]
    faces += [tuple(range(count, count * 2)), tuple(reversed(range(count)))]
    item = kit.from_data("slab", verts, faces, stone(), smooth=False)
    kit.select_only([item])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    kit.refine(item, 2.4)
    return tinted(item, color)


def outset(points, amount):
    count = len(points)
    middle = (sum(p[0] for p in points) / count, sum(p[1] for p in points) / count)
    lines = []
    for i in range(count):
        a, b = points[i], points[(i + 1) % count]
        n = outward(a, b, middle)
        lines.append(((a[0] + n[0] * amount, a[1] + n[1] * amount), (b[0] - a[0], b[1] - a[1])))
    result = []
    for i in range(count):
        (p, d), (q, e) = lines[i - 1], lines[i]
        cross = d[0] * e[1] - d[1] * e[0]
        t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / cross
        result.append((p[0] + d[0] * t, p[1] + d[1] * t))
    return result


def outward(a, b, middle):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    n = (dy / length, -dx / length)
    if (a[0] - middle[0]) * n[0] + (a[1] - middle[1]) * n[1] < 0:
        n = (-n[0], -n[1])
    return n


def rect(cx, cy, hx, hy):
    return [(cx - hx, cy - hy), (cx - hx, cy + hy), (cx + hx, cy + hy), (cx + hx, cy - hy)]


def walls(points):
    """Each side as (start, end, outward normal, length)."""
    count = len(points)
    middle = (sum(p[0] for p in points) / count, sum(p[1] for p in points) / count)
    for i in range(count):
        a, b = points[i], points[(i + 1) % count]
        yield a, b, outward(a, b, middle), math.hypot(b[0] - a[0], b[1] - a[1])


def cable(points, z, radius, color=PALE, grow=0.0):
    """The Manueline rope: a cord twisted round itself along every wall."""
    made = []
    for a, b, n, length in walls(outset(points, grow) if grow else points):
        steps = max(4, int(length / 0.36))
        for strand in (0, math.pi):
            path = []
            for i in range(steps + 1):
                t = i / steps
                spin = t * length / 1.7 * math.tau + strand
                out = math.cos(spin) * radius * 0.55
                path.append(lay(a[0] + (b[0] - a[0]) * t + n[0] * out, a[1] + (b[1] - a[1]) * t + n[1] * out, z + math.sin(spin) * radius * 0.55))
            made.append(tinted(tube("cable", path, [radius * 0.68] * len(path), stone(), 4, up=(0, 0, 1), cap=False), color))
    return made


def merlons(points, z, color=LIMESTONE, step=1.55, size=(1.02, 0.34, 1.25), cross=True):
    """Shield-shaped battlements bearing the cross of the Order of Christ."""
    made = []
    w, d, h = size
    outline = [(-w / 2, 0), (w / 2, 0), (w / 2, h * 0.62), (w * 0.36, h * 0.82), (0, h), (-w * 0.36, h * 0.82), (-w / 2, h * 0.62)]
    for a, b, n, length in walls(points):
        count = max(1, int((length - 0.6) / step))
        for i in range(count):
            t = (i + 0.5) / count
            at = lay(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z)
            frame = facing(at, n)
            verts = [(x, -d / 2, y) for x, y in outline] + [(x, d / 2, y) for x, y in outline]
            k = len(outline)
            faces = [tuple(range(k)), tuple(reversed(range(k, 2 * k)))] + [(j + k, (j + 1) % k + k, (j + 1) % k, j) for j in range(k)]
            shield = kit.from_data("shield", verts, faces, stone(), smooth=False)
            made.append(tinted(kit.transform(shield, frame), color))
            if cross:
                # A cross pattée, cut as one flat plate.
                plate = []
                for turn in range(4):
                    c, q = math.cos(turn * math.pi / 2), math.sin(turn * math.pi / 2)
                    for x, y in ((0.05, 0.05), (0.32, 0.15), (0.32, -0.15), (0.05, -0.05)):
                        plate.append(((x * c + y * q) * w, d / 2 + 0.025, (y * c - x * q) * w + h * 0.47))
                faces = [(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3) for k in range(4)]
                faces.append((0, 3, 4, 7, 8, 11, 12, 15))
                cross_plate = kit.from_data("cross", plate, faces, stone(), smooth=False)
                kit.select_only([cross_plate])
                bpy.ops.object.mode_set(mode="EDIT")
                bpy.ops.mesh.select_all(action="SELECT")
                bpy.ops.mesh.remove_doubles(threshold=0.001)
                bpy.ops.object.mode_set(mode="OBJECT")
                if cross_plate.data.polygons[0].normal.y < 0:
                    cross_plate.data.flip_normals()
                made.append(tinted(kit.transform(cross_plate, frame), DEEP))
    return made


def arch_points(width, height, steps=7, z=0.0):
    r = width / 2
    points = [(-r, z), (-r, z + height - r)]
    points += [(-math.cos(i / steps * math.pi) * r, z + height - r + math.sin(i / steps * math.pi) * r) for i in range(1, steps)]
    return points + [(r, z + height - r), (r, z)]


def opening(at, normal, width, height, trim=0.17, light=None, sill=True):
    """An arched window: dark reveal, moulded surround and, if asked, a mullion."""
    frame = facing(at, normal)
    pane = [(x, 0.03, y) for x, y in arch_points(width, height)]
    made = [tinted(kit.transform(kit.from_data("pane", pane, [tuple(range(len(pane)))], stone(), smooth=False), frame), SHADOW)]
    # Small lights carry a single moulding; the big windows get two.
    mouldings = ((trim * 0.5, 0.05, trim * 0.5), (trim * 1.35, 0.03, trim * 0.34))[: 2 if width >= 0.75 else 1]
    for grow, out, radius in mouldings:
        path = [Vector((x, out, y)) for x, y in arch_points(width + grow * 2, height + grow)]
        made.append(tinted(kit.transform(tube("trim", path, [radius] * len(path), stone(), 5 if width >= 0.75 else 3, up=(0, 1, 0)), frame), PALE))
    if light:
        made.append(tinted(kit.transform(lathe("mullion", [(0.1, 0), (0.1, 0.08), (0.055, 0.14), (0.05, height * 0.55), (0.1, height * 0.62), (0.1, height * 0.66)], stone(), 8, at=(0, 0.09, 0)), frame), PALE))
        for side in (-1, 1):
            path = [Vector((x * 0.94 + side * width / 4, 0.08, y)) for x, y in arch_points(width / 2, width / 4 + 0.05, 7, height * 0.62)]
            made.append(tinted(kit.transform(tube("cusp", path, [0.05] * len(path), stone(), 5, up=(0, 1, 0)), frame), PALE))
    if sill:
        made.append(tinted(kit.transform(box("sill", (width + trim * 4, 0.3, 0.16), (0, 0.12, -0.1), stone(), 0.0), frame), PALE))
    return made


def turret(x, y, base, scale=1.0, height=3.0):
    """A guarita: corbelled sentry box under a gored, melon-shaped dome."""
    s = scale
    at = lay(x, y, base)
    corbel = [(0.06 * s, -1.75 * s), (0.2 * s, -1.6 * s), (0.24 * s, -1.4 * s), (0.44 * s, -1.2 * s), (0.5 * s, -0.95 * s), (0.74 * s, -0.72 * s), (0.8 * s, -0.45 * s), (1.04 * s, -0.2 * s), (1.1 * s, 0), (1.0 * s, 0.08)]
    body = [(1.0 * s, 0.08), (0.98 * s, height - 0.25), (1.08 * s, height - 0.18), (1.16 * s, height - 0.05), (1.16 * s, height + 0.08), (0.99 * s, height + 0.14)]
    made = [tinted(lathe("corbel", corbel, stone(), 14, at=at, sharp=50), LIMESTONE), tinted(lathe("sentry", body, stone(), 14, at=at), PALE)]
    # Gored dome: twelve ribs pressed out of a sphere.
    verts, faces = [], []
    around, up = 24, 6
    for j in range(up + 1):
        t = j / up * math.pi / 2
        for i in range(around):
            a = i / around * math.tau
            r = 0.99 * s * math.cos(t) * (1 + 0.075 * abs(math.sin(a * 6)) * math.cos(t) ** 0.4)
            verts.append(at + Vector((math.cos(a) * r, math.sin(a) * r, height + 0.12 + math.sin(t) * 1.02 * s)))
    for j in range(up):
        for i in range(around):
            k = (i + 1) % around
            faces.append((j * around + i, j * around + k, (j + 1) * around + k, (j + 1) * around + i))
    made.append(tinted(kit.from_data("dome", verts, faces, stone()), LIMESTONE))
    peak = height + 1.1 * s
    made.append(tinted(lathe("finial", [(0.2 * s, peak - 0.04), (0.13 * s, peak + 0.06), (0.08 * s, peak + 0.2), (0.17 * s, peak + 0.3), (0.19 * s, peak + 0.42), (0.1 * s, peak + 0.55), (0.03 * s, peak + 0.72), (0.001, peak + 0.8)], stone(), 7, at=at), PALE))
    for i in range(4):
        a = i / 4 * math.tau + math.pi / 4
        n = (math.cos(a), math.sin(a))
        spot = lay(x + n[0] * 0.985 * s, y + n[1] * 0.985 * s, base + height * 0.36)
        made += opening(spot, n, 0.26 * s, 1.0 * s, 0.07 * s, sill=False)
    for z in (0.3, height - 0.42):
        ring = [at + Vector((math.cos(i / 14 * math.tau) * 1.01 * s, math.sin(i / 14 * math.tau) * 1.01 * s, z)) for i in range(15)]
        made.append(tinted(tube("ring", ring, [0.06 * s] * 15, stone(), 4, up=(0, 0, 1), cap=False), PALE))
    return made


def bastion():
    made = [
        slab(BASTION, -2.6, 0.55, DEEP, 0.75),
        slab(BASTION, 0.55, 1.0, LIMESTONE, 0.38),
        # Stops short of the coping, or the two coplanar tops bake black.
        slab(BASTION, 1.0, DECK - 0.1, LIMESTONE),
        slab(BASTION, 5.85, 6.15, PALE, 0.16),
        slab(BASTION, DECK - 0.5, DECK, PALE, 0.26),
    ]
    made += cable(BASTION, 6.55, 0.17, grow=0.08)
    made += cable(BASTION, DECK - 0.72, 0.13, grow=0.06)
    # Gun ports low on the river faces.
    for a, b, n, length in walls(BASTION):
        if n[1] < -0.9:
            continue
        count = max(1, int(length / 4.1))
        for i in range(count):
            t = (i + 0.5) / count
            x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            made += opening(lay(x, y, 2.5), n, 1.0, 1.35, 0.15)
            shield = kit.transform(box("arms", (0.5, 0.14, 0.62), (0, 0.06, 4.95), stone(), 0.06, 2), facing(lay(x, y, 0), n))
            made.append(tinted(shield, PALE))
    parapet = outset(BASTION, -0.22)
    made += [slab_ring(BASTION, DECK, DECK + 0.72, 0.42)]
    made += merlons(parapet, DECK + 0.72)
    for x, y in BASTION[0:5]:
        made += turret(x, y, DECK + 0.1, 1.05, 3.1)
    made += turret(BASTION[5][0], BASTION[5][1], DECK + 0.1, 1.05, 3.1)
    return made


def slab_ring(points, low, high, thick):
    """A parapet: the outline as a wall of constant thickness."""
    inner = outset(points, -thick)
    count = len(points)
    verts = [lay(*p, low) for p in points] + [lay(*p, high) for p in points] + [lay(*p, high) for p in inner] + [lay(*p, low) for p in inner]
    faces = []
    for i in range(count):
        j = (i + 1) % count
        for level in range(3):
            faces.append((level * count + i, level * count + j, (level + 1) * count + j, (level + 1) * count + i))
    item = kit.from_data("parapet", verts, faces, stone(), smooth=False)
    kit.select_only([item])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return tinted(kit.refine(item, 2.4), LIMESTONE)


def terrace():
    """Cloister well and the canopied Virgin of Safe Homecoming on the deck."""
    cx, cy = -2.8, 20.0
    made = [slab(rect(cx, cy, 3.6, 5.4), DECK, DECK + 0.35, PALE)]
    made.append(slab(rect(cx, cy, 3.0, 4.8), DECK + 0.3, DECK + 0.37, SHADOW))
    made.append(slab_ring(rect(cx, cy, 3.5, 5.3), DECK + 1.15, DECK + 1.35, 0.3))
    for a, b, n, length in walls(rect(cx, cy, 3.35, 5.15)):
        count = int(length / 0.55)
        for i in range(count):
            t = (i + 0.5) / count
            made.append(tinted(lathe("baluster", [(0.1, 0), (0.06, 0.12), (0.1, 0.36), (0.05, 0.62), (0.09, 0.82)], stone(), 5, at=lay(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, DECK + 0.35)), PALE))
    # Canopy facing the tower.
    y = cy - 6.6
    base = DECK
    made.append(slab(rect(cx, y, 0.95, 0.7), base, base + 1.5, LIMESTONE))
    made.append(slab(rect(cx, y, 1.1, 0.85), base + 1.5, base + 1.68, PALE))
    figure = [
        kit.limb([(0, 0, 0.0), (0, 0, 0.55), (0, 0, 1.05), (0, 0, 1.38)], [(0.36, 0.3), (0.27, 0.22), (0.24, 0.17), (0.09, 0.09)], 4, 14),
        ball((0, 0, 1.58), (0.13, 0.14, 0.17), 12),
        kit.limb([(0.2, 0, 1.24), (0.27, 0.12, 0.98), (0.08, 0.26, 0.98)], [0.08, 0.075, 0.055], 4, 10),
        kit.limb([(-0.2, 0, 1.24), (-0.27, 0.12, 0.95), (-0.05, 0.26, 0.9)], [0.08, 0.075, 0.055], 4, 10),
        ball((0.1, 0.24, 1.2), (0.09, 0.09, 0.12), 10),
        kit.limb([(0.1, 0.22, 1.1), (0.06, 0.24, 0.9)], [0.09, 0.08], 3, 10),
    ]
    virgin = kit.blend(figure, "virgin", stone(), 0.03, 2, 900, lambda p: 0.012 * noise.noise(Vector((p.x * 14, p.y * 14, p.z * 3))))
    made.append(tinted(kit.transform(virgin, Matrix.Translation(lay(cx, y, base + 1.68))), PALE))
    for x in (-0.85, 0.85):
        made.append(tinted(lathe("shaft", [(0.12, 0), (0.12, 0.1), (0.07, 0.16), (0.065, 2.2), (0.12, 2.3), (0.12, 2.4)], stone(), 8, at=lay(cx + x, y, base + 1.68)), PALE))
    made.append(tinted(lathe("canopy", [(1.15, 0), (1.2, 0.1), (1.05, 0.2), (0.75, 0.55), (0.6, 0.6), (0.4, 1.05), (0.28, 1.1), (0.1, 1.7), (0.16, 1.8), (0.001, 2.05)], stone(), 8, at=lay(cx, y, base + 4.08)), PALE))
    return made


def tower():
    cx, cy = TOWER
    hx, hy = HALF
    plan = rect(cx, cy, hx, hy)
    upper = rect(cx, cy, hx - 1.25, hy - 1.25)
    made = [
        slab(plan, -2.6, 0.9, DEEP, 0.6),
        slab(plan, 0.9, 1.3, PALE, 0.32),
        slab(plan, 1.3, GALLERY, LIMESTONE),
        slab(upper, GALLERY, TOP - 0.1, LIMESTONE),
    ]
    for z in (DECK + 0.05, 13.3, 17.7):
        made.append(slab(plan, z, z + 0.28, PALE, 0.14))
        made += cable(plan, z + 0.5, 0.15, grow=0.06)
    # Corner shafts tie the storeys together.
    for x, y in plan:
        made.append(tinted(lathe("shaft", [(0.34, 1.3), (0.34, 1.7), (0.25, 1.9), (0.25, GALLERY - 1.2), (0.36, GALLERY - 0.9)], stone(), 12, at=lay(x, y)), PALE))
    # Corbel table carrying the wall-walk.
    for a, b, n, length in walls(plan):
        count = int(length / 0.95)
        for i in range(count):
            t = (i + 0.5) / count
            frame = facing(lay(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, GALLERY), n)
            for low, reach in ((-1.05, 0.26), (-0.72, 0.5), (-0.39, 0.74)):
                made.append(tinted(kit.transform(box("corbel", (0.34, reach, 0.34), (0, reach / 2, low), stone(), 0.0), frame), PALE))
    walk = outset(plan, 0.8)
    made += [slab(walk, GALLERY - 0.24, GALLERY + 0.12, PALE), slab_ring(walk, GALLERY + 0.1, GALLERY + 0.8, 0.34)]
    made += merlons(outset(walk, -0.17), GALLERY + 0.8, step=1.45, size=(0.95, 0.3, 1.1))
    for x, y in outset(plan, 0.55):
        made += turret(x, y, GALLERY + 0.05, 0.92, 2.7)
    # Upper keep with its own battlements.
    made.append(slab(upper, 24.7, 24.95, PALE, 0.12))
    made += cable(upper, TOP - 0.55, 0.13, grow=0.05)
    made += [slab(upper, TOP - 0.3, TOP, PALE, 0.22), slab_ring(outset(upper, 0.18), TOP, TOP + 0.55, 0.32)]
    made += merlons(upper, TOP + 0.55, step=1.3, size=(0.86, 0.28, 1.0), cross=False)
    for x, y in outset(upper, 0.05):
        made += turret(x, y, TOP - 0.15, 0.72, 2.1)

    for a, b, n, length in walls(plan):
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        along = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        spot = lambda s, z, out=0.0: lay(mx + along[0] * s + n[0] * out, my + along[1] * s + n[1] * out, z)
        river = n[1] > 0.9
        if river:
            made += loggia(spot, n)
        else:
            made += balcony(spot, n)
        for s in (-2.9, 2.9):
            made += opening(spot(s, 14.6), n, 1.15, 2.1, 0.16, light=True)
            if river:
                continue
            made += opening(spot(s, 10.1), n, 0.95, 1.8, 0.15)
        made += opening(spot(0, 18.7), n, 1.25, 1.7, 0.17, light=True)
        for s in (-3.1, 3.1):
            made += opening(spot(s, 18.8), n, 0.8, 1.4, 0.14)
        if river:
            # Royal arms over the loggia, between two armillary spheres.
            frame = facing(spot(0, 15.6, 0.0), n)
            made.append(tinted(kit.transform(box("arms", (1.25, 0.22, 1.5), (0, 0.1, 0), stone(), 0.16, 3), frame), PALE))
            for i in range(5):
                x, z = ((0, 0.26), (-0.24, 0), (0, 0), (0.24, 0), (0, -0.26))[i]
                made.append(tinted(kit.transform(box("quina", (0.17, 0.1, 0.2), (x, 0.24, z), stone(), 0.03, 1), frame), LIMESTONE))
        else:
            for s in (-3.0, 3.0):
                made += opening(spot(s, 4.6), n, 0.6, 1.2, 0.13)
    for a, b, n, length in walls(upper):
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        along = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        for s in (-2.0, 2.0):
            made += opening(lay(mx + along[0] * s, my + along[1] * s, 25.4), n, 0.75, 1.5, 0.13)
        made += opening(lay(mx, my, 22.1), n, 0.95, 2.0, 0.14, sill=False)
    return made


def loggia(spot, n):
    """The seven-arched Renaissance balcony over the bastion."""
    made = []
    frame = facing(spot(0, 0), n)
    put = lambda item, color: made.append(tinted(kit.transform(item, frame), color))
    width, deep, low = 9.6, 1.75, 9.75
    put(box("floor", (width + 0.3, deep + 0.15, 0.3), (0, deep / 2, low), stone(), 0.05, 1), PALE)
    put(box("back", (width - 0.3, 0.06, 2.9), (0, 0.04, low + 1.65), stone(), 0.0), SHADOW)
    for i in range(9):
        x = -width / 2 + 0.3 + i * (width - 0.6) / 8
        for z, reach in ((-0.32, deep * 0.92), (-0.62, deep * 0.62), (-0.92, deep * 0.34)):
            put(box("corbel", (0.3, reach, 0.3), (x, reach / 2, low + z), stone(), 0.0), LIMESTONE)
    step = (width - 0.3) / 7
    for i in range(8):
        x = -width / 2 + 0.15 + i * step
        put(lathe("column", [(0.17, 0), (0.17, 0.1), (0.1, 0.18), (0.095, 1.05), (0.17, 1.17), (0.17, 1.28)], stone(), 10, at=(x, deep - 0.1, low + 1.05)), PALE)
        put(box("pier", (0.3, 0.3, 0.95), (x, deep - 0.1, low + 0.58), stone(), 0.03, 1), PALE)
    for i in range(7):
        x = -width / 2 + 0.15 + (i + 0.5) * step
        path = [Vector((x + px, deep - 0.1, pz)) for px, pz in arch_points(step - 0.1, 0.72, 9, low + 2.3)]
        put(tube("arch", path, [0.11] * len(path), stone(), 6, up=(0, 1, 0)), PALE)
        put(box("panel", (step - 0.26, 0.12, 0.8), (x, deep - 0.1, low + 0.56), stone(), 0.02, 1), LIMESTONE)
        for sx in (-0.26, 0, 0.26):
            put(lathe("pierced", [(0.12, 0), (0.08, 0.02)], stone(), 10, "Y", (x + sx, deep - 0.02, low + 0.56)), DEEP)
    put(box("spandrel", (width, 0.2, 0.42), (0, deep - 0.1, low + 3.24), stone(), 0.02, 1), PALE)
    put(box("cornice", (width + 0.4, deep + 0.3, 0.22), (0, deep / 2, low + 3.54), stone(), 0.05, 1), PALE)
    roof = [(-width / 2 - 0.1, deep + 0.05, low + 3.64), (width / 2 + 0.1, deep + 0.05, low + 3.64), (width / 2 - 0.4, 0, low + 4.25), (-width / 2 + 0.4, 0, low + 4.25), (-width / 2 - 0.1, 0, low + 3.64), (width / 2 + 0.1, 0, low + 3.64)]
    put(kit.from_data("roof", roof, [(0, 1, 2, 3), (0, 3, 4), (1, 5, 2)], stone(), smooth=False), LIMESTONE)
    return made


def balcony(spot, n):
    """The smaller corbelled balcony on the other three faces."""
    made = []
    frame = facing(spot(0, 0), n)
    put = lambda item, color: made.append(tinted(kit.transform(item, frame), color))
    width, deep, low = 3.1, 1.15, 13.95
    put(box("floor", (width + 0.2, deep + 0.1, 0.24), (0, deep / 2, low), stone(), 0.05, 1), PALE)
    for x in (-1.2, 0, 1.2):
        for z, reach in ((-0.26, deep * 0.9), (-0.52, deep * 0.6), (-0.78, deep * 0.3)):
            put(box("corbel", (0.26, reach, 0.26), (x, reach / 2, low + z), stone(), 0.04, 1), LIMESTONE)
    put(box("front", (width, 0.14, 0.85), (0, deep - 0.06, low + 0.52), stone(), 0.02, 1), LIMESTONE)
    for side in (-1, 1):
        put(box("side", (0.14, deep, 0.85), (side * (width / 2 - 0.07), deep / 2, low + 0.52), stone(), 0.02, 1), LIMESTONE)
        put(lathe("column", [(0.12, 0), (0.12, 0.08), (0.07, 0.14), (0.065, 1.35), (0.13, 1.45), (0.13, 1.54)], stone(), 10, at=(side * (width / 2 - 0.12), deep - 0.1, low + 0.94)), PALE)
    put(lathe("column", [(0.12, 0), (0.12, 0.08), (0.07, 0.14), (0.065, 1.35), (0.13, 1.45), (0.13, 1.54)], stone(), 10, at=(0, deep - 0.1, low + 0.94)), PALE)
    for side in (-1, 1):
        path = [Vector((side * 0.71 + x, deep - 0.1, z)) for x, z in arch_points(1.3, 0.66, 8, low + 2.45)]
        put(tube("arch", path, [0.1] * len(path), stone(), 6, up=(0, 1, 0)), PALE)
    for x in (-0.9, 0, 0.9):
        put(box("tracery", (0.44, 0.06, 0.44), (x, deep + 0.03, low + 0.52), stone(), 0.02, 1, Matrix.Rotation(math.pi / 4, 4, "Y")), PALE)
    put(box("dark", (width - 0.5, 0.05, 2.5), (0, 0.04, low + 1.35), stone(), 0.0), SHADOW)
    put(box("cornice", (width + 0.3, deep + 0.2, 0.2), (0, deep / 2, low + 3.2), stone(), 0.05, 1), PALE)
    roof = [(-width / 2 - 0.1, deep + 0.05, low + 3.3), (width / 2 + 0.1, deep + 0.05, low + 3.3), (width / 2 - 0.5, 0, low + 3.85), (-width / 2 + 0.5, 0, low + 3.85), (-width / 2 - 0.1, 0, low + 3.3), (width / 2 + 0.1, 0, low + 3.3)]
    put(kit.from_data("roof", roof, [(0, 1, 2, 3), (0, 3, 4), (1, 5, 2)], stone(), smooth=False), LIMESTONE)
    return made


def entrance():
    """Landing, portal and the timber footbridge from the bank."""
    made = [slab(rect(7.0, -2.3, 2.85, 2.75), -2.6, 2.3, LIMESTONE), slab(rect(7.0, -2.3, 2.95, 2.85), 2.1, 2.4, PALE)]
    x = TOWER[0] + HALF[0]
    made += opening(lay(x, -2.3, 2.4), (1, 0), 1.5, 2.9, 0.24, sill=False)
    made.append(tinted(box("deck", (11.0, 2.1, 0.16), lay(15.2, -2.3, 2.25), stone(), 0.02, 1), WOOD))
    for side in (-1, 1):
        rail = [lay(9.9 + i * 1.5, -2.3 + side * 0.98, 2.3) for i in range(8)]
        for p in rail:
            made.append(tinted(box("post", (0.1, 0.1, 1.0), p + Vector((0, 0, 0.5)), stone(), 0.01, 1), WOOD))
        for z in (0.55, 1.0):
            made.append(tinted(tube("rail", [rail[0] + Vector((0, 0, z)), rail[-1] + Vector((0, 0, z))], [0.045, 0.045], stone(), 6), WOOD))
    for px in (12.5, 16.5, 20.2):
        for side in (-0.8, 0.8):
            made.append(tinted(tube("pile", [lay(px, -2.3 + side, -2.6), lay(px, -2.3 + side, 2.2)], [0.14, 0.13], stone(), 8, up=(1, 0, 0)), WOOD))
    return made


def footbridge(piece):
    """Its thin rails would break up if they were thinned."""
    return min(v.co.x for v in piece) > 9.65 and max(v.co.z for v in piece) < 3.6


def distant():
    """The outline for views across the river: masses, battlements, sentry boxes."""
    upper = rect(*TOWER, HALF[0] - 1.25, HALF[1] - 1.25)
    plan = rect(*TOWER, *HALF)
    walk = outset(plan, 0.8)
    made = [
        slab(BASTION, -2.6, 0.55, DEEP, 0.75),
        slab(BASTION, 0.5, DECK, LIMESTONE),
        slab(BASTION, 5.85, 6.75, PALE, 0.16),
        slab_ring(outset(BASTION, 0.2), DECK - 0.5, DECK + 0.72, 0.6),
        slab(plan, -2.6, 0.9, DEEP, 0.6),
        slab(plan, 0.85, GALLERY, LIMESTONE),
        slab(walk, GALLERY - 0.7, GALLERY + 0.1, PALE),
        slab_ring(walk, GALLERY + 0.05, GALLERY + 0.8, 0.34),
        slab(upper, GALLERY, TOP, LIMESTONE),
        slab_ring(outset(upper, 0.2), TOP - 0.3, TOP + 0.55, 0.36),
        slab(rect(7.0, -2.3, 2.85, 2.75), -2.6, 2.4, LIMESTONE),
        slab(rect(15.2, -2.3, 5.5, 1.05), 2.17, 2.33, WOOD),
    ]
    for z in (13.3, 17.7):
        made.append(slab(plan, z, z + 0.6, PALE, 0.14))
    for item in made:
        # The masses are cut finely for baked light, which the far view can spare.
        planar = item.modifiers.new("planar", "DECIMATE")
        planar.decimate_type = "DISSOLVE"
        kit.apply_modifiers(item)
        kit.refine(item, 5.0)
    made += merlons(outset(BASTION, -0.22), DECK + 0.72, cross=False)
    made += merlons(outset(walk, -0.17), GALLERY + 0.8, step=1.45, size=(0.95, 0.3, 1.1), cross=False)
    made += merlons(upper, TOP + 0.55, step=1.3, size=(0.86, 0.28, 1.0), cross=False)
    boxes = [(p, DECK + 0.1, 1.05, 3.1) for p in BASTION]
    boxes += [(p, GALLERY + 0.05, 0.92, 2.7) for p in outset(plan, 0.55)]
    boxes += [(p, TOP - 0.15, 0.72, 2.1) for p in outset(upper, 0.05)]
    for (x, y), base, s, height in boxes:
        profile = [(0.06 * s, -1.75 * s), (0.8 * s, -0.45 * s), (1.05 * s, 0), (s, height), (1.16 * s, height), (0.75 * s, height + 0.8 * s), (0.12 * s, height + 1.15 * s), (0.001, height + 1.9 * s)]
        made.append(tinted(lathe("sentry", profile, stone(), 7, at=lay(x, y, base), sharp=50), PALE))
    for a, b, n, length in walls(plan):
        middle = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        along = ((b[0] - a[0]) / length, (b[1] - a[1]) / length)
        holes = [(s, z, w, h) for z, w, h in ((14.6, 1.15, 2.1), (18.7, 0.9, 1.5)) for s in (-3, 0, 3)]
        holes += [(s, 10.1, 0.95, 1.8) for s in (-2.9, 2.9)] if n[1] < 0.9 else [(0, 9.9, 9.2, 2.9)]
        for s, z, w, h in holes:
            made.append(dark(middle[0] + along[0] * s, middle[1] + along[1] * s, z, n, w, h))
    for a, b, n, length in walls(upper):
        for s in (-0.25, 0.25):
            made.append(dark((a[0] + b[0]) / 2 + (b[0] - a[0]) * s, (a[1] + b[1]) / 2 + (b[1] - a[1]) * s, 25.4, n, 0.75, 1.5))
    for a, b, n, length in walls(BASTION):
        count = max(1, int(length / 4.1)) if n[1] >= -0.9 else 0
        for i in range(count):
            t = (i + 0.5) / count
            made.append(dark(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.5, n, 1.0, 1.35))
    return kit.join(made, "stone-2")


def dark(x, y, z, n, width, height):
    pane = [(-width / 2, 0.06, 0), (-width / 2, 0.06, height * 0.8), (0, 0.06, height), (width / 2, 0.06, height * 0.8), (width / 2, 0.06, 0)]
    item = kit.from_data("pane", pane, [(0, 1, 2, 3, 4)], stone(), smooth=False)
    return tinted(kit.transform(item, facing(lay(x, y, z), n)), SHADOW)


def collider():
    """Plain masses for the physics engine."""
    plan = rect(*TOWER, *HALF)
    parts = [
        slab(BASTION, -2.6, DECK + 1.6, DEEP),
        slab(plan, -2.6, TOP, DEEP),
        slab(rect(7.0, -2.3, 2.85, 2.75), -2.6, 2.4, DEEP),
        slab(rect(15.2, -2.3, 5.5, 1.05), 2.0, 2.33, DEEP),
    ]
    return kit.join(parts, "collider")


def build(name, out, preview=None):
    kit.reset()
    parts = bastion() + terrace() + tower() + entrance()
    sculpt = kit.join(parts, "stone")
    # Weathering: rain streaks under ledges, damp and algae towards the tide line.
    tint = sculpt.data.color_attributes["tint"]
    for index, value in enumerate(tint.data):
        p = sculpt.data.vertices[index].co
        streak = noise.noise(Vector((p.x * 1.7, p.y * 1.7, p.z * 0.16))) * 0.5 + 0.5
        patch = noise.noise(p * 0.35) * 0.5 + 0.5
        shade = 0.84 + 0.16 * streak + 0.1 * patch
        damp = max(0.0, min(1.0, (2.2 - p.z) / 2.6))
        r, g, b, _ = value.color
        value.color = (r * shade * (1 - 0.5 * damp), g * shade * (1 - 0.42 * damp), b * shade * (1 - 0.5 * damp), 1)
    kit.bake_ao([sculpt], 1.6, 48, 0.55, -2.6, 0.9)
    solid = collider()
    plain = distant()
    sculpt.hide_render = True
    kit.bake_ao([plain], 1.6, 48, 0.55, -2.6, 0.9)
    sculpt.hide_render = False
    levels = [simplify(sculpt, "stone-1", 18000, 0.55, spare=footbridge), plain]
    check([sculpt, *levels])
    kit.export(f"{out}/{name}.glb", [sculpt, *levels, solid])
    if not preview:
        return
    for item in (solid, *levels):
        item.hide_render = True
    mat = bpy.data.materials["stone"]
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "ao"
    links.new(colour.outputs[0], nodes.get("Principled BSDF").inputs["Base Color"])
    kit.box("stage", (400, 400, 0.02), (0, 0, -0.4), material("stage", (0.16, 0.24, 0.28), 0.3))
    kit.preview(f"{preview}/{name}.png", (-2, -13, 11), (46, -58, 9), 34, sun=(55, 0, 60), samples=12)
    kit.preview(f"{preview}/{name}-bank.png", (-2, -10, 12), (44, 26, 6), 34, sun=(50, 0, 110), samples=12)
    kit.preview(f"{preview}/{name}-near.png", (-2.8, -6, 15), (12, -30, 13), 36, sun=(55, 0, 40), samples=12)
    for rank, level in enumerate(levels, 1):
        for item in (sculpt, *levels):
            item.hide_render = item is not level
        kit.preview(f"{preview}/{name}-level{rank}.png", (-2, -13, 11), (46, -58, 9), 34, sun=(55, 0, 60), samples=12)


BELEM = {"belem": build}
