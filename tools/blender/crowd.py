"""One instanced pedestrian: every garment, hairstyle and accessory variant.

Material names are "part_joint_side". The game turns them into the attributes
its pose shader bends around, and hides variants per person. Keep the anchors:
hip y 0.93, knee band 0.42-0.60, shoulder y 1.42, elbow band 0.99-1.15, and the
right palm near (0.229, 0.78, 0). Vertex colours multiply the part's tint."""

import math
import sys

import bpy
from mathutils import Matrix, Vector

import kit
import player
from kit import mix, smooth
from player import EYE, HAIRLINE, gauss, skull

COAT, TROUSERS, SKIN, HAIR, SHOES, COLLAR, BAG, TRIM, HAT = range(9)
PHONE, SCREEN, LENS, LIPS, BROW, EYES, FOREARM, CUFF, CHEST = range(9, 18)
LONG, BUN, BEARD, SOLE, GLASSES = range(18, 23)

HEAD = Vector((0, 1.648, -.006))
HEAD_SCALE = 1.03


def piece(obj, part, joint=0, side=0, tone=None):
    """Name the part and make sure it carries a tone."""
    key = f"{part}_{joint}_{side}"
    obj.data.materials.clear()
    obj.data.materials.append(kit.material(key))
    for polygon in obj.data.polygons:
        polygon.material_index = 0
    layer = obj.data.color_attributes.get("Col")
    if layer is None:
        layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for item in layer.data:
            item.color = (1, 1, 1, 1)
    if tone:
        for vertex, item in zip(obj.data.vertices, layer.data):
            k = tone(vertex.co)
            item.color = (*(c * k for c in item.color[:3]), 1)
    return obj


