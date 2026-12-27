"""The courier's head, hair and hands, in the rig's bone spaces.

`head`, `eye` and `hair` use head-bone space; `hand` is the +X arm in forearm
space and is mirrored by the game. Vertex colours are linear multipliers of
the skin or hair tint, except on `eye`, where they are absolute. Original
sculpt: no scan, photograph or base mesh was used. `cast.py` reshapes the same
head for the other playable characters."""

import math
import random
import sys
from types import SimpleNamespace

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit
from kit import mix, smooth


def curve(table):
    """Monotone-ish cubic lookup through (key, value) pairs."""
    table = sorted(table)

    def at(x):
        x = max(table[0][0], min(table[-1][0], x))
        i = max(i for i, (k, _) in enumerate(table) if k <= x)
        i = min(i, len(table) - 2)
        p = [table[max(0, min(len(table) - 1, i + k))] for k in (-1, 0, 1, 2)]
        span = p[2][0] - p[1][0]
        t = (x - p[1][0]) / span
        m1 = (p[2][1] - p[0][1]) / max(1e-6, p[2][0] - p[0][0]) * span
        m2 = (p[3][1] - p[1][1]) / max(1e-6, p[3][0] - p[1][0]) * span
        t2, t3 = t * t, t * t * t
        return (2 * t3 - 3 * t2 + 1) * p[1][1] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p[2][1] + (t3 - t2) * m2

    return at


FRONT = curve([(-.110, .040), (-.105, .066), (-.097, .081), (-.086, .0865), (-.074, .0825), (-.060, .0855), (-.046, .0855), (-.030, .084), (-.010, .082), (.008, .0815), (.024, .0895), (.045, .0905), (.070, .084), (.092, .069), (.110, .047), (.121, .026), (.126, .006)])
BACK = curve([(-.110, .012), (-.100, .026), (-.080, .044), (-.050, .064), (-.020, .083), (.020, .097), (.055, .096), (.085, .082), (.108, .055), (.121, .028), (.126, .006)])
WIDTH = curve([(-.110, .018), (-.104, .031), (-.092, .0425), (-.075, .0530), (-.055, .0605), (-.030, .0670), (0, .072), (.030, .0755), (.058, .0745), (.085, .063), (.106, .043), (.120, .021), (.126, .005)])
NOSE = curve([(-.052, 0), (-.047, .001), (-.0435, .007), (-.039, .0165), (-.033, .0215), (-.026, .0205), (-.015, .0145), (-.002, .0085), (.010, .0035), (.022, 0)])
EYE = Vector((.0312, .0045, -.0668))
EYE_R = .0122

# What differs from face to face. Every factor is 1 on the courier.
RUI = dict(jaw=1, chin=1, wide=1, nose=1, alae=1, bridge=1, brow=1, cheek=1, hollow=1, lips=1, lip=(.80, .52, .52), beard=1, flush=1, ear=1, open=1, lash=(.20, .62), stroke=1, arch=0, comb=1)
FACE = SimpleNamespace(**RUI)


def become(face):
    vars(FACE).update(face)


def gauss(x, y, rx, ry):
    return math.exp(-((x / rx) ** 2) - (y / ry) ** 2)


def width(y):
    return WIDTH(y) * FACE.wide * mix(FACE.jaw, 1, smooth(y, -.095, -.015))


def skull(a, y):
    """Bare head at azimuth a (0 = face, pi = back) with facial landmarks."""
    s, c = math.sin(a), math.cos(a)
    x = width(y) * math.copysign(abs(s) ** (.84 if c > 0 else .96), s)
    z = -FRONT(y) * mix(FACE.chin, 1, smooth(y, -.090, -.050)) * abs(c) ** .92 if c > 0 else BACK(y) * abs(c) ** .96
    if c > 0:
        face = smooth(c, .1, .55)
        ax = abs(x)
        out = 0.0
        out -= .0068 * gauss(ax - .031, y - .0045, .0175, .0110)  # sockets
        out += .0032 * FACE.cheek * gauss(ax - .046, y + .021, .017, .012)  # cheekbones
        out += .0022 * FACE.brow * gauss(ax - .027, y - .0235, .018, .0055)  # brow
        out -= .0024 * FACE.hollow * gauss(ax - .043, y + .055, .012, .018)  # below the cheek
        bridge = mix(.0098, .0062, smooth(y, -.035, .008)) * FACE.bridge
        out += NOSE(y) * FACE.nose * math.exp(-abs(ax / bridge) ** 2.3)
        out += .0085 * FACE.alae * gauss(ax - .0118, y + .0375, .0052, .0052)  # alae
        out -= .0020 * gauss(ax - .0195, y + .044, .005, .009)  # nasolabial
        out -= .0016 * gauss(ax, y + .0505, .0032, .0035)  # philtrum
        lip = max(0, 1 - (ax / .0255) ** 2) ** .7
        bow = .0011 * math.exp(-((ax - .0065) / .005) ** 2)
        out += lip * .0042 * FACE.lips * math.exp(-(((y + .0572 - bow) / .0036) ** 2))
        out += lip * .0052 * FACE.lips * math.exp(-(((y + .0668) / .0044) ** 2))
        out -= max(0, 1 - (ax / .028) ** 2) * .0046 * math.exp(-(((y + .0616) / .0015) ** 2))
        z -= out * face
    return Vector((x, y, z))


