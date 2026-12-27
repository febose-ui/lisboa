import { it, expect } from "vitest";
import { skyIrradiance, skyChanged } from "./sky-irradiance";

it("rebuilds at half a degree relative to the last baked sun, independent of magnitude", () => {
  const direction = (degrees: number) => [
    Math.cos((degrees * Math.PI) / 180),
    0,
    Math.sin((degrees * Math.PI) / 180),
  ];
  expect(skyChanged([2, 0, 0], direction(0.49))).toBe(false);
  expect(skyChanged([2, 0, 0], direction(0.51))).toBe(true);
});
it("moves energy into the sky in overcast weather and limits the ambient floor to night", () => {
  const clear = skyIrradiance(1, 0, 0, 0, 3.2, 0.5);
  const cloudy = skyIrradiance(1, 1, 0, 0, 0.2, 0.5);
  expect(cloudy.sky).toBeGreaterThan(clear.sky);
  expect(cloudy.bounce).toBeLessThan(clear.bounce);
  expect(clear.floor).toBe(0);
  expect(skyIrradiance(0, 0, 0, 1, 0, 0.5).floor).toBeGreaterThan(0);
  expect(skyIrradiance(1, 0, 0, 0, 3.2, 0.1).bounce).toBeLessThan(clear.bounce);
});

it("keeps up-facing diffuse sky independent of the ground bounce", () => {
  const dark = skyIrradiance(1, 0, 0, 0, 3.2, 0.12);
  const chalk = skyIrradiance(1, 0, 0, 0, 3.2, 0.58);
  expect(dark.diffuse).toBe(chalk.diffuse);
  expect(dark.diffuse).toBeGreaterThan(skyIrradiance(0, 0, 0, 1, 0, 0.12).diffuse);
});
