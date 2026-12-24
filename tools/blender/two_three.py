"""City scooter and sightseeing tuk-tuk, with their riders.

Part names are "group:paint". Groups: `shell` is always shown, `front` steers
with the front wheel, `rider`, `guests` and `box` are optional. Ground is y = 0
at the settled ride height. Writes scooter.json and tuktuk.json. Original
designs: no manufacturer drawing or badge was copied."""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

import crowd
import kit
import player
from kit import mix, smooth


class Kit:
    """Adds pieces to one group, so every call reads as paint plus shape."""

    def __init__(self, group):
        self.group, self.parts = group, []

    def key(self, paint):
        return f"{self.group}:{paint}"

    def add(self, obj, paint=None):
        if paint:
            obj.data.materials.clear()
            obj.data.materials.append(kit.material(self.key(paint)))
            for polygon in obj.data.polygons:
                polygon.material_index = 0
        painted = obj.data.color_attributes.get("Col")
        if painted:  # Vehicle paints are plain materials.
            obj.data.color_attributes.remove(painted)
        self.parts.append(obj)
        return obj

    def box(self, paint, centre, size, bevel=.012, segments=1, turn=None):
        return self.add(kit.rounded_box("box", self.key(paint), centre, size, bevel, segments, turn))

    def ball(self, paint, centre, radii, segments=12, rings=8, turn=None):
        return self.add(kit.ellipsoid("ball", self.key(paint), centre, radii, segments, rings, turn))

    def tube(self, paint, points, radius, sides=6, steps=0, closed=False):
        if steps:
            points = kit.spline([tuple(p) for p in points], steps)
        return self.add(kit.tube("tube", self.key(paint), points, radius, sides, closed))

    def sheet(self, paint, rows, columns, point, outward, back=None, gap=.006):
        """A panel; `back` gives it an inner face so it never vanishes from behind."""
        self.add(kit.grid("sheet", self.key(paint), rows, columns, point, outward))
        if back:
            n = Vector(outward).normalized() * gap
            self.add(kit.grid("sheet", self.key(back), rows, columns, lambda u, v: Vector(point(u, v)) - n, tuple(-c for c in outward)))

    def loft(self, paint, rows, sides=12, caps=(True, True)):
        """Sections stacked in Y: (y, half width, half depth, z, x, power)."""
        return self.add(crowd.loft(rows, sides, None, caps), paint)

    def hull(self, paint, rows, sides=12):
        """Sections along Z: (z, half width, bottom, top, power)."""
        vertices, faces = [], []
        for z, w, low, high, *rest in rows:
            power = rest[0] if rest else 2.5
            for k in range(sides):
                a = 2 * math.pi * k / sides
                s, c = math.sin(a), math.cos(a)
                vertices.append((w * math.copysign(abs(s) ** (2 / power), s), (low + high) / 2 + (high - low) / 2 * math.copysign(abs(c) ** (2 / power), c), z))
        for i in range(len(rows) - 1):
            for k in range(sides):
                a, b = i * sides + k, i * sides + (k + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        faces += [tuple(range(sides)), tuple(range(len(vertices) - sides, len(vertices)))]
        bm = bmesh.new()
        mesh = bpy.data.meshes.new("hull")
        mesh.from_pydata(vertices, [], faces)
        bm.from_mesh(mesh)
        kit.face_outward(bm)
        return self.add(kit.shade(kit.make_object("hull", bm, [self.key(paint)]), 50))

    def disc(self, paint, centre, profile, facing=-1, segments=14):
        """Revolved (radius, height) rows, with height pointing along ±Z."""
        obj = kit.lathe("disc", self.key(paint), profile, segments)
        for v in obj.data.vertices:
            v.co = Vector(centre) + Vector((v.co.x, v.co.z * -facing, v.co.y * facing))
        return self.add(kit.shade(obj))

    def arch(self, paint, centre, radius, half, start, stop, crown=.012, columns=12, back="trim"):
        """Mudguard: a crowned strip around a wheel, angles from +Z over the top."""
        cx, cy, cz = centre

        def point(u, v):
            a, t = math.radians(mix(start, stop, v)), 2 * u - 1
            r = radius + crown * (1 - t * t)
            return Vector((cx + half * t, cy + r * math.sin(a), cz + r * math.cos(a)))

        self.sheet(paint, 4, columns, point, (0, 1, 0))
        self.add(kit.grid("under", self.key(back), 1, columns, lambda u, v: point(u, v) - Vector((0, math.sin(math.radians(mix(start, stop, v))), math.cos(math.radians(mix(start, stop, v))))) * .006, (0, -1, 0)))

    def prism(self, paint, outline, low, high, bevel=0):
        """Extrude a plan outline of (x, z) points."""
        bm = bmesh.new()
        bottom = [bm.verts.new((x, low, z)) for x, z in outline]
        top = [bm.verts.new((x, high, z)) for x, z in outline]
        n = len(outline)
        bm.faces.new(top)
        bm.faces.new(list(reversed(bottom)))
        for i in range(n):
            bm.faces.new((bottom[i], bottom[(i + 1) % n], top[(i + 1) % n], top[i]))
        if bevel:
            edges = [e for e in bm.edges if abs(e.verts[0].co.y - e.verts[1].co.y) < 1e-6]
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, profile=.5, affect="EDGES")
        kit.face_outward(bm)
        return self.add(kit.shade(kit.make_object("prism", bm, [self.key(paint)]), 40))