def loft(rows, sides, shape=None, caps=(True, True)):
    """Superellipse sections: (y, half width, half depth, z, x, power)."""
    vertices, faces = [], []
    for row in rows:
        y, w, d, z, x, power = (*row, *(0, 0, 2)[len(row) - 3:])
        for k in range(sides):
            a = 2 * math.pi * k / sides
            s, c = math.sin(a), math.cos(a)
            p = Vector((
                x + w * math.copysign(abs(s) ** (2 / power), s),
                y,
                z + d * math.copysign(abs(c) ** (2 / power), c),
            ))
            vertices.append(shape(p) if shape else p)
    for i in range(len(rows) - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    if rows[0][0] > rows[-1][0]:
        faces = [tuple(reversed(f)) for f in faces]
    down, up = tuple(reversed(range(sides))), tuple(range(len(vertices) - sides, len(vertices)))
    if rows[0][0] > rows[-1][0]:
        down, up = tuple(reversed(down)), tuple(reversed(up))
    if caps[0]:
        faces.append(down)
    if caps[1]:
        faces.append(up)
    return kit.shade(kit.make_object("loft", (vertices, faces), ["skin"]), 70)


# ---- torso ------------------------------------------------------------------
def cloth(p):
    """Chest, shoulder blades and a few soft folds above the waist."""
    x, y, z = p
    if z < 0:
        z -= .010 * gauss(abs(x) - .066, y - 1.335, .062, .060)
    else:
        z += .008 * gauss(abs(x) - .085, y - 1.33, .055, .075)
        z -= .005 * gauss(x, y - 1.26, .022, .14)
    y -= .036 * smooth(abs(x), .06, .19) * smooth(y, 1.40, 1.48)
    fold = .0032 * math.sin(y * 74 + abs(x) * 26 + (1 if z > 0 else 0)) * math.exp(-(((y - 1.02) / .10) ** 2))
    r = math.hypot(x, z) or 1
    return Vector((x + x / r * fold, y, z + z / r * fold))


def coat_tone(p):
    armpit = gauss(abs(p.x) - .175, p.y - 1.33, .035, .09)
    crease = .5 + .5 * math.sin(p.y * 74 + abs(p.x) * 26)
    return 1 - .24 * armpit - .13 * crease * math.exp(-(((p.y - 1.02) / .10) ** 2)) - .14 * (1 - smooth(p.y, .845, .90))


TORSO = [
    (.842, .168, .114, .004, 0, 2.4), (.848, .180, .125, .004, 0, 2.4), (.905, .177, .123, .004, 0, 2.4),
    (.965, .167, .115, .003, 0, 2.35), (1.03, .155, .105, .002, 0, 2.3), (1.10, .153, .103, 0, 0, 2.3),
    (1.17, .160, .107, -.001, 0, 2.3), (1.235, .170, .113, -.002, 0, 2.3), (1.30, .178, .117, -.002, 0, 2.25),
    (1.365, .188, .113, 0, 0, 2.2), (1.42, .192, .103, .003, 0, 2.1), (1.458, .166, .090, .006, 0, 2.05),
    (1.487, .108, .073, .008, 0, 2.05), (1.505, .070, .057, .008, 0, 2),
]


def torso():
    # One smooth shell. The chest band only changes material, so a stripe has a
    # crisp edge and no shading seam. The hem is closed for the shadow pass.
    shell = piece(loft(TORSO, 14, cloth, (True, True)), COAT, tone=coat_tone)
    shell.data.materials.append(kit.material(f"{CHEST}_0_0"))
    for polygon in shell.data.polygons:
        if 7 * 14 <= polygon.index < 9 * 14:
            polygon.material_index = 1
    yield shell
    hips = [(.835, .136, .094, .006, 0, 2.2), (.88, .150, .104, .010, 0, 2.2), (.95, .156, .104, .008, 0, 2.25), (1.03, .146, .096, .003, 0, 2.3)]
    yield piece(loft(hips, 12, caps=(True, False)), TROUSERS, tone=lambda p: 1 - .28 * (1 - smooth(p.y, .84, .90)))
    neck = [(1.44, .078, .066, .008), (1.485, .058, .055, .005), (1.53, .050, .050, .002), (1.585, .050, .050, .002)]
    yield piece(loft(neck, 10, caps=(False, False)), SKIN, tone=lambda p: 1 - .30 * smooth(p.y, 1.52, 1.57) * smooth(-p.z, -.02, .04))
    collar = [(1.492, .096, .070, .008, 0, 2.05), (1.506, .076, .064, .008, 0, 2), (1.530, .064, .060, .005, 0, 2), (1.528, .057, .053, .005, 0, 2), (1.500, .056, .052, .006, 0, 2)]
    yield piece(loft(collar, 14, cloth, caps=(False, False)), COLLAR)
    # Zip laid on the finished front, so it never floats off the chest.
    front = [cloth(Vector((0, y, z - d))) for y, _, d, z, *_ in TORSO[1:12]]
    tape = kit.grid("zip", "x", len(front) - 1, 1, lambda u, v: front[round(u * (len(front) - 1))] + Vector(((v - .5) * .015, 0, -.0025)), (0, 0, -1))
    yield piece(tape, TRIM)


# ---- limbs --------------------------------------------------------------------
def leg(side):
    x = side * .088

    def denim(p):
        dx, y, z = p.x - x, p.y, p.z
        z += .010 * gauss(y - .37, 0, .10, 1) * smooth(z, 0, .04)  # calf
        z -= .006 * gauss(y - .74, 0, .11, 1) * smooth(-z, 0, .04)  # thigh
        z -= .005 * gauss(y - .52, 0, .035, 1) * smooth(-z, 0, .04)  # knee
        fold = .0030 * math.sin(y * 105 + math.atan2(dx, z) * 2) * (1 - smooth(y, .10, .27))
        fold += .0022 * math.sin(y * 88 + math.atan2(dx, z)) * math.exp(-(((y - .51) / .06) ** 2))
        r = math.hypot(dx, z) or 1
        return Vector((x + dx + dx / r * fold, y, z + z / r * fold))

    rows = [(.985, .066, .080), (.92, .078, .086), (.82, .081, .081), (.71, .073, .073), (.61, .065, .066), (.555, .061, .063), (.505, .059, .063), (.455, .058, .061), (.36, .057, .058), (.25, .051, .052), (.165, .047, .049), (.105, .048, .053), (.072, .051, .060, -.004)]
    rows = [(y, w, d, *(rest or [0]), x, 2.15) for y, w, d, *rest in rows]
    tone = lambda p: 1 - .20 * smooth(-(p.x - x) * side, .01, .07) * smooth(p.y, .55, .85) - .14 * gauss(p.y - .50, 0, .05, 1) * smooth(p.z, 0, .04) - .12 * (1 - smooth(p.y, .07, .16))
    yield piece(loft(rows, 10, denim, (False, True)), TROUSERS, 2, side, tone)

    # Trainer: length rows run heel to toe, then lie down along -Z.
    def outline(t):
        width = mix(.031, .047, smooth(t, .05, .62)) * (1 - .42 * smooth(t, .80, 1))
        return width, mix(.074, -.172, t)

    upper = [(0, .058), (.10, .092), (.24, .104), (.40, .092), (.56, .070), (.74, .054), (.90, .046), (1, .036)]
    vertices, faces = [], []
    for t, top in upper:
        width, z = outline(t)
        inset = .92 if t not in (0, 1) else .72
        for k in range(7):
            a = math.pi * k / 6
            vertices.append(Vector((x + width * inset * math.copysign(abs(math.cos(a)) ** .8, math.cos(a)), .024 + (top - .024) * math.sin(a) ** .8, z)))
    for i in range(len(upper) - 1):
        for k in range(6):
            a = i * 7 + k
            faces.append((a, a + 1, a + 8, a + 7))
    faces += [tuple(range(7)), tuple(reversed(range(len(vertices) - 7, len(vertices))))]
    shoe = kit.make_object("shoe", (vertices, faces), ["x"])
    centre = Vector((x, .04, -.05))
    if sum((p.normal.dot(p.center - centre) for p in shoe.data.polygons)) < 0:
        shoe.data.flip_normals()
    yield piece(kit.shade(shoe, 60), SHOES, 2, side, lambda p: 1 - .16 * smooth(p.y, .085, .10))
    ring = [0, .06, .30, .62, .84, .96, 1]
    loop = [(outline(t)[0] * (1.06 if t not in (0, 1) else .66), outline(t)[1] + (.004 if t == 0 else -.004 if t == 1 else 0)) for t in ring]
    around = [(x + w, z) for w, z in loop] + [(x - w, z) for w, z in reversed(loop)]
    n = len(around)
    lift = lambda z: .016 * smooth(-z, .115, .176) ** 2
    vertices = [Vector((a, lift(z), z)) for a, z in around] + [Vector((a, .028 + lift(z), z)) for a, z in around]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n, 2 * n))]
    sole = kit.make_object("sole", (vertices, faces), ["x"])
    if sum((p.normal.dot(p.center - centre) for p in sole.data.polygons if abs(p.normal.y) < .5)) < 0:
        for p in sole.data.polygons:
            if abs(p.normal.y) < .5:
                p.flip()
    for p in sole.data.polygons:
        if abs(p.normal.y) >= .5 and p.normal.y < 0:
            p.flip()
    sole.data.update()
    yield piece(kit.shade(sole, 40), SOLE, 2, side)


