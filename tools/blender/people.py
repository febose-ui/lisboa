"""LISBOA people: the player and four walk-on pedestrians.

Every garment is sculpted from overlapping limbs that are fused into one
surface. Vertices carry two bone influences (`_b0`, `_b1`, `_w`) for the joints
in src/player/rig.ts. Arms are modelled `BIND` radians away from the body.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

import kit
from kit import ball, limb, material, srgb

# Joint order shared with the game.
HIPS, TORSO, HEAD, ARM_L, ARM_R, FORE_L, FORE_R, LEG_L, LEG_R, SHIN_L, SHIN_R, FOOT_L, FOOT_R = range(13)
# Detail of the figures being built; the distant crowd uses less.
FINE = {"scale": 1.0, "eyes": True, "lids": True}
SHOULDER = Vector((0.2, 0, 1.48))
BIND = 0.34


def blend(parts, name, mat, voxel=0.012, smooth=4, target=None, displace=None):
    return kit.blend(parts, name, mat, voxel, smooth, target and max(40, int(target * FINE["scale"])), displace)


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def arm_matrix(side, angle=BIND):
    """Places a hanging right-hand limb at the shoulder, swung away from the body."""
    pivot = Matrix.Translation((side * SHOULDER.x, SHOULDER.y, SHOULDER.z))
    return pivot @ Matrix.Rotation(-side * angle, 4, "Y") @ Matrix.Translation(-Vector((side * SHOULDER.x, 0, SHOULDER.z)))


def posed(items, side):
    for item in items:
        kit.transform(item, arm_matrix(side))
    return items


def arm_local(point):
    side = 1 if point.x >= 0 else -1
    local = arm_matrix(side).inverted() @ Vector(point)
    return side, SHOULDER.z - local.z, side * local.x - SHOULDER.x


def weigh(item, rule):
    mesh = item.data
    layers = [mesh.attributes.new(n, "FLOAT", "POINT") for n in ("_b0", "_b1", "_w")]
    for i, vertex in enumerate(mesh.vertices):
        for layer, value in zip(layers, rule(vertex.co)):
            layer.data[i].value = float(value)


def top_weights(p):
    side, down, out = arm_local(p)
    arm = smoothstep(-0.05, 0.075, down) * smoothstep(-0.085, -0.045, out)
    upper, lower = (ARM_L, FORE_L) if side > 0 else (ARM_R, FORE_R)
    if arm > 0.995:
        fore = smoothstep(0.25, 0.33, down)
        return upper, lower, 1 - fore
    if arm > 0.004:
        return TORSO, upper, 1 - arm
    return HIPS, TORSO, 1 - smoothstep(0.93, 1.05, p.z)


def leg_weights(p):
    side = p.x >= 0
    thigh, shin = (LEG_L, SHIN_L) if side else (LEG_R, SHIN_R)
    if p.z > 0.56:
        leg = smoothstep(0.96, 0.8, p.z) * smoothstep(-0.005, 0.05, abs(p.x))
        return HIPS, thigh, 1 - leg
    return thigh, shin, 1 - smoothstep(0.53, 0.43, p.z)


def skirt_weights(p):
    share = 0.62 * smoothstep(0.92, 0.6, p.z) * smoothstep(0.0, 0.07, abs(p.x))
    return HIPS, LEG_L if p.x >= 0 else LEG_R, 1 - share


def foot_weights(p):
    side = p.x >= 0
    return (SHIN_L if side else SHIN_R), (FOOT_L if side else FOOT_R), smoothstep(0.085, 0.13, p.z)


def head_weights(p):
    return TORSO, HEAD, 1 - smoothstep(1.52, 1.64, p.z)


def only(bone):
    return lambda p: (bone, bone, 1)


def fold(p, scale=(9, 9, 26), amount=0.004, seed=0.0):
    return amount * noise.noise(Vector((p.x * scale[0] + seed, p.y * scale[1], p.z * scale[2])))


def both(make):
    return [part for side in (-1, 1) for part in make(side)]


# --- garments ------------------------------------------------------------------


def torso_limb(c, grow=0.0, low=0.93):
    w, h, b = c.get("waist", 1), c.get("hip", 1), c.get("chest", 1)
    g = grow
    return limb(
        [(0, -0.006, low), (0, -0.003, 1.02), (0, 0.004, 1.14), (0, 0.008, 1.29), (0, 0.002, 1.4), (0, -0.01, 1.47), (0, -0.016, 1.535)],
        [(0.176 * h + g, 0.132 * h + g), (0.167 * (w + h) / 2 + g, 0.122 * w + g), (0.158 * w + g, 0.114 * w + g), (0.172 * b + g, 0.124 * b + g), (0.166 * b + g, 0.11 * b + g), (0.118 + g, 0.084 + g), (0.068 + g, 0.066 + g)],
        6, 24, False,
    )


def sleeves(c, long, grow=0.0):
    g = grow + 0.0
    end = 0.522 if long else 0.215

    def one(side):
        x = side * SHOULDER.x
        z = SHOULDER.z
        if long:
            path = [(x * 0.66, -0.004, z - 0.05), (x * 0.93, -0.002, z - 0.072), (x * 1.0, -0.004, z - 0.18), (x * 1.01, -0.012, z - 0.29), (x * 1.01, 0.004, z - 0.395), (x * 1.01, 0.016, z - end)]
            radii = [0.05 + g, (0.055 + g, 0.061 + g), (0.047 + g, 0.054 + g), (0.039 + g, 0.043 + g), (0.041 + g, 0.045 + g), 0.031 + g]
        else:
            path = [(x * 0.6, -0.004, z - 0.055), (x * 0.93, -0.002, z - 0.072), (x * 1.0, -0.002, z - 0.15), (x * 1.01, -0.004, z - end)]
            radii = [0.044 + g, 0.053 + g, 0.052 + g, 0.055 + g]
        return posed([limb(path, radii, 5, 16, long)], side)

    return both(one)


def top(c, mat, tris):
    parts = [torso_limb(c, c.get("loose", 0.006), c.get("hem", 0.93)), *sleeves(c, c["long"], c.get("loose", 0.006))]
    s = c.get("shoulder", 1)
    for side in (-1, 1):
        # Trapezius: one slope from the neck to the point of the shoulder.
        parts.append(limb([(side * 0.02, -0.022, 1.535), (side * 0.09 * s, -0.014, 1.484), (side * 0.165 * s, -0.004, 1.43)], [0.042, 0.046, 0.048], 5, 12))
        parts.append(ball((side * 0.085, -0.05, 1.41), (0.09, 0.07, 0.09)))
    if c.get("bust"):
        for side in (-1, 1):
            parts.append(ball((side * 0.072, 0.085, 1.31), (0.068, 0.062, 0.066)))
    if c.get("belly"):
        parts.append(ball((0, 0.06, 1.1), (0.15, 0.115, 0.15)))
    if c.get("hood"):
        ring = [(0.072, 0.07, 1.478), (0.1, -0.012, 1.522), (0.076, -0.09, 1.535), (0, -0.118, 1.525), (-0.076, -0.09, 1.535), (-0.1, -0.012, 1.522), (-0.072, 0.07, 1.478)]
        parts.append(limb(ring, [0.018, 0.028, 0.034, 0.042, 0.034, 0.028, 0.018], 5, 12))
        parts.append(ball((0, -0.122, 1.44), (0.1, 0.046, 0.095)))
    if c.get("pocket"):
        parts.append(ball((0, 0.108, 1.055), (0.115, 0.034, 0.062)))

    def creases(p):
        side, down, out = arm_local(p)
        on_arm = smoothstep(-0.08, -0.03, out) * smoothstep(0.05, 0.12, down)
        elbow = math.exp(-(((down - 0.29) / 0.06) ** 2)) + 0.75 * math.exp(-(((down - 0.47) / 0.04) ** 2))
        waist = math.exp(-(((p.z - 1.02) / 0.09) ** 2)) * (1 - on_arm)
        pit = math.exp(-((p - Vector((side * 0.155, 0, 1.36))).length / 0.09) ** 2)
        return fold(p, (10, 10, 34), 0.003 + 0.011 * elbow * on_arm + 0.006 * waist + 0.005 * pit)

    item = blend(parts, "top", mat, 0.0105, 3, tris, creases)
    weigh(item, top_weights)
    return item


def band(name, item, low, high, mat, grow, rule, tris, sides=36, centre=(0, 0)):
    """A ribbed band that hugs a garment between two heights."""
    tree = BVHTree.FromObject(item, bpy.context.evaluated_depsgraph_get())
    verts, faces = [], []
    levels = [(low, 0.0), (low + 0.002, grow), (high - 0.004, grow), (high, 0.0)]
    reach = []
    for i in range(sides):
        a = 2 * math.pi * i / sides
        d = Vector((math.cos(a), math.sin(a), 0))
        widest = 0
        for step in range(5):
            origin = Vector((*centre, high - 0.012 + step * 0.006))
            hit, *_ = tree.ray_cast(origin, d)
            widest = max(widest, (hit - origin).length if hit else 0)
        reach.append(widest)
    reach = [max(reach[i], (reach[i - 1] + reach[(i + 1) % sides]) / 2) for i in range(sides)]
    for z, g in levels:
        for i in range(sides):
            a = 2 * math.pi * i / sides
            verts.append((centre[0] + math.cos(a) * (reach[i] + g), centre[1] + math.sin(a) * (reach[i] + g), z))
    for row in range(len(levels) - 1):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((row * sides + i, row * sides + j, (row + 1) * sides + j, (row + 1) * sides + i))
    made = kit.from_data(name, verts, faces, mat)
    kit.smooth_by_angle(made, 50)
    weigh(made, rule)
    return made


def cuffs(mat, z0=0.492, z1=0.548, radius=0.043):
    items = []
    for side in (-1, 1):
        x = side * SHOULDER.x * 1.01
        path = [(x, 0.0165, SHOULDER.z - z0), (x, 0.0165, SHOULDER.z - z0 - 0.004), (x, 0.018, SHOULDER.z - z1 + 0.004), (x, 0.018, SHOULDER.z - z1)]
        item = kit.tube("cuff", path, [radius * 0.9, radius * 1.03, radius * 0.95, radius * 0.78], mat, 24)
        kit.smooth_by_angle(item, 50)
        posed([item], side)
        weigh(item, only(FORE_L if side > 0 else FORE_R))
        items.append(item)
    return items


def bottoms(c, mat, tris):
    h = c.get("hip", 1)
    short = c.get("shorts")
    parts = [limb([(0, 0, 0.99), (0, -0.004, 0.93), (0, -0.008, 0.85)], [(0.142 * h, 0.098 * h), (0.155 * h, 0.108 * h), (0.16 * h, 0.115 * h)], 5, 22)]
    for side in (-1, 1):
        parts.append(ball((side * 0.074, -0.05, 0.862), (0.08, 0.07, 0.075)))
        x = side
        if short:
            path = [(x * 0.092, 0, 0.9), (x * 0.102, 0.004, 0.7), (x * 0.104, 0.006, 0.52)]
            radii = [(0.092, 0.102), (0.088, 0.096), (0.082, 0.09)]
        else:
            path = [(x * 0.09, 0, 0.9), (x * 0.1, 0.006, 0.7), (x * 0.1, 0.01, 0.48), (x * 0.102, -0.008, 0.29), (x * 0.102, -0.008, 0.095)]
            radii = [(0.09, 0.1), (0.081, 0.09), (0.062, 0.068), (0.06, 0.064), (0.056, 0.062)]
            if c.get("slim"):
                radii = [(0.088, 0.1), (0.074, 0.084), (0.055, 0.06), (0.05, 0.056), (0.042, 0.047)]
        parts.append(limb(path, radii, 6, 16, False))

    def creases(p):
        knee = math.exp(-(((p.z - 0.47) / 0.08) ** 2))
        ankle = math.exp(-(((p.z - 0.13) / 0.06) ** 2))
        hip = math.exp(-(((p.z - 0.84) / 0.06) ** 2))
        return fold(p, (11, 11, 30), 0.0025 + 0.006 * knee + 0.009 * ankle * (0 if short else 1) + 0.003 * hip, 7.0) * smoothstep(0.93, 0.87, p.z)

    item = blend(parts, "bottoms", mat, 0.0105, 3, tris, creases)
    weigh(item, leg_weights)
    return item


def skirt(mat, tris, length=0.52):
    sides, rows = 40, 12
    verts, faces = [], []
    for row in range(rows + 1):
        t = row / rows
        z = 1.0 + (length - 1.0) * t
        flare = 0.146 + 0.093 * t**0.8 + 0.026 * math.sin(min(1, t * 3) * math.pi / 2)
        for i in range(sides):
            a = 2 * math.pi * i / sides
            pleat = 1 + 0.055 * t * math.sin(a * 10) + 0.02 * t * math.sin(a * 3 + 1)
            verts.append((flare * pleat * math.cos(a), flare * 0.76 * pleat * math.sin(a) - 0.004, z))
    for row in range(rows):
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((row * sides + i, (row + 1) * sides + i, (row + 1) * sides + j, row * sides + j))
    item = kit.from_data("skirt", verts, faces, mat)
    solid = item.modifiers.new("solid", "SOLIDIFY")
    solid.thickness = 0.006
    kit.apply_modifiers(item)
    kit.decimate(item, tris)
    item.data.shade_smooth()
    weigh(item, skirt_weights)
    return item


def calves(mat, tris, high=0.6):
    parts = []
    for side in (-1, 1):
        x = side * 0.1
        parts.append(limb([(x, 0.002, high), (x, 0.01, 0.48), (x, -0.012, 0.35), (x, -0.004, 0.2), (x, 0, 0.09)], [0.062, 0.05, (0.049, 0.056), 0.034, 0.033], 6, 14))
    item = blend(parts, "calves", mat, 0.009, 2, tris)
    weigh(item, leg_weights)
    return item


def forearms(mat, tris):
    parts = both(lambda s: posed([limb([(s * (SHOULDER.x + 0.002), -0.003, 1.33), (s * (SHOULDER.x + 0.002), -0.006, 1.19), (s * (SHOULDER.x + 0.002), 0.006, 1.08), (s * (SHOULDER.x + 0.002), 0.016, 0.94)], [0.047, 0.04, 0.038, 0.026], 6, 14)], s))
    item = blend(parts, "forearms", mat, 0.008, 2, tris)
    weigh(item, top_weights)
    return item


def hands(mat, tris):
    def one(side):
        x = side * (SHOULDER.x + 0.003)
        parts = [limb([(x, 0.016, 0.97), (x, 0.018, 0.93), (x, 0.022, 0.89), (x, 0.024, 0.855)], [(0.022, 0.028), (0.021, 0.031), (0.019, 0.042), (0.016, 0.04)], 5, 14)]
        for i, (y, length) in enumerate(((0.0555, 0.066), (0.0345, 0.077), (0.0135, 0.072), (-0.0065, 0.057))):
            # Relaxed fingers: each bends a little more than the one before it.
            curl = 0.017 + 0.005 * i
            parts.append(limb([(x, y * 0.94 + 0.001, 0.872), (x - side * curl * 0.25, y, 0.862 - length * 0.4), (x - side * curl * 0.95, y - 0.001, 0.862 - length * 0.75), (x - side * curl * 1.9, y - 0.003, 0.862 - length)], [0.0094, 0.0088, 0.0082, 0.0068], 4, 8))
        parts.append(limb([(x - side * 0.004, 0.036, 0.922), (x - side * 0.015, 0.066, 0.892), (x - side * 0.022, 0.078, 0.862), (x - side * 0.026, 0.079, 0.838)], [0.0135, 0.0115, 0.0098, 0.0078], 4, 8))
        return posed(parts, side)

    item = blend(both(one), "hands", mat, 0.0034, 1, tris)
    weigh(item, lambda p: only(FORE_L if p.x > 0 else FORE_R)(p))
    return item


def eyelid(at, radius, normal, low, mat):
    """The part of a sphere around the eye beyond a plane: one lid."""
    item = ball(at, radius, 14)
    mesh = bmesh.new()
    mesh.from_mesh(item.data)
    everything = [*mesh.verts, *mesh.edges, *mesh.faces]
    bmesh.ops.bisect_plane(mesh, geom=everything, plane_co=at + normal * low, plane_no=normal, clear_inner=True)
    mesh.to_mesh(item.data)
    mesh.free()
    item.data.materials.append(mat)
    return item


def seat_head(items):
    """Heads are modelled upright, then enlarged slightly and lowered onto the neck."""
    pivot = Vector((0, 0, 1.72))
    place = Matrix.Translation(pivot + Vector((0, 0, -0.05))) @ Matrix.Scale(1.07, 4) @ Matrix.Translation(-pivot)
    for item in items:
        kit.transform(item, place)
    return items


def head(c, mats, tris):
    f = c.get("face", 1)
    parts = [
        ball((0, -0.012, 1.752), (0.077, 0.096, 0.09), 24),
        ball((0, 0.028, 1.69), (0.061 * f, 0.062, 0.078), 20),
        limb([(-0.047 * f, 0.008, 1.668), (-0.034 * f, 0.05, 1.641), (0, 0.071, 1.631), (0.034 * f, 0.05, 1.641), (0.047 * f, 0.008, 1.668)], [0.016, 0.015, 0.018, 0.015, 0.016], 5, 10),
        limb([(0, 0.082, 1.747), (0, 0.096, 1.724), (0, 0.108, 1.704)], [0.0085, 0.0095, 0.0125], 5, 10),
        ball((-0.0105, 0.095, 1.7), 0.0085, 10),
        ball((0.0105, 0.095, 1.7), 0.0085, 10),
        limb([(-0.048, 0.066, 1.753), (-0.022, 0.083, 1.758), (0.022, 0.083, 1.758), (0.048, 0.066, 1.753)], [0.0085, 0.0105, 0.0105, 0.0085], 5, 10),
        limb([(0, -0.034, 1.45), (0, -0.026, 1.53), (0, -0.012, 1.6), (0, -0.004, 1.67)], [(0.066, 0.05), (0.055, 0.053), (0.05, 0.053), (0.052, 0.058)], 5, 16),
    ]
    for side in (-1, 1):
        parts.append(ball((side * 0.038, 0.05, 1.706), (0.022, 0.024, 0.024), 12))
        ear = Matrix.Rotation(side * 0.3, 4, "Z")
        parts.append(ball((side * 0.078, -0.01, 1.715), (0.012, 0.0185, 0.028), 12, ear))

    def carve(p):
        eye = min((p - Vector((s * 0.031, 0.088, 1.731))).length for s in (-1, 1))
        line = math.exp(-(((p.z - 1.6675) / 0.0028) ** 2)) * smoothstep(0.034, 0.012, abs(p.x)) * smoothstep(0.055, 0.075, p.y)
        lips = math.exp(-(((p.z - 1.6675) / 0.011) ** 2)) * smoothstep(0.03, 0.006, abs(p.x)) * smoothstep(0.05, 0.075, p.y)
        return -0.010 * math.exp(-((eye / 0.016) ** 2)) + 0.0022 * lips - 0.002 * line

    item = blend(parts, "head", mats["skin"], 0.0048, 3, tris, carve)
    weigh(item, head_weights)
    items = [item]
    for side in (-1, 1) if FINE["eyes"] else ():
        at = Vector((side * 0.031, 0.0695, 1.7305))
        white = ball(at, 0.0126, 14 if FINE["lids"] else 8)
        white.data.materials.append(mats["white"])
        weigh(white, only(HEAD))
        iris = ball(at + Vector((side * -0.0004, 0.0084, 0.0)), (0.0083, 0.0053, 0.0083), 10 if FINE["lids"] else 6)
        iris.data.materials.append(mats["eye"])
        weigh(iris, only(HEAD))
        for normal, low in () if not FINE["lids"] else (((side * 0.16, -0.1, 1), 0.0021), ((0, 0.0, -1), 0.0046)):
            lid = eyelid(at, 0.0139, Vector(normal).normalized(), low, mats["skin"])
            weigh(lid, only(HEAD))
            items.append(lid)
        brow = limb([(side * 0.0165, 0.0935, 1.7565), (side * 0.032, 0.0905, 1.7605), (side * 0.049, 0.076, 1.7545)], [(0.003, 0.0034), (0.0034, 0.0036), (0.002, 0.0025)], 3, 6)
        brow.data.materials.append(mats["hair"])
        weigh(brow, only(HEAD))
        items += [white, iris, brow]
    if FINE["lids"]:
        mouth = limb([(-0.0215, 0.0795, 1.6695), (-0.011, 0.0862, 1.6682), (0, 0.0882, 1.6674), (0.011, 0.0862, 1.6682), (0.0215, 0.0795, 1.6695)], [(0.0012, 0.003), (0.0036, 0.0052), (0.0042, 0.0062), (0.0036, 0.0052), (0.0012, 0.003)], 3, 8)
        mouth.data.materials.append(mats["lip"])
        weigh(mouth, only(HEAD))
        items.append(mouth)
    return items


def hairline(p):
    """Metres inside the hairline at a point on the scalp; negative on bare skin."""
    front = smoothstep(-0.005, 0.045, p.y)
    side = smoothstep(0.03, 0.065, abs(p.x))
    # High over the forehead, down in front of the ear, lower still at the nape.
    edge = 1.684 + 0.116 * front + 0.034 * side * (1 - front) - 0.03 * side * front
    return p.z - edge


def scalp(up, around, lift=0.0):
    """A point on the surface of the hair, from its height (-1 to 1) and bearing."""
    r = math.sqrt(max(0.0, 1 - up * up))
    return Vector(((0.08 + lift) * r * math.cos(around), -0.018 + (0.097 + lift) * r * math.sin(around), 1.757 + (0.091 + lift) * up))


def locks(count, sizes, lift, seed):
    """Locks spread evenly over the scalp, thinning out towards the hairline."""
    random = kit.rng(seed)
    parts = []
    for i in range(count):
        p = scalp(1 - 1.75 * (i + 0.5) / count, i * 2.39996 + random.uniform(-0.16, 0.16), lift)
        room = hairline(p)
        if room < 0:
            continue
        full = smoothstep(0.0, 0.05, room)
        size = random.uniform(*sizes) * (0.55 + 0.45 * full)
        p += (Vector((0, -0.018, 1.757)) - p).normalized() * (0.011 * (1 - full))
        # Both halves alike, so the hairline is level.
        for side in (-1, 1) if p.x > 0 else ():
            parts.append(ball((side * p.x, p.y, p.z), size, 8))
    return parts


def hair(style, mat, tris):
    parts, relax, voxel = [], 1, 0.0062
    crown = ball((0, -0.03, 1.777), (0.077, 0.088, 0.081), 20)
    if style == "curls":
        voxel = 0.0046
        parts = [crown, *locks(210, (0.0165, 0.0235), 0.006, 11)]
    elif style == "short":
        parts = [crown, *locks(230, (0.0135, 0.0155), 0.0, 5)]
        relax = 4
        for i in range(9):
            # The fringe is brushed up and across.
            x = -0.05 + 0.0125 * i
            parts.append(limb([(x * 0.75, -0.02, 1.852 - 2.0 * x * x), (x + 0.004, 0.035, 1.846 - 2.6 * x * x), (x + 0.012, 0.066 - 4 * x * x, 1.822 - x * x)], [0.011, 0.0115, 0.006], 3, 6))
    elif style == "under-hat":
        bpy.data.objects.remove(crown)
        parts = [ball((0, -0.03, 1.757), (0.077, 0.086, 0.04), 18), *[p for p in locks(230, (0.0135, 0.0155), 0.0, 5) if p.data.vertices[0].co.z < 1.782]]
        relax = 3
    elif style == "long":
        parts = [crown, *locks(150, (0.014, 0.016), 0.002, 9)]
        relax = 2
        for i in range(26):
            a = math.pi * i / 25
            c, s = math.cos(a), math.sin(a)
            y = -0.026 - 0.07 * s
            sway = 0.006 * math.sin(i * 2.4)
            parts.append(limb([(0.04 * c, -0.03 * s, 1.848), (0.078 * c, y * 0.8 + 0.004, 1.795), (0.084 * c, y - 0.012, 1.70), (0.086 * c + sway, y - 0.018, 1.61), (0.078 * c + sway, y - 0.022, 1.535 + 0.02 * math.sin(i * 1.7))], [0.012, 0.0145, 0.0145, 0.013, 0.006], 4, 7))
        for side in (-1, 1):
            # Two curtains fall from the parting and tuck behind the cheek.
            parts.append(limb([(side * 0.008, 0.052, 1.842), (side * 0.045, 0.062, 1.818), (side * 0.074, 0.038, 1.768), (side * 0.082, 0.012, 1.70), (side * 0.08, 0.004, 1.63)], [0.009, 0.012, 0.012, 0.0115, 0.006], 5, 7))
    elif style == "balding":
        bpy.data.objects.remove(crown)
        for side in (-1, 1):
            parts.append(ball((side * 0.066, -0.035, 1.735), (0.021, 0.055, 0.035), 12))
        parts.append(ball((0, -0.088, 1.725), (0.068, 0.028, 0.045), 14))
    item = blend(parts, "hair", mat, voxel, relax, tris)
    weigh(item, (lambda p: (TORSO, HEAD, 1 - smoothstep(1.46, 1.62, p.z))) if style == "long" else only(HEAD))
    return item


def shoes(mats, tris, style="trainer"):
    items = []
    upper, sole = [], []
    for side in (-1, 1):
        x = side * 0.103
        out = side * 0.012
        upper.append(kit_foot(x, out, 0.0))
        if style != "flat":
            upper.append(limb([(x, -0.028, 0.055), (x, -0.032, 0.09), (x, -0.03, 0.118)], [0.043, 0.041, 0.042], 4, 14, False))
        sole.append(kit_foot(x, out, 0.006))

    item = blend(upper, "shoe", mats["shoe"], 0.0065, 2, tris, lambda p: max(0, 0.012 - p.z) * 0 - 0)
    for vertex in item.data.vertices:
        vertex.co.z = max(0.02, vertex.co.z)
    weigh(item, foot_weights)
    if style == "trainer":
        # Toe cap, side panels and a coloured heel tab, sewn from one upper.
        kit.set_tint(item, lambda p: (1, 1, 1) if p.y > 0.112 else (0.72, 0.17, 0.1) if p.y < -0.062 else (0.8, 0.81, 0.83))
    items.append(item)
    base = blend(sole, "sole", mats["sole"], 0.0075, 1, max(120, tris // 4))
    for vertex in base.data.vertices:
        vertex.co.z = max(0.0, min(0.028, vertex.co.z))
    base.data.update()
    kit.smooth_by_angle(base, 40)
    weigh(base, foot_weights)
    items.append(base)
    if style == "trainer" and tris > 900:
        for side in (-1, 1):
            x = side * 0.103
            for i in range(4):
                y, z = 0.05 - i * 0.021, 0.078 + i * 0.0105
                lace = limb([(x - 0.022, y, z - 0.007), (x, y + 0.002, z + 0.004), (x + 0.022, y, z - 0.007)], [0.0032] * 3, 3, 6)
                lace.data.materials.append(mats["sole"])
                weigh(lace, foot_weights)
                items.append(lace)
            stripe = kit.box("tab", (0.03, 0.012, 0.034), (x, -0.078, 0.082), mats["accent"], 0.004)
            weigh(stripe, foot_weights)
            items.append(stripe)
    return items


def kit_foot(x, out, grow):
    g = grow
    path = [(x, -0.075, 0.042), (x, -0.04, 0.046), (x + out * 0.4, 0.03, 0.045), (x + out, 0.095, 0.036), (x + out * 0.8, 0.158, 0.03)]
    radii = [(0.034 + g, 0.04), (0.04 + g, 0.046), (0.043 + g, 0.045), (0.05 + g, 0.034), (0.036 + g, 0.024)]
    part = limb(path, radii, 5, 16)
    # The path runs along Y, so rebuild the frame with depth pointing up.
    bpy.data.objects.remove(part)
    points = [Vector(p) for p in path]
    return tube_up(points, radii)


def tube_up(points, radii):
    dense, sizes = [], []
    for i in range(len(points) - 1):
        for s in range(5):
            t = s / 5
            u = t * t * (3 - 2 * t)
            dense.append(points[i].lerp(points[i + 1], t))
            a, b = radii[i], radii[i + 1]
            sizes.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u))
    dense.append(points[-1])
    sizes.append(radii[-1])
    for start in (True, False):
        end, inner = (dense[0], dense[1]) if start else (dense[-1], dense[-2])
        size = sizes[0] if start else sizes[-1]
        out = (end - inner).normalized()
        for t in (0.5, 0.87, 0.99):
            ring = (size[0] * math.sqrt(1 - t * t), size[1] * math.sqrt(1 - t * t))
            p = end + out * size[0] * 0.85 * t
            if start:
                dense.insert(0, p)
                sizes.insert(0, ring)
            else:
                dense.append(p)
                sizes.append(ring)
    return kit.tube("foot", dense, sizes, None, 16, (0, 0, 1))


def torso_surface(c, grow):
    return torso_limb(c, grow)


def strap_path(c, grow, from_point, to_point, steps=44):
    """A loop around the torso in the plane through a hip and the far shoulder."""
    body = torso_limb(c, grow)
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    a, b = Vector(from_point), Vector(to_point)
    middle = (a + b) / 2
    u = (b - a).normalized()
    v = Vector((0, 1, 0))
    path = []
    for i in range(steps):
        angle = 2 * math.pi * i / steps
        d = (u * math.cos(angle) + v * math.sin(angle)).normalized()
        hit, *_ = tree.ray_cast(middle + d * 0.8, -d)
        if hit:
            path.append(hit + d * 0.004)
    bpy.data.objects.remove(body)
    return path


def ribbon(name, path, width, thickness, mat, closed=True):
    """A flat strap whose faces look away from the body's centre line."""
    count = len(path)
    centre = sum(path, Vector()) / count
    verts, faces = [], []
    for i, p in enumerate(path):
        tangent = (path[(i + 1) % count] - path[i - 1]).normalized()
        out = p - centre
        out = (out - tangent * out.dot(tangent)).normalized()
        side = tangent.cross(out).normalized()
        for s, o in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
            verts.append(p + side * s * width / 2 + out * o * thickness)
    for i in range(count if closed else count - 1):
        j = (i + 1) % count
        for k in range(4):
            m = (k + 1) % 4
            faces.append((i * 4 + k, i * 4 + m, j * 4 + m, j * 4 + k))
    item = kit.from_data(name, verts, faces, mat)
    kit.select_only([item])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return kit.smooth_by_angle(item, 40)


