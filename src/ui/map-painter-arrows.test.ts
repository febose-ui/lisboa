import { describe, expect, it } from "vitest";
import { oneWayArrowPoints, type ScreenPoint } from "./map-painter";

/** Distance along the polyline to the closest point to `arrow`. */
function arcLengthAt(points: readonly ScreenPoint[], arrow: ScreenPoint): number {
  let best = Infinity;
  let bestAlong = 0;
  let travelled = 0;
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1]!;
    const end = points[index]!;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const segment = Math.hypot(dx, dy);
    if (segment > 0) {
      const t = Math.max(
        0,
        Math.min(1, ((arrow.x - start.x) * dx + (arrow.y - start.y) * dy) / (segment * segment)),
      );
      const d = Math.hypot(arrow.x - (start.x + dx * t), arrow.y - (start.y + dy * t));
      if (d < best) {
        best = d;
        bestAlong = travelled + segment * t;
      }
    }
    travelled += segment;
  }
  return bestAlong;
}

function straight(length: number, step = length): ScreenPoint[] {
  const points: ScreenPoint[] = [{ x: 0, y: 0 }];
  for (let x = step; x < length; x += step) points.push({ x, y: 0 });
  points.push({ x: length, y: 0 });
  return points;
}

describe("one-way arrows on the road map", () => {
  it("places the first arrow half a spacing in and repeats every 58 px", () => {
    const points = straight(200);
    const arrows = oneWayArrowPoints(points);
    expect(arrows.map((arrow) => Math.round(arrow.x))).toEqual([29, 87, 145]);
    for (const arrow of arrows) expect(arrow.angle).toBeCloseTo(0);
  });

  it("keeps the spacing even when a straight road is split into uneven segments", () => {
    // The old phase carry reset to `spacing - carried` at each vertex and put
    // the second arrow at 58 px here: a 29 px gap after the first arrow, then
    // 58 px gaps. Arc-length positions must stay 58 px apart from the start.
    const points: ScreenPoint[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 60, y: 0 },
      { x: 120, y: 0 },
      { x: 200, y: 0 },
    ];
    const arrows = oneWayArrowPoints(points);
    expect(arrows.map((arrow) => Math.round(arcLengthAt(points, arrow)))).toEqual([29, 87, 145]);
    for (let index = 1; index < arrows.length; index += 1) {
      const gap = arcLengthAt(points, arrows[index]!) - arcLengthAt(points, arrows[index - 1]!);
      expect(gap).toBeCloseTo(58, 3);
    }
  });

  it("spaces arrows evenly across a bend and along a 1 px-segment road", () => {
    const corner: ScreenPoint[] = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 100 },
    ];
    const bent = oneWayArrowPoints(corner);
    expect(bent).toHaveLength(2);
    expect(arcLengthAt(corner, bent[0]!)).toBeCloseTo(29, 3);
    expect(arcLengthAt(corner, bent[1]!)).toBeCloseTo(87, 3);
    expect(bent[1]!.angle).toBeCloseTo(Math.PI / 2, 5);

    const fine = straight(174, 1);
    const arrows = oneWayArrowPoints(fine);
    expect(arrows.map((arrow) => Math.round(arrow.x))).toEqual([29, 87, 145]);
  });

  it("reverses the arrow angle for reversed one-way streets and caps the count", () => {
    const arrows = oneWayArrowPoints(straight(1000), { reverse: true });
    expect(arrows).toHaveLength(8);
    for (const arrow of arrows) expect(Math.abs(arrow.angle)).toBeCloseTo(Math.PI, 5);
  });

  it("draws nothing on a road shorter than half a spacing or with bad options", () => {
    expect(oneWayArrowPoints(straight(20))).toEqual([]);
    expect(
      oneWayArrowPoints([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
    ).toEqual(oneWayArrowPoints(straight(100)));
    expect(oneWayArrowPoints(straight(100), { spacing: 0 })).toEqual([]);
    expect(oneWayArrowPoints(straight(100), { limit: 0 })).toEqual([]);
    expect(oneWayArrowPoints([{ x: 0, y: 0 }])).toEqual([]);
  });
});
