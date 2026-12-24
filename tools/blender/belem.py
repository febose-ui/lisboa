"""Torre de Belém on its mapped plan (OSM way 24341353).

Local axes come from the survey: +X points over the river, so the bastion runs
out along +X and the tower stands at the landward end. The footbridge lands
beside the tower and reaches the bastion door at x = -11, z = -9.4. Heights
and carving are an original interpretation, not a survey. One part, `stone`,
with absolute vertex colours."""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit
from kit import mix, smooth

LIOZ = (.560, .475, .345)
PALE = (.680, .600, .465)
WORN = (.400, .335, .240)
DAMP = (.150, .145, .105)
VOID = (.016, .016, .018)

# Wall line, just inside the mapped ring so turrets and mouldings fit in it.
BASTION = [(-10.9, -11.3), (13.4, -11.4), (19.0, -4.3), (18.9, 4.9), (13.4, 11.8), (-10.4, 12.0)]
X0, X1, Z0, Z1 = -19.3, -9.6, -6.6, 7.4
DECK, WALK, TOP = 7.7, 21.7, 26.3
PARTS = []


def paint(obj, colour, shade=None):
    """Tint a piece, then weather it: tide line, rain streaks and soot under ledges."""
    stale = obj.data.color_attributes.get("Col")
    if stale:
        obj.data.color_attributes.remove(stale)
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(obj.data.vertices):
        x, y, z = v.co
        if colour is VOID:
            layer.data[i].color = (*VOID, 1)
            continue
        k = 1.0
        for ledge in (DECK - .3, 12.6, 17.3, WALK - .9, TOP - .2):
            k *= 1 - .12 * smooth(y, ledge - 1.3, ledge - .05) * (y < ledge)
        k *= .93 + .07 * math.sin(x * 2.1 + z * 1.7) * math.sin(y * .9 + x)
        if shade:
            k *= shade(v.co)
        tide = 1 - smooth(y, .15, 1.9)
        layer.data[i].color = (*(mix(c * k, d, tide * .72) for c, d in zip(colour, DAMP)), 1)
    PARTS.append(obj)
    return obj


class Wall:
    """Coordinates on one face: `s` along it from the left, `y` up, `d` outward."""

    def __init__(self, a, b, centre):
        self.a = Vector((a[0], 0, a[1]))
        along = Vector((b[0] - a[0], 0, b[1] - a[1]))
        self.length = along.length
        self.u = along.normalized()
        self.n = Vector((self.u.z, 0, -self.u.x))
        middle = self.a + along / 2 - Vector((centre[0], 0, centre[1]))
        if self.n.dot(middle) < 0:
            self.n = -self.n

    def at(self, s, y, d=0.0):
        return self.a + self.u * s + self.n * d + Vector((0, y, 0))

    def prism(self, colour, outline, d0, d1, shade=None, closed=False, flat=False):
        """Extrude an outline of (s, y) from depth d0 to d1.

        The buried back is dropped unless `closed`; `flat` keeps only the front."""
        bm = bmesh.new()
        front = [bm.verts.new(self.at(s, y, d1)) for s, y in outline]
        back = [bm.verts.new(self.at(s, y, d0)) for s, y in outline]
        n = len(outline)
        bm.faces.new(front)
        bm.faces.new(list(reversed(back)))
        for i in range(n):
            bm.faces.new((back[i], back[(i + 1) % n], front[(i + 1) % n], front[i]))
        kit.face_outward(bm)
        if not closed:
            facing = lambda f: f.normal.dot(self.n)
            drop = [f for f in bm.faces if (facing(f) < .9 if flat else facing(f) < -.9)]
            bmesh.ops.delete(bm, geom=drop, context="FACES")
        return paint(kit.shade(kit.make_object("prism", bm, ["stone"]), 34), colour, shade)

    def block(self, colour, s0, s1, y0, y1, d0, d1, shade=None, closed=False, flat=False):
        return self.prism(colour, [(s0, y0), (s1, y0), (s1, y1), (s0, y1)], d0, d1, shade, closed, flat)

    def ring(self, colour, s, y, radius, thickness, d, tilt=0.0, sides=3, steps=12):
        """A hoop standing on the face; `tilt` turns it for an armillary band."""
        points = []
        for i in range(steps):
            a = 2 * math.pi * i / steps
            across = radius * math.cos(a) * math.cos(tilt)
            points.append(self.at(s + across, y + radius * math.sin(a), d + radius * math.cos(a) * math.sin(tilt)))
        return paint(kit.tube("ring", "stone", points, thickness, sides, closed=True), colour)


