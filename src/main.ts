import { createStreetMap } from "./ui/street-map";
import { installI18n } from "./ui/i18n";
import { createLoadingScreen } from "./ui/loading";
import { uncreditedSources } from "./ui/credits";
import { createGameMenu } from "./ui/menu";
import { createOnboarding } from "./ui/onboarding";
import { contactShadows } from "./stubs/contact-shadows";
import { fixtureSweep } from "./gameplay/leash-fixture";
import { Leash, radius, reach } from "./gameplay/leash";
import { createRiverRescue, createShoreline } from "./gameplay/shoreline";
import { createLeashView } from "./gameplay/leash-view";
import { blocksFastTravel } from "./gameplay/wanted";
import { createPedestrianHitDetector } from "./ai/police";
import { Group, SpotLight, Vector3 } from "three";
import type { PlayerController, PlayerInput, Vec3, Vehicle, VehicleType } from "./contracts";
import { createShaderWarmup } from "./stubs/shader-warmup";
import { createVehicleSystem as createFixtureVehicles } from "./stubs/actors";
import { createCharacterSystem } from "./stubs/lisbon-characters";
import {
  mergeCharactersIntoGameplaySave,
  parseGameplaySaveFile,
  readCharactersFromGameplaySave,
} from "./gameplay/save";
import { createEventBus, createGameClock } from "./stubs/core";
import { insideBuilding, nearestRoad, safeGroundPoint } from "./game/placement";
import { districtAt } from "./world/districts";
import { pursuitSirenLevel } from "./audio/siren";
import { createStubScene } from "./stubs/scene";
import { createChunkStreamer } from "./stubs/world";
import { setSoftwareQuality } from "./world/streaming/quality";
import {
  getPreferences,
  hoursForTimeOption,
  setPreferences,
  timeOptionFor,
} from "./ui/preferences";
import "./style.css";

/** Metres right of and in front of the Bica start, clear of the waiting car. */
const BICA_PARKING = { lateral: -0.2, ahead: 9 };

const VEHICLE_TYPES: readonly VehicleType[] = [
  "hatchback",
  "taxi",
  "police",
  "van",
  "bus",
  "motorbike",
];

/** Within this many metres of its side a car can be taken. */
const DOOR_REACH = 2.4;
/** Nobody climbs into a car going faster than this. */
const BOARDING_MPS = 4;
/** Added to the wanted level; 0.2 is one star. */
const CRIME = {
  theft: 0.2,
  policeTheft: 0.4,
  ram: 0.07,
  policeRam: 0.2,
  pedestrian: 0.45,
  weapon: 0.12,
};
/** A change of speed this sudden, in m/s, is a crash and not the brakes. */
const CRASH_MPS = 2.2;
const CAR_NAMES: Readonly<Record<VehicleType, string>> = {
  hatchback: "car",
  taxi: "taxi",
  police: "police car",
  van: "van",
  bus: "bus",
  motorbike: "motorbike",
};

