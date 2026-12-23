import { buildingsAcrossRoads } from "../game/road-clearance";
import { createLampLight, type LampSpot } from "./lamp-light";
import { ruaAugusta } from "./lisbon-terraces";
import {
  Color,
  Euler,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
  type Scene,
} from "three";
import {
  chunkIdAt,
  type ChunkId,
  type ChunkStreamer,
  type GeoArea,
  type TerrainSampler,
  type Vec2,
  type Vec3,
  type WorldChunk,
} from "../contracts";
import {
  ARCO_DA_RUA_AUGUSTA,
  LANDMARK_ANCHORS,
  PRACA_PLAZA,
  TORRE_DE_BELEM,
  buildArcoDaRuaAugusta,
  buildArcadeRow,
  disposeObject3D,
  buildTorreDeBelem,
  disposeLandmark,
  surveyDefinition,
  toLocalXZ,
  type BuiltLandmark,
} from "../world/landmarks";
import {
  createPlacer,
  createPropField,
  createSolidPosts,
  fadeInField,
  lensClearance,
  placeLamps,
  placeStreetTrees,
  placeWoodland,
  pracaFurnitureLayout,
  setVegetationWind,
  streetKinds,
  treeKinds,
  TRUNK_RADIUS,
  type FieldItem,
  type FieldKind,
  type SolidPost,
  type SolidPosts,
  type StreetKind,
} from "../world/props";
import { standsAboveGround } from "../world/buildings";
import type { StreetInventoryTile } from "./lisbon-street-inventory";
import { bakeSurfaces } from "../assets/surfaces";
import { buildSculptedRow } from "./lisbon-arcade";
import { cityModels } from "./lisbon-models";
import {
  COLUMN_MONUMENTS,
  columnCollision,
  columnFallbackCollision,
  columnFallbackKind,
  columnKind,
  columnPlace,
  columnsIn,
} from "./lisbon-columns";
import {
  DOM_JOSE_STATUE,
  domJoseCollision,
  domJoseFallbackCollision,
  domJoseFallbackKind,
  domJoseKind,
} from "./lisbon-statue";
import { softwareQuality } from "../world/streaming/quality";
import { applyRoadworksBeforeLandmarks } from "./lisbon-plaza";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { BufferGeometry, Material } from "three";

const arch = surveyDefinition(ARCO_DA_RUA_AUGUSTA);
const archTile = chunkIdAt(arch.centre);
const belemTile = chunkIdAt(LANDMARK_ANCHORS[1].centre);
const statueTile = chunkIdAt(DOM_JOSE_STATUE.centre);
const modelIds = new Set<string>([
  ARCO_DA_RUA_AUGUSTA.osmId,
  TORRE_DE_BELEM.osmId,
  DOM_JOSE_STATUE.osmId,
  ...COLUMN_MONUMENTS.map(({ osmId }) => osmId),
]);
// The open square south of the arch is about 4 m in GLO-30. Samples over the
// arch itself include the structure, so lower the passage and feather into the street.
const archPavementY = 4.3;
const belemPlatformY = 1.2;

/** Lowest believable quay height above the river, which is drawn at 0 m. */
const quayY = 1;

function onRing({ x, z }: Vec2, a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-12) return Math.hypot(x - a.x, z - a.z) < 1e-7;
  const offset = ((x - a.x) * dz - (z - a.z) * dx) / length;
  if (Math.abs(offset) > 1e-7) return false;
  const along = ((x - a.x) * dx + (z - a.z) * dz) / length;
  return along >= -1e-7 && along <= length + 1e-7;
}

function insideRing({ x, z }: Vec2, ring: readonly Vec2[]) {
  let inside = false;
  let previous = ring.at(-1);
  for (const point of ring) {
    if (previous && onRing({ x, z }, previous, point)) return true;
    if (
      previous &&
      point.z > z !== previous.z > z &&
      x < ((previous.x - point.x) * (z - point.z)) / (previous.z - point.z) + point.x
    )
      inside = !inside;
    previous = point;
  }
  return inside;
}