def arm(side, palm):
    x = side * .193
    at = lambda rows: [(y, w, d, 0, x + side * dx, 2.05) for y, w, d, dx in rows]

    def sleeve(p):
        dx = p.x - x - side * .012
        fold = .0026 * math.sin(p.y * 96 + math.atan2(dx, p.z) * 2) * math.exp(-(((p.y - 1.08) / .09) ** 2))
        r = math.hypot(dx, p.z) or 1
        return Vector((p.x + dx / r * fold, p.y, p.z + p.z / r * fold))

    upper = [(1.448, .018, .030, -.046), (1.434, .036, .046, -.032), (1.400, .047, .055, -.017), (1.35, .049, .056, -.007), (1.28, .047, .052, .000), (1.225, .0465, .051, .004), (1.188, .048, .052, .007), (1.185, .042, .044, .007)]
    lower = [(1.215, .044, .047, .005), (1.14, .0435, .047, .009), (1.10, .0425, .046, .012), (1.06, .0425, .046, .014), (1.01, .042, .045, .017), (.95, .037, .040, .021), (.89, .029, .030, .026), (.848, .0205, .0225, .0325)]
    shade = lambda p: 1 - .22 * smooth(-(p.x - x) * side, .01, .05) - .10 * gauss(p.y - 1.08, 0, .05, 1) * smooth(p.z, 0, .03)
    yield piece(loft(at(upper), 9, None, (True, False)), COAT, 4, side, shade)
    yield piece(loft(at(lower), 9, sleeve, (False, True)), FOREARM, 4, side, shade)
    cuff = [(.902, .034, .036, .025), (.898, .0368, .0392, .0255), (.862, .0345, .0365, .028), (.860, .029, .029, .028)]
    yield piece(loft(at(cuff), 9, None, (False, False)), CUFF, 4, side)
    # The player's fused hand, thinned, with its wrist inside the cuff.
    data = palm.data.copy()
    for v in data.vertices:
        v.co = Vector((side * (v.co.x * .92) + x + side * .036, v.co.y * .92 + 1.059, v.co.z * .92))
    if side < 0:
        data.flip_normals()
    obj = bpy.data.objects.new("hand", data)
    bpy.context.collection.objects.link(obj)
    yield piece(kit.shade(obj, 180), SKIN, 4, side)