# --- people --------------------------------------------------------------------


def player_materials():
    def m(name, colour, roughness=0.85, metallic=0.0):
        return material(name, srgb(colour), roughness, metallic)

    return {
        "jacket": m("jacket", "#a8482c", 0.86),
        "dark": m("jacketDark", "#70301f", 0.92),
        "shirt": m("shirt", "#e8e2d4", 0.88),
        "trousers": m("trousers", "#3a5470", 0.9),
        "skin": m("skin", "#c58a60", 0.62),
        "lip": m("lip", "#ab6a52", 0.55),
        "hair": m("hair", "#35231a", 0.8),
        "shoe": m("shoes", "#ece8de", 0.6),
        "sole": m("sole", "#d8d2c5", 0.75),
        "accent": m("accent", "#b23c22", 0.7),
        "satchel": m("satchel", "#7d4524", 0.55),
        "buckle": m("buckle", "#d3a255", 0.3, 0.8),
        "white": m("eyeWhite", "#d8cfc2", 0.35),
        "eye": m("eye", "#2b1a10", 0.15),
    }


def satchel(c, mats):
    items = []
    at = Vector((-0.2, -0.115, 0.93))
    tilt = Matrix.Rotation(math.radians(38), 4, "Z") @ Matrix.Rotation(math.radians(5), 4, "Y")
    rows = [
        kit.box("bag", (0.075, 0.25, 0.19), at, mats["satchel"], 0.022, 3, tilt),
        kit.box("flap", (0.022, 0.262, 0.125), at + tilt @ Vector((-0.038, 0, 0.04)), mats["satchel"], 0.0095, 3, tilt),
        kit.box("clasp", (0.01, 0.03, 0.036), at + tilt @ Vector((-0.052, 0, -0.016)), mats["buckle"], 0.004, 2, tilt),
    ]
    path = strap_path(c, 0.016, (-0.185, -0.03, 1.0), (0.105, -0.012, 1.5))
    rows.append(ribbon("strap", path, 0.034, 0.005, mats["satchel"]))
    for item in rows[:3]:
        weigh(item, only(HIPS))
        items.append(item)
    weigh(rows[3], lambda p: (HIPS, TORSO, 1 - smoothstep(0.97, 1.1, p.z)))
    items.append(rows[3])
    return items


