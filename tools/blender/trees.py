"""LISBOA trees: four species at four levels of detail.

Level 0 stands beside the camera, 3 on the far hills. Wood is fused into one
skin so branches grow out of the trunk. Leaves are cards that the game cuts out
with a painted sprig; the UVs say which part a vertex belongs to:

    leaves  u, v in 0..1 across the sprig, v = 0 at the twig
    wood    u = -1
    heart   u = 3, the lumpy dark volume that hides gaps between leaves

Leaves come last in the index, so passes without alpha testing can stop before
them; the game finds the first leaf from the UVs. Each species has a material
that carries its sprig, modelled here and rendered to a cut-out texture.
"""

import math
import os
import tempfile

import bpy
import numpy
from mathutils import Matrix, Vector, noise

import kit
from far import check
from kit import ball, blend, limb, material, srgb

LEVELS = (0, 1, 2, 3)

SPECIES = {
    "jacaranda": {
        "bark": "#7d6a57",
        "trunk": (0.2, 0.14, 2.3),
        "limbs": 5,
        "reach": (2.0, 6.5),
        "clusters": [(0, 0, 7.7, 1.75), (1.95, 0.5, 6.95, 1.45), (-1.9, -0.35, 7.05, 1.5), (0.45, 1.95, 7.15, 1.4), (-0.5, -2.0, 6.95, 1.45), (1.5, -1.45, 7.35, 1.25), (-1.45, 1.5, 7.3, 1.25), (0.2, 0.2, 8.6, 1.15), (2.7, -0.5, 6.35, 0.95), (-2.6, 0.7, 6.4, 0.95)],
        "flat": 0.72,
        "core": "#4c3f63",
        "leaves": ["#8f7cc9", "#a58fdb", "#7a68b6", "#b6a3e6", "#8f7cc9", "#6f8a55"],
        "card": 0.62,
        "droop": 0.25,
    },
    "broadleaf": {
        "bark": "#857562",
        "trunk": (0.23, 0.16, 2.5),
        "limbs": 5,
        "reach": (1.5, 6.2),
        "clusters": [(0, 0, 6.5, 2.0), (1.5, 0.4, 5.9, 1.55), (-1.45, -0.5, 6.0, 1.55), (0.3, 1.5, 6.2, 1.5), (-0.3, -1.55, 5.9, 1.5), (0.7, -0.6, 7.7, 1.45), (-0.7, 0.7, 7.8, 1.4), (0, 0, 8.75, 1.1), (1.2, 1.2, 4.9, 0.95), (-1.3, -1.2, 4.95, 0.95)],
        "flat": 0.95,
        "core": "#2c3d22",
        "leaves": ["#566f38", "#637f41", "#486030", "#748c4a", "#526c3b"],
        "card": 0.66,
        "droop": 0.35,
    },
    "stone-pine": {
        "bark": "#8c6a56",
        "trunk": (0.2, 0.15, 6.0),
        "limbs": 6,
        "reach": (2.9, 8.8),
        "clusters": [(0, 0, 9.5, 2.5), (2.5, 0.6, 9.15, 2.0), (-2.5, -0.4, 9.2, 2.05), (0.5, 2.6, 9.2, 1.95), (-0.5, -2.6, 9.1, 1.95), (2.0, -1.9, 9.15, 1.7), (-2.0, 1.9, 9.2, 1.7), (3.6, -0.6, 8.85, 1.15), (-3.6, 0.9, 8.9, 1.15)],
        "flat": 0.44,
        "core": "#1f2f1c",
        "leaves": ["#44602f", "#4f6d38", "#3a5429", "#5b7a40"],
        "card": 0.6,
        "droop": -0.9,
    },
    "eucalyptus": {
        "bark": "#b9ab98",
        "trunk": (0.2, 0.12, 6.0),
        "limbs": 5,
        "reach": (1.3, 9.4),
        "clusters": [(0.2, 0, 11.4, 1.25), (1.35, 0.5, 9.9, 1.2), (-1.3, -0.3, 10.3, 1.2), (0.3, 1.3, 9.3, 1.1), (-0.4, -1.35, 9.2, 1.1), (-0.9, 0.9, 8.1, 0.95), (1.1, -0.9, 8.3, 1.0), (0.1, 0.1, 10.2, 1.3), (-0.2, 0.1, 12.4, 0.8)],
        "flat": 1.15,
        "core": "#36452f",
        "leaves": ["#6f8358", "#7d9166", "#5f744c", "#8c9d74"],
        "card": 0.72,
        "droop": 1.3,
    },
}

