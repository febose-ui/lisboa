"""Shared modelling helpers for the LISBOA Blender asset build.

Everything is authored in Blender axes: +X right, +Y forward, +Z up. The glTF
exporter turns that into the game's axes (+X right, +Y up, forward -Z).
All shapes are original and generated from numbers in these scripts.
"""

import json
import math
from pathlib import Path
import random
import struct

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")


def material(name, color=(0.8, 0.8, 0.8), roughness=0.6, metallic=0.0):
    found = bpy.data.materials.get(name)
    if found:
        return found
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    made.diffuse_color = (*color, 1)
    return made


def link(name, mesh, mat=None):
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    if mat is not None:
        mesh.materials.append(mat)
    return item


def from_data(name, verts, faces, mat=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    if smooth:
        mesh.shade_smooth()
    return link(name, mesh, mat)


def select_only(items):
    bpy.ops.object.select_all(action="DESELECT")
    for item in items:
        item.select_set(True)
    bpy.context.view_layer.objects.active = items[0]


def apply_modifiers(item):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(item.evaluated_get(depsgraph))
    item.modifiers.clear()
    old = item.data
    item.data = mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return item


def join(items, name):
    select_only(items)
    bpy.ops.object.join()
    item = bpy.context.view_layer.objects.active
    item.name = name
    item.data.name = name
    return item


def transform(item, matrix):
    item.data.transform(matrix)
    if matrix.determinant() < 0:
        item.data.flip_normals()
    item.data.update()
    return item


def copy(item, name=None):
    made = item.copy()
    made.data = item.data.copy()
    made.name = name or item.name + ".copy"
    bpy.context.scene.collection.objects.link(made)
    return made


def mirrored(item, name=None):
    return transform(copy(item, name), Matrix.Scale(-1, 4, (1, 0, 0)))


def triangles(item):
    item.data.calc_loop_triangles()
    return len(item.data.loop_triangles)


# --- primitives -----------------------------------------------------------------


def box(name, size, at, mat, bevel=0.0, segments=2, rotation=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(bevel, min(size) * 0.49),
            segments=segments,
            profile=0.5,
            affect="EDGES",
        )
    matrix = Matrix.Translation(at)
    if rotation:
        matrix = matrix @ rotation
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    item = link(name, mesh, mat)
    if bevel > 0:
        smooth_by_angle(item, 50)
    return item


def moulded_tier(size, at, mat, bevel, longest, bottom=True, top=True, back=True):
    """Keep the bevel profile but omit buried faces before subdividing for shade."""
    item = box("tier", size, at, mat, bevel)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    buried = [f for f in bm.faces if (not bottom and f.normal.z < -0.999)
              or (not top and f.normal.z > 0.999) or (not back and f.normal.y > 0.999)]
    bmesh.ops.delete(bm, geom=buried, context="FACES")
    bm.to_mesh(item.data)
    bm.free()
    return refine(item, longest)


def smooth_by_angle(item, degrees=35):
    mesh = item.data
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=math.radians(degrees))
    return item