def limb(k, paint, points, radii, sides=6):
    """A bent sleeve or trouser leg with a radius at every joint."""
    path = kit.spline([tuple(p) for p in points], 2)
    count = len(points) - 1

    def radius(t):
        i = min(count - 1, int(t * count))
        return mix(radii[i], radii[i + 1], t * count - i)

    k.tube(paint, path, radius, sides)


def head(k, at, hair=None, cap=None, shades=False):
    """The crowd's simple head, placed with its chin above `at`."""
    before = set(bpy.data.objects)
    ys = (-.108, -.088, -.062, -.037, -.015, .010, .045, .085, .124)
    n = 10
    turns = [t - .5 * math.sin(t) for t in (2 * math.pi * i / n - math.pi for i in range(n))]
    vertices = [crowd.on_head(player.skull(a, y)) for y in ys for a in turns]
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(ys) - 1) for j in range(n)]
    face = kit.make_object("head", (vertices, faces), ["x"])
    if sum(p.normal.dot(p.center - crowd.HEAD) for p in face.data.polygons) < 0:
        face.data.flip_normals()
    k.add(kit.shade(face, 180), "skin")
    if hair:
        edge = lambda a: player.HAIRLINE(abs(math.degrees(a)))
        k.add(crowd.scalp_shell(3, 10, edge, lambda a, y: .011), hair)
    if cap:
        rim = lambda a: mix(.050, .030, smooth(abs(math.degrees(a)), 40, 150))
        k.add(crowd.scalp_shell(3, 10, rim, lambda a, y: .0175, .0140), cap)
        peak = lambda u, v: player.scalp(math.radians((2 * v - 1) * 58), .051, .0135) + Vector((0, -.012 * u, -.072 * math.cos((2 * v - 1) * 1.29) * u))
        k.add(crowd.surface(1, 5, peak, None, (0, 1, 0)), cap)
    if shades:
        lens = lambda u, v: player.scalp(math.radians((2 * v - 1) * 62), mix(-.012, .020, u), .012)
        k.add(crowd.surface(1, 8, lens), "trim")
    move = Vector(at) - crowd.HEAD
    for obj in set(bpy.data.objects) - before:
        for v in obj.data.vertices:
            v.co += move


# ---- scooter ---------------------------------------------------------------------
FRONT, REAR, WHEEL = -.65, .65, .32


