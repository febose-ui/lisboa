import { refreshTextureSampling } from "../rendering/texture-factory";
import { createProgramRetention } from "../rendering/program-retention";
import { reportLodSwitch } from "../rendering/lod-events";
import { createStreetClusters } from "../rendering/street-clusters";
import { reflectInRiver } from "../rendering/river-reflection";
import {
  GRAPHICS_PRESETS,
  rainDrops,
  streamingDistances,
  type ResolvedPreset,
} from "../game/graphics-presets";
import { createStreetLighting } from "./lisbon-lamp-pools";
import type { Wall } from "../game/wall-visibility";
import { tileDistanceSquared } from "../game/active-tiles";
import { createFrameInstallation } from "../world/streaming/frame-installation";
import { chunkVisibilityBox } from "../world/streaming/chunk-visibility";
import {
  Box3,
  type BufferGeometry,
  Frustum,
  Group,
  Matrix4,
  Vector3,
  type Camera,
  type Object3D,
  type InstancedMesh,
  type Mesh,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { BoundsXZ, ChunkId, Vec2, WorldChunk } from "../contracts";
import { chunkIdAt } from "../contracts";
import {
  buildChunkBuildings,
  createBuildingMassingMaterial,
  type BuiltChunkBuildings,
} from "../world/buildings";
import { createBuildingImpostors } from "../world/buildings/impostors";
import { TagusEnvironment } from "../world/env";
import { buildRoadMeshes, createRoadMaterials, roadProfile, type RoadMeshes } from "../world/roads";
import { createChunkStreamer, createFetchChunkLoader, loadChunkManifest } from "../world/streaming";
import { createWorkerChunkLoader } from "../world/streaming/worker-loader";
import {
  buildTerrainMesh,
  createTerrainDetailTexture,
  createTerrainSampler,
  createTerrainSplatMaterial,
  createSplatContext,
  disposeTerrainSplatMaterial,
  createGroundProbe,
  type SplatContext,
} from "../world/terrain";
import { behindTerrain } from "../world/terrain/horizon";
import {
  addLisbonFacadeCoordinates,
  buildingDistrictStyle,
  createLisbonBuildingMaterial,
  surveyedBuildingPaint,
} from "./lisbon-style";
import { createLisbonGrass } from "./lisbon-grass";
import { createStreetLife } from "./lisbon-streets";
import { createLisbonStonework } from "./lisbon-stonework";
import type { createStreetPhysics } from "./lisbon-motion";
import { createLisbonDetails, prepareLisbonLandmarkChunk, scenicStarts } from "./lisbon-landmarks";
import { gradeChunk, loadRoadworks } from "./lisbon-roadworks";
import { setFoliageWind, windStrength } from "../world/props/foliage-material";
import { slidingFlashGate } from "../world/env/lightning";
import { MAX_FLASHES_PER_SECOND, reducedFlashing } from "../game/photosensitivity";
import type { MappedTurn } from "./lisbon-road-map";
import { createSignalTile, type SignalDisplay } from "./lisbon-signals";
import { loadStreetInventory, type StreetInventoryTile } from "./lisbon-street-inventory";
import { addPracaPaving, applyPracaMosaic, loadPracaPaving, pracaRoadMeshes } from "./lisbon-plaza";
import { createWetStreets } from "./lisbon-wet-streets";
import { prepareLandmarkChunk } from "../world/landmarks/lisbon/registry";
import { createEstuary } from "../world/landmarks/lisbon/estuary";
import { createSurfaceGrid } from "../vehicles/surface";
import { configureTexturePolicy } from "../rendering/texture-policy";
import stoneCells from "../vehicles/lisbon/surfaces.json";
import { asphaltGrip, surfaceGrip } from "../vehicles/grip";
import type { FootSurface } from "../audio";

export async function createStreamedScene(
  scene: Scene,
  renderer: WebGLRenderer,
  real = false,
  physics?: ReturnType<typeof createStreetPhysics>,
  options: { quality?: ResolvedPreset } = {},
) {
  let quality = options.quality ?? "high";
  // Reading each program's log waits for the driver on its first draw.
  renderer.debug.checkShaderErrors =
    import.meta.env.DEV || new URLSearchParams(location.search).has("qa");
  const programs = createProgramRetention(renderer);
  const textureAnisotropy = GRAPHICS_PRESETS[quality].textures.anisotropy;
  configureTexturePolicy({
    anisotropy: renderer.shadowMap.enabled
      ? Math.min(textureAnisotropy, renderer.capabilities.getMaxAnisotropy())
      : 1,
  });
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
  // `?roadworks=0` keeps the surveyed ground, for comparisons.
  const roadworksReady =
    real && new URLSearchParams(location.search).get("roadworks") !== "0"
      ? loadRoadworks(resolvedManifestUrl)
      : undefined;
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
  const [streetInventory, pracaPaving, roadworks] = await Promise.all([
    streetInventoryReady,
    pracaPavingReady,
    roadworksReady,
  ]);
  const tileInventory = new WeakMap<WorldChunk, StreetInventoryTile>();
  const workerLoader = real ? createWorkerChunkLoader(resolvedManifestUrl.href) : undefined;
  const loadChunk = workerLoader?.load ?? createFetchChunkLoader(manifestUrl);
  const frameInstallation = createFrameInstallation(() => GRAPHICS_PRESETS[quality].installationMs);
  const streamer = createChunkStreamer({
    manifest,
    beforeInstall: real && renderer.shadowMap.enabled ? frameInstallation.wait : undefined,
    loader: real
      ? async (entry, lod, signal) => {
          const [original, inventory, grading] = await Promise.all([
            loadChunk(entry, lod, signal),
            streetInventory?.getTile(entry.id, signal),
            roadworks?.around(entry.id),
          ]);
          const chunk = addPracaPaving(
            prepareLandmarkChunk(gradeChunk(prepareLisbonLandmarkChunk(original), grading)),
            pracaPaving,
          );
          if (inventory) tileInventory.set(chunk, inventory);
          return chunk;
        }
      : loadChunk,
    ...(real ? streamingDistances(quality, !renderer.shadowMap.enabled) : {}),
  });
  const terrain = createTerrainSampler(streamer.loaded);
  const details = real
    ? createLisbonDetails(
        scene,
        terrain,
        streamer,
        !!streetInventory,
        renderer.shadowMap.enabled,
        () => GRAPHICS_PRESETS[quality].lodMultiplier,
      )
    : undefined;
  const groundDetail = real ? createTerrainDetailTexture() : undefined;
  const settParallax = { value: GRAPHICS_PRESETS[quality].settParallax };
  const groundMaterial = createTerrainSplatMaterial(
    real
      ? {
          detailTexture: groundDetail,
          settParallax,
          palette: {
            asphalt: "#3e4042",
            calcada: "#aaa086",
            grass: "#6a8546",
            forest: "#4b5f37",
            dirt: "#b6ad98",
          },
        }
      : {},
  );
  if (pracaPaving) applyPracaMosaic(groundMaterial);
  const buildingStyle =
    groundDetail && createLisbonBuildingMaterial(groundDetail, renderer.shadowMap.enabled);
  const stonework = real && renderer.shadowMap.enabled ? createLisbonStonework(scene) : undefined;
  const streetLife = stonework
    ? createStreetLife(scene, terrain, roadMetadata.mappedWidths)
    : undefined;
  const buildingMaterial = buildingStyle?.material ?? createBuildingMassingMaterial();
  const distantMaterial = createBuildingMassingMaterial();
  const impostors = real ? createBuildingImpostors() : undefined;
  const roadMaterials = createRoadMaterials(real, groundDetail);
  const environment = real
    ? new TagusEnvironment(scene, {
        renderer,
        shadows: renderer.shadowMap.enabled,
        groundAlbedo(x, z) {
          const d = Math.hypot(x / 105, z / 98);
          return 0.28 + 0.24 * Math.max(0, Math.min(1, 2 - d));
        },
        rain: { drops: rainDrops("ultra") },
        skyRadius: 1450,
        utcOffsetHours: 1,
        shoreField: { cellSize: 10 },
        // Clear estuary visibility ≈ 9 km at two percent contrast. Weather adds mist.
        minimumFogDensity: 0.00038,
        flashGate: slidingFlashGate(MAX_FLASHES_PER_SECOND, reducedFlashing),
      })
    : undefined;
  const estuary = environment ? createEstuary(scene, environment.waterMaterial) : undefined;
  const setRainDensity = () =>
    environment?.rain?.object.geometry.setDrawRange(0, rainDrops(quality) * 2);
  setRainDensity();
  const wetStreets = environment && createWetStreets(environment);
  wetStreets?.apply(roadMaterials.surface, "road");
  wetStreets?.apply(groundMaterial, "terrain");
  const clusters = real ? createStreetClusters() : undefined;
  const lighting = real ? createStreetLighting() : undefined;
  lighting?.apply(roadMaterials.surface);
  lighting?.apply(groundMaterial);
  lighting?.apply(buildingMaterial, true);
  clusters?.apply(buildingMaterial);
  clusters?.apply(groundMaterial);
  clusters?.apply(roadMaterials.surface);
  if (environment?.sunLight.castShadow) {
    // A tight 280 m frustum at 2048² gives ~14 cm texels around the player.
    // main.ts re-renders it every 24 m of camera travel.
    const shadow = environment.sunLight.shadow;
    shadow.mapSize.set(
      GRAPHICS_PRESETS[quality].shadows.mapSize,
      GRAPHICS_PRESETS[quality].shadows.mapSize,
    );
    shadow.camera.left = shadow.camera.bottom = -140;
    shadow.camera.right = shadow.camera.top = 140;
    shadow.camera.far = 2600;
    shadow.bias = -0.00025;
    shadow.normalBias = 0.12;
    shadow.camera.updateProjectionMatrix();
  }
  const tiles = new Map<
    ChunkId,
    {
      group: Group;
      ground: Mesh;
      roads?: RoadMeshes;
      buildings?: BuiltChunkBuildings;
      impostors?: InstancedMesh;
      distantBounds?: Box3;
      visibilityBox?: Box3;
      terrainHidden?: boolean;
      signals?: ReturnType<typeof createSignalTile>;
      near: boolean;
    }
  >();
  const groundSurfaces = new WeakMap<WorldChunk, SplatContext>();
  function surfaceContext(chunk: WorldChunk) {
    let context = groundSurfaces.get(chunk);
    if (!context) {
      context = createSplatContext(chunk, {
        carriageway: (road) => {
          const way = /^(way\/\d+)/u.exec(road.id)?.[1];
          const profile = roadProfile(road, way ? roadMetadata.mappedWidths.get(way) : undefined);
          return {
            width: profile.width,
            surface: profile.surface === "path" ? "dirt" : profile.surface,
          };
        },
      });
      groundSurfaces.set(chunk, context);
    }
    return context;
  }
  const probes = new WeakMap<WorldChunk, ReturnType<typeof createGroundProbe>>();
  function surfaceWeights(point: Vec2) {
    const chunk = streamer.loaded.get(chunkIdAt(point));
    if (!chunk) return;
    let probe = probes.get(chunk);
    if (!probe) {
      probe = createGroundProbe(surfaceContext(chunk), chunk.bounds);
      probes.set(chunk, probe);
    }
    return probe(point.x, point.z);
  }
  const grass =
    real && renderer.shadowMap.enabled
      ? createLisbonGrass(scene, terrain, surfaceContext)
      : undefined;
  const setts = real ? createSurfaceGrid(stoneCells) : undefined;
  const mappedStone = { asphalt: 0, calcada: 1 };
  function streetSurface(point: Vec2) {
    const weights = surfaceWeights(point);
    // Mapped setts override a generic asphalt road painted over the terrain.
    return weights && weights.asphalt > 0.5 && setts?.at(point.x, point.z) === "stone"
      ? mappedStone
      : weights;
  }
  function tyreGrip(point: Vec2, collider: number | undefined): number {
    const wet = environment?.state.wetness ?? 0;
    if (collider !== undefined && physics?.isDeck(collider)) return asphaltGrip(wet);
    const weights = streetSurface(point);
    return weights ? surfaceGrip(weights, wet) : asphaltGrip(wet);
  }
  function footSurface(point: Vec2): FootSurface {
    const weights = streetSurface(point);
    if (!weights) return "soft";
    if (weights.calcada >= 0.3 && weights.calcada >= weights.asphalt) return "calcada";
    return weights.asphalt >= 0.35 ? "asphalt" : "soft";
  }
  let buildingCount = 0;
  let pitchedRoofCount = 0;
  let signalCount = 0;
  let revision = 0;
  let shadowRevision = 0;
  let skylineRevision = -1;
  let occludedBuildings = 0;
  const horizonOrigin = new Vector3(Infinity, Infinity, Infinity);
  const viewProjection = new Matrix4();
  const frustum = new Frustum();

  /** R8.4 QA: the box a chunk swap can change, terrain plus its buildings. */
  function reportChunk(
    kind: string,
    ground: { geometry: BufferGeometry },
    buildings?: Box3 | null,
  ) {
    const box = ground.geometry.boundingBox;
    if (!box) return;
    reportLodSwitch(
      kind,
      Math.min(box.min.x, buildings?.min.x ?? Infinity),
      box.min.y,
      Math.min(box.min.z, buildings?.min.z ?? Infinity),
      Math.max(box.max.x, buildings?.max.x ?? -Infinity),
      Math.max(box.max.y + 40, buildings?.max.y ?? -Infinity),
      Math.max(box.max.z, buildings?.max.z ?? -Infinity),
    );
  }

  function addTile(chunk: WorldChunk) {
    // The streamer already selects the tile's height-grid resolution.
    const ground = buildTerrainMesh(chunk, groundMaterial, {
      lod: 0,
      skirt: 2.5,
      meshedRoads: real,
    });
    ground.name = `terrain:${chunk.id}:lod${chunk.lod}`;
    if (real) ground.castShadow = false;

    const near = !real || chunk.lod === 0;
    const roadChunk = pracaRoadMeshes(chunk, pracaPaving);
    const roads = roadChunk.roads.length
      ? buildRoadMeshes(roadChunk, {
          terrain,
          markings: near,
          junctionMarkings: !real,
          useSerializedBridgeProfile: real,
          gradeCheckedElevatedWays: roadMetadata.gradeCheckedElevatedWays,
          mappedWidths: roadMetadata.mappedWidths,
          noLaneMarkings: roadMetadata.noLaneMarkings,
          kerbs: near,
          sampleStep: near ? 6 : 12,
          materials: roadMaterials,
        })
      : undefined;
    const distant = near ? undefined : impostors?.build(chunk, terrain);
    const construction = distant?.chunk ?? chunk;
    const buildings = construction.buildings.length
      ? buildChunkBuildings(construction, near ? buildingMaterial : distantMaterial, {
          sampler: terrain,
          skipSeamWalls: false,
          pitchedRoofs: real && near,
          parcelRoofs: real && near,
          lod: near ? chunk.lod : 2,
          ...(real ? { paint: surveyedBuildingPaint } : {}),
          ...(buildingStyle && near ? { facadeStyle: buildingDistrictStyle } : {}),
        })
      : undefined;
    const group = new Group();
    const signals =
      real && near ? createSignalTile(roadMetadata.signals[chunk.id] ?? [], terrain) : undefined;
    if (signals) {
      group.add(signals.group);
      signalCount += signals.count;
    }
    reflectInRiver(ground);
    group.add(ground);
    if (roads) group.add(roads.group);
    if (roads && !near) roads.surface.receiveShadow = false;
    let walls: readonly Wall[] | undefined;
    if (buildings) {
      if (buildingStyle && near) {
        addLisbonFacadeCoordinates(buildings.geometry);
        walls = stonework?.add(chunk.id, chunk.bounds, buildings.geometry);
        if (walls?.length) streetLife?.add(chunk, walls);
      }
      if (!near) {
        buildings.mesh.castShadow = false;
        buildings.mesh.receiveShadow = false;
      }
      reflectInRiver(buildings.mesh);
      group.add(buildings.mesh);
      buildingCount += buildings.stats.accepted;
      pitchedRoofCount += buildings.stats.pitchedRoofs;
    }
    if (distant?.mesh) {
      reflectInRiver(distant.mesh);
      group.add(distant.mesh);
      buildingCount += distant.mesh.count;
    }
    const distantBounds = near ? undefined : new Box3();
    if (buildings?.geometry.boundingBox) distantBounds?.union(buildings.geometry.boundingBox);
    if (distant?.mesh?.boundingBox) distantBounds?.union(distant.mesh.boundingBox);
    tiles.set(chunk.id, {
      group,
      ground,
      roads,
      buildings,
      signals,
      impostors: distant?.mesh,
      distantBounds: distantBounds?.isEmpty() ? undefined : distantBounds,
      visibilityBox: chunkVisibilityBox(chunk.bounds),
      near,
    });
    const { rows, columns } = chunk.terrain.heightmap;
    const landmark = details?.attach(chunk, tileInventory.get(chunk), walls);
    physics?.add(
      chunk.id,
      ground.geometry,
      (rows - 1) * (columns - 1) * 6,
      buildings?.geometry,
      landmark,
      roads?.elevatedDriveSurface,
      distant?.colliders,
    );
    distant?.colliders?.dispose();
    scene.add(group);
    reportChunk("chunk-load", ground, buildings?.geometry.boundingBox ?? distantBounds);
    if (chunk.water.length) environment?.attachChunk(chunk);
    revision++;
    if (near || landmark) shadowRevision++;
  }

  streamer.onLoad(addTile);
  streamer.onUnload(({ id }) => {
    const tile = tiles.get(id);
    if (!tile) return;
    scene.remove(tile.group);
    reportChunk(
      "chunk-unload",
      tile.ground,
      tile.buildings?.geometry.boundingBox ?? tile.distantBounds,
    );
    physics?.remove(id);
    details?.detach(id);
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
    stonework?.remove(id);
    streetLife?.remove(id);
    if (tile.impostors) {
      buildingCount -= tile.impostors.count;
      tile.impostors.dispose();
    }
    tiles.delete(id);
    revision++;
    if (tile.near) shadowRevision++;
  });
  streamer.onError((error, entry) => console.warn(`Could not load tile ${entry.id}`, error));
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      streamer.dispose();
      workerLoader?.dispose();
      details?.dispose();
      estuary?.dispose();
      lighting?.dispose();
      clusters?.dispose();
      grass?.dispose();
      impostors?.dispose();
      buildingMaterial.dispose();
      stonework?.dispose();
      streetLife?.dispose();
      distantMaterial.dispose();
      roadMaterials.dispose();
      disposeTerrainSplatMaterial(groundMaterial);
      groundDetail?.dispose();
    }
  });

  function updateDistantVisibility(camera: Camera) {
    if (!real) return;
    programs.update();
    details?.updateVegetation(camera.position);
    if (details && environment)
      lighting?.update(
        camera.position,
        revision,
        Math.max(1 - environment.state.daylight, 0.42 * environment.state.sunset),
        details.visitLights,
      );
    if (details && environment)
      clusters?.update(
        camera.position,
        revision,
        Math.max(1 - environment.state.daylight, 0.42 * environment.state.sunset),
        environment.state.wetness,
        GRAPHICS_PRESETS[quality].localLights,
        details.visitLights,
      );
    grass?.update(
      camera.position,
      revision,
      GRAPHICS_PRESETS[quality].vegetationDensity,
      environment?.animationSeconds,
    );
    if (environment)
      setFoliageWind(
        environment.animationSeconds,
        windStrength(environment.state.precipitation, environment.state.cloudCover),
      );
    stonework?.update(camera.position);
    streetLife?.update(camera.position);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    if (environment) estuary?.update(camera, frustum, environment.state);
    const regenerate =
      revision !== skylineRevision ||
      Math.abs(horizonOrigin.y - camera.position.y) > 0.55 ||
      horizonOrigin.distanceToSquared(camera.position) > 2.4 ** 2;
    if (regenerate) {
      horizonOrigin.copy(camera.position);
      skylineRevision = revision;
      for (const tile of tiles.values()) tile.terrainHidden = undefined;
    }
    occludedBuildings = 0;
    for (const tile of tiles.values()) {
      // The renderer walks every child of a visible group even when each child
      // later fails its own frustum test. Test the conservative chunk volume
      // once here and hide the group, so out-of-view tiles cost one object
      // rather than every mesh, prop and road ribbon inside the tile.
      const tileInView = tile.visibilityBox ? frustum.intersectsBox(tile.visibilityBox) : true;
      tile.group.visible = tileInView;
      if (!tileInView) continue;
      // Terrain and roadway vertices are in world coordinates. Tight boxes
      // reject slivers that the default 250 m tile spheres overdraw.
      const groundBox = tile.ground.geometry.boundingBox;
      const roadBox = tile.roads?.surface.geometry.boundingBox;
      if (groundBox)
        tile.ground.visible =
          frustum.intersectsBox(groundBox) &&
          (tile.near || !stonework?.occludes(camera.position, groundBox));
      if (tile.roads && roadBox)
        tile.roads.surface.visible =
          frustum.intersectsBox(roadBox) &&
          (tile.near || !stonework?.occludes(camera.position, roadBox));
      const bounds = tile.distantBounds;
      if (!bounds) continue;
      const inView = frustum.intersectsBox(bounds);
      if (inView && tile.terrainHidden === undefined) {
        tile.terrainHidden = behindTerrain(
          camera.position,
          bounds,
          (point) => streamer.loaded.get(chunkIdAt(point))?.terrain.heightmap,
        );
      }
      const visible =
        inView && !tile.terrainHidden && !stonework?.occludes(camera.position, bounds);
      if (inView && !visible) occludedBuildings++;
      const shown = tile.buildings?.mesh.visible ?? tile.impostors?.visible;
      if (shown !== undefined && shown !== visible)
        reportLodSwitch(
          "cull",
          bounds.min.x,
          bounds.min.y,
          bounds.min.z,
          bounds.max.x,
          bounds.max.y,
          bounds.max.z,
        );
      if (tile.buildings) tile.buildings.mesh.visible = visible;
      if (tile.impostors) tile.impostors.visible = visible;
    }
  }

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
    get graphics() {
      return GRAPHICS_PRESETS[quality];
    },
    paceInstallation: frameInstallation.enable,
    setPreset(next: ResolvedPreset) {
      if (!real || next === quality) return;
      quality = next;
      settParallax.value = GRAPHICS_PRESETS[next].settParallax;
      setRainDensity();
      const anisotropy = Math.min(
        GRAPHICS_PRESETS[next].textures.anisotropy,
        renderer.capabilities.getMaxAnisotropy(),
      );
      configureTexturePolicy({ anisotropy: renderer.shadowMap.enabled ? anisotropy : 1 });
      refreshTextureSampling();
      void streamer.setDistances(streamingDistances(next, !renderer.shadowMap.enabled));
    },
    streamer,
    terrain,
    details,
    scenicStarts,
    sources: [...manifest.sources, ...(streetInventory?.sources ?? [])],
    roadGraphUrl,
    roadMetadata,
    tyreGrip,
    footSurface,
    captureRoadSurface,
    environment,
    lighting,
    clusters,
    updateDistantVisibility,
    visitStreetProps(eye: Vector3, centre: Vec2, visit: (object: Object3D) => void) {
      const reach = 14 + Math.hypot(eye.x - centre.x, eye.z - centre.z);
      details?.visitStreetProps(eye, reach, visit);
      streetLife?.visit(eye, visit);
      for (const [id, tile] of tiles) {
        if (!tile.signals) continue;
        const bounds = streamer.loaded.get(id)?.bounds;
        if (bounds && tileDistanceSquared(eye, bounds) <= reach ** 2)
          tile.signals.group.children.forEach(visit);
      }
    },
    updateSignals(display: (point: Vec2) => SignalDisplay | undefined, focus: Vec2) {
      for (const [id, tile] of tiles) {
        if (!tile.signals) continue;
        const bounds = streamer.loaded.get(id)?.bounds;
        if (!bounds) continue;
        const dx = Math.max(bounds.minX - focus.x, 0, focus.x - bounds.maxX);
        const dz = Math.max(bounds.minZ - focus.z, 0, focus.z - bounds.maxZ);
        if (Math.hypot(dx, dz) < 450) tile.signals.update(display);
      }
    },
    updateBuildingLight(daylight: number, sunDirection?: { x: number; y: number; z: number }) {
      wetStreets?.update(Math.max(0, 1 - daylight) ** 2);
      if (!buildingStyle) return 0;
      buildingStyle.night.value = Math.max(0, 1 - daylight) ** 2;
      if (sunDirection)
        buildingStyle.sun.value.set(sunDirection.x, sunDirection.y, sunDirection.z).normalize();
      return buildingStyle.night.value;
    },
    get revision() {
      return revision + (details?.revision ?? 0);
    },
    get shadowRevision() {
      return shadowRevision + (details?.revision ?? 0);
    },
    get workerDecoding() {
      return workerLoader?.active ?? false;
    },
    get occludedBuildings() {
      return occludedBuildings;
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
