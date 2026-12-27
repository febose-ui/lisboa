import { buildingsAcrossRoads } from "../game/road-clearance";
import {
  Box3,
  Group,
  LOD,
  Mesh,
  MathUtils,
  type MeshStandardMaterial,
  type Object3D,
  type Scene,
} from "three";
import { applyDitherFade } from "../rendering/dither-fade";
import {
  loadSculpts,
  readySculpts,
  sculptsEnabled,
  setSculptDetail,
  type Sculpts,
} from "../world/landmarks/lisbon/sculpts";
import { lodEvents, reportLodSwitch } from "../rendering/lod-events";
import {
  chunkIdAt,
  type BoundsXZ,
  type ChunkId,
  type ChunkStreamer,
  type GeoArea,
  type RoadEdge,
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
  buildTorreDeBelem,
  disposeLandmark,
  surveyDefinition,
  toLocalXZ,
  type BuiltLandmark,
} from "../world/landmarks";
import {
  buildPracaFurniture,
  buildVegetation,
  createVegetationLibrary,
  disposePracaFurniture,
  disposeVegetation,
  pracaFurnitureLayout,
  scatterTrees,
  type BuiltFurniture,
  type BuiltVegetation,
} from "../world/props";
import {
  createInventoryLamps,
  inventoryTrees,
  type StreetInventoryTile,
} from "./lisbon-street-inventory";
import { DOM_JOSE_STATUE, buildDomJoseStatue } from "./lisbon-statue";
import type { Wall } from "../game/wall-visibility";
import { tileDistanceSquared } from "../game/active-tiles";
import { buildPiers, isPillar } from "./lisbon-piers";
import { floodShaded, floodlightLevel } from "../world/landmarks/lisbon/kit";

const arch = surveyDefinition(ARCO_DA_RUA_AUGUSTA);
const archTile = chunkIdAt(arch.centre);
const belemTile = chunkIdAt(LANDMARK_ANCHORS[1].centre);
const statueTile = chunkIdAt(DOM_JOSE_STATUE.centre);
const modelIds = new Set<string>([
  ARCO_DA_RUA_AUGUSTA.osmId,
  TORRE_DE_BELEM.osmId,
  DOM_JOSE_STATUE.osmId,
]);
// The open square south of the arch is about 4 m in GLO-30. Samples over the
// arch itself include the structure, so lower the passage and feather into the street.
const archPavementY = 4.3;
const belemPlatformY = 1.2;

function archShapes(parts?: Sculpts) {
  const middle = parts?.get("arch-1");
  const far = parts?.get("arch-2");
  if (!middle || !far) return undefined;
  const near = parts?.get("arch") ?? readySculpts("arch-near")?.get("arch");
  return { near, middle, far };
}

function fadeArch(mesh: Mesh, carved: MeshStandardMaterial) {
  const start = performance.now();
  const fade = { value: 0 };
  const incoming = floodShaded(carved.clone(), true);
  const outgoing = floodShaded(carved.clone(), true);
  applyDitherFade(incoming, fade);
  applyDitherFade(outgoing, fade, true);
  const previous = new Mesh(mesh.geometry, outgoing);
  previous.receiveShadow = true;
  mesh.add(previous);
  mesh.material = incoming;
  return () => {
    incoming.emissiveIntensity = outgoing.emissiveIntensity = carved.emissiveIntensity;
    fade.value = (performance.now() - start) / 450;
    if (fade.value < 1 && mesh.visible) return false;
    mesh.remove(previous);
    mesh.material = carved;
    incoming.dispose();
    outgoing.dispose();
    return true;
  };
}

/** Free-standing arcade columns per tile, built as piers rather than houses. */
const tilePillars = new Map<ChunkId, GeoArea[]>();
/** The arch model carries its own piers; OSM's columns inside it are dropped. */
const ARCH_PIER_RADIUS = 26;

/** Tree LOD cross-fade length on hardware renderers (R8/R9 "no LOD pops"). */
const TREE_CROSS_FADE_MS = 600;
/** QA comparison: `?lodFade=0` switches tree LODs at once (R8.4 evidence). */
const lodFadeOff =
  typeof location !== "undefined" && new URLSearchParams(location.search).get("lodFade") === "0";

