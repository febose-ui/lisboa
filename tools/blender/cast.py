"""Heads and hair for the other two playable characters, in head-bone space.

They reshape the courier's head from `player.py` and share his eyes and hands.
Vertex colours multiply the skin or hair tint, except on `cap` and `flower`,
where they are absolute. Original sculpts: no scan, photograph or base mesh was
used, and the cap is an invented uniform rather than a real operator's."""

import math
import random
import sys

import bpy
from mathutils import Matrix, Vector

import kit
from kit import mix, smooth
from player import RUI, TINTS, become, brows, curve, ears, eyes, head, paint, scalp, stage

AMELIA = {**RUI, **dict(jaw=.93, chin=.975, wide=.985, nose=.88, alae=.8, bridge=.9, brow=.45, cheek=1.15, hollow=.5, lips=1.15, lip=(.86, .46, .47), beard=0, flush=1.5, ear=.92, open=1.08, lash=(.12, .5), stroke=1.0, arch=.0012, comb=.3)}
INES = {**RUI, **dict(jaw=.885, chin=.968, wide=.965, nose=.8, alae=.68, bridge=.82, brow=.25, cheek=1.45, hollow=.9, lips=1.34, lip=(.80, .23, .25), beard=0, flush=1.1, ear=.88, open=1.16, lash=(.05, .34), stroke=.95, arch=.0022, comb=.3)}

SOFT_HAIRLINE = curve([(0, .071), (18, .069), (34, .062), (50, .046), (62, .028), (72, .004), (82, -.010), (92, .008), (102, .026), (116, .020), (130, -.014), (148, -.044), (180, -.052)])