def tone(a, p):
    """Painted colour relative to the skin tint."""
    x, y, z = abs(p.x), p.y, p.z
    r = g = b = 1.0
    front = smooth(-z, .03, .07)
    lip = max(0, 1 - (x / .0245) ** 4) * smooth(y, -.0725, -.0690) * (1 - smooth(y, -.0555, -.0535)) * front
    r, g, b = (mix(1, k, lip) for k in FACE.lip)
    line = max(0, 1 - (x / .025) ** 4) * math.exp(-(((y + .0616) / .0011) ** 2)) * front
    flush = .5 * gauss(x - .044, y + .026, .018, .014) * front + .6 * gauss(x, y + .032, .011, .009) * front
    flush *= FACE.flush
    g, b = g * (1 - .14 * flush), b * (1 - .13 * flush)
    beard = smooth(-y, .040, .075) * (1 - lip) * smooth(-z, -.01, .03) * FACE.beard
    r, g, b = r * (1 - .16 * beard), g * (1 - .13 * beard), b * (1 - .10 * beard)
    dark = .52 * line
    dark += .22 * gauss(x - .031, y - .006, .017, .012) * front
    nostril = gauss(x - .0062, y + .0435, .0034, .0022) * smooth(-z, .083, .088)
    dark += .75 * nostril
    dark += .25 * smooth(-y, .090, .108)
    keep = 1 - min(.85, dark)
    return (r * keep, g * keep, b * keep)


def paint(obj, colours):
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(colours):
        layer.data[i].color = (*c, 1)
    return obj


def head(count=54, columns=50):
    # Rows gather around the mouth, nose and eyes; columns gather on the face.
    density = lambda y: 1 + 3.6 * math.exp(-(((y + .0615) / .010) ** 2)) + 1.5 * math.exp(-(((y + .036) / .012) ** 2)) + 1.0 * math.exp(-(((y - .006) / .018) ** 2))
    fine = [mix(-.1098, .1258, i / 4000) for i in range(4001)]
    total = [0]
    for y in fine[1:]:
        total.append(total[-1] + density(y))
    rows, j = [], 0
    for i in range(count + 1):
        while j < 4000 and total[j] < total[-1] * i / count:
            j += 1
        rows.append(fine[j])
    angles = []
    for k in range(columns):
        t = 2 * math.pi * k / columns - math.pi
        angles.append(t - .60 * math.sin(t))
    vertices, faces, colours = [], [], []
    for y in rows:
        for a in angles:
            p = skull(a, y)
            vertices.append(p)
            colours.append(tone(a, p))
    for i in range(count):
        for k in range(columns):
            a, b = i * columns + k, i * columns + (k + 1) % columns
            faces.append((a, b, b + columns, a + columns))
    for ring, y in ((0, -.1100), (count, .1262)):
        centre = sum((vertices[ring * columns + k] for k in range(columns)), Vector()) / columns
        centre.y = y
        vertices.append(centre)
        colours.append((.8, .8, .8))
        for k in range(columns):
            faces.append((len(vertices) - 1, ring * columns + k, ring * columns + (k + 1) % columns))
    obj = kit.make_object("head", (vertices, faces), ["head"])
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    kit.face_outward(bm)
    bm.to_mesh(obj.data)
    bm.free()
    return kit.shade(paint(obj, colours), 180)


