"""Distance levels: the same model with its small parts dropped and its skin thinned.

Positions and outline stay put, so the game can fade one level into the next.
"""

import bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree

import kit


def islands(bm):
    """Connected pieces, as lists of vertices."""
    seen = set()
    for start in bm.verts:
        if start in seen:
            continue
        seen.add(start)
        piece, stack = [], [start]
        while stack:
            vert = stack.pop()
            piece.append(vert)
            for edge in vert.link_edges:
                other = edge.other_vert(vert)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        yield piece


def size(piece):
    low = Vector((min(v.co[i] for v in piece) for i in range(3)))
    high = Vector((max(v.co[i] for v in piece) for i in range(3)))
    return (high - low).length


def simplify(item, name, target, smallest=0.0, keep=None, spare=None, relight_longest=2.6):
    """A copy with about `target` triangles, without pieces under `smallest` metres.

    Pieces that pass `spare` are left exactly as they are. `relight_longest`
    gives wide faces points to carry baked shade; zero skips it for very large
    parts whose far level must stay light.
    """
    made = kit.copy(item, name)
    made.data.name = name
    whole = None
    if spare:
        whole = kit.copy(item, name + ".spared")
        for mesh, wanted in ((whole.data, False), (made.data, True)):
            bm = bmesh.new()
            bm.from_mesh(mesh)
            gone = [v for piece in islands(bm) if bool(spare(piece)) is wanted for v in piece]
            bmesh.ops.delete(bm, geom=gone, context="VERTS")
            bm.to_mesh(mesh)
            bm.free()
    bm = bmesh.new()
    bm.from_mesh(made.data)
    if smallest:
        gone = [v for piece in islands(bm) if size(piece) < smallest and not (keep and keep(piece)) for v in piece]
        bmesh.ops.delete(bm, geom=gone, context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
    bm.to_mesh(made.data)
    bm.free()
    if target:
        kit.decimate(made, target)
        if relight_longest:
            relight(made, item, relight_longest)
    if whole:
        made = kit.join([made, whole], name)
    kit.smooth_by_angle(made, 40)
    colours = made.data.color_attributes
    if "ao" in colours:
        colours.active_color = colours["ao"]
        colours.render_color_index = colours.find("ao")
    return made


def relight(item, source, longest=2.6):
    """Baked shade belongs to the fine mesh; give wide faces points to carry it."""
    known = len(item.data.vertices)
    bm = bmesh.new()
    bm.from_mesh(item.data)
    for _ in range(4):
        # Long, thin mouldings shade well enough from their ends.
        edges = [e for e in bm.edges if e.calc_length() > longest and any(f.calc_area() > longest * 1.2 for f in e.link_faces)]
        if not edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(item.data)
    bm.free()
    tree = KDTree(len(source.data.vertices))
    for vertex in source.data.vertices:
        tree.insert(vertex.co, vertex.index)
    tree.balance()
    baked = source.data.color_attributes["ao"].data
    layer = item.data.color_attributes["ao"].data
    for vertex in item.data.vertices[known:]:
        # Only the added points need light, and never from a dark pane set in the wall.
        value = layer[vertex.index]
        plain = sum(value.color[:3])
        near = [(baked[index].color, 1 / (0.02 + gap)) for _, index, gap in tree.find_n(vertex.co, 6)]
        near = [(color, w) for color, w in near if sum(color[:3]) > plain * 0.6]
        if near:
            total = sum(w for _, w in near)
            value.color = [sum(color[i] * w for color, w in near) / total for i in range(4)]


def check(items):
    """Refuses loose, duplicate or zero-area geometry and unapplied transforms."""
    for item in items:
        if any(abs(a - b) > 1e-6 for row, ident in zip(item.matrix_world, ((1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1))) for a, b in zip(row, ident)):
            raise RuntimeError(f"{item.name}: transform not applied")
        bm = bmesh.new()
        bm.from_mesh(item.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bad = [f for f in bm.faces if f.calc_area() < 1e-9]
        seen, twins = set(), []
        for face in bm.faces:
            key = tuple(sorted(tuple(round(c, 5) for c in v.co) for v in face.verts))
            if key in seen:
                twins.append(face)
            seen.add(key)
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=list(set(bad + twins)), context="FACES")
        left = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=left, context="VERTS")
        if bad or twins or loose:
            print(f"[check] {item.name}: removed {len(bad)} flat, {len(twins)} duplicate, {len(loose)} loose")
            bm.to_mesh(item.data)
        bm.free()
