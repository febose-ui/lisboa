import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  type Scene,
} from "three";
import {
  chunkIdAt,
  type BoundsXZ,
  type ChunkId,
  type GeoArea,
  type Vec3,
  type WorldChunk,
} from "../contracts";
import { pointInFootprint, splatWeightsAt, type SplatContext } from "../world/terrain/splat";
import type { TerrainTileSampler } from "../world/terrain/terrain-sampler";

const PATCH = 5; // Divides the 250 m map tile, so a patch has exactly one owner.
const REACH = 4;
const CELLS = 8;
const MAX_TUFTS = ((REACH * 2 + 1) * CELLS) ** 2;

function grassSeed(x: number, z: number, channel: number) {
  let bits = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ Math.imul(channel, 0xc2b2ae3d);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
}

export function grassTuft() {
  const vertices: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  // Eight blades per tuft. Each blade arches outward in its own plane: a narrow
  // rooted base, a midrib already leaning and a tip swung further out, so the
  // tuft reads as a small tufted rosette instead of parallel hairs. Heights
  // mix short fresh shoots with tall seeding stems, like real meadow patches.
  for (let blade = 0; blade < 8; blade++) {
    const theta = blade * 2.4 + grassSeed(blade, 7, 9) * 1.3;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    // A third of the blades are tall seeding stems arching well outward; the
    // rest form the leafy fountain base. Strong arches matter because the
    // player mostly looks down at grass: upright ribbons vanish into points.
    const tall = blade % 3 === 0;
    const height = tall
      ? 0.2 + 0.13 * grassSeed(blade, 2, 2)
      : 0.09 + 0.11 * grassSeed(blade, 2, 2) ** 1.5;
    const width = 0.007 + 0.01 * grassSeed(blade, 2, 3);
    const lean = tall ? 0.07 + 0.08 * grassSeed(blade, 2, 1) : 0.03 + 0.05 * grassSeed(blade, 2, 1);
    const root = 0.015 + 0.04 * grassSeed(blade, 3, 1);
    const vigour = 0.82 + grassSeed(blade, 4, 2) * 0.36;
    // Ribbon vertices: the midrib is already well outside the root and the
    // tip ends almost horizontal, so the blade shows its length, not a point.
    const vertex = (along: number, y: number, across: number, shade: number) => {
      vertices.push(c * along - s * across, y, s * along + c * across);
      colours.push(shade * vigour, shade * vigour, shade * vigour);
    };
    const i = vertices.length / 3;
    vertex(root, 0, -width, 0.3);
    vertex(root, 0, width, 0.3);
    vertex(root + lean, height * 0.62, width * 0.55, 0.9);
    vertex(root + lean, height * 0.62, -width * 0.55, 0.9);
    vertex(root + lean * 1.55, height, 0, 1.18);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3, i + 3, i + 2, i + 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  // Blend the narrow leaves into the turf's lighting.
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute(
      vertices.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  return geometry;
}

function vegetationBlocks(areas: readonly GeoArea[]) {
  return areas.map(({ footprint }) => {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const { x, z } of footprint.outer) {
      minX = Math.min(minX, x);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxZ = Math.max(maxZ, z);
    }
    return { minX, minZ, maxX, maxZ, footprint };
  });
}

function containsArea(
  { minX, minZ, maxX, maxZ }: BoundsXZ,
  footprint: GeoArea["footprint"],
  x: number,
  z: number,
) {
  return (
    x >= minX &&
    z >= minZ &&
    x <= maxX &&
    z <= maxZ &&
    pointInFootprint(footprint.outer, footprint.holes, x, z)
  );
}

interface Tuft extends Vec3 {
  readonly growth: number;
  readonly dry: number;
  readonly heading: number;
}

export function createLisbonGrass(
  scene: Scene,
  terrain: TerrainTileSampler,
  contextFor: (chunk: WorldChunk) => SplatContext,
) {
  const geometry = grassTuft();
  const material = new MeshLambertMaterial({
    color: 0xffffff,
    side: DoubleSide,
    vertexColors: true,
  });
  const wind = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grassWind = wind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float grassWind;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        float reach = 1.0 - smoothstep(20.0, 31.0, distance(cameraPosition.xz, root.xz));
        transformed *= reach;
        vec2 bend = vec2(sin(grassWind + root.z * 0.43), cos(grassWind * 0.71 + root.x * 0.32));
        transformed.xz += bend * 0.8 * transformed.y * transformed.y;`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);",
    );
  };
  material.customProgramCacheKey = () => "lisbon-grass-v1";
  const mesh = new InstancedMesh(geometry, material, MAX_TUFTS);
  mesh.name = "lisbon:grass";
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);

  let coverage = 1;
  let patches = new WeakMap<WorldChunk, Map<string, readonly Tuft[]>>();
  const blocked = new WeakMap<WorldChunk, ReturnType<typeof vegetationBlocks>>();
  const transform = new Object3D();
  const green = new Color("#71883f");
  const dry = new Color("#b8a95e");
  const tint = new Color();
  let lastX = Infinity;
  let lastZ = Infinity;
  let lastRevision = -1;
  const neighbours = new Map<ChunkId, WorldChunk | undefined>();

  function patch(chunk: WorldChunk, column: number, row: number) {
    let stored = patches.get(chunk);
    if (!stored) {
      stored = new Map();
      patches.set(chunk, stored);
    }
    const key = `${column},${row}`;
    const existing = stored.get(key);
    if (existing) return existing;
    const tufts: Tuft[] = [];
    stored.set(key, tufts);
    const context = contextFor(chunk);
    const x0 = column * PATCH;
    const z0 = row * PATCH;
    let obstacles = blocked.get(chunk);
    if (!obstacles) {
      obstacles = vegetationBlocks([...chunk.buildings, ...chunk.water]);
      blocked.set(chunk, obstacles);
    }
    const nearby = obstacles.filter(
      ({ minX, maxX, minZ, maxZ }) =>
        maxX >= x0 && minX <= x0 + PATCH && maxZ >= z0 && minZ <= z0 + PATCH,
    );

    for (let dz = 0; dz < CELLS; dz++) {
      for (let dx = 0; dx < CELLS; dx++) {
        const ix = column * CELLS + dx;
        const iz = row * CELLS + dz;
        const x = ((ix + grassSeed(ix, iz, 1)) * PATCH) / CELLS;
        const z = ((iz + grassSeed(ix, iz, 2)) * PATCH) / CELLS;
        const growth = grassSeed(ix, iz, 3);
        const density = grassSeed(Math.floor(ix / 4), Math.floor(iz / 4), 6);
        if (1 - growth > (0.92 - density * 0.27) * coverage) continue;
        if (nearby.some((area) => containsArea(area, area.footprint, x, z))) continue;
        // The continuous splat is the ground truth: it already fades inside
        // mapped parks out into the pavement and keeps roads asphalt. Wherever
        // the terrain renders as grass or woodland floor, blades may grow —
        // including unmapped open ground, which used to stay bald even though
        // it shaded green.
        const weights = splatWeightsAt(context, x, z);
        if (weights.grass + weights.forest < 0.62 || weights.asphalt + weights.calcada > 0.34)
          continue;
        const y = terrain.getHeightAt(x, z);
        const normal = terrain.getNormalAt(x, z);
        if (y === undefined || !normal || normal.y < 0.74) continue;
        tufts.push({
          x,
          y: y - 0.024,
          z,
          growth,
          dry: grassSeed(ix, iz, 4),
          heading: grassSeed(ix, iz, 5) * Math.PI * 2,
        });
      }
    }
    return tufts;
  }

  return {
    update(
      camera: Vec3,
      revision: number,
      requestedCoverage = 1,
      seconds = performance.now() / 1000,
    ) {
      if (coverage !== requestedCoverage) {
        coverage = requestedCoverage;
        patches = new WeakMap();
        lastX = Infinity;
      }
      wind.value = seconds * 1.4;
      const column = Math.floor(camera.x / PATCH);
      const row = Math.floor(camera.z / PATCH);
      if (column === lastX && row === lastZ) {
        if (revision === lastRevision) return;
        lastRevision = revision;
        if ([...neighbours].every(([id, chunk]) => terrain.chunks.get(id) === chunk)) return;
      }
      lastX = column;
      lastZ = row;
      lastRevision = revision;
      neighbours.clear();
      let count = 0;
      for (let z = row - REACH; z <= row + REACH; z++) {
        for (let x = column - REACH; x <= column + REACH; x++) {
          const id = chunkIdAt({ x: (x + 0.5) * PATCH, z: (z + 0.5) * PATCH });
          const chunk = terrain.chunks.get(id);
          neighbours.set(id, chunk);
          if (!chunk || chunk.lod !== 0) continue;
          for (const tuft of patch(chunk, x, z)) {
            // The vertex shader scales blades to nothing between 20 m and
            // 31 m, so tufts further out are pure cost: never write them.
            // The cap is a hard allocation limit — full fields shed their
            // far edge before the write index can pass it.
            if ((tuft.x - camera.x) ** 2 + (tuft.z - camera.z) ** 2 > 27 ** 2) continue;
            if (count >= MAX_TUFTS) break;
            transform.position.set(tuft.x, tuft.y, tuft.z);
            transform.rotation.y = tuft.heading;
            transform.scale.set(
              1.05 + tuft.growth * 0.85,
              0.45 + tuft.growth * 0.5,
              1.05 + tuft.growth * 0.85,
            );
            transform.updateMatrix();
            mesh.setMatrixAt(count, transform.matrix);
            tint
              .copy(green)
              .lerp(dry, tuft.dry ** 2.6 * 0.75)
              .multiplyScalar(0.77 + tuft.growth * 0.45);
            mesh.setColorAt(count++, tint);
          }
        }
      }
      mesh.count = count;
      if (!count) return;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    dispose() {
      scene.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