def ears():
    for side in (-1, 1):
        def shell(u, v):
            """A cupped disc: helix rim, hollow concha and a soft lobe."""
            r, a = u, 2 * math.pi * v
            c, s = math.cos(a), math.sin(a)
            tall = .0315 if s > 0 else .0285
            wide = .0185 * (1 - .22 * smooth(-s, .2, 1))
            rim = math.exp(-(((r - .86) / .13) ** 2))
            bowl = math.exp(-((r / .52) ** 2))
            depth = .0062 * rim - .0058 * bowl + .0030 * math.exp(-(((r * s - .30) / .16) ** 2)) * (r < .75) - .0100 * smooth(r, .90, 1)
            return Vector((depth, r * s * tall, r * c * wide)) * FACE.ear

        turn = Matrix.Rotation(side * -.34, 3, "Y") @ Matrix.Rotation(.13, 3, "X")
        colours = []

        def place(u, v):
            p = shell(max(u, 1e-3), v)
            colours.append([1 - .34 * math.exp(-((u / .5) ** 2)) + 0 * k for k in range(3)])
            colours[-1][1] *= .95
            colours[-1][2] *= .95
            q = turn @ Vector((side * p.x, p.y, p.z))
            return q + Vector((side * .0775 * FACE.wide, -.003, .012))

        obj = kit.grid("ear", "head", 7, 16, place, (side, 0, 0))
        yield paint(obj, colours)


def eyes():
    for side in (-1, 1):
        centre = Vector((side * EYE.x, EYE.y, EYE.z))
        # Pole towards -Z; doubled rings keep the iris and pupil edges crisp.
        rings = [(0, (.004, .004, .004)), (10.5, (.004, .004, .004)), (10.8, (.10, .045, .016)), (19, (.155, .075, .028)), (25.5, (.045, .020, .010)), (27, (.62, .56, .50)), (50, (.66, .60, .54)), (95, (.50, .42, .37))]
        vertices, faces, colours = [], [], []
        for angle, colour in rings:
            for k in range(20):
                a, t = 2 * math.pi * k / 20, math.radians(angle)
                bulge = 1 + .035 * math.exp(-((angle / 24) ** 4))
                vertices.append(centre + EYE_R * bulge * Vector((math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), -math.cos(t))))
                colours.append(colour)
        for i in range(len(rings) - 1):
            for k in range(20):
                a, b = i * 20 + k, i * 20 + (k + 1) % 20
                faces.append((a, a + 20, b + 20, b))
        # A fixed catchlight, so the eyes live in open shade too.
        spot = len(vertices)
        for k in range(8):
            a, t, up = 2 * math.pi * k / 8, math.radians(3.2), math.radians(11)
            d = Vector((math.sin(-side * .0 + .12) + t * math.cos(a), math.sin(up) + t * math.sin(a), -math.cos(up))).normalized()
            vertices.append(centre + EYE_R * 1.045 * d)
            colours.append((1, 1, 1))
        faces.append(tuple(range(spot, spot + 8)))
        obj = kit.make_object("eye", (vertices, faces), ["eye"])
        for p in obj.data.polygons:
            if p.normal.dot(p.center - centre) < 0:
                p.flip()
        yield kit.shade(paint(obj, colours), 180)
        for upper in (True, False):
            shades = []

            def lid(u, v):
                az = mix(-90, 90, v)
                almond = max(0, 1 - (az / 66) ** 2)
                edge = (17 * FACE.open if upper else -15) * almond + (-side * az / 66) * -1.5
                far = 78 if upper else -78
                el = mix(edge, far, u ** 1.2)
                r = EYE_R * (1.075 + (.05 if upper else .015) * math.sin(math.pi * min(1, u * 1.8)) - .34 * smooth(u, .38 if upper else .55, 1))
                if u == 0:
                    r = EYE_R * 1.012
                lash = u <= .13
                k = FACE.lash[0 if upper else 1] if lash else .88
                k = mix(k, 1, smooth(u, .3, .8))
                shades.append((k, k * .97, k * .96))
                e, z = math.radians(el), math.radians(az)
                return centre + r * Vector((math.cos(e) * math.sin(z), math.sin(e), -math.cos(e) * math.cos(z)))

            yield paint(kit.grid("lid", "head", 5, 12, lid, (0, 0, -1)), shades)


HAIRLINE = curve([(0, .066), (24, .068), (42, .060), (54, .040), (66, .030), (76, -.004), (88, -.008), (97, .022), (112, .024), (126, -.012), (145, -.046), (180, -.054)])