# ---- head ---------------------------------------------------------------------
def on_head(p):
    return HEAD + p * HEAD_SCALE


def lift_head(obj):
    for v in obj.data.vertices:
        v.co = on_head(v.co)
    return obj


def surface(rows, columns, place, tone=None, face=(0, 0, -1)):
    """A patch in head space, optionally toned by its (u, v)."""
    shades = []

    def point(u, v):
        shades.append((tone(u, v) if tone else 1,) * 3)
        return place(u, v)

    return lift_head(player.paint(kit.grid("patch", "x", rows, columns, point, face), shades))


def face():
    ys = [-.108, -.099, -.088, -.076, -.0675, -.0617, -.056, -.0475, -.0385, -.031, -.020, -.008, .004, .015, .026, .042, .070, .100, .124]
    columns = 20
    angles = [t - .62 * math.sin(t) for t in (2 * math.pi * k / columns - math.pi for k in range(columns))]
    vertices, faces, colours = [], [], []
    for y in ys:
        for a in angles:
            p = skull(a, y)
            vertices.append(p)
            r, g, b = player.tone(a, p)
            # Lips have their own part. Keep only the sockets, cheeks and jaw here.
            floor = .86 if y > -.075 and y < -.05 else .45
            colours.append(tuple(max(floor, c) for c in (r, g, b)))
    for i in range(len(ys) - 1):
        for k in range(columns):
            a, b = i * columns + k, i * columns + (k + 1) % columns
            faces.append((a, b, b + columns, a + columns))
    faces.append(tuple(reversed(range(columns))))
    head = kit.make_object("head", (vertices, faces), ["x"])
    centre = Vector((0, 0, .01))
    if sum(p.normal.dot(p.center - centre) for p in head.data.polygons) < 0:
        head.data.flip_normals()
    yield piece(lift_head(kit.shade(player.paint(head, colours), 180)), SKIN)

    def azimuth(x, y):
        return math.copysign(math.asin(min(.98, (abs(x) / player.WIDTH(y)) ** (1 / .84))), x)

    def on_skin(x, y, out):
        p = skull(azimuth(x, y), y)
        return p + Vector((0, 0, -out))

    mouth = lambda v: (2 * v - 1) * .0225
    lip = lambda u, v: on_skin(mouth(v), -.0617 + (u - .5) * .0185 * (1 - (2 * v - 1) ** 2) ** .6, .0026)
    yield piece(surface(3, 6, lip, lambda u, v: (1.0, .72, .74, 1.08)[round(u * 3)]), LIPS)
    for side in (-1, 1):
        brow = lambda u, v: on_skin(side * mix(.013, .051, v), .0215 + .0055 * math.sin(math.pi * min(1, v * .78 + .12)) - .004 * v ** 3 + (u - .5) * mix(.0085, .003, v), .0030)
        yield piece(surface(1, 4, brow), BROW)
        # A flat almond eye, iris and pupil painted on six rings of the ball.
        middle = Vector((side * EYE.x, EYE.y, EYE.z))
        rings = [(0, .012), (11, .012), (12, .085), (24, .10), (26, .50), (44, .56)]
        vertices, faces, colours = [], [], []
        for angle, shade in rings:
            for k in range(8):
                a, t = 2 * math.pi * k / 8, math.radians(angle)
                vertices.append(middle + .0128 * Vector((math.sin(t) * math.cos(a) * 1.25, math.sin(t) * math.sin(a) * .62, -math.cos(t) * 1.04)))
                colours.append((shade, shade * (.62 if 11.5 < angle < 25 else .96), shade * (.36 if 11.5 < angle < 25 else .90)))
        for i in range(1, len(rings) - 1):
            for k in range(8):
                a, b = i * 8 + k, i * 8 + (k + 1) % 8
                faces.append((a, a + 8, b + 8, b))
        faces.append(tuple(range(8, 16)))
        ball = kit.make_object("eye", (vertices, faces), ["x"])
        for p in ball.data.polygons:
            if p.normal.z > 0:
                p.flip()
        yield piece(lift_head(kit.shade(player.paint(ball, colours), 180)), EYES)
        # Lids: one strip above and one below, meeting the socket.
        for up in (1, -1):
            def lid(u, v, up=up):
                az = mix(-70, 70, v)
                open_ = (15 if up > 0 else -13) * max(0, 1 - (az / 62) ** 2)
                el, turn = math.radians(mix(open_, up * 64, u)), math.radians(az)
                r = .0128 * (1.10 - .22 * u)
                return middle + r * Vector((math.cos(el) * math.sin(turn) * 1.22, math.sin(el), -math.cos(el) * math.cos(turn) * 1.04))
            yield piece(surface(2, 5, lid, lambda u, v, up=up: (.34 if up > 0 else .74) if u == 0 else .90), SKIN)
        ear = lambda u, v: Vector((side * (.0765 + .0065 * math.sin(math.pi * min(1, u * 1.2)) - .004 * u), -.003 + .030 * u * math.sin(2 * math.pi * v), .012 + u * (.017 * math.cos(2 * math.pi * v)) + side * 0))
        yield piece(surface(2, 8, ear, lambda u, v: (.62, .92, 1)[round(u * 2)], (side, 0, 0)), SKIN)


