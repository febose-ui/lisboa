"""The D. José I monument, an original sculpt.

It follows the real composition (Machado de Castro, 1775): rider and
striding horse trampling serpents, a tall limestone pedestal with a medallion on
the river face, and a carved group at each end, one led by a horse, one by an
elephant. It is modelled facing +Y and turned to the river on export.
"""

import math

from mathutils import Matrix, Vector, noise

import kit
from far import check, simplify
from kit import ball, blend, box, limb, material, srgb


def rough(amount, scale=3.0, seed=0.0):
    return lambda p: amount * noise.noise(Vector((p.x * scale + seed, p.y * scale, p.z * scale)))


def figure(at, facing, scale=1.0, lean=0.0, arm=(0.5, 0.3, 0.9), robe=True):
    """A draped standing figure, built in a unit frame and then placed."""
    parts = [
        ball((0, 0.02, 1.66), (0.105, 0.125, 0.14), 14),
        ball((0, -0.04, 1.7), (0.12, 0.125, 0.12), 12),
        limb([(0, 0, 1.4), (0, 0.01, 1.58)], [0.07, 0.06], 3, 10),
        limb([(0, 0, 0.95), (0, 0.02, 1.2), (0, 0, 1.42)], [(0.17, 0.13), (0.18, 0.14), (0.15, 0.1)], 4, 14),
        limb([(0.19, 0, 1.42), (0.3, 0.1, 1.25), (arm[0], arm[1], arm[2] + 0.5)], [0.07, 0.06, 0.04], 4, 10),
        limb([(-0.19, 0, 1.42), (-0.3, 0.05, 1.16), (-0.2, 0.24, 1.02)], [0.07, 0.06, 0.045], 4, 10),
    ]
    if robe:
        parts.append(limb([(0, 0, 0), (0.03, 0.03, 0.5), (0, 0, 1.0)], [(0.33, 0.27), (0.25, 0.21), (0.17, 0.14)], 5, 16))
        for i in range(9):
            a = i / 9 * math.tau
            parts.append(limb([(math.cos(a) * 0.32, math.sin(a) * 0.26, 0.0), (math.cos(a + 0.2) * 0.25, math.sin(a + 0.2) * 0.21, 0.5), (math.cos(a + 0.5) * 0.15, math.sin(a + 0.5) * 0.12, 1.0)], [0.05, 0.036, 0.02], 4, 6))
        parts.append(limb([(-0.16, -0.1, 1.42), (0.1, 0.15, 1.18), (0.2, 0.02, 0.9)], [0.05, 0.055, 0.04], 4, 8))
    place = Matrix.Translation(at) @ Matrix.Rotation(facing, 4, "Z") @ Matrix.Rotation(lean, 4, "X") @ Matrix.Scale(scale, 4)
    for part in parts:
        kit.transform(part, place)
    return parts


def animal(at, facing, elephant):
    """Forequarters of the horse or the elephant emerging from the pedestal."""
    if elephant:
        parts = [
            ball((0, -0.3, 1.25), (0.62, 0.85, 0.68), 18),
            ball((0, 0.62, 1.55), (0.42, 0.42, 0.46), 16),
            limb([(0, 0.9, 1.45), (0, 1.12, 1.0), (0, 1.1, 0.5), (0.05, 1.3, 0.28)], [0.19, 0.14, 0.1, 0.07], 6, 12),
        ]
        for s in (-1, 1):
            parts += [
                ball((s * 0.5, 0.42, 1.55), (0.1, 0.32, 0.42), 14, Matrix.Rotation(s * 0.45, 4, "Z")),
                limb([(s * 0.18, 0.92, 1.3), (s * 0.24, 1.2, 1.14), (s * 0.2, 1.42, 1.24)], [0.06, 0.045, 0.018], 4, 8),
                limb([(s * 0.36, 0.15, 1.1), (s * 0.38, 0.2, 0.5), (s * 0.38, 0.22, 0)], [0.23, 0.18, 0.2], 4, 12, False),
            ]
    else:
        parts = [
            ball((0, -0.35, 1.2), (0.45, 0.85, 0.5), 18),
            limb([(0, 0.2, 1.4), (0, 0.6, 1.85), (0, 0.78, 2.15)], [(0.25, 0.34), (0.18, 0.26), (0.13, 0.18)], 5, 12),
            limb([(0, 0.7, 2.2), (0, 1.0, 1.98), (0, 1.16, 1.78)], [(0.14, 0.17), (0.11, 0.13), (0.085, 0.095)], 4, 12),
        ]
        for i in range(7):
            t = i / 6
            parts.append(ball((0.05 * (-1) ** i, 0.12 + 0.5 * t, 1.62 + 0.66 * t), (0.1, 0.13, 0.16), 10))
        for s in (-1, 1):
            parts.append(ball((s * 0.07, 0.72, 2.36), (0.035, 0.04, 0.1), 8))
        parts.append(limb([(0.24, 0.3, 1.1), (0.26, 0.75, 1.0), (0.25, 0.8, 0.55)], [0.15, 0.1, 0.07], 4, 10))
        parts.append(limb([(-0.24, 0.3, 1.1), (-0.25, 0.42, 0.55), (-0.25, 0.38, 0)], [0.15, 0.095, 0.1], 4, 10))
    place = Matrix.Translation(at) @ Matrix.Rotation(facing, 4, "Z")
    for part in parts:
        kit.transform(part, place)
    return parts