def scooter():
    s = Kit("shell")
    # Rear body, stepped seat, floor and the leg shield.
    s.hull("body", [(-.02, .085, .47, .72), (.08, .150, .41, .775), (.30, .178, .40, .79), (.55, .172, .47, .81), (.78, .130, .58, .825), (.93, .075, .68, .82)], 12)
    s.hull("trim", [(-.05, .080, .745, .785), (.03, .138, .755, .832), (.28, .158, .765, .845), (.40, .152, .780, .895), (.66, .138, .795, .910), (.86, .085, .810, .885)], 10)
    for side in (-1, 1):
        s.tube("chrome", [(side * .158, .70, .10), (side * .186, .665, .34), (side * .176, .69, .62), (side * .12, .74, .84)], .0065, 4, 3)
    s.box("body", (0, .335, -.17), (.40, .085, .50), .028, 2)
    s.box("trim", (0, .381, -.17), (.33, .010, .42), 0)
    for x in (-.11, 0, .11):
        s.box("chrome", (x, .389, -.17), (.012, .008, .40), 0)
    s.loft("body", [(.31, .135, .050, -.375, 0, 2.4), (.42, .205, .060, -.405, 0, 2.4), (.60, .232, .066, -.450, 0, 2.4), (.78, .212, .070, -.488, 0, 2.3), (.91, .150, .070, -.505, 0, 2.2), (.99, .075, .050, -.500, 0, 2)], 14)
    s.sheet("trim", 4, 4, lambda u, v: Vector(((2 * v - 1) * mix(.17, .15, u), mix(.40, .86, u), mix(-.336, -.410, u) + .012 * (2 * v - 1) ** 2)), (0, 0, 1))
    # Horn grille on the shield.
    for i in range(4):
        y = .60 + i * .030
        s.box("trim", (0, y, -.522 - (y - .6) * .19), (.115 - i * .012, .010, .010), 0)
    # Headset, lamp, bars, levers and mirrors.
    s.ball("body", (0, 1.075, -.455), (.128, .078, .102), 14, 9)
    s.disc("chrome", (0, 1.070, -.525), [(.074, 0), (.070, .030), (.058, .036)])
    s.disc("headlight", (0, 1.070, -.530), [(.060, .028), (.036, .044), (0, .050)])
    s.box("trim", (0, 1.142, -.420), (.120, .020, .070), .006, 1, Matrix.Rotation(.35, 3, "X"))
    bar = [(-.345, 1.085, -.335), (-.21, 1.095, -.400), (0, 1.090, -.440), (.21, 1.095, -.400), (.345, 1.085, -.335)]
    s.tube("chrome", bar, .0125, 6, 3)
    for side in (-1, 1):
        s.tube("trim", [(side * .355, 1.084, -.330), (side * .225, 1.094, -.393)], .0185, 7)
        s.tube("chrome", [(side * .215, 1.088, -.425), (side * .275, 1.082, -.420), (side * .345, 1.078, -.385)], .006, 4)
        s.tube("chrome", [(side * .190, 1.10, -.410), (side * .235, 1.22, -.425), (side * .275, 1.275, -.420)], .0055, 4)
        s.ball("trim", (side * .292, 1.305, -.418), (.062, .044, .016), 10, 6)
        s.sheet("chrome", 1, 4, lambda u, v, side=side: Vector((side * .292 + .050 * (2 * v - 1), 1.305 + .032 * (2 * u - 1) * (1 - .5 * (2 * v - 1) ** 2), -.4005)), (0, 0, 1))
        s.ball("accent", (side * .172, .845, -.525), (.030, .020, .016), 8, 5)
        s.ball("accent", (side * .118, .735, .885), (.018, .024, .026), 8, 5)
        # Pillion pegs and the swinging arm.
        s.tube("chrome", [(side * .15, .37, .28), (side * .235, .37, .30)], .011, 5)
    s.sheet("glass", 4, 6, lambda u, v: Vector(((2 * v - 1) * mix(.105, .170, math.sin(u * 2.2)), mix(1.120, 1.405, u), mix(-.535, -.440, u) + .055 * (2 * v - 1) ** 2)), (0, .3, -1))
    # Mechanicals: engine, belt case, exhaust, stand and shock.
    s.box("trim", (0, .355, .30), (.24, .20, .40), .03, 1)
    s.hull("chrome", [(.18, .030, .27, .43), (.30, .040, .24, .42), (.62, .036, .235, .395), (.74, .018, .28, .36)], 8)
    for v in s.parts[-1].data.vertices:
        v.co.x -= .118
    limb(s, "trim", [(.10, .33, .12), (.135, .24, .28), (.155, .27, .46)], (.018, .020, .026), 6)
    limb(s, "chrome", [(.155, .28, .44), (.168, .325, .72), (.172, .385, 1.0)], (.040, .054, .046), 9)
    s.tube("trim", [(.172, .381, .985), (.172, .392, 1.012)], .030, 8)
    s.tube("chrome", [(-.13, .34, .62), (-.12, .60, .54)], .020, 6)
    s.tube("trim", [(-.09, .28, .10), (-.12, .055, .24), (.12, .055, .24), (.09, .28, .10)], .011, 4)
    # Tail: guard, lamp, plate and carrier.
    s.arch("trim", (0, WHEEL, REAR), .352, .062, 10, 100, .010, 8)
    s.sheet("taillight", 2, 5, lambda u, v: Vector(((2 * v - 1) * .066, mix(.705, .785, u), .950 - .035 * (2 * v - 1) ** 2 - .012 * (2 * u - 1) ** 2)), (0, 0, 1))
    s.box("trim", (0, .745, .918), (.150, .100, .040), .012, 1)
    s.box("accent", (0, .560, 1.018), (.190, .140, .010), 0, 1, Matrix.Rotation(-.22, 3, "X"))
    s.sheet("trim", 1, 1, lambda u, v: Vector((.070 * (2 * v - 1), .560 + .030 * (2 * u - 1), 1.0275 - .0072 * (2 * u - 1))), (0, 0, 1))
    s.tube("trim", [(0, .66, .90), (0, .60, .99)], .012, 4)
    s.tube("chrome", [(-.11, .82, .70), (-.125, .915, .86), (-.10, .925, 1.03), (.10, .925, 1.03), (.125, .915, .86), (.11, .82, .70)], .0095, 5, 2)
    for z in (.88, .96):
        s.tube("chrome", [(-.115, .922, z), (.115, .922, z)], .0075, 4)

    f = Kit("front")
    f.arch("body", (0, WHEEL, FRONT), .352, .070, 34, 152, .020, 10)
    for side in (-1, 1):
        f.tube("chrome", [(side * .082, WHEEL, FRONT), (side * .082, .52, -.592)], .0165, 6)
        f.tube("trim", [(side * .082, .50, -.598), (side * .070, .70, -.530)], .023, 6)
        f.disc("chrome", (side * .082, WHEEL, FRONT), [(.022, 0), (0, .004)], -1, 8)
    return s.parts + f.parts


