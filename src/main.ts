import { SpotLight, Vector3 } from "three";
import type { PlayerInput, Vec3, Vehicle } from "./contracts";
import { createPlayer, createVehicleSystem as createFixtureVehicles } from "./stubs/actors";
import { createEventBus, createGameClock } from "./stubs/core";
import { insideBuilding, nearestRoad, safeGroundPoint } from "./game/placement";
import { districtAt } from "./world/districts";
import { createStubScene } from "./stubs/scene";
import { createChunkStreamer } from "./stubs/world";
import "./style.css";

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
  const real = worldMode === "lisbon";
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
          createLisbonCrowd(scene, streamer, terrain),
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
    scenic?.heading ?? (atBica ? atBica.state.heading + Math.PI / 2 : real ? 0.135 : -Math.PI / 2);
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
    pitch: atBica || spot === "monsanto" ? 0.26 : 0.12,
  });
  const walkerPhysics = contacts?.character(terrain);
  const walker = walkers?.createPlayerController({
    position: spawn,
    heading,
    terrain,
    physics: walkerPhysics,
    movementYaw: () => chase?.yaw ?? heading,
    events,
  });
  const player = walker ?? createPlayer(events, spawn, heading);
  const rig = walkers?.createPlayerRig();
  const animator = walkers && new walkers.LocomotionAnimator();
  /** Punch, cover, stagger and knock-downs layered over walking (G5). */
  const actions = walkers && new walkers.OnFootActions();
  let landingSpeed = 0;
  /** Keys pressed since the last action update, so a tap shorter than a frame still counts. */
  const tapped = new Set<string>();
  let shove = { x: 0, z: 0 };
  let downFor = 0;
  /** Crimes the player committed, for the wanted level (G7) and QA. */
  const crimes: { kind: "assault"; x: number; z: number; witnesses: number; time: number }[] = [];
  let punchesLanded = 0;
  let knockdowns = 0;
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
      managesPause: () => !roadMap?.ready,
      onPauseToggle: (paused) => audio?.setPaused(paused),
    });
  function setGamePaused(paused: boolean) {
    inputSource?.setPaused(paused);
    audio?.setPaused(paused);
  }
  if (rig) scene.add(rig.group);
  const motorPool = motors?.createVehicleSystem({ world: physics, physics: rapier, events });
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
  /** The player's current car: the starting hatchback or one they took. */
  let motor = motorPool?.spawn(vehicleOptions);
  let vehicle: Vehicle = motor ?? createFixtureVehicles(events).spawn(vehicleOptions);
  if (real && motors) {
    const { createSkyReflection } = await import("./stubs/lisbon-reflections");
    motors.setVehicleEnvironment(createSkyReflection(renderer));
  }
  let motorVisual = motors?.createVehicleVisual(vehicleOptions.type, { castShadow: !software });
  type OwnedCar = {
    vehicle: import("./vehicles").VehicleHandle;
    visual: import("./vehicles").VehicleVisual;
  };
  /** Cars the player has left behind; kept physical until far away. */
  const parked: OwnedCar[] = [];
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
      flash("Tlim-tlim! The 28E wants its track back");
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
        ),
      ),
    real &&
      import("./stubs/lisbon-missions").then(({ createLisbonMissions }) =>
        createLisbonMissions(scene, events, terrain),
      ),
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
  const graphicsMode = document.querySelector<HTMLSelectElement>("#graphics-mode");
  if (post && postModule && graphicsMode) {
    graphicsMode.hidden = false;
    graphicsMode.value = post.quality;
    graphicsMode.addEventListener("change", () => {
      const next = postModule.parseGraphicsQuality(graphicsMode.value);
      if (!next) return;
      post.setQuality(next);
      try {
        localStorage.setItem("lisboa:graphics", next);
      } catch {
        // Private windows can refuse storage; the choice still applies now.
      }
    });
  }
  const resize = () => {
    camera.aspect = game.clientWidth / Math.max(1, game.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(game.clientWidth, game.clientHeight, false);
    post?.setSize(game.clientWidth, game.clientHeight);
  };
  window.addEventListener("resize", resize);
  resize();

  let aerial = false;
  const viewMode = document.querySelector<HTMLButtonElement>("#view-mode");
  function toggleCamera() {
    if (!real || !viewMode) return;
    aerial = !aerial;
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
    if (ridingBica || ride) return;
    if (actions && !actions.canInteract && vehicle.state.driverId !== "player") return;
    if (vehicle.state.driverId) {
      const exit = vehicle.exit("player");
      if (exit) player.teleport(exit, vehicle.state.heading);
      if (chase) chase.yaw = player.state.heading;
      return;
    }
    const p = player.state.position;
    const v = vehicle.state.position;
    if (Math.hypot(p.x - v.x, p.z - v.z) <= 4) {
      vehicle.enter("player");
      return;
    }
    const left = parked.find(({ vehicle: car }) => {
      const at = car.state.position;
      return Math.hypot(p.x - at.x, p.z - at.z) <= 4;
    });
    if (left) {
      parked.splice(parked.indexOf(left), 1);
      takeCar(left);
      return;
    }
    const target = traffic?.nearest(p, 4.5);
    const taken = target && traffic?.steal(target.id);
    if (taken) {
      takeCar(taken);
      flash(
        taken.vehicle.type === "police"
          ? "You took a police car. That will not go unnoticed."
          : `You took the ${taken.vehicle.spec.label.toLowerCase()}. The driver runs off shouting.`,
      );
      game!.dataset.stolen = String(Number(game!.dataset.stolen ?? 0) + 1);
    }
  }
  /** Makes `next` the player's car and parks the current one where it stands. */
  function takeCar(next: OwnedCar) {
    if (motor && motorVisual) parked.push({ vehicle: motor, visual: motorVisual });
    motor = next.vehicle;
    vehicle = next.vehicle;
    motorVisual = next.visual;
    lastImpactCount = next.vehicle.impactCount;
    // Traffic visuals skip shadows; the player's car always casts one.
    next.visual.group.traverse((object) => {
      if ("isMesh" in object && object.isMesh) object.castShadow = !software;
    });
    if (headlampBeam) {
      headlampBeam.position.set(0, 0.05, -(next.vehicle.spec.halfExtents.z + 0.25));
      motorVisual.group.add(headlampBeam, headlampBeam.target);
    }
    next.vehicle.enter("player");
    // Too many abandoned cars: the oldest is towed.
    while (parked.length > 3) releaseParked(parked.shift()!);
  }
  function releaseParked(car: OwnedCar) {
    scene.remove(car.visual.group);
    car.visual.dispose();
    motorPool?.despawn(car.vehicle.id);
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
    if (travelling || ridingBica || ride) return;
    if (!waypoint) {
      flash("Set a waypoint on the map first (M, then click a street)");
      return;
    }
    travelling = true;
    flash("Travelling…");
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
      flash("Arrived at the waypoint");
    } finally {
      travelling = false;
    }
  }
  /**
   * Puts the car back on the nearest ground-level road. Used by B (reset), the
   * fall-through watchdog and the stuck-in-a-building check.
   */
  function recoverVehicle(message: string) {
    const v = vehicle.state;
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
    const p = player.state.position;
    const spot = nearestRoad(streamer.loaded.values(), p, { groundOnly: true, maxDistance: 300 });
    const place = spot ? { x: spot.x, y: 0, z: spot.z } : { x: p.x, y: 0, z: p.z };
    player.teleport({ ...place, y: groundHeight(place) }, player.state.heading);
    recoveries++;
    flash(message);
  }
  let recoveries = 0;
  let locationTimer = 0;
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
    const now = performance.now();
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
    const desired = Math.atan2(-(goal.x - p.x), -(goal.z - p.z));
    let diff = desired - state.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const done = best >= path.length - 2;
    const speed = Math.abs(state.speedMps);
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
    let limit = pilot.speed * (1 - Math.min(0.7, bend / 1.2));
    // Brake for anything in our lane ahead: traffic, parked cars, trams.
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const reach = 7 + speed * 1.6;
    const others = [
      ...[...(motorPool?.values() ?? [])]
        .filter((car) => car !== motor && !(overtaking && Math.abs(car.state.speedMps) < 0.5))
        .map((car) => car.state.position),
      ...(transit?.obstacles() ?? []),
    ];
    if (overtaking) limit = Math.min(limit, 5);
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
    pilot.held = limit < 0.5;
    const slow = done || speed > limit + 1.5;
    return {
      steer: Math.max(-1, Math.min(1, -diff * 2.4)),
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
      const tunnel = nearestRoad(streamer.loaded.values(), pose.position, {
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
      if (
        (fell && !tunnel) ||
        (atStreet && insideBuilding(streamer.loaded.values(), pose.position))
      ) {
        if (driving || fell) recoverVehicle(fell ? "Recovered the car to the road" : "Car freed");
      }
    }
    if (!driving && walker) {
      const p = player.state.position;
      const ground = terrain.getHeightAt(p.x, p.z);
      if (
        ground !== undefined &&
        (p.y < ground - 5 || (p.y < ground + 4 && insideBuilding(streamer.loaded.values(), p)))
      )
        recoverPlayer("Back on the street");
    }
  }
  /** Nearest wall around the player within reach, for cover (Rapier world only). */
  function probeWall(
    reach = 1.4,
  ): { normalX: number; normalZ: number; distance: number } | undefined {
    if (!contacts) return undefined;
    const p = player.state.position;
    let best: { normalX: number; normalZ: number; distance: number } | undefined;
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const hit = contacts.obstacleProbe(
        { x: p.x, y: p.y + 0.9, z: p.z },
        { x: dx, y: 0, z: dz },
        reach,
      );
      if (hit !== undefined && (!best || hit < best.distance))
        best = { normalX: -dx, normalZ: -dz, distance: hit };
    }
    return best;
  }
  /** Moving cars that hit the walking player knock them over. */
  function carHitsPlayer(): { dirX: number; dirZ: number; speed: number } | undefined {
    if (!motorPool) return undefined;
    const p = player.state.position;
    for (const car of motorPool.values()) {
      const { position, heading, speedMps } = car.state;
      if (Math.abs(speedMps) < 3 || Math.abs(position.y - p.y) > 2.5) continue;
      const dx = p.x - position.x;
      const dz = p.z - position.z;
      if (dx * dx + dz * dz > 36) continue;
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);
      const along = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx;
      const half = car.spec.halfExtents;
      if (Math.abs(along) > half.z + 0.35 || Math.abs(side) > half.x + 0.35) continue;
      const sign = Math.sign(speedMps);
      return { dirX: fx * sign, dirZ: fz * sign, speed: Math.abs(speedMps) };
    }
    return undefined;
  }
  function updateActions(seconds: number, jump: boolean) {
    if (!actions || !walker) return;
    const p = player.state.position;
    const heading = player.state.heading;
    const facingX = -Math.sin(heading);
    const facingZ = -Math.cos(heading);
    const coverHeld =
      keys.has("ControlLeft") ||
      keys.has("ControlRight") ||
      tapped.has("ControlLeft") ||
      tapped.has("ControlRight");
    const punchHeld = keys.has("KeyQ") || tapped.has("KeyQ");
    tapped.clear();
    const wantsWall = coverHeld || actions.state === "cover";
    if (actions.state !== "down" && actions.state !== "getup") {
      const hit = carHitsPlayer();
      if (hit) {
        actions.knockDown(hit.dirX, hit.dirZ, facingX, facingZ, hit.speed, 3.5 * (hit.speed - 2));
        shove = { x: hit.dirX * hit.speed * 0.6, z: hit.dirZ * hit.speed * 0.6 };
        crowd?.scare(p, 12);
      }
    }
    const happened = actions.update(
      seconds,
      {
        punch: punchHeld,
        cover: coverHeld,
        jump,
        moveX: 0,
        moveZ: 0,
      },
      {
        grounded: player.state.grounded,
        landingSpeed,
        wall: wantsWall ? probeWall() : undefined,
      },
    );
    landingSpeed = 0;
    if (happened.struck) {
      const reach = { x: p.x + facingX * 0.3, y: p.y, z: p.z + facingZ * 0.3 };
      const struck = crowd?.strike(reach, { x: facingX, z: facingZ }, 1.3);
      audio?.crash(reach, struck ? 0.12 : 0.04);
      if (struck) {
        punchesLanded++;
        crimes.push({
          kind: "assault",
          x: +p.x.toFixed(1),
          z: +p.z.toFixed(1),
          witnesses: struck.witnesses,
          time: +clock.state.timeOfDay.toFixed(3),
        });
        if (struck.witnesses > 0)
          flash(
            struck.witnesses === 1 ? "Someone saw that" : `${struck.witnesses} people saw that`,
          );
      }
    }
    if (happened.knockedDown) {
      knockdowns++;
      if (happened.damage > 0) audio?.crash(p, 0.35);
    }
    // Slide along the ground after being hit, against the same walls as walking.
    const shoveSpeed = Math.hypot(shove.x, shove.z);
    if (shoveSpeed > 0.05) {
      const target = { x: p.x + shove.x * seconds, y: p.y, z: p.z + shove.z * seconds };
      const physicsMove = walkerPhysics;
      const moved = physicsMove
        ? physicsMove.move(
            p,
            { x: target.x - p.x, y: 0, z: target.z - p.z },
            {
              radius: 0.32,
              height: 1.78,
              stepHeight: 0.38,
              grounded: true,
            },
          ).position
        : target;
      player.teleport({ ...moved, y: groundHeight(moved) }, heading);
      const decay = Math.max(0, 1 - (6 * seconds) / shoveSpeed);
      shove = { x: shove.x * decay, z: shove.z * decay };
    } else shove = { x: 0, z: 0 };
    if (actions.dead) {
      downFor += seconds;
      if (downFor > 3.5) {
        downFor = 0;
        actions.revive();
        recoverPlayer("You came round. A passer-by called for help and patched you up");
      }
    } else downFor = 0;
  }
  /** Rights the car in place, as when it has rolled onto its roof or side. */
  function flipCar() {
    const v = vehicle.state;
    const p = player.state.position;
    const near = v.driverId === "player" || Math.hypot(p.x - v.position.x, p.z - v.position.z) <= 6;
    if (!near) return;
    recoverVehicle("Car reset");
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
    tapped.add(event.code);
    if (event.code === "KeyV" && !event.repeat) toggleCamera();
    if (event.repeat) return;
    if (inputSource?.paused) return;
    if (event.code === "KeyH" && vehicle.state.driverId === "player") audio?.honk();
    if (event.code === "KeyL" && vehicle.state.driverId === "player") {
      headlampMode = headlampMode === "auto" ? "on" : headlampMode === "on" ? "off" : "auto";
    }
    if (event.code === "KeyC" && missions) missions.photo();
    if (event.code === "KeyF" && panorama) {
      panorama = undefined;
      return;
    }
    if (event.code === "KeyF" && transit && !vehicle.state.driverId && !ridingBica) {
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
    if (event.code === "KeyT" && roadMap) void travelToWaypoint();
    if (event.code === "KeyB" && motor) flipCar();
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  const target = new Vector3();
  const cameraPosition = new Vector3();
  let elapsed = performance.now();
  let accumulator = 0;
  let frames = 0;
  let lastStreamFocus = player.state.position;
  let lastShadowRevision = -1;
  const lastShadowFocus = new Vector3();
  let lastShadowHour = -1;
  let wasInteracting = false;
  let lookingBack = false;
  const step = 1 / 60;
  physics.timestep = step;

  function frame(now: number) {
    const frameSeconds = Math.min((now - elapsed) / 1000, 0.1);
    elapsed = now;
    if (roadMap?.keyboardOwned) {
      keys.clear();
      inputSource?.mapper.clearHeld();
      return;
    }
    const input = inputSource?.read(frameSeconds);
    if (inputSource?.paused) {
      if (controls!.textContent !== "Paused · Esc resume")
        controls!.textContent = "Paused · Esc resume";
      return;
    }
    accumulator += frameSeconds;
    if (input?.interact && !wasInteracting && !keys.has("KeyE")) interactWithCar();
    wasInteracting = input?.interact ?? false;
    const driving = vehicle.state.driverId === "player";
    if (ride) ride = transit?.ride();
    const walking = !driving && !ridingBica && !ride;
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
      throttle: driving ? forward : 0,
      steering: steer,
      // S brakes (and reverses once stopped); Space is the handbrake.
      brake: motor && !driving ? 1 : 0,
      handbrake: braking,
      horn: false,
    });
    if (ride?.cab?.driving) ride.cab.throttle(forward);
    let walkForward = forward;
    let walkRight = steer;
    if (actions && walking) {
      // Cover slides along the wall, punches slow the feet and a knock-down stops them.
      const yaw = chase?.yaw ?? player.state.heading;
      const c = Math.cos(yaw);
      const sn = Math.sin(yaw);
      const right = input ? steer : 0;
      const worldX = c * right - sn * forward;
      const worldZ = -sn * right - c * forward;
      const moved = actions.constrainMove(worldX, worldZ);
      walkRight = c * moved.x - sn * moved.z;
      walkForward = -sn * moved.x - c * moved.z;
    }
    const movement: PlayerInput = {
      forward: walking ? walkForward : 0,
      right: walking && input ? walkRight : 0,
      lookX: walking && !input ? steer * 1.8 * step : 0,
      lookY: 0,
      sprint: input?.sprint ?? (keys.has("ShiftLeft") || keys.has("ShiftRight")),
      jump: walking && Boolean(input?.jump) && (actions?.canJump ?? true),
      interact: false,
    };
    player.setInputs(movement);
    if (chase && input && walking && (input.lookX || input.lookY))
      chase.look(input.lookX, input.lookY);
    if (motor) {
      const at = motor.state.position;
      wetness = motors!.stepWetness(wetness, clock.state.weather.precipitation, frameSeconds);
      motor.setGrip(motors!.surfaceGrip(surfaces?.at(at.x, at.z) ?? "asphalt", wetness));
    }
    while (accumulator >= step) {
      vehicle.step(step);
      for (const car of parked) car.vehicle.step(step);
      if (walking) {
        player.step(step);
        if (walker?.motion.landedThisStep)
          landingSpeed = Math.max(landingSpeed, walker.motion.landingSpeed);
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
      );
      if (motor) physics.step();
      clock.tick(step);
      accumulator -= step;
    }

    watchdog(frameSeconds, driving);
    if (actions && walker && walking) updateActions(frameSeconds, input?.jump ?? false);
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
    landmarks?.update(focus, frameSeconds);
    roadMap?.update(p, actor.heading, driving ? vehicle.state.speedMps : 0, clock.state.timeOfDay);
    audio?.update(frameSeconds, p, actor.heading, driving ? Math.abs(forward) : null);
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
    playerMesh.position.set(body.x, groundHeight(body) + 0.83, body.z);
    if (rig && walker && animator && walkers) {
      rig.group.visible = walking;
      rig.group.position.set(body.x, body.y, body.z);
      // In cover the body keeps its back to the wall while sliding along it.
      const wall = actions?.cover;
      rig.group.rotation.y = wall ? Math.atan2(-wall.normalX, -wall.normalZ) : player.state.heading;
      animator.update(frameSeconds, walkers.animationSnapshotFromMotion(walker.motion));
      walkers.applyPlayerPose(rig, animator.state);
      if (actions) walkers.applyActionPose(rig, actions.pose());
    }
    const v = vehicle.state;
    car.position.set(v.position.x, groundHeight(v.position), v.position.z);
    car.rotation.y = v.heading;
    const motorPose = motor?.pose;
    if (motorPose && motors && motorVisual) motors.syncVehicleVisual(motorVisual, motorPose);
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
    for (let i = parked.length - 1; i >= 0; i--) {
      const car = parked[i]!;
      const pose = car.vehicle.pose;
      motors?.syncVehicleVisual(car.visual, pose);
      car.visual.setDamage(car.vehicle.dents, car.vehicle.state.integrity);
      car.visual.setLights(0);
      smoke?.emit(car.vehicle.id, pose.position, car.vehicle.state.integrity, frameSeconds);
      if (Math.hypot(pose.position.x - p.x, pose.position.z - p.z) > 400) {
        parked.splice(i, 1);
        releaseParked(car);
      }
    }
    smoke?.update(frameSeconds);
    const daylightNow = world?.environment?.state.daylight ?? 1;
    const lamps = Math.min(1, Math.max(0, (0.5 - daylightNow) / 0.3));
    motors?.setVehicleReflections(0.12 + 0.88 * daylightNow);
    const headlamps = headlampMode === "on" ? 1 : headlampMode === "off" || !driving ? 0 : lamps;
    motorVisual?.setLights(headlamps, driving && (keys.has("Space") || forward < 0));
    if (headlampBeam) headlampBeam.intensity = 45 * headlamps;
    const roadTraffic = traffic?.draw(lamps);
    if (transit) {
      const blockers = [vehicle.state.position];
      if (walking) blockers.push(player.state.position);
      transit.update(frameSeconds, p, blockers, lamps, roadTraffic?.positions ?? []);
    }
    if (missions) missions.step(frameSeconds, p);
    bica?.step(frameSeconds, p);
    const bicaState = bica?.state;
    const crowdMetrics = crowd?.update(
      frameSeconds,
      p,
      Math.abs(v.speedMps) > 2
        ? [v.position, ...(roadTraffic?.hazards ?? [])]
        : (roadTraffic?.hazards ?? []),
    );
    let controlText = walker
      ? "WASD walk · Shift run · Space jump/climb · Q punch · Ctrl cover · E enter car"
      : "WASD walk · Shift run · E enter car";
    if (walking && actions?.state === "cover")
      controlText = "In cover · A/D move along the wall · Q punch · Ctrl leave";
    else if (walking && actions && (actions.state === "down" || actions.state === "getup"))
      controlText = actions.dead ? "Knocked out…" : "Knocked down · getting up";
    if (driving)
      controlText = audio
        ? "WASD drive · Space handbrake · H horn · L lights · X look back · B reset · E exit"
        : "WASD drive · Space handbrake · L lights · X look back · B reset · E exit";
    if (roadMap && !ridingBica && !ride) controlText += " · M map · T travel";
    const offer = walking && transit && !bica?.nearby(p) ? transit.boardable(p) : undefined;
    if (ride?.cab?.driving)
      controlText = `Driving the ${ride.label} · ${(ride.speedMps * 3.6).toFixed(0)} km/h · W power · S brake · H bell · G hand back${ride.canAlight ? " · F get off" : ""}`;
    else if (ride)
      controlText = ride.canAlight
        ? `${ride.label} · F get off${ride.nextStop ? ` at ${ride.nextStop}` : ""}`
        : `${ride.label} · Next stop: ${ride.nextStop ?? "terminus"}`;
    if (ride?.cab && !ride.cab.driving) controlText += " · G drive";
    else if (offer) controlText = `F board ${offer.label} · WASD walk`;
    else if (panorama) controlText = `${panorama.name} · F or W to look away`;
    else if (walking && landmarks?.viewpoint(p))
      controlText = `F take in the view · ${landmarks.viewpoint(p)!.name}`;
    else if (ridingBica)
      controlText = bicaState?.doorOpen ? "F get off Bica" : "Bica · Get off at the next stop";
    else if (walking && bica?.nearby(p) && bicaState?.doorOpen)
      controlText = "F board Bica · WASD walk";
    else if (walking && motor && motorPool) {
      const own = vehicle.state.position;
      const nearOwn = Math.hypot(own.x - p.x, own.z - p.z) <= 4;
      const target = nearOwn ? undefined : traffic?.nearest(p, 4.5);
      if (target) controlText = `E take the ${target.spec.label.toLowerCase()} · WASD walk`;
    }
    if (now < noticeUntil && !ridingBica) controlText = notice;
    if (controls!.textContent !== controlText) controls!.textContent = controlText;
    const height = ride ? ride.position.y - 1 : groundHeight(p);
    const lookBack = driving && keys.has("KeyX");
    const facing = lookBack ? -1 : 1;
    const forwardX = -Math.sin(actor.heading) * facing;
    const forwardZ = -Math.cos(actor.heading) * facing;
    const cameraDistance = aerial ? 150 : (ride?.camera.distance ?? 8);
    const targetDistance = aerial ? 80 : 2;
    target.set(p.x + forwardX * targetDistance, height + 1.4, p.z + forwardZ * targetDistance);
    cameraPosition.set(
      p.x - forwardX * cameraDistance,
      height + (aerial ? 145 : (ride?.camera.height ?? 5.2)),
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
    } else if (chase && walking && !aerial) chase.update(frameSeconds, player.state);
    else {
      if (frames === 0 || lookBack !== lookingBack) camera.position.copy(cameraPosition);
      else camera.position.lerp(cameraPosition, 1 - Math.exp(-6 * frameSeconds));
      camera.lookAt(target);
    }
    lookingBack = lookBack;
    const minutes = Math.floor(clock.state.timeOfDay * 60);
    time!.textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const environment = world?.environment?.update(clock.state, camera);
    const details = world?.details?.update(environment?.daylight ?? 1);
    const windowGlow = world?.updateBuildingLight(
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
    if (post) post.render(environment?.night ?? 0, environment?.wetness ?? 0);
    else renderer.render(scene, camera);
    game!.dataset.frame = String(++frames);
    game!.dataset.mode = ridingBica || ride ? "transit" : driving ? "vehicle" : "on-foot";
    game!.dataset.position = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
    game!.dataset.chunks = String(streamer.loaded.size);
    if (world) game!.dataset.buildings = String(world.buildingCount);
    if (post) game!.dataset.graphics = post.quality;
    if (world && real) game!.dataset.pitchedRoofs = String(world.pitchedRoofCount);
    if (world && real) game!.dataset.roadSignals = String(world.signalCount);
    if (walker) {
      game!.dataset.grounded = String(walker.state.grounded);
      game!.dataset.playerY = walker.state.position.y.toFixed(2);
    }
    if (actions) {
      game!.dataset.action = actions.state;
      game!.dataset.health = actions.health.toFixed(0);
    }
    if (motor) game!.dataset.vehicleSpeed = motor.state.speedMps.toFixed(2);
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
  }

  loading.hidden = true;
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
    // Merge into any existing hooks by descriptor so getters stay live.
    const qaHooks = {
      captureRoadSurface: world.captureRoadSurface,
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
      /** On-foot action state (G5). */
      get onFoot() {
        if (!actions) return undefined;
        const pose = actions.pose();
        return {
          action: actions.state,
          health: +actions.health.toFixed(1),
          fallAngle: +pose.fallAngle.toFixed(3),
          punch: +pose.punch.toFixed(2),
          cover: actions.cover,
          punchesLanded,
          knockdowns,
          crimes: crimes.slice(),
          clip: animator?.state.clip,
          climbing: walker?.motion.climbing ?? false,
        };
      },
      /** Knocks the player down as if hit by a car at `speed` m/s from the front. */
      knockPlayer(speed = 8) {
        if (!actions) return false;
        const heading = player.state.heading;
        const fx = -Math.sin(heading);
        const fz = -Math.cos(heading);
        actions.knockDown(-fx, -fz, fx, fz, speed, 3.5 * Math.max(0, speed - 2));
        shove = { x: -fx * speed * 0.6, z: -fz * speed * 0.6 };
        return true;
      },
      /** People near the player: id, distance, activity and how far down they are. */
      crowdNear(radius = 30) {
        const p = player.state.position;
        return (crowd?.agents() ?? [])
          .map((agent) => {
            const { position, activity, id } = agent.state;
            const down = (agent as { downAmount?: number }).downAmount ?? 0;
            return {
              id,
              activity,
              down: +down.toFixed(2),
              x: +position.x.toFixed(1),
              z: +position.z.toFixed(1),
              distance: +Math.hypot(position.x - p.x, position.z - p.z).toFixed(1),
            };
          })
          .filter((agent) => agent.distance <= radius)
          .sort((a, b) => a.distance - b.distance);
      },
      /** Terrain height at a point (undefined where no tile is loaded). */
      groundAt(x: number, z: number) {
        return terrain.getHeightAt(x, z);
      },
      /** Turns the walking player (and camera) to `heading` without moving them. */
      faceHeading(heading: number) {
        const p = player.state.position;
        player.teleport(p, heading);
        if (chase) chase.yaw = heading;
        return heading;
      },
      /** Nearest wall within `reach` m: its normal (towards the player) and distance. */
      wallNear(reach = 8) {
        return probeWall(reach);
      },
      /** Stands the player 0.9 m from the nearest standing person, facing them. */
      faceNearestPerson(radius = 40) {
        const p = player.state.position;
        let best: { x: number; y: number; z: number; d: number } | undefined;
        for (const agent of crowd?.agents() ?? []) {
          const { position, activity } = agent.state;
          if (activity === "ride" || ((agent as { downAmount?: number }).downAmount ?? 0) > 0)
            continue;
          const d = Math.hypot(position.x - p.x, position.z - p.z);
          if (d <= radius && (!best || d < best.d)) best = { ...position, d };
        }
        if (!best) return undefined;
        const dx = p.x - best.x;
        const dz = p.z - best.z;
        const length = Math.hypot(dx, dz) || 1;
        const at = { x: best.x + (dx / length) * 0.9, y: 0, z: best.z + (dz / length) * 0.9 };
        const heading = Math.atan2(dx / length, dz / length);
        player.teleport({ ...at, y: groundHeight(at) }, heading);
        if (chase) chase.yaw = heading;
        return { x: +at.x.toFixed(1), z: +at.z.toFixed(1), heading: +heading.toFixed(3) };
      },
      trafficNear(radius = 60) {
        const p = player.state.position;
        return [...(motorPool?.values() ?? [])]
          .filter((car) => car !== motor && !parked.some((left) => left.vehicle === car))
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
          parked: parked.length,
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
