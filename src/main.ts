import { recordWarmPrograms } from "./rendering/program-registry";
import { renderProfile } from "./rendering/render-profile";
import { accessibility, createHoldLatch } from "./game/accessibility";
import { translate as localize } from "./ui/strings";
import { VEHICLES_PT } from "./ui/play-labels";
import {
  browserShortcut,
  gameplayCode,
  controlHints,
  padName,
  weaponPadName,
} from "./player/controls";
import { createWeatherCycle } from "./game/weather-cycle";
import { configureTimeMode } from "./game/time-mode";
import { nearestRoad } from "./game/placement";
import { Vector3 } from "three";
import { createRuntime } from "./game/runtime";
import { createRecovery } from "./game/recovery";
import { groundLanding } from "./game/ground-landing";
import { createTravel } from "./game/travel";
import { createOutcomes } from "./game/outcomes";
import { createInteriorActions } from "./game/interior-actions";
import { createCharacters } from "./game/characters";
import { createWeapons } from "./game/weapons";
import { createVehicleInteraction } from "./game/vehicle-interaction";
import { createRadarBlips } from "./game/police-radar";
import { autopilotCommand } from "./game/autopilot";
import { installQA } from "./game/qa";
import { holdTravelFrame } from "./game/travel-reveal";
import { interiorActions, SAFEHOUSE_DECAY } from "./gameplay/interiors";
import { nearestPatrol } from "./gameplay/police";
import type { PlayerInput, PlayerState } from "./contracts";
import { createObstacleBuffer } from "./game/traffic-obstacles";
import { streetBodies } from "./transit/lisbon/street-bodies";
import { renderPlayerPose } from "./game/render-motion";
import { createHudContext } from "./ui/hud/context";
import { showBootError } from "./ui/boot-error";
import { firstVisitSettings, GAME_SETTINGS_KEY, readPreferences } from "./ui/game-settings";
import { LOADING_TIPS } from "./ui/loading-tips";
import type { GameShell } from "./ui/game-shell";
import type { createOnboarding } from "./ui/onboarding";
import { createDisplay } from "./game/display";
import { createDrivingView } from "./game/camera-clearance";
import { createGameCamera } from "./game/game-camera";
import { createPhotoMode } from "./game/photo-mode";
import { createSunController } from "./rendering/setup-sun";
import { createStreetAudio } from "./game/street-audio";
import { pedalLoad } from "./audio/engine-model";
import "./ui/design/fonts.css";
import "./ui/design/tokens.css";
import "./style.css";