def scooter_rider():
    r = Kit("rider")
    r.loft("jacket", [(.845, .150, .120, .300, 0, 2.3), (.93, .165, .122, .292, 0, 2.3), (1.06, .160, .113, .262, 0, 2.3), (1.20, .180, .118, .222, 0, 2.25), (1.32, .195, .110, .188, 0, 2.15), (1.385, .150, .090, .172, 0, 2.05), (1.425, .078, .068, .160, 0, 2)], 12)
    r.loft("trim", [(1.400, .080, .070, .163), (1.462, .068, .064, .150)], 9)
    r.sheet("trim", 5, 1, lambda u, v: Vector(((v - .5) * .014, mix(.88, 1.37, u), mix(.172, .092, u) - .006 - .012 * math.sin(math.pi * u))), (0, 0, -1))
    for side in (-1, 1):
        limb(r, "jacket", [(side * .150, 1.345, .190), (side * .232, 1.265, .165), (side * .285, 1.095, -.010), (side * .292, 1.110, -.270)], (.050, .062, .050, .037))
        r.ball("trim", (side * .292, 1.100, -.345), (.034, .036, .060), 8, 6)
        limb(r, "occupant", [(side * .075, .885, .275), (side * .115, .895, .060), (side * .150, .850, -.180), (side * .140, .650, -.165), (side * .130, .455, -.120)], (.090, .088, .070, .060, .052))
        r.box("trim", (side * .132, .425, -.185), (.092, .078, .255), .022, 1)
    # Full-face helmet: shell, chin bar, visor and a contrast stripe.
    centre = Vector((0, 1.605, .115))
    r.ball("helmet", centre, (.128, .142, .152), 16, 11)
    r.ball("helmet", centre + Vector((0, -.074, -.040)), (.112, .066, .122), 12, 7)

    def visor(u, v):
        a, e = math.radians(mix(-86, 86, v)), math.radians(mix(-13, 27, u))
        return centre + Vector((.1325 * math.cos(e) * math.sin(a), .146 * math.sin(e), -.157 * math.cos(e) * math.cos(a)))

    r.sheet("trim", 3, 10, visor, (0, 0, -1))
    r.sheet("accent", 8, 1, lambda u, v: centre + 1.012 * Vector(((v - .5) * .040, .142 * math.sin(math.radians(mix(28, 165, u))), -.152 * math.cos(math.radians(mix(28, 165, u))))), (0, 1, 0))

    b = Kit("box")
    b.box("accent", (0, 1.150, .860), (.430, .400, .400), .030, 2)
    b.box("trim", (0, 1.318, .860), (.440, .016, .410), 0)
    b.box("trim", (0, .945, .860), (.300, .030, .300), 0)
    b.box("chrome", (0, 1.300, .654), (.070, .050, .012), 0)
    for side in (-1, 1):
        b.sheet("chrome", 1, 1, lambda u, v, side=side: Vector((side * .2165, mix(1.03, 1.06, u), mix(.70, 1.02, v))), (side, 0, 0))
    b.sheet("chrome", 1, 1, lambda u, v: Vector((mix(-.17, .17, v), mix(1.03, 1.06, u), 1.0615)), (0, 0, 1))
    return r.parts + b.parts


