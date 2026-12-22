import { createStreetMap } from "./ui/street-map";
import { contactShadows } from "./stubs/contact-shadows";
import { fixtureSweep } from "./gameplay/leash-fixture";
import { Leash, radius, reach } from "./gameplay/leash";
import { createRiverRescue, createShoreline } from "./gameplay/shoreline";
import { createLeashView } from "./gameplay/leash-view";
import { Group, SpotLight, Vector3 } from "three";
import type { PlayerInput, Vec3, Vehicle, VehicleType } from "./contracts";
import { createShaderWarmup } from "./stubs/shader-warmup";
import { createPlayer, createVehicleSystem as createFixtureVehicles } from "./stubs/actors";
import { createEventBus, createGameClock } from "./stubs/core";
import { createStubScene } from "./stubs/scene";
import { createChunkStreamer } from "./stubs/world";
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
const CRIME = { theft: 0.2, policeTheft: 0.4, ram: 0.07, policeRam: 0.2 };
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
  // The Blender art is for real GPUs. `?models=on|off` overrides the choice.
  const models = search.get("models");
  if (real && (models ? models === "on" : !software)) {
    game.dataset.models = String(await (await import("./stubs/lisbon-models")).loadCityModels());
  }
  const world = streamed
    ? await (
        await import("./stubs/streamed-scene")
      ).createStreamedScene(scene, renderer, real, contacts)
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
  /** The ground, or the bridge someone is standing on. */
  function underfoot(position: Vec3) {
    return (
      onFoot?.sampleGround(position.x, position.z, position.y)?.height ?? groundHeight(position)
    );
  }
  const walker = walkers?.createPlayerController({
    position: spawn,
    heading,
    terrain,
    physics: onFoot && shoreline.guard(onFoot),
    movementYaw: () => chase?.yaw ?? heading,
    events,
  });
  const player = walker ?? createPlayer(events, spawn, heading);
  const rig = walkers?.createPlayerRig();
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
      managesPause: () => !roadMap?.ready,
      onPauseToggle: (paused) => audio?.setPaused(paused),
    });
  function setGamePaused(paused: boolean) {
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
  if (real && motors) {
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
        (from, to) => {
          const ray = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
          const length = Math.hypot(ray.x, ray.y, ray.z);
          if (length < 0.1) return true;
          const direction = { x: ray.x / length, y: ray.y / length, z: ray.z / length };
          return contacts?.obstacleProbe(from, direction, length) === undefined;
        },
      ),
    real
      ? import("./stubs/lisbon-missions").then(({ createLisbonMissions }) =>
          createLisbonMissions(scene, events, terrain),
        )
      : undefined,
  ]);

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
    if (frames > 0 && (inputSource?.paused || roadMap?.keyboardOwned)) {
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
    timeMode.addEventListener("change", () => clock.setTimeOfDay(Number(timeMode.value)));
  }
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
  const keys = new Set<string>();
  const pressed = (code: string) => Number(keys.has(code));
  const leash = new Leash(
    (x, z) => (!streamed && Math.abs(z - 110) < 4 ? 0.036 : terrain.getHeightAt(x, z)),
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
      const item = document.createElement("span");
      const key = hint.split(" ")[0]!;
      if (/^(?:[A-Z]|WASD|Space|Shift|Drag|Esc)$/.test(key)) {
        const cap = document.createElement("kbd");
        cap.textContent = key;
        item.dataset.key = key;
        item.append(cap, hint.slice(key.length));
      } else item.textContent = hint;
      controls!.append(item);
    }
  }
  let playing = false;
  let ballPitch = 0;
  const castPoint = new Vector3();
  let ridingBica = false;
  function interactWithCar() {
    if (ridingBica) return;
    if (vehicle.state.driverId) {
      const exit = vehicle.exit("player");
      if (exit) {
        player.teleport(exit, vehicle.state.heading);
        snapCamera = true;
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
    if (!vehicle.enter("player")) return;
    snapCamera = true;
    if (carChase) carChase.yaw = vehicle.state.heading;
  }
  function ownCarNear() {
    const p = player.state.position;
    const v = vehicle.state.position;
    const reach = motor ? Math.max(4, motor.spec.halfExtents.z + DOOR_REACH) : 4;
    return Math.hypot(p.x - v.x, p.z - v.z) <= reach;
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
    carRescue = createRiverRescue(shoreline.isWater);
    headlampMode = "auto";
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
  /** Fast travel to the map waypoint, streaming the destination before landing. */
  async function travelToWaypoint() {
    const waypoint = roadMap?.waypoint;
    if (travelling) return;
    if (ridingBica) {
      flash("Get off Bica before travelling");
      return;
    }
    if (missions?.wanted.level) {
      flash("Lose the police before travelling");
      return;
    }
    if (!waypoint) {
      flash("Set a waypoint on the map first (M, then click a street)");
      return;
    }
    playing = false;
    travelling = true;
    if (world) world.tileTurns.open = true;
    showHints("Travelling…");
    try {
      const goal = { x: waypoint.position.x, y: 0, z: waypoint.position.z };
      await streamer.update(goal);
      lastStreamFocus = goal;
      const y = terrain.getHeightAt(goal.x, goal.z);
      if (y === undefined) throw new Error("Missing terrain at the destination");
      const ground = { ...goal, y };
      const side = { x: Math.cos(waypoint.heading) * 2.6, z: -Math.sin(waypoint.heading) * 2.6 };
      if (vehicle.state.driverId === "player") {
        motor?.reset(ground, waypoint.heading);
        if (carChase) carChase.yaw = waypoint.heading;
      } else {
        player.teleport(ground, waypoint.heading);
        if (chase) chase.yaw = waypoint.heading;
        // Bring the car along so the player can drive on from the waypoint.
        const parked = { x: goal.x + side.x, y: 0, z: goal.z + side.z };
        motor?.reset({ ...parked, y: groundHeight(parked) }, waypoint.heading);
      }
      game!.dataset.travel = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
      roadMap?.clearWaypoint();
      snapCamera = true;
      flash("Arrived at the waypoint");
    } catch {
      const current = vehicle.state.driverId ? vehicle.state.position : player.state.position;
      await streamer.update(current).catch(() => undefined);
      lastStreamFocus = current;
      flash("Destination unavailable · Try another street");
    } finally {
      travelling = false;
      if (world) world.tileTurns.open = false;
    }
  }
  /** Rights the car in place, as when it has rolled onto its roof or side. */
  function flipCar() {
    const v = vehicle.state;
    const p = player.state.position;
    const near = v.driverId === "player" || Math.hypot(p.x - v.position.x, p.z - v.position.z) <= 6;
    if (!near) return;
    // Up on a bridge the ground is far below the deck the car is on.
    const ground = groundHeight(v.position);
    const y = v.position.y - ground > 2.5 ? v.position.y : ground;
    motor?.reset({ ...v.position, y }, v.heading);
    flash("Car reset");
  }
  window.addEventListener("keydown", (event) => {
    // T on the open map travels to the waypoint that was just clicked.
    if (event.code === "KeyT" && !event.repeat && roadMap?.open && roadMap.waypoint) {
      roadMap.close();
      void travelToWaypoint();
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
    if (event.code === "KeyV" && !event.repeat && !inputSource?.paused) toggleCamera();
    if (event.repeat) return;
    if (inputSource?.paused) return;
    if (!ridingBica && !vehicle.state.driverId && !travelling) {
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
    if (event.code === "KeyF" && bica && !vehicle.state.driverId) {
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
    if (event.code === "KeyT" && roadMap) void travelToWaypoint();
    if (event.code === "KeyB" && motor) flipCar();
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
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

  let wheelTurn = 0;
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
  const published = new Map<string, string>();
  function publish(key: string, value: string) {
    if (published.get(key) === value) return;
    published.set(key, value);
    game!.dataset[key] = value;
  }
  physics.timestep = step;

  function frame(now: number) {
    world?.tileTurns.next();
    const frameSeconds = Math.max(0, Math.min((now - elapsed) / 1000, 0.1));
    elapsed = now;
    if (roadMap?.keyboardOwned || travelling) {
      keys.clear();
      inputSource?.mapper.clearHeld();
      return;
    }
    const input = inputSource?.read(frameSeconds);
    if (inputSource?.paused) {
      showHints("Paused · Esc resume");
      return;
    }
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
    const walking = !driving && !ridingBica;
    if (speedometer.hidden === driving) speedometer.hidden = !driving;
    if (driving) {
      const speed = String(Math.round(Math.abs(vehicleState.speedMps) * 3.6));
      if (speedometer.value !== speed) speedometer.value = speed;
    }
    if (!walking) playing = false;
    const steer = input?.right ?? pressed("KeyD") - pressed("KeyA");
    const forward = input?.forward ?? pressed("KeyW") - pressed("KeyS");
    const braking = keys.has("Space") || Boolean(input?.jump);
    // Ramp digital steering and return faster to centre on release.
    const desiredTurn = driving ? steer : 0;
    wheelTurn +=
      (desiredTurn - wheelTurn) * (1 - Math.exp(-(desiredTurn === 0 ? 13 : 7) * frameSeconds));
    vehicle.setInputs({
      throttle: driving && !braking && !carRescue.wading ? forward : 0,
      steering: motor ? wheelTurn : steer,
      brake: motor && (!driving || braking || carRescue.wading) ? 1 : 0,
      handbrake: braking,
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
    while (accumulator >= step) {
      vehicle.step(step);
      if (walking) player.step(step);
      if (playing) leash.step(player.state.position, player.state.heading);
      if (traffic) {
        blocking.length = 0;
        if (motor && streetCars) blocking.push(...streetCars.carObstacles(motor));
        if (walking) blocking.push({ position: player.state.position, radiusM: 0.4 });
        for (const person of people) blocking.push(person);
        traffic.step(
          step,
          driving
            ? vehicle.state.position
            : bica && ridingBica
              ? bica.state.position
              : player.state.position,
          blocking,
          wantedLevel
            ? {
                units: Math.min(4, wantedLevel),
                target: {
                  position: driving ? vehicle.state.position : player.state.position,
                  velocity: driving ? vehicle.state.velocity : player.state.velocity,
                  onFoot: !driving,
                },
              }
            : undefined,
        );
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

    const actor = ridingBica && bica ? bica.state : driving ? vehicle.state : player.state;
    const p = actor.position;
    if (real) {
      // The river gives back whoever ends up in it, and the car with or without them.
      const carBack = carRescue.update(frameSeconds, vehicle.state.position, vehicle.state.heading);
      const foot =
        walking && footRescue.update(frameSeconds, player.state.position, player.state.heading);
      if (carBack) motor?.reset(carBack.position, carBack.heading);
      if (foot) player.teleport(foot.position, foot.heading);
      if (foot || (carBack && driving)) {
        snapCamera = true;
        flash("Back on dry land");
      }
    }
    roadMap?.update(p, actor.heading, driving ? vehicle.state.speedMps : 0, clock.state.timeOfDay);
    audio?.update(frameSeconds, p, actor.heading, driving ? Math.abs(forward) : null);
    if (Math.hypot(p.x - lastStreamFocus.x, p.z - lastStreamFocus.z) >= 5) {
      lastStreamFocus = p;
      void streamer.update(p);
    }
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
    const daylightNow = world?.environment?.state.daylight ?? 1;
    const lamps = Math.min(1, Math.max(0, (0.5 - daylightNow) / 0.3));
    motors?.setVehicleReflections(0.12 + 0.88 * daylightNow);
    const headlamps = headlampMode === "on" ? 1 : headlampMode === "off" || !driving ? 0 : lamps;
    motorVisual?.setDriver(driving);
    motorVisual?.setLights(headlamps, driving && !!motor?.braking);
    if (headlampBeam) headlampBeam.intensity = 45 * headlamps;
    const roadTraffic = traffic?.draw(lamps);
    world?.updateSignals(clock.state.elapsedSeconds);
    const objective = missions ? missions.step(frameSeconds, p) : undefined;
    const pursuit = traffic?.pursuit;
    if (pursuit && missions && wantedLevel) {
      if (pursuit.sighted) missions.spotted();
      if (pursuit.arrest >= 1 && !ridingBica) arrest();
    }
    if (audio) {
      const nearest = Math.min(
        ...(wantedLevel && pursuit ? pursuit.units : []).map(({ position }) =>
          Math.hypot(position.x - p.x, position.z - p.z),
        ),
      );
      audio.siren(Math.max(0, 1 - nearest / 160) ** 2);
    }
    streetMap?.(
      now,
      p,
      walking && !aerial && chase ? chase.yaw : actor.heading,
      walking ? v.position : undefined,
      objective,
      roadMap?.route,
      !!roadMap?.northUp,
      wantedLevel ? pursuit?.units.map(({ position }) => position) : undefined,
    );
    bica?.step(frameSeconds, p);
    const bicaState = bica?.state;
    const crowdMetrics = crowd?.update(
      frameSeconds,
      p,
      Math.abs(v.speedMps) > 2
        ? [v.position, ...(roadTraffic?.hazards ?? [])]
        : (roadTraffic?.hazards ?? []),
      v,
      walking,
      roadTraffic?.cars,
    );
    let controlText = walker
      ? "WASD walk · Shift run · Space jump · Drag to look · E enter car"
      : "WASD walk · Shift run · E enter car";
    if (driving)
      controlText = audio
        ? "WASD drive · Space brake · Drag to look · H horn · L lights · X look back · B reset · E exit"
        : "WASD drive · Space brake · L lights · X look back · B reset · E exit";
    if (roadMap && !ridingBica) {
      const other = walking ? otherCar() : undefined;
      if (other)
        controlText = `E take ${CAR_NAMES[other.spec.type]} · ${controlText.replace(" · E enter car", "")}`;
      else if (walking && !ownCarNear()) controlText = controlText.replace(" · E enter car", "");
      controlText += roadMap.waypoint ? " · M map · T travel" : " · M map";
    }
    if (missions && missions.canPhotograph && !ridingBica) controlText = `C photo · ${controlText}`;
    const canBoard = walking && bica?.nearby(p) && bicaState?.doorOpen;
    if (ridingBica)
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
      if (walking && !canBoard) controlText += playing ? " · G stow" : " · G leash ball";
      showHints(now < noticeUntil ? notice : controlText);
    }
    const height = driving && motor ? p.y : underfoot(p);
    const lookBack = driving && keys.has("KeyX");
    const facing = lookBack ? -1 : 1;
    const forwardX = -Math.sin(actor.heading) * facing;
    const forwardZ = -Math.cos(actor.heading) * facing;
    const cameraDistance = aerial ? 150 : driving && real ? 7.4 : 8;
    const targetDistance = aerial ? 80 : 2;
    target.set(p.x + forwardX * targetDistance, height + 1.4, p.z + forwardZ * targetDistance);
    cameraPosition.set(
      p.x - forwardX * cameraDistance,
      height + (aerial ? 145 : driving && real ? 3.25 : 5.2),
      p.z - forwardZ * cameraDistance,
    );
    if (chase && walking && !aerial) {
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
      const place = places.at(p);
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
    publish("mode", ridingBica ? "transit" : driving ? "vehicle" : "on-foot");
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
    if (motor) publish("car", `${motor.state.id} ${motor.spec.type}`);
    if (roadTraffic) {
      publish("traffic", String(roadTraffic.population));
      publish("trafficMoving", String(roadTraffic.moving));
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
    qaHost.__lisboaQA = {
      ...qaHost.__lisboaQA,
      captureRoadSurface: world.captureRoadSurface,
      streamedWorld: world,
      scene,
      renderer,
      traffic,
      player,
      missions,
    };
    for (const source of world.sources) {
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
