"""Two invented weapons, held at the origin and pointing down -Z.

`brisa` is a compact sidearm with azulejo grip panels; `nortada` is a carbine
with a finned barrel shroud. Vertex colours are absolute linear albedo. Neither
is based on a real make or model."""

import math
import sys

from mathutils import Matrix, Vector

import kit
from kit import mix

TEAL = (.020, .085, .092)
STEEL = (.055, .062, .070)
DARK = (.016, .019, .022)
BRASS = (.62, .39, .10)
CREAM = (.66, .60, .47)
BLUE = (.030, .090, .260)
WALNUT = (.135, .058, .026)


def tilt(degrees, axis="X"):
    return Matrix.Rotation(math.radians(degrees), 3, axis)


def paint(obj, colour):
    """Flat colour, darkened a little on faces that look down."""
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(obj.data.vertices):
        k = mix(.72, 1.0, max(0, min(1, .5 + .6 * v.normal.y)))
        layer.data[i].color = (*(c * k for c in colour), 1)
    return obj


def box(key, colour, centre, size, bevel=.003, turn=None):
    return paint(kit.rounded_box("box", key, centre, size, bevel, 1, turn), colour)


def rod(key, colour, a, b, radius, sides=10):
    points = [Vector(a).lerp(Vector(b), t) for t in (0, .5, 1)]
    return paint(kit.tube("rod", key, points, lambda t: radius, sides), colour)


def inlay(key, centre, turn, side):
    """A cream tile with a blue lozenge, set into the side of a grip."""
    out = turn @ Vector((side, 0, 0))
    yield box(key, CREAM, Vector(centre) + out * .0150, (.004, .058, .030), .0012, turn)
    lozenge = turn @ tilt(45)
    yield box(key, BLUE, Vector(centre) + out * .0168, (.0026, .0165, .0165), .0006, lozenge)
    for y in (-.021, .021):
        yield box(key, BLUE, Vector(centre) + out * .0168 + turn @ Vector((0, y, 0)), (.0024, .0040, .022), .0006, turn)


def brisa():
    key = "brisa"
    rake = tilt(-14)
    yield box(key, TEAL, (0, .056, -.062), (.028, .034, .196), .0055)  # slide
    yield box(key, STEEL, (0, .034, -.056), (.025, .014, .172), .003)  # frame
    yield box(key, DARK, (0, .056, .032), (.0292, .026, .004), .001)
    for k in range(5):  # cocking grooves
        yield box(key, DARK, (0, .056, .020 - .0075 * k), (.0292, .024, .0026), .0006)
    yield box(key, DARK, (.0135, .060, -.070), (.0030, .014, .040), .0010)  # port
    yield rod(key, STEEL, (0, .054, -.150), (0, .054, -.172), .0092)
    yield rod(key, BRASS, (0, .054, -.166), (0, .054, -.174), .0112)
    yield box(key, DARK, (0, .076, -.146), (.0045, .009, .008), .001)
    yield box(key, BRASS, (0, .0795, -.147), (.0030, .0030, .0070), .0006)
    yield box(key, DARK, (0, .076, .022), (.018, .009, .007), .001)
    yield box(key, STEEL, (0, -.012, .010), (.026, .092, .042), .006, rake)  # grip
    yield from inlay(key, (0, -.014, .010), rake, 1)
    yield from inlay(key, (0, -.014, .010), rake, -1)
    yield box(key, BRASS, (0, -.063, .022), (.027, .008, .046), .002, rake)
    guard = [(0, .026, -.052), (0, .006, -.055), (0, -.006, -.044), (0, -.007, -.026), (0, .002, -.014)]
    yield paint(kit.tube("guard", key, kit.spline(guard, 3), lambda t: .0030, 5), STEEL)
    yield box(key, BRASS, (0, .012, -.030), (.0050, .020, .0055), .001, tilt(12))
    yield box(key, DARK, (0, .066, .040), (.008, .017, .008), .001, tilt(24))


def nortada():
    key = "nortada"
    rake = tilt(-18)
    yield box(key, TEAL, (0, .048, -.050), (.036, .058, .230), .007)  # receiver
    yield box(key, STEEL, (0, .083, -.055), (.018, .012, .220), .003)  # rail
    yield box(key, DARK, (.0185, .058, -.060), (.0030, .018, .062), .001)
    yield rod(key, BRASS, (.018, .064, -.010), (.034, .064, -.010), .0052, 8)
    shroud = [(0, .050, z) for z in (-.160, -.250, -.340)]
    yield paint(kit.tube("shroud", key, shroud, lambda t: .0225, 12), WALNUT)
    for k in range(6):  # fins
        z = -.180 - .028 * k
        yield paint(kit.tube("fin", key, [(0, .050, z), (0, .050, z - .006), (0, .050, z - .012)], lambda t: .0262, 12), DARK)
    yield rod(key, STEEL, (0, .050, -.340), (0, .050, -.455), .0098)
    yield rod(key, BRASS, (0, .050, -.440), (0, .050, -.474), .0150)
    yield rod(key, DARK, (0, .050, -.474), (0, .050, -.4755), .0090)
    yield box(key, DARK, (0, .084, -.318), (.006, .022, .010), .001)
    yield box(key, BRASS, (0, .096, -.319), (.0036, .0040, .0080), .0008)
    yield box(key, DARK, (0, .096, .030), (.022, .014, .012), .002)
    yield box(key, STEEL, (0, -.014, .010), (.027, .094, .040), .006, rake)  # grip
    yield from inlay(key, (0, -.016, .010), rake, 1)
    yield from inlay(key, (0, -.016, .010), rake, -1)
    clip = [(0, .022, -.092), (0, -.030, -.097), (0, -.078, -.110), (0, -.118, -.130)]
    for a, b in zip(clip, clip[1:]):  # curved magazine
        a, b = Vector(a), Vector(b)
        lean = math.degrees(math.atan2(b.z - a.z, a.y - b.y))
        yield box(key, STEEL, (a + b) / 2, (.024, (b - a).length + .008, .046), .003, tilt(-lean))
    yield box(key, BRASS, (0, -.121, -.131), (.026, .008, .050), .002, tilt(28))
    guard = [(0, .020, -.062), (0, .000, -.062), (0, -.010, -.046), (0, -.008, -.024), (0, .004, -.012)]
    yield paint(kit.tube("guard", key, kit.spline(guard, 3), lambda t: .0032, 5), STEEL)
    yield box(key, BRASS, (0, .008, -.036), (.0055, .022, .006), .001, tilt(12))
    for y0, y1 in ((.060, .052), (.034, -.018)):  # open stock
        yield rod(key, STEEL, (0, y0, .060), (0, y1, .232), .0078, 8)
    yield box(key, WALNUT, (0, .018, .238), (.026, .104, .022), .006)
    yield box(key, WALNUT, (0, .068, .160), (.024, .016, .090), .005)


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    parts = [*brisa(), *nortada()]
    kit.export(out, parts, colours=True)
    if shot != "-":
        for obj in parts:
            lift = .32 if obj.data.materials[0].name == "brisa" else .16
            for v in obj.data.vertices:
                v.co.y += lift
        tints = {name: ((1, 1, 1), .4, .3) for name in ("brisa", "nortada")}
        kit.preview(shot, parts, [(.85, .42, -.42)], (0, .24, -.12), (640, 480), 48, tints)
