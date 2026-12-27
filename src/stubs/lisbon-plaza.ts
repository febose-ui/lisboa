import type { MeshStandardMaterial } from "three";
import { pointInFootprint } from "../world/terrain/splat";
import type { GeoArea, WorldChunk } from "../contracts";

export async function loadPracaPaving(manifestUrl: URL): Promise<GeoArea | undefined> {
  try {
    const response = await fetch(new URL("praca-paving.json", manifestUrl));
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      return;
    }

    const area = (await response.json()) as Partial<GeoArea> | null;
    const outer = area?.footprint?.outer;
    if (
      area?.id === "way/677181958" &&
      area.tags?.place === "square" &&
      area.tags.surface === "sett" &&
      Array.isArray(outer) &&
      outer.length >= 3 &&
      outer.every((point) => point && Number.isFinite(point.x) && Number.isFinite(point.z)) &&
      Array.isArray(area.footprint?.holes) &&
      area.footprint.holes.length === 0
    ) {
      return { id: area.id, tags: area.tags, footprint: area.footprint };
    }
  } catch {
    // The local paving asset is optional. The streamed terrain can still load.
    return undefined;
  }
}

export function addPracaPaving(chunk: WorldChunk, plaza: GeoArea | undefined): WorldChunk {
  if (!plaza) return chunk;
  const { bounds } = chunk;
  const { outer } = plaza.footprint;
  if (
    outer.every(({ x }) => x <= bounds.minX) ||
    outer.every(({ x }) => x >= bounds.maxX) ||
    outer.every(({ z }) => z <= bounds.minZ) ||
    outer.every(({ z }) => z >= bounds.maxZ) ||
    chunk.landuse.some(({ id }) => id === plaza.id)
  ) {
    return chunk;
  }
  return { ...chunk, landuse: [plaza, ...chunk.landuse] };
}

/** The mapped plaza paths share the paving. Their navigation edges stay in the streamed tile. */
export function pracaRoadMeshes(chunk: WorldChunk, plaza: GeoArea | undefined): WorldChunk {
  if (!plaza || !chunk.landuse.some(({ id }) => id === plaza.id)) return chunk;
  const { outer, holes } = plaza.footprint;
  const roads = chunk.roads.filter(
    (road) =>
      road.class !== "path" ||
      road.bridge ||
      road.tunnel ||
      !road.points.every(({ x, z }) => pointInFootprint(outer, holes, x, z)),
  );
  return roads.length === chunk.roads.length ? chunk : { ...chunk, roads };
}

/** A limestone frame with dark setts, inspired by the documented central esplanade. */
export function applyPracaMosaic(material: MeshStandardMaterial) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}:praca-mosaic`;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <metalnessmap_fragment>",
      /* glsl */ `#include <metalnessmap_fragment>
        vec2 praca = mat2(0.955, 0.296, -0.296, 0.955) * vTerrainWorld.xz;
        vec2 inset = vec2(65.5, 69.0) - abs(praca - vec2(-0.5, 2.0));
        float border = min(inset.x, inset.y);
        float feather = max(0.055, fwidth(border));
        if (abs(border - 0.70) < 1.8) {
          float outerBand = 1.0 - smoothstep(0.12, 0.12 + feather, abs(border - 0.20));
          float innerBand = 1.0 - smoothstep(0.10, 0.10 + feather, abs(border - 1.23));
          float along = inset.x < inset.y ? praca.y : praca.x;
          float motif = abs(fract(along * 0.72) - 0.5) * 1.30 + abs(border - 0.70);
          float diamonds = 1.0 - smoothstep(0.31, 0.31 + feather, motif);
          float inlay = max(diamonds, max(outerBand, innerBand)) * terrainWeights.y;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.22, 0.24, 0.25), inlay);
        }
      `,
    );
  };
}