# ---- tuk-tuk ----------------------------------------------------------------------
TUK_FRONT, TUK_REAR, TUK_WHEEL = -.98, .86, .27


def tub_plan(v, inset=0.0):
    """U-shaped passenger tub, from the left door round the back to the right."""
    r, w, back, start = .26, .655 - inset, 1.27 - inset, .33
    straight, corner, rear = back - r - start, math.pi / 2 * r, 2 * (w - r)
    d = v * (2 * straight + 2 * corner + rear)
    if d <= straight:
        return Vector((-w, 0, start + d))
    d -= straight
    if d <= corner:
        a = d / r
        return Vector((-w + r - r * math.cos(a), 0, back - r + r * math.sin(a)))
    d -= corner
    if d <= rear:
        return Vector((-w + r + d, 0, back))
    d -= rear
    if d <= corner:
        a = d / r
        return Vector((w - r + r * math.sin(a), 0, back - r + r * math.cos(a)))
    return Vector((w, 0, back - r - (d - corner)))


def tuktuk():
    s = Kit("shell")
    # Floor pan and running boards.
    s.prism("body", [(-.26, -.70), (.26, -.70), (.50, -.52), (.60, -.36), (.60, 1.20), (.46, 1.27), (-.46, 1.27), (-.60, 1.20), (-.60, -.36), (-.50, -.52)], .315, .400, .018)
    s.prism("trim", [(-.22, -.62), (.22, -.62), (.50, -.38), (.52, .44), (-.52, .44), (-.50, -.38)], .400, .410)
    for side in (-1, 1):
        s.box("trim", (side * .625, .335, -.02), (.090, .026, .60), .008, 1)
        s.tube("chrome", [(side * .672, .340, -.32), (side * .672, .340, .28)], .009, 5)
    # Nose: a rounded cowl over the front wheel.
    nose = [(.545, .255, .190, -.840, 0, 2.3), (.605, .375, .285, -.855, 0, 2.4), (.720, .430, .310, -.860, 0, 2.4), (.850, .428, .275, -.850, 0, 2.35), (.945, .395, .205, -.825, 0, 2.3), (.995, .330, .135, -.800, 0, 2.2)]
    s.loft("body", nose, 18)
    s.prism("body", [(-.30, -.70), (.30, -.70), (.40, -.60), (-.40, -.60)], .39, .74)
    s.disc("chrome", (0, .775, -1.150), [(.104, 0), (.100, .036), (.084, .044)], -1, 18)
    s.disc("headlight", (0, .775, -1.156), [(.086, .036), (.050, .056), (0, .064)], -1, 16)
    for side in (-1, 1):
        s.ball("chrome", (side * .285, .845, -1.060), (.040, .032, .034), 9, 6)
        s.ball("accent", (side * .290, .845, -1.074), (.030, .024, .030), 9, 6)
        # Chrome whisker sweeping back from the lamp.
        s.tube("chrome", [(side * .120, .775, -1.158), (side * .260, .745, -1.110), (side * .400, .735, -.965), (side * .436, .740, -.840)], .0085, 4, 3)
    s.box("chrome", (0, .920, -1.040), (.100, .014, .012), 0)
    s.box("accent", (0, .632, -1.142), (.300, .080, .010), 0, 1, Matrix.Rotation(-.22, 3, "X"))
    s.sheet("trim", 1, 1, lambda u, v: Vector((.110 * (2 * v - 1), .632 + .018 * (2 * u - 1), -1.151 - .004 * (2 * u - 1))), (0, 0, -1))
    # Dash, bars and the screen in its frame.
    s.box("trim", (0, .960, -.655), (.560, .080, .100), .020, 1)
    s.disc("chrome", (.0, .985, -.607), [(.048, 0), (.044, .012), (0, .013)], 1, 12)
    s.tube("trim", [(0, .62, -.66), (0, 1.02, -.520)], .022, 6)
    s.tube("chrome", [(-.310, 1.055, -.430), (-.17, 1.045, -.490), (0, 1.030, -.515), (.17, 1.045, -.490), (.310, 1.055, -.430)], .012, 6, 2)
    for side in (-1, 1):
        s.tube("trim", [(side * .320, 1.056, -.426), (side * .210, 1.049, -.478)], .018, 7)
        s.tube("chrome", [(side * .432, 1.22, -.735), (side * .560, 1.235, -.760)], .008, 4)
        s.ball("trim", (side * .600, 1.245, -.758), (.060, .078, .018), 10, 6)
        s.sheet("chrome", 1, 4, lambda u, v, side=side: Vector((side * .600 + .046 * (2 * v - 1), 1.245 + .062 * (2 * u - 1) * (1 - .4 * (2 * v - 1) ** 2), -.7385)), (0, 0, 1))
    screen = lambda u, v: Vector(((2 * v - 1) * mix(.405, .425, u), mix(1.000, 1.700, u), mix(-.800, -.640, u) - .030 * (1 - (2 * v - 1) ** 2)))
    s.sheet("glass", 2, 8, lambda u, v: screen(mix(.02, .98, u), mix(.02, .98, v)), (0, .3, -1))
    rim = [screen(0, v / 6) for v in range(7)] + [screen(u / 3, 1) for u in (1, 2)] + [screen(1, 1 - v / 6) for v in range(7)] + [screen(1 - u / 3, 0) for u in (1, 2)]
    s.tube("trim", rim, .016, 5, closed=True)
    s.tube("trim", [screen(.05, .5) + Vector((0, .004, -.012)), screen(.52, .22) + Vector((0, .004, -.012))], .006, 4)
    # Driver's saddle on its box.
    s.box("body", (0, .540, -.020), (.420, .270, .360), .030, 1)
    s.box("trim", (0, .725, -.030), (.460, .110, .420), .040, 2)
    s.box("trim", (0, .930, .185), (.420, .300, .070), .030, 2, Matrix.Rotation(-.14, 3, "X"))
    # Passenger tub: painted outside, lined inside, with a chrome rail.
    rise = lambda v: .40 + .30 + .24 * smooth(math.sin(math.pi * v), .0, .55)
    wall = lambda inset: (lambda u, v: tub_plan(v, inset) + Vector((0, mix(.330, rise(v), u) + 0 * u, 0)))
    for inset, paint, sign in ((0, "body", 1), (.030, "roof", -1)):
        surface = wall(inset)
        vertices = [surface(i / 3, j / 24) for i in range(4) for j in range(25)]
        faces = [(i * 25 + j, i * 25 + j + 1, (i + 1) * 25 + j + 1, (i + 1) * 25 + j) for i in range(3) for j in range(24)]
        shell = kit.make_object("tub", (vertices, faces), ["x"])
        centre = Vector((0, .6, .6))
        if sum(p.normal.dot(p.center - centre) for p in shell.data.polygons) * sign < 0:
            shell.data.flip_normals()
        s.add(kit.shade(shell, 180), paint)
    s.tube("chrome", [tub_plan(j / 24, .015) + Vector((0, rise(j / 24) + .006, 0)) for j in range(25)], .016, 5)
    # Buttoned bench.
    s.box("body", (0, .500, .760), (1.16, .200, .480), .010, 1)
    s.box("roof", (0, .665, .735), (1.18, .150, .540), .050, 1)
    s.box("roof", (0, .960, 1.105), (1.14, .480, .130), .050, 1, Matrix.Rotation(-.12, 3, "X"))
    for x in (-.38, -.19, 0, .19, .38):
        s.box("trim", (x, .960, 1.036), (.008, .400, .010), 0, 1, Matrix.Rotation(-.12, 3, "X"))
    # Rear mudguards stand proud of the tub.
    for side in (-1, 1):
        s.arch("body", (side * .615, TUK_WHEEL, TUK_REAR), .318, .118, 8, 172, .030, 12)
        s.tube("chrome", [(side * .735, TUK_WHEEL + .320 * math.sin(math.radians(a)), TUK_REAR + .320 * math.cos(math.radians(a))) for a in range(8, 173, 14)], .008, 4)
        # Lamps, bumper and posts.
        s.box("chrome", (side * .450, .560, 1.268), (.110, .170, .030), .012, 1)
        s.sheet("taillight", 1, 3, lambda u, v, side=side: Vector((side * .450 + .042 * (2 * v - 1), mix(.565, .630, u), 1.290 - .006 * (2 * v - 1) ** 2)), (0, 0, 1))
        s.sheet("accent", 1, 3, lambda u, v, side=side: Vector((side * .450 + .042 * (2 * v - 1), mix(.490, .555, u), 1.290 - .006 * (2 * v - 1) ** 2)), (0, 0, 1))
        s.tube("chrome", [(side * .628, .700, .345), (side * .640, 1.20, .320), (side * .612, 1.735, .300)], .015, 6, 2)
        s.tube("chrome", [(side * .600, .930, 1.120), (side * .612, 1.32, 1.110), (side * .592, 1.735, 1.050)], .015, 6, 2)
        s.tube("chrome", [(side * .560, 1.400, .318), (side * .640, 1.400, .318)], .010, 4)
    s.tube("chrome", [(-.52, .395, 1.330), (-.30, .390, 1.365), (.30, .390, 1.365), (.52, .395, 1.330)], .018, 6, 2)
    s.box("accent", (0, .500, 1.284), (.300, .085, .010), 0)
    s.sheet("trim", 1, 1, lambda u, v: Vector((.110 * (2 * v - 1), .500 + .018 * (2 * u - 1), 1.2905)), (0, 0, 1))
    # Spare wheel under a painted cover.
    s.disc("trim", (0, .775, 1.270), [(.205, 0), (.212, .050), (.190, .078)], 1, 20)
    s.disc("body", (0, .775, 1.270), [(.190, .078), (.150, .092), (0, .096)], 1, 20)
    s.disc("chrome", (0, .775, 1.360), [(.045, 0), (.036, .012), (0, .016)], 1, 10)

    # Canopy: crowned cloth, a lining, scalloped valance and piping.
    half, front, rear = .735, -.760, 1.285

    def top(x, z):
        t = (z - front) / (rear - front)
        return 1.745 + .105 * (1 - (x / half) ** 2) ** .8 + .030 * math.sin(math.pi * t)

    s.add(kit.grid("top", s.key("roof"), 6, 8, lambda u, v: Vector((mix(-half, half, v), top(mix(-half, half, v), mix(front, rear, u)), mix(front, rear, u))), (0, 1, 0)))
    s.add(kit.grid("lining", s.key("roof"), 4, 6, lambda u, v: Vector((mix(-half, half, v), top(mix(-half, half, v), mix(front, rear, u)) - .018, mix(front, rear, u))), (0, -1, 0)))
    for axis, span, n in (("x", 2 * half, 9), ("z", rear - front, 13)):
        for sign in (-1, 1):
            def edge(v, axis=axis, sign=sign):
                if axis == "x":
                    x, z = mix(-half, half, v), front if sign < 0 else rear
                else:
                    x, z = sign * half, mix(front, rear, v)
                return Vector((x, top(x, z), z))

            out = Vector((0, 0, sign)) if axis == "x" else Vector((sign, 0, 0))

            def valance(u, v, edge=edge, out=out, n=n):
                drop = .070 + .040 * abs(math.sin(math.pi * v * n / 2))
                return edge(v) + out * (.010 * u) - Vector((0, drop * u, 0))

            s.sheet("roof", 1, n * 2, valance, tuple(out), "roof")
            s.tube("accent", [valance(1, j / (n * 2)) for j in range(n * 2 + 1)], .0065, 3)
            s.tube("accent", [edge(j / 6) for j in range(7)], .010, 4)

    f = Kit("front")
    f.arch("body", (0, TUK_WHEEL, TUK_FRONT), .306, .088, 20, 176, .022, 12)
    for side in (-1, 1):
        f.tube("trim", [(side * .090, TUK_WHEEL, TUK_FRONT), (side * .085, .600, -.930)], .020, 6)
        f.disc("chrome", (side * .090, TUK_WHEEL, TUK_FRONT), [(.024, 0), (0, .004)], -1, 8)
    return s.parts + f.parts