def scalp_shell(rows, columns, low, lift, tuck=-.003, tone=None, span=math.pi):
    """Hair over the skull from an edge height per azimuth up to the crown."""
    def place(u, v):
        a = (2 * v - 1) * span
        line = low(a)
        if u == 1:
            return Vector((0, .1262 + lift(0, .126), .008))
        y = mix(line, .1252, math.sin(u * math.pi / 2))
        return player.scalp(a, y, mix(tuck, lift(a, y), smooth(u, 0, .22)))
    return surface(rows, columns, place, tone or (lambda u, v: .72 + .34 * u + .10 * math.sin(v * 61) * (1 - u)), (0, 1, 0))


# Long hair: parted at the front, over the ears and down to the collar.
def fall(a):
    d = abs(math.degrees(a))
    return mix(.074, .040, smooth(d, 8, 44)) if d < 44 else mix(.040, -.128 - .012 * math.sin(d * .21), smooth(d, 44, 66))

def flow(u, v):
    a = (2 * v - 1) * math.pi
    if u == 1:
        return Vector((0, .1375, .008))
    y = mix(fall(a), .1252, math.sin(u * math.pi / 2))
    # A shallow parting, and waves that deepen towards the tips.
    part = .0050 * math.exp(-((a / .10) ** 2)) * smooth(y, .06, .09)
    volume = .0085 + .0085 * smooth(abs(math.degrees(a)), 62, 120) + .0026 * math.sin(a * 9 + y * 48) * (1 - smooth(y, .04, .11)) - part
    base = player.scalp(a, max(y, -.035), mix(.004, volume, smooth(u, 0, .12)))
    # Below the ears the hair hangs straight and closes in at the tips.
    drop = min(0, y + .035)
    return Vector((base.x * (1 + drop * 2.0), base.y + drop, base.z + .010 * smooth(-drop, 0, .10)))


