"""Original stitched practice ball and striped wrist reel, in metres."""

import math
import bmesh
import kit
from mathutils import Vector


def leather():
    return kit.material("leather", (1, 1, 1), 0.61, 0.02)


def panels(mesh):
    for face in mesh.faces:
        ring = []
        for link in face.loops:
            a, b = link.vert.co, link.link_loop_next.vert.co
            ring.extend(((2 * a + b).normalized(), (a + 2 * b).normalized()))
        yield ring
    for vertex in mesh.verts:
        n = vertex.co.normalized()
        u = n.orthogonal().normalized()
        v = n.cross(u)
        ring = [(2 * n + e.other_vert(vertex).co).normalized() for e in vertex.link_edges]
        yield sorted(ring, key=lambda p: math.atan2(v.dot(p), u.dot(p)))


def patch(ring, colour, cover):
    middle = sum(ring, Vector()).normalized()
    count = len(ring)
    if cover:
        points = [p.lerp(middle, 0.043).normalized() * 0.205 for p in ring]
        points.append(middle * 0.211)
        faces = [(i, (i + 1) % count, count) for i in range(count)]
    else:
        points = [p * 0.204 for p in ring]
        faces = [tuple(range(count))]
    item = kit.from_data("panel", points, faces, leather(), True)
    kit.set_tint(item, kit.srgb(colour))
    return item


def build(name, out, preview=None):
    kit.reset()
    mesh = bmesh.new()
    bmesh.ops.create_icosphere(mesh, subdivisions=1, radius=1)
    skins = []
    for ring in panels(mesh):
        colour = "#fff1d2" if len(ring) == 6 else "#12516a"
        skins.extend([patch(ring, "#202c39", False), patch(ring, colour, True)])
    mesh.free()
    ball = kit.join(skins, "bola")
    kit.bake_ao([ball], 0.04, 32, 0.6, None, 1)
    profile = [(0.02, -0.084), (0.04, -0.074), (0.03, -0.055),
               (0.03, 0.055), (0.04, 0.074), (0.02, 0.084)]
    grip = kit.lathe("punho", profile, leather(), 8, axis="X")
    kit.set_tint(grip, lambda p: kit.srgb("#f29336" if abs(p.x) > 0.06 else "#13666b"))
    kit.bake_ao([grip], 0.08, 32, 0.4, None, 1)
    if preview:
        grip.location = (0.31, 0, -0.1)
        kit.preview(f"{preview}/bola.png", (0.05, 0, 0), (0.48, -0.82, 0.31),
                    47, (800, 650), 12, (58, 0, 120), baked=True)
        grip.location = (0, 0, 0)
    kit.export(f"{out}/{name}.glb", [ball, grip])
