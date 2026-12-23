"""Low-polygon saloon and hatchback shells for traffic, taxis and police.

They share the private hatchback's cage one subdivision coarser. The game
scales them to each chassis and adds wheels and occupants, which together must
stay under 5,000 triangles. Writes traffic-hatchback.json and
traffic-saloon.json."""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

import coachwork
import hatchback
import kit
from coachwork import ARCH, AXLES, WHEEL_Y
from kit import mix

SALOON = coachwork.Plan(
    [
        *hatchback.STATIONS[:5],
        [(.745, .19, .18), (.804, .28, .18), (.822, .45, .18), (.831, .66, .18), (.816, .835, .18), (.766, .92, .18), (.602, 1.405, .24), (.335, 1.458, .23), (0, 1.473, .22)],
        [(.742, .19, .70), (.802, .28, .70), (.826, .45, .70), (.835, .66, .70), (.818, .845, .70), (.757, .940, .90), (.572, 1.345, .76), (.32, 1.405, .80), (0, 1.42, .82)],
        [(.735, .19, 1.18), (.798, .28, 1.18), (.828, .45, 1.18), (.838, .66, 1.18), (.815, .845, 1.18), (.745, .945, 1.27), (.60, .966, 1.27), (.31, .982, 1.31), (0, .987, 1.325)],
        [(.70, .21, 1.56), (.752, .30, 1.585), (.775, .46, 1.60), (.778, .64, 1.60), (.755, .81, 1.60), (.695, .905, 1.61), (.52, .925, 1.69), (.27, .938, 1.73), (0, .943, 1.745)],
    ],
    hatchback.NOSE,
    [1.79, 1.885, 1.895, 1.865, 1.835],
    side={"front": (3, 4), "rear": (5, 5)},
    rear_screen=6,
    roof=(4, 5),
)


