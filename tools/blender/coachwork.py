"""Shared car bodywork: a lofted half-section cage, glazing and wheel arches.

A plan lists half sections from the front corner to the rear corner. Each runs
from the sill up the flank, over the belt (5) and roof rail (6) to the
centreline. Nose and tail caps bulge from the end sections."""

import math
from dataclasses import dataclass

import bmesh
import bpy
from mathutils import Vector

import kit
from kit import mix

AXLES = (-1.2, 1.22)
WHEEL_Y, ARCH = 0.32, 0.386


@dataclass
class Plan:
    stations: list
    nose: list
    tail: list
    side: dict
    rear_screen: int  # Past the last station when the tail has no screen.
    roof: tuple
    axles: tuple = AXLES
    wheel_y: float = WHEEL_Y
    arch: float = ARCH
    corner: float = 0.0  # Extra crease down the end sections, for squarer bodies.
    pillar: float = 0.225  # Where the dark centre pillar sits.


COLUMNS = (0.76, 0.40, 0.0)


def cage(plan):
    STATIONS, NOSE, TAIL = plan.stations, plan.nose, plan.tail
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
                window = next((n for n, (i, j) in plan.side.items() if i <= s <= j), None)
                if k == 5 and window:
                    tag = f"{window}{side}"
                elif k >= 6 and s == 3:
                    tag = "screen"
                elif k >= 6 and s == plan.rear_screen:
                    tag = "hatch"
                elif k >= 6 and plan.roof[0] <= s <= plan.roof[1]:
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
    for s, amount in ((3, 0.55), (4, 0.3), (plan.rear_screen, 0.62), (plan.rear_screen + 1, 0.55)):
        if s > last:
            continue
        set_crease(right[s][6:], amount)
        set_crease(left[s][6:], amount)
    if plan.corner:
        for rows in (left, right):
            set_crease(rows[last], plan.corner)
            set_crease([rows[s][6] for s in range(4, last + 1)], plan.corner)
    # Mark each opening with a spare slot so it survives subdivision.
    for tag, faces in tagged.items():
        for f in faces:
            f.material_index = mats[OPENINGS[tag.rstrip("-1")]]
    return bm


def glaze(obj, step=True, pillar_z=0.225):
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
            pillar = side and abs(f.calc_center_median().z - pillar_z) < 0.045
            f.material_index = mats["trim" if pillar else "body"]
        seal = bmesh.ops.inset_region(
            bm, faces=faces, thickness=0.013, use_even_offset=True, use_boundary=True
        )["faces"]
        for f in seal:
            f.material_index = mats["trim"]
        if step:
            lip = bmesh.ops.inset_region(
                bm, faces=faces, thickness=0.002, depth=-0.006, use_even_offset=True, use_boundary=True
            )["faces"]
            for f in lip:
                f.material_index = mats["trim"]
        for f in faces:
            f.material_index = mats["glass"]
    bm.to_mesh(obj.data)
    bm.free()


# Spare paint slots that carry the openings through the subdivision modifier.
OPENINGS = {"front": "glass", "rear": "chrome", "screen": "accent", "hatch": "headlight"}
MATERIALS = ["body", "roof", "trim", "glass", "chrome", "accent", "headlight", "taillight"]


def shell(plan, levels=2, segments=48, arches=True):
    obj = kit.make_object("shell", cage(plan), MATERIALS)
    subdivision = obj.modifiers.new("subdivide", "SUBSURF")
    subdivision.levels = subdivision.render_levels = levels
    kit.apply_modifiers(obj)
    glaze(obj, step=levels > 1, pillar_z=plan.pillar)
    for axle in plan.axles if arches else ():
        for side in (-1, 1):
            bm = bmesh.new()
            bmesh.ops.create_cone(
                bm, cap_ends=True, segments=segments, radius1=plan.arch, radius2=plan.arch, depth=0.6
            )
            for v in bm.verts:
                v.co = Vector((side * (plan.stations[3][3][0] - .05) + v.co.z, plan.wheel_y + v.co.y, axle + v.co.x))
            kit.face_outward(bm)
            cutter = kit.make_object("cutter", bm, ["trim"])
            cut = obj.modifiers.new("arch", "BOOLEAN")
            cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
            cut.material_mode = "TRANSFER"
            kit.apply_modifiers(obj)
            bpy.data.objects.remove(cutter)
    return obj


def projectors(surface):
    """Ways to lay details on the finished skin instead of guessing its depth."""

    def flank(y, z, side, lift=0.0):
        hit, normal, *_ = surface.ray_cast(Vector((side * 3, y, z)), Vector((-side, 0, 0)))
        return hit + normal * lift

    def round_plan(theta, y, centre, lift):
        """Project from outside towards a vertical axis inside the nose or tail."""
        direction = Vector((math.sin(theta), 0, math.copysign(math.cos(theta), centre)))
        origin = Vector((0, y, centre)) + direction * 3
        hit, normal, *_ = surface.ray_cast(origin, -direction)
        return hit + normal * lift

    def down(x, z, lift=0.0):
        hit, normal, *_ = surface.ray_cast(Vector((x, 3, z)), Vector((0, -1, 0)))
        return hit + normal * lift

    return flank, round_plan, down
