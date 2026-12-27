"""Pavement café set: a pedestal table, two bent-tube chairs, coffee and natas.

One part with absolute linear colours. It is instanced along the shopping
streets, so the whole set stays under 400 triangles. Original design."""

import math
import sys

from mathutils import Vector

import kit
from kit import mix

STEEL = (.030, .040, .038)
ENAMEL = (.70, .66, .56)
SLAT = (.23, .072, .020)
CHINA = (.80, .78, .72)
COFFEE = (.035, .014, .006)
PASTRY = (.52, .27, .075)
CUSTARD = (.62, .33, .045)


def paint(obj, colour):
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for item in layer.data:
        item.color = (*colour, 1)
    return obj


def disc(x, z, profile, segments, colour):
    """Revolved (radius, height) rows; a zero radius closes the top."""
    return paint(kit.lathe("disc", "terrace", profile, segments, (x, 0, z)), colour)


def chair(side):
    """Seat centre at x = side * 0.74, facing the table at the origin."""
    at = lambda x, y, z: Vector((side * (.74 + x), y, z))
    for z in (-.215, .215):
        # Front foot and arm in one bend, landing on a raked back upright.
        bend = [at(-.21, 0, z), at(-.185, .56, z), at(-.13, .665, z), at(.10, .675, z), at(.243, .63, z)]
        yield paint(kit.tube("frame", "terrace", bend, .0125, 3), STEEL)
        yield paint(kit.tube("post", "terrace", [at(.27, 0, z), at(.236, .81, z)], .0125, 3), STEEL)
    pan = [at(-.20, .445, -.20), at(-.20, .445, .20), at(.0, .428, -.205), at(.0, .428, .205), at(.19, .440, -.195), at(.19, .440, .195)]
    under = [p - Vector((0, .022, 0)) for p in pan]
    faces = [(0, 1, 3, 2), (2, 3, 5, 4), (6, 8, 9, 7), (8, 10, 11, 9), (0, 6, 7, 1), (4, 5, 11, 10), (0, 2, 8, 6), (2, 4, 10, 8), (1, 7, 9, 3), (3, 9, 11, 5)]
    seat = kit.make_object("seat", (pan + under, faces), ["terrace"])
    yield seat
    for low, high in ((.60, .675), (.705, .80)):
        row = lambda y, d: [at(mix(.205, .245, (y - .6) / .2) + .035 * math.cos(z / .215 * math.pi / 2) + d, y, z) for z in (-.215, 0, .215)]
        front, back = row(low, 0) + row(high, 0), row(low, .014) + row(high, .014)
        slat = [(0, 1, 4, 3), (1, 2, 5, 4), (6, 9, 10, 7), (7, 10, 11, 8)]
        yield kit.make_object("slat", (front + back, slat), ["terrace"])


def orient(obj, colour, centre):
    """Flat timber: face every side away from the piece's own centre."""
    for p in obj.data.polygons:
        if p.normal.dot(p.center - centre) < 0:
            p.flip()
    obj.data.update()
    return paint(obj, colour)


def build():
    parts = [
        disc(0, 0, [(.340, .728), (.350, .752), (0, .752)], 14, ENAMEL),
        disc(0, 0, [(.030, .05), (.024, .73)], 6, STEEL),
        disc(0, 0, [(.235, 0), (.225, .022), (.030, .055)], 8, STEEL),
    ]
    for side in (-1, 1):
        for piece in chair(side):
            if not piece.data.color_attributes.get("Col"):
                points = [v.co for v in piece.data.vertices]
                piece = orient(piece, SLAT, sum(points, Vector()) / len(points))
            parts.append(piece)
        x, z = side * .20, side * .07
        parts.append(disc(x, z, [(.056, .757), (.024, .7535)], 6, CHINA))
        parts.append(disc(x, z, [(.021, .754), (.030, .806)], 5, CHINA))
        parts.append(disc(x, z, [(.0295, .800), (0, .801)], 5, COFFEE))
    parts.append(disc(.0, -.16, [(.088, .7565), (0, .7535)], 8, CHINA))
    for x, z in ((-.034, -.165), (.036, -.150)):
        parts.append(disc(x, z, [(.024, .756), (.034, .782)], 5, PASTRY))
        parts.append(disc(x, z, [(.033, .780), (0, .784)], 5, CUSTARD))
    return parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    objects = build()
    kit.export(out, objects, colours=True)
    if shot != "-":
        kit.preview(shot, objects, [(1.5, 1.5, 1.9), (.5, 1.25, .75)], (0, .5, 0), (960, 640), 45, {"terrace": ((1, 1, 1), .5, 0)})
