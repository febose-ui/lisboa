"""Shared helpers for LISBOA's Blender-authored meshes.

Everything is modelled in game space (X right, Y up, forward -Z, metres) so the
exported numbers can be read next to the TypeScript. Run through build.mjs.
"""

import base64
import json
import math
import struct

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# Game space to Blender's Z-up space, used for previews only.
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def mix(a, b, t):
    return a + (b - a) * t


def smooth(x, a, b):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def face_outward(bm):
    """Consistent outward winding. Mirrored coordinates can leave a solid inside out."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()


def spline(points, steps=6):
    """Catmull-Rom through tuples of any size."""
    out = []
    for i in range(len(points) - 1):
        p0, p1, p2, p3 = (points[max(0, min(len(points) - 1, i + k))] for k in (-1, 0, 1, 2))
        for s in range(steps):
            t = s / steps
            out.append(tuple(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                for a, b, c, d in zip(p0, p1, p2, p3)
            ))
    out.append(tuple(points[-1]))
    return out


def make_object(name, bm_or_data, mats=()):
    """Create a linked object from a bmesh or a (vertices, faces) pair."""
    mesh = bpy.data.meshes.new(name)
    if isinstance(bm_or_data, tuple):
        mesh.from_pydata([tuple(v) for v in bm_or_data[0]], [], bm_or_data[1])
    else:
        bm_or_data.to_mesh(mesh)
        bm_or_data.free()
    for key in mats:
        mesh.materials.append(material(key))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def apply_modifiers(obj):
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), depsgraph=graph)
    obj.modifiers.clear()
    obj.data = mesh
    return obj


def shade(obj, angle=38):
    obj.data.shade_smooth()
    obj.data.set_sharp_from_angle(angle=math.radians(angle))
    return obj


def bvh(obj, keep=lambda polygon: True):
    mesh = obj.data
    polygons = [tuple(p.vertices) for p in mesh.polygons if keep(p)]
    return BVHTree.FromPolygons([v.co.copy() for v in mesh.vertices], polygons)


def grid(name, key, rows, columns, point, outward):
    """Sample a surface patch facing `outward`. UVs run 0..1 across the patch."""
    vertices = [point(i / rows, j / columns) for i in range(rows + 1) for j in range(columns + 1)]
    faces = []
    for i in range(rows):
        for j in range(columns):
            a = i * (columns + 1) + j
            faces.append((a, a + 1, a + columns + 2, a + columns + 1))
    obj = make_object(name, (vertices, faces), [key])
    facing = sum((p.normal * p.area for p in obj.data.polygons), Vector())
    if facing.dot(Vector(outward)) < 0:
        obj.data.flip_normals()
    layer = obj.data.uv_layers.new(name="uv")
    for loop in obj.data.loops:
        i, j = divmod(loop.vertex_index, columns + 1)
        layer.data[loop.index].uv = (j / columns, i / rows)
    return shade(obj)


def tube(name, key, points, radius, sides=6, closed=False):
    """Sweep a round bead along points with parallel-transported frames."""
    points = [Vector(p) for p in points]
    count = len(points)
    radii = radius if callable(radius) else (lambda t: radius)
    vertices, faces = [], []
    previous = None
    for i, p in enumerate(points):
        if closed:
            tangent = points[(i + 1) % count] - points[i - 1]
        else:
            tangent = points[min(i + 1, count - 1)] - points[max(i - 1, 0)]
        tangent.normalize()
        normal = previous or (
            Vector((0, 1, 0)) if abs(tangent.y) < 0.9 else Vector((1, 0, 0))
        )
        normal = (normal - tangent * normal.dot(tangent)).normalized()
        previous = normal
        side = tangent.cross(normal)
        r = radii(i / max(1, count - 1))
        for k in range(sides):
            a = 2 * math.pi * k / sides
            vertices.append(p + (normal * math.cos(a) + side * math.sin(a)) * r)
    for i in range(count if closed else count - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            c, d = ((i + 1) % count) * sides + k, ((i + 1) % count) * sides + (k + 1) % sides
            faces.append((a, b, d, c))
    if not closed:
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple(range((count - 1) * sides, count * sides)))
    obj = make_object(name, (vertices, faces), [key])
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    face_outward(bm)
    bm.to_mesh(obj.data)
    bm.free()
    return shade(obj, 50)


def rounded_box(name, key, centre, size, bevel=0.01, segments=2, rotation=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(
            bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES"
        )
    transform = Matrix.Translation(centre)
    if rotation is not None:
        transform = transform @ rotation.to_4x4()
    bm.transform(transform)
    return shade(make_object(name, bm, [key]))


def ellipsoid(name, key, centre, radii, segments=16, rings=10, rotation=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * radii[0], v.co.z * radii[1], -v.co.y * radii[2]))
    transform = Matrix.Translation(centre)
    if rotation is not None:
        transform = transform @ rotation.to_4x4()
    bm.transform(transform)
    return shade(make_object(name, bm, [key]), 180)


def lathe(name, key, profile, segments=24, centre=(0, 0, 0)):
    """Revolve (radius, y) pairs around Y. Rising rows face out, inward rows face up."""
    vertices, faces = [], []
    for r, y in profile:
        for k in range(segments):
            a = 2 * math.pi * k / segments
            vertices.append(
                (centre[0] + r * math.sin(a), centre[1] + y, centre[2] + r * math.cos(a))
            )
    for i in range(len(profile) - 1):
        for k in range(segments):
            a, b = i * segments + k, i * segments + (k + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    bm = bmesh.new()
    mesh = bpy.data.meshes.new("lathe")
    mesh.from_pydata(vertices, [], faces)
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return shade(make_object(name, bm, [key]))


def mirror_x(obj, name=None):
    data = obj.data.copy()
    for v in data.vertices:
        v.co.x = -v.co.x
    data.flip_normals()
    twin = bpy.data.objects.new(name or obj.name + ".R", data)
    bpy.context.collection.objects.link(twin)
    return twin


def collect(objects, unit):
    """Triangulate and index every object per material, keeping split normals."""
    buckets = {}
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        uv = mesh.uv_layers.active
        colours = mesh.color_attributes.get("Col")
        normals = mesh.corner_normals
        for tri in mesh.loop_triangles:
            key = mesh.materials[tri.material_index].name
            bucket = buckets.setdefault(key, {"seen": {}, "p": [], "n": [], "uv": [], "c": [], "i": []})
            corners = []
            for loop in tri.loops:
                vertex = mesh.loops[loop].vertex_index
                p = mesh.vertices[vertex].co
                n = normals[loop].vector
                t = uv.data[loop].uv if uv else (0.5, 0.5)
                c = colours.data[vertex].color if colours else (1, 1, 1, 1)
                record = (
                    *(round(v / unit) for v in p),
                    *(round(v * 127) for v in n),
                    *(round(max(0, min(1, v)) * 255) for v in t),
                    *(round(max(0, min(1, v)) * 255) for v in c[:3]),
                )
                index = bucket["seen"].get(record)
                if index is None:
                    index = len(bucket["seen"])
                    bucket["seen"][record] = index
                    bucket["p"] += record[:3]
                    bucket["n"] += record[3:6]
                    bucket["uv"] += record[6:8]
                    bucket["c"] += record[8:]
                corners.append(index)
            if len(set(corners)) == 3:
                bucket["i"] += corners
    return buckets


def export(path, objects, colours=False):
    """Quantise positions (0.1 mm, or 1 mm for buildings) and byte normals to JSON.

    A JSON module keeps the vehicle and rig constructors synchronous."""
    parts, total = {}, 0
    pack = lambda code, values: base64.b64encode(struct.pack(f"<{len(values)}{code}", *values)).decode()
    reach = max(abs(c) for o in objects for v in o.data.vertices for c in v.co)
    unit = next(u for u in (1e-4, 1e-3) if reach / u < 32767)
    for key, b in sorted(collect(objects, unit).items()):
        count = len(b["seen"])
        assert count < 65536, f"{key} needs 32-bit indices"
        parts[key] = {
            "position": pack("h", b["p"]),
            "normal": pack("b", b["n"]),
            "uv": pack("B", b["uv"]),
            "index": pack("H", b["i"]),
        }
        if colours:
            parts[key]["color"] = pack("B", b["c"])
        total += len(b["i"]) // 3
        print(f"  {key}: {count} vertices, {len(b['i']) // 3} triangles")
    with open(path, "w") as handle:
        json.dump({"unit": unit, "parts": parts}, handle, indent=2)
        handle.write("\n")
    print(f"EXPORT {path}: {total} triangles")


PREVIEW = {
    "body": ((0.03, 0.18, 0.17), 0.25, 0.3),
    "roof": ((0.03, 0.18, 0.17), 0.25, 0.3),
    "trim": ((0.012, 0.014, 0.015), 0.6, 0),
    "chrome": ((0.8, 0.8, 0.82), 0.15, 1),
    "accent": ((0.8, 0.75, 0.6), 0.5, 0),
    "headlight": ((0.95, 0.93, 0.85), 0.2, 0),
    "taillight": ((0.5, 0.01, 0.01), 0.25, 0),
    "glass": ((0.02, 0.035, 0.04), 0.05, 0),
}


def preview(path, objects, eyes, target, size=(960, 600), lens=50, tints=None):
    """Render contact shots with Cycles so shapes can be judged before export."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = "GPU"
    except Exception as error:  # CPU rendering is only slower.
        print("CPU preview:", error)
    scene.render.resolution_x, scene.render.resolution_y = size
    for mat in bpy.data.materials:
        colour, rough, metal = (tints or PREVIEW).get(mat.name, ((0.5, 0.5, 0.5), 0.6, 0))
        mat.use_nodes = True
        node = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        node.inputs["Base Color"].default_value = (*colour, 1)
        node.inputs["Roughness"].default_value = rough
        node.inputs["Metallic"].default_value = metal
        if any(o.data.color_attributes.get("Col") for o in objects):
            attribute = mat.node_tree.nodes.new("ShaderNodeAttribute")
            attribute.attribute_name = "Col"
            mat.node_tree.links.new(attribute.outputs["Color"], node.inputs["Base Color"])
    for obj in objects:
        obj.matrix_world = TO_BLENDER @ obj.matrix_world
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.66, 0.8, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.2, 0.02
    sun.rotation_euler = (0.7, 0.35, 0.5)
    scene.collection.objects.link(sun)
    floor = make_object("floor", ([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [(0, 1, 2, 3)]), ["floor"])
    floor.data.materials[0].use_nodes = True
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.lens = lens
    camera.data.clip_start = 0.01
    scene.collection.objects.link(camera)
    scene.camera = camera
    for index, eye in enumerate(eyes):
        # One target for every shot, or one per eye.
        aim = target[index] if isinstance(target, list) else target
        at = TO_BLENDER @ Vector(aim)
        camera.location = TO_BLENDER @ Vector(eye)
        camera.rotation_euler = (at - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{path}-{index}.png"
        bpy.ops.render.render(write_still=True)
