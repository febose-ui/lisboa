import { expect, it } from "vitest";
import { validateFootprint, pointInRing } from "./footprint";
import { planPitchedRoof, roofPlanArea } from "./roof";
import { resolveBuildingHeight } from "./height";

function parcel(tags: Record<string, string> = {}, reverse = false) {
  const outer = [
    { x: 0, z: 0 },
    { x: 18, z: 0 },
    { x: 18, z: 10 },
    { x: 12, z: 10 },
    { x: 12, z: 3 },
    { x: 8, z: 3 },
    { x: 8, z: 10 },
    { x: 0, z: 10 },
  ];
  const footprint = { outer: reverse ? outer.reverse() : outer, holes: [] };
  const check = validateFootprint(footprint);
  if (!check.ok) throw Error(check.reason);
  const resolved = resolveBuildingHeight({ footprint, tags: { height: "14", ...tags } });
  return planPitchedRoof(footprint, check.footprint, tags, resolved, true);
}
it.each([true, false])(
  "clips a split ridge to the recessed parcel without spanning a lane (%s)",
  (reverse) => {
    const roof = parcel({}, reverse)!;
    expect(roof.ridgeY).toBe(14);
    expect(roofPlanArea(roof)).toBeCloseTo(152);
    expect(roof.faces.some((f) => f.kind === "gable")).toBe(true);
    for (const { a, b, c, kind } of roof.faces) {
      for (const p of [a, b, c]) {
        expect(p.y).toBeLessThanOrEqual(14);
        expect(p.y).toBeGreaterThanOrEqual(roof.eaveY);
      }
      if (kind === "roof") {
        expect((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)).toBeGreaterThan(0);
        expect(
          pointInRing({ x: (a.x + b.x + c.x) / 3, z: (a.z + b.z + c.z) / 3 }, [
            { x: 8, z: 3 },
            { x: 12, z: 3 },
            { x: 12, z: 10 },
            { x: 8, z: 10 },
          ]),
        ).toBe(false);
      }
    }
  },
);
it("respects mapped roof profiles, commercial buildings and low structures", () => {
  const cases: Record<string, string>[] = [
    { "roof:shape": "flat" },
    { "roof:shape": "dome" },
    { height: "4" },
    { building: "warehouse" },
    { min_height: "3" },
  ];
  for (const tags of cases) expect(parcel(tags)).toBeUndefined();
});
