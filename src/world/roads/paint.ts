import type { MeshStandardMaterial, Texture } from "three";
import { SURFACE_RELIEF_GLSL } from "../terrain/material";

const ROAD_SURFACE = /* glsl */ `
  vec2 ground = vRoadWorld.xz;
  vec2 aggregate = texture2D(roadDetail, ground * 1.65).rb;
  float bands = texture2D(roadDetail, ground * 0.19).r;
  float roadRelief = (aggregate.y - 0.5) * 0.0012;
  vec2 settUV = mat2(0.956, 0.293, -0.293, 0.956) * ground * 0.40;
  vec2 settDx = dFdx(settUV);
  vec2 settDy = dFdy(settUV);
  float sett = 0.40;
  if (vRoadPaint.z > 0.5) {
    sett = textureGrad(roadDetail, settUV, settDx, settDy).a;
    float joint = smoothstep(0.09, 0.35, sett);
    vec3 stone = diffuseColor.rgb * (0.78 + 0.69 * sett);
    diffuseColor.rgb = mix(stone * vec3(0.53, 0.51, 0.48), stone, joint);
    roadRelief += (sett - 0.4) * 0.0105;
  }
  diffuseColor.rgb *= (0.86 + 0.28 * bands) * (0.87 + 0.26 * aggregate.y);
`;

/** Put lane paint on the same triangles as the road so it follows grades and curves. */
export function applyRoadPaint(material: MeshStandardMaterial, detail?: Texture) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec3 roadPaint;
        varying vec3 vRoadPaint;
        varying vec2 vRoadSurfaceUV;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vRoadPaint = roadPaint;
        vRoadSurfaceUV = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vRoadPaint;
        varying vec2 vRoadSurfaceUV;`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        float metres = vRoadSurfaceUV.y * 8.0;
        float across = vRoadSurfaceUV.x * vRoadPaint.x;
        float pixelWidth = max(0.006, fwidth(across));
        float pixelLength = max(0.01, fwidth(metres));
        if (vRoadPaint.x > 0.0) {
          float edge = min(across, vRoadPaint.x - across);
          float edgePaint = step(4.5, vRoadPaint.x)
            * (1.0 - smoothstep(0.05, 0.06 + pixelWidth, abs(edge - 0.35)));
          float laneWidth = vRoadPaint.x / max(1.0, vRoadPaint.y);
          float distanceToLane = abs(fract(across / laneWidth + 0.5) - 0.5) * laneWidth;
          float distanceToDash = abs(fract((metres + 2.25) / 7.5) - 0.5) * 7.5;
          float divider = step(1.5, vRoadPaint.y) * step(0.50, edge)
            * (1.0 - smoothstep(0.05, 0.06 + pixelWidth, distanceToLane))
            * (1.0 - smoothstep(1.47, 1.5 + pixelLength, distanceToDash));
          float coverage = min(1.0, 0.12 / pixelWidth);
          float wear = 0.90 + 0.10 * sin(metres * 7.9 + across * 12.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.69, 0.68, 0.62),
            max(edgePaint, divider) * coverage * wear);
        }
      `,
      );
    if (detail) {
      shader.uniforms.roadDetail = { value: detail };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vRoadWorld;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\nvarying vec3 vRoadWorld;\nuniform sampler2D roadDetail;\n${SURFACE_RELIEF_GLSL}`,
        )
        .replace("#include <color_fragment>", `#include <color_fragment>\n${ROAD_SURFACE}`)
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.95 - aggregate.y * 0.15, mix(0.87, 0.65, smoothstep(0.2, 0.72, sett)), vRoadPaint.z);",
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\nnormal = surfaceRelief(normal, -vViewPosition, roadRelief);",
        );
    }
  };
  material.customProgramCacheKey = () => (detail ? "lisbon-road-material-v2" : "road-markings-v2");
}
