"""The D. José I monument in Praça do Comércio (OSM way 663318739).

The rider faces the Tagus, game +Z, so his right hand is at -X. The composition
follows the real monument (Machado de Castro, 1775): a bronze king on a horse
stepping over serpents, a limestone pedestal with a bronze medallion, and a
limestone group on each flank, one led by a horse and one by an elephant. Every
form is an original sculpt, not a survey. Parts: `stone` and `bronze`, with
absolute vertex colours that carry the weathering and baked occlusion."""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

import kit
from kit import mix, smooth

LIOZ = (.640, .565, .440)
GRIME = (.215, .185, .135)
PATINA = (.150, .270, .205)
METAL = (.020, .030, .024)

X_AXIS = Vector((1, 0, 0))


# ---- clay ------------------------------------------------------------------------
def ball(centre, radii, segments=16, rotation=None):
    radii = radii if isinstance(radii, tuple) else (radii,) * 3
    return kit.ellipsoid("ball", "clay", centre, radii, segments, max(6, segments * 2 // 3), rotation)


def limb(knots, sides=14, steps=6, reference=X_AXIS, fold=None):
    """Loft (x, y, z, side radius, other radius) knots into a closed solid.

    `side` lies along `reference`; `fold(t, angle)` scales the section."""
    path = kit.spline([k if len(k) == 5 else (*k, k[3]) for k in knots], steps)
    vertices, faces = [], []
    last = len(path) - 1
    for i, (x, y, z, a, b) in enumerate(path):
        tangent = (Vector(path[min(i + 1, last)][:3]) - Vector(path[max(i - 1, 0)][:3])).normalized()
        side = reference - tangent * reference.dot(tangent)
        if side.length < .2:
            side = Vector((0, 0, 1)) - tangent * tangent.z
        side.normalize()
        other = tangent.cross(side)
        for k in range(sides):
            angle = 2 * math.pi * k / sides
            f = fold(i / last, angle) if fold else 1
            vertices.append(Vector((x, y, z)) + side * (math.cos(angle) * max(a, .002) * f) + other * (math.sin(angle) * max(b, .002) * f))
    for i in range(last):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces += [tuple(reversed(range(sides))), tuple(range(last * sides, (last + 1) * sides))]
    return outward(kit.make_object("limb", (vertices, faces), ["clay"]))


def outward(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    kit.face_outward(bm)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def drape(point, thickness, rows=14, columns=22):
    """Cloth: a closed slab of `thickness` around the sheet point(u, v), u and v in 0..1."""
    grid = [[Vector(point(i / rows, j / columns)) for j in range(columns + 1)] for i in range(rows + 1)]
    front, back = [], []
    for i in range(rows + 1):
        for j in range(columns + 1):
            du = grid[min(i + 1, rows)][j] - grid[max(i - 1, 0)][j]
            dv = grid[i][min(j + 1, columns)] - grid[i][max(j - 1, 0)]
            n = du.cross(dv).normalized() * thickness / 2
            front.append(grid[i][j] + n)
            back.append(grid[i][j] - n)
    w, count = columns + 1, len(front)
    faces = []
    for i in range(rows):
        for j in range(columns):
            a = i * w + j
            faces.append((a, a + 1, a + w + 1, a + w))
            faces.append((count + a, count + a + w, count + a + w + 1, count + a + 1))
    rim = [*range(columns), *(i * w + columns for i in range(rows)), *(rows * w + j for j in range(columns, 0, -1)), *(i * w for i in range(rows, 0, -1))]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append((b, a, count + a, count + b))
    return outward(kit.make_object("drape", (front + back, faces), ["clay"]))


def place(parts, matrix):
    for part in parts:
        part.data.transform(matrix)
        if matrix.determinant() < 0:
            part.data.flip_normals()
    return parts


def at(x, y, z, turn=0.0, scale=1.0, pitch=0.0, roll=0.0):
    return (
        Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Y") @ Matrix.Rotation(pitch, 4, "X")
        @ Matrix.Rotation(roll, 4, "Z") @ Matrix.Scale(scale, 4)
    )


def fuse(name, key, parts, voxel, triangles, melt=3, rough=0.0):
    """Melt overlapping solids into one skin, soften the joints and spend `triangles`."""
    bm = bmesh.new()
    for part in parts:
        bm.from_mesh(part.data)
        bpy.data.objects.remove(part)
    obj = kit.make_object(name, bm, [key])
    remesh = obj.modifiers.new("skin", "REMESH")
    remesh.mode, remesh.voxel_size, remesh.adaptivity = "VOXEL", voxel, 0
    if melt:
        soft = obj.modifiers.new("soft", "SMOOTH")
        soft.factor, soft.iterations = .5, melt
    kit.apply_modifiers(obj)
    if rough:
        for v, n in [(v, v.normal.copy()) for v in obj.data.vertices]:
            v.co += n * rough * noise.noise(v.co * 4.2)
    now = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    thin = obj.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1, triangles / now)
    kit.apply_modifiers(obj)
    if not obj.data.materials:
        obj.data.materials.append(kit.material(key))
    obj.data.materials[0] = kit.material(key)
    obj.data.shade_smooth()
    return obj


# ---- animals ---------------------------------------------------------------------
def horse(lift=-1, stride=.28, mane=1):
    """Stocky baroque horse, life size, hooves at y = 0, walking to +Z.

    `lift` is the side of the raised foreleg."""
    parts = [
        limb([(0, 1.36, -1.03, .13, .16), (0, 1.36, -.84, .31, .34), (0, 1.31, -.42, .345, .37), (0, 1.25, 0, .365, .40), (0, 1.28, .40, .33, .40), (0, 1.33, .70, .27, .36), (0, 1.32, .94, .13, .20)], 20),
        limb([(0, 1.37, .58, .19, .37), (0, 1.63, .84, .155, .30), (0, 1.89, 1.00, .115, .215), (0, 2.09, 1.09, .092, .150)], 18),
        limb([(0, 1.60, .40, .045, .06), (0, 1.86, .66, .045, .075), (0, 2.10, .88, .042, .075), (0, 2.225, 1.04, .036, .06), (0, 2.20, 1.15, .028, .04)], 10),
        # Head: broad cheek, straight face, square muzzle.
        limb([(0, 2.17, 1.09, .080, .085), (0, 2.07, 1.20, .108, .135), (0, 1.93, 1.29, .090, .118), (0, 1.79, 1.37, .064, .080), (0, 1.68, 1.425, .062, .070), (0, 1.615, 1.445, .050, .050)], 16),
        ball((0, 1.625, 1.385), (.042, .032, .048)),
        ball((0, 1.56, .42), (.085, .11, .28)),
    ]
    for s in (-1, 1):
        parts += [
            ball((s * .145, 1.38, -.70), (.21, .25, .32)),
            ball((s * .205, 1.12, -.70), (.155, .33, .26)),
            ball((s * .205, 1.22, .58), (.125, .31, .20)),
            ball((s * .105, 1.13, .84), (.135, .19, .14)),
            ball((s * .060, 1.97, 1.165), (.046, .115, .098)),
            ball((s * .096, 2.075, 1.262), (.026, .030, .034)),
            limb([(s * .088, 2.120, 1.240, .016), (s * .104, 2.110, 1.285, .018), (s * .092, 2.060, 1.320, .012)], 8, 4),
            ball((s * .046, 1.672, 1.484), (.022, .030, .020)),
            limb([(s * .046, 2.18, 1.100, .040, .034), (s * .072, 2.31, 1.105, .032, .022), (s * .066, 2.395, 1.135, .010, .010)], 8, 4),
        ]
        # Hind leg: stifle, hock, cannon, fetlock, hoof. One reaches under, one trails.
        step = stride if s == lift else -.16
        parts.append(limb([(s * .19, 1.18, -.72, .15, .25), (s * .205, .95, -.58 + step * .25, .12, .17), (s * .185, .74, -.77 + step * .55, .075, .10), (s * .175, .57, -.95 + step * .8, .056, .078), (s * .172, .36, -.91 + step * .95, .043, .054), (s * .172, .18, -.875 + step, .052, .058), (s * .172, .10, -.82 + step, .044, .046)]))
        parts.append(limb([(s * .172, .115, -.815 + step, .046, .048), (s * .172, 0, -.775 + step, .070, .082)], 12, 2))
        if s == lift:
            parts.append(limb([(s * .205, 1.12, .66, .115, .17), (s * .200, 1.02, .90, .085, .11), (s * .190, .96, 1.13, .060, .070), (s * .186, .91, 1.18, .060, .064), (s * .184, .76, 1.135, .042, .050), (s * .182, .60, 1.07, .050, .056), (s * .182, .53, 1.01, .042, .044)]))
            parts.append(limb([(s * .182, .545, 1.02, .044, .046), (s * .182, .43, .965, .068, .078)], 12, 2))
        else:
            parts.append(limb([(s * .205, 1.12, .66, .115, .17), (s * .185, .87, .70, .082, .112), (s * .175, .62, .715, .056, .066), (s * .172, .54, .72, .062, .070), (s * .172, .40, .705, .042, .052), (s * .172, .18, .71, .052, .058), (s * .172, .10, .75, .044, .046)]))
            parts.append(limb([(s * .172, .115, .745, .046, .048), (s * .172, 0, .785, .070, .082)], 12, 2))
    # Mane in separate locks on one side, a forelock, and a full tail.
    for i in range(15):
        t = i / 14
        root = Vector((0, mix(1.72, 2.235, t ** .8), mix(.50, 1.07, t)))
        curl = .05 * math.sin(i * 2.3)
        drop = mix(.40, .24, t)
        parts.append(limb([(*root, .040, .034), (mane * .125, root.y - .04, root.z + .02, .040, .036), (mane * (.215 - .05 * t), root.y - drop * .55, root.z + .02 + curl * .5, .040, .038), (mane * (.200 - .06 * t), root.y - drop, root.z + .06 + curl, .012, .012)], 8, 4))
    for i in range(3):
        x = (i - 1) * .035
        parts.append(limb([(x * .5, 2.24, 1.10, .026), (x, 2.20, 1.21, .026), (x * 1.6, 2.09, 1.31 - .012 * abs(i - 1), .009)], 8, 4))
    for i in range(9):
        a = i / 9 * 2 * math.pi
        x, z = math.cos(a), math.sin(a)
        wave = .045 * math.sin(i * 1.9)
        parts.append(limb([(x * .025, 1.52, -1.00 + z * .02, .040), (x * .055, 1.52, -1.17 + z * .04, .048), (x * .095 + wave * .4, 1.17, -1.35 + z * .075, .052), (x * .110 + wave, .75, -1.36 + z * .085, .046), (x * .075 + wave * 1.6, .36 + .05 * math.sin(i * 2.7), -1.24 + z * .06, .012)], 8, 5))
    return parts


def elephant(lift=1):
    """Asian elephant in a state cloth, 2.45 m at the brow, feet at y = 0, walking to +Z."""
    ripple = lambda t, a: 1 + .045 * math.sin(t * 95) * smooth(t, .12, .3)
    parts = [
        limb([(0, 1.36, -1.30, .28, .34), (0, 1.43, -1.06, .56, .62), (0, 1.38, -.50, .67, .73), (0, 1.42, .10, .65, .73), (0, 1.52, .52, .50, .62), (0, 1.62, .86, .36, .44)], 24),
        ball((0, 1.76, -.42), (.40, .38, .78)),
        ball((0, 1.90, 1.04), (.345, .43, .37), 20),
        limb([(0, 1.86, 1.24, .27, .24), (0, 1.55, 1.46, .200, .190), (0, 1.18, 1.56, .152, .148), (0, .84, 1.60, .120, .118), (0, .60, 1.73, .098, .096), (0, .60, 1.93, .082, .078), (0, .77, 2.00, .070, .064), (0, .90, 1.94, .060, .052)], 18, 10, fold=ripple),
        limb([(0, 1.62, -1.34, .055), (.03, 1.30, -1.48, .038), (.05, .90, -1.44, .030), (.05, .72, -1.42, .050), (.05, .56, -1.40, .014)], 8, 5),
        limb([(0, 1.55, 1.22, .13, .12), (0, 1.34, 1.30, .085, .10), (0, 1.26, 1.38, .03, .04)], 10, 4),
    ]
    for s in (-1, 1):
        parts += [
            ball((s * .135, 2.21, 1.03), (.190, .195, .235)),
            ball((s * .200, 1.68, 1.16), (.150, .250, .200)),
            ball((s * .345, 1.38, .50), (.27, .48, .30)),
            ball((s * .330, 1.30, -.92), (.31, .52, .38)),
            ball((s * .296, 1.92, 1.270), (.030, .034, .040)),
            limb([(s * .262, 1.985, 1.220, .018), (s * .312, 1.985, 1.280, .024), (s * .262, 1.945, 1.345, .016)], 8, 4),
            limb([(s * .170, 1.57, 1.32, .072), (s * .245, 1.34, 1.56, .058), (s * .262, 1.27, 1.80, .042), (s * .225, 1.36, 2.02, .012)], 10, 5),
        ]

        def ear(u, v, s=s):
            """Fan-shaped ear hinged behind the cheek, its lower lobe drawn out."""
            width = .60 * math.sin(math.pi * (.20 + .68 * u)) ** .75
            y = mix(2.20, 1.26, u) + .10 * v * (1 - u) - .10 * v * u
            flap = .035 * math.sin(v * 8 + u * 5) * v
            return (s * (.290 + width * v * .90 + flap), y, 1.02 - width * v * .42 + flap * .8)

        parts.append(drape(ear, .055, 12, 12))
        parts.append(limb([(s * .36, 1.20, -.90, .27, .33), (s * .375, .82, -.80, .205, .235), (s * .365, .46, -.94, .158, .172), (s * .360, .16, -.92, .172, .190), (s * .360, 0, -.90, .192, .215)], 16))
        if s == lift:
            foot = Vector((s * .37, .42, .98))
            parts.append(limb([(s * .36, 1.20, .52, .25, .30), (s * .375, .92, .78, .200, .225), (s * .372, .70, .96, .165, .180), (s * .370, .52, .96, .170, .188), (*foot, .185, .205)], 16))
        else:
            foot = Vector((s * .36, 0, .58))
            parts.append(limb([(s * .36, 1.20, .52, .25, .30), (s * .370, .78, .54, .195, .215), (s * .360, .42, .54, .160, .172), (s * .360, .15, .56, .172, .190), (*foot, .192, .215)], 16))
        for turn in (-.55, 0, .55):
            for base in (foot, Vector((s * .36, 0, -.90))):
                parts.append(ball(base + Vector((math.sin(turn) * .185, .055, math.cos(turn) * .205)), (.050, .058, .034), 10))

    def cloth(u, v):
        a = mix(-1.42, 1.42, v)
        z = mix(-.98, .30, u)
        r = .045 + .012 * math.sin(v * 40) * smooth(abs(a), .7, 1.4)
        return (math.sin(a) * (.675 + r), 1.42 + math.cos(a) * (.735 + r), z)

    parts.append(drape(cloth, .05, 10, 40))
    for v in (0, 1):
        parts.append(limb([(*Vector(cloth(u / 6, v)), .040) for u in range(7)], 8, 3))
        for i in range(8):
            p = Vector(cloth((i + .5) / 8, v))
            parts.append(limb([(p.x, p.y, p.z, .030), (p.x * 1.01, p.y - .10, p.z, .034), (p.x * 1.01, p.y - .15, p.z, .012)], 8, 3))
    for u in (0, 1):
        parts.append(limb([(*Vector(cloth(u, v / 20)), .034) for v in range(21)], 8, 2, Vector((0, 0, 1))))
    # Cushion and girth tassel at the brow.
    parts.append(ball((0, 2.23, -.34), (.34, .11, .42)))
    parts.append(limb([(0, 2.40, 1.12, .09, .03), (0, 2.27, 1.34, .085, .028), (0, 2.09, 1.43, .05, .024), (0, 1.98, 1.45, .012, .012)], 10, 4))
    return parts


# ---- figures ---------------------------------------------------------------------
def head(y, z=.0, tilt=0.0, hair=True):
    """Classical head centred on (0, y, z) looking along +Z, about 0.24 tall."""
    parts = [
        ball((0, .018, 0), (.074, .092, .090)),
        ball((0, -.045, .022), (.055, .058, .062)),
        limb([(0, .030, .088, .011), (0, -.008, .108, .015, .013), (0, -.018, .098, .014, .008)], 8, 3),
        ball((0, .036, .080), (.052, .011, .016), 10),
        ball((0, -.045, .088), (.022, .009, .010), 10),
        ball((0, -.082, .070), (.022, .017, .018), 10),
    ]
    for s in (-1, 1):
        parts.append(ball((s * .030, .012, .078), (.015, .009, .010), 10))
        parts.append(ball((s * .040, -.028, .062), (.022, .026, .022), 10))
        parts.append(ball((s * .076, .000, .004), (.010, .024, .016), 10))
    if hair:
        for i in range(12):  # Waved hair drawn back to a knot.
            a = mix(-1.45, 1.45, i / 11)
            parts.append(limb([(math.sin(a) * .066, .030 + math.cos(a) * .058, .068 - .02 * abs(a), .017), (math.sin(a) * .088, .040 + math.cos(a) * .072, .000, .021), (math.sin(a) * .050, .040 + math.cos(a) * .050, -.090, .018)], 8, 4))
        parts.append(ball((0, .030, -.112), (.044, .042, .040)))
    return place(parts, at(0, y, z, tilt))


def hand(p, along, size=1.0):
    """A closed hand: palm, curled fingers and thumb."""
    p, along = Vector(p), Vector(along).normalized()
    side = along.cross(Vector((0, 1, 0)))
    side = (side if side.length > .1 else Vector((1, 0, 0))).normalized()
    parts = [ball(p, .036 * size, 10)]
    for i in range(4):
        q = p + along * .030 * size + side * (i - 1.5) * .017 * size
        parts.append(ball(q, (.012 * size, .012 * size, .012 * size), 8))
    parts.append(ball(p + side * .036 * size + Vector((0, .012, 0)), .014 * size, 8))
    return parts


def draped(right, left, tilt=0.0, mantle=1):
    """A striding allegory 1.8 tall in a belted peplos: (body, head) for separate casting."""
    folds = lambda t, a: 1 + mix(.02, .115, t) * math.sin(a * 11 + 2.2 * t + 1.1 * math.sin(a * 2)) + .04 * t * math.sin(a * 5 + 1)
    parts = [
        limb([(0, .92, 0, .150, .118), (0, 1.09, 0, .118, .094), (0, 1.26, .012, .142, .108), (0, 1.40, .002, .158, .092), (0, 1.485, -.004, .085, .066)], 18),
        limb([(0, 1.45, -.004, .060), (0, 1.60, .010, .050)], 10, 3),
        limb([(0, 1.06, 0, .124, .104), (0, .84, .005, .176, .150), (.012, .50, .02, .200, .185), (.02, .20, .0, .235, .235), (.02, .0, -.02, .275, .285)], 44, 8, fold=folds),
        limb([(0, 1.10, 0, .126, .104), (0, .98, .004, .172, .140), (0, .80, .008, .205, .176), (0, .745, .01, .212, .184)], 40, 5, fold=lambda t, a: 1 + .085 * t * math.sin(a * 13 + .7)),
        # The advancing knee presses through the cloth.
        limb([(-.07, .92, .05, .085, .085), (-.085, .56, .185, .078, .082), (-.080, .18, .150, .060, .070)], 12),
        ball((-.085, .030, .285), (.050, .036, .100)),
        limb([(.0, 1.085, 0, .134, .112), (0, 1.062, 0, .137, .115)], 20, 2),
    ]
    for s, reach in ((-1, right), (1, left)):
        shoulder = Vector((s * .160, 1.415, 0))
        elbow, wrist = (Vector(p) for p in reach)
        parts += [
            ball(shoulder, (.060, .058, .058)),
            ball((s * .062, 1.290, .098), (.054, .052, .040)),
            limb([(*shoulder, .052), (*shoulder.lerp(elbow, .55), .045), (*elbow, .038), (*elbow.lerp(wrist, .4), .038), (*wrist, .025)], 12, 5),
            limb([(s * .085, 1.460, .015, .050, .062), (*shoulder, .066), (*shoulder.lerp(elbow, .42), .062, .060)], 14, 4, fold=lambda t, a: 1 + .06 * math.sin(a * 7)),
            *hand(wrist + (wrist - elbow).normalized() * .035, wrist - elbow),
        ]

    def cloak(u, v):
        """Mantle pinned on the shoulders, blown back and to one side."""
        x = mix(-.15, .15, v)
        spread = 1 + 1.35 * u
        ripple = (.022 + .045 * u) * math.sin(v * 15 + u * 3)
        return (x * spread + mantle * .17 * u * u, 1.455 - 1.18 * u + .05 * math.sin(v * 5) * u, -.065 - .34 * u ** .8 + .06 * math.sin(u * 5) + ripple)

    parts.append(drape(cloak, .034, 18, 34))
    # Its end is thrown across the breast.
    parts.append(limb([(.150, 1.46, .02, .045, .035), (.055, 1.36, .100, .040, .032), (-.055, 1.20, .112, .038, .030), (-.135, 1.07, .045, .040, .034)], 10, 5, fold=lambda t, a: 1 + .14 * math.sin(a * 5)))
    return parts, place(head(0), at(0, 1.665, .018, tilt, 1.14))


def fallen(shield=True):
    """A defeated man on the rocks, propped on one arm and guarding with the other."""
    parts = [
        limb([(0, .13, -.30, .150, .110), (0, .19, -.08, .130, .105), (0, .33, .14, .155, .112), (0, .43, .27, .165, .095), (0, .48, .34, .080, .070)], 16),
        limb([(0, .45, .31, .064), (0, .54, .40, .056)], 10, 3),
        limb([(.165, .42, .26, .056), (.270, .22, .30, .046), (.310, .05, .44, .034)], 12),
        ball((.315, .035, .50), (.036, .026, .055), 10),
        limb([(-.165, .43, .27, .056), (-.290, .56, .42, .046), (-.200, .78, .52, .032)], 12),
        *hand((-.180, .825, .535), (.2, 1, .2)),
        limb([(.075, .14, -.30, .098), (.150, .30, -.60, .078), (.150, .24, -.68, .066), (.120, .08, -.98, .044)], 12),
        limb([(-.080, .12, -.32, .098), (-.150, .12, -.72, .070), (-.160, .10, -.86, .062), (-.180, .06, -1.16, .042)], 12),
        ball((.110, .050, -1.05), (.040, .042, .095), 10),
        ball((-.185, .070, -1.25), (.040, .085, .050), 10),
        limb([(0, .10, -.42, .190, .100), (0, .13, -.24, .175, .125), (0, .20, -.10, .150, .112)], 28, 4, fold=lambda t, a: 1 + .07 * math.sin(a * 9)),
    ]
    skull = head(0, 0, 0, hair=False)
    for i in range(10):  # Beard and short curls.
        a = i / 10 * 2 * math.pi
        skull.append(ball((math.cos(a) * .058, .070 + .02 * math.sin(a * 2), -.012 + math.sin(a) * .066), .028, 8))
    for i in range(5):
        skull.append(ball(((i - 2) * .020, -.098 + .008 * abs(i - 2), .066), (.017, .030, .018), 8))
    place(skull, at(0, .615, .430, -.35, 1.14, -.55))
    if shield:
        disc = [limb([(0, -.018, 0, .29), (0, .018, 0, .27), (0, .050, 0, .12), (0, .075, 0, .05)], 28, 3), limb([(math.cos(a / 24 * 2 * math.pi) * .27, .02, math.sin(a / 24 * 2 * math.pi) * .27, .022) for a in range(25)], 8, 1, Vector((0, 1, 0)))]
        parts += place(disc, at(.40, .17, -.52, 0, 1, .10, -.62))
    return parts, skull


def king():
    """D. José in parade armour, in the horse's life-size frame."""
    parts = [
        limb([(0, 1.60, .03, .165, .140), (0, 1.78, .035, .138, .118), (0, 1.97, .052, .172, .136), (0, 2.12, .050, .186, .122), (0, 2.215, .035, .105, .080)], 20),
        limb([(0, 2.18, .035, .070), (0, 2.34, .048, .062)], 10, 3),
        limb([(0, 1.780, .035, .150, .130), (0, 1.745, .035, .154, .134)], 20, 2),
    ]
    top = head(2.445, .055, -.10, hair=False)
    # Helmet, peak and comb, with ostrich plumes streaming back.
    top += [
        ball((0, 2.505, .040), (.094, .076, .112)),
        limb([(-.090, 2.488, .070, .016, .012), (-.045, 2.505, .138, .022, .012), (.045, 2.505, .138, .022, .012), (.090, 2.488, .070, .016, .012)], 10, 4),
        limb([(0, 2.530, .148, .016, .024), (0, 2.605, .075, .018, .034), (0, 2.595, -.040, .018, .034), (0, 2.500, -.095, .016, .024)], 10, 5),
    ]
    for i in range(11):
        t, x = i / 10, .026 * math.sin(i * 2.1)
        root = Vector((x * .5, 2.60 - .035 * abs(t - .35) * 2, .110 - .175 * t))
        top.append(limb([(*root, .024), (x, root.y + .090 - .02 * t, root.z - .030, .040, .034), (x * 1.9, root.y + .105 - .075 * t, root.z - .125, .042, .034), (x * 2.7, root.y + .010 - .11 * t, root.z - .205 - .02 * t, .014)], 10, 5))
    for s in (-1, 1):
        parts += [
            ball((s * .078, 2.055, .130), (.082, .066, .050)),
            ball((s * .200, 2.150, .045), (.086, .066, .088)),
            limb([(s * .215, 2.140, .045, .088, .092), (s * .262, 2.070, .050, .084, .086)], 14, 3, fold=lambda t, a: 1 + .05 * math.sin(a * 9)),
            # Thigh, turned knee, long boot and foot in the stirrup.
            limb([(s * .105, 1.655, .04, .112, .112), (s * .290, 1.560, .25, .100, .100), (s * .392, 1.420, .345, .078, .082), (s * .418, 1.250, .275, .070, .080), (s * .424, 1.070, .205, .046, .052), (s * .424, .995, .195, .044, .050)], 14),
            limb([(s * .400, 1.390, .335, .094, .096), (s * .408, 1.330, .315, .090, .094)], 14, 3),
            limb([(s * .424, .985, .150, .040, .042), (s * .428, .960, .270, .044, .036), (s * .432, .945, .390, .034, .024)], 12, 4),
            limb([(s * .432, .925, .230, .062, .012), (s * .432, .925, .330, .062, .012)], 8, 2),
            limb([(s * .372, .930, .280, .012), (s * .384, 1.060, .285, .014), (s * .428, 1.130, .290, .013), (s * .480, 1.060, .285, .014), (s * .492, .930, .280, .012)], 8, 4),
        ]
    for s in (-1, 1):  # Curls below the helmet.
        top += [ball((s * (.056 + .003 * k), 2.430 - k * .028, -.030 + .006 * k), (.032, .026, .044), 10) for k in range(4)]
    place(top, at(0, 2.300, .045, 0, 1.15) @ at(0, -2.345, -.045))
    # Leather straps of the cuirass skirt.
    for i in range(18):
        a = i / 18 * 2 * math.pi
        x, z = math.sin(a), math.cos(a)
        parts.append(limb([(x * .150, 1.745, .035 + z * .130, .026, .016), (x * .185, 1.660, .040 + z * .165, .028, .016), (x * .225, 1.560, .045 + z * .205, .026, .015)], 8, 3, Vector((z, 0, -x))))
    # Right hand offers the sceptre; the left gathers the reins.
    parts += [
        limb([(-.215, 2.120, .045, .068), (-.300, 1.985, .055, .060), (-.355, 1.880, .110, .050), (-.352, 1.915, .260, .046), (-.335, 1.955, .400, .032)], 12),
        *hand((-.330, 1.965, .440), (0, .2, 1), 1.15),
        limb([(.215, 2.120, .045, .068), (.295, 1.985, .045, .060), (.340, 1.865, .090, .050), (.245, 1.835, .230, .045), (.120, 1.830, .340, .032)], 12),
        *hand((.088, 1.832, .368), (-.6, 0, 1), 1.15),
    ]

    def cloak(u, v):
        """General's mantle: off the shoulders and out over the crupper."""
        x = mix(-1, 1, v)
        fold = (.018 + .030 * u) * math.sin(v * 25 + 1.8 * u) + .014 * u * math.sin(v * 9 - 4 * u)
        y = mix(2.205, 1.755, smooth(u, -.12, .66)) - .30 * x * x * u + fold
        return (x * mix(.205, .430, u ** .8) + .05 * u * u, y, mix(-.045, -1.08, u ** 1.25) + .16 * x * x * u + fold * .8 * (1 - u))

    parts.append(drape(cloak, .036, 22, 44))
    # Its collar gathers at the throat.
    parts.append(limb([(-.190, 2.215, .02, .040), (-.100, 2.235, -.060, .042), (.100, 2.235, -.060, .042), (.190, 2.215, .02, .040)], 10, 4))
    return parts, top


def saddle():
    def cloth(u, v):
        a = mix(-1.85, 1.85, v)
        z = mix(-.40, .40, u)
        return (math.sin(a) * .398, 1.268 + math.cos(a) * .428, z)

    parts = [drape(cloth, .040, 8, 36), limb([(0, 1.70, .33, .120, .045), (0, 1.76, .37, .070, .030)], 12, 3)]
    for u in (0, 1):
        parts.append(limb([(*cloth(u, v / 24), .024) for v in range(25)], 8, 1, Vector((0, 0, 1))))
    for v in (0, 1):
        parts.append(limb([(*cloth(u / 6, v), .026) for u in range(7)], 8, 2))
    return parts


def wire(points, radius, sides=5, steps=4):
    return kit.tube("wire", "bronze", kit.spline(points, steps), radius, sides)


def serpents():
    parts = []
    for x, z, yaw, coils in ((-.42, 1.25, .55, 1.6), (.40, .45, -.75, 2.0), (-.30, -.65, 1.05, 1.7)):
        knots = []
        for i in range(15):
            t = i / 14
            along, across = (t - .5) * 1.9, .24 * math.sin(t * coils * 2 * math.pi)
            rise = .10 + .13 * max(0, math.sin(t * coils * 4 * math.pi)) + .26 * smooth(t, .84, 1)
            knots.append((x + math.cos(yaw) * across + math.sin(yaw) * along, rise, z - math.sin(yaw) * across + math.cos(yaw) * along, mix(.022, .085, smooth(t, 0, .35)) * (1 - .3 * smooth(t, .8, 1))))
        parts.append(limb(knots, 10, 4))
        tip = Vector(knots[-1][:3])
        ahead = (tip - Vector(knots[-3][:3])).normalized()
        ahead.y = .1
        parts.append(limb([(*tip, .060, .050), (*(tip + ahead * .09), .078, .052), (*(tip + ahead * .22), .030, .026)], 10, 4))
    return parts


# ---- bronze ----------------------------------------------------------------------
BASE, GROUND, LIFE = 7.60, 7.86, 1.78


def bronze_work():
    stand = at(0, GROUND, -.05, 0, LIFE)
    # The king is a head larger than life against his horse, to read from the square.
    seat = stand @ at(0, 1.62, .03, 0, 1.10) @ at(0, -1.62, -.03)
    body, skull = king()
    out = [
        fuse("horse", "bronze", place(horse(-1), stand), .024, 7200, 3),
        fuse("saddle", "bronze", place(saddle(), stand), .026, 1300, 1),
        fuse("king", "bronze", place(body, seat), .016, 7000, 2),
        fuse("face", "bronze", place(skull, seat), .0085, 2400, 1),
        fuse("serpents", "bronze", place(serpents(), at(0, GROUND - .02, 0, 0, 1.12)), .026, 1500, 1),
    ]
    loose = []
    grip = Vector((-.330, 1.965, .440))
    aim = Vector((0, .80, .42)).normalized()
    for a, b, r in ((-.24, .46, .0135), (.43, .50, .024), (-.26, -.22, .020)):
        loose.append(wire([tuple(grip + aim * mix(a, b, t / 2)) for t in range(3)], r, 8, 2))
    loose.append(kit.ellipsoid("orb", "bronze", grip + aim * .535, (.038, .038, .038), 10, 7))
    place(loose, at(0, 1.62, .03, 0, 1.10) @ at(0, -1.62, -.03))
    # Bridle, reins, breast strap and crupper.
    for s in (-1, 1):
        loose += [
            wire([(s * .060, 1.735, 1.400), (s * .150, 1.80, 1.12), (s * .215, 1.86, .80), (.085, 1.85, .47)], .011),
            wire([(s * .068, 1.735, 1.400), (s * .108, 1.93, 1.300), (s * .108, 2.12, 1.165), (0, 2.235, 1.105)], .012),
            wire([(s * .405, 1.36, .36), (s * .335, 1.28, .66), (s * .220, 1.20, .92), (0, 1.13, 1.015)], .020),
            wire([(s * .395, 1.40, -.36), (s * .370, 1.45, -.64), (s * .245, 1.50, -.95), (0, 1.52, -1.055)], .017),
            kit.ellipsoid("boss", "bronze", (s * .070, 1.735, 1.405), (.022, .036, .036), 8, 6),
        ]
    loose += [
        wire([(-.110, 2.115, 1.20), (-.060, 2.130, 1.285), (.060, 2.130, 1.285), (.110, 2.115, 1.20)], .012),
        wire([(-.080, 1.835, 1.345), (-.045, 1.850, 1.425), (.045, 1.850, 1.425), (.080, 1.835, 1.345)], .011),
        kit.ellipsoid("boss", "bronze", (0, 1.13, 1.035), (.052, .058, .026), 10, 7),
    ]
    place(loose, stand)
    plate = course("bronze", 2.55, 4.75, [(.06, 0), (.06, .08), (0, .14), (0, .26)], BASE)
    # Medallion on the river face: a laurelled profile in relief.
    disc = kit.lathe("disc", "bronze", [(1.0, -.02), (1.0, .05), (.955, .085), (.90, .050), (0, .075)], 40)
    place([disc], Matrix.Translation((0, 4.70, FACE)) @ Matrix.Diagonal((.74, .92, 1, 1)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    relief = [
        ball((-.02, 4.90, 0), (.215, .265, .115)),
        ball((-.10, 4.96, 0), (.225, .220, .110)),
        ball((.080, 4.77, 0), (.125, .125, .100)),
        limb([(.165, 5.00, 0, .035, .05), (.225, 4.90, 0, .038, .05), (.185, 4.862, 0, .030, .045)], 8, 4),
        ball((.165, 4.800, 0), (.040, .020, .060), 10),
        ball((.160, 4.755, 0), (.036, .020, .060), 10),
        ball((.140, 4.680, 0), (.055, .045, .070), 10),
        limb([(-.06, 4.78, 0, .115, .08), (-.07, 4.48, 0, .140, .08), (-.05, 4.30, 0, .30, .085), (-.04, 4.10, 0, .43, .07)], 14, 5),
        *(limb([(-.17 + .02 * k, 4.95 - k * .10, .03, .075, .05), (-.27, 4.89 - k * .10, .03, .065, .05), (-.24, 4.80 - k * .10, .03, .030, .03)], 8, 4) for k in range(3)),
        *(ball((-.24 + .058 * k, 5.045 + .055 * math.sin(k * .55), .045), (.050, .022, .045), 8, Matrix.Rotation(.75, 3, "Z")) for k in range(7)),
        limb([(-.40, 4.10, .05, .035), (-.12, 4.25, .07, .040), (.20, 4.38, .05, .030)], 8, 4),
    ]
    out.append(fuse("profile", "bronze", place(relief, Matrix.Translation((0, 0, FACE + .055))), .017, 1400, 1))
    return [*out, *loose, plate, disc]


# ---- stone -----------------------------------------------------------------------
STEP = 1.08
# Half depth of the shaft, where the river and arch faces lie.
WIDE, DEEP = 3.30, 4.70
FACE = DEEP / 2 + .06


def course(key, width, depth, profile, y=0.0, cap=True, grain=.95):
    """Rectangular masonry: (projection, height) rows swept round a width x depth block."""
    bm = bmesh.new()
    rings = []
    for out, h in profile:
        a, b = width / 2 + out, depth / 2 + out
        rings.append([bm.verts.new((x, y + h, z)) for x, z in ((-a, -b), (-a, b), (a, b), (a, -b))])
    for low, high in zip(rings, rings[1:]):
        for i in range(4):
            bm.faces.new((low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]))
    if cap:
        bm.faces.new(rings[-1])
    kit.face_outward(bm) if cap else None
    for f in bm.faces:
        out = f.calc_center_median()
        if cap and abs(f.normal.y) < .5 and f.normal.x * out.x + f.normal.z * out.z < 0:
            f.normal_flip()
        elif cap and f.normal.y < -.5 and f.calc_center_median().y > y + profile[-1][1] - 1e-4:
            f.normal_flip()
    # Extra vertices so baked shade falls off smoothly instead of over whole faces.
    for _ in range(3):
        long = [e for e in bm.edges if e.calc_length() > grain]
        if long:
            bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return kit.shade(kit.make_object("course", bm, [key]), 32)


def slab(x, y, z, w, h, d, bevel=.02):
    return kit.rounded_box("slab", "stone", (x, y, z), (w, h, d), bevel, 1)


def frame(half_w, half_h, y, turn, reach, width=.10, depth=.07):
    """Raised moulding round a panel on one face of the shaft."""
    out = []
    for w, h, x, dy in ((half_w * 2 + width, width, 0, half_h), (half_w * 2 + width, width, 0, -half_h), (width, half_h * 2 - width, half_w, 0), (width, half_h * 2 - width, -half_w, 0)):
        out.append(slab(x, y + dy, 0, w, h, depth, .025))
    return place(out, Matrix.Rotation(turn, 4, "Y") @ Matrix.Translation((0, 0, reach)))


def pedestal():
    # Three oval steps with rounded nosings, 15 m by 12.5 m.
    rows = []
    for radius, top in ((7.5, .36), (6.9, .72), (6.3, STEP)):
        rows += [(radius - .02, top - .36), (radius - .02, top - .10), (radius + .02, top - .07), (radius + .02, top - .025), (radius - .02, top)]
    steps = kit.lathe("steps", "stone", [*rows, (4.9, STEP), (3.2, STEP)], 64)
    out = place([steps], Matrix.Diagonal((1, 1, .833, 1)))
    # Base, group shelves and shaft.
    out.append(course("stone", 9.0, 6.1, [(.10, 0), (.10, .34), (.02, .42), (.02, .92), (.10, .98), (.13, 1.06), (.10, 1.14), (0, 1.18)], STEP))
    shelf = STEP + 1.18
    out.append(course("stone", 8.3, 5.3, [(.10, 0), (.10, .10), (0, .20), (0, .46), (.07, .52), (.07, .60), (0, .63)], shelf))
    foot = shelf + .63
    out.append(course("stone", WIDE, DEEP, [(.26, 0), (.26, .18), (.20, .26), (.09, .34), (.05, .42), (0, .46), (0, 3.62), (.05, 3.66), (.05, 3.74), (.02, 3.76), (.02, 3.92), (.12, 4.02), (.16, 4.12), (.34, 4.16), (.36, 4.36), (.42, 4.44), (.42, 4.52), (.22, 4.60), (.10, 4.63), (.10, BASE - foot)], foot, grain=.62))
    # Dentils tuck under the cornice.
    for i in range(15):
        for side in (-1, 1):
            out.append(slab((i - 7) * .235, foot + 4.075, side * (DEEP / 2 + .20), .12, .12, .16, 0))
    for i in range(21):
        for side in (-1, 1):
            out.append(slab(side * (WIDE / 2 + .20), foot + 4.075, (i - 10) * .235, .16, .12, .12, 0))
    # Clasping pilasters with moulded capitals.
    for x in (-1, 1):
        for z in (-1, 1):
            px, pz = x * (WIDE / 2 - .16), z * (DEEP / 2 - .16)
            out.append(slab(px, foot + 2.02, pz, .46, 3.16, .46, .03))
            for y, w, h in ((3.52, .54, .10), (3.42, .50, .07), (.52, .54, .14), (.63, .50, .08)):
                out.append(slab(px, foot + y, pz, w, h, w, .025))
    middle = foot + 2.02
    out += frame(1.02, 1.42, middle, math.pi, DEEP / 2 + .02)
    for side in (-1, 1):
        out += frame(1.62, 1.42, middle, side * math.pi / 2, WIDE / 2 + .02)
    out += river_face(middle)
    out += arch_face(middle)
    return out


def oval_leaves(cx, cy, rx, ry, z, count, size=1.0):
    parts = []
    for i in range(count):
        a = 2 * math.pi * i / count
        for lift in (-1, 1):
            r = 1 + lift * .038
            parts.append(ball((cx + math.cos(a) * rx * r, cy + math.sin(a) * ry * r, z), (.036 * size, .128 * size, .040), 8, Matrix.Rotation(a + lift * .55, 3, "Z")))
    return parts


def garland(points, z, radius):
    knots = [(x, y, z, radius * s, radius * s * .8) for x, y, s in points]
    path = kit.spline(knots, 5)
    parts = [limb(knots, 10, 5)]
    for i, (x, y, dz, r, _) in enumerate(path):
        for k in range(3):
            a = i * 1.3 + k * 2.1
            parts.append(ball((x + math.cos(a) * r * .75, y + math.sin(a) * r * .75, dz + r * .45), r * .52, 8))
    return parts


def river_face(middle):
    """Laurel frame round the medallion, the crowned arms of Portugal and a swag."""
    z = DEEP / 2
    ring = [(math.cos(a / 40 * 2 * math.pi) * .84, 4.70 + math.sin(a / 40 * 2 * math.pi) * 1.03, z + .02, .070) for a in range(41)]
    parts = [limb(ring, 10, 1, Vector((0, 0, 1))), *oval_leaves(0, 4.70, .97, 1.17, z + .035, 30)]
    crest = 6.10
    parts += [
        limb([(0, crest - .25, z + .03, .03, .05), (0, crest - .16, z + .04, .15, .07), (0, crest - .02, z + .04, .205, .08), (0, crest + .12, z + .04, .205, .08)], 16, 4),
        # Crown: a jewelled band, five arches and an orb.
        limb([(-.22, crest + .175, z + .04, .034, .07), (.22, crest + .175, z + .04, .034, .07)], 10, 2, Vector((0, 1, 0))),
        *(limb([(i * .098, crest + .19, z + .05, .024), (i * .135, crest + .30, z + .06, .026), (i * .060, crest + .385, z + .05, .022), (0, crest + .37, z + .05, .020)], 8, 4) for i in range(-2, 3)),
        ball((0, crest + .415, z + .05), (.036, .036, .036), 8),
        *(ball((x, crest + y, z + .112), (.028, .034, .022), 8) for x, y in ((0, .06), (-.08, -.03), (0, -.03), (.08, -.03), (0, -.12))),
    ]
    for s in (-1, 1):  # Laurel sprays either side of the shield.
        for k in range(7):
            t = k / 6
            parts.append(ball((s * (.29 + .09 * math.sin(t * 2.6)), crest - .26 + .46 * t, z + .03), (.036, .078, .040), 8, Matrix.Rotation(-s * (1.0 - 1.1 * t), 3, "Z")))
    parts += garland([(-1.16, 3.62, .55), (-.62, 3.33, 1.05), (0, 3.24, 1.25), (.62, 3.33, 1.05), (1.16, 3.62, .55)], z + .04, .100)
    for s in (-1, 1):
        parts.append(limb([(s * 1.16, 3.72, z + .03, .070), (s * 1.18, 3.46, z + .03, .055), (s * 1.14, 3.22, z + .02, .018)], 8, 4))
    return [fuse("arms", "stone", parts, .021, 3000, 1)]


def arch_face(middle):
    """Low relief towards the arch: Generosity raising a kneeling city."""
    z = -DEEP / 2
    flat = Matrix.Translation((0, 0, z - .02)) @ Matrix.Diagonal((1, 1, .36, 1)) @ Matrix.Rotation(math.pi, 4, "Y")
    lady, face = draped(((-.33, 1.16, .10), (-.47, .98, .16)), ((.32, 1.52, .04), (.42, 1.76, .06)))
    parts = place(lady + face, at(-.26, middle - 1.24, 0, .5, 1.18))
    lady, face = draped(((-.30, 1.22, .12), (-.20, 1.38, .30)), ((.28, 1.22, .14), (.16, 1.40, .30)))
    parts += place(lady + face, at(.50, middle - 1.24, 0, -1.1, .80, .10))
    for x, w, h in ((-.86, .22, 1.7), (-.62, .20, 1.3), (.86, .20, 1.5)):  # The rising city behind.
        parts.append(kit.rounded_box("house", "clay", (x, middle - 1.3 + h / 2, -.10), (w, h, .16), .01, 1))
    parts.append(kit.rounded_box("ground", "clay", (0, middle - 1.28, 0), (1.96, .16, .30), .03, 1))
    place(parts, flat)
    return [fuse("relief", "stone", parts, .018, 3000, 1)]


def group(side):
    """Flank group: +X leads an elephant with Fame, -X a horse with Triumph."""
    base = STEP + 1.18 + .60
    x = side * 2.98
    parts = []
    # Broken rock under the whole company.
    for i in range(26):
        t = i / 25
        z = mix(-2.25, 2.25, t)
        r = .34 + .12 * math.sin(i * 2.7)
        parts.append(ball((x + side * (.10 + .55 * math.sin(i * 1.7)), base + .02, z), (r * 1.25, .20 + .07 * math.sin(i * 3.1), r), 10, Matrix.Rotation(i * .8, 3, "Y")))
    parts.append(kit.rounded_box("bed", "clay", (x, base + .02, 0), (2.05, .22, 4.8), .08, 2))
    ground = base + .17
    loose, faces = [], []
    if side > 0:
        # The elephant swings his head clear of the figure that leads him.
        parts += place(elephant(1), at(x - .06, ground, -.78, .16, 1.02))
        # Fame sounds her trumpet and gathers her robe.
        body, face = draped(((-.300, 1.480, .160), (-.150, 1.625, .300)), ((.330, 1.180, .060), (.300, .930, .190)), .10, 1)
        stand = at(x - .42, ground + .02, 1.78, .50, 1.40)
        horn = kit.tube("horn", "stone", [(-.012, 1.632, .150), (-.110, 1.655, .290), (-.260, 1.700, .530), (-.345, 1.726, .670), (-.395, 1.741, .750), (-.430, 1.752, .806)], lambda t: (.011, .012, .017, .028, .050, .088)[round(t * 5)], 12)
        loose += place([horn], stand)
        man = at(x + .62, ground - .03, .40, .22, 1.12)
    else:
        parts += place(horse(-1, .22, -1), at(x + .08, ground, -.60, -.14, 1.34))
        # Triumph raises a palm and holds the bridle.
        body, face = draped(((-.330, 1.200, .070), (-.330, 1.330, .290)), ((.300, 1.560, .050), (.270, 1.830, .110)), .15, -1)
        stand = at(x + .40, ground + .02, 1.76, -.42, 1.40)
        palm = [(.285, 1.62, .110, .016), (.262, 1.98, .120, .016), (.190, 2.28, .095, .013), (.050, 2.52, .030, .006)]
        spine = kit.spline(palm, 6)
        leaves = [limb(palm, 6, 4)]
        for i, (px, py, pz, _) in enumerate(spine[5:], 5):
            reach = .25 * math.sin(math.pi * mix(.22, .96, (i - 5) / (len(spine) - 6))) + .04
            for s in (-1, 1):
                leaves.append(limb([(px, py, pz, .010, .008), (px + s * reach * .55, py + reach * .52, pz + .010, .021, .008), (px + s * reach, py + reach * .72, pz - .025, .003, .003)], 4, 2, Vector((0, 1, 0))))
        for leaf in leaves:
            leaf.data.materials[0] = kit.material("stone")
            kit.shade(leaf, 60)
        loose += place(leaves, stand)
        man = at(x - .62, ground - .03, .44, -.20, 1.12) @ Matrix.Diagonal((-1, 1, 1, 1))
    parts += place(body, stand)
    faces.append(fuse("face", "stone", place(face, stand), .0095, 1300, 1))
    body, face = fallen()
    parts += place(body, man)
    faces.append(fuse("face", "stone", place(face, man), .0095, 1100, 1))
    if side < 0:
        # A captured standard leans on the rocks behind.
        parts.append(limb([(x - .30, ground, -1.70, .034), (x - .55, ground + 1.55, -1.98, .030)], 8, 2))

        def colours(u, v):
            top = Vector((x - .53, ground + 1.46, -1.96))
            return top + Vector((-.10 * u - .05 * math.sin(v * 9), -.92 * u - .16 * v, .62 * v + .05 * math.sin(u * 8)))

        parts.append(drape(colours, .06, 12, 14))
    return [fuse("group", "stone", parts, .0205, 9600, 2, .006), *faces, *loose]


# ---- finish ----------------------------------------------------------------------
def weather(objects):
    """Bake occlusion into vertex colours, then streak the bronze and soil the stone."""
    vertices, triangles = [], []
    for obj in objects:
        if obj.name.startswith("wire"):
            continue  # Straps are too thin to shade their neighbours.
        base = len(vertices)
        vertices += [v.co.copy() for v in obj.data.vertices]
        obj.data.calc_loop_triangles()
        triangles += [tuple(base + i for i in t.vertices) for t in obj.data.loop_triangles]
    tree = BVHTree.FromPolygons(vertices, triangles)
    rays = []
    for i in range(40):  # Cosine-weighted hemisphere, golden-angle spiral.
        r = math.sqrt((i + .5) / 40)
        a = i * 2.39996
        rays.append((r * math.cos(a), r * math.sin(a), math.sqrt(1 - r * r)))
    for obj in objects:
        metal = obj.data.materials[0].name == "bronze"
        layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for i, v in enumerate(obj.data.vertices):
            n = v.normal
            u = (X_AXIS if abs(n.x) < .8 else Vector((0, 1, 0))).cross(n).normalized()
            w = n.cross(u)
            blocked = 0.0
            for a, b, c in rays:
                hit = tree.ray_cast(v.co + n * .012, u * a + w * b + n * c, 1.1)
                if hit[0] is not None:
                    blocked += 1 - .75 * hit[3] / 1.1
            open_sky = 1 - blocked / len(rays)
            p = v.co
            rain = noise.noise(Vector((p.x * 5.5, p.y * .8, p.z * 5.5)))
            blotch = noise.noise(p * 1.6)
            if metal:
                # Rain washes the upper faces to verdigris; hollows stay near black.
                t = smooth(open_sky, .22, .95) * (.60 + .40 * smooth(n.y, -.7, .6))
                t = max(0, min(1, t + .16 * rain + .10 * blotch))
                colour = [mix(a, b, t) for a, b in zip(METAL, PATINA)]
            else:
                t = smooth(open_sky, .12, .88)
                t *= 1 - .20 * max(0, rain) - .10 * max(0, blotch) - .13 * smooth(-n.y, .2, .9)
                colour = [mix(a, b, t) for a, b in zip(GRIME, LIOZ)]
            layer.data[i].color = (*colour, 1)
    return objects


def distant(objects, triangles):
    """A light casting for the far side of the square, on the same paint."""
    total = sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)
    out = []
    for key in ("stone", "bronze"):
        bm = bmesh.new()
        for obj in objects:
            if obj.data.materials[0].name == key and not obj.name.startswith(("wire", "boss")):
                bm.from_mesh(obj.data)
        far = kit.make_object(f"{key}-far", bm, [f"{key}-far"])
        thin = far.modifiers.new("thin", "DECIMATE")
        thin.ratio = triangles / total
        kit.apply_modifiers(far)
        far.hide_render = True
        out.append(kit.shade(far, 55))
    return out


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    kit.material("clay")
    stone = pedestal() + group(-1) + group(1)
    bronze = bronze_work()
    parts = weather(stone + bronze)
    kit.export(out, parts + distant(parts, 9000), colours=True)
    if shot != "-":
        kit.preview(
            shot, parts,
            [(11, 4.5, 17), (8.8, 5.0, 5.4), (-8.8, 5.0, 5.4), (2.6, 11.9, 5.0), (-6.5, 11, 1.5), (-5, 6, -11), (0, 5.4, 8), (11.5, 5.2, -.5)],
            [(0, 7, 0), (2.7, 4.3, .2), (-2.7, 4.3, .2), (0, 12.0, .3), (0, 10.6, 0), (0, 6.5, 0), (0, 4.9, 2), (2.6, 4.4, -.2)],
            (1000, 900), 42, {"stone": ((1, 1, 1), .85, 0), "bronze": ((1, 1, 1), .45, .3)},
        )