def scalp(a, y, lift):
    e = 1e-3
    p = skull(a, y)
    n = (skull(a + e * 8, y) - p).cross(skull(a, min(.1255, y + e)) - p)
    if n.length < 1e-12:
        n = Vector((0, 1, 0))
    n.normalize()
    if n.dot(p - Vector((0, .01, 0))) < 0:
        n = -n
    return p + n * lift


def hair():
    rng = random.Random(28)
    thickness = lambda a, y: mix(.0050, .0125, smooth(y, .02, .10)) + .004 * smooth(math.cos(a), .3, .9) * smooth(y, .05, .09)
    shades = []

    def cap(u, v):
        a = 2 * math.pi * v - math.pi
        line = HAIRLINE(abs(math.degrees(a))) - .006
        y = mix(line, .1255, u)
        lift = mix(-.004, thickness(a, y), smooth(u, 0, .16))
        shades.append([mix(.62, .85, smooth(u, 0, .3))] * 3)
        return scalp(a, y, lift)

    yield paint(kit.grid("cap", "hair", 12, 30, cap, (0, 1, 0)), shades)

    # Locks flow forward from the crown, then comb down at the sides and nape.
    crown = Vector((.012, 0, .040))
    for row in range(8):
        for k in range(21):
            a = 2 * math.pi * (k + .5 * (row % 2) + rng.uniform(-.25, .25)) / 21 - math.pi
            t = (row + rng.uniform(.1, .9)) / 8
            line = HAIRLINE(abs(math.degrees(a)))
            y = mix(line + .010, .1215, t ** .82)
            if abs(math.degrees(a)) > 75 and abs(math.degrees(a)) < 108 and y < .03:
                continue
            length = mix(.026, .054, smooth(y, .02, .09)) * rng.uniform(.8, 1.2)
            top = smooth(y, .055, .105)
            path, position, angle = [], y, a
            for i in range(4):
                f = i / 3
                arch = thickness(angle, position) + .0022 * math.sin(math.pi * min(1, f * 1.15)) + rng.uniform(-.0006, .0006)
                path.append(scalp(angle, position, arch - .0035 * f - .0022))
                p = skull(angle, position)
                heading = Vector((p.x - crown.x, 0, p.z - crown.z)).normalized()
                # On top the fringe sweeps towards the forehead and a little left.
                sweep = (heading * .55 + Vector((.32, 0, -1.0)) * top).normalized()
                step = length / 3
                target = p + Vector((sweep.x * step, -step * mix(1.0, .30, top), sweep.z * step))
                position = max(line - .004, min(.1235, target.y))
                angle = math.atan2(target.x, -target.z) if abs(target.x) + abs(target.z) > .006 else angle
            width = mix(.0046, .0070, top) * rng.uniform(.85, 1.2)
            lock = kit.tube("lock", "hair", path, lambda t, w=width: w * max(.10, math.sin(math.pi * min(1, .28 + .72 * t)) ** .7), 3)
            shade = rng.uniform(.78, 1.12)
            yield paint(lock, [[shade * (1 + .10 * (v.co.y > .10))] * 3 for v in lock.data.vertices])


def brows():
    for side in (-1, 1):  # Short overlapping strokes along the ridge.
        for k in range(10):
            t = k / 9
            x = mix(.0125, .0505, t)
            y = .0235 + (.0050 + FACE.arch) * math.sin(math.pi * min(1, t * .78 + .12)) - .0045 * t ** 3
            root = Vector((x, y - .0022, 0))
            tip = Vector((x + .0062, y + mix(.0030, -.0006, t) * FACE.comb, 0))
            points = []
            for f in (0, .5, 1):
                q = root.lerp(tip, f)
                a = math.asin(min(.98, (q.x / width(q.y)) ** (1 / .84)))
                points.append(skull(side * a, q.y) + Vector((side * .0004, 0, -.0006)))
            stroke = kit.tube("brow", "hair", points, lambda f: .0016 * FACE.stroke * (1 - .55 * f), 3)
            yield paint(stroke, [[.75] * 3 for _ in stroke.data.vertices])


