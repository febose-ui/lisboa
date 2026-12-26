import { inspectPrograms } from "../rendering/program-registry";
import { coverTravel } from "./travel-reveal";
import { proceduralTextureInventory } from "../rendering/texture-factory";
import { renderProfile } from "../rendering/render-profile";
import { SKY_BALANCE } from "../rendering/sky-irradiance";
import { CLOUD_SHADOW_UNIFORMS } from "../rendering/cloud-shadows";
import { framePasses } from "../rendering/frame-counts";
import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";
import { Box3, Frustum, Matrix4, type Object3D, Raycaster, Vector2, Vector3 } from "three";
import { lodEvents, projectBox } from "../rendering/lod-events";
import { groundLanding } from "./ground-landing";
import { inspectSceneTexturePolicy } from "../rendering/texture-policy";
import { rgbaToLuma, TemporalStability } from "../rendering/temporal-stability";
import type { createRecovery } from "./recovery";
import type { createTravel } from "./travel";
import type { createVehicleInteraction } from "./vehicle-interaction";
import type { Characters } from "./characters";
import type { PhotoMode } from "./photo-mode";
import type { Weapons } from "./weapons";

export function installQA(
  runtime: GameRuntime,
  {
    recovery,
    actorPosition,
    selectMotor,
    restoreMissionCheckpoint,
    photoMode,
    weather,
    weapons,
    characters,
  }: {
    recovery: ReturnType<typeof createRecovery>;
    actorPosition: () => Vec3;
    selectMotor: ReturnType<typeof createVehicleInteraction>["selectMotor"];
    restoreMissionCheckpoint: ReturnType<typeof createTravel>["restoreMissionCheckpoint"];
    photoMode?: PhotoMode;
    weather?: { setMode: (mode: string) => void };
    weapons?: Weapons;
    characters?: Characters;
  },
) {
  const {
    play,
    world,
    camera,
    renderer,
    scene,
    streamer,
    contacts,
    landmarks,
    player,
    chase,
    terrain,
    clock,
    crowd,
    traffic,
    police,
    missions,
    transit,
    officers,
    districtHeat,
    garageSites,
    owned,
    starter,
    interiors,
    game,
    rig,
  } = runtime;
  if (!world) return;
  let hiddenMarkers: { object: Object3D; mask: number } | undefined;
  let cameraTrace: number[][] | undefined;
  let footTrace: number[][] | undefined;
  let tileTrace:
    | {
        width: number;
        height: number;
        tile: number;
        columns: number;
        rows: number;
        steps: number[];
        frames: number[][];
        /** Per frame: [visible meshes, loaded chunks]. */
        scene: number[][];
        /** LOD switches: [frame, kind, x0, y0, x1, y1] in buffer pixels, top-left origin. */
        lod: (string | number)[][];
        /** Quarter-size JPEG data URLs around LOD switches, by frame. */
        snapshots: Record<number, string>;
      }
    | undefined;
  const traceDirection = new Vector3();
  const traceViewProjection = new Matrix4();
  const traceLeft = new Vector3();
  const traceRight = new Vector3();
  const qaHost = window as Window & { __lisboaQA?: Record<string, unknown> };
  qaHost.__lisboaQA = {
    ...qaHost.__lisboaQA,
    captureRoadSurface: world.captureRoadSurface,
    /** The player's weapons: toggle(id), fire(), aim(on), reload(), state, stats, lastShot. */
    weapons,
    /** Playable characters: switchTo(id), states, activeId. */
    characters,
    photo: {
      enter: () => photoMode?.enter() ?? false,
      exit: () => photoMode?.exit() ?? false,
      capture: () => photoMode?.capture() ?? false,
      view: (eye: [number, number, number], look: [number, number, number]) =>
        photoMode?.view(eye, look),
      setHour: (hour: number) => photoMode?.setHour(hour),
      setFilter: (filter: string) => photoMode?.setFilter(filter),
      setWeather: (mode: string) => photoMode?.setWeather(mode),
      setDepthOfField: (settings: { focus?: number; aperture?: number }) =>
        photoMode?.setDepthOfField(settings),
      setFov: (fov: number) => photoMode?.setFov(fov),
      setInterfaceVisible: (visible: boolean) => photoMode?.setInterfaceVisible(visible),
      get state() {
        return photoMode?.state;
      },
    },
    /** The rendered camera's projection and world matrices (column-major). */
    cameraState() {
      camera.updateMatrixWorld();
      return {
        projection: camera.projectionMatrix.toArray(),
        world: camera.matrixWorld.toArray(),
      };
    },
    /** What the camera sees at a canvas fraction (0–1): object path, hit point and normal. */
    pick(fx: number, fy: number) {
      const raycaster = new Raycaster();
      raycaster.setFromCamera(new Vector2(fx * 2 - 1, 1 - fy * 2), camera);
      return raycaster
        .intersectObjects(scene.children, true)
        .filter((hit) => hit.object.visible)
        .slice(0, 3)
        .map((hit) => {
          const path: string[] = [];
          for (let o: Object3D | null = hit.object; o; o = o.parent) path.push(o.name || o.type);
          return {
            path: path.join(" < "),
            point: hit.point.toArray().map((v) => +v.toFixed(2)),
            normal: hit.face?.normal.toArray().map((v) => +v.toFixed(2)),
            distance: +hit.distance.toFixed(2),
          };
        });
    },
    /** Streaming queue/in-flight counters used by visual capture settle detection. */
    get streaming() {
      return "diagnostics" in streamer
        ? streamer.diagnostics
        : { inFlight: 0, queued: 0, loaded: streamer.loaded.size };
    },
    /** Renderer memory, program and render-pass counters for performance captures. */
    resetProfile() {
      const profiler = renderProfile(renderer);
      profiler?.gpu.reset();
      profiler?.cpuProfile.reset();
    },
    /** Serialised per-pass GPU timing over the next frames (stalls the pipeline). */
    measureGpuFenced(frames = 60) {
      return renderProfile(renderer)?.measureFenced(frames) ?? Promise.resolve(null);
    },
    /** Cheap per-frame trace without sorting the rolling GPU history. */
    frameWork() {
      return {
        cpu: renderProfile(renderer)?.frameWork(),
        programs: renderer.info.programs?.length ?? 0,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
    },
    cpuSummary() {
      return renderProfile(renderer)?.cpuProfile.summary();
    },
    rendererInfo() {
      return {
        profile: renderProfile(renderer)?.snapshot(),
        wetness: world?.environment?.state.wetness,
        memory: { ...renderer.info.memory },
        programs: renderer.info.programs?.length ?? 0,
        programRegistry: inspectPrograms(renderer),
        render: { ...renderer.info.render },
        passes: framePasses(renderer),
      };
    },
    /** Starts a lightning strike on the next storm frame; a frozen clock holds its peak. */
    strikeLightning() {
      world?.environment?.strikeLightning();
    },
    /** Light balance: every light's linear intensity plus the IBL scale. */
    lighting(balance?: { ibl?: number; hemisphere?: number; cloudShadows?: number }) {
      if (balance) Object.assign(SKY_BALANCE, balance);
      const lights: Record<string, unknown>[] = [];
      scene.traverse((object) => {
        const light = object as Object3D & {
          isLight?: boolean;
          intensity?: number;
          color?: { r: number; g: number; b: number };
          groundColor?: { r: number; g: number; b: number };
        };
        if (!light.isLight || !light.visible) return;
        const rgb = (c?: { r: number; g: number; b: number }) =>
          c && [c.r, c.g, c.b].map((v) => Math.round(v * 1000) / 1000);
        lights.push({
          type: light.type,
          name: light.name,
          intensity: light.intensity,
          color: rgb(light.color),
          ground: rgb(light.groundColor),
        });
      });
      return {
        lights,
        environment: Boolean(scene.environment),
        environmentIntensity: scene.environmentIntensity,
        exposure: renderer.toneMappingExposure,
        balance: { ...SKY_BALANCE },
        lightning: world?.environment?.state.lightning ?? 0,
        cloudShadow: {
          cover: CLOUD_SHADOW_UNIFORMS.lisboaCloudCover.value,
          strength: CLOUD_SHADOW_UNIFORMS.lisboaCloudShadow.value,
          time: CLOUD_SHADOW_UNIFORMS.lisboaCloudTime.value,
        },
      };
    },
    /** Colour-space and mipmap policy violations across material texture slots. */
    textureInventory: proceduralTextureInventory,
    texturePolicyIssues() {
      return inspectSceneTexturePolicy(scene);
    },
    /** Freezes or resumes simulation, clock, crowd and traffic motion for deterministic captures. */
    freeze(frozen = true) {
      play.qaFrozen = Boolean(frozen);
      // Water, clouds, rain and animated emissives use the monotonic clock.
      // Pin its phase as well as stopping it, otherwise every capture freezes
      // at a different wave position and pixel comparisons are meaningless.
      if (play.qaFrozen) clock.setElapsedSeconds(240);
      return play.qaFrozen;
    },
    get frozen() {
      return play.qaFrozen;
    },
    /** Selects a deterministic weather front through the same control as the developer menu. */
    setWeather(mode: string) {
      weather?.setMode(mode);
      if (play.qaFrozen) world?.environment?.settleSurface(clock.state);
    },
    /** Streams the destination, then places the player (and car when driving). */
    async teleport(x: number, z: number, heading = 0, drive = false, speedMps = 0) {
      if (![x, z, heading, speedMps].every(Number.isFinite))
        throw new Error("teleport needs finite x, z");
      runtime.visit?.leave();
      const veil = coverTravel(runtime);
      play.travelling = true;
      try {
        await streamer.update({ x, z });
        const driving = drive || play.vehicle.state.driverId === "player";
        const safe = groundLanding(runtime, { x, z }, heading, driving);
        if (!safe) throw new Error("No clear ground near the requested location");
        play.lastStreamFocus = safe.position;
        if (drive && !play.vehicle.state.driverId) play.vehicle.enter("player");
        if (play.vehicle.state.driverId === "player")
          play.motor?.reset(safe.position, safe.heading, speedMps);
        else player.teleport(safe.position, safe.heading);
        if (chase) chase.yaw = safe.heading;
        // Warm the same simulation the next visible frame will run. The
        // fixed-view harness already freezes explicitly before teleporting.
        await veil.reveal();
        return {
          x: safe.position.x,
          z: safe.position.z,
          heading: safe.heading,
          snapped: safe.snapped,
        };
      } catch (error) {
        veil.cancel();
        throw error;
      } finally {
        play.travelling = false;
      }
    },
    /** Pins the camera at a world position looking at a target (screenshots); null releases it. */
    async view(eye: [number, number, number] | null, look?: [number, number, number]) {
      if (!eye || !look) {
        if (hiddenMarkers) hiddenMarkers.object.layers.mask = hiddenMarkers.mask;
        hiddenMarkers = undefined;
        play.cameraOverride = undefined;
        return;
      }
      play.travelling = true;
      try {
        await streamer.update({ x: eye[0], z: eye[2] });
      } finally {
        play.travelling = false;
      }
      play.lastStreamFocus = { x: eye[0], y: 0, z: eye[2] };
      // Fixed scene stills omit the world-space HUD too. Gameplay updates visibility
      // independently, so restore the original render layers on release.
      if (!hiddenMarkers) {
        const object = scene.getObjectByName("job-markers");
        if (object) {
          hiddenMarkers = { object, mask: object.layers.mask };
          object.layers.disableAll();
        }
      }
      play.cameraOverride = { eye, look };
    },
    /**
     * Shimmer metric (R12.1): renders `frames` presented frames while the
     * pinned camera looks from `lookFrom` to `lookTo` in equal steps, one step
     * per presented frame, and reads each final image back. A still view
     * passes the same look twice. Returns the TemporalStability result.
     */
    measureTemporalStability(options: {
      eye: [number, number, number];
      lookFrom: [number, number, number];
      lookTo: [number, number, number];
      frames: number;
      warmup?: number;
      box?: number;
    }) {
      const gl = renderer.getContext();
      const frames = Math.max(3, Math.floor(options.frames));
      const warmup = Math.max(0, Math.floor(options.warmup ?? 24));
      const box = Math.max(1, Math.floor(options.box ?? 2));
      const look = (t: number): [number, number, number] => [
        options.lookFrom[0] + (options.lookTo[0] - options.lookFrom[0]) * t,
        options.lookFrom[1] + (options.lookTo[1] - options.lookFrom[1]) * t,
        options.lookFrom[2] + (options.lookTo[2] - options.lookFrom[2]) * t,
      ];
      play.cameraOverride = { eye: options.eye, look: look(0) };
      play.qaMeasuring = true;
      return new Promise<ReturnType<TemporalStability["result"]>>((resolve, reject) => {
        let rendered = 0;
        let metric: TemporalStability | undefined;
        let pixels: Uint8Array | undefined;
        play.qaAfterRender = () => {
          try {
            rendered++;
            const step = rendered - warmup;
            if (step >= 1) {
              // The final pass drew to the canvas in this task, so the
              // drawing buffer still holds this frame.
              const width = gl.drawingBufferWidth,
                height = gl.drawingBufferHeight;
              pixels ??= new Uint8Array(width * height * 4);
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
              const image = rgbaToLuma(pixels, width, height, box);
              metric ??= new TemporalStability(image.width, image.height);
              metric.push(image.luma);
            }
            if (step >= frames) {
              play.qaAfterRender = undefined;
              play.qaMeasuring = false;
              resolve(metric!.result());
              return;
            }
            play.cameraOverride = {
              eye: options.eye,
              look: look(Math.max(0, step) / frames),
            };
          } catch (error) {
            play.qaAfterRender = undefined;
            play.qaMeasuring = false;
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        };
      });
    },
    /**
     * R13.5 camera trace: while on, every presented frame appends
     * [step s, x, y, z, pitch rad, inside wall or ground (0/1), sight blocked (0/1)].
     * The audit columns need the `cameraAudit` URL flag. Calling with false
     * stops the trace and returns the samples.
     */
    traceCamera(on: boolean) {
      const samples = cameraTrace;
      cameraTrace = on ? [] : undefined;
      if (!on) {
        play.qaAfterRender = undefined;
        return samples ?? [];
      }
      play.qaAfterRender = (frameSeconds) => {
        camera.getWorldDirection(traceDirection);
        const audit = game?.dataset.cameraAudit;
        const sample = audit ? (JSON.parse(audit) as { inside?: boolean; blocked?: boolean }) : {};
        const { x, y, z } = camera.position;
        cameraTrace?.push([
          // Full precision: rounding to 0.1 mm alone puts a ~50 m/s³ floor under jerk.
          frameSeconds,
          x,
          y,
          z,
          +Math.asin(Math.max(-1, Math.min(1, traceDirection.y))).toFixed(5),
          sample.inside ? 1 : 0,
          sample.blocked ? 1 : 0,
        ]);
      };
      return [];
    },
    /**
     * R10 foot-slide trace: while on, every presented frame appends
     * [step s, left ankle x, y, z, right ankle x, y, z (world metres),
     *  gait phase, run weight, locomotion weight] from the live animator.
     * Calling with false stops the trace and returns the samples.
     */
    traceFeet(on: boolean) {
      const samples = footTrace;
      footTrace = on && rig ? [] : undefined;
      if (!footTrace) {
        play.qaAfterRender = undefined;
        return samples ?? [];
      }
      const { leftFoot, rightFoot } = rig!.parts;
      play.qaAfterRender = (frameSeconds) => {
        leftFoot.getWorldPosition(traceLeft);
        rightFoot.getWorldPosition(traceRight);
        const state = runtime.animator?.state;
        const share = (clip: string) =>
          (state?.clip === clip ? state.blend : 0) +
          (state?.previous === clip ? 1 - (state?.blend ?? 0) : 0);
        footTrace?.push(
          [
            frameSeconds,
            traceLeft.x,
            traceLeft.y,
            traceLeft.z,
            traceRight.x,
            traceRight.y,
            traceRight.z,
            state?.phase ?? 0,
            share("run"),
            share("walk") + share("run"),
          ].map((value) => +value.toFixed(5)),
        );
      };
      return [];
    },
    /**
     * R8.4 LOD-pop trace: while on, every presented frame appends its step and
     * the mean luma (0–255) of each `tile`-pixel square of the drawing buffer,
     * row-major from the top. Dynamic resolution is held while tracing.
     * Calling with false stops the trace and returns { width, height, tile, frames }.
     */
    traceTiles(on: boolean, tile = 64) {
      const gl = renderer.getContext();
      if (!on) {
        play.qaAfterRender = undefined;
        play.qaMeasuring = false;
        lodEvents.enabled = false;
        lodEvents.pending.length = 0;
        const result = tileTrace;
        tileTrace = undefined;
        return result;
      }
      play.qaMeasuring = true;
      lodEvents.enabled = true;
      lodEvents.pending.length = 0;
      let pixels: Uint8Array | undefined;
      let previousSmall: ReturnType<typeof downsample> | undefined;
      let saveNext = -1;
      play.qaAfterRender = (frameSeconds) => {
        const width = gl.drawingBufferWidth,
          height = gl.drawingBufferHeight;
        const columns = Math.floor(width / tile),
          rows = Math.floor(height / tile);
        if (!tileTrace || tileTrace.width !== width || tileTrace.height !== height)
          tileTrace = {
            width,
            height,
            tile,
            columns,
            rows,
            steps: [],
            frames: [],
            scene: [],
            lod: [],
            snapshots: {},
          };
        if (pixels?.length !== width * height * 4) pixels = new Uint8Array(width * height * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const means = new Array<number>(columns * rows).fill(0);
        // Sample every other pixel in both axes; 1/4 of the tile is plenty for a mean.
        for (let y = 0; y < rows * tile; y += 2) {
          const row = rows - 1 - Math.floor(y / tile); // GL rows start at the bottom.
          for (let x = 0; x < columns * tile; x += 2) {
            const i = (y * width + x) * 4;
            means[row * columns + Math.floor(x / tile)]! +=
              0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;
          }
        }
        const samples = (tile / 2) * (tile / 2);
        tileTrace.steps.push(+frameSeconds.toFixed(5));
        tileTrace.frames.push(means.map((sum) => +(sum / samples).toFixed(2)));
        // Scene signature, so a luma step can be matched to a streaming or
        // culling change on the same frame: visible meshes and loaded chunks.
        let meshes = 0;
        scene.traverseVisible((node) => {
          if ((node as { isMesh?: boolean }).isMesh) meshes++;
        });
        tileTrace.scene.push([meshes, streamer.loaded.size]);
        // Keep the previous frame's quarter-size image so a switch can be
        // inspected as before / switch / after; encode only frames kept.
        const frameIndex = tileTrace.frames.length - 1;
        const small = downsample(pixels, width, height);
        if (saveNext === frameIndex) tileTrace.snapshots[frameIndex] = encodeSnapshot(small);
        if (lodEvents.pending.length && Object.keys(tileTrace.snapshots).length < 600) {
          if (previousSmall) tileTrace.snapshots[frameIndex - 1] ??= encodeSnapshot(previousSmall);
          tileTrace.snapshots[frameIndex] ??= encodeSnapshot(small);
          saveNext = frameIndex + 1;
        }
        previousSmall = small;
        if (lodEvents.pending.length) {
          traceViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          const frame = tileTrace.frames.length - 1;
          for (const event of lodEvents.pending) {
            const rect = projectBox(traceViewProjection.elements, event, width, height);
            if (rect) tileTrace.lod.push([frame, event.kind, ...rect]);
          }
          lodEvents.pending.length = 0;
        }
      };
      return undefined;
    },
    /**
     * Every tree batch in the scene: world centre, visible species meshes and
     * visible cross-fade ghosts. A ghost visible outside a fade, or two batches
     * with the same centre, is a stale tree (R8.4).
     */
    treeInventory() {
      const rows: { x: number; z: number; meshes: number; ghosts: number; attached: boolean }[] =
        [];
      scene.traverse((object) => {
        if (object.name !== "vegetation") return;
        let meshes = 0,
          ghosts = 0;
        for (const child of object.children) {
          if (!child.visible) continue;
          if (child.name.endsWith(":fading")) ghosts++;
          else meshes++;
        }
        let visible = true;
        for (let node: Object3D | null = object; node; node = node.parent) visible &&= node.visible;
        const centre = new Box3().setFromObject(object).getCenter(new Vector3());
        rows.push({
          x: +centre.x.toFixed(1),
          z: +centre.z.toFixed(1),
          meshes,
          ghosts,
          attached: visible,
        });
      });
      return rows;
    },
    /** Pins every tile's tree LOD (undefined restores distance selection). */
    pinTreeLod(lod?: 0 | 1 | 2) {
      world?.details?.pinTreeLod(lod);
    },
    /** Drives the player's car along `path` (game X/Z) at `speed` m/s, `offset` m right of it. */
    autopilot(path: { x: number; z: number }[] | null, speed = 15, offset = 0) {
      play.autopilot = path && path.length > 1 ? { path, speed, offset, index: 0 } : undefined;
    },
    get autopilotIndex() {
      return play.autopilot?.index ?? -1;
    },
    /** Deck centreline of the 25 de Abril bridge, north to south. */
    async bridgePath() {
      const { bridgeAlignment } = await import("../world/landmarks/lisbon/bridge");
      return bridgeAlignment().points.map((q) => ({ x: q.x, y: q.y, z: q.z }));
    },
    /** Terrain height (no decks) at a point, for landmark and spawn checks. */
    height(x: number, z: number) {
      return terrain.getHeightAt(x, z);
    },
    /** Elevated static deck hit at a point (bridge, terminals and miradouros). */
    deckSupport(x: number, z: number, feetY: number) {
      return contacts?.deckSupport(x, z, feetY);
    },
    get landmarks() {
      return landmarks?.loaded ?? [];
    },
    get visit() {
      return {
        ...runtime.visit?.state.snapshot,
        anchors: landmarks?.interiorAnchors() ?? [],
        prompt: runtime.visit?.state.nearby(player.state.position),
      };
    },
    /** Loaded road edges within `radius` of a point, with their serialized heights. */
    roadsNear(x: number, z: number, radius = 30) {
      const result = [];
      for (const chunk of streamer.loaded.values()) {
        for (const edge of chunk.roads) {
          if (edge.points.some((q) => Math.hypot(q.x - x, q.z - z) < radius))
            result.push({
              id: edge.id,
              cls: edge.class,
              bridge: edge.bridge,
              layer: edge.layer,
              name: edge.name,
              points: edge.points.map((q) => [+q.x.toFixed(1), +q.y.toFixed(1), +q.z.toFixed(1)]),
            });
        }
      }
      return result;
    },
    /** Loaded building footprints whose centroid lies within `radius`. */
    buildingsNear(x: number, z: number, radius = 60) {
      const result = [];
      for (const chunk of streamer.loaded.values()) {
        for (const building of chunk.buildings) {
          const ring = building.footprint.outer;
          const cx = ring.reduce((sum, q) => sum + q.x, 0) / ring.length;
          const cz = ring.reduce((sum, q) => sum + q.z, 0) / ring.length;
          if (Math.hypot(cx - x, cz - z) < radius)
            result.push({
              id: building.id,
              tags: building.tags,
              centre: [+cx.toFixed(1), +cz.toFixed(1)],
              ring: ring.map((q) => [+q.x.toFixed(1), +q.z.toFixed(1)]),
            });
        }
      }
      return result;
    },
    /** Loaded landuse areas (parks, parking, squares) whose first vertex lies within `radius`. */
    areasNear(x: number, z: number, radius = 200) {
      const result = [];
      for (const chunk of streamer.loaded.values()) {
        for (const area of chunk.landuse) {
          const ring = area.footprint.outer;
          const cx = ring.reduce((sum, q) => sum + q.x, 0) / ring.length;
          const cz = ring.reduce((sum, q) => sum + q.z, 0) / ring.length;
          if (Math.hypot(cx - x, cz - z) < radius)
            result.push({
              id: area.id,
              chunk: chunk.id,
              tags: area.tags,
              centre: [+cx.toFixed(1), +cz.toFixed(1)],
              ring: ring.map((q) => [+q.x.toFixed(1), +q.z.toFixed(1)]),
            });
        }
      }
      return result;
    },
    /** Drops the car below the terrain to exercise the fall-through watchdog. */
    sinkCar() {
      const v = play.vehicle.state;
      play.motor?.reset({ ...v.position, y: v.position.y - 30 }, v.heading);
    },
    get recoveries() {
      return recovery.count;
    },
    /** Restores the player's car to full integrity (QA crash runs). */
    repairCar() {
      play.motor?.repair();
    },
    /** Why the watchdog recovered the car, newest last. */
    get recoveryLog() {
      return [...recovery.log];
    },
    /** Jumps the clock to `hour` (0–24), for time-of-day soaks (R7 C9). */
    setHour(hour: number) {
      if (Number.isFinite(hour)) clock.setTimeOfDay(((hour % 24) + 24) % 24);
    },
    get riverGulls() {
      return crowd?.riverGulls ?? 0;
    },
    get trafficVehicles() {
      return traffic?.snapshots ?? [];
    },
    get police() {
      const state = police?.state;
      if (!state) return undefined;
      const snapshots = traffic?.snapshots ?? [];
      return {
        ...state,
        units: state.units.map((unit) => {
          const snapshot = snapshots.find(({ id }) => id === unit.id);
          return { ...unit, position: snapshot?.position, speedMps: snapshot?.speedMps };
        }),
      };
    },
    get mission() {
      return missions?.snapshot;
    },
    /** Stages a checkpoint on the mapped bridge deck for the story route check. */
    async stageBridge(x: number, y: number, z: number, heading: number) {
      if (!play.motor) return false;
      return restoreMissionCheckpoint({
        position: { x, y: y + play.motor.spec.rideHeight, z },
        onDeck: true,
        heading,
        mode: "drive",
      });
    },
    /** Waits for real transit stops without waiting for the trip in wall-clock time. */
    async advanceTransit(line: string, stop: string, destination?: string) {
      if (play.travelling) return undefined;
      const reached = transit?.advanceToStop(line, stop, destination);
      if (!reached || !play.ride) return reached;
      play.travelling = true;
      try {
        play.ride = transit?.ride();
        await streamer.update(reached.position);
        play.lastStreamFocus = reached.position;
        return reached;
      } finally {
        play.travelling = false;
      }
    },
    policeCanSee(position: Vec3) {
      return police?.canSee(position) ?? false;
    },
    get signals() {
      return traffic?.signalStates() ?? [];
    },
    get pedestrians() {
      return [...(crowd?.agents() ?? [])].map((agent) => agent.state);
    },
    get officers() {
      return [...(officers?.officers ?? [])].map((officer) => ({
        ...officer.state,
        unitId: officer.unitId,
      }));
    },
    /** Street musicians on the loaded tiles (R7 C9). */
    get buskers() {
      return crowd?.buskers.spots ?? [];
    },
    get tramPassengers() {
      return crowd?.passengers;
    },
    /** Praça do Comércio square life: people by role and pose, pigeons and gulls. */
    get praca() {
      const host = crowd?.praca;
      if (!host) return undefined;
      const people = [...(host.life?.agents() ?? [])];
      const roles: Record<string, number> = {};
      for (const person of people) roles[person.role] = (roles[person.role] ?? 0) + 1;
      return {
        population: people.length,
        roles,
        seated: people.filter((person) => person.pose.sit > 0.8).length,
        /** People in the camera's view within 120 m. */
        visible: (() => {
          camera.updateMatrixWorld();
          const frustum = new Frustum().setFromProjectionMatrix(
            new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
          );
          const point = new Vector3();
          return people.filter(({ state }) => {
            point.set(state.position.x, state.position.y + 1, state.position.z);
            return point.distanceTo(camera.position) < 120 && frustum.containsPoint(point);
          }).length;
        })(),
        cells: host.life?.cellCount ?? 0,
        birds: host.birds,
        props: host.props?.stats,
        parked: host.props?.parked,
        people: people.map(({ state, role }) => ({
          id: state.id,
          role,
          x: +state.position.x.toFixed(2),
          z: +state.position.z.toFixed(2),
          activity: state.activity,
        })),
      };
    },
    get crowdTiles() {
      return crowd?.tiles;
    },
    /** Tram 28E cars and the current ride, for transit audits. */
    get transit() {
      if (!transit) return undefined;
      return {
        trams: transit.tramCars.map((c) => ({
          id: c.id,
          x: +c.x.toFixed(1),
          z: +c.z.toFixed(1),
          distance: +c.distance.toFixed(1),
          speed: +c.speed.toFixed(2),
          direction: c.direction,
          station: c.station?.id,
          blocked: c.blocked,
          blocker:
            c.blocked && c.blocker ? [+c.blocker.x.toFixed(1), +c.blocker.z.toFixed(1)] : undefined,
          bells: c.bells,
        })),
        ride: play.ride && {
          label: play.ride.label,
          speed: play.ride.speedMps,
          driving: play.ride.cab?.driving,
          nextStop: play.ride.nextStop,
          canAlight: play.ride.canAlight,
          x: +play.ride.position.x.toFixed(1),
          z: +play.ride.position.z.toFixed(1),
        },
        offer: transit.boardable(player.state.position)?.label,
      };
    },
    /** Kerb point beside the 28E track at a distance along the line. */
    async tramPoint(distance: number, side = 4) {
      const { polylinePath } = await import("../transit/lisbon/line-service");
      const { TRAM_28E } = await import("../transit/lisbon");
      const q = polylinePath(TRAM_28E.points).at(distance);
      return { x: q.x - q.tz * side, z: q.z + q.tx * side, heading: Math.atan2(-q.tx, -q.tz) };
    },
    /** Reports a witnessed crime of `severity` heat (0.09 speeding … 0.34 collision). */
    crime(severity: number) {
      const at = actorPosition();
      return missions?.reportCrime(districtHeat ? districtHeat.crime(at, severity) : severity)
        .level;
    },
    clearWanted() {
      return missions?.clearWanted().level ?? 0;
    },
    startMission(id: string) {
      return missions?.startById(id) ?? false;
    },
    /** Repaint garages fitted so far and district notoriety (R7 C10). */
    get garages() {
      return garageSites?.garages ?? [];
    },
    get districtHeat() {
      return districtHeat?.save() ?? {};
    },
    /** Rank vehicles parked so far (R7 C11). */
    get ranks() {
      return [...owned.values()]
        .filter(({ handle }) => handle !== starter)
        .map(({ handle }) => ({
          id: handle.id,
          type: handle.type,
          x: +handle.state.position.x.toFixed(2),
          z: +handle.state.position.z.toFixed(2),
          heading: +handle.state.heading.toFixed(3),
          driver: handle.state.driverId,
        }));
    },
    /** Puts the walking player into an owned vehicle by id (rank taxi or tuk-tuk). */
    enterVehicle(id: string) {
      const target = owned.get(id)?.handle;
      if (!target || play.vehicle.state.driverId === "player" || play.ride || play.ridingBica)
        return false;
      if (!target.enter("player")) return false;
      selectMotor(target);
      return true;
    },
    /** The place the player is inside, and the doors fitted so far (R7 C12). */
    get interior() {
      const inside = interiors?.inside;
      return inside ? { id: inside.place.id, kind: inside.place.kind } : undefined;
    },
    get places() {
      return interiors?.places ?? [];
    },
    get fading() {
      return interiors?.busy ?? false;
    },
    /** The walking player's position and heading. */
    get player() {
      const { position, heading } = player.state;
      return { position: { ...position }, heading };
    },
    get hour() {
      return clock.state.timeOfDay;
    },
    get repaints() {
      return missions?.stat("garage:repaints") ?? 0;
    },
    get money() {
      return missions?.snapshot.moneyEur ?? 0;
    },
    addMoney(amountEur: number) {
      missions?.pay(amountEur);
      return missions?.snapshot.moneyEur;
    },
    injure(amount: number) {
      missions?.injure(amount);
      return missions?.health;
    },
    get health() {
      return missions?.health;
    },
    get camera() {
      const { x, y, z } = camera.position;
      return {
        x: +x.toFixed(2),
        y: +y.toFixed(2),
        z: +z.toFixed(2),
        fov: +camera.fov.toFixed(1),
      };
    },
    /** Car chassis position, speed and wheel contacts for drive audits. */
    get car() {
      const pose = play.motor?.pose;
      if (!pose) return undefined;
      return {
        id: play.motor?.id,
        type: play.motor?.type,
        integrity: play.motor?.state.integrity,
        heading: play.motor?.state.heading,
        flats: play.motor?.flats,
        damage: play.motorVisual?.bulletDamage,
        beamStrength: play.motorVisual?.beamStrength,
        x: +pose.position.x.toFixed(2),
        y: +pose.position.y.toFixed(2),
        z: +pose.position.z.toFixed(2),
        speed: +(play.motor?.state.speedMps ?? 0).toFixed(2),
        contacts: pose.wheels.filter((wheel) => wheel.contact).length,
        groundPosition: pose.groundPosition,
        wheelContacts: pose.wheels.map((wheel) => (wheel.contact ? wheel.contactPoint : null)),
        colour: play.motorVisual?.paintColour?.(),
        sedan: Boolean(play.motorVisual?.sedan),
        onDeck: Number(game.dataset.wheelsOnDeck ?? 0),
      };
    },
  };
}

/** Quarter-size, top-down copy of a bottom-up RGBA buffer. */
function downsample(pixels: Uint8Array, width: number, height: number) {
  const w = Math.floor(width / 4),
    h = Math.floor(height / 4);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const from = ((height - 1 - y * 4) * width + x * 4) * 4;
      const to = (y * w + x) * 4;
      data[to] = pixels[from]!;
      data[to + 1] = pixels[from + 1]!;
      data[to + 2] = pixels[from + 2]!;
      data[to + 3] = 255;
    }
  return { w, h, data };
}

function encodeSnapshot({ w, h, data }: ReturnType<typeof downsample>) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(new ImageData(data, w, h), 0, 0);
  return canvas.toDataURL("image/jpeg", 0.85);
}