async function boot() {
  const game = document.querySelector<HTMLElement>("#game");
  const controls = document.querySelector<HTMLElement>("#controls");
  const time = document.querySelector<HTMLElement>("#time");
  const loading = document.querySelector<HTMLElement>("#loading");
  if (!game || !controls || !time || !loading) throw new Error("Missing game shell");
  const loadingShell = document.querySelector<HTMLElement>("#loading-shell");
  const loadingProgress = document.querySelector<HTMLProgressElement>("#loading-progress");
  const loadingTip = document.querySelector<HTMLElement>("#loading-tip");
  let storedSettings: string | null = null;
  let storedQuality: string | null = null;
  try {
    storedSettings = localStorage.getItem(GAME_SETTINGS_KEY);
    storedQuality = localStorage.getItem("lisboa:graphics");
  } catch {
    // The preview also runs with browser storage disabled.
  }
  const { settings: preferences, selectedQuality } = readPreferences(
    storedSettings,
    firstVisitSettings(navigator.languages),
  );
  document.documentElement.lang = preferences.language;
  const keys = new Set<string>();
  const sprintLatch = createHoldLatch();
  let language = preferences.language;
  const menu: { shell?: GameShell; onboarding?: ReturnType<typeof createOnboarding> } = {};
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
    if (loadingTip) {
      const tip = LOADING_TIPS[Math.floor(progress / 22) % LOADING_TIPS.length]!;
      loadingTip.textContent = language === "pt-PT" ? tip.pt : tip.en;
    }
  }

  let notice = "";
  let noticeUntil = 0;
  function flash(text: string) {
    notice = text;
    noticeUntil = performance.now() + 2600;
  }

  const runtime = await createRuntime({
    game,
    tr,
    flash,
    loadingStage,
    menuActive: () => Boolean(menu.shell?.active),
    coverTutorial: (paused) => menu.onboarding?.setCovered(paused),
    restoreMissionCheckpoint: (frame) => restoreMissionCheckpoint(frame),
  });
  const {
    play,
    real,
    streamed,
    startOnTitle,
    events,
    clock,
    search,
    renderer,
    scene,
    camera,
    audio,
    roadMap,
    missions,
    walkers,
    inputSource,
    world,
    landmarks,
    visit,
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
    garageService,
    police,
    interiors,
    rig,
    cast,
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
  } = runtime;
  const { restoreMissionCheckpoint, travelToWaypoint } = createTravel(runtime);
  roadMap?.setTravel(() => void travelToWaypoint());
  const {
    selectMotor,
    nearestEnterable,
    interactWithCar,
    parkStarterCarForFirstMission,
    spawnRanks,
  } = createVehicleInteraction(runtime);
  events.on("vehicle:commandeer", ({ vehicleId }) => {
    const taken = motorPool?.get(vehicleId);
    if (taken) crowd?.putOut(taken, player.state.position);
  });
  const outcomes = createOutcomes(runtime);
  const { arrest, resolveOutcome, checkPlayerHit } = outcomes;
  const neighbourhood = real
    ? (await import("./game/neighbourhood")).createNeighbourhood(runtime, selectMotor)
    : undefined;
  const { interiorKey, repaintGarage } = createInteriorActions(runtime, neighbourhood?.service);
  const { radarBlips } = createRadarBlips(runtime);
  const recovery = createRecovery(runtime);
  const { watchdog, flipCar } = recovery;
  // Created before the menus, so an open wheel hears Escape first.
  const characters =
    real && cast
      ? createCharacters(
          { ...runtime, cast },
          {
            selectMotor,
            menuActive: () => Boolean(menu.shell?.active),
            away: () => aerial || Boolean(photoMode?.active || viewCamera.panorama),
            onLeave() {
              weapons?.holster();
              practice?.stow();
            },
          },
        )
      : undefined;
  loadingStage(85, "Preparing lights and traffic…", "A preparar as luzes e o trânsito…");
  game.prepend(renderer.domElement);

  const display = await createDisplay(runtime, {
    preferences,
    selectedQuality,
    storedQuality,
    keys,
    parkStarterCarForFirstMission,
    setLanguage(value) {
      language = value;
    },
  });
  const { shell, onboarding, post } = display;
  menu.shell = shell;
  menu.onboarding = onboarding;
  const clearance = createDrivingView(runtime);
  const viewCamera = createGameCamera(runtime);
  const streetAudio = createStreetAudio(runtime);
  const practice = real ? (await import("./game/practice")).createPractice(runtime) : undefined;
  const weapons =
    real && rig
      ? await createWeapons({ ...runtime, rig }, () => Boolean(menu.shell?.active))
      : undefined;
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
  const syncTimeMode = configureTimeMode(real, search, clock);
  const weatherCycle = createWeatherCycle(runtime);
  const photoMode = real
    ? createPhotoMode(runtime, {
        post,
        weather: weatherCycle,
        captureFrame() {
          const state = world?.environment?.state;
          // A larger capture buffer resets temporal history; resolve one full
          // jitter cycle so the saved photo is antialiased (R12.1).
          if (post) for (let i = 0; i < 8; i++) post.render(state, false);
          else renderer.render(scene, camera);
        },
        prepareCapture: (scale) => display.preparePhotoCapture(scale),
      })
    : undefined;
  const sunController = createSunController(runtime, post?.quality ?? "medium");
  const pressed = (code: string) => Number(keys.has(code));
  let cabView = false;
  const hudContext = createHudContext(runtime, () => actorPosition());
  if (
    real &&
    inputSource &&
    (navigator.maxTouchPoints > 0 || matchMedia("(any-pointer: coarse)").matches)
  ) {
    const { createTouchControls } = await import("./ui/touch-controls");
    createTouchControls({
      host: game,
      surface: renderer.domElement,
      blocked: () => Boolean(roadMap?.keyboardOwned || inputSource.paused),
      onLook(dx, dy) {
        const mapper = inputSource.mapper;
        const scale = mapper.mapping.sensitivity * 2;
        mapper.addLook(dx * scale, dy * scale);
      },
    });
  }
  const actorPosition = () =>
    play.ride?.position ??
    (play.vehicle.state.driverId === "player"
      ? play.vehicle.state.position
      : player.state.position);
  let missingGround = 0;
  window.addEventListener("keydown", (event) => {
    const code = gameplayCode(event.code);
    // T on the open map travels to the waypoint that was just clicked.
    if (code === "KeyT" && !event.repeat && roadMap?.open && roadMap.waypoint) {
      void travelToWaypoint();
      return;
    }
    if (roadMap?.keyboardOwned || play.travelling) return;
    if (event.target instanceof Element && event.target.closest("input, select, textarea, summary"))
      return;
    if (browserShortcut(event)) {
      if (event.metaKey) keys.clear();
      return;
    }
    keys.add(code);
    if (photoMode?.active) return;
    if (
      code === "KeyO" &&
      !event.repeat &&
      photoMode &&
      !inputSource?.paused &&
      !menu.shell?.active
    ) {
      roadMap?.close();
      photoMode.enter();
      return;
    }
    if (event.repeat) return;
    if (inputSource?.paused) return;
    if (code === "KeyV") toggleCamera();
    if (interiorKey(code) || weapons?.key(code)) return;
    if (practice?.key(code, !weapons?.state.drawn && !aerial && !viewCamera.panorama)) return;
    if (code === "KeyH" && play.vehicle.state.driverId === "player") audio?.honk();
    if (code === "KeyG") play.ride?.cab?.toggle();
    if (code === "KeyH" && play.ride?.cab?.driving) play.ride.cab.bell();
    if (code === "KeyR") audio?.nextStation();
    if (code === "KeyZ") chase?.swapShoulder();
    if (code === "KeyL" && play.vehicle.state.driverId === "player") {
      play.headlampMode =
        play.headlampMode === "auto" ? "on" : play.headlampMode === "on" ? "off" : "auto";
    }
    if (code === "KeyC" && missions) {
      missions.photo();
      neighbourhood?.photo();
    }
    if (code === "KeyF" && viewCamera.panorama) {
      viewCamera.cancelPanorama();
      return;
    }
    if (
      code === "KeyF" &&
      missions &&
      !play.vehicle.state.driverId &&
      !play.ride &&
      !play.ridingBica
    ) {
      const tile = missions.collectTile(player.state.position);
      if (tile) {
        flash(tr(`Azulejo found · ${tile} · +€20`, `Azulejo encontrado · ${tile} · +€20`));
        return;
      }
    }
    if (code === "KeyF" && transit && !play.vehicle.state.driverId && !play.ridingBica) {
      if (play.ride) {
        const exit = play.ride.alight(crowd?.clear);
        if (exit) {
          // A ferry stop gives us the terrain height, which can be the
          // riverbed several metres below the passenger deck.
          const landing =
            play.ride.kind === "ferry"
              ? (groundLanding(runtime, exit.position, exit.heading, false) ?? exit)
              : exit;
          player.teleport(landing.position, landing.heading);
          if (chase) chase.yaw = landing.heading;
          play.ride = undefined;
          cabView = false;
        } else
          flash(
            tr("Wait for the next stop", "Espere pela próxima paragem") +
              (play.ride.nextStop ? `: ${play.ride.nextStop}` : ""),
          );
        return;
      }
      if (!bica?.nearby(player.state.position)) {
        const offer = transit.boardable(player.state.position);
        if (offer) {
          play.ride = offer.board();
          if (play.ride) flash(tr(`Boarded ${offer.label}`, `Embarcou · ${offer.label}`));
          return;
        }
      }
    }
    if (
      code === "KeyF" &&
      landmarks &&
      !play.vehicle.state.driverId &&
      !play.ride &&
      !play.ridingBica
    ) {
      const view = landmarks.viewpoint(player.state.position);
      if (view) {
        viewCamera.startPanorama(view);
        return;
      }
    }
    if (code === "KeyF" && bica && !play.vehicle.state.driverId) {
      if (play.ridingBica) {
        const exit = bica.alight();
        if (exit) {
          player.teleport(exit.position, exit.heading);
          if (chase) chase.yaw = exit.heading;
          play.ridingBica = false;
        }
      } else if (bica.nearby(player.state.position)) {
        play.ridingBica = bica.board();
      }
    }
    if (code === "KeyE") interactWithCar();
    if (code === "KeyQ" && (play.ride?.kind === "tram" || play.ride?.kind === "ferry"))
      cabView = !cabView;
    if (!play.vehicle.state.driverId && !play.ridingBica && !play.ride) {
      if (code === "KeyQ") walker?.punch();
      if (code === "KeyX") walker?.toggleCover();
    }
    if (code === "KeyT" && roadMap) void travelToWaypoint();
    if (code === "KeyB" && play.motor) flipCar();
  });
  window.addEventListener("keyup", (event) => keys.delete(gameplayCode(event.code)));
  window.addEventListener("blur", () => keys.clear());

  const UP = new Vector3(0, 1, 0);
  let elapsed = performance.now();
  let accumulator = 0;
  let frames = 0;
  let lastShadowRevision = -1;
  const lastShadowFocus = new Vector3();
  let lastShadowHour = -1;
  let lastShadowUpdateAt = -Infinity;
  let lastSignalTime = -1;
  let wasInteracting = false;
  const step = 1 / 60;
  physics.timestep = step;
  let lastMinutes = -1;
  let previousWalker: PlayerState | undefined;
  let latestWalker: PlayerState | undefined;

  const obstacleBuffer = createObstacleBuffer();
  if (real) traffic?.watchFrom(camera, contacts?.obstacleProbe);
  const profile = renderProfile(renderer);
  function frame(now: number) {
    if (display.preparingGraphics || holdTravelFrame(runtime)) {
      elapsed = now;
      return;
    }
    profile?.start();
    const frameMs = now - elapsed;
    const realSeconds = Math.min(frameMs / 1000, 0.1);
    const frameSeconds = photoMode?.active ? 0 : realSeconds;
    elapsed = now;
    shell?.pollGamepad();
    audio?.setHeld(Boolean(roadMap?.keyboardOwned));
    if (roadMap?.keyboardOwned) {
      keys.clear();
      inputSource?.mapper.clearHeld();
      weapons?.holster();
      return;
    }
    const input = inputSource?.read(realSeconds);
    if (inputSource?.paused) {
      display.paintPaused();
      weapons?.holster();
      const paused = tr("Paused · Esc resume", "Em pausa · Esc retomar");
      if (controls!.textContent !== paused) controls!.textContent = paused;
      return;
    }

    display.adapt(frameMs, frames, Boolean(photoMode?.active));
    accumulator += frameSeconds;
    if (photoMode?.active)
      photoMode.update(realSeconds, {
        forward: input?.forward ?? pressed("KeyW") - pressed("KeyS"),
        right: input?.right ?? pressed("KeyD") - pressed("KeyA"),
        up: pressed("KeyE") - pressed("KeyQ"),
        lookX: input?.lookX ?? 0,
        lookY: input?.lookY ?? 0,
        sprint: (input?.sprint ?? keys.has("ShiftLeft")) || keys.has("ShiftRight"),
      });
    const photoActive = Boolean(photoMode?.active);
    if (
      !photoActive &&
      input?.interact &&
      !wasInteracting &&
      !keys.has("KeyE") &&
      !interiorKey("KeyF")
    )
      interactWithCar();
    wasInteracting = input?.interact ?? false;
    if (play.motor?.disposed && starter) selectMotor(starter);
    neighbourhood?.update();
    const driving = play.vehicle.state.driverId === "player";
    if (play.ride) play.ride = transit?.ride();
    play.ride?.cab?.throttle(
      photoActive ? 0 : (input?.forward ?? pressed("KeyW") - pressed("KeyS")),
    );
    const indoors = interiors?.inside;
    const walking = !driving && !play.ridingBica && !play.ride && !indoors && !visit?.state.busy;
    const transitTraffic = transit?.streetVehicles() ?? [];
    if (!play.qaFrozen && accumulator >= step)
      obstacleBuffer.prepare(
        [...transitTraffic, ...(transit?.funicularVehicles() ?? []), ...(bica?.obstacles ?? [])],
        crowd?.crossers(),
      );
    if (real && motorPool && motors) spawnRanks(actorPosition());
    const vehicleFocus = actorPosition();
    for (const { handle } of owned.values()) {
      const at = handle.state.position;
      handle.setActive(
        !characters?.changing &&
          ((handle === play.motor && driving) ||
            (Math.hypot(at.x - vehicleFocus.x, at.z - vehicleFocus.z) < 280 &&
              terrain.getHeightAt(at.x, at.z) !== undefined)),
      );
    }
    let steer = photoActive ? 0 : (input?.right ?? pressed("KeyD") - pressed("KeyA"));
    let forward = photoActive ? 0 : (input?.forward ?? pressed("KeyW") - pressed("KeyS"));
    let braking = photoActive || keys.has("Space") || Boolean(input?.jump);
    const handbrake = play.motor
      ? Boolean(input?.sprint || keys.has("ShiftLeft") || keys.has("ShiftRight"))
      : braking;
    if (play.autopilot && driving) {
      const command = autopilotCommand(play.autopilot, play.vehicle.state);
      steer = command.steer;
      forward = command.throttle;
      braking = command.brake;
    }
    play.vehicle.setInputs({
      throttle: driving && !indoors ? forward : 0,
      steering: steer,
      // Automatic hold: a stopped car with no pedal input stays put on Lisbon's hills.
      brake:
        play.motor &&
        (!driving ||
          braking ||
          indoors ||
          (forward === 0 && Math.abs(play.vehicle.state.speedMps) < 0.8))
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
      sprint: sprintLatch.update(
        input?.sprint ?? (keys.has("ShiftLeft") || keys.has("ShiftRight")),
        accessibility.toggleSprint,
        walking && (forward !== 0 || steer !== 0),
      ),
      jump: walking && Boolean(input?.jump),
      interact: false,
    };
    player.setInputs(movement);
    if (!photoActive && chase && input && walking && (input.lookX || input.lookY))
      chase.look(input.lookX, input.lookY);
    while (!play.qaFrozen && accumulator >= step) {
      play.vehicle.step(step);
      for (const { handle } of owned.values()) if (handle !== play.motor) handle.step(step);
      if (walking) {
        previousWalker = player.state;
        player.step(step);
        if (!photoActive) practice?.step();
        latestWalker = player.state;
      } else {
        previousWalker = latestWalker = undefined;
      }
      const obstacles = obstacleBuffer.step(runtime, driving, walking, actorPosition());
      traffic?.step(
        step,
        driving
          ? play.vehicle.state.position
          : bica && play.ridingBica
            ? bica.state.position
            : play.ride
              ? play.ride.position
              : player.state.position,
        play.motor,
        obstacles,
      );
      if (play.motor) physics.step();
      if (walking) checkPlayerHit();
      if (driving && play.motor && police) {
        const hit = officers?.checkVehicleHit(play.motor) ?? crowd?.checkVehicleHit(play.motor);
        if (hit) events.emit("pedestrian:vehicle-hit", hit);
        const ram = traffic?.takeRam();
        if (ram) police.report(ram.kind, ram.position);
      }
      if (!photoActive) clock.tick(step);
      weatherCycle.update();
      accumulator -= step;
    }
    if (play.qaFrozen) accumulator = 0;

    if (!play.qaFrozen && !photoActive) visit?.update(frameSeconds, player.state.position);
    const visiting = Boolean(visit?.state.active);
    if (!visiting) watchdog(frameSeconds, driving);
    hudContext.district(frameSeconds);
    const actor = play.ride
      ? play.ride
      : play.ridingBica && bica
        ? bica.state
        : driving
          ? play.vehicle.state
          : player.state;
    const p = actor.position;
    profile?.mark("simulation");
    // The QA camera override streams around its eye instead of the actor.
    const focus = play.cameraOverride
      ? { x: play.cameraOverride.eye[0], y: 0, z: play.cameraOverride.eye[2] }
      : p;
    if (traffic && clock.state.elapsedSeconds - lastSignalTime > 0.23) {
      world?.updateSignals(traffic.signalFace, focus);
      lastSignalTime = clock.state.elapsedSeconds;
    }
    landmarks?.update(play.travelling ? play.lastStreamFocus : focus, frameSeconds);
    // Miradouro lamps and the floodlit Santa Justa iron follow the street lamps.
    // Same ramp as the street lamps below (floodlightLevel in the landmark kit).
    landmarks?.setNight(
      Math.min(1, Math.max(0, (0.5 - (world?.environment?.state.daylight ?? 1)) / 0.3)),
    );
    const currentMission = missions?.snapshot;
    const delivering =
      currentMission?.missionId === "dispatch-at-dawn" &&
      currentMission.objective?.id === "printshop";
    roadMap?.update(
      p,
      actor.heading,
      driving ? play.vehicle.state.speedMps : 0,
      clock.state.timeOfDay,
      delivering,
      currentMission?.objective?.label ?? null,
    );

    streetAudio.sample(now, p, transitTraffic);
    // While a teleport awaits its destination tiles, re-streaming the old spot
    // would unload them again; travel owns the streamer until it lands.
    if (
      !play.travelling &&
      Math.hypot(focus.x - play.lastStreamFocus.x, focus.z - play.lastStreamFocus.z) >= 5
    ) {
      play.lastStreamFocus = focus;
      void streamer.update(focus);
    }
    // Self-heal: if the ground under the actor is missing, ask for it again.
    if (
      !play.travelling &&
      !play.cameraOverride &&
      streamed &&
      terrain.getHeightAt(p.x, p.z) === undefined
    ) {
      missingGround += frameSeconds;
      if (missingGround > 1) {
        missingGround = 0;
        play.lastStreamFocus = p;
        void streamer.update(p);
      }
    } else missingGround = 0;
    profile?.mark("streaming");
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
      animator.update(
        frameSeconds,
        walkers.animationSnapshotFromMotion(walker.motion, rig.stature, weapons?.backward),
      );
      walkers.applyPlayerPose(rig, animator.state);
      if (indoors && indoors.place.kind !== "garage") {
        const { position, heading: facing } = indoors.set.stand;
        rig.group.visible = true;
        rig.group.position.copy(position);
        rig.group.rotation.y = facing;
      }
      weapons?.update(
        frameSeconds,
        walking && !visiting && !photoActive && !aerial && !viewCamera.panorama && !play.travelling,
      );
      characters?.update(frameSeconds);
      practice?.draw(
        walking &&
          !visiting &&
          !play.travelling &&
          !aerial &&
          !viewCamera.panorama &&
          !weapons?.state.drawn,
      );
    }
    const v = play.vehicle.state;
    car.position.set(v.position.x, groundHeight(v.position), v.position.z);
    car.rotation.y = v.heading;
    const motorPose = play.motor?.pose;
    if (contactShadows && walker) {
      contactShadows.walker(
        visibleWalker.position,
        walker.motion.slopeNormal,
        visibleWalker.heading,
        walking && walker.motion.grounded && !(startOnTitle && frames === 0),
      );
      if (play.motor && motorPose) {
        const { x: halfWidth, z: halfLength } = play.motor.spec.halfExtents;
        contactShadows.vehicle(motorPose, v.heading, halfWidth * 2, halfLength * 2);
      } else contactShadows.hideCar();
    }
    audio?.setPursuit(missions?.wanted);
    if (audio?.enabled) {
      const speed = Math.abs(v.speedMps);
      const grounded = motorPose?.wheels.some((wheel) => wheel.contact) ?? false;
      const sideSpeed = motorPose
        ? Math.abs(v.velocity.x * motorPose.right.x + v.velocity.z * motorPose.right.z)
        : 0;
      const tyreSlip =
        driving && grounded
          ? Math.min(
              1,
              sideSpeed / 4 +
                (handbrake ? speed / 10 : braking ? speed / 50 : 0) +
                (play.motor?.flats.some(Boolean) ? Math.min(0.35, speed / 30) : 0),
            )
          : 0;
      let stoneWheels = 0;
      if (driving && grounded && motorPose && speed > 0.3) {
        for (const wheel of motorPose.wheels) {
          if (!wheel.contact || !wheel.contactPoint) continue;
          if (
            wheel.contactColliderHandle !== undefined &&
            contacts?.isDeck(wheel.contactColliderHandle)
          )
            continue;
          if (world?.footSurface(wheel.contactPoint) === "calcada") stoneWheels++;
        }
      }
      const foot = walking ? walker?.motion : undefined;
      audio.update(
        frameSeconds,
        p,
        actor.heading,
        driving ? pedalLoad(forward, v.speedMps) : null,
        {
          tyreSlip,
          stoneContact: stoneWheels / (motorPose?.wheels.length || 1),
          shore: streetAudio.shore,
          crowdDensity: indoors ? 0 : crowd?.streetDemand(p),
          buskerDistance: indoors || visiting ? undefined : crowd?.buskers.nearest(p)?.distance,
          siren: streetAudio.siren,
          tram: streetAudio.tram,
          ride: streetAudio.ride,
          district: indoors || visiting ? "interior" : streetAudio.district,
          walk: foot && {
            speedMps: foot.speed,
            gait: animator?.state,
            grounded: foot.grounded && foot.action !== "knockdown",
            surface:
              visit?.state.state === "inside"
                ? "interior"
                : foot.grounded && foot.speed >= 0.7
                  ? (world?.footSurface(p) ?? "soft")
                  : "soft",
          },
        },
      );
    }
    if (play.motor && motorPose && motors && play.motorVisual) {
      motors.syncVehicleVisual(play.motorVisual, motorPose);
      play.motorVisual.setDriverVisible?.(driving);
      play.motorVisual.updateDamage(play.motor, frameSeconds);
      const bay = indoors?.set.car;
      if (bay) {
        const lift = motorPose.position.y - groundHeight(motorPose.position);
        play.motorVisual.group.position.set(bay.position.x, bay.position.y + lift, bay.position.z);
        play.motorVisual.group.quaternion.setFromAxisAngle(UP, bay.heading);
      }
    }
    onboarding?.update({
      position: p,
      starter: starter?.state.position,
      viewHeading: chase?.yaw ?? actor.heading,
      driving,
      speed: Math.abs(v.speedMps),
      braking: braking || handbrake,
      missionActive:
        currentMission?.missionId === "dispatch-at-dawn" &&
        currentMission.mission.status === "active",
      objectiveId: currentMission?.objective?.id,
      hide: Boolean(roadMap?.open),
      deltaSeconds: frameSeconds,
    });
    const pickup =
      onboarding?.lesson === "enter" && !driving && delivering
        ? starter?.state.position
        : undefined;
    const daylightNow = world?.environment?.state.daylight ?? 1;
    interiors?.step(frameSeconds, daylightNow, visit?.state.fade);
    const lamps = Math.min(1, Math.max(weatherCycle.visibilityLights(), (0.5 - daylightNow) / 0.3));
    motors?.setVehicleEnvironment(scene.environment);
    const night = world?.environment?.state.night ?? 0;
    motors?.setVehicleReflections(1 + 1.4 * night ** 4, world?.environment?.state.wetness);
    const headlamps =
      play.headlampMode === "on" ? 1 : play.headlampMode === "off" || !driving ? 0 : lamps;
    const lighting = world?.lighting;
    const beam = indoors ? 0 : headlamps * (play.motorVisual?.beamStrength ?? 1);
    if (play.motor)
      lighting?.headlights(
        play.motor.pose.position,
        play.motor.state.heading,
        play.motor.spec.halfExtents.z,
        beam,
      );
    play.motorVisual?.setLights(
      headlamps,
      driving && (braking || handbrake),
      indoors ? 0 : lighting?.sample(p),
    );
    for (const { handle, visual } of owned.values()) {
      if (handle === play.motor || !motors) continue;
      motors.syncVehicleVisual(visual, handle.pose);
      visual.updateDamage(handle, frameSeconds);
      visual.setLights(0, false, lighting?.sample(handle.pose.position));
    }
    if (headlampBeam) headlampBeam.intensity = 9 * beam;
    const roadTraffic = traffic?.draw(lamps, frameSeconds, focus, play.motor);
    weatherCycle.wipers(driving && !indoors);
    const serviceSeconds = play.qaFrozen ? 0 : frameSeconds;
    const passengerSeconds = play.qaFrozen || photoActive ? 0 : frameMs / 1000;
    if (transit) {
      const { firm, soft } = streetBodies(
        walking ? player.state.position : driving ? play.motor : undefined,
        [...(play.motor ? [play.motor] : []), ...Array.from(owned.values(), (car) => car.handle)],
        roadTraffic?.boxes ?? [],
        crowd?.people() ?? [],
      );
      transit.update(
        play.ride && !play.ride.cab?.driving ? passengerSeconds : serviceSeconds,
        p,
        firm,
        lamps,
        soft,
        clock.state.elapsedSeconds,
      );
      if (play.ride) play.ride = transit.ride();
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
        hidden: play.ride?.kind === "tram" || Boolean(indoors) || visiting,
      },
      () => {
        const limit = nearestRoad(streamer.loaded.values(), p, { maxDistance: 12 })?.edge.speedKph;
        return limit && limit > 0 ? limit / 3.6 : undefined;
      },
    );
    play.observedNow = Boolean(observed);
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
    if (missions && !visiting) {
      missions.step(
        frameSeconds,
        {
          position: p,
          heading: actor.heading,
          mode: driving
            ? play.motor?.type === "taxi" || play.motor?.type === "tuktuk"
              ? play.motor.type
              : "drive"
            : play.ride?.kind === "tram" || play.ride?.kind === "ferry"
              ? play.ride.kind
              : play.ride || play.ridingBica
                ? "transit"
                : "walk",
          destination: play.ride?.destination,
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
        pickup,
      );
      districtHeat?.step(frameSeconds);
      if (garageService) repaintGarage(frameSeconds, p, driving, Math.abs(v.speedMps), !!observed);
    }
    let detaining = 0;
    let arrestNear = Infinity;
    if (
      police &&
      missions &&
      !play.ride &&
      !play.ridingBica &&
      !outcomes.pending &&
      !indoors &&
      !visiting
    ) {
      const { distanceM: nearestPoliceM, speedMps: policeSpeedMps } = nearestPatrol(
        traffic?.snapshots ?? [],
        p,
      );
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
        integrity: v.integrity,
        speedMps: v.speedMps,
        driving,
        route: roadMap?.route ?? [],
        missionPosition: pickup ?? progress?.objective?.position,
        blips: radarBlips(driving, state.level),
        notice: now < noticeUntil ? notice : undefined,
      });
    }
    bica?.step(play.ridingBica ? passengerSeconds : serviceSeconds, p, lamps);
    const bicaState = bica?.state;
    crowd?.update(
      play.qaFrozen ? 0 : frameSeconds,
      p,
      Math.abs(v.speedMps) > 2
        ? [v.position, ...(roadTraffic?.hazards ?? [])]
        : (roadTraffic?.hazards ?? []),
      traffic?.crossingOpen,
      transit?.streetVehicles(false),
      transit?.tramPlatforms,
      [
        ...(play.motor
          ? [
              {
                position: v.position,
                heading: v.heading,
                speed: Math.abs(v.speedMps),
                halfLength: play.motor.spec.halfExtents.z,
                halfWidth: play.motor.spec.halfExtents.x,
              },
            ]
          : []),
        ...(roadTraffic?.boxes ?? []),
        ...[
          ...(transit?.streetVehicles() ?? []),
          ...(transit?.funicularVehicles() ?? []),
          ...(bica?.obstacles ?? []),
        ].map((car) => ({
          ...car,
          onRails: true,
          heading: car.heading ?? 0,
          speed: Math.hypot(car.velocity.x, car.velocity.z),
        })),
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
          "WASD walk · Shift sprint · Space jump · Q punch · X cover · 1 pistol · 2 carbine · Tab switch character",
          "WASD andar · Shift correr · Espaço saltar · Q soco · X abrigo · 1 pistola · 2 carabina · Tab trocar de personagem",
        )
      : tr("WASD walk · Shift run · E enter car", "WASD andar · Shift correr · E entrar no carro");
    if (driving)
      controlText = tr(
        "WASD drive · Space brake · Shift handbrake · L lights · E exit",
        "WASD conduzir · Espaço travar · Shift travão de mão · L luzes · E sair",
      );
    const nearby = !driving && walking && motorPool ? nearestEnterable(p) : undefined;
    if (nearby)
      controlText = localize(language, "enterNearbyVehicle", {
        vehicle: language === "pt-PT" ? VEHICLES_PT[nearby.spec.type] : nearby.spec.label,
      });
    if (roadMap && !nearby && !play.ridingBica && !play.ride)
      controlText += tr(" · M map · T travel", " · M mapa · T viajar");
    const defaultHints = controlText;
    const offer = walking && transit && !bica?.nearby(p) ? transit.boardable(p) : undefined;
    const waiting =
      walking && !offer && !play.ride && !play.ridingBica ? transit?.ferryAt(p) : undefined;
    if (play.ride)
      controlText = play.ride.canAlight
        ? tr(
            `${play.ride.label} · F get off${play.ride.nextStop ? ` at ${play.ride.nextStop}` : ""}`,
            `${play.ride.label} · F sair${play.ride.nextStop ? ` em ${play.ride.nextStop}` : ""}`,
          )
        : `${play.ride.label} · ${play.ride.roundTrip ? tr("Returns to", "Regresso a") : tr("Next stop", "Próxima paragem")} · ${play.ride.nextStop ?? tr("terminus", "terminal")}`;
    else if (offer?.roundTrip)
      controlText = tr(
        `F board · ${offer.label} · Round trip only`,
        `F embarcar · ${offer.label} · Apenas ida e volta`,
      );
    else if (offer)
      controlText = tr(
        `F board ${offer.label} · WASD walk`,
        `F embarcar · ${offer.label} · WASD andar`,
      );
    else if (waiting)
      controlText = tr(`${waiting} · Waiting for the ferry`, `${waiting} · À espera do barco`);
    else if (viewCamera.panorama)
      controlText = `${viewCamera.panorama.name} · ${tr("F or move to look away", "F ou mova-se para sair")}`;
    else if (walking && landmarks?.viewpoint(p))
      controlText = `${tr("F take in the view", "F apreciar a vista")} · ${landmarks.viewpoint(p)!.name}`;
    else if (play.ridingBica)
      controlText = bicaState?.doorOpen
        ? tr("F get off Bica", "F sair da Bica")
        : tr("Bica · Get off at the next stop", "Bica · Saia na próxima paragem");
    else if (walking && bica?.nearby(p) && bicaState?.doorOpen)
      controlText = tr("F board Bica · WASD walk", "F entrar na Bica · WASD andar");
    if (play.ride?.kind === "tram")
      controlText += cabView
        ? tr(" · Q exterior view", " · Q vista exterior")
        : tr(" · Q cab view", " · Q vista da cabina");
    if (play.ride?.cab)
      controlText += play.ride.cab.driving
        ? tr(
            " · W power · S brake · H bell · G hand back",
            " · W acelerar · S travar · H campainha · G devolver",
          )
        : tr(" · G drive", " · G conduzir");
    if (play.ride?.kind === "ferry")
      controlText += cabView
        ? tr(" · Q exterior view", " · Q vista exterior")
        : tr(" · Q bow view", " · Q vista da proa");
    if (walking && missions?.nearbyTile(p))
      controlText = tr("F collect azulejo", "F recolher azulejo");
    if (walking && walker?.motion.action === "cover")
      controlText = tr(
        "In cover · Move along the wall · X leave cover",
        "Em abrigo · Mova-se junto ao muro · X sair",
      );
    if (walking && walker?.motion.action === "knockdown")
      controlText = tr("Getting back up…", "A levantar-se…");
    const door = walking && !play.ride ? interiors?.nearby(p) : undefined;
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
    const visitPrompt = walking && visit?.state.nearby(p);
    if (visitPrompt) {
      const name = landmarks?.interiorAnchors().find((a) => a.id === visitPrompt.id)?.name;
      switch (visitPrompt.action) {
        case "enter":
          controlText = tr(`F enter ${name}`, `F entrar · ${name}`);
          break;
        case "exit":
          controlText = tr("F return to the street", "F voltar à rua");
          break;
        case "ride-up":
          controlText = tr("F ride Santa Justa up", "F subir no Elevador de Santa Justa");
          break;
        case "ride-down":
          controlText = tr("F ride back down", "F descer no elevador");
          break;
      }
    } else if (visit?.moving) {
      controlText =
        visit.state.state === "lift-riding"
          ? tr("Santa Justa · Going up", "Santa Justa · A subir")
          : tr("Santa Justa · Going down", "Santa Justa · A descer");
    } else if (visiting)
      controlText = tr(
        "WASD walk · Return to the door to leave",
        "WASD andar · Volte à porta para sair",
      );
    const urgentControl =
      now < noticeUntil || detaining > 0.12 || Boolean(door) || Boolean(indoors);
    controls!.hidden = !hudContext.showHints(
      frameSeconds,
      driving,
      urgentControl || Boolean(nearby) || defaultHints !== controlText,
    );
    if (practice?.active)
      controlText = tr("Q kick · X recall · G put away", "Q chutar · X recolher · G guardar");
    if (
      game!.dataset.gamepad &&
      controlText === defaultHints &&
      !nearby &&
      walking &&
      !visiting &&
      !weapons?.state.drawn
    ) {
      controlText = tr(
        `Left stick walk · ${padName("Space")} jump · ${weaponPadName("Digit1")} pistol · ${weaponPadName("Digit2")} carbine`,
        `Manípulo esquerdo andar · ${padName("Space")} saltar · ${weaponPadName("Digit1")} pistola · ${weaponPadName("Digit2")} carabina`,
      );
    } else controlText = controlHints(controlText, language === "pt-PT");
    if (now < noticeUntil && !play.ridingBica && !pursuitHud) controlText = notice;
    if (detaining > 0.12)
      controlText = driving
        ? tr("Police are boxing you in · Drive away!", "A polícia está a cercá-lo · Fuja!")
        : tr("Police are detaining you · Run!", "A polícia está a detê-lo · Fuja!");
    if (controls!.textContent !== controlText) controls!.textContent = controlText;

    if (viewCamera.panorama && (forward !== 0 || (steer !== 0 && !walking) || driving))
      viewCamera.cancelPanorama();
    const cameraActor = play.ride ?? (play.ridingBica ? bicaState : undefined) ?? actor;
    const cameraShortened = viewCamera.update({
      p: cameraActor.position,
      heading: cameraActor.heading,
      speedMps: v.speedMps,
      driving,
      walking,
      lookBack: driving && keys.has("KeyX"),
      yawStep: driving ? (input?.lookX ?? 0) : 0,
      pitchStep: driving ? (input?.lookY ?? 0) : 0,
      aerial,
      cabView,
      visibleWalker,
      indoors,
      frameSeconds,
      frames,
    });
    if (!indoors && !visiting && !aerial && !play.cameraOverride) missions?.frameStory(camera);
    const minutes = Math.floor(clock.state.timeOfDay * 60);
    if (minutes !== lastMinutes) {
      syncTimeMode();
      lastMinutes = minutes;
      time!.textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }
    const environment = world?.environment?.update(clock.state, camera);
    sunController.update(post?.quality ?? "medium");
    const details = world?.details?.update(environment?.daylight ?? 1);
    const windowGlow = world?.updateBuildingLight(
      environment?.daylight ?? 1,
      environment?.sunDirection,
    );
    const shadowRevision = (world?.shadowRevision ?? 0) + (landmarks?.revision ?? 0);
    if (
      renderer.shadowMap.enabled &&
      !sunController.active &&
      world &&
      now - lastShadowUpdateAt > 32 &&
      (shadowRevision !== lastShadowRevision ||
        camera.position.distanceToSquared(lastShadowFocus) > 0.5 ** 2 ||
        Math.abs(clock.state.timeOfDay - lastShadowHour) > 0.015)
    ) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowRevision = shadowRevision;
      lastShadowUpdateAt = now;
      lastShadowFocus.copy(camera.position);
      lastShadowHour = clock.state.timeOfDay;
    }
    world?.updateDistantVisibility(camera);
    const crowdMetrics = crowd?.render(p, play.qaFrozen ? 0 : frameSeconds, camera);
    try {
      profile?.mark("animation");
      if (driving && !aerial && !indoors) clearance.prepare();
      post?.setDriving(driving && !aerial && !indoors && !photoMode?.active);
      if (post) post.render(environment);
      else renderer.render(scene, camera);
    } finally {
      clearance.restore();
    }
    play.qaAfterRender?.(frameSeconds);
    profile?.mark("submit");
    game!.dataset.frame = String(++frames);
    game!.dataset.mode = play.ridingBica || play.ride ? "transit" : driving ? "vehicle" : "on-foot";
    game!.dataset.position = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
    game!.dataset.chunks = String(streamer.loaded.size);
    if (world) {
      game!.dataset.chunkDecode = world.workerDecoding ? "worker" : "main";
      game!.dataset.occludedBuildings = String(world.occludedBuildings);
    }
    if (world) game!.dataset.buildings = String(world.buildingCount);
    if (post) game!.dataset.graphics = post.quality;
    if (post && search.has("qa")) game!.dataset.renderScale = display.renderScale.toFixed(2);
    if (world && real) game!.dataset.pitchedRoofs = String(world.pitchedRoofCount);
    if (world && real) game!.dataset.roadSignals = String(world.signalCount);
    if (walker) {
      game!.dataset.grounded = String(walker.state.grounded);
      game!.dataset.playerY = walker.state.position.y.toFixed(2);
      game!.dataset.playerAction =
        walker.motion.action ?? (walker.motion.climbing ? "climb" : "move");
    }
    if (play.motor) {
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
    if (visit && game!.dataset.visit !== visit.state.state) game!.dataset.visit = visit.state.state;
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
    profile?.mark("telemetry");
  }

  // Warm shared streaming materials and shadow programs under the loading shell.
  if (real && !runtime.software) {
    loadingStage(94, "Compiling shaders…", "A compilar shaders…");
    await display.warmScene(sunController.update);
  }
  await display.firstBenchmark(sunController.update);
  if (real && search.has("qa")) recordWarmPrograms(renderer);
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
    installQA(runtime, {
      recovery,
      actorPosition,
      selectMotor,
      restoreMissionCheckpoint,
      photoMode,
      weather: weatherCycle,
      weapons,
      characters,
    });
    for (const source of world.sources) {
      const link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.attribution;
      creditSources.append(link);
    }
    credits.hidden = false;
  }
  game.dataset.state = "ready";
  renderer.setAnimationLoop(display.schedule(frame));
}

void boot().catch((error: unknown) => {
  showBootError(document.documentElement.lang === "pt-PT" ? "pt-PT" : "en");
  console.error(error);
});
