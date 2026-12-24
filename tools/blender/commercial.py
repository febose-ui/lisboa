"""Delivery van and city bus shells for traffic.

Authored at the exact chassis size, ground at y = 0. Writes van.json and
bus.json. `cab` parts are furniture that stays visible in an empty vehicle.
Original designs: no manufacturer drawing or operator livery was copied."""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

import coachwork
import kit
from kit import mix, smooth

VAN = coachwork.Plan(
    [
        [(.80, .27, -2.40), (.86, .37, -2.44), (.89, .53, -2.45), (.885, .72, -2.45), (.865, .87, -2.45), (.80, .955, -2.47), (.62, .985, -2.55), (.32, 1.00, -2.59), (0, 1.005, -2.60)],
        [(.87, .25, -2.20), (.945, .35, -2.20), (.975, .53, -2.20), (.98, .74, -2.20), (.96, .93, -2.20), (.905, 1.025, -2.20), (.70, 1.05, -2.22), (.35, 1.075, -2.24), (0, 1.085, -2.25)],
        [(.89, .25, -1.95), (.965, .35, -1.95), (.993, .53, -1.95), (.998, .78, -1.95), (.985, .98, -1.95), (.94, 1.08, -1.95), (.80, 1.105, -2.00), (.40, 1.145, -2.08), (0, 1.16, -2.10)],
        [(.89, .25, -1.62), (.968, .35, -1.62), (.996, .53, -1.62), (1.0, .80, -1.62), (.99, 1.01, -1.62), (.955, 1.105, -1.74), (.875, 1.135, -1.86), (.45, 1.185, -1.98), (0, 1.20, -2.01)],
        [(.89, .25, -1.08), (.968, .35, -1.08), (.996, .53, -1.08), (1.0, .80, -1.08), (.992, 1.02, -1.08), (.966, 1.13, -1.10), (.845, 1.90, -1.27), (.43, 1.965, -1.37), (0, 1.98, -1.40)],
        [(.89, .25, -.48), (.968, .35, -.48), (.996, .53, -.48), (1.0, .80, -.48), (.993, 1.02, -.48), (.970, 1.13, -.48), (.870, 1.955, -.48), (.45, 2.035, -.50), (0, 2.05, -.51)],
        [(.89, .25, .55), (.968, .35, .55), (.996, .53, .55), (1.0, .80, .55), (.993, 1.02, .55), (.972, 1.13, .55), (.874, 1.965, .55), (.45, 2.04, .55), (0, 2.055, .55)],
        [(.89, .25, 1.70), (.968, .35, 1.70), (.996, .53, 1.70), (1.0, .80, 1.70), (.993, 1.02, 1.70), (.972, 1.13, 1.70), (.874, 1.965, 1.70), (.45, 2.04, 1.70), (0, 2.055, 1.70)],
        [(.88, .27, 2.46), (.955, .37, 2.49), (.982, .53, 2.50), (.986, .80, 2.50), (.980, 1.02, 2.50), (.960, 1.13, 2.50), (.862, 1.945, 2.49), (.44, 2.02, 2.50), (0, 2.035, 2.50)],
    ],
    [-2.55, -2.66, -2.68, -2.67, -2.64],
    [2.52, 2.585, 2.59, 2.585, 2.58],
    side={"front": (3, 4)},
    rear_screen=99,
    roof=(4, 7),
    axles=(-1.65, 1.7),
    wheel_y=.36,
    arch=.425,
    corner=.5,
    pillar=99,
)


def projected(surface):
    """Patches, ribbons and boxes laid on a finished skin."""
    flank, round_plan, down = coachwork.projectors(surface)
    parts = []

    def end_on(x, y, end, lift):
        hit, normal, *_ = surface.ray_cast(Vector((x, y, end * 9)), Vector((0, 0, -end)))
        return hit + Vector((0, 0, end * lift))

    def panel(key, x0, x1, y0, y1, end, lift, rows=1, columns=4):
        """Rectangle seen square-on from the front (-1) or back (1)."""
        parts.append(kit.grid("panel", key, rows, columns, lambda u, v: end_on(mix(x0, x1, v), mix(y0, y1, u), end, lift), (0, 0, end)))

    def side_panel(key, z0, z1, y0, y1, side, lift, rows=1, columns=1):
        parts.append(kit.grid("side", key, rows, columns, lambda u, v: flank(mix(y0, y1, u), mix(z0, z1, v), side, lift), (side, 0, 0)))

    def wrap(key, t0, t1, y0, y1, centre, lift, columns=4, rows=1):
        middle = math.radians((t0 + t1) / 2)
        parts.append(kit.grid("wrap", key, rows, columns, lambda u, v: round_plan(math.radians(mix(t0, t1, v)), mix(y0(v), y1(v), u), centre, lift), (math.sin(middle), 0, math.copysign(math.cos(middle), centre))))

    return parts, flank, round_plan, down, end_on, panel, side_panel, wrap