def loop_walls(corners):
    centre = (sum(x for x, _ in corners) / len(corners), sum(z for _, z in corners) / len(corners))
    return [Wall(a, b, centre) for a, b in zip(corners, corners[1:] + corners[:1])]


def offset(corners, distance):
    """Push a convex outline outward."""
    walls = loop_walls(corners)
    out = []
    for i, corner in enumerate(corners):
        a, b = walls[i - 1].n, walls[i].n
        bisector = (a + b).normalized()
        out.append((corner[0] + bisector.x * distance / bisector.dot(a), corner[1] + bisector.z * distance / bisector.dot(a)))
    return out


def solid(corners, y0, y1, colour, top=None, shade=None, cuts=()):
    """Prism over a plan outline, optionally tapering to `top`, sliced at `cuts`."""
    top = top or corners
    bm = bmesh.new()
    levels = [y0, *cuts, y1]
    rings = []
    for y in levels:
        t = (y - y0) / (y1 - y0)
        rings.append([bm.verts.new((mix(a[0], b[0], t), y, mix(a[1], b[1], t))) for a, b in zip(corners, top)])
    n = len(corners)
    for low, high in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    kit.face_outward(bm)
    return paint(kit.shade(kit.make_object("solid", bm, ["stone"]), 30), colour, shade)


def lathe(colour, profile, x, z, segments=10, base=0.0, flute=0.0):
    """Turned piece; `flute` pinches alternate segments into melon ribs."""
    obj = kit.lathe("turned", "stone", profile, segments, (0, 0, 0))
    for v in obj.data.vertices:
        r = math.hypot(v.co.x, v.co.z)
        if flute and r > 1e-4:
            a = math.atan2(v.co.x, v.co.z)
            k = 1 - flute * (round(a / (2 * math.pi) * segments) % 2)
            v.co.x *= k
            v.co.z *= k
        v.co += Vector((x, base, z))
    return paint(kit.shade(obj, 28 if flute else 40), colour)


def arch(s, width, base, spring, steps=6, point=1.0):
    r = width / 2
    return [(s - r, base), (s + r, base)] + [(s + r * math.cos(math.pi * i / steps), spring + r * point * math.sin(math.pi * i / steps)) for i in range(steps + 1)]


def carve(obj, openings):
    """Cut recesses through `openings`: (wall, outline, depth), then darken their backs."""
    joined = bmesh.new()
    for wall, outline, depth in openings:
        tool = wall.prism(LIOZ, outline, -depth, .6, closed=True)
        PARTS.remove(tool)
        joined.from_mesh(tool.data)
        bpy.data.objects.remove(tool)
    kit.face_outward(joined)
    cutter = kit.make_object("cutter", joined, ["stone"])
    cut = obj.modifiers.new("cut", "BOOLEAN")
    cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
    kit.apply_modifiers(obj)
    bpy.data.objects.remove(cutter)
    kit.shade(obj, 30)
    PARTS.remove(obj)
    bounds = [(w, min(a for a, _ in o) - .02, max(a for a, _ in o) + .02, min(b for _, b in o) - .02, max(b for _, b in o) + .02) for w, o, _ in openings]

    def recess(co):
        """Jambs fall into shadow towards the back of each opening."""
        for wall, s0, s1, y0, y1 in bounds:
            local = co - wall.a
            if -1.2 < local.dot(wall.n) < -.1 and s0 < local.dot(wall.u) < s1 and y0 < co.y < y1:
                return .10
        return 1

    paint(obj, LIOZ, recess)
    for wall, outline, depth in openings:
        wall.prism(VOID, outline, -depth + .01, -depth + .05, flat=True)