def oval(name, rings, mat, sides=56, squash=0.83):
    item = kit.lathe(name, rings, mat, sides, "Z", (0, 0, 0), 30)
    return kit.transform(item, Matrix.Diagonal((1, squash, 1, 1)))


def moulding(levels, mat):
    """Rectangular tiers: (half width, half depth, bottom, top, bevel)."""
    return [kit.refine(box("tier", (w * 2, d * 2, top - low), (0, 0, (top + low) / 2), mat, bevel, 2), 0.75) for w, d, low, top, bevel in levels]


# The pedestal runs along the horse: this much longer than it is wide at each end.
LONG = 1.35
# Horse and rider stand 6.9 m in the original, half the height of the monument.
GRAND = 1.36


def stonework(mat):
    items = [oval("steps", [(0, 1.08), (6.24, 1.08), (6.3, 1.03), (6.3, 0.72), (6.84, 0.72), (6.9, 0.67), (6.9, 0.36), (7.44, 0.36), (7.5, 0.31), (7.5, 0.0)], mat, squash=0.96)]
    items += moulding(
        [
            (4.1, 2.9 + LONG, 1.08, 1.5, 0.05),
            (3.95, 2.75 + LONG, 1.5, 2.08, 0.04),
            (4.02, 2.82 + LONG, 2.08, 2.24, 0.07),
            (2.72, 1.84 + LONG, 2.24, 2.52, 0.05),
            (2.62, 1.74 + LONG, 2.52, 2.68, 0.07),
            (2.4, 1.52 + LONG, 2.68, 6.6, 0.03),
            (2.52, 1.64 + LONG, 6.6, 6.74, 0.05),
            (2.62, 1.74 + LONG, 6.74, 6.9, 0.07),
            (2.86, 1.98 + LONG, 6.9, 7.18, 0.06),
            (2.96, 2.08 + LONG, 7.18, 7.32, 0.05),
            (2.5, 1.62 + LONG, 7.32, 7.6, 0.05),
        ],
        mat,
    )
    # Dentils under the cornice.
    for side in (-1, 1):
        for i in range(17):
            items.append(box("dentil", (0.14, 0.14, 0.13), (-2.4 + i * 0.3, side * (1.76 + LONG), 6.83), mat))
        for i in range(20):
            items.append(box("dentil", (0.14, 0.14, 0.13), (side * 2.64, -2.85 + i * 0.3, 6.83), mat))
    # Corner pilasters with sunk panels between them.
    for x in (-1, 1):
        for y in (-1, 1):
            items.append(box("pilaster", (0.44, 0.2, 3.5), (x * 2.12, y * (1.54 + LONG), 4.5), mat, 0.03))
            items.append(box("capital", (0.54, 0.26, 0.2), (x * 2.12, y * (1.55 + LONG), 6.34), mat, 0.05))
            items.append(box("foot", (0.54, 0.26, 0.22), (x * 2.12, y * (1.55 + LONG), 2.8), mat, 0.05))
    # River face: a wreathed oval frame, the crowned shield above and a swag below.
    ring = [Vector((math.cos(a) * 1.02, 1.6, 4.35 + math.sin(a) * 0.98)) for a in [i / 40 * math.tau for i in range(41)]]
    items.append(kit.tube("frame", ring, [0.1] * 41, mat, 10, (0, 1, 0), False))
    leaves = []
    for i in range(34):
        a = i / 34 * math.tau
        for lift in (-0.09, 0.09):
            r = 1.18 + lift
            leaves.append(ball((math.cos(a) * r, 1.6, 4.35 + math.sin(a) * (r - 0.04)), (0.05, 0.05, 0.13), 6, Matrix.Rotation(-a + (0.5 if lift > 0 else -0.5), 4, "Y")))
    leaves.append(ball((0, 1.62, 5.86), (0.34, 0.1, 0.38), 14))
    leaves.append(limb([(-0.3, 1.62, 6.16), (0, 1.68, 6.24), (0.3, 1.62, 6.16)], [0.07, 0.08, 0.07], 4, 8))
    for i in range(5):
        leaves.append(ball((-0.26 + i * 0.13, 1.63, 6.33 + 0.05 * math.sin(i / 4 * math.pi)), (0.045, 0.045, 0.09), 8))
    leaves.append(limb([(-1.5, 1.58, 3.25), (-0.7, 1.64, 2.98), (0, 1.66, 3.12), (0.7, 1.64, 2.98), (1.5, 1.58, 3.25)], [0.07, 0.12, 0.09, 0.12, 0.07], 6, 10))
    for item in leaves:
        item.data.materials.append(mat)
        kit.transform(item, Matrix.Translation((0, LONG, 0)))
    kit.transform(items[-1], Matrix.Translation((0, LONG, 0)))
    items += leaves
    # Carved groups at the two ends.
    for side in (-1, 1):
        x = side * 3.25
        turn = -side * math.pi / 2
        parts = [
            ball((x, 0, 2.3), (0.95, 2.1, 0.42), 20),
            *animal((x - side * 0.05, -0.55, 2.3), turn * 0.55, side > 0),
            *figure((x + side * 0.1, 0.95, 2.45), turn * 0.7, 1.32, 0.0, (0.42, 0.25, 1.35)),
            *figure((x + side * 0.42, 0.1, 2.05), turn * 1.1, 0.95, -0.95, (0.4, 0.35, 0.7)),
            limb([(x + side * 0.4, 1.35, 3.6), (x + side * 0.42, 1.2, 4.9), (x + side * 0.3, 0.85, 5.6)], [0.05, 0.09, 0.03], 5, 8),
        ]
        for part in parts:
            # Full-sized allegories: the figures reach the pilaster capitals.
            kit.transform(part, Matrix.Translation((x, 0, 2.05)) @ Matrix.Diagonal((1.12, 1.35, 1.2, 1)) @ Matrix.Translation((-x, 0, -2.05)))
        group = blend(parts, "group", mat, 0.05, 1, 7000, rough(0.03, 5.0, side))
        items.append(group)
    return items


