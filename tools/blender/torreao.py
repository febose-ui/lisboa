"""The river pavilions that close Praça do Comércio (Torreão Poente and Nascente).

An original interpretation on a 23.4 m square: rusticated ground floor, two
monumental storeys behind giant pilasters, entablature, balustrade, trophies
and a lead roof. Proportions follow the mapped 28 m height, not a survey."""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit

HALF = 11.7
SOCLE, FIRST, SECOND, TOP = 0.9, 8.6, 16.9, 23.2
BAYS = (-5.6, 0.0, 5.6)
LIOZ = (.585, .515, .395)
PALE = (.70, .640, .520)
DARK = (.40, .355, .285)
LEAD = (.235, .255, .265)
IRON = (.022, .035, .032)
GLASS = (.052, .075, .088)


def face_turn(k):
    return Matrix.Rotation(k * math.pi / 2, 4, "Y")


class Stone:
    """Collects boxes and prisms for one face; every face is a quarter turn."""

    def __init__(self):
        self.bm = {}

    def mesh(self, colour):
        return self.bm.setdefault(colour, bmesh.new())

    def box(self, colour, x, y, z, w, h, d, sides=4, yaw=0.0):
        """Centred on x, sitting on y, with its back at depth z from the wall face."""
        bm = self.mesh(colour)
        new = bmesh.ops.create_cube(bm, size=1)["verts"]
        turn = Matrix.Rotation(yaw, 4, "Y")
        for v in new:
            local = turn @ Vector((v.co.x * w, v.co.y * h, v.co.z * d))
            v.co = Vector((x, y + h / 2, HALF + z + d / 2)) + local

    def prism(self, colour, outline, z, d):
        bm = self.mesh(colour)
        front = [bm.verts.new((x, y, HALF + z + d)) for x, y in outline]
        back = [bm.verts.new((x, y, HALF + z)) for x, y in outline]
        faces = [bm.faces.new(front), bm.faces.new(list(reversed(back)))]
        n = len(outline)
        for i in range(n):
            faces.append(bm.faces.new((back[i], back[(i + 1) % n], front[(i + 1) % n], front[i])))

    def turned(self, key):
        """Bake four quarter turns into painted objects."""
        for colour, bm in self.bm.items():
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            for k in range(4):
                copy = bm.copy()
                copy.transform(face_turn(k))
                yield paint(kit.make_object("stone", copy, [key]), colour)
            bm.free()


def paint(obj, colour):
    """Bake a gentle vertical weathering: damp socle, soot below the cornices."""
    stale = obj.data.color_attributes.get("Col")
    if stale:  # Boolean cutters hand their paint over with their faces.
        obj.data.color_attributes.remove(stale)
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(obj.data.vertices):
        y = v.co.y
        grime = 1 - .20 * (1 - kit.smooth(y, 0, 3.2))
        for band in (FIRST, SECOND, TOP):
            grime *= 1 - .11 * kit.smooth(y, band - 1.5, band - .05) * (y < band)
        # Recesses sit behind the wall plane and lose sky light.
        inset = HALF - max(abs(v.co.x), abs(v.co.z))
        grime *= 1 - .30 * kit.smooth(inset, .12, .6) * (y < TOP)
        layer.data[i].color = (*(c * grime for c in colour), 1)
    return obj


def arch(x, width, base, spring, steps=9):
    """Closed outline of a round-headed opening."""
    r = width / 2
    points = [(x - r, base), (x + r, base)]
    for i in range(steps + 1):
        a = math.pi * i / steps
        points.append((x + r * math.cos(a), spring + r * math.sin(a)))
    return points