def hair():
    edge = lambda a: HAIRLINE(abs(math.degrees(a)))
    crop = lambda a, y: .0062 + .0046 * smooth(y, .03, .10) + .0014 * math.sin(a * 7 + y * 90) * (y < .11)
    yield piece(scalp_shell(7, 20, edge, crop), HAIR)

    yield piece(surface(9, 20, flow, lambda u, v: .70 + .32 * u + .13 * math.sin(v * 69), (0, 1, 0)), LONG)
    bun = kit.ellipsoid("bun", "x", (0, .062, .118), (.034, .032, .030), 9, 6)
    yield piece(lift_head(bun), BUN, tone=lambda p: .92 + .10 * math.sin(p.x * 420))

    # Short beard, from sideburn to sideburn below the mouth and up the lip.
    def jaw(u, v):
        d = (2 * v - 1) * 84
        a = math.radians(d)
        top = mix(-.070, -.012, smooth(abs(d), 16, 76))
        y = mix(-.1085, top, u)
        return player.scalp(a, y, .0042 * math.sin(math.pi * min(.93, u * .85 + .15)) - .0006)

    yield piece(surface(4, 14, jaw, lambda u, v: .80 + .2 * u), BEARD)
    lip = lambda u, v: player.scalp(math.radians((2 * v - 1) * 25), mix(-.0545, -.0475, u) - .004 * abs(2 * v - 1), .0026)
    yield piece(surface(1, 6, lip, lambda u, v: .85), BEARD)


def extras():
    # Cap: a six-panel crown over the hair and a curved peak.
    rim = lambda a: mix(.050, .030, smooth(abs(math.degrees(a)), 40, 150))
    crown = scalp_shell(5, 16, rim, lambda a, y: .0150 + .0025 * smooth(y, .06, .12), .0140, lambda u, v: .86 + .14 * u)
    yield piece(crown, HAT)

    def peak(u, v):
        a = math.radians((2 * v - 1) * 58)
        root = player.scalp(a, .051, .0135)
        reach = .074 * math.cos(math.radians((2 * v - 1) * 74)) * u
        return root + Vector((0, -.010 * u - .012 * (2 * v - 1) ** 2 * u, -reach))

    yield piece(surface(2, 8, peak, lambda u, v: .80, (0, 1, 0)), HAT)
    yield piece(surface(2, 8, lambda u, v: peak(u, v) - Vector((0, .003, 0)), lambda u, v: .55, (0, -1, 0)), HAT)

    # Glasses: two rounded frames, a bridge and arms to the ears.
    for side in (-1, 1):
        loop = []
        for k in range(8):
            a = 2 * math.pi * k / 8
            loop.append(on_head(Vector((side * .0325 + .0195 * math.copysign(abs(math.cos(a)) ** .8, math.cos(a)), .0025 + .0145 * math.copysign(abs(math.sin(a)) ** .8, math.sin(a)), -.0890 + .10 * (abs(.0195 * math.cos(a) * side + .0325) - .0325) ** 1 * .25))))
        yield piece(kit.tube("rim", "x", loop, .0014, 3, closed=True), GLASSES)
        yield piece(kit.tube("arm", "x", [on_head(Vector((side * .0515, .006, -.0865))), on_head(Vector((side * .0785, .008, -.030))), on_head(Vector((side * .0805, .006, .010)))], .0014, 3), GLASSES)
    yield piece(kit.tube("bridge", "x", [on_head(Vector((x, .006, -.0905))) for x in (-.0135, 0, .0135)], .0014, 3), GLASSES)

    # Backpack with a front pocket, and straps laid over the shoulders.
    pack = [(1.055, .100, .038, .150, 0, 3), (1.075, .114, .052, .158, 0, 3), (1.20, .120, .060, .164, 0, 3), (1.33, .116, .056, .160, 0, 3), (1.405, .092, .042, .150, 0, 2.6), (1.43, .050, .022, .142, 0, 2.2)]
    yield piece(loft(pack, 10), BAG, tone=lambda p: .80 + .24 * smooth(p.y, 1.06, 1.40))
    yield piece(kit.rounded_box("pocket", "x", (0, 1.145, .222), (.150, .115, .034), .010, 1), BAG, tone=lambda p: .86)
    for side in (-1, 1):
        path = [(1.10, -.092, .150), (1.24, -.121, .112), (1.36, -.120, .098), (1.435, -.082, .090), (1.462, -.012, .088), (1.44, .070, .090), (1.38, .118, .088)]
        strap = lambda u, v: cloth(Vector((side * (path[round(u * 6)][2] + (v - .5) * .034), path[round(u * 6)][0], path[round(u * 6)][1]))) + Vector((0, .010 * math.exp(-((u - .66) / .2) ** 2), 0))
        band = kit.grid("strap", "x", 6, 1, strap, (0, .4, -1))
        yield piece(band, BAG, tone=lambda p: .72)

    # Handset near the origin. The shader lifts it into the raised palm.
    for part, centre, size in ((PHONE, (-.09, .012, -.010), (.162, .080, .010)), (SCREEN, (-.09, .012, -.0042), (.150, .068, .002)), (LENS, (-.145, .029, -.0165), (.024, .024, .004))):
        yield piece(kit.rounded_box("phone", "x", centre, size, .003 if part == PHONE else 0, 1), part)


