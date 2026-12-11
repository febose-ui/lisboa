import type { MeshStandardMaterial } from "three";

/** Put lane paint on the same triangles as the road so it follows grades and curves. */
export function applyRoadPaint(material: MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec2 roadPaint;
        varying vec2 vRoadPaint;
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
        varying vec2 vRoadPaint;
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
  };
}
