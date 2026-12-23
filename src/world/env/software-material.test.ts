import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
  createSoftwareLighting,
  createSoftwareLitMaterial,
  installSoftwareColorSpace,
  installSoftwareFog,
  installSoftwareToneMapping,
  syncSoftwareLighting,
} from "./software-material";

const originalToneMapping = THREE.ShaderChunk.tonemapping_pars_fragment;
const originalColorSpace = THREE.ShaderChunk.colorspace_pars_fragment;
const originalFog = THREE.ShaderChunk.fog_fragment;

afterEach(() => {
  THREE.ShaderChunk.tonemapping_pars_fragment = originalToneMapping;
  THREE.ShaderChunk.colorspace_pars_fragment = originalColorSpace;
  THREE.ShaderChunk.fog_fragment = originalFog;
});

describe("software lighting materials", () => {
  it("copies the scene lights into shared uniforms premultiplied by 1/pi", () => {
    const lighting = createSoftwareLighting();
    const sun = new THREE.DirectionalLight("#ffffff", 2);
    sun.position.set(0, 10, 0);
    sun.target.position.set(0, 0, 0);
    const hemisphere = new THREE.HemisphereLight("#ffffff", "#000000", 1);
    const ambient = new THREE.AmbientLight("#ffffff", 0.5);
    syncSoftwareLighting(lighting, { sun, hemisphere, ambient });
    expect(lighting.uSunDirection.value.toArray()).toEqual([0, 1, 0]);
    expect(lighting.uSunColor.value.r).toBeCloseTo(2 / Math.PI);
    expect(lighting.uSkyColor.value.r).toBeCloseTo(1 / Math.PI);
    expect(lighting.uGroundColor.value.r).toBeCloseTo(0);
    expect(lighting.uAmbientColor.value.r).toBeCloseTo(0.5 / Math.PI);
  });

  it("builds a vertex-lit material that shares lighting uniforms and keeps fog", () => {
    const lighting = createSoftwareLighting();
    const material = createSoftwareLitMaterial({
      name: "test-software",
      lighting,
      vertexColors: true,
      color: "#ff0000",
    });
    expect(material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(material.defines?.USE_VERTEX_COLOR).toBe("");
    expect(material.defines?.USE_SPLAT).toBeUndefined();
    expect(material.uniforms.uSunColor).toBe(lighting.uSunColor);
    expect(material.uniforms.uBaseColor?.value).toBeInstanceOf(THREE.Color);
    expect(material.fog).toBe(true);
    expect(material.vertexShader).toContain("attribute vec3 color");
    expect(material.vertexShader).toContain("uSunColor * max(dot(normal, uSunDirection), 0.0)");
    expect(material.fragmentShader).not.toContain("dot(");
    expect(material.fragmentShader).toContain("#include <fog_fragment>");
    expect(material.fragmentShader).toContain("#include <tonemapping_fragment>");
    expect(material.fragmentShader).toContain("#include <colorspace_fragment>");
    material.dispose();
  });

  it("installs a cheap ACES fit for CustomToneMapping once", () => {
    installSoftwareToneMapping();
    const patched = THREE.ShaderChunk.tonemapping_pars_fragment;
    expect(patched).toContain("2.51 * color + 0.03");
    expect(patched).not.toContain("vec3 CustomToneMapping( vec3 color ) { return color; }");
    installSoftwareToneMapping();
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toBe(patched);
  });

  it("installs a square-root sRGB transfer and a rational fog factor once", () => {
    installSoftwareColorSpace();
    const colorSpace = THREE.ShaderChunk.colorspace_pars_fragment;
    expect(colorSpace).toContain("sqrt( linear )");
    expect(colorSpace).not.toContain("pow( value.rgb, vec3( 0.41666 ) )");
    installSoftwareColorSpace();
    expect(THREE.ShaderChunk.colorspace_pars_fragment).toBe(colorSpace);

    installSoftwareFog();
    const fog = THREE.ShaderChunk.fog_fragment;
    expect(fog).toContain("fogY");
    expect(fog).not.toContain("exp( - fogDensity");
    expect(fog).toContain("gl_FragColor.rgb = mix(");
    installSoftwareFog();
    expect(THREE.ShaderChunk.fog_fragment).toBe(fog);
  });
});
