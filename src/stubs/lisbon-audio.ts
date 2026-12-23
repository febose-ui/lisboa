import {
  createAudioSystem,
  FootstepPlanner,
  resolveFootstepSurface,
  type RideHumKind,
} from "../audio";
import type { EventBus, GameClock, MissionState, Vec3, WorldChunk } from "../contracts";

export interface AudioFrameState {
  readonly walking?: boolean;
  readonly grounded?: boolean;
  readonly gait?: { readonly phase: number; readonly clip: string; readonly speed: number } | null;
  readonly interior?: string;
  /** Loaded world chunks, for road and grass detection under the player. */
  readonly roads?: Iterable<WorldChunk>;
  readonly surfaces?: { at(x: number, z: number): "asphalt" | "stone" } | null;
  readonly ride?: {
    readonly label: string;
    readonly canAlight: boolean;
    readonly speedMps: number;
  } | null;
  readonly bica?: {
    readonly doorOpen?: boolean;
    readonly position?: Vec3;
    readonly speedMps?: number;
  } | null;
  readonly ridingBica?: boolean;
  readonly notice?: string;
  readonly noticeUntil?: number;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function rideHumKind(label: string): RideHumKind {
  if (/ferry|barco/i.test(label)) return "ferry";
  if (/gl[oó]ria|ascensor|funicular|bica/i.test(label)) return "funicular";
  return "tram";
}

export function createLisbonAudio(events: EventBus, clock: GameClock, game: HTMLElement) {
  const soundButton = document.querySelector<HTMLButtonElement>("#sound-toggle");
  const radioButton = document.querySelector<HTMLButtonElement>("#radio-toggle");
  const program = document.querySelector<HTMLOutputElement>("#radio-program");
  const controlsElement = document.querySelector<HTMLElement>("#controls");
  if (!soundButton || !radioButton || !program) return;

  const audio = createAudioSystem({
    events,
    clock,
    autoUnlock: false,
    radioVolume: 0,
    masterVolume: 0.68,
  });
  const stationButton = document.createElement("button");
  stationButton.id = "radio-station";
  stationButton.type = "button";
  stationButton.hidden = true;
  stationButton.textContent = "Next station";
  radioButton.after(stationButton);

  let enabled = false;
  let radioOn = false;
  let menuPaused = false;
  let heldByVisibility = typeof document !== "undefined" && document.hidden;
  let heldByWheel = game.dataset.wheel === "open";
  let heldByTravel = controlsElement?.dataset.hint === "Travelling…";
  let heldByMap = false;
  const isHeld = (): boolean => heldByVisibility || heldByWheel || heldByTravel || heldByMap;
  const isPausedNow = (): boolean => menuPaused || isHeld();

  document.querySelector<HTMLElement>("#sound-controls")?.removeAttribute("hidden");
  soundButton.hidden = false;
  radioButton.hidden = false;
  radioButton.disabled = true;
  stationButton.disabled = true;
  game.dataset.audio = "idle";
  audio.lifecycle.onChange((state) => {
    game.dataset.audio = state;
  });
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) void audio.dispose();
  });

  const syncPause = (): void => {
    if (!enabled) return;
    if (isPausedNow()) void audio.pause();
    else void audio.resume();
  };

  document.addEventListener("visibilitychange", () => {
    heldByVisibility = document.hidden;
    syncPause();
  });

  if (typeof MutationObserver !== "undefined") {
    const gameObserver = new MutationObserver(() => {
      const wheelOpen = game.dataset.wheel === "open";
      if (wheelOpen !== heldByWheel) {
        heldByWheel = wheelOpen;
        syncPause();
      }
      handleInterior();
      handleWeapon();
      handleNotice(game.dataset.notice, Number(game.dataset.noticeUntil));
    });
    gameObserver.observe(game, {
      attributes: true,
      attributeFilter: [
        "data-wheel",
        "data-interior",
        "data-interior-id",
        "data-weapon-state",
        "data-weapon-reloads",
        "data-ammo",
      ],
    });
  }
  if (controlsElement) {
    const controlsObserver = new MutationObserver(() => {
      const travelling = controlsElement.dataset.hint === "Travelling…";
      if (travelling !== heldByTravel) {
        heldByTravel = travelling;
        syncPause();
      }
    });
    controlsObserver.observe(controlsElement, { attributes: true, attributeFilter: ["data-hint"] });
  }

  // The full map (M) freezes the game loop without calling onPauseChange; the
  // map root exposes data-map="open" while it is up.
  let mapRoot: HTMLElement | null = null;
  const mapObserver =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(() => {
          const open = mapRoot?.dataset.map === "open";
          if (open !== heldByMap) {
            heldByMap = open;
            syncPause();
          }
        });
  const bindMapRoot = (): void => {
    if (!mapObserver) return;
    const root = document.querySelector<HTMLElement>(".lisboa-live-map");
    if (!root || root === mapRoot) return;
    mapRoot = root;
    mapObserver.observe(root, { attributes: true, attributeFilter: ["data-map"] });
    const open = root.dataset.map === "open";
    if (open !== heldByMap) {
      heldByMap = open;
      syncPause();
    }
  };
  if (typeof MutationObserver !== "undefined") {
    const bodyObserver = new MutationObserver(() => bindMapRoot());
    bodyObserver.observe(document.body, { childList: true });
  }
  document.querySelector<HTMLButtonElement>("#road-map")?.addEventListener("click", bindMapRoot);
  window.addEventListener("keydown", (event) => {
    if (event.code === "KeyM") bindMapRoot();
  });

  const stationLabel = (): string => {
    const station = audio.radio?.currentStation ?? audio.radio?.stations[0];
    return station ? `${station.name} ${station.frequencyMhz.toFixed(1)}` : "Rádio";
  };

  const renderProgram = (force = false): void => {
    if (!radioOn) return;
    const detail = audio.nowPlaying?.title;
    const station = stationLabel();
    const text = detail ? `${station} · ${detail}` : station;
    if (force || program.textContent !== text) program.textContent = text;
  };

  const setRadioOn = (value: boolean): void => {
    radioOn = value;
    audio.setRadioVolume(radioOn ? 0.68 : 0);
    radioButton.setAttribute("aria-pressed", String(radioOn));
    radioButton.textContent = radioOn ? "Radio on" : "Radio off";
    program.hidden = !(enabled && radioOn);
    if (radioOn) renderProgram(true);
    else program.textContent = "";
  };

  soundButton.addEventListener("click", async () => {
    soundButton.disabled = true;
    if (enabled) {
      enabled = false;
      audio.setMasterVolume(0);
      await audio.pause();
    } else {
      enabled = await audio.unlock();
      if (enabled) audio.setMasterVolume(0.68);
      if (enabled && isPausedNow()) await audio.pause();
    }
    soundButton.disabled = false;
    radioButton.disabled = !enabled;
    stationButton.disabled = !enabled;
    stationButton.hidden = !enabled;
    soundButton.textContent = enabled ? "Mute sound" : "Enable sound";
    soundButton.setAttribute("aria-pressed", String(enabled));
    program.hidden = !(enabled && radioOn);
    if (enabled && radioOn) renderProgram(true);
  });
  radioButton.addEventListener("click", () => {
    setRadioOn(!radioOn);
  });
  stationButton.addEventListener("click", () => {
    if (!enabled) return;
    if (!radioOn) setRadioOn(true);
    audio.nextRadioStation();
    renderProgram(true);
  });

  // ------------------------------------------------------------------ cues ---
  let cueCount = 0;
  const markCue = (name: string): void => {
    cueCount += 1;
    game.dataset.audioCue = name;
    game.dataset.audioCues = String(cueCount);
  };
  let suppressMissionCues = false;
  let missionStatus: MissionState["status"] = "inactive";
  let missionId = "";
  let objectiveIndex = -1;

  events.on("mission:change", (state: MissionState) => {
    const previousStatus = missionStatus;
    const previousId = missionId;
    const previousObjective = objectiveIndex;
    missionStatus = state.status;
    missionId = state.status === "inactive" ? "" : state.missionId;
    objectiveIndex = state.status === "active" ? state.objectiveIndex : -1;
    if (suppressMissionCues) return;
    if (state.status === "active") {
      if (previousStatus !== "active" || previousId !== state.missionId) {
        playCue("mission-start");
      } else if (previousObjective !== state.objectiveIndex) {
        playCue("objective");
      }
    } else if (state.status === "completed" && previousStatus === "active") {
      playCue("mission-complete");
    } else if (state.status === "failed" && previousStatus === "active") {
      playCue("mission-failed");
    }
  });

  events.on("vehicle:enter", ({ actorId }) => {
    if (actorId === "player") playCue("door");
  });
  events.on("vehicle:exit", ({ actorId }) => {
    if (actorId === "player") playCue("door");
  });

  let lastInterior = game.dataset.interior ?? "outside";
  let liftAtTop = false;
  let lastWeaponState = game.dataset.weaponState ?? "";
  let lastReloads = Number(game.dataset.weaponReloads ?? "0");
  let lastNoticeUntil = 0;

  const playCue = (name: Parameters<typeof audio.cue>[0], gain = 1): void => {
    if (!enabled || isPausedNow()) return;
    audio.cue(name, { gain });
    markCue(name);
  };

  function handleInterior(): void {
    const next = game.dataset.interior ?? "outside";
    const previous = lastInterior;
    lastInterior = next;
    if (next === previous) return;
    if (next === "entering" || next === "exiting") playCue("door");
    else if (next === "lift-riding" || next === "lift-returning") {
      liftAtTop = false;
      playCue("lift-doors");
      applyHum("lift", 1);
    } else if (next === "lift-top") {
      if (!liftAtTop) {
        liftAtTop = true;
        playCue("lift-ding");
      }
      if (humKind === "lift") applyHum(null, 0);
    } else if (next === "outside") {
      if (previous === "lift-riding" || previous === "lift-returning" || previous === "lift-top") {
        liftAtTop = false;
        playCue("lift-ding", 0.8);
        if (humKind === "lift") applyHum(null, 0);
      } else if (previous === "inside" || previous === "entering") playCue("door");
      liftAtTop = false;
    } else if (next === "inside") {
      if (previous === "entering") playCue("door", 0.7);
      if (humKind === "lift") applyHum(null, 0);
      liftAtTop = false;
    }
  }

  function handleWeapon(): void {
    const state = game.dataset.weaponState ?? "";
    const reloads = Number(game.dataset.weaponReloads ?? "0");
    if (state === "reloading" && lastWeaponState !== "reloading") playCue("reload");
    if (reloads > lastReloads) playCue("ui-confirm", 0.65);
    lastWeaponState = state;
    lastReloads = reloads;
  }

  function handleNotice(notice?: string, noticeUntil?: number): void {
    if (!notice || !noticeUntil || noticeUntil === lastNoticeUntil) return;
    lastNoticeUntil = noticeUntil;
    if (notice.startsWith("Busted")) playCue("busted");
    else if (notice.startsWith("Arrived at the waypoint")) playCue("ui-confirm", 0.7);
  }

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("#mission-load")) {
        suppressMissionCues = true;
        setTimeout(() => {
          suppressMissionCues = false;
        }, 250);
      }
    },
    true,
  );
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>("button");
    if (!button) return;
    if (
      button.id === "sound-toggle" ||
      button.id === "radio-toggle" ||
      button.id === "radio-station"
    ) {
      return;
    }
    if (!enabled || isPausedNow()) return;
    if (button.dataset.weaponAction === "fire" && game.dataset.ammo === "0") {
      playCue("empty");
      return;
    }
    playCue("ui-click");
  });
  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code !== "KeyC") return;
    if (!enabled || isPausedNow()) return;
    const hint = controlsElement?.textContent ?? "";
    if (hint.includes("C photo")) playCue("photo");
  });

  let humKind: RideHumKind | null = null;
  let humLevel = 0;
  function applyHum(kind: RideHumKind | null, level: number): void {
    const next = kind === null ? 0 : clamp01(level);
    if (kind === humKind && Math.abs(next - humLevel) < 0.06) return;
    humKind = kind;
    humLevel = next;
    audio.setRideHum(kind, next);
  }

  const footsteps = new FootstepPlanner();
  let previousRide: AudioFrameState["ride"] = null;
  let previousRidingBica: boolean | null = null;
  let previousBicaDoor: boolean | null = null;
  let humInitialised = false;

  function handleFrame(frame: AudioFrameState | undefined, position: Vec3): void {
    if (!frame) return;
    const quiet = !enabled || isPausedNow();
    handleNotice(frame.notice, frame.noticeUntil);

    const ride = frame.ride ?? null;
    if (!humInitialised) {
      previousRide = ride;
      previousRidingBica = frame.ridingBica ?? false;
      previousBicaDoor = frame.bica?.doorOpen ?? false;
      humInitialised = true;
    }
    const previousRideLabel = previousRide?.label ?? null;
    const rideLabel = ride?.label ?? null;
    if (rideLabel !== previousRideLabel) {
      if (rideLabel !== null) playCue("tram-door");
      else playCue("tram-door", 0.8);
    } else if (ride && previousRide && ride.canAlight !== previousRide.canAlight) {
      playCue("tram-door", 0.85);
    }
    previousRide = ride;

    const ridingBica = frame.ridingBica ?? false;
    if (previousRidingBica !== null && ridingBica !== previousRidingBica) {
      playCue("tram-door", ridingBica ? 1 : 0.8);
    }
    previousRidingBica = ridingBica;

    const bicaDoor = frame.bica?.doorOpen ?? false;
    if (previousBicaDoor !== null && bicaDoor !== previousBicaDoor && !ridingBica) {
      const listener = frame.bica?.position;
      if (!listener || Math.hypot(listener.x - position.x, listener.z - position.z) < 40) {
        playCue("tram-door", 0.7);
      }
    }
    previousBicaDoor = bicaDoor;

    // One active hum: the Bica car, a boarded line, or the Santa Justa lift.
    if (ridingBica) {
      const speed = Math.abs(frame.bica?.speedMps ?? 1);
      applyHum("funicular", 0.65 + Math.min(0.35, speed / 8));
    } else if (ride) {
      applyHum(rideHumKind(ride.label), 0.4 + Math.min(0.5, Math.abs(ride.speedMps) / 14));
    } else if (lastInterior === "lift-riding" || lastInterior === "lift-returning") {
      applyHum("lift", 1);
    } else if (humKind === "lift") {
      applyHum(null, 0);
    }

    if (quiet) {
      footsteps.sample({ phase: 0, clip: "idle", grounded: false, speed: 0, surface: "calcada" });
      return;
    }
    const gait = frame.gait;
    const grounded = frame.grounded ?? true;
    if (frame.walking && gait && grounded) {
      const surface = resolveFootstepSurface({
        position,
        interior: frame.interior ?? lastInterior,
        chunks: frame.roads,
        surfaces: frame.surfaces,
      });
      for (const step of footsteps.sample({
        phase: gait.phase,
        clip: gait.clip,
        grounded,
        speed: gait.speed,
        surface,
      })) {
        audio.footstep(step.surface, {
          gain: step.gain * 0.95,
          run: step.run,
          seed: `step-${step.surface}-${step.index}`,
        });
        markCue(`step-${step.surface}`);
      }
    } else {
      footsteps.sample({ phase: 0, clip: "idle", grounded: false, speed: 0, surface: "calcada" });
    }
  }

  return {
    setPaused(value: boolean) {
      menuPaused = value;
      syncPause();
    },
    honk() {
      if (enabled && !isPausedNow()) audio.honk();
    },
    /** 0 is silent, 1 is a patrol car right here. */
    siren(level: number) {
      if (enabled) audio.setSiren(level);
    },
    bell(position: Vec3) {
      if (enabled && !isPausedNow()) audio.bell(position);
    },
    crash(position: Vec3, strength: number) {
      if (enabled && !isPausedNow()) audio.crash(position, strength);
    },
    gunshot(position: Vec3, kind: "brisa" | "nortada" = "brisa") {
      if (enabled && !isPausedNow()) audio.gunshot(position, kind);
    },
    cue(name: Parameters<typeof audio.cue>[0]) {
      if (enabled && !isPausedNow()) audio.cue(name);
    },
    update(
      delta: number,
      position: Vec3,
      heading: number,
      throttle: number | null,
      frame?: AudioFrameState,
    ) {
      if (!enabled) return;
      handleFrame(frame, position);
      if (isPausedNow()) return;
      audio.setListener(position, heading);
      audio.setEngineThrottle(throttle);
      audio.update(delta);
      if (radioOn) renderProgram();
    },
  };
}
