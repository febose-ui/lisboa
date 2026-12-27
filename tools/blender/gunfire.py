"""Marks a bullet leaves: a dimpled hole in sheet metal, a starred pane and a
chip out of stone. Each is a small open patch at the origin that faces +Y and
is turned onto the surface it struck. Vertex colours are linear albedo."""

import math
import random
import sys

import kit
from kit import mix

BLACK = (.004, .004, .005)
SHADE = (.030, .030, .032)
STEEL = (.235, .242, .255)
PRIMER = (.074, .069, .059)
FROST = (.700, .790, .780)
CRACK = (.560, .670, .665)
CORE = (.215, .195, .165)
STONE = (.420, .390, .330)
DUST = (.660, .620, .540)


def patch(key, rings, segments, seed, ragged):
    """Concentric rings of (radius, height, colour). The outer ones are ragged."""
    pick = random.Random(seed)
    sway = [pick.uniform(-1, 1) for _ in range(segments)]
    vertices, faces, colours = [(0, rings[0][1], 0)], [], [rings[0][2]]
    for step, (radius, height, colour) in enumerate(rings[1:], 1):
        rough = ragged * step / (len(rings) - 1)
        for k in range(segments):
            angle = math.tau * k / segments
            reach = radius * (1 + rough * sway[k] + rough * .3 * pick.uniform(-1, 1))
            vertices.append((reach * math.sin(angle), height, reach * math.cos(angle)))
            shade = pick.uniform(.86, 1.1)
            colours.append(tuple(min(1, c * shade) for c in colour))
    ring = lambda step, k: 1 + (step - 1) * segments + k % segments
    for k in range(segments):
        faces.append((0, ring(1, k), ring(1, k + 1)))
        for step in range(1, len(rings) - 1):
            faces.append((ring(step, k), ring(step + 1, k), ring(step + 1, k + 1), ring(step, k + 1)))
    return tint(kit.make_object(key, (vertices, faces), [key]), colours)


def tint(obj, colours):
    layer = obj.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, colour in enumerate(colours):
        layer.data[i].color = (*colour, 1)
    if sum(p.normal.y * p.area for p in obj.data.polygons) < 0:
        obj.data.flip_normals()
    obj.data.shade_smooth()
    return obj


def metal():
    """Punched skin: a dark hole, a bright rolled lip and a ring of lost paint."""
    yield patch("metal", [
        (0, .0004, BLACK), (.0082, .0004, BLACK), (.0105, .0030, SHADE), (.0135, .0036, STEEL),
        (.0160, .0016, PRIMER), (.0230, .0008, SHADE),
    ], 11, 5, .40)


def glass():
    """A hole, a frosted crush zone, forked cracks and broken arcs between them."""
    yield patch("glass", [
        (0, .0006, BLACK), (.0070, .0006, BLACK), (.0082, .0016, FROST), (.0210, .0010, FROST),
    ], 9, 11, .30)
    pick = random.Random(23)
    vertices, faces, colours = [], [], []

    def sliver(a, b, width, height=.0009):
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        nx, nz = -dz / length * width, dx / length * width
        base = len(vertices)
        vertices.extend([(a[0] + nx, height, a[1] + nz), (a[0] - nx, height, a[1] - nz), (b[0], height, b[1])])
        faces.append((base, base + 2, base + 1))
        colours.extend([FROST, FROST, CRACK])

    at = lambda angle, radius: (radius * math.sin(angle), radius * math.cos(angle))
    rays = []
    for k in range(11):
        angle = math.tau * (k + pick.uniform(-.3, .3)) / 11
        reach = pick.uniform(.075, .165)
        rays.append((angle, reach))
        knee = angle + pick.uniform(-.10, .10)
        sliver(at(angle, .017), at(knee, reach * .62), .0017)
        sliver(at(knee, reach * .55), at(knee + pick.uniform(-.16, .16), reach), .0010)
        if k % 2:
            sliver(at(knee, reach * .56), at(knee + pick.choice((-.42, .42)), reach * .82), .0008)
    for ring in (.040, .066):
        for (a, reach), (b, _) in zip(rays, rays[1:] + [(rays[0][0] + math.tau, 0)]):
            if reach > ring and pick.random() < .72:
                sliver(at(a, ring), at(b, ring * pick.uniform(.92, 1.1)), .0010)
    yield tint(kit.make_object("cracks", (vertices, faces), ["glass"]), colours)


def stone():
    """A shallow scab knocked off masonry, dark at the strike and dusty outside."""
    yield patch("stone", [
        (0, .0010, tuple(c * .45 for c in CORE)), (.0100, .0012, CORE), (.0240, .0022, STONE),
        (.0380, .0034, DUST), (.0480, .0006, tuple(mix(a, b, .5) for a, b in zip(STONE, DUST))),
    ], 11, 31, .34)


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    parts = [*metal(), *glass(), *stone()]
    kit.export(out, parts, colours=True)
    if shot != "-":
        for obj in parts:
            shift = {"metal": -.16, "glass": .02, "stone": .20}[obj.data.materials[0].name]
            for v in obj.data.vertices:
                v.co.x += shift
                v.co.y += .003
        tints = {name: ((1, 1, 1), .45, 0) for name in ("metal", "glass", "stone")}
        kit.preview(shot, parts, [(.02, .69, .22)], (.02, 0, 0), (960, 560), 50, tints)
