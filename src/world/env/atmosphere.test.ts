import { expect, it } from "vitest";
import { ShaderChunk, ShaderLib } from "three";
import { applyCityAir, opticalDepth, sunTransmittance } from "./atmosphere";
it("integrates haze symmetrically and keeps elevated sightlines clearer", () => {
  expect(opticalDepth(400, 0, 85, 0.002)).toBeCloseTo(opticalDepth(400, 85, 0, 0.002), 8);
  expect(opticalDepth(400, 0, 0, 0.002)).toBeCloseTo(0.96);
  expect(opticalDepth(400, 90, 90, 0.002)).toBeLessThan(opticalDepth(400, 0, 85, 0.002));
  expect(opticalDepth(0, 0, 0, 1)).toBe(0);
  expect(opticalDepth(400, 0, 0.00001, 0.002)).toBeCloseTo(0.96);
});
it("attenuates the blue band at grazing angles and applies aerosol extinction", () => {
  expect(sunTransmittance(90, 0)[0]).toBeCloseTo(0.9213, 3);
  expect(sunTransmittance(0, 0)[0]).toBeCloseTo(0.1287, 3);
  expect(sunTransmittance(-6, 0)[2]).toBeCloseTo(0.00114, 4);
  expect(sunTransmittance(10, 1)[1]).toBeLessThan(sunTransmittance(10, 0)[1]!);
});

it("reconstructs the path on every supported material without a new varying", () => {
  for (const library of [
    ShaderLib.lambert,
    ShaderLib.standard,
    ShaderLib.phong,
    ShaderLib.physical,
  ]) {
    const expanded = library.fragmentShader.replace(
      /#include <(\w+)>/g,
      (_, name: keyof typeof ShaderChunk) => ShaderChunk[name],
    );
    expect(expanded).toContain("varying vec3 vViewPosition;");
    expect(applyCityAir(library.fragmentShader)).toContain("lisboaAir(gl_FragColor.rgb");
  }
});