WOOD = (1500, 260, 0, 0)
HEART = (460, 200, 96, 62)
CARDS = (1350, 300, 72, 0)
GROW = (1.0, 1.85, 2.9, 0)
# How much of the canopy the heart fills once there are few leaves to hide it.
FILL = (0.8, 0.84, 0.9, 1.02)
SHARE = (0.3, 0.42, 0.78, 0.86)


SPRIG = 256


def leaf(length, width, at, angle, tone, fold=0.16, bend=0.0):
    """One pointed blade in the XZ plane, creased along its midrib."""
    rows = 7
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        half = width / 2 * math.sin(math.pi * min(1.0, t * 0.96 + 0.04)) ** 0.8
        sweep = bend * t * t * length
        for side in (-1, 0, 1):
            verts.append((sweep + side * half, fold * abs(side) * half, t * length))
    for i in range(rows):
        for j in range(2):
            a = i * 3 + j
            faces.append((a, a + 1, a + 4, a + 3))
    item = kit.from_data("leaf", verts, faces, material(f"tone{tone}", (tone, tone, tone), 1.0))
    lift = Matrix.Translation((at[0], -0.002 * (hash((round(at[0], 3), round(at[1], 3), round(angle, 3))) % 40), at[1]))
    return kit.transform(item, lift @ Matrix.Rotation(angle, 4, "Y"))


def sprig(species, random):
    """Models one leafy twig per species, seen square on in a 1 m frame."""
    twig = material("twig", (0.3, 0.26, 0.2), 1.0)
    made = []

    def stem(points, radius):
        made.append(kit.tube("twig", [(x, 0.02, z) for x, z in points], [radius * (1 - 0.6 * i / (len(points) - 1)) for i in range(len(points))], twig, 6))

    tone = lambda: random.uniform(0.5, 0.95)
    if species == "broadleaf":
        stem([(0, -0.5), (0.02, -0.1), (-0.01, 0.3)], 0.014)
        for i in range(15):
            t = i / 14
            side = -1 if i % 2 else 1
            z = -0.46 + 0.8 * t
            made.append(leaf(random.uniform(0.2, 0.27), random.uniform(0.085, 0.11), (side * 0.01, z), side * random.uniform(0.75, 1.3) * (1 - 0.6 * t), tone(), bend=side * 0.12))
        for lean in (-0.95, 0.95, -0.5, 0.55):
            # Side shoots, each with its own few leaves.
            start = (0, -0.34 if abs(lean) > 0.8 else -0.05)
            tip = (math.sin(lean) * 0.33, start[1] + math.cos(lean) * 0.33)
            stem([start, tip], 0.007)
            for k in range(5):
                f = 0.45 + 0.14 * k
                at = (start[0] + (tip[0] - start[0]) * f, start[1] + (tip[1] - start[1]) * f)
                made.append(leaf(random.uniform(0.13, 0.19), random.uniform(0.07, 0.09), at, lean + (-1) ** k * random.uniform(0.5, 1.0) * (1 - 0.12 * k), tone()))
    elif species == "jacaranda":
        # A loose panicle of trumpet flowers.
        stem([(0, -0.5), (0.0, 0.0), (0.02, 0.4)], 0.012)
        for i in range(14):
            t = i / 13
            side = -1 if i % 2 else 1
            z = -0.42 + 0.76 * t
            reach = 0.36 * (1 - 0.5 * t) * random.uniform(0.8, 1.1)
            tip = (side * reach, z + 0.1)
            stem([(0, z), (tip[0] * 0.6, z + 0.03), tip], 0.006)
            for k in range(6):
                f = 0.25 + 0.15 * k
                made.append(leaf(random.uniform(0.1, 0.15), random.uniform(0.075, 0.1), (tip[0] * f + random.uniform(-0.02, 0.02), z + 0.1 * f + random.uniform(-0.03, 0.03)), random.uniform(-math.pi, math.pi), tone(), 0.3))
    elif species == "stone-pine":
        # Needles in tufts along forked shoots.
        for lean in (-0.62, 0.0, 0.62):
            top = (math.sin(lean) * 0.62, math.cos(lean) * 0.62 - 0.42)
            stem([(0, -0.5), (top[0] * 0.4, -0.2), top], 0.014)
            for i in range(9):
                t = 0.25 + 0.75 * i / 8
                x, z = top[0] * t, -0.5 + (top[1] + 0.5) * t
                for k in range(9):
                    a = lean + (k - 4) * 0.33 + random.uniform(-0.12, 0.12)
                    made.append(leaf(random.uniform(0.2, 0.27), 0.022, (x, z), a, tone(), 0.0))
    else:
        # Sickle leaves hang from a drooping twig. v = 0 is the twig end.
        stem([(0, -0.5), (0.04, -0.1), (-0.02, 0.25)], 0.011)
        for i in range(19):
            t = i / 18
            side = -1 if i % 2 else 1
            made.append(leaf(random.uniform(0.36, 0.5), random.uniform(0.055, 0.075), (0.02 * side, -0.47 + 0.62 * t), side * random.uniform(0.2, 0.95), tone(), 0.1, side * -0.35))
    return made


