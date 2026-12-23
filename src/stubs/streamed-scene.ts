import { createSignalControl } from "./lisbon-signal-control";
import { createBuildingMassingMaterial } from "../world/buildings";
import { createFrontages, type Front } from "./lisbon-frontages";
import {
  Color,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { BoundsXZ, ChunkId, Vec2, WorldChunk } from "../contracts";
import type { ChunkBuildingsStats, NameBoard, RoofItem } from "../world/buildings";
import { TagusEnvironment, createSoftwareOcclusionCuller } from "../world/env";
import { installStreamHaze } from "../world/env/stream-haze";
import { buildRoadMeshes, type RoadMeshes } from "../world/roads";
import {
  HARDWARE_HAZE,
  SOFTWARE_HAZE,
  createChunkStreamer,
  createFetchChunkLoader,
  loadChunkManifest,
  streamingBudget,
} from "../world/streaming";
import { createTerrainSampler, createTerrainSplatMaterial } from "../world/terrain";
import { createLisbonBuildingMaterial } from "./lisbon-style";
import type { createStreetPhysics } from "./lisbon-motion";
import { createLisbonDetails, prepareLisbonLandmarkChunk, scenicStarts } from "./lisbon-landmarks";
import type { MappedTurn } from "./lisbon-road-map";
import { createSignalTile } from "./lisbon-signals";
import { loadStreetInventory, type StreetInventoryTile } from "./lisbon-street-inventory";
import { addPracaPaving, loadPracaPaving } from "./lisbon-plaza";
import type { TileGeometry } from "./tile-build";
import { loadCutStreets } from "./lisbon-cut-streets";
import { createTileBuilder } from "./tile-builder";
import { createTileTurns } from "./tile-turns";
import { enableSoftwareVertexLighting } from "../world/env/software-lighting";
import {
  createSoftwareSurfaceMaterial,
  installSoftwareShaderChunks,
  setSoftwareSurfaceLight,
  setSoftwareVerticalLight,
  softenSoftwareMaterials,
} from "./software-materials";

function createSoftwareBuildingMaterial() {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.name = "lisbon:painted-masonry-software";
  return enableSoftwareVertexLighting(material);
}

/** Road surfaces are flat: software multiplies their vertex colours by the up-facing irradiance. */
function softenRoadMaterials(roads: RoadMeshes) {
  for (const child of roads.group.children) {
    if (!(child instanceof Mesh) || Array.isArray(child.material)) continue;
    const source = child.material;
    const name = source.name;
    let replacement: ReturnType<typeof createSoftwareSurfaceMaterial> | undefined;
    if (name === "road-surface")
      replacement = createSoftwareSurfaceMaterial({ vertexColors: true }, new Color(0xffffff));
    else if (name === "road-markings")
      replacement = createSoftwareSurfaceMaterial(
        { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 },
        new Color(0xf2efe2),
      );
    else if (name === "road-kerbs")
      replacement = createSoftwareSurfaceMaterial({ side: DoubleSide }, new Color(0x9c988f));
    else if (name === "roundabout-islands")
      replacement = createSoftwareSurfaceMaterial({}, new Color(0x43583b));
    if (!replacement) continue;
    replacement.name = `${name}-software`;
    child.material = replacement;
    source.dispose();
  }
}

/** Nothing in a tile moves, so its matrices are worked out once. */
function freeze(root: Object3D) {
  root.traverse((part) => {
    part.updateMatrix();
    part.matrixAutoUpdate = false;
  });
  root.updateMatrixWorld(true);
}

function solid(name: string, geometry: BufferGeometry, material: Material, castShadow: boolean) {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}
import { prepareLandmarkChunk } from "../world/landmarks/lisbon/registry";

export async function createStreamedScene(
  scene: Scene,
  renderer: WebGLRenderer,
  real = false,
  physics?: ReturnType<typeof createStreetPhysics>,
  software = false,
) {
  const manifestUrl = `${import.meta.env.BASE_URL}${real ? "lisbon" : "world"}/manifest.json`;
  const manifest = await loadChunkManifest(manifestUrl);
  if (
    real &&
    (!manifest.sources.some(({ name }) => name === "OpenStreetMap") ||
      !manifest.sources.some(({ name }) => name.includes("Copernicus")))
  ) {
    throw new Error("The Lisbon manifest is missing OSM or Copernicus provenance");
  }
  const resolvedManifestUrl = new URL(manifestUrl, location.href);
  const roadGraphUrl = new URL(manifest.roadGraphUrl, resolvedManifestUrl).href;
  const streetInventoryReady = real ? loadStreetInventory(resolvedManifestUrl) : undefined;
  const pracaPavingReady = real ? loadPracaPaving(resolvedManifestUrl) : undefined;
  const roadMetadata = {
    restrictedWays: new Set<string>(),
    gradeCheckedElevatedWays: new Set<string>(),
    mappedWidths: new Map<string, number>(),
    noLaneMarkings: new Set<string>(),
    directionalLanes: new Map<string, { forward: number; reverse: number }>(),
    signals: {} as Record<string, readonly Vec2[]>,
    turns: [] as readonly MappedTurn[],
  };
  if (real) {
    const response = await fetch(new URL("road-metadata.json", resolvedManifestUrl));
    if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
      const metadata = (await response.json()) as {
        restrictedWays: string[];
        gradeCheckedElevatedWays: string[];
        mappedWidths?: [string, number][];
        noLaneMarkings?: string[];
        directionalLanes?: [string, { forward: number; reverse: number }][];
        signals?: Record<string, readonly Vec2[]>;
        turns?: MappedTurn[];
      };
      roadMetadata.restrictedWays = new Set(metadata.restrictedWays);
      roadMetadata.gradeCheckedElevatedWays = new Set(metadata.gradeCheckedElevatedWays);
      roadMetadata.mappedWidths = new Map(metadata.mappedWidths);
      roadMetadata.noLaneMarkings = new Set(metadata.noLaneMarkings);
      roadMetadata.directionalLanes = new Map(metadata.directionalLanes);
      roadMetadata.signals = metadata.signals ?? {};
      roadMetadata.turns = metadata.turns ?? [];
    }
  }
  const tileBuilder = createTileBuilder(real, resolvedManifestUrl);
  const [streetInventory, pracaPaving, cutStreets] = await Promise.all([
    streetInventoryReady,
    pracaPavingReady,
    real ? loadCutStreets(resolvedManifestUrl) : undefined,
  ]);
  const tileInventory = new WeakMap<WorldChunk, StreetInventoryTile>();
  const tileGeometry = new WeakMap<WorldChunk, TileGeometry>();
  const tileTurns = createTileTurns();
  const loadChunk = createFetchChunkLoader(manifestUrl);
  /** The streamer keeps showing the old tile until this one is ready to swap in. */
  async function prepareTile(chunk: WorldChunk, signal: AbortSignal) {
    const geometry = await tileBuilder.build(chunk, streamer.loaded);
    tileGeometry.set(chunk, geometry);
    await tileTurns.wait(signal);
    return chunk;
  }
  // Software rasterizers never pay for a shadow map, even if something enabled it earlier.
  if (software) renderer.shadowMap.enabled = false;
  const occlusion = software && real ? createSoftwareOcclusionCuller(renderer) : undefined;
  if (software && real) {
    const beforeSceneRender = scene.onBeforeRender;
    scene.onBeforeRender = (activeRenderer, activeScene, activeCamera) => {
      beforeSceneRender.call(
        scene,
        activeRenderer,
        activeScene,
        activeCamera,
        undefined as never,
        undefined as never,
        undefined as never,
      );
      softenSoftwareMaterials(scene);
      occlusion?.onBeforeRender(activeCamera);
    };
  }
  const hardwareShadows = !software && renderer.shadowMap.enabled;
  const streamer = createChunkStreamer({
    manifest,
    loader: real
      ? async (entry, lod, signal) => {
          const [original, inventory] = await Promise.all([
            loadChunk(entry, lod, signal),
            streetInventory?.getTile(entry.id, signal),
          ]);
          const chunk = addPracaPaving(
            prepareLandmarkChunk(prepareLisbonLandmarkChunk(original)),
            pracaPaving,
          );
          if (inventory) tileInventory.set(chunk, inventory);
          return prepareTile(chunk, signal);
        }
      : async (entry, lod, signal) => prepareTile(await loadChunk(entry, lod, signal), signal),
    concurrency: real && !hardwareShadows ? 2 : 4,
    // Hardware GPUs stream farther so the skyline reads across the valley.
    // Software rasterizers keep the smaller streaming budget.
    ...(streamingBudget(real, hardwareShadows) ?? {}),
  });
  if (real) installStreamHaze(hardwareShadows ? HARDWARE_HAZE : SOFTWARE_HAZE);
  if (software) installSoftwareShaderChunks();
  const terrain = createTerrainSampler(streamer.loaded);
  const details = real
    ? createLisbonDetails(scene, terrain, streamer, !!streetInventory)
    : undefined;
  const groundMaterial = createTerrainSplatMaterial(
    real
      ? {
          pracaPaving: !!pracaPaving,
          software,
          palette: {
            asphalt: "#3e4042",
            calcada: "#c3b8a3",
            grass: "#6a8546",
            forest: "#4b5f37",
            dirt: "#b4a17d",
          },
        }
      : {},
  );
  const buildingStyle = real && !software ? createLisbonBuildingMaterial() : undefined;
  const night = buildingStyle?.night ?? { value: 0 };
  // Night fill: moonlit sky above, warm sodium bounce from lamps and windows below.
  const streetSky = new Color("#4a5c86");
  const streetGround = new Color("#d98a4c");
  const glowTint = new Color();
  const softwareRoadLight = new Color();
  const softwareVerticalLight = new Color();
  const streetGlow =
    real && !software ? new HemisphereLight(streetSky, streetGround, 0) : undefined;
  if (streetGlow) {
    streetGlow.name = "lisbon-street-glow";
    scene.add(streetGlow);
  }
  const updateFronts = buildingStyle && createFrontages(scene, buildingStyle.night);
  const buildingMaterial =
    buildingStyle?.material ??
    (real ? createSoftwareBuildingMaterial() : createBuildingMassingMaterial());
  const environment = real
    ? new TagusEnvironment(scene, {
        renderer,
        shadows: hardwareShadows,
        skyRadius: 1450,
        utcOffsetHours: 1,
        shoreField: software ? false : { cellSize: 10 },
        rain: software ? false : undefined,
        software,
        minimumFogDensity: hardwareShadows ? 0.00125 : 0.0018,
      })
    : undefined;
  if (environment) {
    const { start, end } = hardwareShadows ? HARDWARE_HAZE : SOFTWARE_HAZE;
    environment.waterUniforms.uStreamHaze.value.set(start, end);
  }
  /** Street and City views need very different shadow reach and haze. */
  function setAerial(aerial: boolean) {
    if (!environment) return;
    environment.hazeScale = aerial ? 0.42 : 1;
    if (!hardwareShadows || !environment.sunLight.castShadow) return;
    const shadow = environment.sunLight.shadow;
    const radius = aerial ? 300 : 72;
    environment.shadowLead = aerial ? 250 : 38;
    shadow.camera.left = shadow.camera.bottom = -radius;
    shadow.camera.right = shadow.camera.top = radius;
    shadow.normalBias = aerial ? 0.16 : 0.036;
    shadow.camera.updateProjectionMatrix();
  }
  if (environment?.sunLight.castShadow) {
    // A smaller, live frustum resolves moving limbs and balcony shadows.
    // Software keeps a wider static cache updated by main.ts.
    renderer.shadowMap.autoUpdate = hardwareShadows;
    const radius = 140;
    const shadow = environment.sunLight.shadow;
    const size = hardwareShadows ? 2048 : 1024;
    shadow.mapSize.set(size, size);
    shadow.camera.left = shadow.camera.bottom = -radius;
    shadow.camera.right = shadow.camera.top = radius;
    shadow.camera.far = 2600;
    shadow.bias = hardwareShadows ? -0.000012 : -0.00009;
    shadow.normalBias = 0.15;
    shadow.intensity = 0.84;
    shadow.camera.updateProjectionMatrix();
    setAerial(false);
  }
  const tiles = new Map<
    ChunkId,
    {
      group: Group;
      ground: Mesh;
      roads?: RoadMeshes;
      buildings?: { readonly geometry: BufferGeometry; readonly stats: ChunkBuildingsStats };
      fronts?: Front[];
      items?: RoofItem[];
      boards?: NameBoard[];
      signals?: ReturnType<typeof createSignalTile>;
    }
  >();
  const signalControl = createSignalControl(real ? roadMetadata.signals : {});
  let buildingCount = 0;
  let pitchedRoofCount = 0;
  let signalCount = 0;
  let revision = 0;
  let compile: ((root: Object3D) => Promise<unknown> | undefined) | undefined;

  function buildRoads(chunk: WorldChunk): RoadMeshes {
    const near = !real || chunk.lod === 0;
    const roads = buildRoadMeshes(chunk, {
      terrain,
      augustaPaving: real,
      markings: near,
      junctionMarkings: near,
      useSerializedBridgeProfile: real,
      gradeCheckedElevatedWays: roadMetadata.gradeCheckedElevatedWays,
      mappedWidths: roadMetadata.mappedWidths,
      noLaneMarkings: roadMetadata.noLaneMarkings,
      kerbs: near,
      sampleStep: near ? 5 : 10,
      beyond: cutStreets?.(chunk.id),
    });
    if (software) {
      softenRoadMaterials(roads);
      roads.group.traverse((part) => {
        if (part instanceof Mesh) part.renderOrder = -1;
      });
    }
    return roads;
  }

  /** Tiles whose junctions reach onto ground that was still missing, and which ground. */
  const unsettled = new Map<ChunkId, Set<ChunkId>>();
  const resettle: ChunkId[] = [];
  function groundMissing(chunk: WorldChunk): Set<ChunkId> {
    const missing = new Set<ChunkId>();
    for (const { points } of cutStreets?.(chunk.id) ?? [])
      for (const { x, z } of points) {
        const id: ChunkId = `${Math.floor(x / 250)},${Math.floor(z / 250)}`;
        if (id !== chunk.id && !tiles.has(id)) missing.add(id);
      }
    return missing;
  }
  /** Lays a tile's streets again now that the ground beside it is known. */
  function settleRoads(id: ChunkId) {
    const chunk = streamer.loaded.get(id);
    const tile = tiles.get(id);
    if (!chunk || !tile?.roads) return;
    const roads = buildRoads(chunk);
    tile.group.remove(tile.roads.group);
    tile.roads.dispose();
    tile.roads = roads;
    tile.group.add(roads.group);
    freeze(roads.group);
    revision++;
  }

  function addTile(chunk: WorldChunk) {
    const built = tileGeometry.get(chunk);
    if (!built) throw new Error(`Tile ${chunk.id} arrived without its geometry`);
    tileGeometry.delete(chunk);
    const { buildings, fronts, items, boards } = built;
    const ground = solid(
      `terrain:${chunk.id}:lod${chunk.lod}`,
      built.ground,
      groundMaterial,
      !real,
    );
    if (software) ground.renderOrder = 4;

    const roads = chunk.roads.length ? buildRoads(chunk) : undefined;
    const group = new Group();
    signalControl.addTile(chunk.id, chunk.roads);
    const signals = real
      ? createSignalTile(
          roadMetadata.signals[chunk.id] ?? [],
          terrain,
          chunk.roads,
          roadMetadata.mappedWidths,
          signalControl.aspectOf,
        )
      : undefined;
    if (signals) {
      group.add(signals.group);
      signalCount += signals.count;
    }
    group.add(ground);
    if (roads) group.add(roads.group);
    if (buildings) {
      const mesh = solid(
        `buildings:${chunk.id}:lod${chunk.lod}`,
        buildings.geometry,
        buildingMaterial,
        true,
      );
      mesh.visible = buildings.stats.triangles > 0;
      if (software) mesh.renderOrder = -2;
      group.add(mesh);
      buildingCount += buildings.stats.accepted;
      pitchedRoofCount += buildings.stats.pitchedRoofs;
    }
    tiles.set(chunk.id, {
      group,
      ground,
      roads,
      buildings,
      signals,
      fronts,
      items,
      boards,
    });
    const { rows, columns } = chunk.terrain.heightmap;
    const placed = scene.children.length;
    const landmark = details?.attach(chunk, tileInventory.get(chunk));
    const arrivals = [group, ...scene.children.slice(placed)];
    physics?.add(
      chunk.id,
      ground.geometry,
      (rows - 1) * (columns - 1) * 6,
      buildings?.geometry,
      landmark?.landmark,
      roads?.elevatedDriveSurface,
      landmark?.galleries,
    );
    for (const arrival of arrivals) {
      freeze(arrival);
      // A shader nobody has used yet would hold up the frame that first draws it.
      const ready = compile?.(arrival);
      if (!ready) continue;
      arrival.visible = false;
      void ready.finally(() => {
        arrival.visible = true;
        revision++;
      });
    }
    scene.add(group);
    const missing = groundMissing(chunk);
    if (missing.size) unsettled.set(chunk.id, missing);
    else unsettled.delete(chunk.id);
    for (const [id, waiting] of unsettled) {
      if (!waiting.delete(chunk.id) || waiting.size) continue;
      unsettled.delete(id);
      if (tileTurns.open) settleRoads(id);
      else resettle.push(id);
    }
    if (chunk.water.length) environment?.attachChunk(chunk);
    revision++;
  }

  streamer.onLoad(addTile);
  streamer.onUnload(({ id }) => {
    const tile = tiles.get(id);
    if (!tile) return;
    scene.remove(tile.group);
    physics?.remove(id);
    details?.detach(id);
    occlusion?.releaseDetached(scene);
    signalControl.removeTile(id);
    tile.ground.geometry.dispose();
    environment?.detachChunk(id);
    tile.roads?.dispose();
    if (tile.signals) {
      signalCount -= tile.signals.count;
      tile.signals.dispose();
    }
    if (tile.buildings) {
      tile.buildings.geometry.dispose();
      buildingCount -= tile.buildings.stats.accepted;
      pitchedRoofCount -= tile.buildings.stats.pitchedRoofs;
    }
    tiles.delete(id);
    unsettled.delete(id);
    revision++;
  });
  streamer.onError((error, entry) => console.warn(`Could not load tile ${entry.id}`, error));

  function captureRoadSurface(bounds: BoundsXZ, size = 512) {
    const width = bounds.maxX - bounds.minX;
    const depth = bounds.maxZ - bounds.minZ;
    if (
      ![width, depth, bounds.minX, bounds.minZ].every(Number.isFinite) ||
      width <= 0 ||
      depth <= 0
    ) {
      throw new Error("Road capture bounds must have positive dimensions");
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(2048, Math.max(32, Math.round(size)));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is unavailable");
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    const px = (x: number) => ((x - bounds.minX) / width) * canvas.width;
    const pz = (z: number) => ((z - bounds.minZ) / depth) * canvas.height;
    for (const tile of tiles.values()) {
      const geometry = tile.roads?.surface.geometry;
      const box = geometry?.boundingBox;
      if (
        !geometry ||
        !box ||
        box.max.x < bounds.minX ||
        box.min.x > bounds.maxX ||
        box.max.z < bounds.minZ ||
        box.min.z > bounds.maxZ
      )
        continue;
      const vertices = geometry.getAttribute("position");
      context.beginPath();
      for (let i = 0; i + 2 < vertices.count; i += 3) {
        context.moveTo(px(vertices.getX(i)), pz(vertices.getZ(i)));
        context.lineTo(px(vertices.getX(i + 1)), pz(vertices.getZ(i + 1)));
        context.lineTo(px(vertices.getX(i + 2)), pz(vertices.getZ(i + 2)));
        context.closePath();
      }
      context.fill();
    }
    return canvas.toDataURL("image/png");
  }
  return {
    streamer,
    terrain,
    details,
    scenicStarts,
    sources: [...manifest.sources, ...(streetInventory?.sources ?? [])],
    roadGraphUrl,
    roadMetadata,
    captureRoadSurface,
    environment,
    occlusion,
    setAerial,
    tileTurns,
    /** Releases software renderer resources such as occlusion queries. */
    dispose() {
      occlusion?.dispose();
    },
    /** Has shaders of arriving tiles built before the tiles are shown. */
    compileWith(compiler: (root: Object3D) => Promise<unknown> | undefined) {
      compile = compiler;
    },
    signalControl,
    /** Advances every loaded signal to the given simulation time. */
    updateSignals(elapsedSeconds: number) {
      signalControl.setTime(elapsedSeconds);
      for (const { signals } of tiles.values()) signals?.update();
    },
    updateBuildingLight(focus: Vec2, daylight: number, sunset = 0) {
      const id = resettle.shift();
      if (id) settleRoads(id);
      occlusion?.update(scene);
      if (buildingStyle) updateFronts?.(focus, revision, tiles);
      night.value = Math.max(0, 1 - daylight) ** 2;
      const glow = 1.1 * Math.max(0, 1 - daylight) ** 0.85 + 0.75 * sunset;
      if (streetGlow) streetGlow.intensity = glow;
      if (software && environment && glow > 0.001) {
        const hemi = environment.hemisphere;
        const base = Math.max(0, hemi.intensity);
        const total = base + glow;
        const mix = glow / total;
        const keep = base / total;
        hemi.color.multiplyScalar(keep).add(glowTint.copy(streetSky).multiplyScalar(mix));
        hemi.groundColor.multiplyScalar(keep).add(glowTint.copy(streetGround).multiplyScalar(mix));
        hemi.intensity = total;
      }
      if (software && environment) {
        const sunUp =
          Math.max(0, environment.state.sunDirection.y) * environment.sunLight.intensity;
        softwareRoadLight
          .copy(environment.sunLight.color)
          .multiplyScalar(sunUp)
          .add(
            glowTint
              .copy(environment.hemisphere.color)
              .multiplyScalar(environment.hemisphere.intensity),
          )
          .add(
            glowTint.copy(environment.ambient.color).multiplyScalar(environment.ambient.intensity),
          )
          .multiplyScalar(1 / Math.PI);
        setSoftwareSurfaceLight(softwareRoadLight);
        const direction = environment.state.sunDirection;
        const sunDotVertical = Math.hypot(direction.x, direction.z) / Math.PI;
        softwareVerticalLight
          .copy(environment.ambient.color)
          .multiplyScalar(environment.ambient.intensity)
          .add(
            glowTint
              .copy(environment.hemisphere.color)
              .add(environment.hemisphere.groundColor)
              .multiplyScalar(environment.hemisphere.intensity * 0.5),
          )
          .add(
            glowTint
              .copy(environment.sunLight.color)
              .multiplyScalar(environment.sunLight.intensity * sunDotVertical),
          )
          .multiplyScalar(1 / Math.PI);
        setSoftwareVerticalLight(softwareVerticalLight);
      }
      return night.value;
    },
    get revision() {
      return revision;
    },
    get buildingCount() {
      return buildingCount;
    },
    get pitchedRoofCount() {
      return pitchedRoofCount;
    },
    get signalCount() {
      return signalCount;
    },
  };
}