def lips(parts, flank, axles, wheel_y, radius, low, width=.03, lift=.012):
    for side in (-1, 1):
        for axle in axles:
            def lip(u, v, axle=axle, side=side):
                a = math.radians(mix(-12, 192, v))
                r = radius + .002 + width * u
                return flank(max(low, wheel_y + r * math.sin(a)), axle + r * math.cos(a), side, lift)
            parts.append(kit.grid("lip", "trim", 1, 14, lip, (side, 0, 0)))


def plate(parts, end_on, y, end, width=.50, key="accent"):
    z = end_on(0, y, end, .010).z
    parts.append(kit.rounded_box("plate", key, (0, y, z), (width, .105, .016), 0))
    parts.append(kit.grid("marks", "trim", 1, 1, lambda u, v: Vector((width * .36 * (2 * v - 1), y + .022 * (2 * u - 1), z + end * .0095)), (0, 0, end)))


def seat(parts, x, y, z, width=.46, key="occupant", back=.56):
    """Cushion, raked back and headrest, facing forwards."""
    parts.append(kit.rounded_box("seat", key, (x, y, z), (width, .13, .46), .03, 1))
    parts.append(kit.rounded_box("seat", key, (x, y + back / 2, z + .25), (width, back, .11), .03, 1))


def wheel(parts, x, y, z, radius, rake):
    ring = [Vector((x + radius * math.cos(a), y + radius * math.sin(a) * math.cos(rake), z - radius * math.sin(a) * math.sin(rake))) for a in [2 * math.pi * i / 14 for i in range(14)]]
    parts.append(kit.tube("wheel", "trim", ring, .016, 4, closed=True))
    parts.append(kit.tube("spoke", "trim", [ring[0], ring[7]], .014, 3))