def paint_sprig(species, folder):
    """Renders the modelled twig to a leaf mask and light map."""
    made = sprig(species, kit.rng(len(species) * 7 + 3))
    scene = bpy.context.scene
    camera = bpy.data.objects.new("sprig", bpy.data.cameras.new("sprig"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 1.0
    camera.location = (0, -3, 0)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    lamp = bpy.data.objects.new("sprig-sun", bpy.data.lights.new("sprig-sun", "SUN"))
    lamp.data.energy = 2.2
    lamp.rotation_euler = (math.radians(55), 0, math.radians(35))
    for item in (camera, lamp):
        scene.collection.objects.link(item)
    scene.camera = camera
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get("Background")
    sky.inputs[0].default_value = (1, 1, 1, 1)
    sky.inputs[1].default_value = 0.55
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = SPRIG
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.cycles.samples = 32
    path = os.path.join(folder, f"{species}.png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    scene.render.film_transparent = False
    for item in (*made, camera, lamp):
        bpy.data.objects.remove(item)
    picture = bpy.data.images.load(path)
    pixels = numpy.array(picture.pixels[:], dtype=numpy.float32).reshape(-1, 4)
    solid = pixels[:, 3] > 0.5
    grey = pixels[:, :3].mean(axis=1)
    mean = grey[solid].mean()
    # Centre the light on 0.8 so the leaf colours in the vertices stay true, and
    # carry the mean under the cut-out so no dark rim bleeds into the edges.
    grey = numpy.clip(0.8 + (grey - mean) * 0.8, 0.45, 1.0)
    pixels[:, :3] = numpy.where(solid, grey, 0.8)[:, None]
    picture.pixels = pixels.ravel().tolist()
    picture.update()
    picture.file_format = "PNG"
    picture.save()
    picture.pack()
    print(f"[asset] {species} sprig covers {solid.mean():.0%}")
    return picture


def skin(species, folder):
    """One material per species, holding its leaf cut-out for the game to read."""
    picture = paint_sprig(species, folder)
    mat = material(species, (1, 1, 1), 0.9)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = picture
    shader = nodes.get("Principled BSDF")
    links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    links.new(texture.outputs["Alpha"], shader.inputs["Alpha"])
    return mat


def mark(item, u):
    """Gives every corner the same UV, which names the part."""
    layer = item.data.uv_layers.new(name="part")
    for corner in layer.data:
        corner.uv = (u, 0.5)
    return item


def wood(spec, level, random):
    base, top, fork = spec["trunk"]
    reach, height = spec["reach"]
    lean = 0.12
    flare = random.uniform(0, math.tau)
    if level == 3:
        parts = [kit.tube("trunk", [(0, 0, -0.6), (lean, 0, height - 0.6)], [base * 1.15, top], None, 3, cap=False)]
    else:
        sides, steps = (16, 5) if level < 2 else (4, 1)
        trunk = [(0, 0, -0.7), (0, 0, 0.0), (0.01, 0, 0.35), (lean * 0.4, 0.05, fork * 0.5), (lean, 0.0, fork)]
        parts = [limb(trunk, [base * 1.5, base * 1.36, base * 1.06, base * 0.9, top], steps, sides, level < 2)]
        count = spec["limbs"] if level < 2 else 3
        for i in range(count):
            a = i / count * math.tau + random.uniform(-0.25, 0.25)
            r = reach * random.uniform(0.75, 1.05)
            tip = Vector((math.cos(a) * r, math.sin(a) * r, height + random.uniform(-0.3, 0.3)))
            # Limbs leave the trunk at different heights, already heading upwards.
            start = Vector((lean, 0, fork - 0.15 - 0.34 * (i % 3)))
            rise = height - fork
            elbow = start + Vector((math.cos(a) * r * 0.2, math.sin(a) * r * 0.2, rise * 0.2))
            bend = start.lerp(tip, 0.55) + Vector((math.cos(a + 0.8) * 0.16, math.sin(a + 0.8) * 0.16, -0.07 * rise))
            sizes = [top * 0.74, top * 0.62, top * 0.42, top * 0.2]
            parts.append(limb([start, elbow, bend, tip], sizes, steps, sides, level < 2))
            if level < 2:
                for turn, share in ((0.75, 0.5), (-0.7, 0.42)):
                    side = a + turn
                    twig = bend + Vector((math.cos(side) * r * share, math.sin(side) * r * share, rise * 0.34))
                    middle = bend.lerp(twig, 0.5) + Vector((0, 0, -0.08))
                    parts.append(limb([bend, middle, twig], [top * 0.34, top * 0.26, top * 0.17], 3, 8, True))
        if fork > 5:
            leader = [(lean, 0, fork - 0.2), (0.02, 0.05, (fork + height) / 2), (0, 0, height + 0.7)]
            parts.append(limb(leader, [top * 0.85, top * 0.5, top * 0.2], steps, sides, level < 2))
    if level < 2:

        def swell(p):
            # Buttress roots near the ground, slow knots higher up.
            a = math.atan2(p.y, p.x) + flare
            root = max(0.0, 1 - max(0.0, p.z) / 0.55) ** 2
            lobes = 0.5 + 0.5 * math.sin(a * 5 + 1.3 * math.sin(a * 2))
            return base * (0.55 * root * lobes + 0.12 * noise.noise(Vector((p.x * 3, p.y * 3, p.z * 0.9))))

        item = blend(parts, "wood", bpy.data.materials["tree"], 0.032, 3, WOOD[level], swell)
    else:
        item = kit.join(parts, "wood")
        item.data.materials.clear()
        item.data.materials.append(bpy.data.materials["tree"])
        for polygon in item.data.polygons:
            polygon.material_index = 0
        item.data.shade_smooth()
    bark = Vector(srgb(spec["bark"]))
    kit.set_tint(item, lambda p: tuple(bark * (0.86 + 0.28 * (noise.noise(Vector((p.x * 3, p.y * 3, p.z * 0.8))) * 0.5 + 0.5))))
    return mark(item, -1)


def heart(spec, level):
    flat, fill = spec["flat"], FILL[level]
    parts = [ball((x, y, z), (r * fill, r * fill, r * fill * flat), 14) for x, y, z, r in spec["clusters"]]
    lumps = 0.34 if level < 3 else 0.2
    item = blend(parts, "heart", bpy.data.materials["tree"], 0.24, 2, HEART[level], lambda p: lumps * noise.noise(p * 1.5))
    low = min(c[2] - c[3] * flat for c in spec["clusters"])
    high = max(c[2] + c[3] * flat for c in spec["clusters"])
    dark = Vector(srgb(spec["core"]))
    light = sum((Vector(srgb(c)) for c in spec["leaves"]), Vector((0, 0, 0))) / len(spec["leaves"])

    def colour(p):
        t = max(0.0, min(1.0, (p.z - low) / (high - low)))
        return tuple(dark.lerp(light, SHARE[level] * (0.45 + 0.75 * t)))

    kit.set_tint(item, colour)
    return mark(item, 3)


def foliage(spec, level, random):
    flat, size = spec["flat"], spec["card"] * GROW[level]
    clusters = [(Vector(c[:3]), c[3]) for c in spec["clusters"]]
    middle = sum((c for c, _ in clusters), Vector()) / len(clusters)
    low = min(c.z - r * flat for c, r in clusters)
    high = max(c.z + r * flat for c, r in clusters)
    weights = [r * r for _, r in clusters]
    palette = [Vector(srgb(c)) for c in spec["leaves"]]
    verts, faces, normals, colours = [], [], [], []
    tries = 0
    while len(faces) < CARDS[level] and tries < CARDS[level] * 40:
        tries += 1
        centre, r = random.choices(clusters, weights)[0]
        up = random.uniform(-0.95, 1)
        a = random.uniform(0, math.tau)
        ring = math.sqrt(1 - up * up)
        d = Vector((math.cos(a) * ring, math.sin(a) * ring, up))
        shell = r * (random.uniform(0.8, 1.0) if random.random() < 0.8 else random.uniform(0.98, 1.12))
        p = centre + Vector((d.x * shell, d.y * shell, d.z * shell * flat))
        if any(
            other is not centre and Vector((p.x - other.x, p.y - other.y, (p.z - other.z) / flat)).length < width * 0.8
            for other, width in clusters
        ):
            continue
        out = (Vector((d.x, d.y, d.z / flat)).normalized() * 0.65 + (p - middle).normalized() * 0.35).normalized()
        face = (out + Vector([random.gauss(0, 0.45) for _ in range(3)])).normalized()
        if face.dot(out) < 0.2:
            face = (face + out).normalized()
        tip = Vector([random.gauss(0, 0.7) for _ in range(3)]) + Vector((0, 0, -spec["droop"] * 1.6)) + out * 0.5
        tip = (tip - face * tip.dot(face)).normalized()
        side = tip.cross(face).normalized()
        s = size * random.uniform(0.75, 1.25)
        base = len(verts)
        # The sprig bends away from its twig, so it is never a flat plate.
        verts += [p - tip * s * 0.5 - side * s * 0.5, p - tip * s * 0.5 + side * s * 0.5, p + tip * s * 0.5 + side * s * 0.5 - face * s * 0.16, p + tip * s * 0.5 - side * s * 0.5 - face * s * 0.16]
        quad = (base, base + 1, base + 2, base + 3)
        if (verts[-3] - verts[-4]).cross(verts[-1] - verts[-4]).dot(face) < 0:
            faces.append(((base + 3, base + 2, base + 1, base), (3, 2, 1, 0)))
        else:
            faces.append((quad, (0, 1, 2, 3)))
        lift = max(0.0, min(1.0, (p.z - low) / (high - low)))
        deep = max(0.0, min(1.0, (shell / r - 0.78) / 0.3))
        colour = random.choice(palette) * (0.7 + 0.36 * lift) * (0.74 + 0.36 * deep) * random.uniform(0.86, 1.16)
        for j in range(4):
            corner = (verts[base + j] - centre)
            soft = (Vector((corner.x, corner.y, corner.z / flat)).normalized() * 0.6 + out * 0.4 + face * 0.2).normalized()
            normals.append(soft)
            colours.append((min(1, colour.x), min(1, colour.y), min(1, colour.z), 1))
    item = kit.from_data("leaves", verts, [f for f, _ in faces], bpy.data.materials["tree"])
    layer = item.data.uv_layers.new(name="part")
    corner_uv = ((0, 0), (1, 0), (1, 1), (0, 1))
    for polygon, (_, order) in zip(item.data.polygons, faces):
        for loop, at in zip(polygon.loop_indices, order):
            layer.data[loop].uv = corner_uv[at]
    item.data.normals_split_custom_set_from_vertices(normals)
    tint = item.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
    for value, colour in zip(tint.data, colours):
        value.color = colour
    return item


def export(path, items):
    """Like kit.export, with the UVs that name each part."""
    kit.select_only(items)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_attributes=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_materials="EXPORT",
        export_extras=False,
    )
    for item in items:
        print(f"[asset] trees.glb {item.name}: {kit.triangles(item)} triangles")


def build(name, out, preview=None):
    kit.reset()
    material("tree", (1, 1, 1), 0.9)
    folder = tempfile.mkdtemp()
    skins = {species: skin(species, folder) for species in SPECIES}
    result = []
    for species, spec in SPECIES.items():
        for level in LEVELS:
            # One seed per species: every level grows the same limbs.
            random = kit.rng(len(species) * 31 + 5)
            items = [wood(spec, level, random), heart(spec, level)]
            for item in result:
                item.hide_render = True
            kit.bake_ao(items, 1.4, 40, 0.42, 0.0, 0.8)
            if CARDS[level]:
                items.append(foliage(spec, level, random))
            for item in items:
                colours = item.data.color_attributes
                colours.active_color = colours["ao"]
                colours.render_color_index = colours.find("ao")
            whole = kit.join(items, f"{species}-{level}")
            whole.data.materials.clear()
            whole.data.materials.append(skins[species])
            for polygon in whole.data.polygons:
                polygon.material_index = 0
            result.append(whole)
    for item in result:
        item.hide_render = False
    check(result)
    export(f"{out}/{name}.glb", result)
    if not preview:
        return
    for species, mat in skins.items():
        preview_skin(mat)
    kit.box("stage", (200, 200, 0.02), (0, 0, -0.01), material("stage", (0.42, 0.4, 0.37), 0.9))
    for level in LEVELS:
        for index, item in enumerate(result):
            item.location = ((index // 4 - 1.5) * 9.5, 0, 0)
            item.hide_render = index % 4 != level
        kit.preview(f"{preview}/{name}-{level}.png", (0, 0, 6), (4, 30, 5), 30, sun=(50, 0, 150))
    for index, item in enumerate(result):
        item.hide_render = index % 4 != 0
    kit.preview(f"{preview}/{name}-near.png", (-1, 0, 5), (0, 13, 1.7), 26, sun=(50, 0, 150))
    kit.preview(f"{preview}/{name}-far-side.png", (0, 0, 6), (-6, -30, 5), 30, sun=(50, 0, 150))


def preview_skin(mat):
    """Shows what the game's shader does with the part UVs."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    texture = next(n for n in nodes if n.type == "TEX_IMAGE")
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "ao"
    split = nodes.new("ShaderNodeSeparateXYZ")
    links.new(nodes.new("ShaderNodeUVMap").outputs[0], split.inputs[0])
    inside = nodes.new("ShaderNodeMath")
    inside.operation = "COMPARE"
    inside.inputs[1].default_value = 0.5
    inside.inputs[2].default_value = 0.5001
    links.new(split.outputs[0], inside.inputs[0])
    shade = nodes.new("ShaderNodeMix")
    shade.data_type = "RGBA"
    shade.blend_type = "MULTIPLY"
    links.new(inside.outputs[0], shade.inputs[0])
    links.new(colour.outputs[0], shade.inputs[6])
    links.new(texture.outputs["Color"], shade.inputs[7])
    links.new(shade.outputs[2], shader.inputs["Base Color"])
    cut = nodes.new("ShaderNodeMix")
    links.new(inside.outputs[0], cut.inputs[0])
    cut.inputs[2].default_value = 1
    links.new(texture.outputs["Alpha"], cut.inputs[3])
    links.new(cut.outputs[0], shader.inputs["Alpha"])