/**
 * GLO-30 is noisy beside the Tagus and drops some dry quays to -9 m, which
 * drags roads and lawns below the river. Lift those samples and leave the bed
 * under mapped water alone.
 */
export function raiseDryGround(chunk: WorldChunk): WorldChunk {
  const { bounds, rows, columns, samples } = chunk.terrain.heightmap;
  if (!samples.some((surface) => surface !== null && surface < quayY)) return chunk;
  const raised = samples.map((surface, index) => {
    if (surface === null || surface >= quayY) return surface;
    const x = MathUtils.lerp(bounds.minX, bounds.maxX, (index % columns) / (columns - 1));
    const z = MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.floor(index / columns) / (rows - 1));
    // Water polygons are clipped at tile edges; counting their boundary as wet
    // gives both tiles sharing an edge the same answer for the edge sample.
    const wet = chunk.water.some(
      ({ footprint }) =>
        insideRing({ x, z }, footprint.outer) &&
        !footprint.holes.some((hole) => insideRing({ x, z }, hole)),
    );
    return wet ? surface : quayY;
  });
  return {
    ...chunk,
    terrain: { ...chunk.terrain, heightmap: { ...chunk.terrain.heightmap, samples: raised } },
  };
}

/** Squares laid with limestone that the map leaves blank, where open ground turns to lawn. */
const PAVED_SQUARES = [
  {
    id: "square:rossio",
    ring: [
      [-296, -733],
      [-290, -760],
      [-241, -760],
      [-199, -640],
      [-203, -632],
      [-245, -630],
      [-256, -641],
    ],
  },
  {
    id: "square:restauradores",
    ring: [
      [-504, -957],
      [-493, -953],
      [-406, -873],
      [-407, -860],
      [-419, -859],
      [-512, -940],
    ],
  },
].map(({ id, ring }): GeoArea => {
  const outer = ring.map(([x, z]) => ({ x: x!, z: z! }));
  return { id, tags: { surface: "sett" }, footprint: { outer, holes: [] } };
});

function paveSquares(chunk: WorldChunk): WorldChunk {
  const { minX, maxX, minZ, maxZ } = chunk.bounds;
  const squares = PAVED_SQUARES.filter(({ footprint: { outer } }) => {
    const xs = outer.map(({ x }) => x);
    const zs = outer.map(({ z }) => z);
    return (
      Math.min(...xs) <= maxX &&
      Math.max(...xs) >= minX &&
      Math.min(...zs) <= maxZ &&
      Math.max(...zs) >= minZ
    );
  });
  return squares.length ? { ...chunk, landuse: [...chunk.landuse, ...squares] } : chunk;
}

/** Buildings dropped because a through road runs across them, for QA. */
export const roadClearance = { removed: [] as string[] };

function prepareChunkBeforeRoadworks(source: WorldChunk): WorldChunk {
  const chunk = paveSquares(raiseDryGround(source));
  const blocking = buildingsAcrossRoads(chunk.buildings, chunk.roads);
  for (const id of blocking)
    if (!roadClearance.removed.includes(id)) roadClearance.removed.push(id);
  // Mapped pillars belong to a larger structure; extruded they look like tiny houses.
  const buildings = chunk.buildings.filter(
    ({ id, tags }) =>
      !modelIds.has(id) &&
      !blocking.has(id) &&
      tags.building !== "pillar" &&
      standsAboveGround(tags),
  );
  const { bounds, rows, columns, samples } = chunk.terrain.heightmap;
  if (bounds.maxX < -70 || bounds.minX > 10 || bounds.maxZ < -160 || bounds.minZ > -37) {
    return buildings.length === chunk.buildings.length ? chunk : { ...chunk, buildings };
  }
  const heights = samples.map((surface, index) => {
    if (surface === null) return surface;
    const x = MathUtils.lerp(bounds.minX, bounds.maxX, (index % columns) / (columns - 1));
    const z = MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.floor(index / columns) / (rows - 1));
    const local = toLocalXZ({ x, z }, arch.centre, arch.yaw);
    const side = 1 - MathUtils.smoothstep(Math.abs(local.x), 11, 23);
    const approach = 1 - MathUtils.smoothstep(Math.abs(local.z), 11, 49);
    return MathUtils.lerp(surface, archPavementY, side * approach);
  });
  return {
    ...chunk,
    buildings,
    terrain: { ...chunk.terrain, heightmap: { ...chunk.terrain.heightmap, samples: heights } },
  };
}