def build_player(name, out, preview=None):
    kit.reset()
    mats = player_materials()
    c = {"long": True, "hood": True, "pocket": True, "loose": 0.009, "hem": 0.92, "shoulder": 1.02}
    jacket = top(c, mats["jacket"], 5400)
    items = [
        jacket,
        band("hem", jacket, 0.905, 0.955, mats["dark"], 0.007, only(HIPS), 0),
        *cuffs(mats["dark"]),
        bottoms({}, mats["trousers"], 4200),
        *seat_head([*head({}, mats, 4600), hair("curls", mats["hair"], 4200)]),
        hands(mats["skin"], 3400),
        *shoes(mats, 2200),
        *satchel(c, mats),
    ]
    # White tee at the neck, drawstrings and a zip.
    tee = limb([(0, 0.004, 1.46), (0, -0.004, 1.512), (0, -0.006, 1.532)], [(0.084, 0.078), (0.069, 0.074), (0.063, 0.069)], 4, 20, False)
    tee.data.materials.append(mats["shirt"])
    weigh(tee, only(TORSO))
    items.append(tee)
    tree = BVHTree.FromObject(jacket, bpy.context.evaluated_depsgraph_get())
    for side in (-1, 1):
        path = []
        for i in range(7):
            hit, *_ = tree.ray_cast(Vector((side * (0.03 + 0.002 * i), 0.5, 1.455 - 0.022 * i)), Vector((0, -1, 0)))
            if hit:
                path.append(hit + Vector((0, 0.004, 0)))
        cord = kit.tube("cord", path, [0.0042] * len(path), mats["shirt"], 6)
        weigh(cord, only(TORSO))
        items.append(cord)
    finish(name, out, [items], preview, ao=0.35)