def horse(z):
    """Striding horse, right foreleg raised. `z` is the ground under the hooves."""
    parts = [
        ball((0, -0.55, z + 1.95), (0.6, 0.72, 0.66), 20),
        ball((0, 0.15, z + 1.86), (0.57, 0.8, 0.6), 20),
        ball((0, 0.78, z + 2.02), (0.5, 0.52, 0.66), 20),
        ball((0, -0.95, z + 2.12), (0.5, 0.42, 0.5), 16),
        limb([(0, 0.8, z + 2.2), (0, 1.22, z + 2.72), (0, 1.4, z + 3.12), (0, 1.45, z + 3.36)], [(0.33, 0.52), (0.24, 0.4), (0.19, 0.3), (0.16, 0.22)], 6, 16),
        limb([(0, 1.36, z + 3.42), (0, 1.74, z + 3.2), (0, 2.03, z + 2.82), (0, 2.1, z + 2.66)], [(0.185, 0.26), (0.155, 0.22), (0.115, 0.14), (0.115, 0.125)], 6, 14),
        ball((0, 1.5, z + 3.14), (0.17, 0.22, 0.22), 12),
    ]
    for s in (-1, 1):
        parts.append(limb([(s * 0.09, 1.32, z + 3.56), (s * 0.105, 1.34, z + 3.8)], [0.055, 0.02], 3, 8))
        parts.append(ball((s * 0.145, 1.68, z + 3.3), (0.035, 0.05, 0.04), 8))
        # Haunch, stifle, hock, fetlock, hoof.
        step = -0.28 if s > 0 else 0.22
        parts.append(ball((s * 0.34, -0.82, z + 1.75), (0.27, 0.42, 0.52), 14))
        parts.append(limb([(s * 0.34, -0.7 + step * 0.2, z + 1.55), (s * 0.34, -0.62 + step * 0.5, z + 1.12), (s * 0.33, -0.98 + step, z + 0.72), (s * 0.33, -0.92 + step, z + 0.24), (s * 0.33, -0.84 + step, z + 0.06)], [(0.23, 0.32), (0.15, 0.2), (0.1, 0.13), (0.075, 0.085), (0.12, 0.13)], 5, 12))
        parts.append(ball((s * 0.33, 0.82, z + 1.75), (0.22, 0.33, 0.44), 14))
    # Planted left foreleg and raised right foreleg.
    parts.append(limb([(-0.32, 0.85, z + 1.5), (-0.31, 0.9, z + 0.95), (-0.3, 0.9, z + 0.3), (-0.3, 0.96, z + 0.06)], [(0.16, 0.2), (0.105, 0.12), (0.072, 0.08), (0.12, 0.13)], 5, 12))
    parts.append(limb([(0.32, 0.88, z + 1.55), (0.31, 1.42, z + 1.42), (0.3, 1.5, z + 0.92), (0.3, 1.3, z + 0.72)], [(0.16, 0.2), (0.11, 0.12), (0.075, 0.08), (0.105, 0.11)], 5, 12))
    # Mane falls to one side in locks; the tail sweeps to the plinth.
    for i in range(13):
        t = i / 12
        root = Vector((0, 0.62 + 0.62 * t, z + 2.66 + 0.86 * t))
        parts.append(limb([root + Vector((0, 0.02, 0.05)), root + Vector((-0.2, -0.08, -0.08)), root + Vector((-0.33 + 0.06 * math.sin(i * 2), -0.05, -0.42 - 0.08 * math.sin(i * 1.7)))], [0.07, 0.075, 0.025], 4, 7))
    parts.append(limb([(0, 1.44, z + 3.64), (0.02, 1.64, z + 3.48), (0.04, 1.72, z + 3.3)], [0.05, 0.05, 0.02], 3, 7))
    for i in range(5):
        x = (i - 2) * 0.06
        parts.append(limb([(x * 0.4, -1.22, z + 2.28), (x, -1.62, z + 2.05), (x * 2.2, -1.74, z + 1.3), (x * 2.8, -1.6, z + 0.55 - 0.05 * i)], [0.085, 0.1, 0.095, 0.03], 5, 8))
    return parts