export function prepareLisbonLandmarkChunk(source: WorldChunk): WorldChunk {
  return applyRoadworksBeforeLandmarks(prepareChunkBeforeRoadworks(source));
}

function bakedStone(model: Object3D | undefined) {
  const geometry = model && bakeSurfaces(model, () => ({ slot: "stone" })).get("stone")?.geometry;
  return geometry;
}

/** A sculpt exported as `<name>`, `<name>-1` and `<name>-2`, each one plainer. */
function monumentKind(
  name: string,
  model: Object3D | undefined,
  part: string,
  reach: readonly [number, number],
  radius: number,
  middle: number,
): FieldKind | undefined {
  const [near, mid, far] = [part, `${part}-1`, `${part}-2`].map((level) =>
    bakedStone(model?.getObjectByName(level)),
  );
  if (!near || !mid || !far) return undefined;
  const material = fadeInField(new MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }));
  return {
    name,
    levels: [near, mid, far].map((geometry, level) => ({
      parts: [{ geometry, material }],
      reach: [...reach, Infinity][level]!,
    })),
    shadows: [
      { geometry: mid, reach: reach[1] },
      { geometry: far, reach: Infinity },
    ],
    radius,
    middle,
  };
}

/**
 * Where tools/blender/belem.py puts its origin: the landward corner of the
 * mapped outline, with +Z running down the bastion into the river.
 */
const belemOrigin = { x: -6905.5, y: 0.4, z: 1749, yaw: -0.171 } as const;

/** The sculpt follows the real plan, so it replaces the procedural tower outright. */
export function buildBelem(): BuiltLandmark {
  const built = buildTorreDeBelem({
    groundY: belemPlatformY,
    detail: softwareQuality() ? "reduced" : "full",
  });
  const collider = cityModels.belem?.getObjectByName("collider");
  const plain = bakedStone(collider);
  if (!cityModels.belem?.getObjectByName("stone") || !plain) return built;
  for (const part of built.group.children) part.visible = false;
  const mass = new Mesh(plain, new MeshStandardMaterial());
  mass.name = "torre:mass";
  mass.visible = false;
  built.group.updateMatrixWorld(true);
  mass.applyMatrix4(built.group.matrixWorld.clone().invert().multiply(belemPlace()));
  built.group.add(mass);
  built.group.updateMatrixWorld(true);
  return built;
}

const belemPlace = () =>
  new Matrix4()
    .makeRotationY(belemOrigin.yaw)
    .setPosition(belemOrigin.x, belemOrigin.y, belemOrigin.z);

/**
 * The procedural arch stays in the group, hidden behind the Blender sculpt,
 * because its `arco:mass` is the shape that physics collides with.
 */
export function buildArch(): BuiltLandmark {
  const built = buildArcoDaRuaAugusta({
    groundY: archPavementY,
    detail: softwareQuality() ? "reduced" : "full",
  });
  if (!cityModels.arch) return built;
  for (const part of built.group.children) part.visible = false;
  built.group.updateMatrixWorld(true);
  return built;
}

const plazaTiles: readonly ChunkId[] = ["-1,-1", "0,-1", "-1,0", "0,0"];

/** Everything that grows or is bolted down in one tile, clear of streets and walls. */
export function tilePlacements(
  chunk: WorldChunk,
  inventory: StreetInventoryTile | undefined,
  terrain: TerrainSampler,
  mappedWidths?: ReadonlyMap<string, number>,
) {
  const placer = createPlacer(chunk, terrain, mappedWidths);
  const streetTrees = inventory ? placeStreetTrees(inventory.trees, placer) : [];
  return {
    streetTrees,
    woodland: placeWoodland(placer, streetTrees),
    lamps: inventory ? placeLamps(inventory.lamps, placer, chunk.roads) : [],
  };
}