def build(plan, saloon):
    whole = coachwork.shell(plan, levels=1, segments=20)
    # Nothing sees the subdivided floor. One panel is enough to close the shadow,
    # which is cast by faces turned away from the sun.
    bm = bmesh.new()
    bm.from_mesh(whole.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -.95 and f.calc_center_median().y < .25], context="FACES")
    bm.to_mesh(whole.data)
    bm.free()
    kit.shade(whole, 32)
    # Rays land on an uncut twin, so arch trim cannot fall through the opening.
    skin = coachwork.shell(plan, levels=1, arches=False)
    flank, round_plan, down = coachwork.projectors(kit.bvh(skin))
    bpy.data.objects.remove(skin)
    parts = [whole]
    outline = [(-.70, -1.56), (-.46, -1.83), (.46, -1.83), (.70, -1.56), (.70, 1.56), (.46, 1.82), (-.46, 1.82), (-.70, 1.56)]
    parts.append(kit.make_object("floor", ([(x, .20, z) for x, z in outline], [tuple(range(8))]), ["trim"]))
    assert parts[-1].data.polygons[0].normal.y < 0, "The floor must face the road"

    def patch(key, t0, t1, bottom, top, centre, lift, columns=4):
        middle = math.radians((t0 + t1) / 2)
        parts.append(kit.grid("patch", key, 1, columns, lambda u, v: round_plan(
            math.radians(mix(t0, t1, v)), mix(bottom(v), top(v), u), centre, lift),
            (math.sin(middle), 0, math.copysign(math.cos(middle), centre))))

    def ribbon(points, side, key="trim", width=.011, lift=.008):
        """A flat strip along (y, z) points on the flank."""
        points = kit.spline(points, 3)

        def at(u, v):
            i = min(len(points) - 2, int(v * (len(points) - 1)))
            f = v * (len(points) - 1) - i
            (y0, z0), (y1, z1) = points[i], points[i + 1]
            length = math.hypot(y1 - y0, z1 - z0)
            across = (u - .5) * width
            return flank(mix(y0, y1, f) - (z1 - z0) / length * across, mix(z0, z1, f) + (y1 - y0) / length * across, side, lift)
        parts.append(kit.grid("ribbon", key, 1, len(points) - 1, at, (side, 0, 0)))

    flat = lambda y: (lambda v: y)
    for side in (-1, 1):
        for axle in AXLES:
            def lip(u, v, axle=axle, side=side):
                a = math.radians(mix(-14, 194, v))
                r = ARCH + .002 + .026 * u
                return flank(max(.215, WHEEL_Y + r * math.sin(a)), axle + r * math.cos(a), side, .012)
            parts.append(kit.grid("lip", "trim", 1, 12, lip, (side, 0, 0)))
        ribbon([(.27, -.72), (.55, -.775), (.86, -.72)], side)
        ribbon([(.27, .21), (.60, .225), (.905, .20)], side)
        ribbon([(.27, .72), (.50, .75), (.70, .90), (.90, .97)] if not saloon else [(.27, .72), (.50, .75), (.70, .88), (.90, .89)], side)
        for z in (.06, .59):
            grip = flank(.79, z, side, .008)
            parts.append(kit.rounded_box("handle", "chrome" if saloon else "trim", grip, (.022, .026, .125), 0))
        if saloon:
            ribbon([(.70, -.76), (.71, -.2), (.71, .4), (.70, .86)], side, "chrome", .020, .010)
        parts.append(kit.rounded_box("mirror", "body", (side * .895, 1.0, -.60), (.19, .115, .095), .022, 1))
        parts.append(kit.rounded_box("stalk", "trim", (side * .79, .945, -.60), (.10, .04, .05), 0))
        # Lamps wrap the corners like the private car's.
        a, b = side * 20.5, side * 49
        patch("trim", a, b, flat(.572), lambda v: .652 + .042 * v, -.9, .011)
        patch("headlight", mix(a, b, .08), mix(a, b, .74), flat(.586), lambda v: .640 + .032 * v, -.9, .017, 3)
        patch("accent", mix(a, b, .78), mix(a, b, .94), flat(.592), flat(.672), -.9, .017, 1)
        low, high = (.70, .815) if saloon else (.725, .85)
        a, b = side * (21 if saloon else 25), side * 49
        patch("trim", a, b, flat(low - .01), flat(high + .01), .9, .011)
        patch("taillight", mix(a, b, .05), mix(a, b, .95), flat(mix(low, high, .38)), flat(high), .9, .017, 3)
        patch("chrome", mix(a, b, .06), mix(a, b, .40), flat(low), flat(mix(low, high, .30)), .9, .017, 1)
        patch("accent", mix(a, b, .46), mix(a, b, .94), flat(low), flat(mix(low, high, .30)), .9, .017, 1)
    patch("trim", -19, 19, flat(.582), flat(.668), -.9, .011, 5)
    for y in (.604, .634):
        patch("chrome", -18, 18, flat(y), flat(y + .010), -.9, .017, 5)
    patch("trim", -26, 26, flat(.30), flat(.415), -.9, .011, 6)
    patch("chrome", -17, 17, flat(low - .04), flat(low - .025), .9, .012, 4)
    for end, y in ((-1, .487), (1, .585)):
        z = round_plan(0, y, end * .9, 0).z + end * .010
        parts.append(kit.rounded_box("plate", "accent", (0, y, z), (.48, .10, .016), 0))
        parts.append(kit.grid("marks", "trim", 1, 1, lambda u, v: Vector((.17 * (2 * v - 1), y + .022 * (2 * u - 1), z + end * .0095)), (0, 0, end)))
    if saloon:
        parts.append(kit.grid("stop", "taillight", 1, 2, lambda u, v: down((2 * v - 1) * .15, 1.29 - .03 * u, .006) + Vector((0, .024 * u, 0)), (0, .4, 1)))
    else:
        edge = lambda v: down((2 * v - 1) * .53, 1.185, 0)
        parts.append(kit.grid("spoiler", "roof", 1, 6, lambda u, v: edge(v) + Vector((0, .008, .10 * u - .02)), (0, 1, 0)))
        parts.append(kit.grid("spoiler", "trim", 1, 6, lambda u, v: edge(v) + Vector((0, .008 - .028 * u, .08)), (0, 0, 1)))
        parts.append(kit.grid("stop", "taillight", 1, 2, lambda u, v: down((2 * v - 1) * .16, 1.185, 0) + Vector((0, .003 - .016 * u, .083)), (0, 0, 1)))
    return parts


if __name__ == "__main__":
    out, shot = sys.argv[sys.argv.index("--") + 1:][:2]
    for name, plan in (("hatchback", hatchback.PLAN), ("saloon", SALOON)):
        kit.reset()
        objects = build(plan, name == "saloon")
        kit.export(out.replace("traffic.json", f"traffic-{name}.json"), objects)
        if shot != "-":
            kit.preview(f"{shot}-{name}", objects, [(3.4, 1.5, 4.3), (-3.6, 1.35, -4.2)], (0, .68, 0))