def lathe(name, profile, mat, segments=32, axis="Z", at=(0, 0, 0), sharp=35):
    """Revolve (radius, height) pairs around an axis."""
    verts, faces = [], []
    for radius, height in profile:
        for i in range(segments):
            a = 2 * math.pi * i / segments
            verts.append((radius * math.cos(a), radius * math.sin(a), height))
    for row in range(len(profile) - 1):
        for i in range(segments):
            j = (i + 1) % segments
            faces.append(
                (
                    row * segments + i,
                    row * segments + j,
                    (row + 1) * segments + j,
                    (row + 1) * segments + i,
                )
            )
    item = from_data(name, verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    matrix = Matrix.Translation(at)
    if axis == "X":
        matrix = matrix @ Matrix.Rotation(math.pi / 2, 4, "Y")
    elif axis == "Y":
        matrix = matrix @ Matrix.Rotation(-math.pi / 2, 4, "X")
    transform(item, matrix)
    return smooth_by_angle(item, sharp)


def tube(name, points, radii, mat, sides=10, up=(0, 1, 0), cap=True):
    """A limb: elliptical rings along a path. Each radius is a number or (side, depth).

    `depth` follows `up`, so for a hanging limb it is the front-to-back radius.
    """
    points = [Vector(p) for p in points]
    up = Vector(up)
    verts, faces = [], []
    count = len(points)
    for i, point in enumerate(points):
        tangent = (points[min(count - 1, i + 1)] - points[max(0, i - 1)]).normalized()
        reference = up if abs(tangent.dot(up)) < 0.95 else Vector((1, 0, 0))
        side = tangent.cross(reference).normalized()
        depth = side.cross(tangent).normalized()
        radius = radii[i]
        rs, rd = radius if isinstance(radius, (tuple, list)) else (radius, radius)
        for j in range(sides):
            a = 2 * math.pi * j / sides
            verts.append(point + side * math.cos(a) * rs + depth * math.sin(a) * rd)
    for i in range(count - 1):
        for j in range(sides):
            k = (j + 1) % sides
            faces.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
    if cap:
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple((count - 1) * sides + j for j in range(sides)))
    item = from_data(name, verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(item.data)
    bm.free()
    return item


def limb(points, radii, steps=5, sides=14, round_ends=True):
    """A smooth organic tube through control points, for `blend`."""
    points = [Vector(p) for p in points]
    pairs = [r if isinstance(r, (tuple, list)) else (r, r) for r in radii]
    path, widths = [], []

    def spline(values, i, t):
        a, b = values[max(0, i - 1)], values[i]
        c, d = values[i + 1], values[min(len(values) - 1, i + 2)]
        return 0.5 * (
            2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3
        )

    vectors = [Vector((p[0], p[1], 0)) for p in pairs]
    for i in range(len(points) - 1):
        for s in range(steps):
            path.append(spline(points, i, s / steps))
            widths.append(spline(vectors, i, s / steps))
    path.append(points[-1])
    widths.append(vectors[-1])
    if round_ends:
        for start in (True, False):
            end = path[0] if start else path[-1]
            inner = path[1] if start else path[-2]
            width = widths[0] if start else widths[-1]
            out = (end - inner).normalized()
            reach = min(width.x, width.y)
            for t in (0.5, 0.86, 0.99):
                ring = width * math.sqrt(1 - t * t)
                if start:
                    path.insert(0, end + out * reach * t)
                    widths.insert(0, ring)
                else:
                    path.append(end + out * reach * t)
                    widths.append(ring)
    return tube("limb", path, [(max(1e-4, w.x), max(1e-4, w.y)) for w in widths], None, sides)


def ball(at, size, segments=16, rotation=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(6, segments // 2 + 2), radius=1)
    matrix = Matrix.Translation(at)
    if rotation:
        matrix = matrix @ rotation
    size = size if isinstance(size, (tuple, list)) else (size,) * 3
    matrix = matrix @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    mesh = bpy.data.meshes.new("ball")
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()
    return link("ball", mesh)


def blend(parts, name, mat, voxel=0.012, smooth=4, target=None, displace=None):
    """Fuse overlapping parts into one organic surface, like clay."""
    item = join(parts, name)
    item.data.materials.clear()
    item.data.materials.append(mat)
    remesh = item.modifiers.new("remesh", "REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel
    remesh.use_smooth_shade = True
    if smooth:
        relax = item.modifiers.new("smooth", "SMOOTH")
        relax.factor = 0.5
        relax.iterations = smooth
    apply_modifiers(item)
    if displace:
        normals = [v.normal.copy() for v in item.data.vertices]
        for vertex, normal in zip(item.data.vertices, normals):
            vertex.co += normal * displace(vertex.co)
        item.data.update()
    if target:
        decimate(item, target)
    item.data.materials.clear()
    item.data.materials.append(mat)
    for polygon in item.data.polygons:
        polygon.material_index = 0
    item.data.shade_smooth()
    return item


def decimate(item, target):
    count = triangles(item)
    if count > target:
        modifier = item.modifiers.new("decimate", "DECIMATE")
        modifier.ratio = target / count
        modifier.use_collapse_triangulate = True
        apply_modifiers(item)
    return item


def text(name, body, size, mat, matrix, depth=0.002):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = depth
    curve.resolution_u = 2
    holder = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(holder)
    mesh = bpy.data.meshes.new_from_object(
        holder.evaluated_get(bpy.context.evaluated_depsgraph_get())
    )
    bpy.data.objects.remove(holder)
    mesh.materials.clear()
    item = link(name, mesh, mat)
    return transform(item, matrix)


# --- panels cut into a smooth shell --------------------------------------------


def in_polygon(point, ring):
    x, y = point
    inside = False
    ax, ay = ring[-1]
    for bx, by in ring:
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside
        ax, ay = bx, by
    return inside


def rounded(ring, radius, steps=3):
    """Round a polygon's corners. `radius` may be one number or one per corner."""
    out = []
    count = len(ring)
    for i, corner in enumerate(ring):
        r = radius[i] if isinstance(radius, (tuple, list)) else radius
        p = Vector(corner)
        a = Vector(ring[i - 1]) - p
        b = Vector(ring[(i + 1) % count]) - p
        r = min(r, a.length * 0.45, b.length * 0.45)
        if r <= 1e-4:
            out.append(tuple(p))
            continue
        start, end = p + a.normalized() * r, p + b.normalized() * r
        for s in range(steps + 1):
            t = s / steps
            out.append(tuple((1 - t) ** 2 * start + 2 * t * (1 - t) * p + t * t * end))
    return out


def grown(ring, amount):
    """Offset a polygon outward by `amount` (negative shrinks)."""
    area = sum(
        ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring))
    )
    sign = 1 if area > 0 else -1
    out = []
    count = len(ring)
    for i, corner in enumerate(ring):
        p = Vector(corner)
        a = (p - Vector(ring[i - 1])).normalized()
        b = (Vector(ring[(i + 1) % count]) - p).normalized()
        na, nb = Vector((a.y, -a.x)) * sign, Vector((b.y, -b.x)) * sign
        mid = na + nb
        if mid.length < 1e-6:
            mid = na
        mid.normalize()
        out.append(tuple(p + mid * amount / max(0.35, mid.dot(na))))
    return out


AXES = {"X": (1, 2), "Y": (0, 2), "Z": (0, 1)}


class Shell:
    """A smooth body whose panels are cut with exact outlines.

    Cuts keep the surface normals of the untouched body, so paint and glass
    reflect as one continuous form however many edges the panels add.
    """

    def __init__(self, item, materials, reference=None, well=None, crisp=None):
        """`crisp` keeps edges of the reference sharper than that many degrees."""
        self.item = item
        self.crisp = crisp
        self.slots = {}
        indices = [p.material_index for p in item.data.polygons]
        item.data.materials.clear()
        for mat in materials:
            self.slots[mat.name] = len(item.data.materials)
            item.data.materials.append(mat)
        for polygon, index in zip(item.data.polygons, indices):
            polygon.material_index = index
        self.bm = bmesh.new()
        self.bm.from_mesh(item.data)
        self.bm.normal_update()
        self.moved = self.bm.faces.layers.int.new("wall")
        # Wheel wells come from the boolean cutters and are never panelled.
        for face in self.bm.faces:
            if well is not None and face.material_index == well:
                face[self.moved] = 1
        source = bmesh.new()
        source.from_mesh((reference or item).data)
        if crisp:
            sharp = [e for e in source.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(crisp)]
            bmesh.ops.split_edges(source, edges=sharp)
        bmesh.ops.triangulate(source, faces=source.faces)
        source.normal_update()
        self.source = source
        self.source.faces.ensure_lookup_table()
        self.tree = BVHTree.FromBMesh(source)

    def normal_at(self, point):
        location, _, index, _ = self.tree.find_nearest(point)
        if index is None:
            return Vector((0, 0, 1))
        verts = self.source.faces[index].verts
        a, b, c = (v.co for v in verts)
        v0, v1, v2 = b - a, c - a, location - a
        d00, d01, d11 = v0.dot(v0), v0.dot(v1), v1.dot(v1)
        d20, d21 = v2.dot(v0), v2.dot(v1)
        denominator = d00 * d11 - d01 * d01
        if abs(denominator) < 1e-14:
            return self.source.faces[index].normal.copy()
        v = (d11 * d20 - d01 * d21) / denominator
        w = (d00 * d21 - d01 * d20) / denominator
        normal = verts[0].normal * (1 - v - w) + verts[1].normal * v + verts[2].normal * w
        return normal.normalized()

    def cut(self, planes, near):
        for co, no in planes:
            faces = [f for f in self.bm.faces if near(f)]
            geometry = set(faces)
            for face in faces:
                geometry.update(face.edges)
                geometry.update(face.verts)
            bmesh.ops.bisect_plane(
                self.bm, geom=list(geometry), dist=1e-5, plane_co=co, plane_no=no
            )
        self.bm.normal_update()

    def assign(self, faces, name, offset=0.0):
        slot = self.slots[name]
        faces = list(faces)
        if not faces:
            raise RuntimeError(f"no faces for {name}")
        if abs(offset) > 1e-6:
            before = {f: f.material_index for f in faces}
            made = bmesh.ops.extrude_face_region(self.bm, geom=faces)
            tops = [g for g in made["geom"] if isinstance(g, bmesh.types.BMFace)]
            verts = [g for g in made["geom"] if isinstance(g, bmesh.types.BMVert)]
            bmesh.ops.delete(self.bm, geom=[f for f in before if f.is_valid], context="FACES")
            for vert in verts:
                vert.co += self.normal_at(vert.co) * offset
            top = set(tops)
            for vert in verts:
                for face in vert.link_faces:
                    if face not in top:
                        face.material_index = slot
                        face[self.moved] = 1
            faces = tops
        for face in faces:
            face.material_index = slot
        self.bm.normal_update()
        return faces

    def panel(self, axis, ring, name, offset=0.0, side=1, limit=0.25, where=None):
        """Cut a polygon projected along `axis` onto faces looking towards `side`."""
        i, j = AXES[axis]
        k = {"X": 0, "Y": 1, "Z": 2}[axis]
        lo = [min(p[n] for p in ring) - 0.03 for n in (0, 1)]
        hi = [max(p[n] for p in ring) + 0.03 for n in (0, 1)]

        def near(face):
            if face.normal[k] * side < limit * 0.6 or face[self.moved]:
                return False
            if where and not where(face.calc_center_median()):
                return False
            us = [v.co[i] for v in face.verts]
            vs = [v.co[j] for v in face.verts]
            return max(us) > lo[0] and min(us) < hi[0] and max(vs) > lo[1] and min(vs) < hi[1]

        planes = []
        for n, b in enumerate(ring):
            a = ring[n - 1]
            du, dv = b[0] - a[0], b[1] - a[1]
            if math.hypot(du, dv) < 1e-5:
                continue
            co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
            co[i], co[j] = a
            no[i], no[j] = dv, -du
            planes.append((co, no.normalized()))
        self.cut(planes, near)
        picked = []
        for face in self.bm.faces:
            if not near(face):
                continue
            c = face.calc_center_median()
            if in_polygon((c[i], c[j]), ring):
                picked.append(face)
        return self.assign(picked, name, offset)

    def band(self, planes, pick, name, offset=0.0):
        """Cut by free planes and take every face whose centre passes `pick`."""
        self.cut(planes, lambda f: not f[self.moved])
        return self.assign(
            [f for f in self.bm.faces if not f[self.moved] and pick(f.calc_center_median(), f.normal)],
            name,
            offset,
        )

    def surface(self, origin, direction):
        location, _, _, _ = self.tree.ray_cast(Vector(origin), Vector(direction).normalized())
        return location

    def finish(self, angle=2.2, longest=None):
        """Write the mesh. `longest` splits long edges so baked occlusion has vertices to live on."""
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=2e-5)
        bmesh.ops.dissolve_degenerate(self.bm, edges=self.bm.edges, dist=2e-5)
        # Cuts leave many slivers on flat panels. Merge them; the normals come
        # from the untouched body, so shading does not change.
        bmesh.ops.dissolve_limit(
            self.bm,
            angle_limit=math.radians(angle),
            use_dissolve_boundaries=False,
            verts=self.bm.verts,
            edges=self.bm.edges,
            delimit={"MATERIAL"},
        )
        bmesh.ops.triangulate(self.bm, faces=[f for f in self.bm.faces if len(f.verts) > 4])
        for _ in range(5 if longest else 0):
            edges = [edge for edge in self.bm.edges if edge.calc_length() > longest]
            if not edges:
                break
            bmesh.ops.subdivide_edges(self.bm, edges=edges, cuts=1, use_grid_fill=True)
        self.bm.normal_update()
        walls = [f[self.moved] for f in self.bm.faces]
        flat = [f.normal.copy() for f in self.bm.faces]
        self.bm.to_mesh(self.item.data)
        mesh = self.item.data
        mesh.attributes.remove(mesh.attributes["wall"])
        mesh.shade_smooth()
        cache, normals = {}, [None] * len(mesh.loops)
        for polygon in mesh.polygons:
            for loop in polygon.loop_indices:
                index = mesh.loops[loop].vertex_index
                if walls[polygon.index]:
                    normals[loop] = flat[polygon.index]
                    continue
                if self.crisp:
                    # Look from just inside the face, so each side of an edge keeps its own.
                    corner = mesh.vertices[index].co
                    inward = polygon.center - corner
                    normal = self.normal_at(corner + inward * min(0.3, 0.004 / max(inward.length, 1e-6)))
                else:
                    if index not in cache:
                        cache[index] = self.normal_at(mesh.vertices[index].co)
                    normal = cache[index]
                # Boolean faces (wheel wells) have no counterpart on the source.
                normals[loop] = normal if normal.dot(flat[polygon.index]) > 0.2 else flat[polygon.index]
        mesh.normals_split_custom_set(normals)
        self.bm.free()
        self.source.free()
        return self.item


# --- baking and export ----------------------------------------------------------


def bake_ao(items, distance=0.6, samples=48, floor=0.0, ground=None, gamma=1.0):
    """Bake Cycles ambient occlusion into vertex colours, multiplied into any tint."""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.world.light_settings.distance = distance
    blocker = None
    if ground is not None:
        blocker = box("ground", (40, 40, 0.02), (0, 0, ground - 0.01), material("ground"))
    for item in items:
        mesh = item.data
        layer = mesh.color_attributes.get("ao") or mesh.color_attributes.new(
            "ao", "FLOAT_COLOR", "POINT"
        )
        mesh.color_attributes.active_color = layer
        select_only([item])
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        layer = mesh.color_attributes["ao"]
        tint = mesh.color_attributes.get("tint")
        for index, value in enumerate(layer.data):
            ao = floor + (1 - floor) * max(0.0, min(1.0, value.color[0])) ** gamma
            base = tint.data[index].color if tint else (1, 1, 1, 1)
            value.color = (ao * base[0], ao * base[1], ao * base[2], 1)
        if tint:
            mesh.color_attributes.remove(mesh.color_attributes["tint"])
        mesh.color_attributes.active_color = mesh.color_attributes["ao"]
        index = mesh.color_attributes.find("ao")
        mesh.color_attributes.render_color_index = index
    if blocker:
        bpy.data.objects.remove(blocker)


def refine(item, longest):
    """Split long edges so baked occlusion has vertices to live on."""
    bm = bmesh.new()
    bm.from_mesh(item.data)
    for _ in range(5):
        edges = [edge for edge in bm.edges if edge.calc_length() > longest]
        if not edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
    bm.to_mesh(item.data)
    bm.free()
    return item


def set_tint(item, color):
    """Constant or per-vertex linear colour, later multiplied by the AO bake."""
    mesh = item.data
    layer = mesh.color_attributes.get("tint") or mesh.color_attributes.new(
        "tint", "FLOAT_COLOR", "POINT"
    )
    for index, value in enumerate(layer.data):
        c = color(mesh.vertices[index].co) if callable(color) else color
        value.color = (*c, 1)


def srgb(value):
    """`#rrggbb` to linear floats."""
    out = []
    for i in (1, 3, 5):
        c = int(value[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def compact(path):
    """Pack the Blender export without changing its object origins or material slots."""
    glb = path.read_bytes()
    size = struct.unpack_from("<I", glb, 12)[0]
    doc = json.loads(glb[20:20 + size])
    data = memoryview(glb)[28 + size:]
    attributes = {}
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            for name, index in primitive["attributes"].items():
                attributes[index] = name

    # One uniform unit per file keeps shared seams coincident and normals unchanged.
    accessors = doc["accessors"]
    unit = max(abs(v) for i, name in attributes.items() if name == "POSITION"
               for bound in ("min", "max") for v in accessors[i][bound])
    for node in doc["nodes"]:
        if "mesh" in node:
            if "matrix" in node or "children" in node:
                raise ValueError("Expected independent mesh nodes")
            node["scale"] = [s * unit for s in node.get("scale", (1, 1, 1))]

    packed = bytearray()
    views = doc["bufferViews"]
    if len(views) != len({a["bufferView"] for a in accessors}) or len(views) != len(accessors):
        raise ValueError("Expected one buffer view per accessor")
    for index, accessor in enumerate(accessors):
        view = views[accessor["bufferView"]]
        if "byteStride" in view or accessor.get("byteOffset", 0):
            raise ValueError("Expected tightly packed source attributes")
        start = view.get("byteOffset", 0)
        block = data[start:start + view["byteLength"]]
        name = attributes.get(index)
        if name in ("POSITION", "NORMAL"):
            values = np.frombuffer(block, "<f4").reshape(-1, 3)
            position = name == "POSITION"
            limit = 32767 if position else 127
            scale = unit if position else 1
            # KHR_mesh_quantization requires four-byte alignment even for VEC3.
            result = np.zeros((len(values), 4), dtype="<i2" if position else "i1")
            result[:, :3] = np.rint(values.astype(float) * (limit / scale))
            accessor.update(componentType=5122 if position else 5120, normalized=True)
            if position:
                accessor["min"] = result[:, :3].min(axis=0).tolist()
                accessor["max"] = result[:, :3].max(axis=0).tolist()
            view["byteStride"] = result.strides[0]
            block = result.tobytes()
        elif name == "COLOR_0" and accessor["componentType"] == 5123:
            block = np.rint(np.frombuffer(block, "<u2") / 257).astype("u1").tobytes()
            accessor["componentType"] = 5121
        view.update(byteOffset=len(packed), byteLength=len(block))
        packed.extend(block)
        packed.extend(b"\0" * (-len(packed) % 4))
    doc["buffers"][0]["byteLength"] = len(packed)
    for key in ("extensionsUsed", "extensionsRequired"):
        doc.setdefault(key, []).append("KHR_mesh_quantization")
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.write_bytes(
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(packed), len(header), b"JSON")
        + header + struct.pack("<I4s", len(packed), b"BIN\0") + packed
    )


def export(path, items):
    for item in items:
        for polygon in item.data.polygons:
            polygon.material_index = min(polygon.material_index, len(item.data.materials) - 1)
        item.data.validate(clean_customdata=False)
    select_only(items)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_attributes=True,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_materials="EXPORT",
        export_extras=False,
    )
    target = Path(path)
    if target.stem in {
        "arch", "arch-near", "columns", "castle", "jeronimos", "padrao", "santa-justa",
        "tram", "bica", "gloria", "lavra", "ferry",
    }:
        compact(target)
    for item in items:
        print(f"[asset] {path.split('/')[-1]} {item.name}: {triangles(item)} triangles")


def preview(path, target=(0, 0, 0.6), eye=(4, -6, 2.4), lens=50, size=(1280, 800), samples=24, sun=(50, 0, 40), baked=False):
    """Quick studio render for reviewing a model."""
    scene = bpy.context.scene
    camera = bpy.data.objects.new("preview-camera", bpy.data.cameras.new("preview-camera"))
    camera.data.lens = lens
    camera.location = eye
    camera.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    lamp = bpy.data.objects.new("preview-sun", bpy.data.lights.new("preview-sun", "SUN"))
    lamp.data.energy = 3.4
    lamp.data.angle = 0.03
    lamp.rotation_euler = [math.radians(v) for v in sun]
    for item in (camera, lamp):
        scene.collection.objects.link(item)
    scene.camera = camera
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get("Background")
    if sky:
        sky.inputs[0].default_value = (0.55, 0.68, 0.85, 1)
        sky.inputs[1].default_value = 0.8
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.filepath = path
    layer = bpy.context.view_layer
    previous = layer.material_override
    if baked:
        shaded = material("preview-baked-tint")
        nodes = shaded.node_tree.nodes
        colour = nodes.new("ShaderNodeVertexColor")
        colour.layer_name = "ao"
        shaded.node_tree.links.new(colour.outputs[0], nodes["Principled BSDF"].inputs["Base Color"])
        layer.material_override = shaded
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        layer.material_override = previous
        if baked:
            bpy.data.materials.remove(shaded)
        for item in (camera, lamp):
            bpy.data.objects.remove(item)


def rng(seed):
    return random.Random(seed)
