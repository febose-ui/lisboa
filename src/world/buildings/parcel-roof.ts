import type { Vec2, Vec3 } from "../../contracts";
import { triangulateFootprint, type NormalizedFootprint } from "./footprint";
import type { PitchedRoofPlan, RoofFace } from "./roof";

interface Pitch {
  centre: Vec2;
  perpendicular: Vec2;
  halfAcross: number;
}

/** Cut the triangulated footprint at the ridge. A concave block can
 * cross the ridge more than twice, so clipping its bounding box (or
 * joining all intersections with a single fan) would span adjacent lanes. */
export function parcelRoof(
  footprint: NormalizedFootprint,
  rect: Pitch,
  top: number,
  rise: number,
): PitchedRoofPlan | undefined {
  if (footprint.holes.length || rect.halfAcross < 1 || rise <= 0) return;
  const eaveY = top - rise;
  const faces: RoofFace[] = [];
  const distance = (p: Vec2) =>
    (p.x - rect.centre.x) * rect.perpendicular.x + (p.z - rect.centre.z) * rect.perpendicular.z;
  const point = (p: Vec2): Vec3 => ({
    x: p.x,
    z: p.z,
    y: top - rise * Math.min(1, Math.abs(distance(p)) / rect.halfAcross),
  });
  function crossing(a: Vec2, b: Vec2): Vec3 {
    const f = distance(a) / (distance(a) - distance(b));
    return { x: a.x + f * (b.x - a.x), z: a.z + f * (b.z - a.z), y: top };
  }
  for (const face of triangulateFootprint(footprint.outer)) {
    const tri = [face.a, face.b, face.c];
    for (const sign of [-1, 1]) {
      const poly: Vec3[] = [];
      for (let i = 0; i < 3; i++) {
        const a = tri[i]!,
          b = tri[(i + 1) % 3]!;
        const u = sign * distance(a),
          v = sign * distance(b);
        if (u >= 0) poly.push(point(a));
        if (u * v < 0) poly.push(crossing(a, b));
      }
      for (let i = 2; i < poly.length; i++) {
        const a = poly[0]!,
          b = poly[i - 1]!,
          c = poly[i]!;
        if ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 1e-8)
          faces.push({ a, b, c, kind: "roof" });
      }
    }
  }
  if (!faces.length) return;
  // A vertical skirt closes the raked edge against the constant wall eave.
  function close(a: Vec3, b: Vec3) {
    const start = { x: a.x, y: eaveY, z: a.z },
      end = { x: b.x, y: eaveY, z: b.z };
    if (a.y - eaveY > 1e-6) faces.push({ a: start, b: a, c: b, kind: "gable" });
    if (b.y - eaveY > 1e-6) faces.push({ a: start, b, c: end, kind: "gable" });
  }
  const ring = footprint.outer;
  for (let i = 0; i < ring.length; i++) {
    const a = point(ring[i]!),
      b = point(ring[(i + 1) % ring.length]!);
    if (distance(a) * distance(b) < 0) {
      const mid = crossing(a, b);
      close(a, mid);
      close(mid, b);
    } else close(a, b);
  }
  return {
    shape: "gabled",
    shapeSource: "default",
    ridge: null,
    eaveY,
    ridgeY: top,
    roofHeight: rise,
    faces,
  };
}
