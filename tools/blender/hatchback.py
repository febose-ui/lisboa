"""The player's private hatchback: one subdivided shell with cut arches.

An original compact. No manufacturer drawing, scan or model was used."""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import mix, smooth

AXLES = (-1.2, 1.22)
WHEEL_Y, ARCH = 0.32, 0.386

# Half sections from the front corner to the rear corner. Each row runs from
# the sill up the flank, over the belt (5) and roof rail (6) to the centreline.
STATIONS = [
    [(.655, .205, -1.60), (.70, .29, -1.64), (.722, .45, -1.65), (.715, .58, -1.65), (.69, .672, -1.65), (.63, .722, -1.69), (.50, .742, -1.755), (.26, .757, -1.80), (0, .762, -1.815)],
    [(.715, .195, -1.42), (.772, .285, -1.44), (.80, .45, -1.45), (.802, .60, -1.45), (.782, .715, -1.45), (.715, .782, -1.45), (.56, .80, -1.45), (.28, .82, -1.46), (0, .827, -1.465)],
    [(.735, .19, -1.12), (.797, .28, -1.12), (.826, .45, -1.12), (.832, .63, -1.12), (.81, .765, -1.12), (.742, .838, -1.12), (.60, .86, -1.12), (.30, .882, -1.13), (0, .889, -1.135)],
    [(.742, .19, -.80), (.802, .28, -.80), (.822, .45, -.80), (.83, .65, -.80), (.812, .80, -.80), (.757, .88, -.80), (.672, .908, -.80), (.35, .94, -.905), (0, .951, -.935)],
    [(.745, .19, -.34), (.804, .28, -.34), (.822, .45, -.34), (.831, .66, -.34), (.815, .825, -.34), (.764, .905, -.34), (.602, 1.388, -.07), (.33, 1.437, -.15), (0, 1.452, -.18)],
    [(.745, .19, .20), (.804, .28, .20), (.822, .45, .20), (.831, .66, .20), (.816, .84, .20), (.766, .925, .20), (.607, 1.432, .27), (.335, 1.485, .25), (0, 1.50, .24)],
    [(.742, .19, .72), (.802, .28, .72), (.824, .45, .72), (.833, .66, .72), (.818, .855, .72), (.762, .948, .74), (.60, 1.418, .72), (.33, 1.473, .74), (0, 1.488, .74)],
    [(.735, .19, 1.20), (.798, .28, 1.20), (.828, .45, 1.20), (.838, .66, 1.20), (.818, .87, 1.20), (.742, .985, 1.25), (.565, 1.352, 1.16), (.31, 1.412, 1.22), (0, 1.43, 1.24)],
    [(.70, .21, 1.56), (.752, .30, 1.585), (.775, .46, 1.60), (.778, .64, 1.60), (.755, .83, 1.595), (.695, .955, 1.585), (.52, .972, 1.655), (.27, .985, 1.69), (0, .99, 1.70)],
]
# Centreline depth of each cap row, sill to shoulder.
NOSE = [-1.78, -1.885, -1.905, -1.90, -1.872]
TAIL = [1.775, 1.875, 1.885, 1.83, 1.785]
COLUMNS = (0.76, 0.40, 0.0)