def rope(corners, y, out, thickness=.13, step=.80):
    """Manueline cable: a bead for every turn of the strand, knotted at corners."""
    for wall in loop_walls(offset(corners, out)):
        n = max(4, int(wall.length / step))
        points = [wall.at(wall.length * i / n, y) for i in range(n + 1)]
        paint(kit.tube("rope", "stone", points, lambda t, n=n: thickness * (1.12 if round(t * n) % 2 else .80), 4), PALE)
    for x, z in offset(corners, out):
        paint(kit.ellipsoid("knot", "stone", (x, y, z), (thickness * 1.7,) * 3, 6, 4), PALE)


def moulding(corners, y0, y1, out, colour=PALE):
    solid(offset(corners, out * .55), y0, mix(y0, y1, .45), colour, offset(corners, out))
    solid(offset(corners, out), mix(y0, y1, .45), y1, colour)


def shields(wall, y, d, pitch=1.62, ends=.95, height=1.42):
    """Battlements shaped as shields, each with the cross of the Order of Christ."""
    span = wall.length - 2 * ends
    n = max(1, round(span / pitch))
    for i in range(n):
        s = ends + span * (i + .5) / n
        w = .56
        wall.prism(PALE, [(s - .34, y), (s + .34, y), (s + w, y + .42), (s + w, y + height), (s - w, y + height), (s - w, y + .42)], d - .26, d, closed=True)
        cy = y + height * .60
        wall.block(WORN, s - .085, s + .085, cy - .42, cy + .42, d, d + .030, flat=True)
        wall.block(WORN, s - .36, s + .36, cy - .085, cy + .085, d, d + .034, flat=True)


def turret(x, z, y, away, tall=2.35, radius=.93):
    """Bartizan: carved corbel, drum with sight slits, ribbed melon dome."""
    lathe(LIOZ, [(.12, -2.10), (.34, -1.66), (.66, -.98), (radius, -.30), (radius + .10, -.14), (radius + .10, 0)], x, z, 10, y)
    lathe(PALE, [(radius, 0), (radius, tall)], x, z, 10, y)
    lathe(PALE, [(radius + .02, tall - .12), (radius + .15, tall + .03), (radius + .15, tall + .17), (radius - .06, tall + .20)], x, z, 10, y)
    lathe(LIOZ, [(radius - .06, tall + .18), (radius + .03, tall + .48), (radius - .05, tall + .84), (radius * .70, tall + 1.18), (.14, tall + 1.46)], x, z, 10, y, .13)
    lathe(PALE, [(.14, tall + 1.42), (.19, tall + 1.56), (.08, tall + 1.70), (0, tall + 2.0)], x, z, 6, y)
    for turn in (-.95, 0, .95):
        a = math.atan2(away[0], away[1]) + turn
        out = Vector((math.sin(a), 0, math.cos(a)))
        slit = kit.rounded_box("slit", "stone", Vector((x, y + tall * .62, z)) + out * (radius - .02), (.20, .92, .10), 0, 1, Matrix.Rotation(a, 3, "Y"))
        paint(slit, VOID)


