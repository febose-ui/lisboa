import type { MeshStandardMaterial, Texture } from "three";
import { SURFACE_RELIEF_GLSL } from "../terrain/material";

const ROAD_SURFACE = /* glsl */ `
  vec2 ground = vRoadWorld.xz;
  vec2 aggregate = texture2D(roadDetail, ground * 1.65).rb;
  float bands = texture2D(roadDetail, ground * 0.19).r;
  // Rotated low-frequency wear field, decorrelated from the banding noise:
  // resurfacing patches, oxidation bands and crack ridges live here.
  vec2 roadWearXZ = mat2(0.799, -0.601, 0.601, 0.799) * ground * 0.043 + vec2(0.31, 0.73);
  vec3 roadWear = texture2D(roadDetail, roadWearXZ).rgb;
  float roadPixel = max(length(fwidth(ground)), 1e-5);
  float roadRelief = (aggregate.y - 0.5) * 0.0012;
  vec2 settUV = mat2(0.956, 0.293, -0.293, 0.956) * ground * 0.40;
  vec2 settDx = dFdx(settUV);
  vec2 settDy = dFdy(settUV);
  float sett = 0.40;
  float roadGrainHi = smoothstep(0.52, 0.9, aggregate.y);
  float wheelPolish = 0.0;
  float roadReseal = 0.0;
  float roadCrack = 0.0;
  float roadBasalt = 0.0;
  if (vRoadPaint.z > 0.5) {
    sett = textureGrad(roadDetail, settUV, settDx, settDy).a;
    float settsPerPixel = (abs(settDx.x) + abs(settDx.y) + abs(settDy.x) + abs(settDy.y)) * 24.0;
    float closeUp = 1.0 - smoothstep(0.3, 1.2, settsPerPixel);
    float joint = 1.0 - smoothstep(0.11, 0.34, sett);
    float stoneTop = smoothstep(0.30, 0.72, sett);
    vec3 stone = diffuseColor.rgb * (0.58 + 0.55 * stoneTop + 0.11 * aggregate.y);
    // Hard basalt setts stand proud of the worn limestone and read dark blue-grey.
    roadBasalt = smoothstep(0.78, 0.88, sett) * mix(0.35, 1.0, closeUp);
    vec3 basaltTone = diffuseColor.rgb * vec3(0.30, 0.31, 0.34) * (0.8 + 0.4 * aggregate.y);
    stone = mix(stone, basaltTone, roadBasalt * (1.0 - joint));
    // Sand-filled joints stay dark, warm and grainy, softening with distance.
    vec3 jointTone = diffuseColor.rgb * vec3(0.42, 0.385, 0.34) * (0.8 + 0.35 * aggregate.y);
    stone = mix(stone, jointTone, joint * mix(0.5, 0.88, closeUp));
    // Large smooth weathering stains at low amplitude.
    float stain = smoothstep(0.55, 0.9, roadWear.r) * 0.5 + smoothstep(0.6, 0.92, bands) * 0.5;
    stone *= mix(vec3(1.0), vec3(0.83, 0.80, 0.75), stain * 0.3);
    diffuseColor.rgb = stone;
    roadRelief += (sett - 0.4) * 0.0075;
  } else {
    // Asphalt is bitumen binder with aggregate stones showing through: fresh binder
    // sits near-black in the gaps, but weathered stone tops carry most of the surface,
    // so an aged carriageway reads mid-grey instead of black.
    float oxidation = smoothstep(0.30, 0.72, roadWear.g);
    vec3 binderTone = diffuseColor.rgb * (0.86 + 0.28 * bands) * (0.87 + 0.26 * aggregate.y);
    vec3 stoneTone = vec3(0.188, 0.179, 0.162) * (0.68 + 0.64 * aggregate.y) * (0.88 + 0.24 * bands);
    float exposure = clamp((0.55 + 0.38 * oxidation) * (0.60 + 0.40 * roadGrainHi), 0.0, 0.9);
    vec3 asphalt = mix(binderTone, stoneTone, exposure);
    // Resealed trench repairs sit darker and closer to the raw binder.
    roadReseal = smoothstep(0.68, 0.79, roadWear.r);
    asphalt = mix(asphalt, binderTone * 0.72, roadReseal * 0.62);
    // Fatigue cracks: thin ridged veins broken into segments by the banding noise,
    // fading out well before they turn subpixel.
    float crackRidge = 1.0 - abs(roadWear.r * 2.0 - 1.0);
    float crackProne = smoothstep(0.45, 0.62, roadWear.g) * (1.0 - smoothstep(0.66, 0.8, roadWear.g));
    float crackSegments = 0.35 + 0.65 * smoothstep(0.32, 0.68, bands);
    roadCrack = smoothstep(0.978, 0.996, crackRidge) * crackProne * crackSegments
      * (1.0 - smoothstep(0.035, 0.10, roadPixel));
    asphalt *= 1.0 - 0.36 * roadCrack;
    if (vRoadPaint.x > 0.5) {
      float roadMetres = vRoadSurfaceUV.y * 8.0;
      float roadAcross = vRoadSurfaceUV.x * vRoadPaint.x;
      float lanes = max(vRoadPaint.y, 1.0);
      float laneWidth = vRoadPaint.x / lanes;
      // Lane centres sit halfway between the marking boundaries the paint pass draws.
      float laneLocal = (fract(roadAcross / laneWidth) - 0.5) * laneWidth;
      float trackOffset = laneWidth * 0.27;
      // Tyre polish: two softened strips per lane, coming and going along the road.
      float wheelMask = (1.0 - smoothstep(0.3, 0.52, abs(abs(laneLocal) - trackOffset)))
        * (0.55 + 0.45 * smoothstep(0.3, 0.7, bands));
      asphalt = mix(asphalt, asphalt * vec3(0.8, 0.78, 0.74), wheelMask * 0.5);
      wheelPolish = wheelMask;
      // Oil and grime drip down the lane centre in patchy coverage.
      float centre = 1.0 - smoothstep(0.12, 0.42, abs(laneLocal));
      float oilMask = centre * smoothstep(0.55, 0.8, roadWear.b) * 0.55;
      asphalt = mix(asphalt, asphalt * 0.62, oilMask);
      // Sand and dust collect along the kerbside half metre.
      float edgeDist = min(roadAcross, vRoadPaint.x - roadAcross);
      float dustMask = (1.0 - smoothstep(0.05, 0.75, edgeDist)) * (1.0 - smoothstep(0.35, 0.6, bands));
      asphalt = mix(asphalt, vec3(0.23, 0.21, 0.175) * (0.8 + 0.4 * aggregate.y), dustMask * 0.45);
      // Utility cuts: rectangular patches aligned with the carriageway, some
      // darker fresh tar, some older and lighter than the surrounding surface.
      vec2 cellId = vec2(floor(roadAcross / 2.3), floor(roadMetres / 8.0));
      float cellRnd = fract(sin(dot(cellId, vec2(12.9898, 78.233))) * 43758.5453);
      vec2 cellUv = vec2(fract(roadAcross / 2.3), fract(roadMetres / 8.0));
      vec2 cellEdge = min(cellUv, 1.0 - cellUv);
      float patchRect = smoothstep(0.02, 0.08, cellEdge.x) * smoothstep(0.04, 0.12, cellEdge.y);
      float patchTone = fract(cellRnd * 7.31);
      vec3 patchColour = asphalt * mix(0.62, 1.22, step(0.5, patchTone));
      asphalt = mix(asphalt, patchColour, step(0.8, cellRnd) * patchRect * 0.55);
      roadRelief -= wheelPolish * 0.0004;
    }
    diffuseColor.rgb = asphalt;
    roadRelief += (roadGrainHi - 0.25) * 0.0009 - roadCrack * 0.0016;
  }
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
          /* glsl */ `#include <roughnessmap_fragment>
          float asphaltRoughness = clamp(
            0.92 - 0.13 * roadGrainHi - 0.22 * wheelPolish - 0.14 * roadReseal + 0.05 * roadCrack,
            0.32,
            1.0
          );
          float calcadaRoughness = clamp(
            mix(0.9, 0.6, smoothstep(0.2, 0.72, sett)) - 0.14 * roadBasalt,
            0.3,
            1.0
          );
          roughnessFactor = mix(asphaltRoughness, calcadaRoughness, vRoadPaint.z);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\nnormal = surfaceRelief(normal, -vViewPosition, roadRelief);",
        );
    }
  };
  material.customProgramCacheKey = () => (detail ? "lisbon-road-material-v3" : "road-markings-v2");
}
