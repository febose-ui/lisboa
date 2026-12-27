import { describe, expect, it } from "vitest";
import { footSlide, stanceDrift, stanceFraction } from "./stance-metrics.mjs";

/** A walker at `speed` m/s along -Z with a 1 s cycle; `slip` m/s of skating in stance. */
function walk(seconds: number, slip = 0) {
  const rows: number[][] = [];
  const dt = 1 / 60;
  const feet = [
    { phase: 0, plantZ: 0, last: 1 },
    { phase: 0.5, plantZ: 0, last: 1 },
  ];
  for (let i = 0; i * dt <= seconds; i++) {
    const t = i * dt;
    const row = [i ? dt : 0];
    for (const foot of feet) {
      const cycle = (t + foot.phase) % 1;
      if (cycle < stanceFraction(0)) {
        if (cycle < foot.last) foot.plantZ = -1.4 * (t - cycle);
        foot.last = cycle;
        row.push(0.1, 0.08, foot.plantZ - slip * cycle);
      } else {
        // Swing from the lift-off point to the next contact, 1.4 m ahead.
        foot.last = cycle;
        const stance = stanceFraction(0);
        const u = (cycle - stance) / (1 - stance);
        const lift = foot.plantZ - slip * stance;
        const land = foot.plantZ - 1.4;
        row.push(
          0.1,
          0.08 + 0.12 * Math.sin(Math.PI * u) ** 2,
          lift + (land - lift) * u * u * (3 - 2 * u),
        );
      }
    }
    row.push(t % 1, 0, 1);
    rows.push(row);
  }
  return rows;
}

describe("stance drift", () => {
  it("reads a planted foot as zero drift", () => {
    const slide = footSlide(walk(10));
    expect(slide.left.stances).toBeGreaterThanOrEqual(8);
    expect(slide.left.driftCmMax).toBeLessThan(0.01);
    expect(slide.right.driftCmMax).toBeLessThan(0.01);
  });

  it("measures skating in centimetres", () => {
    const slide = footSlide(walk(10, 0.1)); // 0.1 m/s over a 0.54 s stance → 5.4 cm
    expect(slide.left.driftCmMax).toBeGreaterThan(5);
    expect(slide.left.driftCmMax).toBeLessThan(5.6);
  });

  it("ignores blends out of locomotion and short segments", () => {
    const rows = walk(2).map((row) => [...row.slice(0, 9), 0.5]);
    expect(stanceDrift(rows, "right")).toEqual([]);
    expect(stanceDrift(walk(2), "right", { minFrames: 400 })).toEqual([]);
  });
});