# ---- bastion ----------------------------------------------------------------------
def bastion():
    walls = loop_walls(BASTION)
    solid(offset(BASTION, .55), 0, 1.25, WORN, offset(BASTION, .04))
    body = solid(BASTION, 0, DECK, LIOZ, cuts=(1.9, 3.6, 5.6))
    openings = []
    for index, wall in enumerate(walls):
        if index == 5:
            continue  # Landward face: the tower and the door.
        n = max(2, round(wall.length / 4.6))
        for i in range(n):
            s = wall.length * (i + .5) / n
            openings.append((wall, arch(s, 1.45, 1.75, 2.75, 5, .55), .8))
            wall.prism(PALE, [(s - 1.0, 1.50), (s + 1.0, 1.50), (s + .86, 1.74), (s - .86, 1.74)], 0, .20)
            outline = arch(s, 1.95, 2.72, 2.75, 5, .60)[2:]
            inner = arch(s, 1.45, 2.72, 2.75, 5, .55)[2:]
            for j in range(5):
                wall.prism(PALE, [inner[j], outline[j], outline[j + 1], inner[j + 1]], 0, .13)
            # Barrel just visible in the splay.
            muzzle = kit.tube("gun", "stone", [wall.at(s, 2.18, -.7), wall.at(s, 2.20, -.12)], .16, 7)
            paint(muzzle, VOID)
    landward = walls[5]
    door = landward.length - 0.0
    # The bridge meets the wall at z = -9.4.
    s = (Vector((landward.a.x, 0, -9.4)) - landward.a).dot(landward.u)
    openings.append((landward, arch(s, 1.5, .36, 2.05, 7), .6))
    carve(body, openings)
    for side in (-1, 1):
        landward.block(PALE, s + side * 1.02 - .17, s + side * 1.02 + .17, .20, 2.15, 0, .24)
    outer, inner = arch(s, 2.38, 2.05, 2.08, 9)[2:], arch(s, 1.70, 2.05, 2.08, 9)[2:]
    for j in range(9):
        landward.prism(PALE, [inner[j], outer[j], outer[j + 1], inner[j + 1]], 0, .24)
    landward.prism(PALE, [(s - .42, 3.50), (s + .42, 3.50), (s + .42, 4.10), (s, 4.55), (s - .42, 4.10)], 0, .16)
    landward.block(WORN, s - .05, s + .05, 3.60, 4.25, .15, .20)
    landward.block(WORN, s - .27, s + .27, 3.92, 4.02, .15, .20)

    moulding(BASTION, 4.55, 4.95, .22)
    rope(BASTION, 5.55, .10, .15, 1.25)
    # Corbel table under the parapet.
    for wall in walls:
        n = int(wall.length / 2.1)
        for i in range(n):
            s0 = wall.length * (i + .5) / n
            wall.prism(LIOZ, [(s0 - .16, 6.75), (s0 + .16, 6.75), (s0 + .22, 7.32), (s0 - .22, 7.32)], 0, .30)
    moulding(BASTION, 7.28, DECK, .42)
    edge = offset(BASTION, .30)
    for wall in loop_walls(edge):
        wall.block(LIOZ, 0, wall.length, DECK, DECK + .55, -.34, 0, closed=True)
        shields(wall, DECK + .55, 0)
    # Paved terrace with the cloister well, its balustrade and pinnacles.
    solid(offset(BASTION, -.1), DECK - .02, DECK + .03, PALE)
    well = [(-1.6, -3.1), (8.4, -3.1), (8.4, 3.7), (-1.6, 3.7)]
    solid(well, DECK + .03, DECK + .05, VOID)
    for wall in loop_walls(well):
        wall.block(PALE, -.1, wall.length + .1, DECK, DECK + .18, -.12, .16)
        wall.block(PALE, -.1, wall.length + .1, DECK + .92, DECK + 1.08, -.10, .12)
        n = int(wall.length / 1.6)
        for i in range(n):  # Pierced panels: a mullion and a small ogive head.
            a, b = wall.length * i / n, wall.length * (i + 1) / n
            wall.block(LIOZ, a - .05, a + .05, DECK + .18, DECK + .92, -.04, .06)
            wall.prism(LIOZ, [(a + .05, DECK + .92), (a + .05, DECK + .66), ((a + b) / 2, DECK + .86), (b - .05, DECK + .66), (b - .05, DECK + .92)], -.03, .05)
    for x, z in well:
        lathe(PALE, [(.20, 0), (.20, 1.30), (.28, 1.38), (.15, 1.55), (.08, 2.15), (.13, 2.24), (0, 2.42)], x, z, 6, DECK)
    virgin(9.6, .3)
    for (x, z), (ox, oz) in zip(BASTION, offset(BASTION, 1)):
        out = Vector((ox - x, 0, oz - z)).normalized()
        turret(x - out.x * .34, z - out.z * .34, DECK + .35, (out.x, out.z))