def cage():
    bm = bmesh.new()
    crease = bm.edges.layers.float.new("crease_edge")
    mats = {name: i for i, name in enumerate(MATERIALS)}
    left, right = [], []
    for station in STATIONS:
        r = [bm.verts.new(p) for p in station]
        left.append([bm.verts.new((-x, y, z)) for x, y, z in station[:-1]] + [r[-1]])
        right.append(r)
    tagged = {}

    def face(verts, key="body", tag=None):
        f = bm.faces.new(verts)
        f.material_index = mats[key]
        if tag:
            tagged.setdefault(tag, []).append(f)
        return f

    last = len(STATIONS) - 1
    for s in range(last):
        for k in range(8):
            for side, rows in ((1, right), (-1, left)):
                a, b, c, d = rows[s][k], rows[s + 1][k], rows[s + 1][k + 1], rows[s][k + 1]
                key, tag = ("trim" if k == 0 else "body"), None
                if k == 5 and 3 <= s <= 4:
                    tag = f"front{side}"
                elif k == 5 and 5 <= s <= 6:
                    tag = f"rear{side}"
                elif k >= 6 and s == 3:
                    tag = "screen"
                elif k >= 6 and s == 7:
                    tag = "hatch"
                elif k >= 6 and 4 <= s <= 6:
                    key = "roof"
                face((a, d, c, b) if side > 0 else (a, b, c, d), key, tag)
    # Nose and tail caps share the corner stations' vertices.
    for end, s, depth in ((-1, 0, NOSE), (1, last, TAIL)):
        rows = []
        for k in range(5):
            corner = STATIONS[s][k]
            across = [right[s][k]]
            for f in (*COLUMNS, *(-c for c in reversed(COLUMNS[:-1]))):
                z = mix(depth[k], corner[2], abs(f) ** 2.6)
                across.append(bm.verts.new((f * corner[0], corner[1], z)))
            across.append(left[s][k])
            rows.append(across)
        rows.append([right[s][5], right[s][6], right[s][7], right[s][8], left[s][7], left[s][6], left[s][5]])
        for k in range(5):
            for c in range(6):
                q = (rows[k][c], rows[k + 1][c], rows[k + 1][c + 1], rows[k][c + 1])
                face(q if end < 0 else tuple(reversed(q)), "trim" if k == 0 else "body")
        if end < 0:
            nose = rows[0]
        else:
            tail = rows[0]
    # Flat floor so the solver sees a closed solid.
    floor = [nose]
    for s in range(1, last):
        x, y, z = STATIONS[s][0]
        inner = [bm.verts.new((f * x, y, z)) for f in (*COLUMNS, *(-c for c in reversed(COLUMNS[:-1])))]
        floor.append([right[s][0], *inner, left[s][0]])
    floor.append(tail)
    for a, b in zip(floor, floor[1:]):
        for c in range(6):
            face((a[c], a[c + 1], b[c + 1], b[c]), "trim")
    # The solver, insets and projected details all rely on outward normals.
    kit.face_outward(bm)

    def set_crease(verts, amount):
        for a, b in zip(verts, verts[1:]):
            edge = bm.edges.get((a, b))
            if edge:
                edge[crease] = max(edge[crease], amount)

    for rows in (left, right):
        # Shoulder press, belt and bonnet shut line.
        set_crease([rows[s][4] for s in range(1, last + 1)], 0.42)
        set_crease([rows[s][5] for s in range(0, last + 1)], 0.5)
        set_crease([rows[s][1] for s in range(0, last + 1)], 0.6)
    for s, amount in ((3, 0.55), (4, 0.3), (7, 0.62), (8, 0.55)):
        set_crease(right[s][6:], amount)
        set_crease(left[s][6:], amount)
    # Mark each opening with a spare slot so it survives subdivision.
    for tag, faces in tagged.items():
        for f in faces:
            f.material_index = mats[OPENINGS[tag.rstrip("-1")]]
    return bm