def distant():
    """The same person at about a sixth of the triangles, for beyond 28 m.

    Part names, joints and bend bands match, so one shader poses both."""
    rows = [TORSO[i] for i in (1, 4, 6, 7, 9, 11, 13)]
    shell = piece(loft(rows, 8), COAT, tone=coat_tone)
    shell.data.materials.append(kit.material(f"{CHEST}_0_0"))
    for polygon in shell.data.polygons:
        if 3 * 8 <= polygon.index < 4 * 8:
            polygon.material_index = 1
    yield shell
    yield piece(loft([(1.47, .066, .058, .006), (1.585, .050, .050, .002)], 5, caps=(False, False)), SKIN)
    yield piece(loft([(1.490, .094, .070, .008), (1.530, .062, .058, .005)], 6, caps=(False, False)), COLLAR)
    ys = (-.108, -.088, -.062, -.037, -.015, .010, .045, .124)
    turns = [t - .5 * math.sin(t) for t in (2 * math.pi * k / 10 - math.pi for k in range(10))]
    vertices = [skull(a, y) for y in ys for a in turns]
    faces = [(i * 10 + k, i * 10 + (k + 1) % 10, i * 10 + 10 + (k + 1) % 10, i * 10 + 10 + k) for i in range(7) for k in range(10)]
    head = kit.make_object("head", (vertices, faces), ["x"])
    if sum(p.normal.dot(p.center) for p in head.data.polygons) < 0:
        head.data.flip_normals()
    shades = [tuple(max(.55, c) for c in player.tone(a, skull(a, y))) for y in ys for a in turns]
    yield piece(lift_head(kit.shade(player.paint(head, shades), 180)), SKIN)
    edge = lambda a: HAIRLINE(abs(math.degrees(a)))
    yield piece(scalp_shell(3, 9, edge, lambda a, y: .0105), HAIR)
    yield piece(surface(4, 10, flow, lambda u, v: .74 + .28 * u, (0, 1, 0)), LONG)
    yield piece(lift_head(kit.ellipsoid("bun", "x", (0, .062, .118), (.034, .032, .030), 5, 4)), BUN)
    beard = lambda u, v: player.scalp(math.radians((2 * v - 1) * 80), mix(-.107, mix(-.064, -.020, abs(2 * v - 1)), u), .003)
    yield piece(surface(1, 6, beard), BEARD)
    rim = lambda a: mix(.050, .030, smooth(abs(math.degrees(a)), 40, 150))
    yield piece(scalp_shell(3, 8, rim, lambda a, y: .0165, .0140), HAT)
    peak = lambda u, v: player.scalp(math.radians((2 * v - 1) * 58), .051, .0135) + Vector((0, -.012 * u, -.072 * math.cos((2 * v - 1) * 1.29) * u))
    yield piece(surface(1, 3, peak, None, (0, 1, 0)), HAT)
    yield piece(loft([(1.06, .105, .045, .153), (1.24, .119, .058, .162), (1.42, .060, .030, .146)], 6), BAG)
    for side in (-1, 1):
        x, reach = side * .088, side * .193
        leg_rows = [(.985, .066, .080), (.80, .080, .080), (.60, .064, .065), (.505, .059, .063), (.42, .058, .061), (.25, .051, .052), (.07, .050, .058)]
        yield piece(loft([(y, w, d, 0, x, 2) for y, w, d in leg_rows], 6), TROUSERS, 2, side)
        yield piece(kit.rounded_box("shoe", "x", (x, .052, -.050), (.082, .062, .235), 0), SHOES, 2, side)
        yield piece(kit.rounded_box("sole", "x", (x, .012, -.050), (.092, .024, .250), 0), SOLE, 2, side)
        at = lambda rows: [(y, w, d, 0, reach + side * dx, 2) for y, w, d, dx in rows]
        yield piece(loft(at([(1.442, .026, .036, -.040), (1.38, .049, .056, -.012), (1.19, .048, .052, .007)]), 6), COAT, 4, side)
        yield piece(loft(at([(1.21, .043, .046, .006), (1.11, .043, .046, .012), (1.03, .042, .045, .016), (.85, .025, .027, .031)]), 6), FOREARM, 4, side)
        yield piece(kit.rounded_box("hand", "x", (side * .229, .772, -.004), (.026, .165, .062), 0), SKIN, 4, side)