const up = new Vector3(0, 1, 0);

function standing(
  { x, y, z }: Vec3,
  heading: number,
  scale: number | readonly [number, number, number] = 1,
) {
  const size = typeof scale === "number" ? new Vector3().setScalar(scale) : new Vector3(...scale);
  return new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromAxisAngle(up, heading),
    size,
  );
}

/** Height of a municipal lamp by inventory category: column, wall height, low post. */
const lampHeight = (kind: number) => (kind === 0 ? 1.1 : kind === 2 ? 0.99 : 0.83);

function tileItems(
  { streetTrees, woodland, lamps }: ReturnType<typeof tilePlacements>,
  available: (kind: string) => boolean,
) {
  // Software mode draws no sculpted trees or furniture, so skip their instances
  // and the invisible collision posts they would leave behind.
  if (softwareQuality()) return { items: [] as FieldItem[], posts: [] as SolidPost[] };
  const items: FieldItem[] = [];
  const posts: SolidPost[] = [];
  for (const tree of [...streetTrees, ...woodland]) {
    const { species, x, y, z, heading, scale } = tree;
    if (!available(species)) continue;
    const light = 0.92 + 0.08 * Math.cos(heading);
    items.push({
      kind: species,
      // A slight lean keeps rows from looking stamped.
      matrix: standing(tree, heading, scale).multiply(
        new Matrix4().makeRotationFromEuler(new Euler(0.03 * Math.sin(heading * 5), 0, 0)),
      ),
      color: new Color(light, 0.96 + 0.04 * Math.sin(heading), light),
      rank: (heading * 7.13) % 1,
    });
    posts.push({ x, y, z, radius: TRUNK_RADIUS[species] * scale, height: 4 * scale });
  }
  for (const lamp of lamps) {
    if (!available("street-lamp")) continue;
    items.push({
      kind: "street-lamp",
      matrix: standing(lamp, lamp.heading, [1, lampHeight(lamp.kind), 1]),
    });
    posts.push({ x: lamp.x, y: lamp.y, z: lamp.z, radius: 0.12, height: 4.5 });
  }
  return { items, posts };
}

/** Solid outline of each piece of furniture, as [side offset, radius, height]. */
const FURNITURE_POSTS: Readonly<
  Record<StreetKind, readonly (readonly [number, number, number])[]>
> = {
  lamp: [[0, 0.36, 4]],
  "street-lamp": [[0, 0.12, 4.5]],
  bench: [
    [-0.62, 0.34, 0.9],
    [0, 0.34, 0.9],
    [0.62, 0.34, 0.9],
  ],
  bin: [[0, 0.3, 1.1]],
  bollard: [[0, 0.15, 0.95]],
  kiosk: [[0, 1.75, 4]],
};

// Inward-facing edges measured on the square's OSM wings. Keep the existing
// footprints behind the galleries, and leave the street openings unobstructed.
const wings = [
  [-86, -69, -44, -82], // way/96313048
  [-11, -92, 32, -106], // relation/3282309
  [70, -100, 86, -48], // relation/1388355
  [86, -48, 108, 21], // relation/275363
  [-77, 78, -113, -43], // way/96315896
] as const;
/** Software mode draws all five wings as one mesh instead of five. */
function mergeArcadeRows(galleries: Group, rows: readonly Group[]) {
  const geometries: BufferGeometry[] = [];
  let material: Material | undefined;
  for (const row of rows) {
    row.updateMatrixWorld(true);
    row.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const geometry = part.geometry.clone();
      geometry.applyMatrix4(part.matrixWorld);
      geometries.push(geometry);
      material ??= part.material as Material;
    });
  }
  const merged = material ? mergeGeometries(geometries, false) : null;
  if (!merged || !material) {
    for (const geometry of geometries) geometry.dispose();
    return;
  }
  for (const row of rows) {
    galleries.remove(row);
    row.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      part.geometry.dispose();
      if (part.material !== material) (part.material as Material).dispose();
    });
  }
  for (const geometry of geometries) geometry.dispose();
  const mesh = new Mesh(merged, material);
  mesh.name = "arcade:carved";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  galleries.add(mesh);
}