def updo(seed, part, bun, volume, wisps):
    """Hair combed from a parting back into a low bun.

    `part` is the parting's azimuth in degrees, `bun` its centre height,
    radius and depth, `volume` the lift over the crown."""
    rng = random.Random(seed)
    height, radius, depth = bun
    line_at = lambda a: SOFT_HAIRLINE(abs(math.degrees(a)))
    seam = math.radians(part)

    def lift(a, y):
        # Close to the scalp at the hairline and the parting, full behind it.
        base = mix(.0040, .0100, smooth(y, .02, .09)) * volume
        groove = math.exp(-((a - seam) / .10) ** 2) * smooth(math.cos(a), .15, .5) * smooth(y, .055, .075)
        return base * (1 - .55 * groove)

    shades = []

    def cap(u, v):
        a = 2 * math.pi * v - math.pi
        y = mix(line_at(a) - .005, .1255, u)
        shades.append([mix(.60, .82, smooth(u, 0, .3))] * 3)
        return scalp(a, y, mix(-.004, lift(a, y) - .0012, smooth(u, 0, .14)))

    yield paint(kit.grid("cap", "hair", 12, 30, cap, (0, 1, 0)), shades)

    for side in (-1, 1):
        for k in range(24):
            # Half the locks leave the hairline, half leave the parting.
            t0 = (k // 2 + rng.uniform(.2, .8)) / 12
            if k % 2:
                start = side * mix(abs(seam) + .06, 2.15, t0)
                y0 = line_at(start) + .004
            else:
                start = seam + side * mix(.03, .16, t0)
                y0 = mix(.074, .120, t0)
            reach = max(0, 1 - abs(start) / 1.9)
            end, y1 = side * rng.uniform(2.75, 3.05), height + rng.uniform(-.016, .030)
            points = []
            for i in range(7):
                f = i / 6
                a = mix(start, end, f ** mix(1.05, .80, reach))
                y = mix(y0, y1, f ** 1.15) + .050 * reach * math.sin(math.pi * f ** .8)
                y = max(line_at(a) + .002, min(.1215, y))
                points.append(scalp(a, y, lift(a, y) * mix(.35, 1, smooth(f, 0, .18)) - .0012 + rng.uniform(-.0004, .0004)))
            shade = rng.uniform(.80, 1.14)
            w = rng.uniform(.0066, .0090)
            lock = kit.tube("lock", "hair", points, lambda t, w=w: w * (.30 + .70 * math.sin(math.pi * min(1, .12 + .80 * t)) ** .8), 3)
            yield paint(lock, [[shade * (1 + .14 * smooth(v.co.y, .06, .12))] * 3 for v in lock.data.vertices])

    for k in range(14):  # Combed straight down the back of the crown.
        start = math.radians(100 + 160 * (k + rng.uniform(.2, .8)) / 14)
        points = []
        for i in range(6):
            f = i / 5
            a = mix(start, math.pi + rng.uniform(-.04, .04), f)
            y = mix(.1205, height + .026, f)
            points.append(scalp(a, y, lift(a, y) - .0010))
        shade = rng.uniform(.80, 1.14)
        lock = kit.tube("lock", "hair", points, lambda t: .0100 * (.35 + .65 * math.sin(math.pi * min(1, .15 + .75 * t)) ** .8), 3)
        yield paint(lock, [[shade * (1 + .12 * smooth(v.co.y, .06, .12))] * 3 for v in lock.data.vertices])

    # The bun: a core wound with coils that cross at a slant.
    centre = Vector((0, height, depth))
    core = kit.ellipsoid("bun", "hair", centre, (radius, radius * .92, radius * .74), 14, 8)
    yield paint(core, [[.62] * 3 for _ in core.data.vertices])
    for k in range(7):
        tilt = Matrix.Rotation(math.radians(-58 + 19 * k), 3, "Z") @ Matrix.Rotation(rng.uniform(-.12, .12), 3, "Y")
        r = radius * mix(.70, .96, math.sin(math.pi * (k + .5) / 7))
        ring = []
        for i in range(12):
            a = 2 * math.pi * i / 12
            ring.append(centre + tilt @ Vector((r * math.cos(a), radius * .10 * math.sin(2 * a), r * .82 * math.sin(a))))
        shade = rng.uniform(.82, 1.12)
        coil = kit.tube("coil", "hair", ring, lambda t: radius * .22, 3, closed=True)
        yield paint(coil, [[shade] * 3 for _ in coil.data.vertices])

    for side in (-1, 1):  # Loose strands in front of the ears.
        for k in range(wisps):
            a, y = side * math.radians(70 + 5 * k), .018 - .004 * k
            points = [scalp(a + side * .10 * f, y - (.052 + .008 * k) * f, .0022 + .0050 * math.sin(math.pi * f)) for f in (0, .25, .5, .75, 1)]
            strand = kit.tube("wisp", "hair", points, lambda t: .0021 * (1 - .75 * t), 3)
            yield paint(strand, [[.95] * 3 for _ in strand.data.vertices])


def tram_cap():
    """An invented tram driver's cap: navy crown, yellow piping, dark peak."""
    navy, band, gold, peak = (.020, .034, .066), (.011, .017, .032), (.78, .50, .06), (.010, .011, .014)
    tilt = Matrix.Rotation(-.10, 3, "X")
    seat = Vector((0, .066, .006))
    place = lambda p: tilt @ Vector(p) + seat
    # (radius across, radius along, height, forward shift, colour)
    rows = [
        (.0800, .0960, .000, 0, band), (.0812, .0972, .004, 0, band), (.0815, .0975, .024, 0, band),
        (.0828, .0990, .0255, 0, gold), (.0828, .0990, .0295, 0, gold), (.0818, .0980, .031, 0, navy),
        (.0880, .1040, .042, -.002, navy), (.0960, .1120, .055, -.005, navy), (.0975, .1130, .061, -.007, gold),
        (.0960, .1115, .0645, -.007, navy), (.0820, .0960, .069, -.008, navy), (.0500, .0600, .0705, -.008, navy), (.0002, .0002, .0700, -.008, navy),
    ]
    count = 32
    vertices, faces, colours = [], [], []
    for x, z, y, shift, colour in rows:
        for k in range(count):
            a = 2 * math.pi * k / count
            crown = 1 + .20 * smooth(-math.cos(a), .2, 1) * smooth(y, .035, .06)  # Stands up at the front.
            vertices.append(place((x * math.sin(a), y * crown, z * math.cos(a) + shift)))
            fold = 1 + .10 * math.sin(5 * a + 1) * smooth(y, .036, .05) * (1 - smooth(y, .055, .062))
            colours.append([c * fold for c in colour])
    for i in range(len(rows) - 1):
        for k in range(count):
            a, b = i * count + k, i * count + (k + 1) % count
            faces.append((a, b, b + count, a + count))
    shell = kit.make_object("cap", (vertices, faces), ["cap"])
    yield paint(kit.shade(shell, 40), colours)

    shades = []

    def brim(u, v):
        a = mix(-1.02, 1.02, v)
        out = mix(.985, 1 + .52 * math.cos(a * 1.25), u)
        shades.append(gold if u > .99 else peak)
        return place((.0815 * math.sin(a) * mix(1, 1.02, u), .004 - .030 * u ** 1.4 * math.cos(a), -.0975 * math.cos(a) * out))

    for up in (1, -1):  # The peak is seen from above and below.
        shades.clear()
        sheet = kit.grid("peak", "cap", 5, 16, brim, (0, up, 0))
        yield paint(sheet, list(shades))
    badge = kit.ellipsoid("badge", "cap", place((0, .018, -.100)), (.0115, .0095, .0035), 12, 6)
    yield paint(badge, [gold for _ in badge.data.vertices])


def carnation():
    """A red carnation behind the left ear, ruffled in four turns."""
    rng = random.Random(7)
    centre = Vector((-.0800, .036, .034))
    out = Vector((-.86, .28, -.42)).normalized()
    u = out.cross(Vector((0, 1, 0))).normalized()
    w = u.cross(out)
    for turn, (count, radius, rise) in enumerate(((11, .0270, .002), (9, .0215, .008), (7, .0145, .013), (4, .0070, .016))):
        for k in range(count):
            a = 2 * math.pi * (k + .5 * (turn % 2)) / count + rng.uniform(-.1, .1)
            shades = []

            def petal(p, q):
                spread = (q - .5) * 1.25 * 2 * math.pi / count
                r = radius * p
                ruffle = .0024 * p * math.sin(q * 9 + k) + .0040 * p ** 2
                shades.append([c * mix(.45, 1.05, p) for c in (.62, .020, .030)])
                return centre + (u * math.cos(a + spread) + w * math.sin(a + spread)) * r + out * (rise + ruffle)

            for face in (1, -1):
                shades.clear()
                yield paint(kit.grid("petal", "flower", 2, 3, petal, out * face), list(shades))
    for k in range(2):
        a = 2.3 + 1.1 * k
        leaf = [centre + (u * math.cos(a) + w * math.sin(a)) * r + out * -.002 for r in (.008, .024, .040)]
        blade = kit.tube("leaf", "flower", leaf, lambda t: .0042 * (1 - .8 * t), 4)
        yield paint(blade, [(.045, .115, .040) for _ in blade.data.vertices])


def renamed(name, objects):
    """Prefix each part key, so one file can hold several people."""
    for obj in objects:
        for slot, mat in enumerate(obj.data.materials):
            obj.data.materials[slot] = kit.material(f"{name}-{mat.name}")
        yield obj


CAST = {
    "amelia": (AMELIA, lambda: [*updo(11, 24, (-.040, .027, .104), .75, 2), *tram_cap()]),
    "ines": (INES, lambda: [*updo(5, 14, (-.030, .036, .112), 1.15, 3), *carnation()]),
}


def person(who):
    features, dressing = CAST[who]
    become(features)
    return list(renamed(who, [head(47, 44), *ears(), *eyes(), *dressing(), *brows()]))


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    kit.reset()
    # The eyelids belong to the head; the eyeballs are the courier's.
    parts = [o for who in CAST for o in person(who) if not o.data.materials[0].name.endswith("-eye")]
    kit.export(out, parts, colours=True)
    for who in CAST if shot != "-" else ():
        kit.reset()
        group = person(who)
        stage(who, group)
        tints = {f"{who}-{key}": value for key, value in TINTS.items()}
        kit.preview(f"{shot}-{who}", group, [(-.22, .33, -.60), (.42, .36, .40)], (.0, .31, 0), (480, 480), 62, tints)
