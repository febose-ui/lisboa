import { Color, ShaderLib, type MeshStandardMaterial } from "three";
import { expect, it } from "vitest";
import { bridgeAlignment } from "./bridge";
import { createKitMaterials, MeshKit } from "./kit";

it("lights the final instance normal and separates painted metal from stone in the shader cache", () => {
  const kit = createKitMaterials();
  const shader = (material: MeshStandardMaterial) => {
    const source = { ...ShaderLib.standard } as unknown as Parameters<
      MeshStandardMaterial["onBeforeCompile"]
    >[0];
    material.onBeforeCompile(source, undefined as never);
    return source;
  };
  const paint = shader(kit.paintwork);
  const stone = shader(kit.floodlit);
  expect(paint.vertexShader).toMatch(
    /#include <defaultnormal_vertex>\s+vFloodNormal = transformNormalByInverseViewMatrix\(transformedNormal, viewMatrix\)/,
  );
  expect(paint.fragmentShader).toContain("mix(vColor.rgb, sqrt(");
  expect(stone.fragmentShader).toContain("floodBearing * vColor.rgb;");
  expect(kit.paintwork.customProgramCacheKey()).not.toBe(kit.floodlit.customProgramCacheKey());
  for (const mat of Object.values(kit)) mat.dispose();
});

it("retains the incoming tangent at every bridge station, including both end stops", () => {
  const { stations, points, frame, length } = bridgeAlignment();
  expect(frame(-1)).toEqual(frame(0));
  expect(frame(length + 20)).toEqual(frame(length));
  for (let i = 1; i < stations.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const f = frame(stations[i]!);
    expect(f.position.x).toBeCloseTo(b.x, 8);
    expect(f.position.z).toBeCloseTo(b.z, 8);
    const run = Math.hypot(b.x - a.x, b.z - a.z);
    expect(f.tangent.x).toBeCloseTo((b.x - a.x) / run, 8);
    expect(f.tangent.z).toBeCloseTo((b.z - a.z) / run, 8);
  }
});

it("keeps compact independent attributes through buffer growth and mutable tints", () => {
  const kit = new MeshKit();
  const tint = new Color("#00ff00");
  kit.box(0, 0, 0, 1, 1, 1, 0, tint);
  const first = kit.build();
  tint.set("#ff0000");
  for (let i = 0; i < 100; i++) kit.box(i + 2, 0, 0, 1, 1, 1, 0, i === 0 ? tint : "#0000ff");
  const city = kit.build();
  for (const attribute of Object.values(city.attributes)) {
    expect(attribute.count).toBe(101 * 36);
    expect(attribute.array.byteLength).toBe(attribute.count * 12);
  }
  expect(city.getAttribute("color").getY(0)).toBe(1);
  expect(city.getAttribute("color").getX(36)).toBe(1);
  expect(city.getAttribute("color").getZ(3600)).toBe(1);
  city.getAttribute("color").setY(0, 0);
  expect(first.getAttribute("color").getY(0)).toBe(1);
  first.dispose();
  city.dispose();
});