export function plazaGalleries(terrain: TerrainSampler, windowGlow = { value: 0 }) {
  const galleries = new Group();
  galleries.name = "Praça do Comércio galleries";
  const software = softwareQuality();
  // Sculpted wings collide through plain boxes instead of their mouldings.
  const collision = cityModels.arcade ? new Group() : galleries;
  const rows: Group[] = [];
  for (const [x, z, endX, endZ] of wings) {
    const dx = endX - x,
      dz = endZ - z,
      length = Math.hypot(dx, dz);
    const cx = (x + endX) / 2 - (dz * 2.85) / length,
      cz = (z + endZ) / 2 + (dx * 2.85) / length;
    const place = (part: Group, parent: Group) => {
      part.rotation.y = Math.atan2(-dz, dx);
      part.position.set(cx, (terrain.getHeightAt(cx, cz) ?? archPavementY) - 0.24, cz);
      parent.add(part);
    };
    if (cityModels.arcade) {
      const row = buildSculptedRow(cityModels.arcade, length - 0.6, windowGlow);
      place(row.group, galleries);
      place(row.collision, collision);
      continue;
    }
    const row = buildArcadeRow({
      windowGlow,
      length: length - 0.6,
      height: 16.6,
      depth: 3.2,
      floors: 3,
      detail: software ? "reduced" : "full",
      ...(software ? { bays: Math.max(2, Math.round((length - 0.6) / 9)) } : {}),
    });
    place(row.group, galleries);
    rows.push(row.group);
  }
  if (software && rows.length > 1) mergeArcadeRows(galleries, rows);
  const cafes = software ? undefined : ruaAugusta(terrain);
  if (cafes) {
    galleries.add(cafes);
    // An object has one parent, so the cafés get a stand-in for physics.
    if (collision !== galleries) collision.add(cafes.clone());
  }
  return { galleries, collision };
}