def rider(z):
    """The king in ceremonial armour: cuirass, cloak, plumed helmet and sceptre."""
    seat = z + 2.5
    parts = [
        limb([(0, 0.1, seat - 0.05), (0, 0.12, seat + 0.35), (0, 0.13, seat + 0.68), (0, 0.09, seat + 0.9)], [(0.25, 0.21), (0.225, 0.19), (0.29, 0.21), (0.17, 0.13)], 5, 16),
        limb([(0, 0.1, seat + 0.9), (0, 0.14, seat + 1.04)], [0.12, 0.11], 3, 10),
        ball((0, 0.17, seat + 1.17), (0.15, 0.175, 0.19), 14),
        limb([(0, 0.33, seat + 1.2), (0, 0.375, seat + 1.14)], [0.028, 0.034], 3, 6),
        ball((0, 0.13, seat + 1.3), (0.19, 0.225, 0.15), 14),
        limb([(0, 0.33, seat + 1.29), (0, 0.42, seat + 1.27)], [(0.14, 0.032), (0.08, 0.022)], 3, 8),
    ]
    for i in range(9):
        t = i / 8
        a = -0.5 + 2.6 * t
        root = Vector((0, 0.1 + 0.17 * math.cos(a), seat + 1.38 + 0.11 * math.sin(a)))
        parts.append(limb([root, root + Vector((0.04 * math.sin(i * 2), -0.05, 0.24 - 0.05 * t)), root + Vector((0.07 * math.sin(i * 2), -0.24 - 0.12 * t, 0.24 - 0.2 * t))], [0.05, 0.08, 0.03], 4, 7))
    for s in (-1, 1):
        parts.append(ball((s * 0.3, 0.12, seat + 0.8), (0.13, 0.14, 0.12), 12))
        parts.append(limb([(s * 0.17, 0.12, seat), (s * 0.52, 0.42, seat - 0.2), (s * 0.6, 0.36, seat - 0.68), (s * 0.6, 0.32, seat - 1.0)], [(0.17, 0.18), (0.135, 0.15), (0.1, 0.12), 0.07], 5, 12))
        parts.append(limb([(s * 0.6, 0.27, seat - 1.05), (s * 0.61, 0.5, seat - 1.1), (s * 0.61, 0.62, seat - 1.08)], [0.075, 0.07, 0.04], 4, 9))
    # Right arm holds the sceptre forward, left hand the reins.
    parts.append(limb([(0.31, 0.12, seat + 0.78), (0.5, 0.2, seat + 0.5), (0.52, 0.6, seat + 0.5)], [0.105, 0.09, 0.065], 5, 10))
    parts.append(limb([(-0.31, 0.12, seat + 0.78), (-0.46, 0.16, seat + 0.46), (-0.2, 0.52, seat + 0.32)], [0.105, 0.09, 0.065], 5, 10))
    parts.append(limb([(0.52, 0.5, seat + 0.3), (0.52, 0.66, seat + 0.66), (0.52, 0.86, seat + 1.12)], [0.032, 0.032, 0.036], 3, 8))
    parts.append(ball((0.52, 0.88, seat + 1.17), 0.07, 8))
    # Cloak over the shoulders and the horse's back.
    for i in range(9):
        x = (i - 4) / 4
        parts.append(limb([(x * 0.24, -0.04, seat + 0.86), (x * 0.42, -0.2, seat + 0.42), (x * 0.56, -0.52, seat + 0.02 - 0.12 * abs(x)), (x * 0.66, -0.92, seat - 0.12 - 0.42 * abs(x))], [(0.085, 0.07), (0.1, 0.06), (0.11, 0.06), (0.07, 0.04)], 5, 8))
    # Saddle cloth.
    for s in (-1, 1):
        parts.append(ball((s * 0.52, 0.02, seat - 0.42), (0.09, 0.42, 0.38), 12))
    # Grow the king about the saddle: seen from the square he must hold his own.
    place = Matrix.Translation((0, 0.05, seat)) @ Matrix.Scale(1.16, 4) @ Matrix.Translation((0, -0.05, -seat))
    for part in parts:
        kit.transform(part, place)
    return parts