def virgin(x, z):
    """Our Lady of Safe Homecoming under her canopy, looking back at the tower."""
    lathe(PALE, [(.62, 0), (.62, .22), (.44, .34), (.40, 1.10), (.56, 1.22), (.56, 1.36)], x, z, 8, DECK)
    base = DECK + 1.36
    lathe(PALE, [(.36, 0), (.33, .55), (.26, 1.05), (.29, 1.36), (.15, 1.60), (.10, 1.66)], x, z, 9, base)
    paint(kit.ellipsoid("head", "stone", (x, base + 1.80, z), (.125, .155, .135), 8, 6), PALE)
    lathe(WORN, [(.13, 1.90), (.17, 2.04), (.10, 2.04)], x, z, 7, base)
    paint(kit.ellipsoid("child", "stone", (x - .24, base + 1.22, z + .12), (.12, .20, .12), 7, 5), PALE)
    back = Wall((x + .46, z + .62), (x + .46, z - .62), (x + 5, z))
    back.block(LIOZ, 0, 1.24, base - .02, base + 2.35, -.16, 0)
    back.prism(PALE, [(-.10, base + 2.30), (1.34, base + 2.30), (1.20, base + 2.62), (.62, base + 3.35), (.04, base + 2.62)], -.22, .72)


# ---- tower -----------------------------------------------------------------------
TOWER = [(X0, Z0), (X1, Z0), (X1, Z1), (X0, Z1)]


def gallery(wall, middle, bays, bay, floor, project):
    """Arcaded balcony on corbels with a pierced parapet and a stone roof."""
    half = bays * bay / 2
    a, b = middle - half, middle + half
    n = bays + 1
    for i in range(n):  # Three-step corbels.
        s = a + (b - a) * i / (n - 1)
        s = min(max(s, a + .16), b - .16)
        for k in range(3):
            wall.block(LIOZ, s - .15, s + .15, floor - 1.05 + k * .30, floor - .72 + k * .30, 0, project * (.34 + .30 * k))
    wall.block(PALE, a - .14, b + .14, floor - .16, floor + .10, 0, project + .12)
    wall.block(PALE, a - .08, b + .08, floor + .98, floor + 1.12, project - .20, project + .07)
    wall.block(VOID, a + .1, b - .1, floor + .1, floor + 3.15, .015, .05)
    spring, crown = floor + 2.30, floor + 3.40
    for i in range(bays):
        s0, s1 = a + bay * i, a + bay * (i + 1)
        # Tracery: a cross in every parapet panel.
        wall.block(LIOZ, s0 + .06, s1 - .06, floor + .10, floor + .22, project - .14, project)
        c = (s0 + s1) / 2
        wall.block(LIOZ, c - .06, c + .06, floor + .2, floor + 1.0, project - .13, project - .01)
        wall.block(LIOZ, s0 + .1, s1 - .1, floor + .54, floor + .66, project - .13, project - .01)
        r = bay / 2 - .13
        curve = [(c + r * math.cos(math.pi * j / 8), spring + r * 1.05 * math.sin(math.pi * j / 8)) for j in range(9)]
        wall.prism(PALE, [(s1, crown), (s1, spring), *curve, (s0, spring), (s0, crown)], project - .26, project)
    for i in range(bays + 1):
        s = a + bay * i
        foot = wall.at(min(max(s, a + .10), b - .10), 0, project - .13)
        lathe(PALE, [(.15, .10), (.15, 1.16), (.095, 1.26), (.095, 2.06), (.17, 2.34)], foot.x, foot.z, 6, floor)
    # Solid cheeks close the ends against the wall.
    for s in (a, b):
        wall.prism(PALE, [(s - .10, crown), (s + .10, crown), (s + .10, spring - .1), (s - .10, spring - .1)], 0, project - .1)
        wall.block(LIOZ, s - .07, s + .07, floor + .10, floor + 1.05, 0, project - .1)
    wall.prism(WORN, [(a - .22, crown), (b + .22, crown), (b + .10, crown + .16), (a - .10, crown + .16)], 0, project + .20)
    wall.prism(WORN, [(a - .10, crown + .16), (b + .10, crown + .16), (b - .15, crown + .52), (a + .15, crown + .52)], 0, project * .72)
    for i in range(bays + 1):  # Cresting.
        s = a + (b - a) * i / bays
        wall.prism(PALE, [(s - .10, crown + .12), (s + .10, crown + .12), (s, crown + .46)], project, project + .12)