def van():
    body = coachwork.shell(VAN, levels=1, segments=22)
    skin = coachwork.shell(VAN, levels=1, arches=False)
    surface = kit.bvh(skin)
    bpy.data.objects.remove(skin)
    kit.shade(body, 32)
    parts, flank, round_plan, down, end_on, panel, side_panel, wrap = projected(surface)
    parts.append(body)
    flat = lambda y: (lambda v: y)
    lips(parts, flank, VAN.axles, VAN.wheel_y, VAN.arch, .28)
    for side in (-1, 1):
        # Door shuts, the sliding door and its rail, and a rubbing strip.
        for z, y0, y1 in ((-1.86, .74, 1.04), (-.40, .30, 1.80), (.78, .30, 1.80)):
            side_panel("trim", z - .006, z + .006, y0, y1, side, .011, rows=6)
        side_panel("trim", -.30, 2.30, 1.245, 1.272, side, .010, columns=5)
        side_panel("accent", -1.15, 1.20, .665, .785, side, .008, columns=5)
        side_panel("accent", 2.18, 2.42, .665, .785, side, .008)
        side_panel("trim", -1.18, 1.22, .50, .585, side, .012, columns=5)
        for z in (-.60, -.25):
            parts.append(kit.rounded_box("handle", "trim", flank(1.0, z, side, .012), (.026, .034, .17), 0))
        # Tall mirrors on two arms.
        parts.append(kit.rounded_box("mirror", "trim", (side * 1.115, 1.36, -1.50), (.15, .31, .10), .03, 1))
        parts.append(kit.grid("mirror", "chrome", 1, 1, lambda u, v, side=side: Vector((side * (1.055 + .12 * v), 1.235 + .25 * u, -1.447)), (0, 0, 1)))
        for y in (1.27, 1.45):
            parts.append(kit.tube("arm", "trim", [(side * .93, y - .02, -1.42), (side * 1.07, y, -1.50)], .014, 4))
        # Lamps wrap the nose; the rear clusters climb the corner posts.
        a, b = side * 15.5, side * 28
        wrap("trim", a, b, flat(.70), lambda v: .865 + .03 * v, -.9, .010)
        wrap("headlight", mix(a, b, .08), mix(a, b, .76), flat(.715), lambda v: .85 + .025 * v, -.9, .016, 3)
        wrap("chrome", mix(a, b, .81), mix(a, b, .95), flat(.72), flat(.872), -.9, .016, 1)
        x = side * .90
        panel("trim", x - side * .075, x + side * .035, .78, 1.42, 1, .008, 3, 1)
        panel("taillight", x - side * .062, x + side * .024, 1.10, 1.40, 1, .016, 1, 1)
        panel("accent", x - side * .062, x + side * .024, .97, 1.08, 1, .016, 1, 1)
        panel("chrome", x - side * .062, x + side * .024, .80, .95, 1, .016, 1, 1)
        # Rear door glass in rubber, with hinges.
        panel("trim", side * .07, side * .77, 1.22, 1.80, 1, .006, 2, 2)
        panel("glass", side * .10, side * .74, 1.25, 1.77, 1, .012, 2, 2)
        for y in (.72, 1.12, 1.84):
            parts.append(kit.rounded_box("hinge", "trim", end_on(side * .795, y, 1, .010), (.045, .085, .03), 0))
    panel("trim", -.006, .006, .56, 1.88, 1, .014, 6, 1)
    panel("trim", .05, .24, .985, 1.03, 1, .022, 1, 1)
    panel("trim", -.84, .84, .38, .555, 1, .022, 3, 8)
    panel("trim", -.30, .30, .69, .88, -1, .010, 1, 4)
    for y in (.735, .785, .835):
        panel("chrome", -.27, .27, y - .007, y + .007, -1, .016, 1, 4)
    wrap("trim", -24, 24, flat(.385), flat(.545), -.9, .020, 10, 3)
    wrap("trim", -13, 13, flat(.575), flat(.65), -.9, .011, 4)
    plate(parts, end_on, .60, -1, key="roof")
    plate(parts, end_on, .63, 1, key="roof")
    panel("taillight", -.15, .15, 1.865, 1.90, 1, .012, 1, 2)
    for z in (-.1, .45, 1.0, 1.55, 2.1):  # Pressed roof ribs.
        parts.append(kit.grid("rib", "roof", 1, 6, lambda u, v, z=z: down(mix(-.70, .70, v), z + (u - .5) * .10, .010), (0, 1, 0)))
    # Cab: bulkhead, dash, three seats and the wheel. Seen through the glass.
    parts.append(kit.grid("bulkhead", "trim", 1, 1, lambda u, v: Vector((mix(-.86, .86, v), mix(.55, 1.93, u), -.36)), (0, 0, -1)))
    parts.append(kit.rounded_box("dash", "trim", (0, 1.04, -1.70), (1.74, .22, .46), .05, 1))
    parts.append(kit.grid("floor", "occupant", 1, 1, lambda u, v: Vector((mix(-.88, .88, v), .55, mix(-1.7, -.36, u))), (0, 1, 0)))
    for x in (-.48, .10, .50):
        seat(parts, x, .84, -.78, .40 if x > 0 else .48)
    wheel(parts, -.48, 1.17, -1.33, .19, .62)
    return parts


# ---- bus ------------------------------------------------------------------------
BUS_X, BUS_Z = 1.25, 6.0
BUS_AXLES, BUS_WHEEL_Y, BUS_ARCH = (-3.8, 2.4, 3.6), .45, .535
SKIRT, SILL, HEAD, ROOF = .34, 1.17, 2.44, 3.05
PILLARS = [-5.62, -4.36, -3.02, -1.70, -.38, .94, 2.26, 3.58, 4.90, 5.66]