def bronzework(mat):
    base = 7.6
    plinth = box("plinth", (2.6, 5.2, 0.26), (0, 0.1, base + 0.13), mat, 0.05)
    ground = base + 0.24
    body = blend(horse(ground), "horse", mat, 0.03, 2, 15000, rough(0.01, 7.0))
    king = blend(rider(ground), "rider", mat, 0.021, 1, 13000, rough(0.006, 14.0))
    serpents = []
    for x, y, yaw, coils in ((-0.45, 0.3, 0.5, 3), (0.5, -0.1, -0.7, 3), (0.2, 1.2, 1.3, 2)):
        path = []
        for i in range(12):
            t = i / 11
            along = (t - 0.5) * 1.5
            across = 0.2 * math.sin(t * coils * math.pi)
            path.append((x + math.cos(yaw) * across - math.sin(yaw) * along, y + math.sin(yaw) * across + math.cos(yaw) * along, ground + 0.09 + 0.12 * max(0, math.sin(t * coils * 2 * math.pi)) + (0.28 * t if t > 0.85 else 0)))
        serpents.append(limb(path, [0.03, 0.06, 0.08, 0.09, 0.09, 0.09, 0.09, 0.085, 0.08, 0.075, 0.07, 0.05], 3, 8))
    snakes = blend(serpents, "serpents", mat, 0.026, 1, 3200)
    grow = Matrix.Translation((0, 0.3, ground)) @ Matrix.Scale(GRAND, 4) @ Matrix.Translation((0, 0, -ground))
    for part in (body, king, snakes):
        kit.transform(part, grow)
    # Medallion: a profile bust in relief.
    disc = kit.lathe("disc", [(0, 0.05), (0.93, 0.03), (0.97, 0.0), (0.97, -0.1)], mat, 40, "Z", (0, 0, 0), 40)
    kit.transform(disc, Matrix.Translation((0, 1.56, 4.35)) @ Matrix.Rotation(-math.pi / 2, 4, "X"))
    bust = blend(
        [
            ball((0.02, 1.62, 4.62), (0.24, 0.12, 0.3), 14),
            ball((-0.08, 1.62, 4.7), (0.26, 0.11, 0.28), 14),
            limb([(0.22, 1.63, 4.66), (0.3, 1.63, 4.55), (0.22, 1.63, 4.52)], [0.035, 0.04, 0.03], 3, 6),
            ball((0.15, 1.63, 4.42), (0.1, 0.07, 0.08), 10),
            limb([(-0.05, 1.6, 4.45), (-0.06, 1.6, 4.1)], [0.14, 0.17], 3, 10),
            ball((-0.04, 1.6, 3.95), (0.5, 0.12, 0.24), 16),
            limb([(-0.28, 1.62, 4.6), (-0.36, 1.62, 4.3), (-0.3, 1.62, 4.05)], [0.08, 0.07, 0.03], 4, 8),
        ],
        "bust", mat, 0.026, 1, 2200, rough(0.012, 9),
    )
    for part in (disc, bust):
        kit.transform(part, Matrix.Translation((0, LONG, 0)))
    return [plinth, body, king, snakes, disc, bust]


