import { describe, expect, it } from "vitest";
import type { ColourVision } from "../game/accessibility";
import { MAP_THEMES } from "./map-painter";
import { VISION_PALETTES, simulateVision, themeForVision, visionDeltaE } from "./colour-vision";

/** CIE76 ΔE of 20 is a clear difference at a glance on small HUD marks. */
const DISTINCT = 20;
const RADAR_BACKGROUND = "#0b1715";
const modes = Object.keys(VISION_PALETTES) as Exclude<ColourVision, "standard">[];
const pairs = <T>(items: readonly T[]) =>
  items.flatMap((a, i) => items.slice(i + 1).map((b) => [a, b] as const));

describe("colour-vision palettes", () => {
  it("simulates full-severity deficiencies (Machado 2009)", () => {
    // Pure red and green collapse toward the same hue for protanopes.
    expect(visionDeltaE("#ff0000", "#00ff00", "standard")).toBeGreaterThan(80);
    expect(visionDeltaE("#d55e00", "#009e73", "deuteranopia")).toBeLessThan(
      visionDeltaE("#d55e00", "#009e73", "standard"),
    );
    expect(simulateVision("#ffffff", "tritanopia").every((c) => c > 0.99)).toBe(true);
  });

  it("the standard radar fails a protanope, which is why the palettes exist", () => {
    expect(visionDeltaE("#5aa8ff", "#c7a0ff", "protanopia")).toBeLessThan(DISTINCT);
  });

  for (const mode of modes) {
    it(`${mode}: radar blips stay distinct from each other and the radar`, () => {
      const blips = Object.values(VISION_PALETTES[mode].blips);
      for (const [a, b] of pairs(blips)) {
        expect(visionDeltaE(a, b, mode), `${a} vs ${b}`).toBeGreaterThanOrEqual(DISTINCT);
        expect(visionDeltaE(a, b, "standard"), `${a} vs ${b}`).toBeGreaterThanOrEqual(DISTINCT);
      }
      for (const colour of blips)
        expect(visionDeltaE(colour, RADAR_BACKGROUND, mode)).toBeGreaterThanOrEqual(35);
    });

    it(`${mode}: the GPS route stands out from every road and map marker`, () => {
      for (const theme of Object.values(MAP_THEMES)) {
        const t = themeForVision(theme, mode);
        for (const road of [...Object.values(theme.fill), theme.background])
          expect(visionDeltaE(t.route, road, mode), `${theme.name} ${road}`).toBeGreaterThanOrEqual(
            DISTINCT,
          );
        for (const [a, b] of pairs([t.route, t.routeStart, t.routeEnd, t.player]))
          expect(visionDeltaE(a, b, mode), `${theme.name} ${a} vs ${b}`).toBeGreaterThanOrEqual(
            DISTINCT,
          );
      }
    });

    it(`${mode}: the wanted indicator stands out on the dark HUD`, () => {
      expect(visionDeltaE(VISION_PALETTES[mode].wanted, RADAR_BACKGROUND, mode)).toBeGreaterThan(
        40,
      );
    });
  }

  it("leaves the standard theme untouched", () => {
    expect(themeForVision(MAP_THEMES.light, "standard")).toBe(MAP_THEMES.light);
  });
});