def pedestrian_materials():
    # One vertex-coloured material: the crowd is drawn in a single batch.
    return material("crowd", (1, 1, 1), 0.85)


# `_tint` channels multiplied per instance in the game.
FIXED, COAT, SKIN, TROUSERS, HAIR = range(5)


class Palette(dict):
    """Creates slot materials on demand; colours are baked to vertices later."""

    def __init__(self, colours):
        super().__init__()
        self.colours = colours
        for key, (colour, _) in colours.items():
            self[key] = material(key, srgb(colour))


def flatten(items, palette, name):
    crowd = pedestrian_materials()
    for item in items:
        mesh = item.data
        slot = mesh.materials[0].name
        colour, channel = palette.colours[slot]
        kit.set_tint(item, srgb(colour))
        layer = mesh.attributes.new("_tint", "FLOAT", "POINT")
        for value in layer.data:
            value.value = channel
        mesh.materials.clear()
        mesh.materials.append(crowd)
    return kit.join(items, name)


def relax_arms(item, angle=0.085):
    """Bring the arms down to a natural hang once occlusion has been baked."""
    mesh = item.data
    b0, b1, w = (mesh.attributes[n].data for n in ("_b0", "_b1", "_w"))
    arms = {ARM_L: 1, FORE_L: 1, ARM_R: -1, FORE_R: -1}
    move = {side: arm_matrix(side, angle) @ arm_matrix(side).inverted() for side in (-1, 1)}
    for i, vertex in enumerate(mesh.vertices):
        p = vertex.co.copy()
        total = Vector()
        for bone, weight in ((int(b0[i].value), w[i].value), (int(b1[i].value), 1 - w[i].value)):
            total += (move[arms[bone]] @ p if bone in arms else p) * weight
        vertex.co = total
    mesh.update()