def build():
    palm = player.hand(ratio=.0085)
    parts = [*torso(), *face(), *hair(), *extras()]
    for side in (-1, 1):
        parts += [*leg(side), *arm(side, palm)]
    bpy.data.objects.remove(palm)
    return parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    kit.export(out.replace("crowd.json", "crowd-far.json"), list(distant()), colours=True)
    kit.reset()
    objects = build()
    kit.export(out, objects, colours=True)
    if shot != "-":
        base = {COAT: (.10, .17, .26), CHEST: (.10, .17, .26), FOREARM: (.10, .17, .26), CUFF: (.05, .08, .13), TROUSERS: (.05, .06, .09), SKIN: (.50, .27, .17), HAIR: (.05, .03, .02), LONG: (.10, .05, .025), BUN: (.10, .05, .025), BEARD: (.05, .03, .02), SHOES: (.50, .48, .44), SOLE: (.65, .63, .58), COLLAR: (.55, .50, .42), BAG: (.16, .07, .035), TRIM: (.03, .05, .08), HAT: (.05, .06, .09), LIPS: (.24, .08, .06), BROW: (.03, .02, .015), EYES: (1, 1, 1), GLASSES: (.01, .01, .01)}
        looks = [{LONG, BUN, HAT, BEARD, PHONE, SCREEN, LENS}, {BUN, HAT, BEARD, BAG, GLASSES, PHONE, SCREEN, LENS}, {LONG, BUN, PHONE, SCREEN, LENS, BAG, GLASSES}]
        shown = []
        for index, hidden in enumerate(looks):
            for obj in objects:
                part = int(obj.data.materials[0].name.split("_")[0])
                if part in hidden:
                    continue
                twin = bpy.data.objects.new("look", obj.data.copy())
                bpy.context.collection.objects.link(twin)
                for v in twin.data.vertices:
                    v.co.x += (index - 1) * .75
                tint = base.get(part, (.5, .5, .5))
                for item in twin.data.color_attributes["Col"].data:
                    item.color = (*(c * t for c, t in zip(item.color, tint)), 1)
                shown.append(twin)
        for obj in objects:
            bpy.data.objects.remove(obj)
        rough = {m.name: ((1, 1, 1), .8, 0) for m in bpy.data.materials}
        kit.preview(shot, shown, [(.5, 1.45, -3.6), (-1.4, 1.5, 3.4), (.15, 1.66, -.95)], [(0, .92, 0), (0, .92, 0), (0, 1.62, 0)], (1100, 900), 50, rough)