export function createLisbonDetails(
  scene: Scene,
  terrain: TerrainSampler,
  streamer: ChunkStreamer,
  streetInventoryAvailable: boolean,
  mappedWidths?: ReadonlyMap<string, number>,
) {
  const field = createPropField();
  scene.add(field.group);
  const street = streetKinds();
  for (const kind of [...treeKinds(), ...street.kinds]) field.define(kind);
  const tiles = new Map<
    ChunkId,
    {
      group: Group;
      landmark?: BuiltLandmark;
      statueY?: number;
      galleries?: Group;
      solids: SolidPosts;
      trees: number;
      streetTrees: number;
      lamps: number;
      inventory?: StreetInventoryTile;
    }
  >();
  const plazaId = "praca:furniture";
  let plazaLamps = 0;
  let plazaReady = false;
  let treeCount = 0;
  let streetTreeCount = 0;
  let streetLampCount = 0;
  let lampGlow = 0;
  const windowGlow = { value: 0 };
  const lampLight = createLampLight(scene, terrain);

  /** Defines a monument the first time its tile loads, then stands it there. */
  function raise(id: ChunkId, make: () => FieldKind | undefined, matrix: Matrix4) {
    const kind = make();
    if (!kind) return;
    field.define(kind);
    field.plant(`monument:${id}:${kind.name}`, [{ kind: kind.name, matrix }]);
  }
  const monuments: Partial<Record<string, FieldKind>> = {};
  const once = (name: string, make: () => FieldKind | undefined) => () =>
    (monuments[name] ??= make());
  const archKind = once("arch", () =>
    monumentKind("arch", cityModels.arch, "arch", [55, 190], 21, 15),
  );
  const belemKind = once("belem", () =>
    monumentKind("belem", cityModels.belem, "stone", [60, 230], 34, 10),
  );
  const statueKind = once(
    "statue",
    () => domJoseKind(fadeInField) ?? domJoseFallbackKind(fadeInField),
  );

  function furnishPlaza() {
    const layout = pracaFurnitureLayout({ ...PRACA_PLAZA, arch });
    const chunks = plazaTiles.flatMap((id) => streamer.loaded.get(id) ?? []);
    const placers = new Map(
      chunks.map((chunk) => [chunk.id, createPlacer(chunk, terrain, mappedWidths)]),
    );
    const mappedLamps = plazaTiles.flatMap((id) => tiles.get(id)?.inventory?.lamps ?? []);
    const items: FieldItem[] = [];
    const posts: SolidPost[] = [];
    const lights: LampSpot[] = [];
    plazaLamps = 0;
    for (const [kind, spots, clearance] of [
      ["lamp", layout.lamps, 0.6],
      ["bench", layout.benches, 1.1],
      ["bin", layout.bins, 0.5],
      ["bollard", layout.bollards, 0.4],
      ["kiosk", layout.kiosks, 2.2],
    ] as const) {
      if (!field.has(kind)) continue;
      for (const { x, z, heading = 0 } of spots) {
        // The square is authored and the streets round it are surveyed: where
        // they disagree, the street wins.
        if (!placers.get(chunkIdAt({ x, z }))?.free(x, z, clearance)) continue;
        if (
          kind === "lamp" &&
          mappedLamps.some(([lampX, lampZ]) => (x - lampX) ** 2 + (z - lampZ) ** 2 <= 6 ** 2)
        )
          continue;
        const y = terrain.getHeightAt(x, z);
        if (y === undefined) continue;
        if (kind === "lamp") {
          plazaLamps++;
          // The candelabra stand upright, so their light falls round the foot.
          lights.push({ x, y, z, heading, height: 0.9 });
        }
        items.push({ kind, matrix: standing({ x, y, z }, heading) });
        for (const [side, radius, height] of FURNITURE_POSTS[kind]) {
          posts.push({
            x: x + Math.cos(heading) * side,
            y,
            z: z - Math.sin(heading) * side,
            radius,
            height,
          });
        }
      }
    }
    field.plant(plazaId, items);
    lampLight.add(plazaId, lights);
    tiles.get(archTile)?.solids.add(posts);
    plazaReady = true;
  }

  return {
    /** Drawn instances per kind and level, for checks in the browser. */
    propCounts: () => field.counts(),
    attach(chunk: WorldChunk, inventory?: StreetInventoryTile) {
      const group = new Group();
      const landmark =
        chunk.id === archTile ? buildArch() : chunk.id === belemTile ? buildBelem() : undefined;
      if (landmark) group.add(landmark.group);
      if (chunk.id === archTile && landmark)
        raise(chunk.id, archKind, landmark.group.matrixWorld.clone());
      if (chunk.id === belemTile) raise(chunk.id, belemKind, belemPlace());
      let statueY: number | undefined;
      let statue: Group | undefined;
      if (chunk.id === statueTile) {
        const { x, z } = DOM_JOSE_STATUE.centre;
        statueY = terrain.getHeightAt(x, z) ?? 0;
        statue = domJoseCollision(statueY) ?? domJoseFallbackCollision(statueY);
        raise(chunk.id, statueKind, standing({ x, y: statueY, z }, 0));
      }
      const praca = chunk.id === archTile ? plazaGalleries(terrain, windowGlow) : undefined;
      const galleries = praca?.galleries;
      if (galleries) group.add(galleries);

      const placed = tilePlacements(
        chunk,
        streetInventoryAvailable ? inventory : undefined,
        terrain,
        mappedWidths,
      );
      const { items, posts } = tileItems(placed, (kind) => field.has(kind));
      field.plant(chunk.id, items);
      lampLight.add(
        chunk.id,
        !softwareQuality() && field.has("street-lamp")
          ? placed.lamps.map((lamp) => ({ ...lamp, height: lampHeight(lamp.kind) }))
          : [],
      );
      const trees = placed.streetTrees.length + placed.woodland.length;
      treeCount += trees;
      streetTreeCount += placed.streetTrees.length;
      streetLampCount += placed.lamps.length;
      // Only near tiles are solid; a tile is attached again when it comes near.
      const solids = createSolidPosts(chunk.lod === 0 ? posts : []);
      if (group.children.length) scene.add(group);
      tiles.set(chunk.id, {
        group,
        landmark,
        statueY,
        galleries,
        solids,
        trees,
        streetTrees: placed.streetTrees.length,
        lamps: placed.lamps.length,
        inventory,
      });
      const collision = praca?.collision ?? new Group();
      collision.userData.solids = solids;
      for (const monument of columnsIn(chunk.id)) {
        const place = columnPlace(monument, terrain);
        const make = once(
          monument.design,
          () =>
            columnKind(monument.design, fadeInField) ??
            columnFallbackKind(monument.design, fadeInField),
        );
        raise(chunk.id, make, place);
        const solid = columnCollision(monument, place) ?? columnFallbackCollision(monument, place);
        if (solid) collision.add(solid);
      }
      return { landmark: landmark?.group ?? statue, galleries: collision };
    },
    detach(id: ChunkId) {
      const tile = tiles.get(id);
      if (!tile) return;
      scene.remove(tile.group);
      field.fell(id);
      lampLight.remove(id);
      const columns = columnsIn(id).map(({ design }) => `column:${design}`);
      for (const name of ["arch", "belem", "dom-jose-i", ...columns])
        field.fell(`monument:${id}:${name}`);
      if (id === archTile) {
        field.fell(plazaId);
        lampLight.remove(plazaId);
        plazaReady = false;
        plazaLamps = 0;
      }
      if (tile.landmark) disposeLandmark(tile.landmark);
      if (tile.galleries) disposeObject3D(tile.galleries);
      treeCount -= tile.trees;
      streetTreeCount -= tile.streetTrees;
      streetLampCount -= tile.lamps;
      tiles.delete(id);
    },
    /** `subject` is the distance from the lens to the player or car it follows. */
    update(daylight: number, eye?: Vec2 & { readonly y?: number }, subject = 4.3) {
      lensClearance.value = MathUtils.clamp(subject * 0.75, 1.5, 9);
      lampGlow = 1 - daylight;
      setVegetationWind(performance.now() / 1000, daylight);
      windowGlow.value = Math.max(0, 1 - daylight * 2);
      street.setGlow(lampGlow);
      lampLight.setGlow(lampGlow);
      const praca = tiles.get(archTile);
      if (
        praca &&
        !plazaReady &&
        !softwareQuality() &&
        plazaTiles.every((id) => streamer.loaded.has(id) && tiles.has(id))
      )
        furnishPlaza();
      if (eye) field.update(eye);
      return {
        arch: praca?.landmark?.group.position.y,
        belem: tiles.get(belemTile)?.landmark?.group.position.y,
        statue: tiles.get(statueTile)?.statueY,
        trees: treeCount,
        lamps: streetLampCount + plazaLamps,
        streetTrees: streetTreeCount,
        streetLamps: streetLampCount,
        lampGlow,
      };
    },
  };
}

export const scenicStarts: Readonly<
  Record<string, { position: Vec3; heading: number; label: string }>
> = {
  augusta: {
    position: { x: -59, y: 0, z: -193 },
    heading: Math.PI + 0.296,
    label: "Rua Augusta, Baixa",
  },
  alfama: {
    position: { x: 533.167, y: 0, z: -524.114 },
    heading: 2.15,
    label: "Portas do Sol, Alfama",
  },
  alfragide: {
    position: { x: -7116.421, y: 0, z: -2332.592 },
    heading: 0.79952,
    label: "Alfragide, Lisboa",
  },
  "a5-bridge": {
    position: { x: -5486.26, y: 0, z: -1691.02 },
    heading: -1.1316,
    label: "A5 · Monsanto",
  },
  arch: {
    position: { x: -16.45, y: 0, z: -51.36 },
    heading: arch.yaw,
    label: "Arco da Rua Augusta, Lisboa",
  },
  belem: { position: { x: -6845, y: 0, z: 1686 }, heading: 2.45, label: "Torre de Belém, Lisboa" },
  monsanto: {
    position: { x: -5690, y: 0, z: -1090 },
    heading: 0,
    label: "Montes Claros, Monsanto",
  },
};