BASE = {
    "coat": ("#ffffff", COAT),
    "skin": ("#f0b48c", SKIN),
    "lip": ("#c47a66", SKIN),
    "trousers": ("#ffffff", TROUSERS),
    "hair": ("#ffffff", HAIR),
    "shoe": ("#3a2a22", FIXED),
    "sole": ("#1d1917", FIXED),
    "accent": ("#8a4a34", FIXED),
    "white": ("#cfc5b7", FIXED),
    "eye": ("#241710", FIXED),
    "shirt": ("#efe8da", FIXED),
    "leather": ("#5f3a24", FIXED),
    "straw": ("#d9bd85", FIXED),
}


def collar(mat):
    """A folded shirt collar, open at the throat."""
    sides = 22
    rows = [(0.0, 0.068, 0.07, 1.51), (0.4, 0.063, 0.067, 1.556), (0.6, 0.068, 0.072, 1.561), (1.0, 0.097, 0.1, 1.522)]
    verts, faces = [], []
    for _, wide, deep, z in rows:
        for i in range(sides + 1):
            a = math.radians(-248 + 316 * i / sides) - math.pi / 2 + math.radians(90)
            front = max(0.0, math.sin(a))
            verts.append((wide * math.cos(a), deep * math.sin(a) - 0.012 + 0.012 * front, z - 0.03 * front))
    for row in range(len(rows) - 1):
        for i in range(sides):
            k = row * (sides + 1) + i
            faces.append((k, k + 1, k + sides + 2, k + sides + 1))
    made = kit.from_data("collar", verts, faces, mat)
    solid = made.modifiers.new("solid", "SOLIDIFY")
    solid.thickness = 0.004
    kit.apply_modifiers(made)
    weigh(made, only(TORSO))
    return [made]