def statue_collider(mat):
    """Steps, pedestal and carved groups as plain blocks for the physics engine."""
    parts = [kit.transform(kit.lathe("step", [(0, top), (r, top), (r, 0), (0, 0)], mat, 20, "Z", (0, 0, 0), 30), Matrix.Diagonal((1, 0.96, 1, 1))) for r, top in ((7.5, 0.36), (6.9, 0.72), (6.3, 1.08))]
    parts.append(box("base", (8.2, 5.8 + 2 * LONG, 1.24), (0, 0, 1.62), mat))
    parts.append(box("shaft", (5.2, 3.4 + 2 * LONG, 5.4), (0, 0, 4.9), mat))
    parts.append(box("groups", (8.6, 4.6, 2.2), (0, 0, 3.2), mat))
    return kit.join(parts, "collider")


def build_statue(name, out, preview=None):
    kit.reset()
    stone = material("stone", srgb("#e2d8c4"), 0.82)
    bronze = material("bronze", srgb("#56786a"), 0.5, 0.35)
    groups = [stonework(stone), bronzework(bronze)]
    kit.bake_ao([item for group in groups for item in group], 1.2, 64, 0.34, 0.0, 0.9)
    result = []
    for label, group in zip(("stone", "bronze"), groups):
        joined = kit.join(group, label)
        # The river lies towards game +Z, Blender -Y.
        kit.transform(joined, Matrix.Rotation(math.pi, 4, "Z"))
        result.append(joined)
    levels = [simplify(result[0], "stone-1", 7000, 0.2), simplify(result[1], "bronze-1", 7000), simplify(result[0], "stone-2", 1500, 0.8), simplify(result[1], "bronze-2", 1100)]
    solid = statue_collider(stone)
    check([*result, *levels, solid])
    kit.export(f"{out}/{name}.glb", [*result, *levels, solid])
    if preview:
        shade(result)
        for item in (*levels, solid):
            item.hide_render = True
        box("stage", (120, 120, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
        kit.preview(f"{preview}/{name}.png", (0, 0, 6.6), (11, -17, 3.2), 34, sun=(48, 0, 40))
        kit.preview(f"{preview}/{name}-rider.png", (0, -0.3, 10.2), (5.5, -5.5, 9.6), 40, sun=(48, 0, 40))
        kit.preview(f"{preview}/{name}-front.png", (0, 0, 6.2), (0, -23, 2.2), 36, sun=(48, 0, 30))
        for rank in (0, 2):
            for item in (*result, *levels):
                item.hide_render = item not in levels[rank : rank + 2]
            kit.preview(f"{preview}/{name}-level{rank // 2 + 1}.png", (0, 0, 6.6), (11, -17, 3.2), 34, sun=(48, 0, 40))


def shade(items):
    seen = set()
    for item in items:
        for mat in item.data.materials:
            if mat.name in seen:
                continue
            seen.add(mat.name)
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


MONUMENTS = {"statue": build_statue}
