import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  ShaderChunk,
  type Material,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import {
  createSoftwareSurfaceMaterial,
  installSoftwareShaderChunks,
  setSoftwareSurfaceLight,
  setSoftwareVerticalLight,
  softenSoftwareMaterials,
} from "./software-materials";
import { enableSoftwareVertexLighting } from "../world/env/software-lighting";

const shader = (vertex = "", fragment = "") =>
  ({
    uniforms: {},
    vertexShader: vertex,
    fragmentShader: fragment,
  }) as unknown as WebGLProgramParametersWithUniforms;

describe("software materials", () => {
  it("swaps PBR for diffuse Lambert and keeps its custom shader hook", () => {
    const source = new MeshPhysicalMaterial({
      color: "#332211",
      transmission: 0.5,
      opacity: 0.5,
      transparent: true,
    });
    let calls = 0;
    source.onBeforeCompile = (program) => {
      calls++;
      program.fragmentShader += "\n// paint";
    };
    const mesh = new Mesh(new BoxGeometry(), source);
    softenSoftwareMaterials(mesh);
    const fast = mesh.material as Material;
    expect(fast).toBeInstanceOf(MeshLambertMaterial);
    expect(fast.transparent).toBe(true);
    expect((fast as MeshLambertMaterial).opacity).toBeCloseTo(0.5 * (1 - 0.55 * 0.5), 5);
    const program = shader("#include <common>", "#include <common>");
    fast.onBeforeCompile(program, {} as WebGLRenderer);
    expect(calls).toBe(1);
    expect(program.fragmentShader).toContain("// paint");
    softenSoftwareMaterials(mesh);
    expect(mesh.material).toBe(fast);
  });

  it("draws the crowd with the cheaper diffuse shader and polynomial gait", () => {
    const source = new MeshLambertMaterial({ vertexColors: true });
    source.name = "pedestrians:batch";
    source.onBeforeCompile = (program) => {
      program.vertexShader = program.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfloat angle=1.; float c=cos(angle),s=sin(angle);",
      );
    };
    const mesh = new Mesh(new BufferGeometry(), source);
    softenSoftwareMaterials(mesh);
    const fast = mesh.material as unknown as MeshBasicMaterial;
    expect(fast).toBeInstanceOf(MeshBasicMaterial);
    expect(fast.name).toBe("pedestrians:batch-software");
    const program = shader("#include <begin_vertex>", "");
    fast.onBeforeCompile(program, {} as WebGLRenderer);
    expect(program.vertexShader).not.toContain("cos(angle)");
    expect(program.vertexShader).toContain("float a2=angle*angle");
  });

  it("updates flat surfaces from the current scene light", () => {
    setSoftwareSurfaceLight(new Color(0.5, 0.25, 0.125));
    setSoftwareVerticalLight(new Color(0.25, 0.5, 0.75));
    const road = createSoftwareSurfaceMaterial({}, new Color(1, 1, 1));
    const crowd = createSoftwareSurfaceMaterial({}, new Color(1, 1, 1), true);
    expect(road.color.r).toBeCloseTo(0.5);
    expect(crowd.color.g).toBeCloseTo(0.5);
    setSoftwareSurfaceLight(new Color(1, 1, 1));
    setSoftwareVerticalLight(new Color(1, 1, 1));
  });

  it("installs cheap software lighting, encoding and fog chunks", () => {
    installSoftwareShaderChunks();
    expect(ShaderChunk.lights_fragment_begin).toContain("USE_SOFTWARE_VERTEX_LIGHT");
    expect(ShaderChunk.colorspace_pars_fragment).toContain("sqrt( max( value.rgb");
    expect(ShaderChunk.fog_fragment).toContain("1.0 - 0.32 * fogDepth");
    expect(ShaderChunk.fog_fragment).not.toContain("exp(");
  });

  it("bakes ambient, hemisphere and sun light per vertex for large surfaces", () => {
    const material = new MeshLambertMaterial();
    enableSoftwareVertexLighting(material);
    expect(material.defines?.USE_SOFTWARE_VERTEX_LIGHT).toBe("");
    const program = shader("#include <common>\n#include <normal_vertex>", "#include <common>");
    material.onBeforeCompile(program, {} as WebGLRenderer);
    expect(program.vertexShader).toContain("#include <lights_pars_begin>");
    expect(program.vertexShader).toContain("vSoftwareLight = softwareLight");
    expect(program.fragmentShader).toContain("varying vec3 vSoftwareLight");
  });
});