/** Praça dos Restauradores is laid with limestone, but the map leaves it blank. */
const RESTAURADORES: GeoArea = {
  id: "square:restauradores",
  tags: { surface: "sett" },
  footprint: {
    outer: [
      { x: -504, z: -957 },
      { x: -493, z: -953 },
      { x: -406, z: -873 },
      { x: -407, z: -860 },
      { x: -419, z: -859 },
      { x: -512, z: -940 },
    ],
    holes: [],
  },
};

function paveSquares(chunk: WorldChunk): WorldChunk {
  const { minX, maxX, minZ, maxZ } = chunk.bounds;
  if (minX > -406 || maxX < -512 || minZ > -859 || maxZ < -957) return chunk;
  return { ...chunk, landuse: [...chunk.landuse, RESTAURADORES] };
}

export function prepareLisbonLandmarkChunk(source: WorldChunk): WorldChunk {
  const chunk = paveSquares(source);
  const blocking = buildingsAcrossRoads(chunk.buildings, chunk.roads);
  const pillars: GeoArea[] = [];
  const buildings = chunk.buildings.filter((area) => {
    if (modelIds.has(area.id)) return false;
    // Mapped as buildings, with nothing standing on the ground.
    if (area.tags.location === "underground" || area.tags.barrier === "kerb") return false;
    if (!isPillar(area)) return !blocking.has(area.id);
    const p = area.footprint.outer[0];
    if (p && Math.hypot(p.x - arch.centre.x, p.z - arch.centre.z) > ARCH_PIER_RADIUS)
      pillars.push(area);
    return false;
  });
  if (pillars.length) tilePillars.set(chunk.id, pillars);
  else tilePillars.delete(chunk.id);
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

const plazaTiles: readonly ChunkId[] = ["-1,-1", "0,-1", "-1,0", "0,0"];

function offRoad(point: Vec2, roads: readonly RoadEdge[]) {
  for (const road of roads) {
    if (road.bridge || road.tunnel) continue;
    const clearance = Math.max(2.2, road.lanes * 1.65 + 1.8);
    let start = road.points[0];
    for (const end of road.points.slice(1)) {
      if (!start) break;
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const lengthSquared = dx * dx + dz * dz;
      if (lengthSquared > 0) {
        const t = MathUtils.clamp(
          ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared,
          0,
          1,
        );
        if (Math.hypot(point.x - start.x - t * dx, point.z - start.z - t * dz) < clearance)
          return false;
      }
      start = end;
    }
  }
  return true;
}

export function createLisbonDetails(
  scene: Scene,
  terrain: TerrainSampler,
  streamer: ChunkStreamer,
  streetInventoryAvailable: boolean,
  hardware: boolean,
  lodScale: () => number = () => 1,
) {
  let archDetail: LOD | undefined;
  let advanceArchFade: (() => boolean) | undefined;
  let archScale = 0;
  let revision = 0;
  const lampModels = streetInventoryAvailable ? createInventoryLamps() : undefined;
  const treeLibrary = createVegetationLibrary();
  type LampBatch = NonNullable<ReturnType<NonNullable<typeof lampModels>["build"]>>;
  const tiles = new Map<
    ChunkId,
    {
      group: Group;
      landmark?: BuiltLandmark;
      statue?: ReturnType<typeof buildDomJoseStatue>;
      piers?: ReturnType<typeof buildPiers>;
      furniture?: BuiltFurniture;
      pools?: Vec3[];
      trees?: BuiltVegetation;
      bounds: BoundsXZ;
      treeBounds?: BoundsXZ;
      near: boolean;
      streetTrees: number;
      streetLamps?: LampBatch;
      inventory?: StreetInventoryTile;
    }
  >();
  let treeCount = 0;
  let streetTreeCount = 0;
  let streetLampCount = 0;
  let lampGlow = 0;
  let treesDirty = true;
  let treeFocus: Vec2 = { x: Infinity, z: Infinity };
  const reportTrees = (kind: string, trees: BuiltVegetation) => {
    const box = new Box3().setFromObject(trees.group);
    reportLodSwitch(kind, box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z);
  };
  /** Tree detail for a tile from the focus distance, with hysteresis on the current level. */
  const treeLodFor = (focus: Vec2, bounds: BoundsXZ, current: number): 0 | 1 | 2 => {
    const dx = Math.max(bounds.minX - focus.x, 0, focus.x - bounds.maxX);
    const dz = Math.max(bounds.minZ - focus.z, 0, focus.z - bounds.maxZ);
    const distance = Math.hypot(dx, dz);
    if (hardware && distance < (current === 0 ? 54 : 42)) return 0;
    return distance < (hardware ? 116 : 62) + (current === 1 ? 12 : 0) ? 1 : 2;
  };
  const fadingTrees = new Set<BuiltVegetation>();
  /** QA: pin every tile's tree LOD (R8.4 cross-fade inspection). */
  let pinnedTreeLod: 0 | 1 | 2 | undefined;
  return {
    get revision() {
      return revision;
    },
    attach(chunk: WorldChunk, inventory?: StreetInventoryTile, walls?: readonly Wall[]) {
      const group = new Group();
      const cached =
        chunk.id === archTile && sculptsEnabled() ? archShapes(readySculpts("arch")) : undefined;
      const landmark =
        chunk.id === archTile
          ? buildArcoDaRuaAugusta({ groundY: archPavementY, detail: cached ? "collision" : "full" })
          : chunk.id === belemTile
            ? buildTorreDeBelem({ groundY: belemPlatformY, foundationDepth: 1.8 })
            : undefined;
      if (landmark) {
        group.add(landmark.group);
        // Floodlit after dark like the real arch and tower: warm light on the
        // limestone, shaded by face so the orders and attic keep their relief.
        const { stone, carved } = landmark.materials;
        stone.emissive.set("#d8b98c");
        carved.emissive.set("#ffd2a0");
        floodShaded(stone, false);
        floodShaded(carved, true);
        stone.emissiveIntensity = carved.emissiveIntensity = 0;
        if (chunk.id === archTile) {
          const place = ({ near, middle, far }: NonNullable<typeof cached>) => {
            const lod = new LOD();
            lod.name = "arco:sculpt";
            const distances = [0, 48, 110];
            lod.userData.distances = distances;
            const refine = () => {
              for (const mesh of lod.children) mesh.onAfterRender = Mesh.prototype.onAfterRender;
              void loadSculpts("arch-near").then((parts) => {
                const shape = parts?.get("arch");
                if (!shape || archDetail !== lod) return;
                const mesh = lod.levels[0]!.object as Mesh;
                if (mesh.visible && !lodFadeOff) advanceArchFade = fadeArch(mesh, carved);
                mesh.geometry = shape;
                revision++;
              });
            };
            [near ?? middle, middle, far].forEach((shape, i) => {
              const mesh = new Mesh(shape, carved);
              mesh.name = `arco:level-${i}`;
              if (!near) mesh.onAfterRender = refine;
              mesh.castShadow = hardware;
              mesh.receiveShadow = true;
              lod.addLevel(mesh, distances[i]!, 0.08);
            });
            archScale = lodScale();
            setSculptDetail(lod, archScale);
            for (const child of landmark.group.children) child.visible = false;
            landmark.group.add(lod);
            archDetail = lod;
            revision++;
          };
          if (cached) place(cached);
          else
            void loadSculpts("arch").then((parts) => {
              const shapes = archShapes(parts);
              if (shapes && tiles.get(archTile)?.landmark === landmark) place(shapes);
            });
        }
      }
      const statue =
        chunk.id === statueTile
          ? buildDomJoseStatue(
              terrain.getHeightAt(DOM_JOSE_STATUE.centre.x, DOM_JOSE_STATUE.centre.z) ?? 0,
            )
          : undefined;
      if (statue) group.add(statue.group);
      const pillars = tilePillars.get(chunk.id);
      const piers = pillars && chunk.lod === 0 ? buildPiers(pillars, terrain) : undefined;
      if (piers) group.add(piers.group);
      const wooded = chunk.landuse.filter(
        ({ tags }) => tags.natural === "wood" || tags.landuse === "forest",
      );
      const streetTrees = inventory ? inventoryTrees(inventory.trees, chunk, terrain) : [];
      const placements = wooded.length
        ? scatterTrees(wooded, {
            sampler: terrain,
            densityPerHectare: 70,
            minSpacingM: 8,
            maxTrees: 42 - streetTrees.length,
            exclusions: [...chunk.buildings, ...chunk.water],
          }).filter(
            (tree) =>
              offRoad(tree, chunk.roads) &&
              streetTrees.every(({ x, z }) => (x - tree.x) ** 2 + (z - tree.z) ** 2 > 6 ** 2),
          )
        : [];
      const stems = [...streetTrees, ...placements];
      let treeBounds: BoundsXZ | undefined;
      if (stems.length) {
        let minX = Infinity,
          minZ = Infinity,
          maxX = -Infinity,
          maxZ = -Infinity;
        for (const { x, z } of stems) {
          minX = Math.min(minX, x);
          minZ = Math.min(minZ, z);
          maxX = Math.max(maxX, x);
          maxZ = Math.max(maxZ, z);
        }
        treeBounds = { minX, minZ, maxX, maxZ };
      }
      // A streamed tile swap detaches and re-attaches the same chunk. Build its
      // trees at the level the camera already sees so they do not vanish and
      // fade back in from LOD2 (R8.4: the worst pop in the 80 km/h drive).
      const trees = stems.length
        ? buildVegetation(stems, {
            lod:
              pinnedTreeLod ??
              (chunk.lod === 0 && treeBounds && Number.isFinite(treeFocus.x)
                ? treeLodFor(treeFocus, treeBounds, 2)
                : 2),
            library: treeLibrary,
            // R8/R9: dither between detail levels instead of popping.
            crossFadeMs: hardware && !lodFadeOff ? TREE_CROSS_FADE_MS : 0,
            // Software rendering skips tree shadows; hardware casts from LOD0
            // and from the cheaper LOD1 proxy, so shadows outlive the 50 m swap.
            shadowMaxLod: hardware ? 1 : -1,
          })
        : undefined;
      if (trees) {
        group.add(trees.group);
        if (lodEvents.enabled) reportTrees(`tree-attach:${trees.lod}`, trees);
        treeCount += trees.stats.instances;
        streetTreeCount += streetTrees.length;
        treesDirty = true;
      }
      const streetLamps = inventory && lampModels?.build(inventory.lamps, chunk, terrain, walls);
      if (streetLamps) {
        group.add(streetLamps.group);
        streetLampCount += streetLamps.count;
      }
      if (group.children.length) {
        treesDirty = true;
        scene.add(group);
        tiles.set(chunk.id, {
          group,
          landmark,
          statue,
          piers,
          trees,
          bounds: chunk.bounds,
          treeBounds,
          near: chunk.lod === 0,
          streetTrees: streetTrees.length,
          streetLamps,
          inventory,
        });
      }
      return [landmark?.group, statue?.solid, piers?.group].filter((part) => part !== undefined);
    },
    detach(id: ChunkId) {
      const tile = tiles.get(id);
      if (!tile) return;
      scene.remove(tile.group);
      if (id === archTile) {
        archDetail = undefined;
        advanceArchFade = undefined;
      }
      if (tile.landmark) disposeLandmark(tile.landmark);
      tile.statue?.dispose();
      tile.piers?.dispose();
      if (tile.furniture) disposePracaFurniture(tile.furniture);
      if (tile.trees) {
        if (lodEvents.enabled) reportTrees(`tree-detach:${tile.trees.lod}`, tile.trees);
        treeCount -= tile.trees.stats.instances;
        streetTreeCount -= tile.streetTrees;
        disposeVegetation(tile.trees);
      }
      if (tile.streetLamps) {
        streetLampCount -= tile.streetLamps.count;
        tile.streetLamps.dispose();
      }
      tiles.delete(id);
    },
    dispose() {
      treeLibrary.dispose();
      lampModels?.dispose();
    },
    visitStreetProps(focus: Vec2, reach: number, visit: (object: Object3D) => void) {
      // The Praça batch spans four chunks, owned by the arch tile.
      tiles.get(archTile)?.furniture?.group.children.forEach(visit);
      for (const { bounds, trees, streetLamps } of tiles.values()) {
        if (tileDistanceSquared(focus, bounds) > reach ** 2) continue;
        if (streetLamps?.group.visible) streetLamps.group.children.forEach(visit);
        if (trees?.group.visible) trees.group.children.forEach(visit);
      }
    },
    visitLights(add: (lamp: Vec3) => void) {
      for (const tile of tiles.values()) {
        tile.pools?.forEach(add);
        if (tile.near) tile.streetLamps?.lights.forEach(add);
      }
    },
    pinTreeLod(lod?: 0 | 1 | 2) {
      pinnedTreeLod = lod;
      treesDirty = true;
    },
    updateVegetation(focus: Vec2) {
      const now = performance.now();
      for (const trees of fadingTrees) {
        trees.stepFade(now);
        if (!trees.fading) fadingTrees.delete(trees);
      }
      if (!treesDirty && Math.hypot(focus.x - treeFocus.x, focus.z - treeFocus.z) < 10) return;
      treesDirty = false;
      treeFocus = { x: focus.x, z: focus.z };
      for (const { trees, treeBounds, near, streetLamps, bounds } of tiles.values()) {
        // At this range the pole width projects to less than one pixel.
        // Keep the entire batch while any part of its tile is close.
        if (streetLamps)
          streetLamps.group.visible =
            tileDistanceSquared(focus, bounds) < (streetLamps.group.visible ? 265 : 240) ** 2;
        if (!near || !trees || !treeBounds) continue;
        const lod = pinnedTreeLod ?? treeLodFor(focus, treeBounds, trees.lod);
        if (lod === trees.lod) continue;
        const from = trees.lod;
        trees.setLod(lod, now);
        if (trees.fading) fadingTrees.add(trees);
        if (lodEvents.enabled) reportTrees(`tree:${from}>${lod}`, trees);
      }
    },
    update(daylight: number) {
      if (advanceArchFade?.()) advanceArchFade = undefined;
      if (archDetail && archScale !== lodScale()) {
        archScale = lodScale();
        setSculptDetail(archDetail, archScale);
      }
      lampGlow = 1 - daylight;
      lampModels?.setGlow(lampGlow);
      const praca = tiles.get(archTile);
      if (praca && !praca.furniture && plazaTiles.every((id) => streamer.loaded.has(id))) {
        const layout = pracaFurnitureLayout({ ...PRACA_PLAZA, arch });
        const mappedLamps = plazaTiles.flatMap((id) => tiles.get(id)?.inventory?.lamps ?? []);
        const lamps = layout.lamps?.filter(({ x, z }) =>
          mappedLamps.every(([lampX, lampZ]) => (x - lampX) ** 2 + (z - lampZ) ** 2 > 6 ** 2),
        );
        praca.furniture = buildPracaFurniture(
          { ...layout, lamps },
          {
            sampler: terrain,
            lampGlow,
          },
        );
        praca.group.add(praca.furniture.group);
        praca.pools = (lamps ?? []).map(({ x, z }) => ({
          x,
          y: terrain.getHeightAt(x, z) ?? 4,
          z,
        }));
      }
      praca?.furniture?.setLampGlow(lampGlow);
      tiles.get(statueTile)?.statue?.setNight(floodlightLevel(daylight));
      const flood = floodlightLevel(daylight);
      for (const id of [archTile, belemTile]) {
        const materials = tiles.get(id)?.landmark?.materials;
        if (!materials) continue;
        materials.stone.emissiveIntensity = flood * 0.26;
        materials.carved.emissiveIntensity = flood * 0.3;
      }
      return {
        arch: praca?.landmark?.group.position.y,
        belem: tiles.get(belemTile)?.landmark?.group.position.y,
        statue: tiles.get(statueTile)?.statue?.group.position.y,
        trees: treeCount,
        lamps: streetLampCount + (praca?.furniture?.stats.lamps ?? 0),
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
  alfama: {
    position: { x: 533.167, y: 0, z: -524.114 },
    // Face the Tagus and keep the parked car clear of the tree to the north.
    heading: -2.0,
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
