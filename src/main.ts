import { Frustum, Matrix4, type Object3D, Raycaster, SpotLight, Vector2, Vector3 } from "three";
import type { PlayerInput, PlayerState, Vec3 } from "./contracts";
import type { TrafficObstacle } from "./ai/traffic";
import { createPlayer, createVehicleSystem as createFixtureVehicles } from "./stubs/actors";
import { createEventBus, createGameClock } from "./stubs/core";
import { insideBuilding, nearestRoad, safeGroundPoint, stuckInBuilding } from "./game/placement";
import { vehicleHitSpeed } from "./game/vehicle-hit";
import { automaticQuality, createQualityPicker, createRenderScale } from "./game/render-scale";
import { renderPlayerPose } from "./game/render-motion";
import type { MissionFrame } from "./gameplay/lisbon-story";
import {
  crashInjury,
  createArrestMeter,
  nearestFacility,
  outcomeCharge,
  type Outcome,
} from "./gameplay/consequences";
import { districtAt } from "./world/districts";
import { createDistrictHeat } from "./gameplay/heat";
import { HIRE_RANKS } from "./gameplay/lisbon-jobs";
import {
  entryRefusal,
  interiorActions,
  type InteriorActionId,
  type InteriorPlace,
  orderCoffee,
  SAFEHOUSE_DECAY,
  sleep as sleepUntil,
} from "./gameplay/interiors";
import { fitRankSpot } from "./stubs/lisbon-ranks";
import { createStubScene } from "./stubs/scene";
import { createChunkStreamer } from "./stubs/world";
import { GAME_SETTINGS_KEY, readPreferences, type GameSettings } from "./ui/game-settings";
import type { GameShell } from "./ui/game-shell";
import type { RadarBlip } from "./ui/pursuit-hud";
import type { createOnboarding } from "./ui/onboarding";
import type { MovingSound } from "./audio";
import type { GraphicsQuality } from "./stubs/lisbon-post";
import "./style.css";

const SHORE_PROBES = Array.from({ length: 8 }, (_, index) => {
  const heading = (index * Math.PI) / 4;
  return { x: Math.cos(heading), z: Math.sin(heading) };
});

function nearestSound<T extends { readonly position: Vec3 }>(
  candidates: readonly T[],
  listener: Vec3,
  range: number,
  audible: (candidate: T) => boolean,
) {
  let nearest: T | undefined;
  let distance = range;
  for (const candidate of candidates) {
    if (!audible(candidate)) continue;
    const { position } = candidate;
    const next = Math.hypot(
      position.x - listener.x,
      position.y - listener.y,
      position.z - listener.z,
    );
    if (next >= distance) continue;
    nearest = candidate;
    distance = next;
  }
  return nearest;
}