def glaze(obj):
    """Inset every opening on the fine mesh: painted frame, rubber, then glass."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mats = {name: i for i, name in enumerate(MATERIALS)}
    regions = []
    for tag, slot in OPENINGS.items():
        faces = [f for f in bm.faces if f.material_index == mats[slot]]
        if tag in ("front", "rear"):
            regions += [(tag, [f for f in faces if f.calc_center_median().x * side > 0]) for side in (-1, 1)]
        else:
            regions.append((tag, faces))
    for tag, faces in regions:
        inside = set(faces)
        rim = {e for f in faces for e in f.edges if any(g not in inside for g in e.link_faces)}
        # Ease the four corners before the insets carry their shape inwards.
        moves = {}
        for v in {v for e in rim for v in e.verts}:
            near = [e.other_vert(v).co for e in v.link_edges if e in rim]
            if len(near) == 2 and (near[0] - v.co).angle(near[1] - v.co) < math.radians(140):
                moves[v] = v.co.lerp((near[0] + near[1]) / 2, 0.3)
        for v, co in moves.items():
            v.co = co
        side = tag in ("front", "rear")
        frame = bmesh.ops.inset_region(
            bm, faces=faces, thickness=0.026 if side else 0.032, use_even_offset=True, use_boundary=True
        )["faces"]
        for f in frame:
            pillar = side and abs(f.calc_center_median().z - 0.225) < 0.045
            f.material_index = mats["trim" if pillar else "body"]
        seal = bmesh.ops.inset_region(
            bm, faces=faces, thickness=0.013, use_even_offset=True, use_boundary=True
        )["faces"]
        for f in seal:
            f.material_index = mats["trim"]
        step = bmesh.ops.inset_region(
            bm, faces=faces, thickness=0.002, depth=-0.006, use_even_offset=True, use_boundary=True
        )["faces"]
        for f in step:
            f.material_index = mats["trim"]
        for f in faces:
            f.material_index = mats["glass"]
    bm.to_mesh(obj.data)
    bm.free()


# Spare paint slots that carry the openings through the subdivision modifier.
OPENINGS = {"front": "glass", "rear": "chrome", "screen": "accent", "hatch": "headlight"}
MATERIALS = ["body", "roof", "trim", "glass", "chrome", "accent", "headlight", "taillight"]


def shell():
    obj = kit.make_object("shell", cage(), MATERIALS)
    subdivision = obj.modifiers.new("subdivide", "SUBSURF")
    subdivision.levels = subdivision.render_levels = 2
    kit.apply_modifiers(obj)
    glaze(obj)
    for axle in AXLES:
        for side in (-1, 1):
            bm = bmesh.new()
            bmesh.ops.create_cone(
                bm, cap_ends=True, segments=48, radius1=ARCH, radius2=ARCH, depth=0.6
            )
            for v in bm.verts:
                v.co = Vector((side * 0.78 + v.co.z, WHEEL_Y + v.co.y, axle + v.co.x))
            kit.face_outward(bm)
            cutter = kit.make_object("cutter", bm, ["trim"])
            cut = obj.modifiers.new("arch", "BOOLEAN")
            cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
            cut.material_mode = "TRANSFER"
            kit.apply_modifiers(obj)
            bpy.data.objects.remove(cutter)
    return obj


def build():
    whole = shell()
    painted = whole.data.materials.find("trim")
    surface = kit.bvh(whole)
    parts = [whole]

    def flank(y, z, side, lift=0.0):
        hit, normal, *_ = surface.ray_cast(Vector((side * 3, y, z)), Vector((-side, 0, 0)))
        return hit + normal * lift

    def round_plan(theta, y, centre, lift):
        """Project from outside towards a vertical axis inside the nose or tail."""
        direction = Vector((math.sin(theta), 0, math.copysign(math.cos(theta), centre)))
        origin = Vector((0, y, centre)) + direction * 3
        hit, normal, *_ = surface.ray_cast(origin, -direction)
        return hit + normal * lift

    # ---- flanks -----------------------------------------------------------
    for side in (-1, 1):
        for axle in AXLES:
            lip = []
            for i in range(41):
                a = math.radians(mix(-18, 198, i / 40))
                y, z = WHEEL_Y + ARCH * math.sin(a), axle + ARCH * math.cos(a)
                lip.append(flank(max(y, 0.215), z + math.copysign(0.004, math.cos(a)), side, -0.004))
            parts.append(kit.tube("lip", "trim", lip, 0.0155, 6))
        seams = [
            [(0.262, -.72), (0.45, -.775), (0.66, -.765), (0.80, -.735), (0.878, -.70)],
            [(0.262, .21), (0.45, .225), (0.66, .225), (0.84, .21), (0.918, .205)],
            [(0.262, .73), (0.42, .735), (0.60, .80), (0.72, .925), (0.86, .985), (0.955, .99)],
        ]
        for seam in seams:
            points = [flank(y, z, side, 0.0006) for y, z in kit.spline(seam)]
            parts.append(kit.tube("seam", "trim", points, 0.0034, 4))
        sill = [flank(0.268, mix(-.72, .73, i / 24), side, 0.0006) for i in range(25)]
        parts.append(kit.tube("seam", "trim", sill, 0.003, 4))
        for z in (0.075, 0.60):
            # Pull handle over a shallow dark cup.
            parts.append(kit.grid("cup", "trim", 3, 8, lambda u, v, z=z: flank(
                0.776 + 0.044 * u, z + 0.066 * (2 * v - 1) * (1 - 0.35 * (2 * u - 1) ** 2), side, 0.0015), (side, 0, 0)))
            bar = [flank(0.80, mix(z - .078, z + .078, i / 8), side, 0.004 + 0.018 * math.sin(math.pi * i / 8) ** .5) for i in range(9)]
            parts.append(kit.tube("handle", "body", bar, lambda t: 0.0085 + 0.003 * math.sin(math.pi * t), 8))
        # Mirror: stalk, painted shell and reflector.
        parts.append(kit.tube("stalk", "trim", [(side * .74, .925, -.60), (side * .80, .955, -.60), (side * .85, .985, -.595)], lambda t: 0.024 - .006 * t, 8))
        housing = kit.rounded_box("mirror", "body", (side * .905, 1.012, -.592), (.205, .128, .10), .046, 5)
        for v in housing.data.vertices:  # Sweep the cap back towards its tip.
            v.co.z += .05 * max(0, abs(v.co.x) - .83) / .17 * (1 if v.co.z < -.58 else .2)
        parts.append(housing)
        parts.append(kit.grid("glass", "chrome", 4, 8, lambda u, v: (
            side * (.905 + .088 * (2 * v - 1) * (1 - .3 * (2 * u - 1) ** 4)),
            1.012 + .05 * (2 * u - 1) * (1 - .25 * (2 * v - 1) ** 4), -.525 + .008 * side * (2 * v - 1)), (0, 0, 1)))
        # Fuel flap on the right rear wing only.
        if side > 0:
            loop = []
            for i in range(24):
                a = 2 * math.pi * i / 24
                r = 0.062 / max(abs(math.cos(a)), abs(math.sin(a))) ** 0.55
                loop.append(flank(0.79 + r * math.sin(a), 1.36 + r * math.cos(a), side, 0.0006))
            parts.append(kit.tube("flap", "trim", loop, 0.0028, 4, closed=True))

    # ---- nose and tail ------------------------------------------------------
    def patch(key, t0, t1, bottom, top, centre, lift, rows=4, columns=14, name="patch"):
        """A panel laid on the shell between two plan angles. Edges are curves."""
        middle = math.radians((t0 + t1) / 2)
        outward = (math.sin(middle), 0, math.copysign(math.cos(middle), centre))
        return parts.append(kit.grid(name, key, rows, columns, lambda u, v: round_plan(
            math.radians(mix(t0, t1, v)), mix(bottom(v), top(v), u), centre, lift), outward))

    flat = lambda y: (lambda v: y)
    for side in (-1, 1):
        lo = lambda v: .578 + .052 * v ** 1.5
        hi = lambda v: .642 + .047 * math.sin(v * math.pi * .62)
        a, b = side * 20.5, side * 50
        patch("trim", a, b, lambda v: lo(v) - .008, lambda v: hi(v) + .008, -.9, .0025, 5, 18)
        patch("chrome", mix(a, b, .05), mix(a, b, .93), lambda v: lo(v) + .006, lambda v: hi(v) - .006, -.9, .005, 4, 16)
        # Daytime strip along the lower edge, then two projector units.
        patch("headlight", mix(a, b, .04), mix(a, b, .95), lambda v: lo(v) + .003, lambda v: lo(v) + .017, -.9, .009, 2, 18)
        for t, r in ((.30, .027), (.60, .025)):
            centre = round_plan(math.radians(mix(a, b, t)), mix(lo(t), hi(t), .60), -.9, .004)
            parts.append(kit.ellipsoid("projector", "trim", centre, (r + .006, r + .006, .012), 18, 8))
            parts.append(kit.ellipsoid("projector", "headlight", centre + Vector((side * .001, 0, -.006)), (r, r, .013), 18, 8))
        # Rear cluster: wraps from the tailgate to the wing.
        lo2 = lambda v: .735 - .012 * v
        hi2 = lambda v: .825 + .035 * v
        a, b = side * 25, side * 50
        patch("trim", a, b, lambda v: lo2(v) - .009, lambda v: hi2(v) + .009, .9, .0025, 5, 16)
        patch("taillight", mix(a, b, .04), mix(a, b, .95), lambda v: mix(lo2(v), hi2(v), .36), lambda v: hi2(v) - .002, .9, .008, 6, 16)
        patch("chrome", mix(a, b, .05), mix(a, b, .40), lambda v: lo2(v) + .002, lambda v: mix(lo2(v), hi2(v), .28), .9, .007, 2, 8)
        patch("accent", mix(a, b, .45), mix(a, b, .94), lambda v: lo2(v) + .002, lambda v: mix(lo2(v), hi2(v), .28), .9, .007, 2, 8)
        # Low reflectors and front fogs.
        patch("taillight", side * 27, side * 39, flat(.372), flat(.394), .9, .004, 2, 8)
        patch("trim", side * 28, side * 41, flat(.335), flat(.425), -.9, .003, 3, 8)
        fog = round_plan(math.radians(side * 34), .38, -.9, .004)
        parts.append(kit.ellipsoid("fog", "headlight", fog, (.027, .027, .010), 14, 6))
    # Grille with bright blades between the lamps, and a wide lower intake.
    patch("trim", -19.5, 19.5, flat(.588), flat(.668), -.9, .003, 3, 20)
    for y in (.606, .628, .650):
        parts.append(kit.tube("blade", "chrome", [round_plan(math.radians(mix(-18.6, 18.6, i / 20)), y, -.9, .006) for i in range(21)], .0038, 5))
    patch("trim", -25, 25, flat(.30), flat(.418), -.9, .003, 4, 22)
    for y in (.325, .35, .375, .40):
        parts.append(kit.tube("mesh", "trim", [round_plan(math.radians(mix(-24, 24, i / 20)), y, -.9, .008) for i in range(21)], .005, 5))
    # Tailgate shut line, badge bar, number plates.
    gate = [(25, .92), (24.6, .84), (24.2, .70), (23, .545), (12, .52), (0, .515)]
    line = [(t, y) for t, y in gate] + [(-t, y) for t, y in reversed(gate[:-1])]
    points = []
    for (t0, y0), (t1, y1) in zip(line, line[1:]):
        points += [round_plan(math.radians(mix(t0, t1, i / 5)), mix(y0, y1, i / 5), .9, .0006) for i in range(5)]
    parts.append(kit.tube("gate", "trim", points, .0036, 4))
    parts.append(kit.tube("bar", "chrome", [round_plan(math.radians(mix(-22, 22, i / 20)), .722, .9, .006) for i in range(21)], .0062, 6))
    patch("trim", -30, 30, flat(.292), flat(.352), .9, .003, 3, 20)
    for end, y in ((-1, .487), (1, .615)):
        z = round_plan(0, y, end * .9, 0).z + end * .012
        parts.append(kit.rounded_box("plate", "trim", (0, y, z - end * .003), (.50, .118, .014), .004, 1))
        parts.append(kit.rounded_box("plate", "accent", (0, y, z + end * .003), (.478, .098, .012), .003, 1))
        text = bpy.data.curves.new("plate", "FONT")
        text.body, text.size, text.align_x, text.align_y = "LX 28 TJ", .092, "CENTER", "CENTER"
        text.resolution_u = 2
        label = bpy.data.objects.new("plate", text)
        bpy.context.collection.objects.link(label)
        mesh = bpy.data.meshes.new_from_object(label.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(label)
        for v in mesh.vertices:
            v.co = Vector((end * v.co.x, y + v.co.y, z + end * .0098))
        mesh.materials.clear()
        mesh.materials.append(kit.material("trim"))
        obj = bpy.data.objects.new("plate-text", mesh)
        bpy.context.collection.objects.link(obj)
        parts.append(obj)
    # Exhaust.
    parts.append(kit.lathe("exhaust", "chrome", [(.030, 0), (.034, .004), (.034, .09)], 16))
    for v in parts[-1].data.vertices:
        v.co = Vector((-.44 + v.co.x, .205 + v.co.z, 1.80 - v.co.y))

    # ---- glasshouse ---------------------------------------------------------
    def down(x, z, lift=0.0):
        hit, normal, *_ = surface.ray_cast(Vector((x, 3, z)), Vector((0, -1, 0)))
        return hit + normal * lift

    for x in (-.50, .06):  # Parked wipers at the scuttle.
        arm = [down(x + .52 * t, -.835 - .035 * math.sin(math.pi * t) + .03 * t, .012) for t in [i / 10 for i in range(11)]]
        parts.append(kit.tube("wiper", "trim", arm, .0055, 5))
    for i in range(1, 7):  # Heated rear screen.
        z = mix(1.30, 1.58, i / 7)
        parts.append(kit.tube("heater", "trim", [down(mix(-.40, .40, j / 12), z, .0008) for j in range(13)], .0013, 3))
    parts.append(kit.tube("wiper", "trim", [down(.02 + .30 * t, 1.625 - .012 * t, .013) for t in [i / 8 for i in range(9)]], .0065, 5))
    parts.append(kit.ellipsoid("wiper", "trim", down(.02, 1.628, .01), (.022, .014, .022), 10, 6))
    # Roof spoiler and high brake lamp, grown from the trailing edge.
    parts.append(kit.grid("spoiler", "roof", 6, 24, lambda u, v: down((2 * v - 1) * .53, 1.185 + .02 * (1 - (2 * v - 1) ** 2), 0) + Vector((0, .006 + .004 * math.sin(math.pi * u), .105 * u - .02)), (0, 1, 0)))
    under = kit.grid("spoiler", "trim", 2, 24, lambda u, v: down((2 * v - 1) * .53, 1.185 + .02 * (1 - (2 * v - 1) ** 2), 0) + Vector((0, .006 - .022 * u, .085 - .05 * u)), (0, -1, 0))
    parts.append(under)
    parts.append(kit.grid("stop", "taillight", 2, 10, lambda u, v: down((2 * v - 1) * .16, 1.205, 0) + Vector((0, -.012 + .014 * u, .082 + .003 * u)), (0, 0, 1)))
    parts.append(kit.tube("aerial", "trim", [down(0, 1.02, -.004) + Vector((0, .013 * i, .024 * i)) for i in range(8)], lambda t: .006 - .0035 * t, 6))
    # Bonnet shut lines.
    for side in (-1, 1):
        parts.append(kit.tube("bonnet", "trim", [down(side * mix(.60, .676, t), mix(-1.69, -.85, t), -.0012) for t in [i / 20 for i in range(21)]], .0032, 4))

    # Scuttle tray between the dashboard and the foot of the windscreen.
    parts.append(kit.grid("scuttle", "trim", 4, 20, lambda u, v: (
        (2 * v - 1) * mix(.70, .72, u),
        mix(.948 - .052 * (2 * v - 1) ** 2, .868, u) - .012,
        mix(-.925 + .125 * (2 * v - 1) ** 2, -.46, u)), (0, 1, 0)))

    # ---- cabin lining ---------------------------------------------------------
    # The shell is a single surface, so give pillars and roof an inner face.
    bm = bmesh.new()
    bm.from_mesh(whole.data)
    names = [m.name for m in whole.data.materials]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] in ("glass",) or f.calc_center_median().y < .90 or not -.92 < f.calc_center_median().z < 1.62], context="FACES")
    bm.normal_update()
    normals = {v: v.normal.copy() for v in bm.verts}
    for v in bm.verts:
        v.co -= normals[v] * .017
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = 0
    parts.append(kit.shade(kit.make_object("lining", bm, ["trim"])))

    # Drop the solver's floor beneath the furnished cabin, keep a flat underside.
    kit.shade(whole, 32)
    weighted = whole.modifiers.new("normals", "WEIGHTED_NORMAL")
    weighted.keep_sharp, weighted.weight = True, 60
    kit.apply_modifiers(whole)
    return parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    objects = build()
    kit.export(out, objects)
    if shot != "-":
        kit.preview(shot, objects, [(3.4, 1.5, 4.3), (-3.6, 1.35, -4.2), (5.6, 1.1, 0)], (0, .68, 0))