def bus_plan(y):
    """Rounded plan at a height: list of (x, z, tag) from the nose clockwise."""
    dome = smooth(y, 2.74, ROOF)
    tuck = .035 * (1 - smooth(y, SKIRT, .62)) + .012 * smooth(y, SILL, HEAD)
    half = BUS_X - tuck - .20 * dome ** 2.2
    nose = -BUS_Z - .045 + .10 * smooth(y, 1.2, 2.9) + .05 * (1 - smooth(y, SKIRT, .7)) + .22 * dome ** 2.2
    tail = BUS_Z + .035 - .05 * smooth(y, 1.2, 2.9) - .16 * dome ** 2.2
    r = .30
    points = []
    # Front, bowed slightly forward at the centre.
    for x in (0, .32, .64, half - r):
        points.append((x, nose + .055 * (x / BUS_X) ** 2, "front"))
    edge = points[-1][1]
    for i in range(1, 4):
        a = math.pi / 2 * i / 3
        points.append((half - r + r * math.sin(a), edge + r * (1 - math.cos(a)), "corner" if i < 3 else "side"))
    for z in PILLARS[1:-1]:
        points.append((half, z, "side"))
    for i in range(0, 4):
        a = math.pi / 2 * i / 3
        points.append((half - r + r * math.cos(a), tail - r + r * math.sin(a), "tail" if i == 3 else "post"))
    points.append((.45, tail + .01, "tail"))
    points.append((0, tail + .012, "tail"))
    mirrored = [(-x, z, tag) for x, z, tag in reversed(points[1:-1])]
    return points + mirrored


def bus_shell():
    heights = [SKIRT, .42, .62, .90, SILL, 1.80, HEAD, 2.58, 2.80, 2.93, 3.01, ROOF]
    rings = [bus_plan(y) for y in heights]
    n = len(rings[0])
    vertices = [Vector((x, y, z)) for y, ring in zip(heights, rings) for x, z, _ in ring]
    faces, keys = [], []
    for i in range(len(heights) - 1):
        low, high = heights[i], heights[i + 1]
        for k in range(n):
            j = (k + 1) % n
            faces.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
            tags = {rings[i][k][2], rings[i][j][2]}
            glazed = low >= SILL and high <= HEAD
            if glazed and "post" not in tags:
                keys.append("glass")
            elif "front" in tags and HEAD <= low < 2.80:
                keys.append("trim")  # Destination box, flush with the screen.
            elif glazed:
                keys.append("trim")
            elif high <= .42:
                keys.append("trim")
            else:
                keys.append("roof" if low >= 2.93 else "body")
    top = (len(heights) - 1) * n
    faces.append(tuple(range(top, top + n)))
    keys.append("roof")
    faces.append(tuple(reversed(range(n))))
    keys.append("trim")
    obj = kit.make_object("bus", (vertices, faces), coachwork.MATERIALS)
    for polygon, key in zip(obj.data.polygons, keys):
        polygon.material_index = coachwork.MATERIALS.index(key)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    kit.face_outward(bm)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def cut_arches(obj):
    for axle in BUS_AXLES:
        for side in (-1, 1):
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=22, radius1=BUS_ARCH, radius2=BUS_ARCH, depth=.62)
            for v in bm.verts:
                v.co = Vector((side * (BUS_X - .09) + v.co.z, BUS_WHEEL_Y + v.co.y, axle + v.co.x))
            kit.face_outward(bm)
            cutter = kit.make_object("cutter", bm, ["trim"])
            cut = obj.modifiers.new("arch", "BOOLEAN")
            cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
            cut.material_mode = "TRANSFER"
            kit.apply_modifiers(obj)
            bpy.data.objects.remove(cutter)