async function boot() {
  const game = document.querySelector<HTMLElement>("#game");
  const controls = document.querySelector<HTMLElement>("#controls");
  const time = document.querySelector<HTMLElement>("#time");
  const loading = document.querySelector<HTMLElement>("#loading");
  if (!game || !controls || !time || !loading) throw new Error("Missing game shell");
  const loadingShell = document.querySelector<HTMLElement>("#loading-shell");
  const loadingProgress = document.querySelector<HTMLProgressElement>("#loading-progress");
  let storedSettings: string | null = null;
  let storedQuality: string | null = null;
  try {
    storedSettings = localStorage.getItem(GAME_SETTINGS_KEY);
    storedQuality = localStorage.getItem("lisboa:graphics");
  } catch {
    // The preview also runs with browser storage disabled.
  }
  const { settings: preferences, selectedQuality } = readPreferences(storedSettings);
  const keys = new Set<string>();
  let language = preferences.language;
  let shell: GameShell | undefined;
  let onboarding: ReturnType<typeof createOnboarding> | undefined;
  const tr = (en: string, pt: string) => (language === "pt-PT" ? pt : en);
  function loadingStage(progress: number, en: string, pt: string) {
    if (loadingProgress) {
      loadingProgress.value = progress;
      loadingProgress.setAttribute(
        "aria-label",
        tr("Loading progress", "Progresso de carregamento"),
      );
    }
    loading!.textContent = tr(en, pt);
  }

  const events = createEventBus();
  const clock = createGameClock(events);
  const search = new URLSearchParams(location.search);
  const worldMode = search.get("world");
  const startOnTitle = worldMode === null || search.get("title") === "1";
  const real = worldMode === "lisbon" || startOnTitle;
  const streamed = real || worldMode === "streamed";
  if (real) game.dataset.developer = String(search.has("qa"));
  loadingStage(12, "Starting the simulation…", "A iniciar a simulação…");
  const [rapier, motion, walkers, motors] = await Promise.all([
    import("@dimforge/rapier3d"),
    real ? import("./stubs/lisbon-motion") : undefined,
    real ? import("./player") : undefined,
    real ? import("./vehicles") : undefined,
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
  const world = streamed
    ? await (
        await import("./stubs/streamed-scene")
      ).createStreamedScene(scene, renderer, real, contacts)
    : undefined;
  const streamer = world?.streamer ?? createChunkStreamer(events);
  const terrain = world?.terrain ?? streamer;
  fixture.visible = !streamed;
  const spot = search.get("spot");
  const bicaStart = real && spot === "bica";
  const scenic =
    real && world && spot && Object.hasOwn(world.scenicStarts, spot)
      ? world.scenicStarts[spot]
      : undefined;
  const [crowd, bica] = real
    ? await Promise.all([
        import("./stubs/lisbon-people").then(({ createLisbonCrowd }) =>
          createLisbonCrowd(scene, streamer, terrain, clock, world?.roadMetadata.mappedWidths, {
            physics: contacts,
            water: (x, z) => world?.environment?.shoreField?.isWater(x, z),
            waterLevel: () => world?.environment?.state.waterLevel ?? 0,
            crowdScale: software ? 0.4 : 1,
          }),
        ),
        import("./stubs/lisbon-bica").then(async ({ createBica, loadBica }) => {
          const line = await loadBica();
          return line && createBica(scene, terrain, line, bicaStart);
        }),
      ])
    : [];
  const atBica = bicaStart && bica;
  const spawn =
    scenic?.position ??
    (atBica ? atBica.start : real ? { x: -11, y: 0, z: 34 } : { x: 118, y: 0, z: 113 });
  const heading =
    scenic?.heading ?? (atBica ? atBica.state.heading + 0.42 : real ? 0.135 : -Math.PI / 2);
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
  const walker = walkers?.createPlayerController({
    position: spawn,
    heading,
    terrain,
    physics: contacts?.character(terrain),
    movementYaw: () => chase?.yaw ?? heading,
    events,
  });
  const player = walker ?? createPlayer(events, spawn, heading);
  const rig = walkers?.createPlayerRig();
  const animator = walkers && new walkers.LocomotionAnimator();
  const audio = real
    ? (await import("./stubs/lisbon-audio")).createLisbonAudio(events, clock, game)
    : undefined;
  const mapButton = document.querySelector<HTMLButtonElement>("#road-map");
  const roadMap:
    ReturnType<(typeof import("./stubs/lisbon-road-map"))["createLisbonRoadMap"]> | undefined =
    real && world && mapButton
      ? (await import("./stubs/lisbon-road-map")).createLisbonRoadMap(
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
    paused ||= Boolean(shell?.active);
    inputSource?.setPaused(paused);
    audio?.setPaused(paused);
    onboarding?.setCovered(paused);
    const hud = document.querySelector<HTMLElement>(".drive-hud");
    if (hud) hud.hidden = paused;
  }
  if (rig) scene.add(rig.group);
  const contactShadows = real
    ? (await import("./stubs/lisbon-contact-shadows")).createContactShadows(scene)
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
  const carStart = real
    ? {
        x: spawn.x + 2.8 * Math.cos(heading) - 0.6 * Math.sin(heading),
        y: spawn.y,
        z: spawn.z - 2.8 * Math.sin(heading) - 0.6 * Math.cos(heading),
      }
    : { x: spawn.x + 2, y: spawn.y, z: spawn.z - 2 };
  const vehicleOptions = {
    id: "prototype-car",
    type: "hatchback" as const,
    position: { ...carStart, y: groundHeight(carStart) },
    heading,
  };
  const starter = motorPool?.spawn(vehicleOptions);
  let motor = starter;
  let vehicle = motor ?? createFixtureVehicles(events).spawn(vehicleOptions);
  if (real && motors) {
    const { createSkyReflection } = await import("./stubs/lisbon-reflections");
    motors.setVehicleEnvironment(createSkyReflection(renderer));
  }
  const starterVisual = motors?.createVehicleVisual(vehicleOptions.type, { castShadow: !software });
  let motorVisual = starterVisual;
  /** Vehicles the game owns besides traffic: the starter and the hire ranks (R7 C11). */
  const owned = new Map<
    string,
    { handle: NonNullable<typeof starter>; visual: NonNullable<typeof starterVisual> }
  >();
  if (starter && starterVisual) owned.set(starter.id, { handle: starter, visual: starterVisual });
  /** Headlamp mode for the player's car: automatic at dusk, or forced by L. */
  let headlampMode: "auto" | "on" | "off" = "auto";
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
      ? (await import("./world/landmarks/lisbon/registry")).createLisbonLandmarkSet(
          scene,
          terrain,
          streamer,
          contacts,
          { shadows: !software },
        )
      : undefined;
  const transit =
    real && world
      ? (await import("./transit/lisbon")).createLisbonTransit(scene, terrain, contacts, {
          shadows: !software,
        })
      : undefined;
  transit?.onBell((position) => {
    audio?.bell(position);
    const p = player.state.position;
    if (Math.hypot(position.x - p.x, position.z - p.z) < 30)
      flash(
        tr("Tlim-tlim! The 28E wants its track back", "Tlim-tlim! O 28E quer a linha de volta"),
      );
  });
  const [traffic, missions] = await Promise.all([
    motorPool &&
      import("./stubs/lisbon-traffic").then(({ createLisbonTraffic }) =>
        createLisbonTraffic(
          scene,
          streamer,
          terrain,
          motorPool,
          clock,
          world?.roadMetadata.restrictedWays,
          world?.roadMetadata.directionalLanes,
          world?.roadMetadata.signals,
          search.has("qa") && search.get("traffic") === "0",
        ),
      ),
    real
      ? import("./stubs/lisbon-missions").then(({ createLisbonMissions }) =>
          createLisbonMissions(scene, events, terrain, restoreMissionCheckpoint),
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
    ? await import("./stubs/lisbon-garages").then(({ createGarages }) =>
        createGarages(scene, streamer, terrain),
      )
    : undefined;
  const garageService = garageSites
    ? await import("./gameplay/garages").then(({ createGarageService }) =>
        createGarageService(() => garageSites.garages),
      )
    : undefined;
  // Enterable places (R7 C12): the safe house, the café and the garage bays.
  const interiors =
    real && game
      ? await import("./stubs/lisbon-interiors").then(({ createInteriors }) =>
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
  /** Set each frame: whether a patrol can see the player, for the door rules. */
  let observedNow = false;
  const [police, pursuitHud, officers] =
    traffic && missions && contacts
      ? await Promise.all([
          import("./gameplay/police").then(({ createPoliceResponse }) =>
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
          Promise.all([import("./ui/pursuit-hud"), import("./stubs/lisbon-minimap")]).then(
            ([{ createPursuitHud }, { createMinimapTiles }]) =>
              createPursuitHud(game, traffic.graph, {
                tiles: createMinimapTiles(() => streamer.loaded.values()),
              }),
          ),
          Promise.all([import("./stubs/lisbon-officers"), import("./gameplay/footpath")]).then(
            ([{ createLisbonOfficers }, { createStreamedFootRouter }]) =>
              createLisbonOfficers(scene, {
                blocked: (point) => insideBuilding(streamer.loaded.values(), point, 0.25),
                ground: (point) => terrain.getHeightAt(point.x, point.z),
                route: createStreamedFootRouter(() => streamer.loaded.values()),
              }),
          ),
        ])
      : [];
  events.on("vehicle:commandeer", ({ position }) => police?.report("theft", position));
  events.on("pedestrian:struck", ({ position }) => police?.report("assault", position));
  events.on("pedestrian:vehicle-hit", ({ position }) => police?.report("collision", position));

  loadingStage(85, "Preparing lights and traffic…", "A preparar as luzes e o trânsito…");
  game.prepend(renderer.domElement);
  const postModule = real ? await import("./stubs/lisbon-post") : undefined;
  const picker = createQualityPicker();
  const recommendationKey = "lisboa:session-quality";
  let recommendation: string | null = null;
  try {
    recommendation = sessionStorage.getItem(recommendationKey);
  } catch {
    // No browser storage required.
  }
  const savedQuality = selectedQuality ?? postModule?.parseGraphicsQuality(storedQuality);
  const explicitQuality = postModule?.parseGraphicsQuality(search.get("gfx")) ?? savedQuality;
  let automatic = !explicitQuality && !software;
  const graphicsQuality = explicitQuality ?? automaticQuality(software, recommendation);
  const post = postModule?.createLisbonPost(renderer, scene, camera, graphicsQuality);
  if (post)
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) post.dispose();
    });
  const graphicsMode = document.querySelector<HTMLSelectElement>("#graphics-mode");
  const scaleController = createRenderScale();
  let renderScale = 1;
  function resize() {
    const width = Math.max(1, game!.clientWidth);
    const height = Math.max(1, game!.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (post && postModule) {
      const ratio =
        postModule.renderPixelRatio(
          post.quality,
          width,
          height,
          window.devicePixelRatio,
          software,
        ) * renderScale;
      if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    }
    renderer.setSize(width, height, false);
    post?.setSize(width, height);
  }
  function setGraphicsQuality(quality: GraphicsQuality) {
    if (!post || post.quality === quality) return;
    post.setQuality(quality);
    scaleController.reset();
    renderScale = 1;
    resize();
  }
  function applyGameSettings(settings: GameSettings) {
    language = settings.language;
    audio?.setVolume(settings.volume);
    audio?.setLanguage(language);
    roadMap?.setLanguage(language);
    missions?.setLanguage(language);
    onboarding?.setLanguage(language);
    if (walkers)
      inputSource?.mapper.configure({
        sensitivity: walkers.DEFAULT_INPUT_MAPPING.sensitivity * settings.sensitivity,
        gamepadLookRate: walkers.DEFAULT_INPUT_MAPPING.gamepadLookRate * settings.sensitivity,
        deadzone: settings.deadzone,
        invertLookY: settings.invertY,
      });
    setGraphicsQuality(settings.quality);
    if (graphicsMode) graphicsMode.value = settings.quality;
    const pause = document.querySelector("#game-pause");
    if (pause) pause.textContent = tr("Pause", "Pausa");
    const mode = document.querySelector("#view-mode");
    if (mode)
      mode.textContent =
        mode.getAttribute("aria-pressed") === "true"
          ? tr("Street view", "Vista de rua")
          : tr("City view", "Vista da cidade");
    const cityOptions = [
      [
        "time-mode",
        "Time of day",
        "Hora do dia",
        [
          ["Morning", "Manhã"],
          ["Afternoon", "Tarde"],
          ["Sunset", "Pôr do sol"],
          ["Night", "Noite"],
        ],
      ],
      [
        "weather-mode",
        "Weather",
        "Meteorologia",
        [
          ["Clear", "Limpo"],
          ["Cloudy", "Nublado"],
          ["Rain", "Chuva"],
          ["Fog", "Nevoeiro"],
        ],
      ],
    ] as const;
    for (const [id, en, pt, choices] of cityOptions) {
      const field = document.querySelector<HTMLSelectElement>(`#${id}`);
      if (!field) continue;
      field.setAttribute("aria-label", tr(en, pt));
      choices.forEach(([en, pt], index) => {
        const option = field.options[index];
        if (option) option.textContent = tr(en, pt);
      });
    }
    const creditsLabel = document.querySelector("#credits summary");
    if (creditsLabel)
      creditsLabel.textContent = tr(
        "Map © OpenStreetMap contributors",
        "Mapa © colaboradores do OpenStreetMap",
      );
  }
  if (real) {
    const { createGameShell } = await import("./ui/game-shell");
    if (startOnTitle) {
      const { createOnboarding } = await import("./ui/onboarding");
      onboarding = createOnboarding(game, () => missions?.startDelivery() ?? false);
    }
    const initial = { ...preferences, quality: graphicsQuality };
    shell = createGameShell({
      game,
      initial,
      savedQuality,
      startOnTitle,
      sources: world?.sources ?? [],
      hasSave: () => missions?.hasSave() ?? false,
      onStart(load) {
        if (load) missions?.continueGame();
        else {
          missions?.newGame();
          parkStarterCarForFirstMission();
          onboarding?.start();
        }
      },
      onPause(paused) {
        setGamePaused(paused);
        keys.clear();
      },
      onSettings(settings, field) {
        if (field === "quality") automatic = false;
        applyGameSettings(settings);
      },
      toggleMap: () => void roadMap?.toggle(),
      closeMap() {
        if (!roadMap?.open) return false;
        roadMap.close();
        return true;
      },
    });
    applyGameSettings(initial);
  }
  if (post && postModule && graphicsMode) {
    graphicsMode.hidden = false;
    graphicsMode.value = post.quality;
    graphicsMode.addEventListener("change", () => {
      const next = postModule.parseGraphicsQuality(graphicsMode.value);
      if (!next) return;
      automatic = false;
      setGraphicsQuality(next);
      shell?.displayQuality(next, true);
    });
  }
  window.addEventListener("resize", resize);
  resize();

  let aerial = false;
  const viewMode = document.querySelector<HTMLButtonElement>("#view-mode");
  function toggleCamera() {
    if (!real || !viewMode) return;
    aerial = !aerial;
    viewMode.setAttribute("aria-pressed", String(aerial));
    viewMode.textContent = aerial
      ? tr("Street view", "Vista de rua")
      : tr("City view", "Vista da cidade");
  }
  if (real && viewMode) {
    viewMode.hidden = false;
    viewMode.addEventListener("click", toggleCamera);
  }
  const timeMode = document.querySelector<HTMLSelectElement>("#time-mode");
  if (real && timeMode) {
    timeMode.hidden = false;
    timeMode.addEventListener("change", () => clock.setTimeOfDay(Number(timeMode.value)));
  }
  // QA: start at a given hour (?hour=8), so time-of-day checks are reproducible.
  const startHour = Number(search.get("hour"));
  if (real && search.has("qa") && search.has("hour") && Number.isFinite(startHour))
    clock.setTimeOfDay(((startHour % 24) + 24) % 24);
  const weatherMode = document.querySelector<HTMLSelectElement>("#weather-mode");
  if (real && weatherMode) {
    weatherMode.hidden = false;
    weatherMode.addEventListener("change", () => {
      const kind = (["clear", "cloudy", "rain", "fog"] as const).find(
        (option) => option === weatherMode.value,
      );
      if (kind) clock.setWeather({ kind, cloudCover: 0, precipitation: 0, fog: 0 });
    });
  }
  const pressed = (code: string) => Number(keys.has(code));
  let ridingBica = false;
  /** Miradouro panorama: the camera stands at the balustrade and pans. */
  let panorama:
    | { name: string; eye: { x: number; y: number; z: number }; heading: number; t: number }
    | undefined;
  function startPanorama(
    view: NonNullable<ReturnType<NonNullable<typeof landmarks>["viewpoint"]>>,
  ) {
    panorama = { name: view.name, eye: view.eye, heading: view.heading, t: 0 };
    let found: string[] = [];
    try {
      found = JSON.parse(localStorage.getItem("lisboa:miradouros") ?? "[]") as string[];
    } catch {
      found = [];
    }
    if (!found.includes(view.id)) {
      found.push(view.id);
      try {
        localStorage.setItem("lisboa:miradouros", JSON.stringify(found));
      } catch {
        // Private mode: discovery just is not remembered.
      }
      flash(
        tr(
          `${view.name} · miradouro ${found.length} of 5 found`,
          `${view.name} · miradouro ${found.length} de 5 descobertos`,
        ),
      );
    }
  }
  /** Tram 28E, Glória or a ferry the player is riding. */
  let ride: import("./transit/lisbon").TransitRide | undefined;
  let cabView = false;
  const parked = { throttle: 0, steering: 0, brake: 1, handbrake: false, horn: false };
  function selectMotor(next: NonNullable<typeof motor>) {
    motor = next;
    vehicle = next;
    motorVisual = owned.get(next.id)?.visual ?? traffic?.visual(next.id);
    if (headlampBeam && motorVisual) {
      headlampBeam.position.z = -next.spec.halfExtents.z - 0.18;
      motorVisual.group.add(headlampBeam, headlampBeam.target);
    }
    autopilot = undefined;
  }

  function nearestEnterable(point: Vec3) {
    let best: NonNullable<typeof motor> | undefined;
    let bestDistance = Infinity;
    for (const candidate of motorPool?.values() ?? []) {
      const { position, heading, driverId, integrity } = candidate.state;
      if (driverId || integrity <= 0 || Math.abs(position.y - point.y) > 2.2) continue;
      const x = point.x - position.x;
      const z = point.z - position.z;
      const { halfExtents } = candidate.spec;
      const lateral = Math.abs(x * Math.cos(heading) - z * Math.sin(heading));
      const along = Math.abs(x * Math.sin(heading) + z * Math.cos(heading));
      const distance = Math.hypot(
        Math.max(0, lateral - halfExtents.x),
        Math.max(0, along - halfExtents.z),
      );
      if (distance > 2.6 || distance >= bestDistance) continue;
      best = candidate;
      bestDistance = distance;
    }
    return best;
  }
  function interactWithCar() {
    if (travelling) return;
    if (ridingBica || ride) return;
    if (walker?.motion.action === "knockdown" || walker?.motion.climbing) return;
    if (vehicle.state.driverId) {
      let exit = vehicle.exit("player");
      if (motor) motor.setInputs(parked);
      const { position, heading } = vehicle.state;
      if (exit) {
        const other = { x: 2 * position.x - exit.x, y: exit.y, z: 2 * position.z - exit.z };
        const pose = motor?.pose;
        const deck = pose && contacts?.deckSupport(position.x, position.z, pose.groundPosition.y);
        if (deck) {
          for (const point of [exit, other, pose.groundPosition]) {
            const support = contacts?.deckSupport(point.x, point.z, deck.height);
            if (support) {
              exit = { ...point, y: support.height };
              break;
            }
          }
        } else if (
          exit.y < groundHeight(exit) + 4 &&
          insideBuilding(streamer.loaded.values(), exit)
        ) {
          exit = { ...other, y: groundHeight(other) };
        }
      }
      if (exit) player.teleport(exit, heading);
      if (chase) chase.yaw = player.state.heading;
      return;
    }
    const p = player.state.position;
    if (motorPool) {
      const next = nearestEnterable(p);
      if (!next?.enter("player")) return;
      if (traffic?.claim(next))
        events.emit("vehicle:commandeer", {
          actorId: "player",
          vehicleId: next.id,
          position: next.state.position,
        });
      selectMotor(next);
      flash(next.spec.label);
      return;
    }
    const v = vehicle.state.position;
    if (Math.hypot(p.x - v.x, p.z - v.z) <= 4) vehicle.enter("player");
  }
  let notice = "";
  let noticeUntil = 0;
  function flash(text: string) {
    notice = text;
    noticeUntil = performance.now() + 2600;
  }
  events.on("vehicle:impact", ({ vehicleId, severity }) => {
    if (motor?.id !== vehicleId || motor.state.driverId !== "player") return;
    missions?.injure(crashInjury(severity));
    if (motor.state.integrity === 0)
      flash(tr("Vehicle wrecked · E exit", "Veículo destruído · E sair"));
  });

  const arrest = createArrestMeter();
  let outcomePending = false;
  const outcomeCard = document.createElement("section");
  outcomeCard.className = "outcome-card";
  outcomeCard.setAttribute("role", "status");
  outcomeCard.hidden = true;
  outcomeCard.innerHTML = "<h2></h2><p></p>";
  game!.append(outcomeCard);
  let outcomeTimer: ReturnType<typeof setTimeout> | undefined;
  function showOutcome(kind: Outcome, place: string, charge: number) {
    outcomeCard.dataset.kind = kind;
    outcomeCard.querySelector("h2")!.textContent =
      kind === "detained" ? tr("Detained", "Detido") : tr("Hospitalised", "Hospitalizado");
    const where =
      kind === "detained"
        ? tr(`Released from ${place}`, `Libertado da ${place}`)
        : tr(`Discharged from ${place}`, `Alta do ${place}`);
    const cost =
      kind === "detained"
        ? tr(`Fine €${charge}`, `Multa €${charge}`)
        : tr(`Bill €${charge}`, `Conta €${charge}`);
    outcomeCard.querySelector("p")!.textContent = `${where} · ${cost}`;
    outcomeCard.hidden = false;
    game!.dataset.outcome = kind;
    clearTimeout(outcomeTimer);
    outcomeTimer = setTimeout(() => {
      outcomeCard.hidden = true;
      delete game!.dataset.outcome;
    }, 5200);
  }
  /** Custody or a hospital stay: clear the pursuit, charge, and restart on foot outside. */
  async function resolveOutcome(kind: Outcome) {
    if (outcomePending || travelling || !missions) return;
    outcomePending = true;
    const here =
      vehicle.state.driverId === "player" ? vehicle.state.position : player.state.position;
    const facility = nearestFacility(kind, here);
    const charge = outcomeCharge(kind, missions.snapshot.moneyEur);
    missions.failActive();
    missions.clearWanted();
    arrest.reset();
    officers?.clear();
    if (kind === "hospital") missions.revive();
    missions.charge(charge);
    autopilot = undefined;
    if (vehicle.state.driverId === "player") {
      vehicle.exit("player");
      motor?.setInputs(parked);
    }
    showOutcome(kind, facility.name, charge);
    travelling = true;
    try {
      await streamer.update(facility.position);
    } catch {
      flash(tr("Could not load the street", "Não foi possível carregar a rua"));
    } finally {
      travelling = false;
    }
    const safe = safeGroundPoint(streamer.loaded.values(), facility.position, 0);
    const spot = { x: safe.x, y: 0, z: safe.z };
    lastStreamFocus = spot;
    player.teleport({ ...spot, y: groundHeight(spot) }, safe.heading);
    if (chase) {
      chase.yaw = safe.heading;
      chase.snap(player.state);
    }
    outcomePending = false;
  }
  events.on("player:punch", ({ position, heading }) => {
    const struck = officers?.strike(position, heading) ?? crowd?.strike(position, heading);
    if (struck) events.emit("pedestrian:struck", struck);
  });
  function checkPlayerHit() {
    if (!walker || walker.motion.action === "knockdown") return;
    const { position } = player.state;
    for (const candidate of motorPool?.values() ?? []) {
      const state = candidate.state;
      const speedMps = vehicleHitSpeed(
        position,
        state,
        candidate.spec.halfExtents,
        candidate.spec.rideHeight,
      );
      if (!speedMps || !walker.knockDown(state.velocity)) continue;
      events.emit("player:vehicle-hit", { vehicleId: state.id, position, speedMps });
      break;
    }
  }
  let travelling = false;
  async function restoreMissionCheckpoint(frame: MissionFrame) {
    if (travelling || ride || ridingBica) return false;
    travelling = true;
    try {
      await streamer.update(frame.position);
      landmarks?.refresh(frame.position);
      lastStreamFocus = frame.position;
      autopilot = undefined;
      if ((frame.mode === "drive" || frame.mode === "taxi") && motor) {
        motor.repair();
        if (!vehicle.state.driverId) vehicle.enter("player");
        motor.reset(
          { ...frame.position, y: frame.position.y - motor.spec.rideHeight },
          frame.heading,
        );
      } else {
        if (vehicle.state.driverId) {
          vehicle.exit("player");
          motor?.setInputs(parked);
        }
        player.teleport(frame.position, frame.heading);
        if (chase) chase.yaw = frame.heading;
      }
      return true;
    } finally {
      travelling = false;
    }
  }
  /** Fast travel to the map waypoint, streaming the destination before landing. */
  async function travelToWaypoint() {
    const waypoint = roadMap?.waypoint;
    if (travelling || ridingBica || ride) return;
    if (!waypoint) {
      flash(
        tr(
          "Set a waypoint on the map first (M, then click a street)",
          "Marque primeiro um destino no mapa (M e depois clique numa rua)",
        ),
      );
      return;
    }
    travelling = true;
    flash(tr("Travelling…", "A viajar…"));
    try {
      const goal = { x: waypoint.position.x, y: 0, z: waypoint.position.z };
      await streamer.update(goal);
      lastStreamFocus = goal;
      const ground = { ...goal, y: groundHeight(goal) };
      const side = { x: Math.cos(waypoint.heading) * 2.6, z: -Math.sin(waypoint.heading) * 2.6 };
      if (vehicle.state.driverId === "player") {
        motor?.reset(ground, waypoint.heading);
      } else {
        player.teleport(ground, waypoint.heading);
        if (chase) chase.yaw = waypoint.heading;
        // Bring the car along so the player can drive on from the waypoint.
        const parked = safeGroundPoint(
          streamer.loaded.values(),
          { x: goal.x + side.x, z: goal.z + side.z },
          waypoint.heading,
        );
        motor?.reset({ ...parked, y: groundHeight({ ...parked, y: 0 }) }, parked.heading);
      }
      game!.dataset.travel = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
      roadMap?.clearWaypoint();
      flash(tr("Arrived at the waypoint", "Chegou ao destino"));
    } finally {
      travelling = false;
    }
  }
  /**
   * A new game parks the hatchback at the kerb of the street in front of the
   * north arcade, facing west towards Rua do Arsenal and Chiado (R7 C8). It used
   * to start on the open square among the crowd, so the first drive ran people
   * over. The player walks to the arch for the envelope and finds it there.
   */
  function parkStarterCarForFirstMission() {
    if (!motor || motor !== starter || vehicle.state.driverId) return;
    const kerb = { x: -40.9, y: 0, z: -61.9 };
    motor.reset({ ...kerb, y: groundHeight(kerb) }, 1.867);
  }
  /** Parks the rank taxi and tuk-tuk at their kerbs once their streets load (R7 C11). */
  function spawnRanks(focus: Vec3) {
    if (!motorPool || !motors) return;
    for (const rank of HIRE_RANKS) {
      if (owned.has(rank.id)) continue;
      if (Math.hypot(rank.anchor.x - focus.x, rank.anchor.z - focus.z) > 260) continue;
      const spot = fitRankSpot(rank.anchor, streamer.loaded.values());
      if (!spot) continue;
      const y = terrain.getHeightAt(spot.x, spot.z);
      if (y === undefined) continue;
      const handle = motorPool.spawn({
        id: rank.id,
        type: rank.type,
        position: { x: spot.x, y: y + 0.2, z: spot.z },
        heading: spot.heading,
      });
      const visual = motors.createVehicleVisual(rank.type, { castShadow: !software });
      scene.add(visual.group);
      owned.set(rank.id, { handle, visual });
    }
  }
  /** Repaint garages (R7 C10): out of sight, a paid repaint clears the heat. */
  function repaintGarage(
    delta: number,
    position: Vec3,
    driving: boolean,
    speedMps: number,
    observed: boolean,
  ) {
    if (!garageService || !missions) return;
    const event = garageService.update(
      delta,
      {
        position,
        driving,
        speedMps,
        observed,
        wantedLevel: police?.state.level ?? 0,
        moneyEur: missions.snapshot.moneyEur,
      },
      motorVisual?.paintColour?.(),
    );
    // The crew drives the car inside while they work (R7 C12).
    const inGarage = interiors?.inside?.place.kind === "garage";
    if (interiors && !interiors.busy) {
      if (event.kind === "working" && !inGarage && motorVisual) {
        const bay = interiors.places.find(({ id }) => id === event.garage.id);
        if (bay) interiors.enter(bay, [motorVisual.group]);
      } else if (inGarage && event.kind !== "working") interiors.leave();
    }
    if (event.kind === "none") return;
    const name = event.garage.name;
    if (event.kind === "hint") {
      const cost = event.garage.costEur;
      flash(
        event.reason === "watched"
          ? tr(`${name}: not while the police can see you`, `${name}: não com a polícia a ver`)
          : event.reason === "money"
            ? tr(`${name}: a repaint costs €${cost}`, `${name}: a pintura custa ${cost} €`)
            : event.reason === "slow"
              ? tr(`${name}: stop in the doorway`, `${name}: pare à porta`)
              : tr(
                  `${name} · repaints for cars the police are after`,
                  `${name} · pinta carros procurados pela polícia`,
                ),
      );
    } else if (event.kind === "working") {
      const percent = Math.round(event.progress * 100);
      flash(tr(`${name}: repainting… ${percent}%`, `${name}: a pintar… ${percent}%`));
    } else {
      missions.charge(event.costEur);
      missions.clearWanted();
      motorVisual?.setPaint?.(event.colour);
      missions.setStat("garage:repaints", (missions.stat("garage:repaints") ?? 0) + 1);
      missions.autosave();
      flash(
        tr(
          `Repainted · −€${event.costEur} · the police lost the description`,
          `Pintado · −${event.costEur} € · a polícia perdeu a descrição`,
        ),
      );
    }
  }
  /** The player's parked car, police cars while wanted, and the map waypoint. */
  function radarBlips(driving: boolean, wanted: number) {
    const blips: RadarBlip[] = [];
    // While wanted, the repaint garages show on the radar rim.
    if (wanted > 0)
      for (const garage of garageSites?.garages ?? [])
        blips.push({ x: garage.door.x, z: garage.door.z, kind: "garage" });
    if (wanted > 0)
      for (const place of interiors?.places ?? [])
        if (place.kind === "safehouse")
          blips.push({ x: place.door.x, z: place.door.z, kind: "safehouse" });
    if (!driving && motor) blips.push({ ...motor.state.position, kind: "car" });
    if (wanted > 0)
      for (const car of traffic?.snapshots ?? [])
        if (car.type === "police") blips.push({ ...car.position, kind: "police" });
    const waypoint = roadMap?.waypoint;
    if (waypoint) blips.push({ ...waypoint.position, kind: "waypoint" });
    return blips;
  }
  let safeVehicle: { id: string; position: Vec3; heading: number; onDeck: boolean } | undefined;
  let safePlayer = player.state.position;

  function recoverThroughSpawn(reset: (position: Vec3, heading: number) => void) {
    if (travelling) return;
    travelling = true;
    void streamer
      .update(spawn)
      .then(() => {
        const y = terrain.getHeightAt(spawn.x, spawn.z);
        if (y === undefined) return;
        lastStreamFocus = spawn;
        reset({ ...spawn, y }, heading);
      })
      .catch(() =>
        flash(
          tr(
            "Could not load a recovery point",
            "Não foi possível carregar um ponto de recuperação",
          ),
        ),
      )
      .finally(() => {
        travelling = false;
      });
  }

  /** Use the recent deck pose or the nearest loaded road for vehicle recovery. */
  function recoverVehicle(message: string) {
    const recovering = motor;
    if (!recovering) return;
    const v = vehicle.state;
    const reset = (position: Vec3, yaw: number) => {
      if (motor !== recovering || recovering.disposed) return;
      recovering.reset(position, yaw);
      recoveries++;
      flash(message);
    };
    const remembered = safeVehicle?.id === recovering.id ? safeVehicle : undefined;
    if (
      remembered?.onDeck &&
      Math.hypot(v.position.x - remembered.position.x, v.position.z - remembered.position.z) < 18 &&
      terrain.getHeightAt(remembered.position.x, remembered.position.z) !== undefined
    ) {
      reset(remembered.position, remembered.heading);
      return;
    }
    const road = nearestRoad(streamer.loaded.values(), v.position, {
      groundOnly: true,
      maxDistance: 300,
    });
    const spot = road ?? remembered?.position;
    if (spot) {
      const y = terrain.getHeightAt(spot.x, spot.z);
      if (y !== undefined) {
        const yaw = road?.heading ?? remembered?.heading ?? v.heading;
        reset({ x: spot.x, y, z: spot.z }, Math.cos(yaw - v.heading) < 0 ? yaw + Math.PI : yaw);
        return;
      }
    }
    const y = terrain.getHeightAt(v.position.x, v.position.z);
    if (y !== undefined && !insideBuilding(streamer.loaded.values(), v.position))
      reset({ ...v.position, y }, v.heading);
    else recoverThroughSpawn(reset);
  }
  function recoverPlayer(message: string) {
    const p = player.state.position;
    const reset = (position: Vec3, yaw: number) => {
      player.teleport(position, yaw);
      if (chase) {
        chase.yaw = yaw;
        chase.snap(player.state);
      }
      recoveries++;
      flash(message);
    };
    const deck = contacts?.deckSupport(safePlayer.x, safePlayer.z, safePlayer.y);
    if (deck && Math.hypot(safePlayer.x - p.x, safePlayer.z - p.z) < 18) {
      reset({ ...safePlayer, y: deck.height }, player.state.heading);
      return;
    }
    const spot =
      nearestRoad(streamer.loaded.values(), p, { groundOnly: true, maxDistance: 300 }) ??
      safePlayer;
    const y = terrain.getHeightAt(spot.x, spot.z);
    if (y === undefined) recoverThroughSpawn(reset);
    else reset({ x: spot.x, y, z: spot.z }, player.state.heading);
  }
  let recoveries = 0;
  const recoveryLog: { reason: string; x: number; y: number; z: number }[] = [];
  let locationTimer = 0;
  const actorPosition = () =>
    ride?.position ??
    (vehicle.state.driverId === "player" ? vehicle.state.position : player.state.position);
  /** QA autopilot: pure pursuit along a polyline at a target speed (m/s). */
  let autopilot:
    { path: { x: number; z: number }[]; speed: number; offset: number; index: number } | undefined;
  function autopilotCommand(
    pilot: NonNullable<typeof autopilot>,
    state: { position: { x: number; z: number }; heading: number; speedMps: number },
  ) {
    const { path } = pilot;
    const p = state.position;
    // Advance along the path while the next point is closer.
    let best = pilot.index;
    let bestD = Infinity;
    for (let i = pilot.index; i < Math.min(path.length, pilot.index + 40); i++) {
      const d = Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    pilot.index = best;
    const speed = Math.abs(state.speedMps);
    const lookahead = 4.5 + speed * 0.62;
    let travelled = 0;
    let target = path[Math.min(path.length - 1, best + 1)]!;
    let i = best;
    while (i < path.length - 1 && travelled < lookahead) {
      travelled += Math.hypot(path[i + 1]!.x - path[i]!.x, path[i + 1]!.z - path[i]!.z);
      i++;
      target = path[i]!;
    }
    const a = path[Math.max(0, i - 1)]!;
    const b = path[i]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const goal = {
      x: target.x + (-(b.z - a.z) / l) * pilot.offset,
      z: target.z + ((b.x - a.x) / l) * pilot.offset,
    };
    const desired = Math.atan2(-(goal.x - p.x), -(goal.z - p.z));
    let diff = desired - state.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const done = best >= path.length - 2;
    const curveSpeed = pilot.speed / (1 + Math.abs(diff) * 3);
    return {
      steer: Math.max(-1, Math.min(1, -diff * 2.4)),
      throttle: done ? 0 : Math.max(0, Math.min(1, (curveSpeed - speed) * 0.6)),
      brake: done || speed > curveSpeed + 2.1,
    };
  }
  let cameraOverride: { eye: [number, number, number]; look: [number, number, number] } | undefined;
  let missingGround = 0;
  let wallStrikes = 0;
  let watchdogTimer = 0;
  const submerged = (position: Vec3, depth = 0.9) => {
    const environment = world?.environment;
    return (
      environment !== undefined &&
      position.y < environment.state.waterLevel - depth &&
      environment.shoreField?.isWater(position.x, position.z) === true
    );
  };
  /** Catches the car or the player under the terrain or inside a building footprint. */
  function watchdog(seconds: number, driving: boolean) {
    watchdogTimer += seconds;
    if (watchdogTimer < 0.5 || travelling || ridingBica || ride || !streamed) return;
    watchdogTimer = 0;
    const pose = motor?.pose;
    if (motor && pose) {
      const ground = terrain.getHeightAt(pose.position.x, pose.position.z);
      const fell = ground !== undefined && pose.position.y < ground - 5;
      const tunnel =
        fell &&
        nearestRoad(streamer.loaded.values(), pose.position, {
          maxDistance: 12,
          filter: (edge) => edge.tunnel,
        });
      // Only a car near street level can be stuck inside a footprint: a bridge
      // deck or viaduct legitimately passes over warehouses and houses.
      const onDeck = pose.wheels.some(
        (wheel) =>
          wheel.contact &&
          wheel.contactColliderHandle !== undefined &&
          contacts?.isDeck(wheel.contactColliderHandle),
      );
      const atStreet = ground !== undefined && pose.position.y < ground + 4 && !onDeck;
      // A footprint hit must persist across two checks (one second) so a car
      // brushing a corner or crossing a mapped passage is never pulled out.
      const inFootprint =
        driving && atStreet && stuckInBuilding(streamer.loaded.values(), pose.position);
      wallStrikes = inFootprint ? wallStrikes + 1 : 0;
      const inWall = wallStrikes >= 2;
      const missingBelowMap = driving && ground === undefined && pose.position.y < -15;
      const water = driving && submerged(pose.position);
      const reason =
        fell && !tunnel
          ? "fell"
          : missingBelowMap
            ? "missing-ground"
            : water
              ? "water"
              : inWall
                ? "building"
                : undefined;
      if (reason) {
        recoveryLog.push({ reason, x: pose.position.x, y: pose.position.y, z: pose.position.z });
        if (recoveryLog.length > 20) recoveryLog.shift();
        wallStrikes = 0;
        recoverVehicle(tr("Recovered the car", "Veículo recuperado"));
      } else if (
        driving &&
        !fell &&
        !inFootprint &&
        pose.up.y > 0.5 &&
        pose.wheels.filter((wheel) => wheel.contact).length >= 2
      )
        safeVehicle = {
          id: motor.id,
          position: pose.groundPosition,
          heading: motor.state.heading,
          onDeck,
        };
    }
    if (!driving && walker) {
      const p = player.state.position;
      const ground = terrain.getHeightAt(p.x, p.z);
      const inWall =
        ground !== undefined && p.y < ground + 4 && insideBuilding(streamer.loaded.values(), p);
      if (inWall || submerged(p, 0.25) || p.y < (ground ?? -10) - 5)
        recoverPlayer(tr("Back on the street", "De volta à rua"));
      else if (walker.motion.grounded && ground !== undefined) safePlayer = p;
    }
  }
  /** Rights the car in place, as when it has rolled onto its roof or side. */
  function flipCar() {
    const v = vehicle.state;
    const p = player.state.position;
    const near = v.driverId === "player" || Math.hypot(p.x - v.position.x, p.z - v.position.z) <= 6;
    if (!near) return;
    recoverVehicle("Car reset");
  }
  /** Tries the door at `place`: the rules may keep it shut (R7 C12). */
  function enterPlace(place: InteriorPlace) {
    if (!interiors) return;
    const refusal = entryRefusal(place.kind, {
      driving: vehicle.state.driverId === "player",
      observed: observedNow,
      wantedLevel: police?.state.level ?? 0,
    });
    if (refusal) {
      flash(
        refusal === "watched"
          ? tr("Not with the police watching", "Não com a polícia a ver")
          : refusal === "wanted"
            ? tr(
                `${place.name} will not serve you while you are wanted`,
                `${place.name} não o serve enquanto for procurado`,
              )
            : tr("Leave the car first", "Saia do carro primeiro"),
      );
      return;
    }
    // Stand still at the door, so the figure inside is at rest.
    player.teleport(player.state.position, player.state.heading);
    interiors.enter(place, rig ? [rig.group] : [playerMesh]);
  }
  function leavePlace() {
    const place = interiors?.inside?.place;
    if (!interiors || !place) return;
    interiors.leave(() => {
      const x = place.door.x - Math.sin(place.heading) * 0.8;
      const z = place.door.z - Math.cos(place.heading) * 0.8;
      player.teleport(
        { x, y: groundHeight({ x, y: player.state.position.y, z }), z },
        place.heading,
      );
      if (chase) chase.yaw = place.heading;
    });
  }
  function interiorAction(id: InteriorActionId) {
    if (!interiors || !missions) return;
    if (id === "sleep") {
      interiors.blink(() => {
        const rest = sleepUntil(clock.state.timeOfDay);
        clock.setTimeOfDay(rest.wakeHour);
        missions.revive();
        if (rest.clearHeat) missions.clearWanted();
        const saved = missions.saveGame();
        const time = `${String(rest.wakeHour).padStart(2, "0")}:00`;
        flash(
          saved
            ? tr(`Slept until ${time} · game saved`, `Dormiu até às ${time} · jogo guardado`)
            : tr(`Slept until ${time}`, `Dormiu até às ${time}`),
        );
      });
    } else if (id === "coffee") {
      const order = orderCoffee(missions.snapshot.moneyEur, missions.health);
      if (order.ok) {
        missions.charge(order.costEur);
        missions.heal(order.heal);
        flash(tr(`A bica · +${order.heal} health`, `Uma bica · +${order.heal} de saúde`));
      } else
        flash(
          order.reason === "money"
            ? tr("Not enough for a coffee", "Não chega para um café")
            : tr("You are fine for now", "Está bem por agora"),
        );
    } else {
      const title = missions.startNextJob();
      flash(
        title
          ? tr(`Job taken · ${title}`, `Trabalho aceite · ${title}`)
          : missions.snapshot.mission.status === "active"
            ? tr("Finish the current job first", "Termine primeiro o trabalho atual")
            : tr("No jobs left on the board", "Não há mais trabalhos no quadro"),
      );
    }
  }
  /** F at a door goes in; inside, F leaves and 1 or 2 picks an action. True when the key was used. */
  function interiorKey(code: string) {
    if (!interiors) return false;
    const inside = interiors.inside;
    if (interiors.busy) return Boolean(inside) || code === "KeyF";
    if (inside) {
      if (inside.place.kind !== "garage") {
        if (code === "KeyF") leavePlace();
        const action = interiorActions(inside.place.kind).find(({ key }) => key === code);
        if (action) interiorAction(action.id);
      }
      // Indoors only the radio and the pause menu work.
      return code !== "KeyR";
    }
    if (code !== "KeyF" || vehicle.state.driverId || ride || ridingBica) return false;
    const place = interiors.nearby(player.state.position);
    if (!place) return false;
    enterPlace(place);
    return true;
  }
  window.addEventListener("keydown", (event) => {
    // T on the open map travels to the waypoint that was just clicked.
    if (event.code === "KeyT" && !event.repeat && roadMap?.open && roadMap.waypoint) {
      roadMap.close();
      void travelToWaypoint();
      return;
    }
    if (roadMap?.keyboardOwned) return;
    if (event.target instanceof Element && event.target.closest("input, select, textarea, summary"))
      return;
    keys.add(event.code);
    if (event.code === "KeyV" && !event.repeat) toggleCamera();
    if (event.repeat) return;
    if (inputSource?.paused) return;
    if (interiorKey(event.code)) return;
    if (event.code === "KeyH" && vehicle.state.driverId === "player") audio?.honk();
    if (event.code === "KeyR") audio?.nextStation();
    if (event.code === "KeyL" && vehicle.state.driverId === "player") {
      headlampMode = headlampMode === "auto" ? "on" : headlampMode === "on" ? "off" : "auto";
    }
    if (event.code === "KeyC" && missions) missions.photo();
    if (event.code === "KeyF" && panorama) {
      panorama = undefined;
      return;
    }
    if (event.code === "KeyF" && missions && !vehicle.state.driverId && !ride && !ridingBica) {
      const tile = missions.collectTile(player.state.position);
      if (tile) {
        flash(tr(`Azulejo found · ${tile} · +€20`, `Azulejo encontrado · ${tile} · +€20`));
        return;
      }
    }
    if (event.code === "KeyF" && transit && !vehicle.state.driverId && !ridingBica) {
      if (ride) {
        const exit = ride.alight();
        if (exit) {
          player.teleport(exit.position, exit.heading);
          if (chase) chase.yaw = exit.heading;
          ride = undefined;
          cabView = false;
        } else
          flash(
            tr("Wait for the next stop", "Espere pela próxima paragem") +
              (ride.nextStop ? `: ${ride.nextStop}` : ""),
          );
        return;
      }
      if (!bica?.nearby(player.state.position)) {
        const offer = transit.boardable(player.state.position);
        if (offer) {
          ride = offer.board();
          if (ride) flash(tr(`Boarded ${offer.label}`, `Embarcou · ${offer.label}`));
          return;
        }
      }
    }
    if (event.code === "KeyF" && landmarks && !vehicle.state.driverId && !ride && !ridingBica) {
      const view = landmarks.viewpoint(player.state.position);
      if (view) {
        startPanorama(view);
        return;
      }
    }
    if (event.code === "KeyF" && bica && !vehicle.state.driverId) {
      if (ridingBica) {
        const exit = bica.alight();
        if (exit) {
          player.teleport(exit.position, exit.heading);
          if (chase) chase.yaw = exit.heading;
          ridingBica = false;
        }
      } else if (bica.nearby(player.state.position)) {
        ridingBica = bica.board();
      }
    }
    if (event.code === "KeyE") interactWithCar();
    if (event.code === "KeyQ" && ride?.kind === "tram") cabView = !cabView;
    if (!vehicle.state.driverId && !ridingBica && !ride) {
      if (event.code === "KeyQ") walker?.punch();
      if (event.code === "KeyX") walker?.toggleCover();
    }
    if (event.code === "KeyT" && roadMap) void travelToWaypoint();
    if (event.code === "KeyB" && motor) flipCar();
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  const target = new Vector3();
  const UP = new Vector3(0, 1, 0);
  const cameraPosition = new Vector3();
  const vehicleCameraPivot = new Vector3();
  const vehicleCameraProbe = walkers?.composeCameraProbes(
    contacts?.obstacleProbe,
    walkers.createTerrainCameraProbe(terrain),
  );
  let elapsed = performance.now();
  let accumulator = 0;
  let frames = 0;
  let lastStreamFocus = player.state.position;
  let lastShadowRevision = -1;
  const lastShadowFocus = new Vector3();
  let lastShadowHour = -1;
  let lastShadowUpdateAt = -Infinity;
  let lastSignalTime = -1;
  let wasInteracting = false;
  let lookingBack = false;
  let carLook = 0;
  let carPitch = 0;
  let nextSoundUpdate = -1;
  let soundShore: Vec3 | null = null;
  let soundSiren: MovingSound | undefined;
  let soundTram: MovingSound | undefined;
  const step = 1 / 60;
  physics.timestep = step;
  let lastMinutes = -1;
  let previousWalker: PlayerState | undefined;
  let latestWalker: PlayerState | undefined;

  function frame(now: number) {
    const frameMs = now - elapsed;
    const frameSeconds = Math.min(frameMs / 1000, 0.1);
    elapsed = now;
    shell?.pollGamepad();
    if (roadMap?.keyboardOwned) {
      keys.clear();
      inputSource?.mapper.clearHeld();
      return;
    }
    const input = inputSource?.read(frameSeconds);
    if (inputSource?.paused) {
      const paused = tr("Paused · Esc resume", "Em pausa · Esc retomar");
      if (controls!.textContent !== paused) controls!.textContent = paused;
      return;
    }
    if (post && !software && post.quality !== "cinematic" && frames > 0 && !document.hidden) {
      if (automatic && post.quality === "balanced" && picker(frameMs, renderScale)) {
        automatic = false;
        // Keep the reduced resolution. Restoring it here would cancel the
        // benefit of dropping the post passes on a GPU-bound machine.
        post.setQuality("fast");
        resize();
        if (graphicsMode) graphicsMode.value = "fast";
        shell?.displayQuality("fast", false);
        try {
          sessionStorage.setItem(recommendationKey, "fast");
        } catch {
          // Still applies for this play session.
        }
      }
      const scale = scaleController.sample(frameMs, 1000 / 60);
      if (scale !== undefined) {
        renderScale = scale;
        resize();
      }
    }
    accumulator += frameSeconds;
    if (input?.interact && !wasInteracting && !keys.has("KeyE") && !interiorKey("KeyF"))
      interactWithCar();
    wasInteracting = input?.interact ?? false;
    if (motor?.disposed && starter) selectMotor(starter);
    const driving = vehicle.state.driverId === "player";
    if (ride) ride = transit?.ride();
    const indoors = interiors?.inside;
    const walking = !driving && !ridingBica && !ride && !indoors;
    const transitTraffic = transit?.streetVehicles() ?? [];
    const crossings: TrafficObstacle[] = [...(crowd?.crossers() ?? [])].map((person) => ({
      kind: "pedestrian",
      position: person.state.position,
      velocity: person.state.velocity,
      halfLength: 0.35,
      halfWidth: 0.35,
    }));
    if (real && motorPool && motors) spawnRanks(actorPosition());
    for (const { handle } of owned.values()) {
      const at = handle.state.position;
      const focus = actorPosition();
      handle.setActive(
        (handle === motor && driving) || Math.hypot(at.x - focus.x, at.z - focus.z) < 280,
      );
    }
    let steer = input?.right ?? pressed("KeyD") - pressed("KeyA");
    let forward = input?.forward ?? pressed("KeyW") - pressed("KeyS");
    let braking = keys.has("Space") || Boolean(input?.jump);
    const handbrake = motor
      ? Boolean(input?.sprint || keys.has("ShiftLeft") || keys.has("ShiftRight"))
      : braking;
    if (autopilot && driving) {
      const command = autopilotCommand(autopilot, vehicle.state);
      steer = command.steer;
      forward = command.throttle;
      braking = command.brake;
    }
    vehicle.setInputs({
      throttle: driving && !indoors ? forward : 0,
      steering: steer,
      // Automatic hold: a stopped car with no pedal input stays put on Lisbon's hills.
      brake:
        motor &&
        (!driving ||
          braking ||
          indoors ||
          (forward === 0 && Math.abs(vehicle.state.speedMps) < 0.8))
          ? 1
          : 0,
      handbrake: driving && handbrake,
      horn: false,
    });
    const movement: PlayerInput = {
      forward: walking ? forward : 0,
      right: walking && input ? steer : 0,
      lookX: walking && !input ? steer * 1.8 * step : 0,
      lookY: 0,
      sprint: input?.sprint ?? (keys.has("ShiftLeft") || keys.has("ShiftRight")),
      jump: walking && Boolean(input?.jump),
      interact: false,
    };
    player.setInputs(movement);
    if (chase && input && walking && (input.lookX || input.lookY))
      chase.look(input.lookX, input.lookY);
    while (accumulator >= step) {
      vehicle.step(step);
      for (const { handle } of owned.values()) if (handle !== motor) handle.step(step);
      if (walking) {
        previousWalker = player.state;
        player.step(step);
        latestWalker = player.state;
      } else {
        previousWalker = latestWalker = undefined;
      }
      const obstacles: TrafficObstacle[] = [...transitTraffic, ...crossings];
      if (driving && motor) {
        const state = motor.state;
        obstacles.push({
          kind: "player",
          position: state.position,
          velocity: state.velocity,
          halfWidth: motor.spec.halfExtents.x,
          halfLength: motor.spec.halfExtents.z,
          heading: state.heading,
        });
      } else if (walking) {
        const state = player.state;
        obstacles.push({
          kind: "player",
          position: state.position,
          velocity: state.velocity,
          halfWidth: 0.3,
          halfLength: 0.3,
        });
      }
      // The car the player left, and any other game-owned car (starter, ranks) nearby.
      const focus = actorPosition();
      for (const parked of new Set([motor, ...[...owned.values()].map(({ handle }) => handle)])) {
        if (!parked || (driving && parked === motor)) continue;
        const state = parked.state;
        if (Math.hypot(state.position.x - focus.x, state.position.z - focus.z) > 200) continue;
        obstacles.push({
          kind: "parked",
          position: state.position,
          velocity: state.velocity,
          halfWidth: parked.spec.halfExtents.x,
          halfLength: parked.spec.halfExtents.z,
          heading: state.heading,
        });
      }
      traffic?.step(
        step,
        driving
          ? vehicle.state.position
          : bica && ridingBica
            ? bica.state.position
            : ride
              ? ride.position
              : player.state.position,
        motor,
        obstacles,
      );
      if (motor) physics.step();
      if (walking) checkPlayerHit();
      if (driving && motor && police) {
        const hit = officers?.checkVehicleHit(motor) ?? crowd?.checkVehicleHit(motor);
        if (hit) events.emit("pedestrian:vehicle-hit", hit);
      }
      clock.tick(step);
      accumulator -= step;
    }

    watchdog(frameSeconds, driving);
    locationTimer += frameSeconds;
    if (real && streamed && locationTimer > 0.5) {
      locationTimer = 0;
      const where = ride
        ? ride.label
        : (landmarks?.nearest(actorPosition(), 120) ?? districtAt(actorPosition()).name);
      const label = document.querySelector(".location span");
      const text = where === "Almada" ? "Almada" : `${where}, Lisboa`;
      if (label && label.textContent !== text) label.textContent = text;
      game!.dataset.district = districtAt(actorPosition()).id;
    }
    const actor = ride
      ? ride
      : ridingBica && bica
        ? bica.state
        : driving
          ? vehicle.state
          : player.state;
    const p = actor.position;
    // The QA camera override streams around its eye instead of the actor.
    const focus = cameraOverride ? { x: cameraOverride.eye[0], y: 0, z: cameraOverride.eye[2] } : p;
    if (traffic && clock.state.elapsedSeconds - lastSignalTime > 0.23) {
      world?.updateSignals(traffic.signalFace, focus);
      lastSignalTime = clock.state.elapsedSeconds;
    }
    landmarks?.update(focus, frameSeconds);
    // Miradouro lamps and the floodlit Santa Justa iron follow the street lamps.
    // Same ramp as the street lamps below (floodlightLevel in the landmark kit).
    landmarks?.setNight(
      Math.min(1, Math.max(0, (0.5 - (world?.environment?.state.daylight ?? 1)) / 0.3)),
    );
    roadMap?.update(p, actor.heading, driving ? vehicle.state.speedMps : 0, clock.state.timeOfDay);
    if (audio?.enabled && now >= nextSoundUpdate) {
      nextSoundUpdate = now + 190;
      const shore = world?.environment?.shoreField;
      soundShore = null;
      if (shore) {
        shoreSearch: for (const radius of [10, 28, 54, 92, 136]) {
          for (const direction of SHORE_PROBES) {
            const x = p.x + radius * direction.x;
            const z = p.z + radius * direction.z;
            if (shore.isWater(x, z)) {
              soundShore = { x, y: 1, z };
              break shoreSearch;
            }
          }
        }
      }
      soundSiren = nearestSound(
        traffic?.snapshots ?? [],
        p,
        125,
        (car) => car.policeMode !== undefined,
      );
      const tram = nearestSound(transitTraffic, p, 85, ({ station }) => !station);
      soundTram = tram && {
        position: tram.position,
        speedMps: Math.hypot(tram.velocity.x, tram.velocity.z),
      };
    }
    // While a teleport awaits its destination tiles, re-streaming the old spot
    // would unload them again; travel owns the streamer until it lands.
    if (!travelling && Math.hypot(focus.x - lastStreamFocus.x, focus.z - lastStreamFocus.z) >= 5) {
      lastStreamFocus = focus;
      void streamer.update(focus);
    }
    // Self-heal: if the ground under the actor is missing, ask for it again.
    if (!travelling && !cameraOverride && streamed && terrain.getHeightAt(p.x, p.z) === undefined) {
      missingGround += frameSeconds;
      if (missingGround > 1) {
        missingGround = 0;
        lastStreamFocus = p;
        void streamer.update(p);
      }
    } else missingGround = 0;
    playerMesh.visible = walking && !rig;
    const playerState = player.state;
    const body = playerState.position;
    const visibleWalker =
      rig && walking && previousWalker && latestWalker === playerState
        ? renderPlayerPose(previousWalker, playerState, accumulator / step)
        : playerState;
    playerMesh.position.set(body.x, groundHeight(body) + 0.83, body.z);
    if (rig && walker && animator && walkers) {
      rig.group.visible = walking;
      rig.group.position.copy(visibleWalker.position);
      rig.group.rotation.y = visibleWalker.heading;
      animator.update(frameSeconds, walkers.animationSnapshotFromMotion(walker.motion));
      walkers.applyPlayerPose(rig, animator.state);
      if (indoors && indoors.place.kind !== "garage") {
        const { position, heading: facing } = indoors.set.stand;
        rig.group.visible = true;
        rig.group.position.copy(position);
        rig.group.rotation.y = facing;
      }
    }
    const v = vehicle.state;
    car.position.set(v.position.x, groundHeight(v.position), v.position.z);
    car.rotation.y = v.heading;
    const motorPose = motor?.pose;
    if (contactShadows && walker) {
      contactShadows.walker(
        visibleWalker.position,
        walker.motion.slopeNormal,
        visibleWalker.heading,
        walking && walker.motion.grounded && !(startOnTitle && frames === 0),
      );
      if (motor && motorPose) {
        const { x: halfWidth, z: halfLength } = motor.spec.halfExtents;
        contactShadows.vehicle(motorPose, v.heading, halfWidth * 2, halfLength * 2);
      } else contactShadows.hideCar();
    }
    if (audio?.enabled) {
      const speed = Math.abs(v.speedMps);
      const grounded = motorPose?.wheels.some((wheel) => wheel.contact) ?? false;
      const sideSpeed = motorPose
        ? Math.abs(v.velocity.x * motorPose.right.x + v.velocity.z * motorPose.right.z)
        : 0;
      const tyreSlip =
        driving && grounded
          ? Math.min(1, sideSpeed / 4 + (handbrake ? speed / 10 : braking ? speed / 50 : 0))
          : 0;
      const foot = walking ? walker?.motion : undefined;
      audio.update(frameSeconds, p, actor.heading, driving ? Math.abs(forward) : null, {
        tyreSlip,
        shore: soundShore,
        crowdDensity: indoors ? 0 : crowd?.streetDemand(p),
        buskerDistance: indoors ? undefined : crowd?.buskers.nearest(p)?.distance,
        siren: soundSiren,
        tram: soundTram,
        walk: foot && {
          speedMps: foot.speed,
          grounded: foot.grounded && foot.action !== "knockdown",
          surface: foot.grounded && foot.speed >= 0.7 ? (world?.footSurface(p) ?? "soft") : "soft",
        },
      });
    }
    if (motor && motorPose && motors && motorVisual) {
      motors.syncVehicleVisual(motorVisual, motorPose);
      motorVisual.updateDamage(motor, frameSeconds);
      const bay = indoors?.set.car;
      if (bay) {
        const lift = motorPose.position.y - groundHeight(motorPose.position);
        motorVisual.group.position.set(bay.position.x, bay.position.y + lift, bay.position.z);
        motorVisual.group.quaternion.setFromAxisAngle(UP, bay.heading);
      }
    }
    onboarding?.update({
      position: p,
      driving,
      speed: Math.abs(v.speedMps),
      braking: braking || handbrake,
      missionActive: missions?.snapshot.mission.status === "active",
      objectiveId: missions?.snapshot.objective?.id,
      hide: Boolean(roadMap?.open),
      deltaSeconds: frameSeconds,
    });
    const daylightNow = world?.environment?.state.daylight ?? 1;
    interiors?.step(frameSeconds, daylightNow);
    const lamps = Math.min(1, Math.max(0, (0.5 - daylightNow) / 0.3));
    motors?.setVehicleReflections(0.12 + 0.88 * daylightNow);
    const headlamps = headlampMode === "on" ? 1 : headlampMode === "off" || !driving ? 0 : lamps;
    motorVisual?.setLights(headlamps, driving && (braking || handbrake));
    for (const { handle, visual } of owned.values()) {
      if (handle === motor || !motors) continue;
      motors.syncVehicleVisual(visual, handle.pose);
      visual.updateDamage(handle, frameSeconds);
      visual.setLights(lamps);
    }
    if (headlampBeam) headlampBeam.intensity = 45 * headlamps;
    const roadTraffic = traffic?.draw(lamps, frameSeconds, focus, motor);
    if (transit) {
      const blockers = [vehicle.state.position];
      if (walking) blockers.push(player.state.position);
      transit.update(frameSeconds, p, blockers, lamps, roadTraffic?.positions ?? []);
    }
    const observed = police?.update(
      frameSeconds,
      {
        position: p,
        heading: actor.heading,
        speedMps: driving ? Math.abs(v.speedMps) : walking ? (walker?.motion.speed ?? 0) : 0,
        driving,
        // Among the passengers of a tram, a patrol cannot pick the suspect out.
        // Indoors nobody can see the player at all (R7 C12).
        hidden: ride?.kind === "tram" || Boolean(indoors),
      },
      () => {
        const limit = nearestRoad(streamer.loaded.values(), p, { maxDistance: 12 })?.edge.speedKph;
        return limit && limit > 0 ? limit / 3.6 : undefined;
      },
    );
    observedNow = Boolean(observed);
    const officerProximity = officers?.update(
      frameSeconds,
      {
        level: police?.state.level ?? 0,
        suspect: p,
        units: (traffic?.snapshots ?? []).filter(({ type }) => type === "police"),
        standoffM: driving ? 2.6 : 1,
      },
      p,
    );
    const heatTuning = districtHeat?.tuning(p);
    if (missions) {
      missions.step(
        frameSeconds,
        {
          position: p,
          heading: actor.heading,
          mode: driving
            ? motor?.type === "taxi" || motor?.type === "tuktuk"
              ? motor.type
              : "drive"
            : ride?.kind === "tram" || ride?.kind === "ferry"
              ? ride.kind
              : ride || ridingBica
                ? "transit"
                : "walk",
          destination: ride?.destination,
          covering: walker?.motion.action === "cover",
          sprinting: walker?.motion.sprinting,
          onDeck: motorPose?.wheels.some(
            (wheel) =>
              wheel.contact &&
              wheel.contactColliderHandle !== undefined &&
              contacts?.isDeck(wheel.contactColliderHandle),
          ),
        },
        observed,
        indoors?.place.kind === "safehouse"
          ? { ...heatTuning, decay: (heatTuning?.decay ?? 1) * SAFEHOUSE_DECAY }
          : heatTuning,
      );
      districtHeat?.step(frameSeconds);
      if (garageService) repaintGarage(frameSeconds, p, driving, Math.abs(v.speedMps), !!observed);
    }
    let detaining = 0;
    let arrestNear = Infinity;
    if (police && missions && !ride && !ridingBica && !outcomePending && !indoors) {
      let nearestPoliceM = Infinity;
      let policeSpeedMps = 0;
      for (const unit of traffic?.snapshots ?? []) {
        if (unit.type !== "police") continue;
        const distance = Math.hypot(unit.position.x - p.x, unit.position.z - p.z);
        if (distance >= nearestPoliceM) continue;
        nearestPoliceM = distance;
        policeSpeedMps = Math.abs(unit.speedMps);
      }
      const held = arrest.update(frameSeconds, {
        level: police.state.level,
        nearestPoliceM,
        policeSpeedMps,
        nearestOfficerM: officerProximity?.distanceM,
        officerSpeedMps: officerProximity?.speedMps,
        playerSpeedMps: Math.abs(driving ? v.speedMps : (walker?.motion.speed ?? 0)),
        driving,
      });
      detaining = held.progress;
      arrestNear = nearestPoliceM;
      if (held.arrested) void resolveOutcome("detained");
      else if (missions.health <= 0) void resolveOutcome("hospital");
    }
    if (search.has("qa")) {
      game!.dataset.arrest = detaining.toFixed(2);
      game!.dataset.arrestNear = arrestNear.toFixed(1);
      game!.dataset.officers = String(officers?.count ?? 0);
      game!.dataset.officerNear = (officerProximity?.distanceM ?? Infinity).toFixed(1);
    }
    if (police) {
      const state = police.state;
      game!.dataset.wanted = String(state.level);
      const progress = missions?.snapshot;
      pursuitHud?.update(frameSeconds, p, actor.heading, state, {
        language,
        health: progress?.health ?? 100,
        moneyEur: progress?.moneyEur ?? 0,
        speedMps: v.speedMps,
        driving,
        route: roadMap?.route ?? [],
        missionPosition: progress?.objective?.position,
        blips: radarBlips(driving, state.level),
        notice: now < noticeUntil ? notice : undefined,
      });
    }
    bica?.step(frameSeconds, p);
    const bicaState = bica?.state;
    crowd?.update(
      frameSeconds,
      p,
      Math.abs(v.speedMps) > 2
        ? [v.position, ...(roadTraffic?.hazards ?? [])]
        : (roadTraffic?.hazards ?? []),
      traffic?.crossingOpen,
      transit?.streetVehicles(false),
      transit?.tramPlatforms,
      [
        ...(motor
          ? [
              {
                position: v.position,
                heading: v.heading,
                speed: Math.abs(v.speedMps),
                halfLength: motor.spec.halfExtents.z,
                halfWidth: motor.spec.halfExtents.x,
              },
            ]
          : []),
        ...(roadTraffic?.boxes ?? []),
      ],
      driving
        ? []
        : [
            {
              position: player.state.position,
              radius: Math.hypot(player.state.velocity.x, player.state.velocity.z) > 4 ? 6 : 3.4,
            },
          ],
    );
    let controlText = walker
      ? tr(
          "WASD walk · Shift sprint · Space jump · Q punch · X cover · Drag to look",
          "WASD andar · Shift correr · Espaço saltar · Q soco · X abrigo · Arrastar para olhar",
        )
      : "WASD walk · Shift run · E enter car";
    if (driving)
      controlText = audio
        ? tr(
            "WASD drive · Space brake · Shift handbrake · H horn · L lights · X look back · B reset · E exit",
            "WASD conduzir · Espaço travar · Shift travão de mão · H buzina · L luzes · X olhar atrás · B endireitar · E sair",
          )
        : "WASD drive · Space brake · Shift handbrake · L lights · X look back · B reset · E exit";
    if (!driving && walking && motorPool) {
      const nearby = nearestEnterable(p);
      if (nearby)
        controlText = tr(
          `E enter ${nearby.spec.label} · WASD walk · Shift sprint`,
          `E entrar · ${nearby.spec.label} · WASD andar · Shift correr`,
        );
    }
    if (roadMap && !ridingBica && !ride)
      controlText += tr(" · M map · T travel", " · M mapa · T viajar");
    const offer = walking && transit && !bica?.nearby(p) ? transit.boardable(p) : undefined;
    if (ride)
      controlText = ride.canAlight
        ? tr(
            `${ride.label} · F get off${ride.nextStop ? ` at ${ride.nextStop}` : ""}`,
            `${ride.label} · F sair${ride.nextStop ? ` em ${ride.nextStop}` : ""}`,
          )
        : `${ride.label} · ${tr("Next stop", "Próxima paragem")} · ${ride.nextStop ?? tr("terminus", "terminal")}`;
    else if (offer)
      controlText = tr(
        `F board ${offer.label} · WASD walk`,
        `F embarcar · ${offer.label} · WASD andar`,
      );
    else if (panorama) controlText = `${panorama.name} · F or W to look away`;
    else if (walking && landmarks?.viewpoint(p))
      controlText = `F take in the view · ${landmarks.viewpoint(p)!.name}`;
    else if (ridingBica)
      controlText = bicaState?.doorOpen ? "F get off Bica" : "Bica · Get off at the next stop";
    else if (walking && bica?.nearby(p) && bicaState?.doorOpen)
      controlText = tr("F board Bica · WASD walk", "F entrar na Bica · WASD andar");
    if (ride?.kind === "tram")
      controlText += cabView
        ? tr(" · Q exterior view", " · Q vista exterior")
        : tr(" · Q cab view", " · Q vista da cabina");
    if (walking && missions?.nearbyTile(p))
      controlText = tr("F collect azulejo", "F recolher azulejo");
    if (walking && walker?.motion.action === "cover")
      controlText = tr(
        "In cover · Move along the wall · X leave cover",
        "Em abrigo · Mova-se junto ao muro · X sair",
      );
    if (walking && walker?.motion.action === "knockdown")
      controlText = tr("Getting back up…", "A levantar-se…");
    const door = walking && !ride ? interiors?.nearby(p) : undefined;
    if (door)
      controlText = tr(`F enter ${door.name} · WASD walk`, `F entrar · ${door.name} · WASD andar`);
    if (indoors)
      controlText =
        indoors.place.kind === "garage"
          ? tr(
              `${indoors.place.name} · the crew is at work`,
              `${indoors.place.name} · a equipa está a trabalhar`,
            )
          : [
              indoors.place.name,
              ...interiorActions(indoors.place.kind).map(({ label }) => label[language]),
              tr("F leave", "F sair"),
            ].join(" · ");
    if (now < noticeUntil && !ridingBica && !pursuitHud) controlText = notice;
    if (detaining > 0.12)
      controlText = driving
        ? tr("Police are boxing you in · Drive away!", "A polícia está a cercá-lo · Fuja!")
        : tr("Police are detaining you · Run!", "A polícia está a detê-lo · Fuja!");
    if (controls!.textContent !== controlText) controls!.textContent = controlText;
    const height = ride
      ? ride.position.y - 1
      : driving && motor && motorPose
        ? motorPose.position.y - motor.spec.rideHeight
        : walking && walker
          ? p.y
          : groundHeight(p);
    const lookBack = driving && keys.has("KeyX");
    const yawStep = driving ? (input?.lookX ?? 0) : 0;
    const pitchStep = driving ? (input?.lookY ?? 0) : 0;
    const recenter = Math.exp(-5 * frameSeconds);
    carLook = yawStep ? Math.max(-1.6, Math.min(1.6, carLook + yawStep)) : carLook * recenter;
    carPitch = pitchStep
      ? Math.max(-0.65, Math.min(0.65, carPitch + pitchStep))
      : carPitch * recenter;
    const facing = lookBack ? -1 : 1;
    const viewHeading = actor.heading + (driving && !lookBack ? carLook : 0);
    const forwardX = -Math.sin(viewHeading) * facing;
    const forwardZ = -Math.cos(viewHeading) * facing;
    const speedCamera = driving ? Math.min(1, Math.abs(v.speedMps) / 30) : 0;
    const cameraDistance = aerial ? 150 : (ride?.camera.distance ?? 7.1 + speedCamera * 1.4);
    const targetDistance = aerial ? 80 : 2;
    target.set(p.x + forwardX * targetDistance, height + 1.4, p.z + forwardZ * targetDistance);
    cameraPosition.set(
      p.x - forwardX * cameraDistance,
      height +
        (aerial
          ? 145
          : (ride?.camera.height ?? 4.1 + speedCamera * 0.8) + (driving ? carPitch * 4 : 0)),
      p.z - forwardZ * cameraDistance,
    );
    if (panorama && (forward !== 0 || (steer !== 0 && !walking) || driving)) panorama = undefined;
    let cameraShortened = false;
    if (panorama) {
      panorama.t += frameSeconds;
      const yaw = panorama.heading + Math.sin(panorama.t * 0.3) * 0.6;
      const { eye } = panorama;
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(eye.x - Math.sin(yaw) * 80, eye.y - 14, eye.z - Math.cos(yaw) * 80);
      if (panorama.t > 21) panorama = undefined;
    } else if (cameraOverride) {
      camera.position.set(...cameraOverride.eye);
      camera.lookAt(...cameraOverride.look);
    } else if (indoors) {
      camera.position.copy(indoors.set.camera.eye);
      camera.lookAt(indoors.set.camera.look);
    } else if (frames === 0 && startOnTitle && !scenic && !atBica) {
      camera.position.set(-49, 14, 57);
      camera.lookAt(-46, 7, -73);
      if (rig) rig.group.visible = false;
    } else if (cabView && ride?.kind === "tram" && !aerial) {
      const dx = -Math.sin(ride.heading);
      const dz = -Math.cos(ride.heading);
      camera.position.set(p.x + dx * 4.2, p.y + 1.15, p.z + dz * 4.2);
      camera.lookAt(p.x + dx * 35, p.y + 0.85, p.z + dz * 35);
    } else if (chase && walking && !aerial) chase.update(frameSeconds, visibleWalker);
    else {
      if (
        frames === 0 ||
        lookBack !== lookingBack ||
        camera.position.distanceToSquared(cameraPosition) > 130 ** 2
      )
        camera.position.copy(cameraPosition);
      else camera.position.lerp(cameraPosition, 1 - Math.exp(-7 * frameSeconds));
      if (driving && !aerial) {
        vehicleCameraPivot.set(p.x, height + 1.55, p.z);
        cameraShortened =
          walkers?.constrainCameraBoom(
            camera.position,
            vehicleCameraPivot,
            vehicleCameraProbe,
            0.38,
          ) ?? false;
      }
      camera.lookAt(target);
    }
    const nextFov = 54 + (!cameraOverride && !aerial && !panorama ? speedCamera * 5 : 0);
    const fov = camera.fov + (nextFov - camera.fov) * (1 - Math.exp(-4 * frameSeconds));
    if (Math.abs(fov - camera.fov) > 0.025) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    lookingBack = lookBack;
    const minutes = Math.floor(clock.state.timeOfDay * 60);
    if (minutes !== lastMinutes) {
      lastMinutes = minutes;
      time!.textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }
    const environment = world?.environment?.update(clock.state, camera);
    const details = world?.details?.update(environment?.daylight ?? 1);
    const windowGlow = world?.updateBuildingLight(
      environment?.daylight ?? 1,
      environment?.sunset ?? 0,
    );
    if (
      renderer.shadowMap.enabled &&
      world &&
      now - lastShadowUpdateAt > 75 &&
      (world.shadowRevision !== lastShadowRevision ||
        camera.position.distanceToSquared(lastShadowFocus) > 24 ** 2 ||
        Math.abs(clock.state.timeOfDay - lastShadowHour) > 0.12)
    ) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowRevision = world.shadowRevision;
      lastShadowUpdateAt = now;
      lastShadowFocus.copy(camera.position);
      lastShadowHour = clock.state.timeOfDay;
    }
    world?.updateDistantVisibility(camera);
    const crowdMetrics = crowd?.render(p, frameSeconds, camera);
    if (post) post.render(environment?.night ?? 0, environment?.wetness ?? 0);
    else renderer.render(scene, camera);
    game!.dataset.frame = String(++frames);
    game!.dataset.mode = ridingBica || ride ? "transit" : driving ? "vehicle" : "on-foot";
    game!.dataset.position = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
    game!.dataset.chunks = String(streamer.loaded.size);
    if (world) {
      game!.dataset.chunkDecode = world.workerDecoding ? "worker" : "main";
      game!.dataset.occludedBuildings = String(world.occludedBuildings);
    }
    if (world) game!.dataset.buildings = String(world.buildingCount);
    if (post) game!.dataset.graphics = post.quality;
    if (post && search.has("qa")) game!.dataset.renderScale = renderScale.toFixed(2);
    if (world && real) game!.dataset.pitchedRoofs = String(world.pitchedRoofCount);
    if (world && real) game!.dataset.roadSignals = String(world.signalCount);
    if (walker) {
      game!.dataset.grounded = String(walker.state.grounded);
      game!.dataset.playerY = walker.state.position.y.toFixed(2);
      game!.dataset.playerAction =
        walker.motion.action ?? (walker.motion.climbing ? "climb" : "move");
    }
    if (motor) {
      game!.dataset.vehicleSpeed = v.speedMps.toFixed(2);
      game!.dataset.vehicleType = v.type;
      game!.dataset.vehicleIntegrity = v.integrity.toFixed(2);
    }
    if (motorPose) {
      game!.dataset.wheelsOnDeck = String(
        motorPose.wheels.filter(
          (wheel) =>
            wheel.contact &&
            wheel.contactColliderHandle !== undefined &&
            contacts?.isDeck(wheel.contactColliderHandle),
        ).length,
      );
    }
    if (roadTraffic) {
      game!.dataset.traffic = String(roadTraffic.population);
      game!.dataset.trafficMoving = String(roadTraffic.moving);
    }
    if (crowdMetrics) game!.dataset.pedestrians = String(crowdMetrics.instances);
    if (bicaState) {
      game!.dataset.bicaDistance = bicaState.distanceM.toFixed(2);
      game!.dataset.bicaDoors = bicaState.doorOpen ? "open" : "closed";
    }
    if (environment) {
      game!.dataset.waterChunks = String(environment.waterChunks);
      game!.dataset.sunElevation = environment.sun.altitude.toFixed(2);
      game!.dataset.weather = clock.state.weather.kind;
      if (search.has("qa")) {
        game!.dataset.wetness = environment.wetness.toFixed(3);
        game!.dataset.cameraShortened = String(cameraShortened);
      }
      game!.dataset.windowGlow = (windowGlow ?? 0).toFixed(2);
    }
    if (landmarks) game!.dataset.landmarks = landmarks.loaded.join(",");
    if (details) {
      game!.dataset.arch = details.arch?.toFixed(2) ?? "";
      game!.dataset.belem = details.belem?.toFixed(2) ?? "";
      game!.dataset.trees = String(details.trees);
      game!.dataset.lamps = String(details.lamps);
      game!.dataset.streetTrees = String(details.streetTrees);
      game!.dataset.streetLamps = String(details.streetLamps);
      game!.dataset.lampGlow = details.lampGlow.toFixed(2);
    }
    if (frames === 1) {
      world?.paceInstallation();
      if (loadingShell) loadingShell.hidden = true;
      shell?.onFirstFrame();
    }
  }

  loadingStage(100, "Ready", "Pronto");
  const locationLabel = document.querySelector(".location span");
  if (streamed && locationLabel) {
    locationLabel.textContent =
      scenic?.label ??
      (atBica
        ? "Largo do Calhariz, Lisboa"
        : real
          ? "Praça do Comércio, Lisboa"
          : "Streamed world preview");
  }
  const credits = document.querySelector<HTMLElement>("#credits");
  const creditSources = document.querySelector<HTMLElement>("#credit-sources");
  if (real && world && credits && creditSources) {
    game.dataset.world = "real";
    game.dataset.roadTurnRules = String(world.roadMetadata.turns.length);
    const qaHost = window as Window & { __lisboaQA?: Record<string, unknown> };
    qaHost.__lisboaQA = {
      ...qaHost.__lisboaQA,
      captureRoadSurface: world.captureRoadSurface,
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
      /** Streams the destination, then places the player (and car when driving). */
      async teleport(x: number, z: number, heading = 0, drive = false) {
        if (![x, z, heading].every(Number.isFinite)) throw new Error("teleport needs finite x, z");
        travelling = true;
        try {
          await streamer.update({ x, z });
        } finally {
          travelling = false;
        }
        const safe = safeGroundPoint(streamer.loaded.values(), { x, z }, heading);
        const goal = { x: safe.x, y: 0, z: safe.z };
        lastStreamFocus = goal;
        const ground = { ...goal, y: groundHeight(goal) };
        if (drive && !vehicle.state.driverId) vehicle.enter("player");
        if (vehicle.state.driverId === "player") motor?.reset(ground, safe.heading);
        else player.teleport(ground, safe.heading);
        if (chase) chase.yaw = safe.heading;
        return { x: safe.x, z: safe.z, heading: safe.heading, snapped: safe.snapped };
      },
      /** Pins the camera at a world position looking at a target (screenshots); null releases it. */
      async view(eye: [number, number, number] | null, look?: [number, number, number]) {
        if (!eye || !look) {
          cameraOverride = undefined;
          return;
        }
        travelling = true;
        try {
          await streamer.update({ x: eye[0], z: eye[2] });
        } finally {
          travelling = false;
        }
        lastStreamFocus = { x: eye[0], y: 0, z: eye[2] };
        cameraOverride = { eye, look };
      },
      /** Drives the player's car along `path` (game X/Z) at `speed` m/s, `offset` m right of it. */
      autopilot(path: { x: number; z: number }[] | null, speed = 15, offset = 0) {
        autopilot = path && path.length > 1 ? { path, speed, offset, index: 0 } : undefined;
      },
      get autopilotIndex() {
        return autopilot?.index ?? -1;
      },
      /** Deck centreline of the 25 de Abril bridge, north to south. */
      async bridgePath() {
        const { bridgeAlignment } = await import("./world/landmarks/lisbon/bridge");
        return bridgeAlignment().points.map((q) => ({ x: q.x, y: q.y, z: q.z }));
      },
      /** Terrain height (no decks) at a point, for landmark and spawn checks. */
      height(x: number, z: number) {
        return terrain.getHeightAt(x, z);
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
        const v = vehicle.state;
        motor?.reset({ ...v.position, y: v.position.y - 30 }, v.heading);
      },
      get recoveries() {
        return recoveries;
      },
      /** Restores the player's car to full integrity (QA crash runs). */
      repairCar() {
        motor?.repair();
      },
      /** Why the watchdog recovered the car, newest last. */
      get recoveryLog() {
        return [...recoveryLog];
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
        if (!motor) return false;
        return restoreMissionCheckpoint({
          position: { x, y: y + motor.spec.rideHeight, z },
          heading,
          mode: "drive",
        });
      },
      /** Waits for real transit stops without waiting for the trip in wall-clock time. */
      async advanceTransit(line: string, stop: string, destination?: string) {
        if (travelling) return undefined;
        const reached = transit?.advanceToStop(line, stop, destination);
        if (!reached || !ride) return reached;
        travelling = true;
        try {
          ride = transit?.ride();
          await streamer.update(reached.position);
          lastStreamFocus = reached.position;
          return reached;
        } finally {
          travelling = false;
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
              c.blocked && c.blocker
                ? [+c.blocker.x.toFixed(1), +c.blocker.z.toFixed(1)]
                : undefined,
            bells: c.bells,
          })),
          ride: ride && {
            label: ride.label,
            nextStop: ride.nextStop,
            canAlight: ride.canAlight,
            x: +ride.position.x.toFixed(1),
            z: +ride.position.z.toFixed(1),
          },
          offer: transit.boardable(player.state.position)?.label,
        };
      },
      /** Kerb point beside the 28E track at a distance along the line. */
      async tramPoint(distance: number, side = 4) {
        const { polylinePath } = await import("./transit/lisbon/line-service");
        const { TRAM_28E } = await import("./transit/lisbon");
        const q = polylinePath(TRAM_28E.points).at(distance);
        return { x: q.x - q.tz * side, z: q.z + q.tx * side, heading: Math.atan2(-q.tx, -q.tz) };
      },
      /** Reports a witnessed crime of `severity` heat (0.09 speeding … 0.34 collision). */
      crime(severity: number) {
        const at = actorPosition();
        return missions?.reportCrime(districtHeat ? districtHeat.crime(at, severity) : severity)
          .level;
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
        if (!target || vehicle.state.driverId === "player" || ride || ridingBica) return false;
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
        const pose = motor?.pose;
        if (!pose) return undefined;
        return {
          id: motor?.id,
          type: motor?.type,
          integrity: motor?.state.integrity,
          x: +pose.position.x.toFixed(2),
          y: +pose.position.y.toFixed(2),
          z: +pose.position.z.toFixed(2),
          speed: +(motor?.state.speedMps ?? 0).toFixed(2),
          contacts: pose.wheels.filter((wheel) => wheel.contact).length,
          colour: motorVisual?.paintColour?.(),
          onDeck: Number(game!.dataset.wheelsOnDeck ?? 0),
        };
      },
    };
    for (const source of world.sources) {
      const link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.attribution;
      creditSources.append(link);
    }
    credits.hidden = false;
  }
  game.dataset.state = "ready";
  renderer.setAnimationLoop(frame);
}

void boot().catch((error: unknown) => {
  const loading = document.querySelector("#loading");
  if (loading) loading.textContent = "The game could not start. Check the browser console.";
  console.error(error);
});