async function boot() {
  const game = document.querySelector<HTMLElement>("#game");
  const controls = document.querySelector<HTMLElement>("#controls");
  const time = document.querySelector<HTMLElement>("#time");
  const loading = document.querySelector<HTMLElement>("#loading");
  if (!game || !controls || !time || !loading) throw new Error("Missing game shell");

  const events = createEventBus();
  const clock = createGameClock(events);
  // Time and weather chosen last session carry over into the scene on boot.
  const bootPreferences = getPreferences();
  clock.setTimeOfDay(bootPreferences.timeOfDay);
  clock.setWeather({ kind: bootPreferences.weather, cloudCover: 0, precipitation: 0, fog: 0 });
  const search = new URLSearchParams(location.search);
  const worldMode = search.get("world");
  // Start directly in Lisbon when a local tile build exists. An explicit
  // fixture URL remains deterministic even on machines with the city cache.
  const real =
    worldMode === "lisbon" ||
    (worldMode === null &&
      (await fetch(`${import.meta.env.BASE_URL}lisbon/manifest.json`, { method: "HEAD" })
        .then(
          (response) =>
            response.ok && !!response.headers.get("content-type")?.includes("application/json"),
        )
        .catch(() => false)));
  const streamed = real || worldMode === "streamed";
  installI18n();
  createLoadingScreen({
    element: loading,
    getProgress: () => {
      try {
        const loaded = streamer.loaded.size;
        const diagnostics =
          "diagnostics" in streamer
            ? (streamer as { diagnostics?: { inFlight?: number; queued?: number } }).diagnostics
            : undefined;
        const pending = diagnostics ? (diagnostics.inFlight ?? 0) + (diagnostics.queued ?? 0) : 0;
        return { loaded, pending };
      } catch {
        return null;
      }
    },
  });
  let openControls: () => void = () => {};
  const onboarding = createOnboarding({ onOpenControls: () => openControls() });
  const menu = createGameMenu({
    onPauseChange: (paused) => setGamePaused(paused),
    onOpenOnboarding: () => onboarding.show(true),
    onTimeChange: (hours) => clock.setTimeOfDay(hours),
    onWeatherChange: (kind) => clock.setWeather({ kind, cloudCover: 0, precipitation: 0, fog: 0 }),
    getSources: () => world?.sources ?? [],
    isFixture: () => !real,
  });
  openControls = () => menu.openControls();
  document.querySelector<HTMLButtonElement>("#pause-toggle")?.addEventListener("click", () => {
    menu.openPause();
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.code !== "Escape" || event.repeat) return;
      if (game.dataset.state !== "ready") return;
      if (onboarding.isOpen() || menu.isOpen()) return;
      if (roadMap?.open || roadMap?.keyboardOwned) return;
      if (document.querySelector(".lisboa-ui [role=dialog]:not([hidden], [hidden] *)")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // A pause started by the gamepad has no menu open: Esc resumes it.
      if (inputSource?.paused && !gamePaused) {
        setGamePaused(false);
        return;
      }
      menu.openPause();
    },
    true,
  );
  // The pause menu owns the keyboard while it is open, so hotkeys do not fire
  // behind the dialog (a dismissing key on the onboarding card is left alone).
  window.addEventListener(
    "keydown",
    (event) => {
      if (menu.isOpen()) {
        // Typing inside a select or field belongs to the menu; other game keys do not.
        if (event.target instanceof Element && event.target.closest("select, input, textarea")) {
          return;
        }
        const key = event.key;
        if (
          key === "Tab" ||
          key === "Escape" ||
          key === "Enter" ||
          key === " " ||
          key.startsWith("Arrow")
        ) {
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (!onboarding.isOpen()) return;
      const card = document.querySelector(".onboarding-card");
      if (event.target instanceof Node && card?.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onboarding.dismiss();
    },
    true,
  );
  const readyObserver = new MutationObserver(() => {
    if (game.dataset.state !== "ready" || !loading.hidden) return;
    readyObserver.disconnect();
    loadingObserver.disconnect();
    onboarding.show();
  });
  const loadingObserver = new MutationObserver(() => {
    if (game.dataset.state !== "ready" || !loading.hidden) return;
    readyObserver.disconnect();
    loadingObserver.disconnect();
    onboarding.show();
  });
  readyObserver.observe(game, { attributes: true, attributeFilter: ["data-state"] });
  loadingObserver.observe(loading, { attributes: true, attributeFilter: ["hidden"] });
  if (game.dataset.state === "ready" && loading.hidden) onboarding.show();
  const [rapier, motion, walkers, motors] = await Promise.all([
    import("@dimforge/rapier3d"),
    real ? import("./stubs/lisbon-motion") : undefined,
    real ? import("./player") : undefined,
    real ? import("./vehicles") : undefined,
  ]);
  const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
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
  setSoftwareQuality(software);
  // The Blender art is for real GPUs. `?models=on|off` overrides the choice.
  const models = search.get("models");
  if (real && (models ? models === "on" : !software)) {
    game.dataset.models = String(await (await import("./stubs/lisbon-models")).loadCityModels());
  }
  const world = streamed
    ? await (
        await import("./stubs/streamed-scene")
      ).createStreamedScene(scene, renderer, real, contacts, software)
    : undefined;
  const streamer = world?.streamer ?? createChunkStreamer(events);
  const terrain = world?.terrain ?? streamer;
  fixture.visible = !streamed;
  const spot = search.get("spot") ?? (real ? "augusta" : null);
  const bicaStart = real && spot === "bica";
  const scenic =
    real && world && spot && Object.hasOwn(world.scenicStarts, spot)
      ? world.scenicStarts[spot]
      : undefined;
  const [crowd, bica] = real
    ? await Promise.all([
        import("./stubs/lisbon-people").then(({ createLisbonCrowd }) =>
          createLisbonCrowd(scene, streamer, contacts?.streetLevel(terrain) ?? terrain),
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
    (atBica ? atBica.opening.position : real ? { x: -11, y: 0, z: 34 } : { x: 118, y: 0, z: 113 });
  const heading =
    scenic?.heading ?? (atBica ? atBica.opening.heading : real ? 0.135 : -Math.PI / 2);
  if (real) {
    loading.textContent = `Loading ${scenic?.label ?? (atBica ? "Largo do Calhariz" : "Praça do Comércio")}…`;
  }
  await streamer.update(spawn);
  if (streamed && streamer.loaded.size === 0) throw new Error("No streamed tiles near the spawn");
  function groundHeight(position: Vec3) {
    return terrain.getHeightAt(position.x, position.z) ?? position.y;
  }

  const chase = walkers?.createThirdPersonCamera({
    camera,
    sampler: terrain,
    obstacleProbe: contacts?.obstacleProbe,
    yaw: heading,
    pitch: atBica || spot === "monsanto" ? 0.26 : 0.09,
  });
  // The same collision-aware boom, longer and always settling behind the car.
  const carChase = walkers?.createThirdPersonCamera({
    camera,
    sampler: terrain,
    obstacleProbe: contacts?.obstacleProbe,
    yaw: heading,
    pitch: 0.2,
    distance: 7.4,
    minDistance: 2.6,
    pivotHeight: 1.7,
    shoulder: 0,
    lookAhead: 3,
    recenterDelay: 0.9,
    recenterSpeed: 3.4,
    recenterLimit: Infinity,
  });
  const restFov = camera.fov;
  const shoreline = createShoreline(streamer.loaded, terrain);
  const footRescue = createRiverRescue(shoreline.isWater);
  let carRescue = createRiverRescue(shoreline.isWater);
  const onFoot = contacts?.character(terrain);
  let interiors: import("./stubs/lisbon-interiors").LisbonInteriors | undefined;
  /** The ground, the bridge someone is standing on, or an interior floor. */
  function underfoot(position: Vec3) {
    return (
      interiors?.groundHeight(position.x, position.z) ??
      onFoot?.sampleGround(position.x, position.z, position.y)?.height ??
      groundHeight(position)
    );
  }
  const playerRef: { current?: PlayerController } = {};
  let characterPaused = false;
  /** The pause menu, map or menu settings own the simulation. */
  let gamePaused = false;
  const characters = createCharacterSystem({
    scene,
    game,
    controls,
    events,
    terrain,
    physics: onFoot && shoreline.guard(onFoot),
    walkers,
    spawn,
    heading,
    castShadow: !software,
    place: (x, z, h) => {
      const safe = safeGroundPoint(streamer.loaded.values(), { x, z }, h);
      return {
        position: { x: safe.x, y: groundHeight({ x: safe.x, y: 0, z: safe.z }), z: safe.z },
        heading: safe.heading,
      };
    },
    movementYaw: () => chase?.yaw ?? heading,
    getWantedLevel: () => missions?.wanted.level ?? 0,
    isBusy: () =>
      Boolean(
        ridingBica ||
        ride ||
        travelling ||
        panorama ||
        cameraOverride ||
        autopilot ||
        interiors?.active ||
        interiors?.busy ||
        roadMap?.open ||
        roadMap?.keyboardOwned,
      ),
    isUiOpen: () =>
      Boolean(
        menu.isOpen() ||
        onboarding.isOpen() ||
        document.querySelector(".lisboa-ui [role=dialog]:not([hidden], [hidden] *)"),
      ),
    activePose: () =>
      vehicle.state.driverId === "player"
        ? {
            position: vehicle.state.position,
            heading: vehicle.state.heading,
            driving: true,
            vehicleId: vehicle.state.id,
          }
        : {
            position: playerRef.current!.state.position,
            heading: playerRef.current!.state.heading,
            driving: false,
            vehicleId: null,
          },
    leaveVehicle: (characterId) => {
      if (vehicle.state.driverId !== "player") {
        return {
          inVehicle: false,
          position: playerRef.current!.state.position,
          heading: playerRef.current!.state.heading,
        };
      }
      const exit = vehicle.exit("player");
      if (!exit) {
        return {
          inVehicle: false,
          position: playerRef.current!.state.position,
          heading: playerRef.current!.state.heading,
        };
      }
      // The character keeps the car in the roster, but the seat stays empty so
      // the other characters can still use their keys and the parked car suspends
      // when its tiles unload.
      void characterId;
      return { inVehicle: true, position: vehicle.state.position, heading: vehicle.state.heading };
    },
    takeVehicle: (characterId, vehicleId) => {
      if (!vehicleId) return false;
      if (vehicle.state.id !== vehicleId) {
        const taken = traffic?.take(vehicleId);
        if (!taken) return false;
        if (motor && motorVisual) traffic?.leave(motor, motorVisual);
        motor = taken.vehicle;
        vehicle = taken.vehicle;
        motorVisual = taken.visual;
        lastImpactCount = taken.vehicle.impactCount;
        carRescue = createRiverRescue(shoreline.isWater);
        headlampMode = "auto";
        probe?.follow(motorVisual.group);
        fitCar();
      }
      const holder = vehicle.state.driverId;
      if (holder !== null) vehicle.exit(holder);
      motor?.setGroundLoaded(true);
      return vehicle.enter("player");
    },
    parkVehicle: (_characterId, vehicleId) => vehicle.state.id === vehicleId,
    resetVehicle: (position, heading) => {
      motor?.reset(position, heading);
    },
    releaseActiveVehicle: () => {
      const holder = vehicle.state.driverId;
      if (holder !== null) vehicle.exit(holder);
    },
    onSwitched: ({ driving, position, heading }) => {
      playing = false;
      toy.group.visible = false;
      footRescue.reset();
      leash.reset(position, heading);
      weapons?.stow();
      snapCamera = true;
      if (chase) chase.yaw = heading;
      if (carChase && driving) carChase.yaw = heading;
      autopilot = undefined;
      panorama = undefined;
    },
    setPaused: (paused) => {
      characterPaused = paused;
      inputSource?.setPaused(paused);
      audio?.setPaused(paused);
    },
    isPaused: () => characterPaused || gamePaused || Boolean(inputSource?.paused),
    flash: (text) => flash(text),
  });
  const player = characters.player;
  playerRef.current = player;
  const walker = characters.walker;
  const rig = characters.rig;
  const shadows = real ? contactShadows(scene, 4) : undefined;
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
          spot === "alfragide",
        )
      : undefined;
  const inputSource =
    walkers &&
    new walkers.PlayerInputSource({
      element: renderer.domElement,
      pointerLock: false,
      // The pause menu, map and onboarding own Escape; the input source never
      // toggles pause on its own (only the gamepad start button does).
      managesPause: () => false,
      onPauseToggle: (paused) => {
        audio?.setPaused(paused);
        if (paused) weapons?.update(0, false);
      },
    });
  function setGamePaused(paused: boolean) {
    gamePaused = paused;
    inputSource?.setPaused(paused);
    audio?.setPaused(paused);
  }
  if (rig) {
    rig.group.traverse((part) => {
      part.castShadow = !software;
    });
    scene.add(rig.group);
  }
  const motorPool = motors?.createVehicleSystem({ world: physics, physics: rapier, events });
  // Park beside the player, or up the street where the funicular needs the kerb.
  const lateral = atBica ? BICA_PARKING.lateral : spot === "alfama" ? -2.54 : 2.54;
  const ahead = atBica ? BICA_PARKING.ahead : 1.56;
  const carStart = atBica
    ? atBica.opening.parking.position
    : real
      ? {
          x: spawn.x + lateral * Math.cos(heading) - ahead * Math.sin(heading),
          y: spawn.y,
          z: spawn.z - lateral * Math.sin(heading) - ahead * Math.cos(heading),
        }
      : { x: spawn.x + 2, y: spawn.y, z: spawn.z - 2 };
  const vehicleOptions = {
    id: "prototype-car",
    type: "hatchback" as const,
    position: { ...carStart, y: groundHeight(carStart) },
    heading: atBica ? atBica.opening.parking.heading : heading,
  };
  // The car the player drives, or drove last. Taking another one swaps all of these.
  let motor = motorPool?.spawn(vehicleOptions);
  let vehicle: Vehicle = motor ?? createFixtureVehicles(events).spawn(vehicleOptions);
  if (real && motors && !software) {
    const { createSkyReflection } = await import("./stubs/lisbon-reflections");
    motors.setVehicleEnvironment(createSkyReflection(renderer));
  }
  let motorVisual = motors?.createVehicleVisual(vehicleOptions.type, {
    castShadow: !software,
    receiveShadow: true,
  });
  const probe =
    motorVisual && !software
      ? (await import("./stubs/lisbon-reflections")).carProbe(renderer, scene, motorVisual.group)
      : undefined;
  const smoke = motors && real ? motors.createSmokeEmitter(scene) : undefined;
  /** Stone/asphalt grid for tyre grip, loaded lazily (about 20 kB gzipped). */
  let surfaces: import("./vehicles").SurfaceGrid | undefined;
  if (real && motors)
    void import("./vehicles/lisbon/surfaces.json").then(({ default: data }) => {
      surfaces = motors.createSurfaceGrid(data);
    });
  let wetness = 0;
  let lastImpactCount = 0;
  /** Headlamp mode for the player's car: automatic at dusk, or forced by L. */
  let headlampMode: "auto" | "on" | "off" = "auto";
  // One unshadowed beam for the player's car; software renderers skip it.
  const headlampBeam =
    motorVisual && real && !software ? new SpotLight("#fff0d2", 0, 48, 0.55, 0.5, 1.6) : undefined;
  // Beside the car, not in it: the reflection probe hides the car, and one light
  // fewer makes three.js compile a second set of every shader in the city.
  const headlampRig = new Group();
  if (headlampBeam) {
    headlampBeam.position.set(0, 0.05, -2.1);
    headlampBeam.target.position.set(0, -0.9, -14);
    headlampRig.add(headlampBeam, headlampBeam.target);
    scene.add(headlampRig);
  }
  /** Fits the lamps and the camera to the car at hand. */
  function fitCar() {
    if (!motor) return;
    const { x, y, z } = motor.spec.halfExtents;
    if (headlampBeam) {
      headlampBeam.position.z = -z - 0.2;
      headlampBeam.target.position.z = -z - 12.1;
    }
    carChase?.fit(5.5 + z, 1.4 + y * 0.9);
    carShade = { width: x + 0.77, length: z * 1.66 };
  }
  let carShade = { width: 1.58, length: 3.15 };
  if (motorVisual) {
    scene.add(motorVisual.group);
    car.visible = false;
  }
  const streetCars = motorPool && (await import("./stubs/lisbon-traffic"));
  const landmarks =
    real && world
      ? (await import("./world/landmarks/lisbon/registry")).createLisbonLandmarkSet(
          scene,
          terrain,
          streamer,
          contacts,
          {
            shadows: !software,
            sculpts: (await import("./stubs/lisbon-models")).cityModels.landmarks,
          },
        )
      : undefined;
  const transit =
    real && world
      ? (await import("./transit/lisbon")).createLisbonTransit(
          scene,
          contacts?.streetLevel(terrain) ?? terrain,
          contacts,
          { shadows: !software, models: await transitModels() },
        )
      : undefined;
  transit?.onBell((position) => {
    audio?.bell(position);
    const p = player.state.position;
    if (Math.hypot(position.x - p.x, position.z - p.z) < 30)
      flash("Tlim-tlim! The 28E wants its track back");
  });
  const clearLine = (from: Vec3, to: Vec3) => {
    const ray = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const length = Math.hypot(ray.x, ray.y, ray.z);
    if (length < 0.1) return true;
    // A pocket 160 m above the street, a bridge deck and a hillside do not see each other.
    if (Math.abs(ray.y) > Math.max(3, length * 0.6)) return false;
    const direction = { x: ray.x / length, y: ray.y / length, z: ray.z / length };
    if (contacts?.obstacleProbe(from, direction, length) !== undefined) return false;
    const samples = Math.min(24, Math.ceil(Math.hypot(ray.x, ray.z) / 2.5));
    for (let index = 1; index < samples; index += 1) {
      const t = index / samples;
      const ground = terrain.getHeightAt(from.x + ray.x * t, from.z + ray.z * t);
      if (ground !== undefined && ground > from.y + ray.y * t + 0.35) return false;
    }
    return true;
  };
  /** Serialized road elevation at the closest point of a snapped edge. */
  function roadSurfaceY(
    snap: { readonly edge: { readonly points: readonly Vec3[] } },
    point: { readonly x: number; readonly z: number },
  ): number | undefined {
    let bestY: number | undefined;
    let best = Infinity;
    const points = snap.edge.points;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSquared = dx * dx + dz * dz;
      const t =
        lengthSquared > 0
          ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared))
          : 0;
      const distance = Math.hypot(point.x - (a.x + dx * t), point.z - (a.z + dz * t));
      if (distance < best) {
        best = distance;
        bestY = a.y + (b.y - a.y) * t;
      }
    }
    return bestY;
  }
  const [traffic, missions] = await Promise.all([
    motorPool &&
      streetCars?.createLisbonTraffic(
        scene,
        streamer,
        terrain,
        motorPool,
        clock,
        world?.roadMetadata.restrictedWays,
        world?.roadMetadata.directionalLanes,
        world?.roadMetadata.mappedWidths,
        world?.signalControl,
        streetCars.createSightline(camera, contacts?.obstacleProbe),
        clearLine,
        () => transit?.trafficObstacles() ?? [],
      ),
    real
      ? import("./stubs/lisbon-missions").then(({ createLisbonMissions }) =>
          createLisbonMissions(scene, events, terrain, {
            loadBlocked: () => Boolean(ride || ridingBica || travelling),
          }),
        )
      : undefined,
  ]);
  const police = real
    ? (await import("./stubs/lisbon-police")).createLisbonPolice(scene, {
        terrain,
        clearLine,
        shadows: !software,
      })
    : undefined;
  const pedestrianHits = createPedestrianHitDetector();
  characters.setWeaponAttach(true);
  const weapons = await (
    await import("./stubs/lisbon-weapons")
  ).createLisbonWeapons(scene, {
    camera,
    player,
    terrain,
    rig,
    chase,
    obstacleProbe: contacts?.obstacleProbe,
    audio,
    onCrime: () => missions?.crime(CRIME.weapon),
    game,
  });
  characters.setWeaponAttach(false);

  // Character switching rides on the mission save/load buttons. The mission
  // listeners were registered first, so the character block is merged after
  // the mission save is written and read back after it is loaded.
  const characterSaveKey = "lisboa-gameplay-v1";
  document.querySelector<HTMLButtonElement>("#mission-save")?.addEventListener("click", () => {
    try {
      const raw = localStorage.getItem(characterSaveKey);
      if (!raw) return;
      let block = characters.save();
      const interiorId = interiors?.active ? interiors.snapshot.id : null;
      const anchor = interiorId ? interiors?.anchor(interiorId) : undefined;
      if (anchor) {
        // A pocket position is 160 m above the street: save the landmark door instead.
        block = {
          ...block,
          characters: block.characters.map((state) =>
            state.id === block.activeId
              ? {
                  ...state,
                  position: { ...anchor.exit },
                  heading: anchor.exitHeading,
                  vehicleId: null,
                  inVehicle: false,
                }
              : state,
          ),
        };
      }
      const merged = mergeCharactersIntoGameplaySave(raw, block);
      if (merged) localStorage.setItem(characterSaveKey, merged);
    } catch {
      // Private windows can refuse storage; the mission save reports its own status.
    }
  });
  document.querySelector<HTMLButtonElement>("#mission-load")?.addEventListener("click", () => {
    try {
      const raw = localStorage.getItem(characterSaveKey);
      if (!raw) return;
      // The mission listener ran first: only apply characters when it accepted the same save.
      if (ride || ridingBica || travelling) return;
      const parsed = parseGameplaySaveFile(raw);
      if (!parsed.ok || !parsed.value) return;
      const saved = parsed.value.characters ?? readCharactersFromGameplaySave(raw);
      if (!saved) return;
      if (interiors?.active) interiors.leave();
      characters.load(saved);
    } catch {
      // Ignore storage failures; the mission load reports its own status.
    }
  });

  game.prepend(renderer.domElement);
  const postModule = real ? await import("./stubs/lisbon-post") : undefined;
  let storedQuality: string | null = null;
  try {
    storedQuality = localStorage.getItem("lisboa:graphics");
  } catch {
    storedQuality = null;
  }
  const graphicsQuality =
    postModule?.parseGraphicsQuality(search.get("gfx")) ??
    postModule?.parseGraphicsQuality(storedQuality) ??
    (software ? "fast" : "cinematic");
  const post = postModule?.createLisbonPost(renderer, scene, camera, graphicsQuality);
  const shaders = createShaderWarmup(renderer, scene, camera, () => post?.sceneTarget ?? null);
  const graphicsMode = document.querySelector<HTMLSelectElement>("#graphics-mode");
  if (post && postModule && graphicsMode) {
    graphicsMode.hidden = false;
    graphicsMode.value = post.quality;
    graphicsMode.addEventListener("change", () => {
      const next = postModule.parseGraphicsQuality(graphicsMode.value);
      if (!next) return;
      post.setQuality(next);
      // The canvas and the post-processing target need different shader output.
      void shaders.compile(scene);
      try {
        localStorage.setItem("lisboa:graphics", next);
      } catch {
        // Private windows can refuse storage; the choice still applies now.
      }
    });
  }
  let frames = 0;
  const resize = () => {
    camera.aspect = game.clientWidth / Math.max(1, game.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(game.clientWidth, game.clientHeight, false);
    post?.setSize(game.clientWidth, game.clientHeight);
    // Resizing clears the canvas, and nothing else draws while the game is paused.
    if (
      frames > 0 &&
      (gamePaused || inputSource?.paused || characterPaused || roadMap?.keyboardOwned)
    ) {
      if (post)
        post.render(world?.environment?.state.night ?? 0, world?.environment?.state.wetness ?? 0);
      else renderer.render(scene, camera);
    }
  };
  window.addEventListener("resize", resize);
  resize();

  fitCar();
  let snapCamera = true;
  let aerial = false;
  const viewMode = document.querySelector<HTMLButtonElement>("#view-mode");
  function toggleCamera() {
    if (!real || !viewMode) return;
    aerial = !aerial;
    snapCamera = true;
    world?.setAerial(aerial);
    viewMode.setAttribute("aria-pressed", String(aerial));
    viewMode.textContent = aerial ? "Street view" : "City view";
  }
  if (real && viewMode) {
    viewMode.hidden = false;
    viewMode.addEventListener("click", toggleCamera);
  }
  const timeMode = document.querySelector<HTMLSelectElement>("#time-mode");
  if (real && timeMode) {
    timeMode.hidden = false;
    timeMode.value = String(hoursForTimeOption(timeOptionFor(bootPreferences.timeOfDay)));
    timeMode.addEventListener("change", () => {
      const hours = Number(timeMode.value);
      if (!Number.isFinite(hours)) return;
      clock.setTimeOfDay(hours);
      setPreferences({ timeOfDay: hours });
    });
  }
  const weatherMode = document.querySelector<HTMLSelectElement>("#weather-mode");
  if (real && weatherMode) {
    weatherMode.hidden = false;
    weatherMode.value = bootPreferences.weather;
    weatherMode.addEventListener("change", () => {
      const kind = (["clear", "cloudy", "rain", "fog"] as const).find(
        (option) => option === weatherMode.value,
      );
      if (!kind) return;
      clock.setWeather({ kind, cloudCover: 0, precipitation: 0, fog: 0 });
      setPreferences({ weather: kind });
    });
  }
  if (real && landmarks) {
    const { createLisbonInteriors } = await import("./stubs/lisbon-interiors");
    interiors = createLisbonInteriors({
      scene,
      terrain,
      physics: contacts,
      anchors: () => landmarks.interiorAnchors(),
      place: (position, heading) => {
        if (walker) walker.place(position, heading);
        else player.teleport(position, heading);
      },
      teleport: (position, heading) => {
        player.teleport(position, heading);
        if (chase) chase.yaw = heading;
        snapCamera = true;
      },
      flash,
      onLiftRide: (active) => landmarks.setLiftRide(active),
    });
  }
  const keys = new Set<string>();
  const pressed = (code: string) => Number(keys.has(code));
  const leash = new Leash(
    (x, z) =>
      interiors?.groundHeight(x, z) ??
      (interiors?.active ? interiors.snapshot.floorY : undefined) ??
      (!streamed && Math.abs(z - 110) < 4 ? 0.036 : terrain.getHeightAt(x, z)),
    contacts?.ballSweep(radius) ?? fixtureSweep(fixture, vehicle),
  );
  const toy = createLeashView(leash);
  toy.group.visible = false;
  scene.add(toy.group);
  const dock = document.createElement("span");
  dock.className = "ball-dock";
  dock.innerHTML = `<span class="ball-status"><b>Leash ball</b><span role="status"></span><span class="cord-track"><i></i></span></span><span><kbd>K</kbd> Kick</span><span><kbd>R</kbd> Recall</span><span><kbd>G</kbd> Stow</span>`;
  const status = dock.querySelector<HTMLElement>("[role=status]")!;
  const fill = dock.querySelector("i")!;
  let lastLength = -1;
  const speedometer = document.querySelector<HTMLOutputElement>("#speed")!;
  function showHints(label: string) {
    if (controls!.dataset.hint === label && !dock.isConnected) return;
    controls!.dataset.hint = label;
    controls!.replaceChildren();
    for (const hint of label.split(" · ")) {
      const key = hint.split(" ")[0]!;
      if (/^(?:[A-Z]|WASD|Space|Shift|Drag|Esc)$/.test(key)) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "hint-cap";
        const cap = document.createElement("kbd");
        cap.textContent = key;
        item.dataset.key = key;
        item.append(cap, hint.slice(key.length));
        controls!.append(item);
      } else {
        const item = document.createElement("span");
        item.textContent = hint;
        controls!.append(item);
      }
    }
  }
  let playing = false;
  let ballPitch = 0;
  const castPoint = new Vector3();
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
      flash(`${view.name} · miradouro ${found.length} of 5 found`);
    }
  }
  /** Tram 28E, Glória or a ferry the player is riding. */
  let ride: import("./transit/lisbon").TransitRide | undefined;
  function interactWithCar() {
    if (interiors?.active) return;
    if (ridingBica || ride) return;
    if (vehicle.state.driverId) {
      if (vehicle.state.driverId !== "player") {
        // Only a stale holder from an older save can still be seated here.
        vehicle.exit(vehicle.state.driverId);
        if (!ownCarNear()) return;
        motor?.setGroundLoaded(true);
        if (vehicle.enter("player")) {
          footRescue.reset();
          snapCamera = true;
          if (carChase) carChase.yaw = vehicle.state.heading;
        }
        return;
      }
      const exit = vehicle.exit("player");
      if (exit) {
        player.teleport(exit, vehicle.state.heading);
        snapCamera = true;
        footRescue.reset();
      }
      if (chase) chase.yaw = player.state.heading;
      return;
    }
    const other = otherCar();
    if (other) {
      if (Math.abs(other.state.speedMps) > BOARDING_MPS) {
        flash("Too fast · Step in front to stop it");
        return;
      }
      if (!takeCar(other.state.id)) return;
    } else if (!ownCarNear()) {
      if (real) flash("No car within reach · Yours is on the minimap");
      return;
    }
    motor?.setGroundLoaded(true);
    if (!vehicle.enter("player")) return;
    footRescue.reset();
    snapCamera = true;
    if (carChase) carChase.yaw = vehicle.state.heading;
  }
  function ownCarNear() {
    const p = player.state.position;
    const v = vehicle.state.position;
    const reach = motor ? Math.max(4, motor.spec.halfExtents.z + DOOR_REACH) : 4;
    return Math.abs(p.y - v.y) <= 2.5 && Math.hypot(p.x - v.x, p.z - v.z) <= reach;
  }
  /** Someone else's car, when it is the closest one within reach. */
  function otherCar() {
    const p = player.state.position;
    const found = traffic?.near(p, DOOR_REACH);
    if (!found) return undefined;
    if (motor && streetCars && ownCarNear()) {
      const { position, heading } = motor.state;
      const { halfExtents } = motor.spec;
      if (streetCars.distanceToCar(p, { position, heading, halfExtents }) <= found.distance)
        return undefined;
    }
    return found.vehicle;
  }
  /** Makes a car from the street the player's, and leaves the last one where it stands. */
  function takeCar(id: string) {
    const taken = traffic?.take(id);
    if (!taken) return false;
    if (motor && motorVisual) traffic?.leave(motor, motorVisual);
    motor = taken.vehicle;
    vehicle = taken.vehicle;
    motorVisual = taken.visual;
    lastImpactCount = taken.vehicle.impactCount;
    carRescue = createRiverRescue(shoreline.isWater);
    headlampMode = "auto";
    motor.setGroundLoaded(true);
    probe?.follow(motorVisual.group);
    fitCar();
    if (taken.occupied) {
      const police = taken.vehicle.spec.type === "police";
      missions?.crime(police ? CRIME.policeTheft : CRIME.theft);
      // The driver gets out on the far side and runs.
      const { position, heading } = taken.vehicle.state;
      const p = player.state.position;
      const across =
        Math.cos(heading) * (p.x - position.x) - Math.sin(heading) * (p.z - position.z);
      const side = (across > 0 ? -1 : 1) * (taken.vehicle.spec.halfExtents.x + 0.8);
      const x = position.x + Math.cos(heading) * side;
      const z = position.z - Math.sin(heading) * side;
      crowd?.flee({ x, y: terrain.getHeightAt(x, z) ?? position.y, z }, position);
    }
    return true;
  }
  /** The police have the player: out of the car, a fine, and the chase is over. */
  function arrest() {
    if (interiors?.active) interiors.leave();
    const exit = vehicle.exit("player");
    if (exit) player.teleport(exit, vehicle.state.heading);
    if (exit && chase) chase.yaw = player.state.heading;
    snapCamera ||= !!exit;
    const fine = missions?.arrest() ?? 0;
    flash(fine ? `Busted · Fined €${fine}` : "Busted");
  }
  let notice = "";
  let noticeUntil = 0;
  function flash(text: string) {
    notice = text;
    noticeUntil = performance.now() + 2600;
  }
  let travelling = false;
  /**
   * Fast travel to the map waypoint, streaming the destination before landing.
   * Returns true when the trip was accepted so callers close the map only then.
   */
  function travelToWaypoint(): boolean {
    const waypoint = roadMap?.waypoint;
    if (travelling) return false;
    if (ridingBica || ride) {
      flash(`Get off ${ride ? "at the next stop" : "Bica"} before travelling`);
      return false;
    }
    if (interiors?.busy) {
      const state = interiors.snapshot.state;
      flash(
        state === "lift-riding" || state === "lift-returning"
          ? "Wait for the lift"
          : "Wait a moment",
      );
      return false;
    }
    if (missions && blocksFastTravel(missions.wanted)) {
      flash("Lose the police before travelling");
      return false;
    }
    if (!waypoint) {
      flash("Set a waypoint on the map first (M, then click a street)");
      return false;
    }
    if (interiors?.active) interiors.leave();
    playing = false;
    toy.group.visible = false;
    panorama = undefined;
    travelling = true;
    if (world) world.tileTurns.open = true;
    showHints("Travelling…");
    void arriveAtWaypoint(
      { x: waypoint.position.x, y: 0, z: waypoint.position.z },
      waypoint.heading,
    );
    return true;
  }
  async function arriveAtWaypoint(goal: { x: number; y: number; z: number }, heading: number) {
    try {
      await streamer.update(goal);
      lastStreamFocus = goal;
      const terrainY = terrain.getHeightAt(goal.x, goal.z);
      if (terrainY === undefined) throw new Error("Missing terrain at the destination");
      // A waypoint on a bridge or viaduct belongs on its deck, not the ground below it.
      const roadSnap = nearestRoad(streamer.loaded.values(), goal, { maxDistance: 30 });
      const roadY = roadSnap ? roadSurfaceY(roadSnap, goal) : undefined;
      const onDeck = roadY !== undefined && roadY > terrainY + 1;
      const y = onDeck ? roadY! : terrainY;
      const ground = { ...goal, y };
      const side = { x: Math.cos(heading) * 2.6, z: -Math.sin(heading) * 2.6 };
      if (vehicle.state.driverId === "player") {
        motor?.reset(ground, heading);
        if (carChase) carChase.yaw = heading;
      } else {
        player.teleport(ground, heading);
        if (chase) chase.yaw = heading;
        // Bring the car along so the player can drive on from the waypoint.
        const parked = safeGroundPoint(
          streamer.loaded.values(),
          { x: goal.x + side.x, z: goal.z + side.z },
          heading,
        );
        motor?.reset(
          { ...parked, y: onDeck ? y : groundHeight({ ...parked, y: 0 }) },
          parked.heading,
        );
      }
      footRescue.reset();
      game!.dataset.travel = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
      roadMap?.clearWaypoint();
      snapCamera = true;
      flash("Arrived at the waypoint");
    } catch {
      const current =
        vehicle.state.driverId === "player" ? vehicle.state.position : player.state.position;
      await streamer.update(current).catch(() => undefined);
      lastStreamFocus = current;
      flash("Destination unavailable · Try another street");
    } finally {
      travelling = false;
      if (world) world.tileTurns.open = false;
    }
  }
  /**
   * Puts the car back on the nearest ground-level road. Used by B (reset), the
   * fall-through watchdog and the stuck-in-a-building check.
   */
  function recoverVehicle(message: string) {
    const v = vehicle.state;
    const pose = motor?.pose;
    const contactY = (pose?.wheels ?? [])
      .filter((wheel) => wheel.contact && wheel.contactPoint)
      .map((wheel) => wheel.contactPoint!.y);
    const onDeck =
      pose?.wheels.some(
        (wheel) =>
          wheel.contact &&
          wheel.contactColliderHandle !== undefined &&
          contacts?.isDeck(wheel.contactColliderHandle),
      ) ?? false;
    // Up on a bridge the nearest street is far below the deck the car is on.
    if (onDeck || v.position.y - groundHeight(v.position) > 2.5) {
      const surfaceY = contactY.length
        ? Math.max(...contactY)
        : Math.max(v.position.y, groundHeight(v.position));
      motor?.reset({ x: v.position.x, y: surfaceY, z: v.position.z }, v.heading);
      recoveries++;
      flash(message);
      return;
    }
    // In a tunnel, stay on its line instead of snapping to the surface road above.
    const tunnel = nearestRoad(streamer.loaded.values(), v.position, {
      maxDistance: 12,
      filter: (edge) => edge.tunnel,
    });
    const tunnelY = tunnel ? roadSurfaceY(tunnel, v.position) : undefined;
    if (tunnel && tunnelY !== undefined && Math.abs(v.position.y - tunnelY) < 6) {
      const heading =
        Math.cos(tunnel.heading - v.heading) < 0 ? tunnel.heading + Math.PI : tunnel.heading;
      motor?.reset({ x: tunnel.x, y: tunnelY, z: tunnel.z }, heading);
      recoveries++;
      flash(message);
      return;
    }
    const spot =
      nearestRoad(streamer.loaded.values(), v.position, { groundOnly: true, maxDistance: 300 }) ??
      undefined;
    const place = spot
      ? { x: spot.x, y: 0, z: spot.z }
      : { x: v.position.x, y: 0, z: v.position.z };
    // Keep the travel direction when the road runs roughly the same way.
    const heading =
      spot && Math.cos(spot.heading - v.heading) < 0
        ? spot.heading + Math.PI
        : (spot?.heading ?? v.heading);
    motor?.reset({ ...place, y: groundHeight(place) }, heading);
    recoveries++;
    flash(message);
  }
  function recoverPlayer(message: string) {
    if (interiors?.active) interiors.leave();
    const p = player.state.position;
    const spot = nearestRoad(streamer.loaded.values(), p, { groundOnly: true, maxDistance: 300 });
    const place = spot ? { x: spot.x, y: 0, z: spot.z } : { x: p.x, y: 0, z: p.z };
    player.teleport({ ...place, y: groundHeight(place) }, player.state.heading);
    recoveries++;
    flash(message);
  }
  let recoveries = 0;
  const actorPosition = () =>
    ride?.position ??
    (vehicle.state.driverId === "player" ? vehicle.state.position : player.state.position);
  /** QA autopilot: pure pursuit along a polyline at a target speed (m/s). */
  let autopilot:
    | {
        path: { x: number; z: number }[];
        speed: number;
        offset: number;
        index: number;
        reverse?: boolean;
        held?: boolean;
        heldSince?: number;
        overtakeUntil?: number;
        /** Signed lateral offset of the last thing that held us (+ right). */
        blockerSide?: number;
        overtakeOffset?: number;
      }
    | undefined;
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
    // Slow for the sharpest bend in the next 40 m.
    let bend = 0;
    let along = 0;
    for (let j = best + 1; j < path.length - 1 && along < 40; j++) {
      const ax = path[j]!.x - path[j - 1]!.x;
      const az = path[j]!.z - path[j - 1]!.z;
      const bx = path[j + 1]!.x - path[j]!.x;
      const bz = path[j + 1]!.z - path[j]!.z;
      along += Math.hypot(ax, az);
      if (Math.hypot(bx, bz) < 0.5) continue;
      bend = Math.max(bend, Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)));
    }
    const now = performance.now();
    // Short enough not to cut the Baixa's tight corners through a building.
    const lookahead = Math.min(18, 5 + Math.abs(state.speedMps) * 0.55);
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
    // Stuck behind a stopped car for 4 s: pull out to the left for 6 s.
    if (pilot.held) pilot.heldSince ??= now;
    else pilot.heldSince = undefined;
    if (pilot.heldSince !== undefined && now - pilot.heldSince > 4000) {
      pilot.overtakeUntil = now + 6000;
      pilot.heldSince = undefined;
      // Pass on the side the stopped car leaves open.
      pilot.overtakeOffset = (pilot.blockerSide ?? 0) > 0 ? -2.6 : 2.6;
    }
    const overtaking = (pilot.overtakeUntil ?? 0) > now;
    const offset = overtaking ? (pilot.overtakeOffset ?? -2.6) : pilot.offset;
    const goal = {
      x: target.x + (-(b.z - a.z) / l) * offset,
      z: target.z + ((b.x - a.x) / l) * offset,
    };
    const desired = pilot.reverse
      ? Math.atan2(goal.x - p.x, goal.z - p.z)
      : Math.atan2(-(goal.x - p.x), -(goal.z - p.z));
    let diff = desired - state.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const steering = Math.max(-1, Math.min(1, (pilot.reverse ? diff : -diff) * 2.4));
    const done = best >= path.length - 2;
    const speed = Math.abs(state.speedMps);
    let limit = pilot.speed * (1 - Math.min(0.7, bend / 1.2));
    if (pilot.reverse) {
      limit = Math.min(limit, 5);
      const signed = state.speedMps;
      const throttle = done
        ? signed < -0.6
          ? 1
          : 0
        : signed > -limit + 0.5
          ? -1
          : signed < -limit - 1.5
            ? 1
            : 0;
      return { steer: steering, throttle, brake: false };
    }
    // Brake for anything in our lane ahead: traffic, parked cars, trams.
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const reach = 7 + Math.max(speed, pilot.speed * 0.5) * 1.6;
    const others = [
      ...[...(motorPool?.values() ?? [])]
        .filter((car) => car !== motor && !(overtaking && Math.abs(car.state.speedMps) < 0.5))
        .map((car) => car.state.position),
      ...(transit?.obstacles() ?? []),
      ...(crowd?.people() ?? []),
    ];
    if (overtaking) limit = Math.min(limit, 2.5);
    for (const o of others) {
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const ahead = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx; // + to our right
      if (ahead > 0 && ahead < reach && Math.abs(side) < 2.3) {
        const brake = (ahead - 7) * 0.5;
        if (brake < limit) pilot.blockerSide = side;
        limit = Math.min(limit, brake);
      }
    }
    pilot.held = limit < 1;
    const slow = done || speed > limit + (overtaking ? 0.8 : 1.5);
    return {
      steer: steering,
      // S brakes while rolling; at a standstill, no pedal lets hill hold keep it.
      throttle: slow ? (speed > 0.5 ? -1 : 0) : speed < limit ? 1 : 0,
      brake: false,
    };
  }
  let cameraOverride: { eye: [number, number, number]; look: [number, number, number] } | undefined;
  let missingGround = 0;
  let watchdogTimer = 0;
  /** Catches the car or the player under the terrain or inside a building footprint. */
  function watchdog(seconds: number, driving: boolean) {
    watchdogTimer += seconds;
    if (watchdogTimer < 0.5 || travelling || ridingBica || ride || !streamed) return;
    watchdogTimer = 0;
    const pose = motor?.pose;
    if (pose) {
      const ground = terrain.getHeightAt(pose.position.x, pose.position.z);
      const fell = ground !== undefined && pose.position.y < ground - 5;
      const tunnelSnap = nearestRoad(streamer.loaded.values(), pose.position, {
        maxDistance: 12,
        filter: (edge) => edge.tunnel,
      });
      const tunnelY = tunnelSnap ? roadSurfaceY(tunnelSnap, pose.position) : undefined;
      const tunnel =
        tunnelSnap && tunnelY !== undefined && Math.abs(pose.position.y - tunnelY) < 6
          ? tunnelSnap
          : undefined;
      // Only a car near street level can be stuck inside a footprint: a bridge
      // deck or viaduct legitimately passes over warehouses and houses.
      const onDeck = pose.wheels.some(
        (wheel) =>
          wheel.contact &&
          wheel.contactColliderHandle !== undefined &&
          contacts?.isDeck(wheel.contactColliderHandle),
      );
      const atStreet = ground !== undefined && pose.position.y < ground + 4 && !onDeck;
      if (
        (fell && !tunnel) ||
        (atStreet && !tunnel && insideBuilding(streamer.loaded.values(), pose.position))
      ) {
        if (driving || fell) recoverVehicle(fell ? "Recovered the car to the road" : "Car freed");
      }
    }
    if (!driving && walker) {
      const p = player.state.position;
      const ground = terrain.getHeightAt(p.x, p.z);
      // Arcades and passages lie inside footprints, so only a fall counts on foot.
      if (ground !== undefined && p.y < ground - 5) recoverPlayer("Back on the street");
    }
  }
  /** Rights the car in place, as when it has rolled onto its roof or side. */
  function flipCar() {
    if (interiors?.active || ridingBica || ride) return;
    const v = vehicle.state;
    const p = player.state.position;
    const near =
      v.driverId === "player" ||
      (Math.abs(p.y - v.position.y) <= 2.5 &&
        Math.hypot(p.x - v.position.x, p.z - v.position.z) <= 6);
    if (!near) return;
    recoverVehicle("Car reset");
  }
  window.addEventListener("keydown", (event) => {
    if (travelling || characterPaused) return;
    // T on the open map travels to the waypoint that was just clicked.
    if (event.code === "KeyT" && !event.repeat && roadMap?.open && roadMap.waypoint) {
      if (travelToWaypoint()) roadMap.close();
      return;
    }
    if (roadMap?.keyboardOwned || travelling) return;
    if (
      event.target instanceof Element &&
      (event.target.closest("input, select, textarea") ||
        (event.code === "Space" && event.target.closest("button, a, summary")))
    )
      return;
    // Leave Cmd and Ctrl shortcuts to the browser; macOS never reports their release.
    if (event.metaKey || event.ctrlKey) return;
    keys.add(event.code);
    if (event.code === "KeyV" && !event.repeat && !inputSource?.paused && !characterPaused)
      toggleCamera();
    if (event.repeat) return;
    if (gamePaused || inputSource?.paused || characterPaused) return;
    if (!ridingBica && vehicle.state.driverId !== "player" && !travelling) {
      if (event.code === "KeyG") {
        playing = !playing;
        if (playing) leash.reset(player.state.position, player.state.heading);
      }
      if (playing && event.code === "KeyK") leash.kick(player.state.heading);
      if (playing && event.code === "KeyR") leash.recall();
    }
    if (event.code === "KeyH" && vehicle.state.driverId === "player") audio?.honk();
    if (event.code === "KeyL" && vehicle.state.driverId === "player") {
      headlampMode = headlampMode === "auto" ? "on" : headlampMode === "on" ? "off" : "auto";
      flash(`Headlights · ${headlampMode}`);
    }
    if (event.code === "KeyC" && missions) missions.photo();
    if (event.code === "KeyF" && panorama) {
      panorama = undefined;
      return;
    }
    if (
      event.code === "KeyF" &&
      interiors &&
      vehicle.state.driverId !== "player" &&
      !ride &&
      !ridingBica
    ) {
      if (interiors.interact(player.state.position, player.state.heading)) return;
      if (interiors.active) return;
    }
    if (event.code === "KeyF" && transit && vehicle.state.driverId !== "player" && !ridingBica) {
      if (ride) {
        const exit = ride.alight();
        if (exit) {
          player.teleport(exit.position, exit.heading);
          if (chase) chase.yaw = exit.heading;
          ride = undefined;
        } else flash(`Wait for the next stop${ride.nextStop ? `: ${ride.nextStop}` : ""}`);
        return;
      }
      if (!bica?.nearby(player.state.position)) {
        const offer = transit.boardable(player.state.position);
        if (offer) {
          ride = offer.board();
          if (ride) flash(`Boarded ${offer.label}`);
          return;
        }
      }
    }
    if (event.code === "KeyG" && ride?.cab) {
      ride.cab.toggle();
      ride = transit?.ride();
      flash(
        ride?.cab?.driving
          ? "You have the controls: W power · S brake · H bell · G hand back"
          : "Back to the timetable",
      );
      return;
    }
    if (event.code === "KeyH" && ride?.cab?.driving && transit) {
      audio?.bell(ride.position);
      return;
    }
    if (
      event.code === "KeyF" &&
      landmarks &&
      vehicle.state.driverId !== "player" &&
      !ride &&
      !ridingBica
    ) {
      const view = landmarks.viewpoint(player.state.position);
      if (view) {
        startPanorama(view);
        return;
      }
    }
    if (event.code === "KeyF" && bica && vehicle.state.driverId !== "player") {
      snapCamera = true;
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
    if (event.code === "KeyT" && roadMap) travelToWaypoint();
    if (event.code === "KeyB" && motor) flipCar();
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
    // Keep the QA position fresh for checks that sample right after releasing a key.
    const p = actorPosition();
    game!.dataset.position = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
  });
  window.addEventListener("blur", () => keys.clear());

  const enableTouch = async () => {
    const { createTouchControls } = await import("./ui/touch-controls");
    createTouchControls({
      surface: renderer.domElement,
      host: game!,
      // A thumb travels less than a mouse, so each pixel turns further.
      onLook: (dx, dy) => inputSource?.mapper.addLook(dx * 0.0052, dy * 0.0042),
    });
  };
  if (matchMedia("(pointer: coarse)").matches) await enableTouch();
  else {
    const firstTouch = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      window.removeEventListener("pointerdown", firstTouch);
      void enableTouch();
    };
    window.addEventListener("pointerdown", firstTouch);
  }

  const locationLabel = document.querySelector(".location span");
  const places = real
    ? (await import("./stubs/lisbon-places")).createPlaceNames(streamer.loaded, spawn)
    : undefined;
  let nextPlaceCheck = 0;

  const target = new Vector3();
  const cameraPosition = new Vector3();
  let elapsed = performance.now();
  let accumulator = 0;
  let lastStreamFocus = player.state.position;
  let lastShadowRevision = -1;
  const lastShadowFocus = new Vector3();
  let lastShadowHour = -1;
  let wasInteracting = false;
  let lookingBack = false;
  /** Seconds before another crash counts. */
  let crashPause = 0;
  const step = 1 / 60;
  /** Everyone on foot, reused every frame. */
  const people: { position: Vec3; radiusM: number; person: boolean }[] = [];
  const blocking: { position: Vec3; radiusM: number; person?: boolean }[] = [];
  /** What the page last showed. Writing an attribute costs a style check. */
  let nextReadout = 0;
  let pausedRenderKey = "";
  const published = new Map<string, string>();
  function publish(key: string, value: string) {
    if (published.get(key) === value) return;
    published.set(key, value);
    game!.dataset[key] = value;
  }
  physics.timestep = step;

  // Photo mode: frozen gameplay, free camera, filters, time/weather and a clean PNG download.
  const { createPhotoMode } = await import("./ui/photo-mode");
  const photo = createPhotoMode({
    camera: {
      pose: () => {
        const direction = camera.getWorldDirection(new Vector3());
        return {
          position: [camera.position.x, camera.position.y, camera.position.z],
          forward: [direction.x, direction.y, direction.z],
          fov: camera.fov,
        };
      },
      apply: (position, lookAt, fov) => {
        camera.position.set(position[0], position[1], position[2]);
        camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
        if (Math.abs(camera.fov - fov) > 0.001) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
      },
      snapshot: () => ({
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray(),
        fov: camera.fov,
      }),
      restore: (value) => {
        const saved = value as { position: number[]; quaternion: number[]; fov: number };
        camera.position.fromArray(saved.position);
        camera.quaternion.fromArray(saved.quaternion);
        camera.fov = saved.fov;
        camera.updateProjectionMatrix();
      },
    },
    canvas: renderer.domElement,
    render: () => {
      const environment = world?.environment?.update(clock.state, camera);
      world?.details?.update(environment?.daylight ?? 1, camera.position);
      world?.updateBuildingLight(
        player.state.position,
        environment?.daylight ?? 1,
        environment?.sunset ?? 0,
      );
      if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
      if (post) post.render(environment?.night ?? 0, environment?.wetness ?? 0);
      else renderer.render(scene, camera);
    },
    getTime: () => clock.state.timeOfDay,
    setTime: (hours) => clock.setTimeOfDay(hours),
    getWeather: () => clock.state.weather,
    setWeather: (weather) => clock.setWeather(weather),
    isPaused: () => Boolean(inputSource?.paused || characterPaused),
    setPaused: (paused) => setGamePaused(paused),
    canOpen: () => !roadMap?.open && !roadMap?.keyboardOwned && !travelling,
  });

  function frame(now: number) {
    world?.tileTurns.next();
    const rawSeconds = Math.max(0, (now - elapsed) / 1000);
    const frameSeconds = Math.min(rawSeconds, 0.1);
    elapsed = now;
    if (photo.active) {
      photo.frame(now);
      return;
    }
    if (roadMap?.keyboardOwned || travelling) {
      keys.clear();
      inputSource?.mapper.clearHeld();
      weapons?.update(0, false);
      toy.group.visible = false;
      if (frames === 0) loading!.hidden = true;
      return;
    }
    const input = inputSource?.read(frameSeconds);
    if (gamePaused || inputSource?.paused || characterPaused) {
      weapons?.update(0, false);
      // Plain text, not an Esc key cap: the pause menu already has a Resume button.
      showHints("Paused · Escape to resume");
      // The loading screen must not stay over a game paused on its first frame.
      if (frames === 0) loading!.hidden = true;
      // Settings changed from the pause menu (time, weather) must be visible, but
      // drawing every paused frame would burn the renderer for nothing.
      const pausedKey = `${clock.state.timeOfDay}|${clock.state.weather.kind}|${camera.aspect}`;
      if (pausedKey !== pausedRenderKey) {
        pausedRenderKey = pausedKey;
        const pausedEnvironment = world?.environment?.update(clock.state, camera);
        if (post) post.render(pausedEnvironment?.night ?? 0, pausedEnvironment?.wetness ?? 0);
        else renderer.render(scene, camera);
      }
      const pausedMinutes = Math.floor(clock.state.timeOfDay * 60);
      time!.textContent = `${String(Math.floor(pausedMinutes / 60)).padStart(2, "0")}:${String(pausedMinutes % 60).padStart(2, "0")}`;
      return;
    }
    pausedRenderKey = "";
    accumulator += frameSeconds;
    if (input?.interact && !wasInteracting && !keys.has("KeyE")) interactWithCar();
    wasInteracting = input?.interact ?? false;
    const vehicleState = vehicle.state;
    const driving = vehicleState.driverId === "player";
    if (motor && !driving) {
      // Hold the parked car where it is while the ground under it is unloaded.
      const parked = vehicleState.position;
      motor.setGroundLoaded(terrain.getHeightAt(parked.x, parked.z) !== undefined);
    }
    if (ride) ride = transit?.ride();
    const walking = !driving && !ridingBica && !ride && !interiors?.busy;
    if (speedometer.hidden === driving) speedometer.hidden = !driving;
    if (driving) {
      const speed = String(Math.round(Math.abs(vehicleState.speedMps) * 3.6));
      if (speedometer.value !== speed) speedometer.value = speed;
    }
    if (!walking) playing = false;
    let steer = input?.right ?? pressed("KeyD") - pressed("KeyA");
    let forward = input?.forward ?? pressed("KeyW") - pressed("KeyS");
    let braking = keys.has("Space") || Boolean(input?.jump);
    if (autopilot && driving) {
      const command = autopilotCommand(autopilot, vehicle.state);
      steer = command.steer;
      forward = command.throttle;
      braking = command.brake;
    }
    vehicle.setInputs({
      throttle: driving && !carRescue.wading ? forward : 0,
      steering: driving ? steer : 0,
      // S brakes, and reverses once stopped; Space is the handbrake.
      brake: !driving || carRescue.wading ? 1 : 0,
      handbrake: driving && braking,
      horn: false,
    });
    if (ride?.cab?.driving) ride.cab.throttle(forward);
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
    if (carChase && input && driving && !aerial && (input.lookX || input.lookY))
      carChase.look(input.lookX, input.lookY);
    if (traffic && accumulator >= step) {
      let count = 0;
      for (const position of crowd?.people() ?? []) {
        const person = (people[count++] ??= { position, radiusM: 0.45, person: true });
        person.position = position;
      }
      people.length = count;
    }
    const wantedLevel = missions?.wanted.level ?? 0;
    if (motor) {
      const at = motor.state.position;
      wetness = motors!.stepWetness(wetness, clock.state.weather.precipitation, frameSeconds);
      motor.setGrip(motors!.surfaceGrip(surfaces?.at(at.x, at.z) ?? "asphalt", wetness));
    }
    while (accumulator >= step) {
      vehicle.step(step);
      if (walking) player.step(step);
      if (playing) leash.step(player.state.position, player.state.heading);
      if (traffic) {
        blocking.length = 0;
        if (motor && streetCars) blocking.push(...streetCars.carObstacles(motor));
        if (walking) blocking.push({ position: player.state.position, radiusM: 0.4 });
        for (const person of people) blocking.push(person);
        const rideState = ride ?? (ridingBica && bica ? bica.state : undefined);
        const chaseTarget = wantedLevel
          ? {
              units: Math.min(4, wantedLevel),
              target: {
                position: rideState
                  ? rideState.position
                  : driving
                    ? vehicle.state.position
                    : player.state.position,
                velocity: rideState
                  ? { x: 0, y: 0, z: 0 }
                  : driving
                    ? vehicle.state.velocity
                    : player.state.velocity,
                onFoot: !driving,
              },
            }
          : undefined;
        traffic.step(
          step,
          driving
            ? vehicle.state.position
            : bica && ridingBica
              ? bica.state.position
              : ride
                ? ride.position
                : player.state.position,
          blocking,
          chaseTarget,
        );
        if (police) police.update(step, traffic.pursuit, wantedLevel, chaseTarget?.target);
      }
      const speedBefore = vehicle.state.speedMps;
      if (motor) physics.step();
      crashPause -= step;
      const jolt = Math.abs(vehicle.state.speedMps - speedBefore);
      if (driving && jolt > CRASH_MPS && Math.abs(speedBefore) > 4 && crashPause <= 0) {
        const hit = traffic?.near(vehicle.state.position, (motor?.spec.halfExtents.z ?? 2) + 0.8);
        if (hit) {
          crashPause = 1.5;
          missions?.crime(hit.vehicle.spec.type === "police" ? CRIME.policeRam : CRIME.ram);
        }
      }
      clock.tick(step);
      accumulator -= step;
    }
    if (driving && motor && missions && people.length) {
      const hits = pedestrianHits.scan(
        {
          position: motor.state.position,
          heading: motor.state.heading,
          halfExtents: motor.spec.halfExtents,
        },
        motor.state.speedMps,
        people,
        clock.state.elapsedSeconds,
      );
      if (hits.length) {
        for (let index = 0; index < hits.length; index += 1) missions.crime(CRIME.pedestrian);
        flash("Hit a pedestrian");
      }
    }

    interiors?.update(Math.min(rawSeconds, 0.5), player.state);
    watchdog(frameSeconds, driving);
    const actor = ride
      ? ride
      : ridingBica && bica
        ? bica.state
        : driving
          ? vehicle.state
          : player.state;
    const p = actor.position;
    if (real) {
      // The river gives back whoever ends up in it, and the car with or without them.
      const carPose = motor?.pose;
      const carSupported = carPose ? carPose.wheels.some((wheel) => wheel.contact) : true;
      const carBack = carRescue.update(
        frameSeconds,
        vehicle.state.position,
        vehicle.state.heading,
        carSupported,
      );
      // Walking, the player leaves dry marks; driving, the car's wheels do, so a
      // crossing never strands the marks at a distant place they last walked.
      const footActor = walking
        ? { position: player.state.position, heading: player.state.heading }
        : driving
          ? { position: vehicle.state.position, heading: vehicle.state.heading }
          : undefined;
      const foot = footActor
        ? footRescue.update(
            frameSeconds,
            footActor.position,
            footActor.heading,
            walking ? !interiors?.active && (walker ? walker.state.grounded : true) : carSupported,
          )
        : undefined;
      if (carBack) motor?.reset(carBack.position, carBack.heading);
      if (foot && walking) player.teleport(foot.position, foot.heading);
      if ((foot && walking) || (carBack && driving)) {
        snapCamera = true;
        flash("Back on dry land");
      }
    }
    // The QA camera override streams around its eye instead of the actor.
    const focus = cameraOverride ? { x: cameraOverride.eye[0], y: 0, z: cameraOverride.eye[2] } : p;
    landmarks?.update(focus, frameSeconds);
    roadMap?.update(p, actor.heading, driving ? vehicle.state.speedMps : 0, clock.state.timeOfDay);
    audio?.update(
      frameSeconds,
      p,
      actor.heading,
      driving
        ? carRescue.wading
          ? 0
          : forward * vehicle.state.speedMps < -0.05 && Math.abs(vehicle.state.speedMps) > 0.5
            ? 0
            : Math.abs(forward)
        : null,
      {
        walking,
        grounded: walker?.state.grounded ?? true,
        gait: animator?.state,
        interior: interiors?.snapshot.state ?? "outside",
        roads: streamer.loaded.values(),
        surfaces,
        ride,
        bica: bica?.state,
        ridingBica,
        notice,
        noticeUntil,
      },
    );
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
    const body = player.state.position;
    playerMesh.position.set(body.x, underfoot(body) + 0.83, body.z);
    if (rig && walker && animator && walkers) {
      rig.group.visible = walking;
      rig.group.position.set(body.x, body.y, body.z);
      rig.group.rotation.y = player.state.heading;
      animator.update(frameSeconds, walkers.animationSnapshotFromMotion(walker.motion));
      walkers.applyPlayerPose(rig, animator.state);
    }
    characters.update(frameSeconds, {
      walking,
      activeAnimatedExternally: Boolean(rig && walker && animator && walkers),
    });
    if (playing) toy.draw(rig);
    else toy.group.visible = false;
    const v = vehicle.state;
    // A bridge deck is above the terrain, so trust the chassis where it is higher.
    const carGround = groundHeight(v.position);
    car.position.set(
      v.position.x,
      motor ? Math.max(v.position.y, carGround) : carGround,
      v.position.z,
    );
    car.rotation.y = v.heading;
    if (shadows) {
      shadows.clear();
      if (walking)
        shadows.add(body, 0.67, 0.51, player.state.heading, playerMesh.position.y - 0.83);
      shadows.add(v.position, carShade.width, carShade.length, v.heading, car.position.y);
      const sun = world?.environment?.state.sunDirection;
      if (software && sun && sun.y > 0.08) {
        const offset = Math.min(2.4, 0.74 / sun.y);
        if (walking) {
          castPoint.set(body.x - sun.x * offset, body.y, body.z - sun.z * offset);
          shadows.add(
            castPoint,
            0.39,
            Math.hypot(sun.x, sun.z) * offset + 0.35,
            Math.atan2(sun.x, sun.z),
            underfoot(castPoint),
          );
        }
        castPoint.set(
          v.position.x - sun.x * offset * 0.75,
          v.position.y,
          v.position.z - sun.z * offset * 0.75,
        );
        shadows.add(
          castPoint,
          carShade.width * 0.97,
          carShade.length * 0.91,
          v.heading,
          groundHeight(castPoint),
        );
      }
      shadows.flush();
    }
    const motorPose = motor?.pose;
    if (motorPose && motors && motorVisual) {
      motors.syncVehicleVisual(motorVisual, motorPose);
      headlampRig.position.copy(motorVisual.group.position);
      headlampRig.quaternion.copy(motorVisual.group.quaternion);
    }
    if (motor && motorPose && motorVisual) {
      motorVisual.setDamage(motor.dents, motor.state.integrity);
      if (motor.impactCount !== lastImpactCount) {
        lastImpactCount = motor.impactCount;
        const hit = motor.lastImpact;
        if (hit) {
          audio?.crash(motor.state.position, Math.min(1, hit.speed / 18));
          if (motor.wrecked) flash("The car is wrecked. Get out and find another (E near a car)");
          else if (motor.state.integrity < motors!.SMOKE_INTEGRITY)
            flash("The engine is smoking: it is losing power");
        }
      }
      const bonnet = motorPose.position;
      const ahead = motor.spec.halfExtents.z * 0.6;
      smoke?.emit(
        motor.id,
        {
          x: bonnet.x + motorPose.forward.x * ahead,
          y: bonnet.y + motorPose.up.y * (motor.spec.halfExtents.y + 0.2),
          z: bonnet.z + motorPose.forward.z * ahead,
        },
        motor.state.integrity,
        frameSeconds,
      );
    }
    const daylightNow = world?.environment?.state.daylight ?? 1;
    const lamps = Math.min(1, Math.max(0, (0.5 - daylightNow) / 0.3));
    motors?.setVehicleReflections(0.12 + 0.88 * daylightNow);
    const headlamps = headlampMode === "on" ? 1 : headlampMode === "off" || !driving ? 0 : lamps;
    motorVisual?.setDriver(driving);
    motorVisual?.setLights(headlamps, driving && !!motor?.braking);
    if (headlampBeam) headlampBeam.intensity = 45 * headlamps;
    const roadTraffic = traffic?.draw(lamps);
    for (const { id, pose, state } of roadTraffic?.damaged ?? [])
      smoke?.emit(id, pose.position, state.integrity, frameSeconds);
    smoke?.update(frameSeconds);
    if (transit) {
      const blockers = [vehicle.state.position];
      if (walking) blockers.push(player.state.position);
      transit.update(
        frameSeconds,
        p,
        blockers,
        lamps,
        roadTraffic?.cars.map(({ position }) => position) ?? [],
      );
    }
    world?.updateSignals(clock.state.elapsedSeconds);
    const objective = missions
      ? missions.step(frameSeconds, p, Boolean(interiors?.active))
      : undefined;
    const pursuit = traffic?.pursuit;
    const policeState = police?.state;
    if (missions && wantedLevel && (pursuit || policeState)) {
      if ((pursuit?.sighted ?? false) || (policeState?.sighted ?? false)) missions.spotted();
      const arrestProgress = policeState?.officers.length
        ? policeState.arrest
        : (pursuit?.arrest ?? 0);
      if (arrestProgress >= 1 && !ridingBica && !ride) arrest();
    }
    const sirenUnits = [...(pursuit?.units ?? []), ...(policeState?.officers ?? [])];
    const sirenLevel = pursuitSirenLevel(p, wantedLevel, sirenUnits);
    if (audio) {
      audio.siren(sirenLevel);
    }
    streetMap?.(
      now,
      p,
      walking && !aerial && chase ? chase.yaw : actor.heading,
      walking ? v.position : undefined,
      objective,
      roadMap?.route,
      !!roadMap?.northUp,
      wantedLevel ? sirenUnits.map(({ position }) => position) : undefined,
    );
    bica?.step(frameSeconds, p);
    const bicaState = bica?.state;
    weapons?.update(
      frameSeconds,
      walking &&
        !interiors?.active &&
        !inputSource?.paused &&
        !characterPaused &&
        !travelling &&
        !roadMap?.keyboardOwned &&
        !onboarding.isOpen() &&
        !menu.isOpen(),
    );
    const crowdMetrics = crowd?.update(
      frameSeconds,
      p,
      [
        ...(Math.abs(v.speedMps) > 2 ? [v.position] : []),
        ...(roadTraffic?.hazards ?? []),
        ...(weapons?.hazards ?? []),
      ],
      v,
      walking,
      roadTraffic?.cars,
    );
    let controlText = walker
      ? "WASD walk · Shift run · Space jump · Drag to look · E enter car"
      : "WASD walk · Shift run · E enter car";
    if (driving)
      controlText = audio
        ? "WASD drive · Space handbrake · Drag to look · H horn · L lights · X look back · B reset · E exit"
        : "WASD drive · Space handbrake · L lights · X look back · B reset · E exit";
    if (roadMap && !ridingBica && !ride) {
      const other = walking ? otherCar() : undefined;
      if (other)
        controlText = `E take ${CAR_NAMES[other.spec.type]} · ${controlText.replace(" · E enter car", "")}`;
      else if (walking && !ownCarNear()) controlText = controlText.replace(" · E enter car", "");
      controlText += roadMap.waypoint ? " · M map · T travel" : " · M map";
    }
    if (missions && missions.canPhotograph && !ridingBica) controlText = `C photo · ${controlText}`;
    const canBoard = walking && !interiors?.active && bica?.nearby(p) && bicaState?.doorOpen;
    const offer =
      walking && !interiors?.active && transit && !bica?.nearby(p)
        ? transit.boardable(p)
        : undefined;
    const interiorPrompt = walking && interiors ? interiors.prompt(p) : undefined;
    if (ride?.cab?.driving)
      controlText = `Driving the ${ride.label} · W power · S brake · H bell · G hand back${ride.canAlight ? " · F get off" : ""}`;
    else if (ride)
      controlText = ride.canAlight
        ? `${ride.label} · F get off${ride.nextStop ? ` at ${ride.nextStop}` : ""}`
        : `${ride.label} · Next stop: ${ride.nextStop ?? "terminus"}`;
    if (ride?.cab && !ride.cab.driving) controlText += " · G drive";
    else if (interiorPrompt)
      controlText = `${interiorPrompt.key} ${interiorPrompt.text}${
        interiors?.snapshot.state === "inside" || interiors?.snapshot.state === "lift-top"
          ? " · WASD walk"
          : ""
      }`;
    else if (offer) controlText = `F board ${offer.label} · WASD walk`;
    else if (panorama) controlText = `${panorama.name} · F or W to look away`;
    else if (walking && landmarks?.viewpoint(p))
      controlText = `F take in the view · ${landmarks.viewpoint(p)!.name}`;
    else if (ridingBica)
      controlText = bicaState?.doorOpen ? "F get off Bica" : "Bica · Get off at the next stop";
    else if (canBoard) controlText = "F board Bica · WASD walk";
    if (playing && now >= noticeUntil && !canBoard) {
      if (controls!.firstChild !== dock) controls!.replaceChildren(dock);
      const state = leash.state;
      if (status.textContent !== state) status.textContent = state;
      const length = Math.round((100 * leash.position.distanceTo(leash.anchor)) / reach);
      if (length !== lastLength) {
        fill.style.transform = `scaleX(${length / 100})`;
        fill.classList.toggle("taut", length >= 90);
        lastLength = length;
      }
    } else {
      if (walking && !canBoard && !offer && !panorama)
        controlText += playing ? " · G stow" : " · G leash ball";
      showHints(now < noticeUntil ? notice : controlText);
    }
    const height = ride ? ride.position.y - 1 : driving && motor ? p.y : underfoot(p);
    const lookBack = driving && keys.has("KeyX");
    const facing = lookBack ? -1 : 1;
    const forwardX = -Math.sin(actor.heading) * facing;
    const forwardZ = -Math.cos(actor.heading) * facing;
    const cameraDistance = aerial ? 150 : (ride?.camera.distance ?? (driving && real ? 7.4 : 8));
    const targetDistance = aerial ? 80 : 2;
    target.set(p.x + forwardX * targetDistance, height + 1.4, p.z + forwardZ * targetDistance);
    cameraPosition.set(
      p.x - forwardX * cameraDistance,
      height + (aerial ? 145 : (ride?.camera.height ?? (driving && real ? 3.25 : 5.2))),
      p.z - forwardZ * cameraDistance,
    );
    if (panorama && (forward !== 0 || (steer !== 0 && !walking) || driving)) panorama = undefined;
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
    } else if (chase && walking && !aerial) {
      // Raise the viewpoint to keep the ground and the returning ball in shot.
      // Keep user-controlled pitch independent of the temporary offset.
      ballPitch += ((playing ? 0.19 : 0) - ballPitch) * (1 - Math.exp(-7 * frameSeconds));
      const manual = chase.pitch;
      chase.pitch = Math.min(manual + ballPitch, Math.max(manual, 1.1));
      if (snapCamera) chase.snap(player.state);
      else chase.update(frameSeconds, player.state);
      chase.pitch = manual;
    } else if (carChase && driving && !aerial) {
      if (snapCamera || lookBack !== lookingBack) {
        if (lookBack !== lookingBack) carChase.yaw = actor.heading + (lookBack ? Math.PI : 0);
        carChase.snap(vehicle.state);
      } else {
        // Hold the rear view instead of letting it settle behind the car.
        if (lookBack) carChase.yaw = actor.heading + Math.PI;
        carChase.update(frameSeconds, vehicle.state);
      }
    } else {
      if (snapCamera || lookBack !== lookingBack) camera.position.copy(cameraPosition);
      else camera.position.lerp(cameraPosition, 1 - Math.exp(-6 * frameSeconds));
      camera.lookAt(target);
    }
    snapCamera = false;
    lookingBack = lookBack;
    if (real) {
      // Widen the view with speed for a sense of pace, easing back on foot.
      const rush = driving && !aerial ? Math.min(1, Math.abs(vehicle.state.speedMps) / 32) : 0;
      const fov =
        camera.fov + (restFov + 11 * rush - camera.fov) * (1 - Math.exp(-3 * frameSeconds));
      if (Math.abs(fov - camera.fov) > 0.002) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }
    if (places && now >= nextPlaceCheck) {
      nextPlaceCheck = now + 400;
      const place = ride?.label ?? landmarks?.nearest(p, 45) ?? places.at(p);
      publish("district", districtAt(p).id);
      if (place && locationLabel && locationLabel.textContent !== place)
        locationLabel.textContent = place;
    }
    const minutes = Math.floor(clock.state.timeOfDay * 60);
    time!.textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const environment = world?.environment?.update(clock.state, camera);
    const details = world?.details?.update(environment?.daylight ?? 1, camera.position);
    const windowGlow = world?.updateBuildingLight(
      p,
      environment?.daylight ?? 1,
      environment?.sunset ?? 0,
    );
    if (
      renderer.shadowMap.enabled &&
      world &&
      (world.revision !== lastShadowRevision ||
        camera.position.distanceToSquared(lastShadowFocus) > 24 ** 2 ||
        Math.abs(clock.state.timeOfDay - lastShadowHour) > 0.12)
    ) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowRevision = world.revision;
      lastShadowFocus.copy(camera.position);
      lastShadowHour = clock.state.timeOfDay;
    }
    if (frames > 0) probe?.update(clock.state.timeOfDay, now, camera.position);
    if (post) post.render(environment?.night ?? 0, environment?.wetness ?? 0);
    else renderer.render(scene, camera);
    shaders.keep();
    if (frames === 0) loading!.hidden = true;
    game!.dataset.frame = String(++frames);
    publish("mode", ridingBica || ride ? "transit" : driving ? "vehicle" : "on-foot");
    // Readouts for tests and the smoke check, ten times a second.
    if (now < nextReadout) return;
    nextReadout = now + 100;
    publish("position", `${p.x.toFixed(2)},${p.z.toFixed(2)}`);
    publish("chunks", String(streamer.loaded.size));
    if (world) publish("buildings", String(world.buildingCount));
    if (post) publish("graphics", post.quality);
    if (world && real) publish("pitchedRoofs", String(world.pitchedRoofCount));
    if (world && real) publish("roadSignals", String(world.signalCount));
    if (walker) {
      publish("grounded", String(walker.state.grounded));
      publish("playerY", walker.state.position.y.toFixed(2));
    }
    if (motor) publish("vehicleSpeed", motor.state.speedMps.toFixed(2));
    if (motorPose) {
      publish(
        "wheelsOnDeck",
        String(
          motorPose.wheels.filter(
            (wheel) =>
              wheel.contact &&
              wheel.contactColliderHandle !== undefined &&
              contacts?.isDeck(wheel.contactColliderHandle),
          ).length,
        ),
      );
    }
    if (missions) publish("wanted", String(missions.wanted.level));
    if (pursuit) publish("police", String(pursuit.units.length));
    if (policeState) {
      publish("officers", String(policeState.officers.length));
      publish("officerArrest", policeState.arrest.toFixed(2));
    }
    publish("siren", sirenLevel.toFixed(2));
    if (motor) publish("car", `${motor.state.id} ${motor.spec.type}`);
    if (roadTraffic) {
      publish("traffic", String(roadTraffic.population));
      publish("trafficMoving", String(roadTraffic.moving));
      if (traffic)
        publish("trafficReason", roadTraffic.population === 0 ? traffic.diagnostics.reason : "ok");
    }
    if (crowdMetrics) publish("pedestrians", String(crowdMetrics.instances));
    if (bicaState) {
      publish("bicaDistance", bicaState.distanceM.toFixed(2));
      publish("bicaDoors", bicaState.doorOpen ? "open" : "closed");
    }
    if (environment) {
      publish("waterChunks", String(environment.waterChunks));
      publish("sunElevation", environment.sun.altitude.toFixed(2));
      publish("weather", clock.state.weather.kind);
      publish("windowGlow", (windowGlow ?? 0).toFixed(2));
    }
    if (landmarks) game!.dataset.landmarks = landmarks.loaded.join(",");
    if (interiors) {
      publish("interior", interiors.snapshot.state);
      publish("interiorId", interiors.snapshot.id ?? "");
    }
    if (details) {
      publish("arch", details.arch?.toFixed(2) ?? "");
      publish("belem", details.belem?.toFixed(2) ?? "");
      publish("trees", String(details.trees));
      publish("lamps", String(details.lamps));
      publish("streetTrees", String(details.streetTrees));
      publish("streetLamps", String(details.streetLamps));
      publish("lampGlow", details.lampGlow.toFixed(2));
    }
  }

  loading.textContent = "Preparing the view…";
  if (streamed && locationLabel) {
    locationLabel.textContent =
      scenic?.label ??
      (atBica
        ? "Largo do Calhariz, Lisboa"
        : real
          ? "Praça do Comércio, Lisboa"
          : "Streamed world preview");
  }
  const streetMap = real ? createStreetMap(streamer) : undefined;
  const credits = document.querySelector<HTMLElement>("#credits");
  const creditSources = document.querySelector<HTMLElement>("#credit-sources");
  if (real && world && credits && creditSources) {
    game.dataset.world = "real";
    game.dataset.roadTurnRules = String(world.roadMetadata.turns.length);
    const qaHost = window as Window & { __lisboaQA?: Record<string, unknown> };
    // Merge into any existing hooks by descriptor so getters stay live.
    const qaHooks = {
      captureRoadSurface: world.captureRoadSurface,
      streamedWorld: world,
      scene,
      renderer,
      traffic,
      police,
      player,
      missions,
      interiors,
      weapons,
      characters,
      /** Streams the destination, then places the player (and car when driving). */
      async teleport(x: number, z: number, heading = 0, drive = false) {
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
        if (drive && vehicle.state.driverId !== "player") vehicle.enter("player");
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
      autopilot(path: { x: number; z: number }[] | null, speed = 15, offset = 0, reverse = false) {
        autopilot =
          path && path.length > 1 ? { path, speed, offset, index: 0, reverse } : undefined;
      },
      get autopilotIndex() {
        return autopilot?.index ?? -1;
      },
      /** Building footprints dropped because a through road runs across them. */
      async roadClearedBuildings() {
        return (await import("./stubs/lisbon-landmarks")).roadClearance.removed;
      },
      /** Plans the GPS route from the player to a point; returns its polyline. */
      async routeTo(x: number, z: number) {
        roadMap?.update(actorPosition(), vehicle.state.heading, 0, clock.state.timeOfDay);
        const plan = await roadMap?.planTo({ x, z });
        if (!plan || plan.status !== "ok") return { status: plan?.status ?? "no-map", points: [] };
        return {
          status: plan.status,
          lengthM: Math.round(plan.distanceM),
          points: plan.points.map((q) => ({ x: +q.x.toFixed(1), z: +q.z.toFixed(1) })),
        };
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
      /** Damages the player's car, e.g. to check smoke and wreck visuals. */
      damageCar(amount: number) {
        return motor?.damage(amount);
      },
      repairCar() {
        motor?.repair();
      },
      /** Traffic vehicles near the player: id, type, distance, speed. */
      trafficNear(radius = 60) {
        const p = player.state.position;
        return [...(motorPool?.values() ?? [])]
          .filter((car) => car !== motor)
          .map((car) => ({
            id: car.id,
            type: car.type,
            x: +car.state.position.x.toFixed(1),
            z: +car.state.position.z.toFixed(1),
            distance: +Math.hypot(car.state.position.x - p.x, car.state.position.z - p.z).toFixed(
              1,
            ),
            speed: +car.state.speedMps.toFixed(2),
            integrity: +car.state.integrity.toFixed(3),
            impacts: car.impactCount,
            hit: car.lastImpact && [
              +car.lastImpact.speed.toFixed(2),
              +car.lastImpact.time.toFixed(2),
              +car.lastImpact.local.x.toFixed(2),
              +car.lastImpact.local.z.toFixed(2),
            ],
          }))
          .filter((car) => car.distance <= radius)
          .sort((a, b) => a.distance - b.distance);
      },
      /** Presses E: enter, exit, or take the nearest car. */
      interact() {
        interactWithCar();
      },
      /** Sets the weather: rain wets the roads (precipitation 0–1). */
      setRain(precipitation: number) {
        const weather = clock.state.weather;
        clock.setWeather({
          ...weather,
          kind: precipitation > 0.05 ? "rain" : weather.kind === "rain" ? "clear" : weather.kind,
          precipitation,
          cloudCover: Math.max(weather.cloudCover, precipitation),
        });
      },
      /** Drops the car below the terrain to exercise the fall-through watchdog. */
      sinkCar() {
        const v = vehicle.state;
        motor?.reset({ ...v.position, y: v.position.y - 30 }, v.heading);
      },
      get recoveries() {
        return recoveries;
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
      /** Car chassis position, speed and wheel contacts for drive audits. */
      get car() {
        const pose = motor?.pose;
        if (!pose) return undefined;
        return {
          x: +pose.position.x.toFixed(2),
          y: +pose.position.y.toFixed(2),
          z: +pose.position.z.toFixed(2),
          speed: +(motor?.state.speedMps ?? 0).toFixed(2),
          heading: +(motor?.state.heading ?? 0).toFixed(3),
          type: motor?.type,
          integrity: +(motor?.state.integrity ?? 1).toFixed(3),
          impacts: motor?.impactCount ?? 0,
          dents: motor?.dents.length ?? 0,
          wrecked: motor?.wrecked ?? false,
          grip: +(motor?.grip ?? 1).toFixed(2),
          surface: surfaces?.at(pose.position.x, pose.position.z) ?? "asphalt",
          wetness: +wetness.toFixed(2),
          slip: +(motor?.slipMps ?? 0).toFixed(2),
          driving: vehicle.state.driverId === "player",
          smoke: smoke?.active ?? 0,
          contacts: pose.wheels.filter((wheel) => wheel.contact).length,
          onDeck: Number(game!.dataset.wheelsOnDeck ?? 0),
        };
      },
    };
    qaHost.__lisboaQA = Object.defineProperties(
      qaHost.__lisboaQA ?? {},
      Object.getOwnPropertyDescriptors(qaHooks),
    );
    for (const source of uncreditedSources(world.sources)) {
      const link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.attribution;
      creditSources.append(link);
    }
    credits.hidden = false;
  }
  if (real) {
    // Cars of every kind drive by sooner or later, and the square is furnished once
    // all its tiles are in. Build those shaders now.
    const { buildPracaFurniture, disposePracaFurniture } = await import("./world/props");
    const showroom = new Group();
    const samples = VEHICLE_TYPES.flatMap(
      (type) => motors?.createVehicleVisual(type, { receiveShadow: true }) ?? [],
    );
    const here = [{ x: 0, y: 0, z: 0 }];
    const furniture = buildPracaFurniture({
      lamps: here,
      benches: here,
      bins: here,
      bollards: here,
      kiosks: here,
    });
    showroom.add(furniture.group, ...samples.map(({ group }) => group));
    await Promise.all([shaders.compile(showroom), shaders.compile(scene)]);
    for (const sample of samples) sample.dispose();
    disposePracaFurniture(furniture);
    world?.compileWith(shaders.compile);
  }
  if (world) world.tileTurns.open = false;
  game.dataset.state = "ready";
  renderer.setAnimationLoop(frame);
}

void boot().catch((error: unknown) => {
  const loading = document.querySelector<HTMLElement>("#loading");
  if (loading) {
    loading.hidden = false;
    loading.textContent = "Lisboa couldn’t load. Check your connection and try again.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Try again";
    // A module fetch failure is cached for the life of the document.
    retry.addEventListener("click", () => location.reload());
    loading.append(retry);
  }
  console.error(error);
});

/** Sculpted trams, ferries and funicular cars, for as many as have loaded. */
async function transitModels() {
  const [{ cityModels }, { sculptedBicaCar }, { GLTFLoader }, { default: lavraUrl }] =
    await Promise.all([
      import("./stubs/lisbon-models"),
      import("./stubs/lisbon-bica-car"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("./assets/models/lavra.glb?url"),
    ]);
  const { tram, ferry, gloria } = cityModels;
  const lavra = await new GLTFLoader()
    .loadAsync(lavraUrl)
    .then(({ scene }) => scene)
    .catch((error) => {
      console.warn("Model lavra.glb was skipped", error);
      return undefined;
    });
  const models = { gloria, lavra } as const;
  return {
    tram,
    ferry,
    funicular: (line: "gloria" | "lavra") => {
      const root = models[line];
      return root ? sculptedBicaCar(root, line) : undefined;
    },
  };
}