def man(p):
    c = {"long": True, "loose": 0.008, "hem": 0.9}
    coat = top(c, p["coat"], 900)
    return [coat, *collar(p["shirt"]), bottoms({}, p["trousers"], 640), *seat_head([*head({}, p, 620), hair("short", p["hair"], 620)]), hands(p["skin"], 320), *shoes(p, 300, "shoe")]


def woman(p):
    c = {"long": False, "loose": 0.003, "hem": 0.95, "waist": 0.86, "hip": 1.02, "chest": 0.9, "bust": True, "shoulder": 0.9}
    return [
        top(c, p["coat"], 760),
        skirt(p["trousers"], 620),
        calves(p["skin"], 240),
        forearms(p["skin"], 240),
        *seat_head([*head({"face": 0.9}, p, 620), hair("long", p["hair"], 900)]),
        hands(p["skin"], 320),
        *shoes(p, 260, "flat"),
        *bag(p),
    ]


def bag(p):
    tote = kit.box("tote", (0.08, 0.25, 0.22), (0.2, -0.12, 1.02), p["leather"], 0.02, 2)
    weigh(tote, only(TORSO))
    path = [Vector(v) for v in [(0.185, -0.03, 1.12), (0.165, 0.09, 1.3), (0.12, 0.075, 1.48), (0.112, -0.01, 1.535), (0.12, -0.1, 1.5), (0.165, -0.17, 1.3), (0.19, -0.2, 1.12)]]
    strap = kit.tube("strap", path, [(0.004, 0.012)] * 7, p["leather"], 6, (0, 1, 0))
    weigh(strap, only(TORSO))
    return [tote, strap]