def lancets(wall, s, base, openings, height=1.55, wide=.62):
    """Twin round-headed lights under one hood, split by a colonnette."""
    for side in (-1, 1):
        openings.append((wall, arch(s + side * (wide / 2 + .10), wide, base, base + height, 5), .42))
    r0, r1 = wide + .26, wide + .52
    spring = base + height
    for j in range(8):
        a0, a1 = math.pi * j / 8, math.pi * (j + 1) / 8
        wall.prism(PALE, [(s + r0 * math.cos(a0), spring + r0 * .95 * math.sin(a0)), (s + r1 * math.cos(a0), spring + r1 * .95 * math.sin(a0)), (s + r1 * math.cos(a1), spring + r1 * .95 * math.sin(a1)), (s + r0 * math.cos(a1), spring + r0 * .95 * math.sin(a1))], 0, .17)
    for side in (-1, 1):
        edge = s + side * (wide + .39)
        wall.block(PALE, edge - .13, edge + .13, base - .05, spring + .02, 0, .15)
    wall.block(PALE, s - wide - .62, s + wide + .62, base - .30, base - .05, 0, .26)
    shaft = wall.at(s, 0, .02)
    lathe(PALE, [(.10, 0), (.07, .12), (.07, height - .15), (.12, height)], shaft.x, shaft.z, 6, base)