def hand(ratio=.045):
    pieces = []
    pieces.append(kit.rounded_box("palm", "hand", (0, -.309, .001), (.030, .092, .080), .0135, 4))
    for v in pieces[0].data.vertices:  # Narrow towards the wrist.
        v.co.z *= mix(1.0, .72, smooth(v.co.y, -.32, -.265))
    pieces.append(kit.tube("wrist", "hand", [(0, y, .001) for y in (-.214, -.24, -.262, -.285)], lambda t: mix(.0235, .0205, math.sin(math.pi * t)), 14))
    pieces.append(kit.ellipsoid("heel", "hand", (-.006, -.292, -.018), (.0145, .030, .018)))
    for z, length, curl, r in ((-.0285, .070, 9, .0088), (-.0095, .078, 13, .0090), (.0095, .072, 17, .0086), (.0275, .056, 21, .0077)):
        p, angle, path = Vector((0, -.338, z)), 0, []
        for joint, share in enumerate((.12, .44, .28, .20)):
            angle += math.radians(curl * (1.0, 1.5, 1.9, 1.3)[joint])
            step = Vector((-math.sin(angle), -math.cos(angle), z * .9 * .12)) * length * share
            for f in range(4):
                path.append(p + step * f / 4)
            p = p + step
        path.append(p)
        pieces.append(kit.tube("finger", "hand", path, lambda t, r=r: r * (1 - .20 * t) * (1 + .05 * math.cos(t * 17)), 12))
        pieces.append(kit.ellipsoid("tip", "hand", p, (r * .80,) * 3, 12, 8))
    thumb = [Vector(p) for p in ((-.004, -.284, -.026), (-.010, -.304, -.042), (-.016, -.327, -.051), (-.022, -.348, -.054))]
    path = [Vector(p) for p in kit.spline([tuple(p) for p in thumb], 4)]
    pieces.append(kit.tube("thumb", "hand", path, lambda t: mix(.0125, .0088, t), 12))
    pieces.append(kit.ellipsoid("tip", "hand", path[-1], (.0088,) * 3, 12, 8))
    bm = bmesh.new()
    for piece in pieces:
        bm.from_mesh(piece.data)
        bpy.data.objects.remove(piece)
    obj = kit.make_object("hand", bm, ["hand"])
    fuse = obj.modifiers.new("fuse", "REMESH")
    fuse.mode, fuse.voxel_size, fuse.use_smooth_shade = "VOXEL", .0024, True
    ease = obj.modifiers.new("ease", "SMOOTH")
    ease.factor, ease.iterations = .5, 3
    thin = obj.modifiers.new("thin", "DECIMATE")
    thin.ratio = ratio
    kit.apply_modifiers(obj)
    if not obj.data.materials:
        obj.data.materials.append(kit.material("hand"))
    colours = []
    for v in obj.data.vertices:
        knuckle = max(gauss(v.co.y + .343, v.co.z - z, .008, .008) for z in (-.0285, -.0095, .0095, .0275)) * smooth(v.co.x, 0, .010)
        crease = .14 * smooth(-v.co.x, 0, .014)
        k = 1 - .10 * knuckle - crease
        colours.append((k, k * (1 - .06 * knuckle), k * (1 - .06 * knuckle)))
    return kit.shade(paint(obj, colours), 180)


SKIN = {"rui": (.51, .25, .15), "amelia": (.57, .31, .19), "ines": (.61, .35, .23)}
HAIR = {"rui": (.030, .022, .016), "amelia": (.080, .038, .020), "ines": (.016, .011, .010)}
TINTS = {"head": ((1, 1, 1), .5, 0), "hair": ((1, 1, 1), .55, 0), "eye": ((1, 1, 1), .08, 0), "hand": ((1, 1, 1), .5, 0), "cap": ((1, 1, 1), .8, 0), "flower": ((1, 1, 1), .8, 0)}


def stage(who, objects):
    """Tint a preview roughly as the game does and lift it off the floor."""
    for obj in objects:
        key = obj.data.materials[0].name.split("-")[-1]
        scale = {"head": SKIN[who], "hand": SKIN[who], "hair": HAIR[who]}.get(key, (1, 1, 1))
        for item in obj.data.color_attributes["Col"].data:
            item.color = (*(c * s for c, s in zip(item.color, scale)), 1)
        for v in obj.data.vertices:
            v.co.y += .3


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    face = [head(), *ears(), *eyes(), *hair(), *brows()]
    fist = hand()
    kit.export(out, [*face, fist], colours=True)
    if shot != "-":
        for v in fist.data.vertices:
            v.co += Vector((.13, .30, 0))
        everything = [*face, fist]
        stage("rui", everything)
        kit.preview(shot, everything, [(.02, .31, -.62), (-.46, .34, -.42), (.36, .36, .52)], (.0, .30, 0), (900, 900), 62, TINTS)
