import { RenderProfile } from "../rendering/render-profile";
import { migrateGraphicsQuality } from "./graphics-presets";
import { cycleRate } from "./weather-cycle";
import { SpotLight } from "three";
import type { TransitRide } from "../transit/lisbon";
import type { createLandmarkVisit } from "./landmark-visit";
import type { Autopilot } from "./autopilot";
import type { MissionFrame } from "../gameplay/lisbon-story";
import { insideBuilding } from "./placement";
import { createStreetGround } from "./street-ground";
import { districtAt } from "../world/districts";
import { createDistrictHeat } from "../gameplay/heat";
import type { Vec3 } from "../contracts";
import { createPlayer, createVehicleSystem as createFixtureVehicles } from "../stubs/actors";
import { createEventBus, createGameClock } from "../stubs/core";
import { createStubScene } from "../stubs/scene";
import { createChunkStreamer } from "../stubs/world";

interface BootOptions {
  game: HTMLElement;
  tr: (en: string, pt: string) => string;
  flash: (text: string) => void;
  loadingStage: (progress: number, en: string, pt: string) => void;
  menuActive: () => boolean;
  coverTutorial: (paused: boolean) => void;
  restoreMissionCheckpoint: (frame: MissionFrame) => Promise<boolean>;
}

/** Wire both the streamed city and the lightweight fixture in dependency order. */
export async function createRuntime(options: BootOptions) {
  const { game, tr, flash, loadingStage, menuActive, coverTutorial, restoreMissionCheckpoint } =
    options;
  const events = createEventBus();
  const search = new URLSearchParams(location.search);
  const clock = createGameClock(events, cycleRate(search));
  const worldMode = search.get("world");
  const startOnTitle = worldMode === null || search.get("title") === "1";
  const real = worldMode === "lisbon" || startOnTitle;
  const streamed = real || worldMode === "streamed";
  if (real) game.dataset.developer = String(search.has("qa"));
  loadingStage(12, "Starting the simulation…", "A iniciar a simulação…");
  const [rapier, motion, walkers, motors] = await Promise.all([
    import("@dimforge/rapier3d"),
    real ? import("../stubs/lisbon-motion") : undefined,
    real ? import("../player") : undefined,
    real ? import("../vehicles") : undefined,
  ]);
  const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
  loadingStage(32, "Loading the map…", "A carregar o mapa…");
  const contacts = motion?.createStreetPhysics(rapier, physics);
  const {
    scene,
    renderer,
    camera,
    fixture,
    player: playerMesh,
    car,
    software,
  } = createStubScene(real);
  if (real && search.has("qa") && search.has("profile")) {
    const profile = new RenderProfile(renderer);
    if (search.get("profile") === "overlay") {
      const { mountRenderDiagnostics } = await import("../ui/diagnostics");
      mountRenderDiagnostics(() => ({
        ...profile.snapshot(),
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        programs: renderer.info.programs?.length ?? 0,
      }));
    }
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) profile.dispose();
    });
  }
  const world = streamed
    ? await (
        await import("../stubs/streamed-scene")
      ).createStreamedScene(scene, renderer, real, contacts, {
        quality: migrateGraphicsQuality(search.get("gfx")),
      })
    : undefined;
  const streamer = world?.streamer ?? createChunkStreamer(events);
  const terrain = world?.terrain ?? streamer;
  const street = createStreetGround(terrain, contacts);
  fixture.visible = !streamed;
  const spot = search.get("spot");
  const bicaStart = real && spot === "bica";
  const scenic =
    real && world && spot && Object.hasOwn(world.scenicStarts, spot)
      ? world.scenicStarts[spot]
      : undefined;
  const [crowd, bica] = real
    ? await Promise.all([
        import("../stubs/lisbon-people").then(({ createLisbonCrowd }) =>
          createLisbonCrowd(scene, streamer, street, clock, world?.roadMetadata.mappedWidths, {
            physics: contacts,
            water: (x, z) => world?.environment?.shoreField?.isWater(x, z),
            waterLevel: () => world?.environment?.state.waterLevel ?? 0,
            shadowRange: () => world?.graphics.pedestrianShadowDistanceM ?? 0,
            get crowdScale() {
              return (software ? 0.4 : 1) * (world?.graphics.crowdDensity ?? 1);
            },
          }),
        ),
        import("../stubs/lisbon-bica").then(async ({ createBica, loadBica }) => {
          const line = await loadBica();
          return (
            line &&
            createBica(scene, street, line, bicaStart, {
              physics: contacts,
              shadows: !software,
              lodScale: () => world?.graphics.lodMultiplier ?? 1,
            })
          );
        }),
      ])
    : [];
  const atBica = bicaStart && bica;
  const spawn =
    scenic?.position ??
    (atBica ? atBica.start : real ? { x: -11, y: 0, z: 34 } : { x: 118, y: 0, z: 113 });
  const heading =
    scenic?.heading ?? (atBica ? atBica.state.heading + 0.12 : real ? 0.135 : -Math.PI / 2);
  await streamer.update(spawn);
  loadingStage(62, "Preparing nearby streets…", "A preparar as ruas próximas…");
  if (streamed && streamer.loaded.size === 0) throw new Error("No streamed tiles near the spawn");
  function groundHeight(position: Vec3) {
    return terrain.getHeightAt(position.x, position.z) ?? position.y;
  }

  const chase = walkers?.createThirdPersonCamera({
    camera,
    sampler: terrain,
    obstacleProbe: contacts?.obstacleProbe,
    yaw: heading,
    pitch: atBica || spot === "monsanto" ? 0.26 : 0.12,
    distance: atBica ? 3.8 : undefined,
  });
  let visit: ReturnType<typeof createLandmarkVisit> | undefined;
  const walker = walkers?.createPlayerController({
    position: spawn,
    heading,
    terrain,
    physics: contacts?.character(terrain, (x, z) => visit?.state.groundHeight(x, z)),
    movementYaw: () => chase?.yaw ?? heading,
    events,
  });
  const player = walker ?? createPlayer(events, spawn, heading);
  const cast = walkers?.createPlayerCast(scene);
  const rig = cast?.rig;
  const animator = walkers && new walkers.LocomotionAnimator();
  const audio = real
    ? (await import("../stubs/lisbon-audio")).createLisbonAudio(events, clock, game)
    : undefined;
  const mapButton = document.querySelector<HTMLButtonElement>("#road-map");
  const roadMap:
    ReturnType<(typeof import("../stubs/lisbon-road-map"))["createLisbonRoadMap"]> | undefined =
    real && world && mapButton
      ? (await import("../stubs/lisbon-road-map")).createLisbonRoadMap(
          mapButton,
          world.roadGraphUrl,
          world.sources,
          world.roadMetadata,
          player.state.position,
          heading,
          setGamePaused,
        )
      : undefined;
  const inputSource =
    walkers &&
    new walkers.PlayerInputSource({
      element: renderer.domElement,
      pointerLock: false,
      managesPause: () => !real && !roadMap?.ready,
      onPauseToggle: (paused) => audio?.setPaused(paused),
    });
  function setGamePaused(paused: boolean) {
    paused ||= menuActive();
    inputSource?.setPaused(paused);
    audio?.setPaused(paused);
    coverTutorial(paused);
    const hud = document.querySelector<HTMLElement>(".drive-hud");
    if (hud) hud.hidden = paused;
  }
  // R13.2: the camera screen-door fades the player when a wall pushes it close.
  const playerFade = cast?.fade ?? { value: 1 };
  const contactShadows = real
    ? (await import("../stubs/lisbon-contact-shadows")).createContactShadows(scene)
    : undefined;
  if (contactShadows)
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) contactShadows.dispose();
    });
  const motorPool = motors?.createVehicleSystem({
    world: physics,
    physics: rapier,
    events,
    gripAt: world?.tyreGrip,
    onHorn: (source) => {
      audio?.honk(source.state.position);
      crowd?.honk(source.state.position);
    },
  });
  const carStart = atBica
    ? { x: -820, y: 0, z: -350, heading: -1.74 }
    : real
      ? {
          x: spawn.x + 2.8 * Math.cos(heading) - 0.6 * Math.sin(heading),
          y: spawn.y,
          z: spawn.z - 2.8 * Math.sin(heading) - 0.6 * Math.cos(heading),
        }
      : { x: spawn.x + 2, y: spawn.y, z: spawn.z - 2 };
  const previewModel = real && search.get("qa") === "1" ? search.get("vehicle") : null;
  const vehicleOptions = {
    id: "prototype-car",
    type: motors?.VEHICLE_TYPES.find((type) => type === previewModel) ?? ("hatchback" as const),
    position: {
      x: carStart.x,
      y: street.getHeightAt(carStart.x, carStart.z) ?? carStart.y,
      z: carStart.z,
    },
    heading: carStart.heading ?? heading,
  };
  const starter = motorPool?.spawn(vehicleOptions);
  const motor = starter;
  const vehicle = motor ?? createFixtureVehicles(events).spawn(vehicleOptions);
  motors?.setVehicleLighting(world?.clusters?.apply);
  const starterVisual = motors?.createVehicleVisual(vehicleOptions.type, {
    castShadow: !software,
    sedan: previewModel === "sedan",
    privateCompact: true,
  });
  const motorVisual = starterVisual;
  /** Vehicles the game owns besides traffic: the starter and the hire ranks (R7 C11). */
  const owned = new Map<
    string,
    { handle: NonNullable<typeof starter>; visual: NonNullable<typeof starterVisual> }
  >();
  if (starter && starterVisual) owned.set(starter.id, { handle: starter, visual: starterVisual });
  /** Headlamp mode for the player's car: automatic at dusk, or forced by L. */
  // One unshadowed beam for the player's car; software renderers skip it.
  const headlampBeam =
    motorVisual && real && !software ? new SpotLight("#fff0d2", 0, 48, 0.55, 0.5, 1.6) : undefined;
  if (headlampBeam && motorVisual) {
    headlampBeam.position.set(0, 0.05, -2.1);
    headlampBeam.target.position.set(0, -0.9, -14);
    motorVisual.group.add(headlampBeam, headlampBeam.target);
  }
  if (motorVisual) {
    scene.add(motorVisual.group);
    car.visible = false;
  }
  const landmarks =
    real && world
      ? (await import("../world/landmarks/lisbon/registry")).createLisbonLandmarkSet(
          scene,
          terrain,
          streamer,
          contacts,
          {
            shadows: !software,
            almada: world.sources.some((s) => s.name === "OpenStreetMap Almada"),
            lodScale: () => world.graphics.lodMultiplier,
          },
        )
      : undefined;
  if (landmarks) {
    visit = (await import("./landmark-visit")).createLandmarkVisit(
      scene,
      landmarks,
      contacts,
      (position, yaw, snap) => {
        player.teleport(position, yaw);
        if (chase && snap) {
          chase.yaw = yaw;
          chase.snap(player.state);
        }
      },
    );
  }
  const transit =
    real && world
      ? (await import("../transit/lisbon")).createLisbonTransit(scene, street, contacts, {
          shadows: !software,
          lodScale: () => world.graphics.lodMultiplier,
        })
      : undefined;
  transit?.onBell((position, line) => {
    audio?.bell(position);
    const p = player.state.position;
    if (Math.hypot(position.x - p.x, position.z - p.z) < 30)
      flash(
        line === "Tram 28E"
          ? tr("Tlim-tlim! The 28E wants its track back", "Tlim-tlim! O 28E quer a linha de volta")
          : tr(
              `Tlim-tlim! The ${line} wants its track back`,
              `Tlim-tlim! O ${line} quer a linha de volta`,
            ),
      );
  });
  const [traffic, missions] = await Promise.all([
    motorPool &&
      import("../stubs/lisbon-traffic").then(({ createLisbonTraffic }) =>
        createLisbonTraffic(
          scene,
          streamer,
          street,
          motorPool,
          clock,
          world?.roadMetadata.restrictedWays,
          world?.roadMetadata.directionalLanes,
          world?.roadMetadata.signals,
          search.has("qa") && search.get("traffic") === "0",
          world?.lighting?.sample,
          () => world?.graphics.trafficDensity ?? 1,
          contacts?.laneOpen,
        ),
      ),
    real
      ? import("../stubs/lisbon-missions").then(({ createLisbonMissions }) =>
          createLisbonMissions(scene, events, terrain, restoreMissionCheckpoint, flash),
        )
      : undefined,
  ]);
  // District heat (R7 C10): notoriety lives in the save's stats as `heat:<district>`.
  const districtHeat = missions
    ? createDistrictHeat((point) => districtAt(point).id, {
        keys: () =>
          [...missions.stats.keys()]
            .filter((key) => key.startsWith("heat:"))
            .map((key) => key.slice(5)),
        get: (id) => missions.stat(`heat:${id}`),
        set: (id, value) => missions.setStat(`heat:${id}`, value),
      })
    : undefined;
  // Repaint garages (R7 C10): doors are fitted to façades as their tiles stream in.
  const garageSites = real
    ? await import("../stubs/lisbon-garages").then(({ createGarages }) =>
        createGarages(scene, streamer, terrain),
      )
    : undefined;
  const garageService = garageSites
    ? await import("../gameplay/garages").then(({ createGarageService }) =>
        createGarageService(() => garageSites.garages),
      )
    : undefined;
  // Enterable places (R7 C12): the safe house, the café and the garage bays.
  const interiors =
    real && game
      ? await import("../stubs/lisbon-interiors").then(({ createInteriors }) =>
          createInteriors({
            scene,
            camera,
            streamer,
            terrain,
            overlay: game,
            garages: () => garageSites?.garages ?? [],
          }),
        )
      : undefined;
  const [police, pursuitHud, officers] =
    traffic && missions && contacts
      ? await Promise.all([
          import("../gameplay/police").then(({ createPoliceResponse }) =>
            createPoliceResponse({
              wanted: missions,
              traffic,
              probe: contacts.obstacleProbe,
              heat: districtHeat,
              *civilians() {
                for (const { state } of crowd?.agents() ?? []) {
                  if (state.activity !== "ride") yield state.position;
                }
              },
            }),
          ),
          Promise.all([import("../ui/pursuit-hud"), import("../stubs/lisbon-minimap")]).then(
            ([{ createPursuitHud }, { createMinimapTiles }]) =>
              createPursuitHud(game, traffic.graph, {
                tiles: createMinimapTiles(() => streamer.loaded.values()),
              }),
          ),
          Promise.all([import("../stubs/lisbon-officers"), import("../gameplay/footpath")]).then(
            ([{ createLisbonOfficers }, { createStreamedFootRouter }]) =>
              createLisbonOfficers(scene, {
                blocked: (point) => insideBuilding(streamer.loaded.values(), point, 0.25),
                ground: (point) => street.getHeightAt(point.x, point.z),
                route: createStreamedFootRouter(() => streamer.loaded.values()),
              }),
          ),
        ])
      : [];
  events.on("vehicle:commandeer", ({ vehicleId, position }) => {
    const patrol = motorPool?.get(vehicleId)?.state.type === "police";
    police?.report(patrol ? "policeTheft" : "theft", position);
  });
  events.on("pedestrian:struck", ({ position }) => police?.report("assault", position));
  events.on("pedestrian:vehicle-hit", ({ position }) => police?.report("collision", position));

  // Keep replaceable handles together. Consumers read through play after
  // ownership changes, transit boarding or an asynchronous streaming step.
  const play = {
    motor,
    vehicle,
    motorVisual,
    /** Over-the-shoulder view held by something other than the right mouse button. */
    aimHeld: false,
    headlampMode: "auto" as "auto" | "on" | "off",
    observedNow: false,
    ridingBica: false,
    ride: undefined as TransitRide | undefined,
    travelling: false,
    revealing: false,
    lastStreamFocus: player.state.position,
    autopilot: undefined as Autopilot | undefined,
    cameraOverride: undefined as
      { eye: [number, number, number]; look: [number, number, number]; fov?: number } | undefined,
    /** QA capture freeze: fixed simulation, clock and crowd motion hold still. */
    qaFrozen: false,
    /** QA measurement hook, called once after each presented game frame with its step. */
    qaAfterRender: undefined as ((frameSeconds: number) => void) | undefined,
    /** Set while a QA measurement reads back every frame; holds dynamic resolution. */
    qaMeasuring: false,
  };
  return {
    play,
    visit,
    game,
    real,
    streamed,
    startOnTitle,
    events,
    clock,
    search,
    tr,
    flash,
    renderer,
    software,
    scene,
    camera,
    audio,
    roadMap,
    missions,
    walkers,
    inputSource,
    world,
    setGamePaused,
    landmarks,
    owned,
    traffic,
    headlampBeam,
    motorPool,
    walker,
    contacts,
    groundHeight,
    streamer,
    player,
    chase,
    officers,
    crowd,
    starter,
    motors,
    terrain,
    street,
    garageService,
    police,
    interiors,
    garageSites,
    spawn,
    heading,
    cast,
    rig,
    playerFade,
    playerMesh,
    transit,
    bica,
    physics,
    animator,
    car,
    contactShadows,
    districtHeat,
    pursuitHud,
    scenic,
    atBica,
  };
}
export type GameRuntime = Awaited<ReturnType<typeof createRuntime>>;

export const parked = { throttle: 0, steering: 0, brake: 1, handbrake: false, horn: false };