def tower():
    solid(offset(TOWER, .45), 0, 1.4, WORN, offset(TOWER, .05))
    body = solid(TOWER, 0, WALK + .2, LIOZ, cuts=(2.2, 6.5, 11.4, 16.0, 19.5))
    walls = loop_walls(TOWER)
    river = max(walls, key=lambda w: w.n.x)
    openings = []
    for wall in walls:
        middle = wall.length / 2
        if wall is river:
            gallery(wall, middle, 7, 1.52, 12.7, 1.45)
            spots = (middle - 3.9, middle + 3.9)
        else:
            gallery(wall, middle, 2, 1.55, 12.7, .92)
            spots = (middle - 2.5, middle + 2.5)
        for s in spots:
            lancets(wall, s, 18.1, openings)
        for s in (middle - 2.9, middle + 2.9):  # Governor's floor: small square lights.
            openings.append((wall, [(s - .42, 9.7), (s + .42, 9.7), (s + .42, 10.95), (s - .42, 10.95)], .5))
            wall.block(PALE, s - .62, s + .62, 9.46, 9.70, 0, .18)
            wall.prism(PALE, [(s - .66, 11.0), (s + .66, 11.0), (s + .66, 11.18), (s, 11.55), (s - .66, 11.18)], 0, .18)
        if wall.n.x < .5:  # Arrow slits to the vaults on the outer faces.
            for s in (middle - 2.2, middle + 2.2):
                openings.append((wall, [(s - .13, 4.2), (s + .13, 4.2), (s + .13, 5.7), (s - .13, 5.7)], .45))
    carve(body, openings)
    moulding(TOWER, 8.35, 8.75, .26)
    rope(TOWER, 9.05, .10, .13)
    rope(TOWER, 17.55, .10, .13)
    for x, z in TOWER:  # Slim corner shafts tie the ropes together.
        lathe(PALE, [(.24, 1.4), (.20, 1.7), (.20, 20.2), (.26, 20.4)], x, z, 7)

    # River front: the arms of Manuel I between two armillary spheres.
    s = river.length / 2
    river.prism(PALE, [(s - .86, 18.35), (s, 17.95), (s + .86, 18.35), (s + .86, 20.05), (s - .86, 20.05)], 0, .22)
    river.prism(LIOZ, [(s - .62, 18.55), (s, 18.25), (s + .62, 18.55), (s + .62, 19.85), (s - .62, 19.85)], .22, .32)
    for dx, dy in ((0, .42), (-.30, .12), (.30, .12), (0, .12), (0, -.20)):  # The five quinas.
        river.block(WORN, s + dx - .10, s + dx + .10, 19.10 + dy - .13, 19.10 + dy + .13, .31, .38)
    river.prism(PALE, [(s - .66, 20.10), (s + .66, 20.10), (s + .82, 20.72), (s + .42, 20.42), (s, 20.86), (s - .42, 20.42), (s - .82, 20.72)], 0, .26)
    for side in (-1, 1):
        c = s + side * 1.92
        for tilt in (0, .9, -.9):
            river.ring(PALE, c, 19.15, .62, .045, .34, tilt)
        river.prism(PALE, [(c - .60, 18.86), (c - .52, 18.72), (c + .60, 19.44), (c + .52, 19.58)], .90, .97)
        river.block(PALE, c - .05, c + .05, 18.05, 20.15, .28, .38)

    # Machicolated walk, shield battlements and corner turrets.
    for wall in walls:
        n = round(wall.length / 1.3)
        for i in range(n):
            s0 = wall.length * (i + .5) / n
            wall.prism(LIOZ, [(s0 - .15, 20.75), (s0 + .15, 20.75), (s0 + .21, 21.42), (s0 - .21, 21.42)], 0, .52)
    moulding(TOWER, 21.38, WALK, .66)
    solid(offset(TOWER, .60), WALK, WALK + .06, PALE)
    for wall in loop_walls(offset(TOWER, .62)):
        wall.block(LIOZ, 0, wall.length, WALK, WALK + .55, -.30, 0, closed=True)
        shields(wall, WALK + .55, 0, 1.5, 1.05, 1.30)
    for x, z in TOWER:
        out = Vector((math.copysign(1, x - (X0 + X1) / 2), 0, math.copysign(1, z - (Z0 + Z1) / 2))).normalized()
        turret(x + out.x * .22, z + out.z * .22, WALK + .30, (out.x, out.z), 2.5, .96)

    # Set-back chapel storey with pyramid merlons and the flag.
    upper = offset(TOWER, -1.75)
    keep = solid(upper, WALK, TOP, LIOZ, cuts=(23.6,))
    cuts = []
    for wall in loop_walls(upper):
        m = wall.length / 2
        for s in ((m - 2.3, m + 2.3) if wall.length > 8 else (m,)):
            lancets(wall, s, 22.9, cuts, 1.25, .56)
    carve(keep, cuts)
    moulding(upper, TOP - .42, TOP, .34)
    for wall in loop_walls(offset(upper, .26)):
        wall.block(LIOZ, 0, wall.length, TOP, TOP + .42, -.28, 0, closed=True)
        n = round(wall.length / 1.4)
        for i in range(n):
            s0 = wall.length * (i + .5) / n
            wall.block(PALE, s0 - .36, s0 + .36, TOP + .42, TOP + .92, -.29, .01, closed=True)
            foot = [wall.at(s0 - .34, TOP + .92, -.40), wall.at(s0 + .34, TOP + .92, -.40), wall.at(s0 + .34, TOP + .92, .10), wall.at(s0 - .34, TOP + .92, .10)]
            tip = wall.at(s0, TOP + 1.62, -.15)
            cap = kit.make_object("cap", ([*foot, tip], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]), ["stone"])
            for p in cap.data.polygons:
                if p.normal.y < 0:
                    p.flip()
            paint(cap, PALE)
    solid(offset(upper, -.05), TOP - .05, TOP + .04, WORN)
    cx, cz = (X0 + X1) / 2, (Z0 + Z1) / 2
    paint(kit.tube("staff", "stone", [(cx, TOP, cz), (cx, 30.0, cz)], .045, 5), PALE)
    # Flag of Portugal, both sides, streaming with the river wind.
    wave = lambda u, v: Vector((cx + .05 + 1.75 * v, 28.65 + 1.15 * u - .10 * v, cz + .13 * math.sin(v * 7) * v))
    for face in (1, -1):
        for a, b, colour in ((0, .4, (.004, .115, .020)), (.4, 1, (.480, .006, .008))):
            sheet = kit.grid("flag", "stone", 2, 4, lambda u, v, a=a, b=b: wave(u, mix(a, b, v)) + Vector((0, 0, face * .004)), (0, 0, face))
            layer = sheet.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
            for item in layer.data:
                item.color = (*colour, 1)
            PARTS.append(sheet)


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    bastion()
    tower()
    kit.export(out, PARTS, colours=True)
    if shot != "-":
        kit.preview(shot, PARTS, [(48, 9, 30), (-30, 7, -44), (6, 15, 16)], [(-1, 11, 0), (-4, 11, 0), (-9, 17, .4)], (1000, 900), 42, {"stone": ((1, 1, 1), .85, 0)})