def body():
    """The square mass with every opening cut half a metre into it."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * HALF * 2, -3 + (v.co.y + .5) * (TOP + 3), v.co.z * HALF * 2))
    mass = kit.make_object("mass", bm, ["stone"])
    cutters = Stone()
    for x in BAYS:
        cutters.prism(LIOZ, arch(x, 3.0, .02, 4.9), -.62, 1.4)
        cutters.prism(LIOZ, [(x - 1.05, FIRST + 1.05), (x + 1.05, FIRST + 1.05), (x + 1.05, FIRST + 5.5), (x - 1.05, FIRST + 5.5)], -.5, 1.2)
        cutters.prism(LIOZ, [(x - 1.0, SECOND + 1.0), (x + 1.0, SECOND + 1.0), (x + 1.0, SECOND + 4.1), (x - 1.0, SECOND + 4.1)], -.5, 1.2)
    joined = bmesh.new()
    for tool in cutters.turned("stone"):
        joined.from_mesh(tool.data)
        bpy.data.objects.remove(tool)
    cutter = kit.make_object("cutter", joined, ["stone"])
    cut = mass.modifiers.new("openings", "BOOLEAN")
    cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
    kit.apply_modifiers(mass)
    bpy.data.objects.remove(cutter)
    # A few horizontal cuts give the painted weathering somewhere to live.
    bm = bmesh.new()
    bm.from_mesh(mass.data)
    for y in (0, 1.6, 3.4, FIRST - 1.4, FIRST, SECOND - 1.4, SECOND, TOP - 1.4):
        bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, y, 0), plane_no=(0, 1, 0))
    bm.to_mesh(mass.data)
    bm.free()
    return paint(mass, LIOZ)


def facade():
    s, glass, bars = Stone(), Stone(), Stone()
    # Socle and channelled rustication, broken around the arches.
    piers = [(-HALF, -7.1), (-4.1, -1.5), (1.5, 4.1), (7.1, HALF)]
    for a, b in piers:
        s.box(DARK, (a + b) / 2, -3, 0, b - a + (.24 if abs(a) == HALF or abs(b) == HALF else 0), 3 + SOCLE, .16)
        for i in range(9):
            y = SOCLE + .06 + i * .80
            if y > 4.8:
                break
            s.box(LIOZ if i % 2 else PALE, (a + b) / 2, y, 0, b - a - .03, .73, .085)
    for x in BAYS:
        # Voussoirs, a proud keystone and imposts.
        steps = 11
        for i in range(steps):
            a0, a1 = math.pi * (i + .04) / steps, math.pi * (i + .96) / steps
            r0, r1 = 1.5, (2.36 if i == steps // 2 else 2.12)
            quad = [(x + r * math.cos(a), 4.9 + r * math.sin(a)) for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
            s.prism(PALE if i % 2 else LIOZ, quad, 0, .22 if i == steps // 2 else .12)
        for side in (-1, 1):
            s.box(PALE, x + side * 1.72, 4.62, 0, .46, .26, .19)
        glass.prism(GLASS, arch(x, 2.98, .03, 4.9), -.60, .02)
        bars.box(IRON, x, 0, -.57, .12, 6.35, .07)
        bars.box(IRON, x, 4.82, -.57, 2.98, .14, .08)
        for dx in (-.98, .98):
            bars.box(IRON, x + dx, 0, -.57, .07, 5.9, .05)
        bars.box(IRON, x, 0, -.57, 2.98, 1.1, .06)
    s.box(LIOZ, 0, 7.55, 0, 2 * HALF + .20, .62, .10)
    s.box(PALE, 0, FIRST - .42, 0, 2 * HALF + .64, .24, .32)
    s.box(PALE, 0, FIRST - .18, 0, 2 * HALF + .90, .18, .45)

    # Giant order: paired at the corners, single between the bays.
    for x in (-10.75, -9.05, -2.8, 2.8, 9.05, 10.75):
        s.box(PALE, x, FIRST, 0, 1.22, .62, .30)
        s.box(PALE, x, FIRST + .62, 0, 1.08, .16, .25)
        s.box(LIOZ, x, FIRST + .78, 0, .90, TOP - FIRST - 1.95, .19)
        s.box(PALE, x, TOP - 1.17, 0, 1.02, .14, .24)
        s.box(PALE, x, TOP - 1.03, 0, .94, .55, .23)
        for side in (-1, 1):  # Simplified leaf volutes.
            s.box(PALE, x + side * .43, TOP - .72, 0, .24, .26, .30)
        s.box(PALE, x, TOP - .48, 0, 1.20, .20, .32)

    for index, x in enumerate(BAYS):
        # Piano nobile: balustraded balcony, architrave and alternating heads.
        y = FIRST + 1.05
        s.box(PALE, x, y - .30, 0, 3.10, .24, .62)
        for side in (-1, 1):
            s.box(LIOZ, x + side * 1.22, y - .86, 0, .28, .56, .40)
            s.box(PALE, x + side * 1.44, y - .06, .38, .22, 1.0, .22)
            s.box(PALE, x + side * 1.22, y, 0, .32, 4.46, .13)
            s.box(PALE, x + side * 1.55, y + 4.06, 0, .30, .66, .30)
        for i in range(9):
            s.box(PALE, x + (i - 4) * .285, y - .06, .44, .115, .84, .115, yaw=math.pi / 4)
        s.box(PALE, x, y + .78, .38, 3.06, .14, .22)
        s.box(PALE, x, y + 4.45, 0, 2.76, .32, .15)
        s.box(PALE, x, y + 4.77, 0, 3.46, .18, .42)
        if index == 1:
            curve = [(x + 1.70 * math.cos(a), y + 4.95 + .74 * math.sin(a)) for a in [math.pi * i / 10 for i in range(11)]]
            inner = [(x + 1.38 * math.cos(a), y + 4.98 + .53 * math.sin(a)) for a in [math.pi * i / 10 for i in range(11)]]
            s.prism(PALE, curve, 0, .22)
            for i in range(10):
                s.prism(PALE, [curve[i], curve[i + 1], inner[i + 1], inner[i]], .20, .20)
        else:
            s.prism(PALE, [(x - 1.70, y + 4.95), (x + 1.70, y + 4.95), (x, y + 5.80)], 0, .20)
            for side in (-1, 1):
                s.prism(PALE, [(x + side * 1.74, y + 4.95), (x + side * 1.36, y + 4.95), (x, y + 5.62), (x, y + 5.86)], .18, .22)
        # Second storey: lugged frame and a flat hood on brackets.
        z = SECOND + 1.0
        s.box(PALE, x, z - .24, 0, 2.86, .22, .34)
        for side in (-1, 1):
            s.box(PALE, x + side * 1.15, z, 0, .28, 3.1, .12)
            s.box(LIOZ, x + side * 1.05, z - .70, 0, .24, .46, .24)
        s.box(PALE, x, z + 3.1, 0, 2.90, .28, .14)
        s.box(PALE, x, z + 3.38, 0, 3.05, .15, .32)
        s.prism(PALE, [(x - .22, z + 2.98), (x + .22, z + 2.98), (x + .32, z + 3.50), (x - .32, z + 3.50)], .12, .14)
        for base, width, height, rails in ((y, 2.1, 4.45, (.62, 1.72, 2.82)), (z, 2.0, 3.1, (1.04, 2.07))):
            glass.box(GLASS, x, base, -.49, width, height, .02)
            for dx in (-width / 2 + .06, 0, width / 2 - .06):
                bars.box(PALE, x + dx, base, -.46, .11, height, .07)
            for dx in (-width / 4, width / 4):
                bars.box(PALE, x + dx, base, -.46, .045, height, .05)
            for dy in (0, *rails, height - .10):
                bars.box(PALE, x, base + dy, -.46, width, .09 if dy in (0, height - .10) else .05, .06)

    # String course, then the full entablature with dentils.
    s.box(PALE, 0, SECOND - .30, 0, 2 * HALF + .16, .22, .08)
    s.box(LIOZ, 0, TOP - .28, 0, 2 * HALF + .50, .50, .25)
    s.box(PALE, 0, TOP + .22, 0, 2 * HALF + .62, .10, .31)
    s.box(LIOZ, 0, TOP + .32, 0, 2 * HALF + .46, .62, .23)
    for i in range(43):
        s.box(PALE, (i - 21) * .56, TOP + .94, 0, .30, .24, .46)
    s.box(PALE, 0, TOP + 1.18, 0, 2 * HALF + 1.50, .20, .75)
    s.box(PALE, 0, TOP + 1.38, 0, 2 * HALF + 1.90, .20, .95)

    # Balustrade between pedestals.
    y = TOP + 1.58
    s.box(LIOZ, 0, y, -.42, 2 * HALF, .28, .42)
    s.box(PALE, 0, y + 1.12, -.40, 2 * HALF, .18, .38)
    for x in (-10.0, -2.8, 2.8, 10.0):
        s.box(PALE, x, y + .20, -.44, 1.05, 1.00, .46)
    for a, b, n in ((-9.4, -3.4, 13), (-2.2, 2.2, 10), (3.4, 9.4, 13)):
        for i in range(n):
            s.box(PALE, a + (b - a) * (i + .5) / n, y + .28, -.30, .17, .84, .17, yaw=math.pi / 4)
    return [*s.turned("stone"), *bars.turned("stone"), *glass.turned("glass")]


def crown():
    """Corner trophies, urns, lead roof and lantern."""
    deck = TOP + 1.58
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = Vector((sx * (HALF - .24), deck, sz * (HALF - .24)))
            yield paint(kit.rounded_box("pedestal", "stone", c + Vector((0, .75, 0)), (1.35, 1.5, 1.35), .05, 1), PALE)
            # Cuirass and crested helm on a drum: the pavilions' martial trophies.
            rows = [(.52, 1.5), (.58, 1.66), (.36, 1.80), (.40, 2.02), (.56, 2.38), (.60, 2.72), (.44, 2.94), (.17, 3.02), (.17, 3.12), (.27, 3.22), (.29, 3.44), (.20, 3.62), (0, 3.70)]
            yield paint(kit.lathe("trophy", "stone", rows, 12, tuple(c)), PALE)
            crest = kit.rounded_box("crest", "stone", c + Vector((sx * .02, 3.66, sz * .02)), (.10, .34, .66), .03, 1, Matrix.Rotation(math.atan2(sx, sz), 3, "Y"))
            yield paint(crest, PALE)
            for side in (-1, 1):  # Crossed standards behind the armour.
                lean = Vector((side * .62 * sz, 0, -side * .62 * sx)) * .707
                pole = kit.tube("standard", "stone", [c + Vector((0, 1.7, 0)) - lean * .5, c + Vector((0, 3.75, 0)) + lean * 1.25], .045, 5)
                yield paint(pole, PALE)
    urn = [(.20, 1.30), (.24, 1.38), (.10, 1.50), (.14, 1.58), (.34, 1.84), (.38, 2.04), (.30, 2.12), (.12, 2.24), (.10, 2.34), (0, 2.46)]
    for k in range(4):
        for x in (-2.8, 2.8):
            at = face_turn(k) @ Vector((x, deck, HALF - .21))
            yield paint(kit.lathe("urn", "stone", urn, 10, tuple(at)), PALE)
    # Bell-cast lead roof in four planes with rolled hips.
    levels = [(11.0, deck + .10), (10.4, deck + .42), (8.6, deck + 1.02), (6.2, deck + 1.72), (3.4, deck + 2.30), (1.7, deck + 2.52)]
    vertices, faces = [], []
    for r, y in levels:
        vertices += [(-r, y, r), (r, y, r), (r, y, -r), (-r, y, -r)]
    for i in range(len(levels) - 1):
        for k in range(4):
            a, b = i * 4 + k, i * 4 + (k + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    faces.append(tuple(range(len(vertices) - 4, len(vertices))))
    yield paint(kit.make_object("roof", (vertices, faces), ["stone"]), LEAD)
    for k in range(4):
        hip = [Vector((r if k in (1, 2) else -r, y + .03, r if k < 2 else -r)) for r, y in levels]
        yield paint(kit.tube("hip", "stone", hip, .10, 5), LEAD)
        for t in (-.66, -.33, 0, .33, .66):  # Standing seams.
            seam = [face_turn(k) @ Vector((t * r, y + .02, r)) for r, y in levels]
            yield paint(kit.tube("seam", "stone", seam, .035, 3), LEAD)
    yield paint(kit.lathe("finial", "stone", [(1.0, deck + 2.5), (.9, deck + 2.75), (.35, deck + 2.95), (.28, deck + 3.2), (0, deck + 3.5)], 12), LEAD)


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    objects = [body(), *facade(), *crown()]
    for obj in objects:
        kit.shade(obj, 34)
    kit.export(out, objects, colours=True)
    if shot != "-":
        white = {"stone": ((1, 1, 1), .85, 0), "glass": ((1, 1, 1), .15, 0)}
        kit.preview(shot, objects, [(25, 9, 39), (9, 3, 25)], (0, 12.5, 0), (900, 1000), 38, white)