def seated(k, x, seat, z, coat, hair, driving=False, cap=None, sway=0.0):
    """Someone upright on a bench or saddle, with hands on the bars or lap."""
    at = lambda y, w, d, dz, p=2.3: (seat + y, w, d, z + dz, x + sway * y, p)
    k.loft(coat, [at(.02, .150, .118, 0), at(.14, .160, .114, .005), at(.28, .157, .106, .006), at(.40, .176, .112, .002), at(.51, .186, .104, 0, 2.15), at(.575, .140, .086, 0, 2.05), at(.61, .072, .062, 0, 2)], 8)
    k.loft("skin", [(seat + .59, .052, .050, z, x + sway * .6), (seat + .70, .049, .049, z - .004, x + sway * .7)], 7, (False, False))
    for side in (-1, 1):
        shoulder = Vector((x + side * .150 + sway * .55, seat + .535, z))
        out = Vector((x + side * .215 + sway * .5, seat + .47, z - .01))
        if driving:
            bend, wrist = Vector((x + side * .285, seat + .290, z - .150)), Vector((side * .275, 1.075, -.395))
        else:
            bend, wrist = Vector((x + side * .235, seat + .245, z - .030)), Vector((x + side * .105, seat + .175, z - .255))
        limb(k, coat, [shoulder, out, bend, bend.lerp(wrist, .72)], (.046, .056, .045, .035), 6)
        limb(k, "skin", [bend.lerp(wrist, .66), wrist], (.028, .026), 6)
        k.ball("skin", wrist + (wrist - bend).normalized() * .035, (.034, .024, .046), 7, 5)
        knee = Vector((x + side * .115, seat + .055, z - .430))
        foot = Vector((x + side * .110, .475, z - .400 if not driving else z - .470))
        limb(k, "occupant", [(x + side * .078, seat + .055, z - .01), (x + side * .100, seat + .070, z - .210), knee, knee.lerp(foot, .55), foot], (.085, .082, .066, .056, .050), 6)
        k.box("trim", (foot.x, .445, foot.z - .055), (.088, .070, .240), .018, 1)
    head(k, (x + sway * .8, seat + .758, z - .012), hair, cap, cap is not None)