def elder(p):
    c = {"long": True, "loose": 0.02, "hem": 0.85, "belly": True, "chest": 0.98, "shoulder": 0.96}
    coat = top(c, p["coat"], 900)
    cap = blend([ball((0, -0.012, 1.812), (0.098, 0.118, 0.04), 18), ball((0, 0.09, 1.795), (0.07, 0.055, 0.0125), 14)], "cap", p["leather"], 0.008, 2, 260)
    weigh(cap, only(HEAD))
    moustache = limb([(-0.03, 0.082, 1.676), (0, 0.1, 1.684), (0.03, 0.082, 1.676)], [0.004, 0.0085, 0.004], 3, 6)
    moustache.data.materials.append(p["hair"])
    weigh(moustache, only(HEAD))
    return [coat, *collar(p["shirt"]), bottoms({}, p["trousers"], 560), *seat_head([cap, moustache, *head({"face": 1.06}, p, 620), hair("balding", p["hair"], 200)]), hands(p["skin"], 320), *shoes(p, 300, "shoe")]


def tourist(p):
    c = {"long": False, "loose": 0.01, "hem": 0.89}
    tee = top(c, p["coat"], 780)
    pack = blend([ball((0, -0.185, 1.28), (0.145, 0.085, 0.2), 18), kit.box("pack", (0.25, 0.12, 0.34), (0, -0.175, 1.26), p["leather"], 0.04, 3), ball((0, -0.26, 1.18), (0.1, 0.045, 0.085), 14)], "pack", p["leather"], 0.012, 2, 360)
    weigh(pack, only(TORSO))
    straps = []
    for side in (-1, 1):
        path = [Vector(v) for v in [(side * 0.1, -0.14, 1.4), (side * 0.108, -0.07, 1.525), (side * 0.112, 0.03, 1.515), (side * 0.118, 0.118, 1.4), (side * 0.13, 0.128, 1.26), (side * 0.172, 0.05, 1.14), (side * 0.13, -0.13, 1.1)]]
        strap = kit.tube("strap", path, [(0.019, 0.006)] * 7, p["leather"], 6, (0, 1, 0))
        weigh(strap, only(TORSO))
        straps.append(strap)
    brim = kit.lathe("hat", [(0.0, 0.075), (0.055, 0.073), (0.08, 0.05), (0.09, 0.0), (0.15, -0.012), (0.152, -0.018), (0.088, -0.014)], p["straw"], 22, "Z", (0, -0.014, 1.808), 60)
    weigh(brim, only(HEAD))
    ribbon_ring = kit.lathe("ribbon", [(0.0895, 0.002), (0.092, 0.003), (0.0885, 0.02), (0.087, 0.021)], p["accent"], 22, "Z", (0, -0.014, 1.808), 60)
    weigh(ribbon_ring, only(HEAD))
    return [tee, pack, *straps, bottoms({"shorts": True}, p["trousers"], 480), calves(p["skin"], 280), forearms(p["skin"], 240), *seat_head([brim, ribbon_ring, *head({}, p, 620), hair("under-hat", p["hair"], 420)]), hands(p["skin"], 320), *shoes(p, 300, "shoe")]