def bus():
    body = bus_shell()
    skin = kit.bvh(body)
    cut_arches(body)
    kit.shade(body, 34)
    parts, flank, round_plan, down, end_on, panel, side_panel, wrap = projected(skin)
    parts.append(body)
    lips(parts, flank, BUS_AXLES, BUS_WHEEL_Y, BUS_ARCH, .37, .035, .010)
    doors = ((-5.52, -4.44), (-1.62, -.46))
    for side in (-1, 1):
        # Slim black mullions over continuous glazing, a rail and a livery line.
        for z in PILLARS[1:-1]:
            side_panel("trim", z - .035, z + .035, SILL, HEAD, side, .006)
        side_panel("trim", -5.60, 5.62, SILL - .035, SILL + .012, side, .007, columns=6)
        side_panel("trim", -5.60, 5.62, HEAD - .012, HEAD + .035, side, .007, columns=6)
        side_panel("accent", -4.30 if side > 0 else -5.60, 5.62, 1.00, 1.075, side, .006, columns=6)
        for z0, z1 in zip(PILLARS[2:-3], PILLARS[3:-2]):  # Hopper vents.
            if side < 0 or z1 < -1.7 or z0 > -.4:
                side_panel("trim", z0 + .05, z1 - .05, 2.10, 2.125, side, .008)
        for z in (-3.0, -.9, 1.2):  # Skirt panel shuts.
            side_panel("trim", z - .006, z + .006, .44, .98, side, .005)
        parts.append(kit.rounded_box("marker", "accent", flank(.80, -2.6, side, .008), (.018, .05, .11), 0))
        # Swan-neck mirrors ahead of the screen.
        neck = [(side * 1.02, 2.72, -6.02), (side * 1.20, 2.78, -6.28), (side * 1.31, 2.66, -6.38), (side * 1.32, 2.50, -6.38)]
        parts.append(kit.tube("neck", "trim", kit.spline([tuple(p) for p in neck], 3), .022, 5))
        parts.append(kit.rounded_box("mirror", "trim", (side * 1.32, 2.28, -6.37), (.20, .42, .12), .035, 1))
        parts.append(kit.grid("mirror", "chrome", 1, 1, lambda u, v, side=side: Vector((side * (1.245 + .15 * v), 2.11 + .34 * u, -6.306)), (0, 0, 1)))
        # Round lamps in dark wells, and stacked rear clusters.
        a, b = side * .62, side * 1.02
        panel("trim", a, b, .60, .84, -1, .008, 1, 3)
        for x in (.72, .91):
            centre = end_on(side * x, .72, -1, .012)
            parts.append(kit.lathe("lamp", "headlight", [(.078, 0), (.052, .016), (0, .020)], 12))
            for v in parts[-1].data.vertices:
                v.co = Vector((centre.x + v.co.x, centre.y + v.co.z, centre.z - v.co.y))
            parts[-1].data.flip_normals()
            facing = sum((p.normal.z * p.area for p in parts[-1].data.polygons))
            if facing > 0:
                parts[-1].data.flip_normals()
        panel("accent", side * .64, side * 1.0, .52, .56, -1, .012, 1, 2)
        panel("trim", side * .78, side * .97, .66, 1.42, 1, .008, 2, 1)
        for key, y0, y1 in (("taillight", 1.14, 1.39), ("accent", .92, 1.11), ("chrome", .69, .89)):
            panel(key, side * .80, side * .95, y0, y1, 1, .016, 1, 1)
    # Portugal drives on the right, so passengers board on +X.
    for z0, z1 in doors:
        side_panel("trim", z0, z1, .40, 2.52, 1, .018, 6, 1)
        middle = (z0 + z1) / 2
        for leaf in ((z0 + .05, middle - .02), (middle + .02, z1 - .05)):
            side_panel("glass", *leaf, .50, 2.42, 1, .028, 6, 1)
            side_panel("trim", *leaf, 1.12, 1.19, 1, .034)
        for z in (middle - .06, middle + .06):
            parts.append(kit.tube("grab", "accent", [flank(y, z, 1, .045) for y in (.95, 1.5)], .013, 4))
    # Face: bumper, slim grille, wipers' cowl, sign and plate.
    panel("trim", -1.0, 1.0, .36, .50, -1, .020, 1, 8)
    panel("trim", -.46, .46, .64, .80, -1, .008, 1, 4)
    for y in (.68, .72, .76):
        panel("chrome", -.43, .43, y - .006, y + .006, -1, .013, 1, 4)
    panel("trim", -.02, .02, SILL, HEAD, -1, .008, 2, 1)
    panel("trim", -.98, .98, 1.10, 1.185, -1, .010, 1, 8)
    plate(parts, end_on, .57, -1, .48)
    text = bpy.data.curves.new("sign", "FONT")
    text.body, text.size, text.align_x, text.align_y = "28  BAIXA", .235, "CENTER", "CENTER"
    text.resolution_u = 1
    label = bpy.data.objects.new("sign", text)
    bpy.context.collection.objects.link(label)
    mesh = bpy.data.meshes.new_from_object(label.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(label)
    for v in mesh.vertices:
        v.co = Vector((-v.co.x, 2.625 + v.co.y, end_on(-v.co.x, 2.625 + v.co.y, -1, .012).z))
    mesh.materials.clear()
    mesh.materials.append(kit.material("headlight"))
    sign = bpy.data.objects.new("sign", mesh)
    bpy.context.collection.objects.link(sign)
    parts.append(sign)
    # Tail: engine louvres, bumper, high brake lamp.
    panel("trim", -.72, .72, .60, 1.04, 1, .008, 1, 4)
    for i in range(6):
        parts.append(kit.rounded_box("louvre", "body", (0, .645 + i * .07, end_on(0, .8, 1, .014).z), (1.36, .022, .02), 0))
    panel("trim", -1.0, 1.0, .36, .53, 1, .018, 1, 8)
    panel("taillight", -.20, .20, 2.60, 2.64, 1, .010, 1, 2)
    panel("trim", -.70, -.26, 2.52, 2.72, 1, .008, 1, 2)
    plate(parts, end_on, .57, 1, .48)
    # Roof pods.
    parts.append(kit.rounded_box("pod", "roof", (0, 3.12, -1.3), (1.55, .24, 2.1), .08, 2))
    parts.append(kit.rounded_box("pod", "roof", (0, 3.10, 3.3), (1.35, .20, 1.5), .08, 2))
    # Saloon: lining, floor, seats in pairs, poles and the driver's place.
    inner = BUS_X - .07
    lining = lambda key, x, y0, y1, facing: parts.append(kit.grid("lining", key, 1, 1, lambda u, v: Vector((x, mix(y0, y1, u), mix(-5.75, 5.8, v))), facing))
    for side in (-1, 1):
        lining("trim", side * inner, .60, SILL, (-side, 0, 0))
        lining("roof", side * (inner - .03), HEAD, 2.86, (-side, 0, 0))
    parts.append(kit.grid("floor", "trim", 1, 1, lambda u, v: Vector((mix(-inner, inner, v), .62, mix(-5.75, 5.8, u))), (0, 1, 0)))
    parts.append(kit.grid("ceiling", "roof", 1, 1, lambda u, v: Vector((mix(-inner, inner, v), 2.84, mix(-5.75, 5.8, u))), (0, -1, 0)))
    parts.append(kit.grid("back", "trim", 1, 1, lambda u, v: Vector((mix(-inner, inner, v), mix(.62, SILL, u), 5.72)), (0, 0, -1)))
    for z in (-3.35, -2.45, .35, 1.25, 2.15, 3.05, 3.95, 4.85):
        for side in (-1, 1):
            if side > 0 and -1.9 < z < 0:
                continue
            for x in (.44, .88):
                parts.append(kit.rounded_box("seat", "occupant", (side * x, 1.05, z), (.40, .10, .42), 0))
                parts.append(kit.rounded_box("seat", "occupant", (side * x, 1.42, z + .22), (.40, .66, .08), 0))
    for z in (-4.0, -1.75, -.35, 1.7, 3.5):
        for side in (-1, 1):
            parts.append(kit.tube("pole", "accent", [(side * .22, .62, z), (side * .22, 2.84, z)], .017, 4))
    seat(parts, -.72, 1.10, -4.95, .50, "trim", .74)
    parts.append(kit.rounded_box("dash", "trim", (-.45, 1.12, -5.62), (1.45, .30, .42), .05, 1))
    wheel(parts, -.72, 1.42, -5.36, .24, 1.0)
    return parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    for name, make in (("van", van), ("bus", bus)):
        kit.reset()
        objects = make()
        kit.export(out.replace("commercial.json", f"{name}.json"), objects)
        if shot != "-":
            far = 1 if name == "van" else 2.05
            high = 1.0 if name == "van" else 1.45
            kit.PREVIEW["occupant"] = ((.02, .03, .045), .9, 0)
            kit.PREVIEW["body"] = ((.68, .64, .54), .3, 0) if name == "van" else ((.68, .37, .03), .3, 0)
            kit.PREVIEW["roof"] = kit.PREVIEW["body"]
            kit.PREVIEW["accent"] = ((.28, .05, .03), .5, 0) if name == "van" else ((.85, .78, .60), .5, 0)
            kit.preview(f"{shot}-{name}", objects, [(3.6 * far, 1.7 * high, -5.0 * far), (-3.9 * far, 1.9 * high, 5.0 * far)], (0, high, 0), (1000, 640), 42)