def tuktuk_people():
    r, g = Kit("rider"), Kit("guests")
    seated(r, 0, .770, -.020, "jacket", "trim", True, "helmet")
    seated(g, -.300, .735, .800, "accent", "trim", sway=.02)
    seated(g, .290, .735, .800, "trim", "occupant", sway=-.03)
    return r.parts + g.parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    for name, makers in (("scooter", (scooter, scooter_rider)), ("tuktuk", (tuktuk, tuktuk_people))):
        kit.reset()
        objects = [obj for make in makers for obj in make()]
        kit.export(out.replace("two_three.json", f"{name}.json"), objects)
        for group in sorted({m.name.split(":")[0] for m in bpy.data.materials if ":" in m.name}):
            count = sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons if o.data.materials[p.material_index].name.startswith(group + ":"))
            print(f"  {name}-{group}: {count}")
        if shot != "-":
            paints = dict(kit.PREVIEW)
            paints.update({
                "body": ((.38, .035, .026), .25, .1) if name == "scooter" else ((.028, .21, .19), .25, .1),
                "roof": ((.80, .72, .57), .7, 0), "occupant": ((.02, .03, .05), .9, 0), "skin": ((.48, .24, .14), .6, 0),
                "jacket": ((.05, .10, .17), .85, 0), "helmet": ((.78, .72, .60), .3, 0),
                "accent": ((.70, .62, .48), .5, 0) if name == "scooter" else ((.58, .36, .03), .5, 0),
            })
            tints = {m.name: paints.get(m.name.split(":")[-1], ((.5, .5, .5), .6, 0)) for m in bpy.data.materials}
            for z, x, r in (((-.65, 0, .32), (.65, 0, .32)) if name == "scooter" else ((-.98, 0, .27), (.86, -.58, .27), (.86, .58, .27))):
                tyre = kit.lathe("tyre", "tyre", [(r * .55, -.05), (r * .9, -.055), (r, 0), (r * .9, .055), (r * .55, .05)], 24)
                for v in tyre.data.vertices:
                    v.co = Vector((x + v.co.y, r + v.co.x, z + v.co.z))
                objects.append(tyre)
            tints["tyre"] = ((.01, .01, .01), .9, 0)
            far = 1 if name == "scooter" else 1.45
            kit.preview(shot + "-" + name, objects, [(1.75 * far, 1.35, -2.35 * far), (-1.7 * far, 1.55, 2.3 * far)], (0, .85, 0), (900, 800), 42, tints)