def build_crowd(name, out, preview=None):
    kit.reset()
    groups = []
    figures = (("man", man), ("woman", woman), ("elder", elder), ("tourist", tourist))
    for key, make, far in [(k, m, f) for f in (False, True) for k, m in figures]:
        FINE.update({"scale": 0.17, "eyes": False, "lids": False} if far else {"scale": 1.45, "eyes": True, "lids": True})
        colours = dict(BASE)
        if key == "tourist":
            colours["shoe"] = ("#d8d3c8", FIXED)
            colours["leather"] = ("#3f5a46", FIXED)
        if key == "woman":
            colours["shoe"] = ("#6e2f26", FIXED)
        palette = Palette(colours)
        groups.append([flatten(make(palette), palette, f"{key}-far" if far else key)])
        for item in groups[-1]:
            item.hide_render = True
    finish(name, out, groups, preview, ao=0.35, crowd=True)


def finish(name, out, groups, preview, ao, crowd=False):
    bpy.context.view_layer.update()
    result = []
    for items in groups:
        for item in items:
            item.hide_render = False
        kit.bake_ao(items, ao, 48, 0.16, 0.0, 1.1)
        merged = items[0] if len(items) == 1 else kit.join(items, name)
        if crowd:
            relax_arms(merged)
        merged.hide_render = True
        result.append(merged)
    for item in result:
        item.hide_render = False
    kit.export(f"{out}/{name}.glb", result)
    if not preview:
        return
    for index, item in enumerate(result):
        item.location.x = (index - (len(result) - 1) / 2) * 0.85
        for mat in item.data.materials:
            nodes, links = mat.node_tree.nodes, mat.node_tree.links
            shader = nodes.get("Principled BSDF")
            colour = nodes.new("ShaderNodeVertexColor")
            colour.layer_name = "ao"
            mix = nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 1
            mix.inputs[1].default_value = shader.inputs["Base Color"].default_value
            links.new(colour.outputs[0], mix.inputs[2])
            links.new(mix.outputs[0], shader.inputs["Base Color"])
    kit.box("stage", (60, 60, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
    if crowd:
        for item in result:
            channel = [int(v.value + 0.5) for v in item.data.attributes["_tint"].data]
            layer = item.data.color_attributes["ao"]
            for value, slot in zip(layer.data, channel):
                k = {COAT: srgb("#3c6e71"), TROUSERS: srgb("#46566b"), HAIR: srgb("#33221a")}.get(slot, (1, 1, 1))
                value.color = (value.color[0] * k[0], value.color[1] * k[1], value.color[2] * k[2], 1)
        for index, item in enumerate(result):
            item.location.x = (index % 4 - 1.5) * 0.85
            item.hide_render = index > 3
        kit.preview(f"{preview}/{name}-close.png", (-0.45, 0, 1.45), (-0.1, 2.6, 1.6), 62, sun=(50, 0, 150))
        kit.preview(f"{preview}/{name}.png", (0, 0, 0.95), (1.4, 5.6, 1.5), 55, sun=(50, 0, 150))
        kit.preview(f"{preview}/{name}-back.png", (0, 0, 0.95), (-1.4, -5.6, 1.5), 55)
    else:
        kit.preview(f"{preview}/{name}.png", (0, 0, 0.93), (1.1, 3.9, 1.35), 44, sun=(50, 0, 150))
        kit.preview(f"{preview}/{name}-back.png", (0, 0, 0.93), (-0.9, -4.0, 1.75), 44)
        kit.preview(f"{preview}/{name}-face.png", (0, 0, 1.66), (0.35, 1.3, 1.72), 70, sun=(50, 0, 150))


PEOPLE = {"player": build_player, "crowd": build_crowd}
