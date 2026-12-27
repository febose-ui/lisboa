import type { GunshotKind } from "../audio/gunshot";
import { createAudioSystem, type AudioCueName, type StreetAudioFrame } from "../audio";
import type { EventBus, GameClock, Vec3 } from "../contracts";
import { DISPATCH, transmission, type RadioPursuit } from "../audio/dispatch";
import type { SoundMix } from "../audio/mixer";
import "./sound-captions.css";
import type { GameLanguage } from "../ui/game-settings";

export function createLisbonAudio(events: EventBus, clock: GameClock, game: HTMLElement) {
  const soundButton = document.querySelector<HTMLButtonElement>("#sound-toggle");
  const radioButton = document.querySelector<HTMLButtonElement>("#radio-toggle");
  const tuneButton = document.querySelector<HTMLButtonElement>("#radio-next");
  const program = document.querySelector<HTMLOutputElement>("#radio-program");
  if (!soundButton || !radioButton || !tuneButton || !program) return;

  const audio = createAudioSystem({
    events,
    clock,
    autoUnlock: false,
    radioVolume: 0,
    masterVolume: 0.68,
  });
  let enabled = false;
  let radioOn = false;
  let paused = false;
  // The map, the phone and a hidden tab stop the game loop without the pause
  // menu. The sound has to stop with it, or the bed plays on over a still city.
  let held = false;
  let hidden = document.hidden;
  const silent = () => paused || held || hidden;
  function syncPause() {
    if (enabled) void (silent() ? audio.pause() : audio.resume());
  }
  document.addEventListener("visibilitychange", () => {
    hidden = document.hidden;
    syncPause();
  });
  let volume = 0.68;
  let radioVolume = 0.68;
  let captions = true;
  let previous: RadioPursuit = { level: 0, evading: false };
  const caption = document.createElement("div");
  caption.className = "sound-caption";
  caption.hidden = true;
  caption.setAttribute("role", "status");
  const prompts = document.createElement("div");
  prompts.className = "street-prompts";
  prompts.append(caption);
  const controls = game.querySelector("#controls");
  if (controls) prompts.append(controls);
  game.append(prompts);
  const dispatchLine = document.createElement("div");
  const streetLine = document.createElement("div");
  caption.append(dispatchLine, streetLine);
  const timers = new Map<HTMLElement, number>();
  const clearLine = (line: HTMLElement) => {
    window.clearTimeout(timers.get(line));
    timers.delete(line);
    line.textContent = "";
    caption.hidden = timers.size === 0;
    caption.dataset.dispatch = String(timers.has(dispatchLine));
  };
  const say = (text: string, dispatch = false) => {
    if (!captions || paused) return;
    const line = dispatch ? dispatchLine : streetLine;
    if (line.textContent === text) return;
    window.clearTimeout(timers.get(line));
    line.textContent = text;
    timers.set(
      line,
      window.setTimeout(() => clearLine(line), dispatch ? 3600 : 1550),
    );
    caption.hidden = false;
    caption.dataset.dispatch = String(timers.has(dispatchLine));
  };
  let listener: Vec3 = { x: 0, y: 0, z: 0 };
  const nearby = (p: Vec3) => Math.hypot(listener.x - p.x, listener.z - p.z) < 45;
  const removeMove = events.on("player:move", ({ position }) => {
    listener = position;
  });
  const removeImpact = events.on("vehicle:impact", ({ severity, position }) => {
    if (severity > 0.15 && nearby(position))
      say(language === "pt-PT" ? "[Choque de veículos]" : "[Vehicle impact]");
  });
  let language: GameLanguage = "en";
  let stationId: string | null = null;
  function localize() {
    soundButton!.textContent =
      language === "pt-PT"
        ? enabled
          ? "Silenciar"
          : "Ligar som"
        : enabled
          ? "Mute sound"
          : "Enable sound";
    radioButton!.textContent =
      language === "pt-PT"
        ? radioOn
          ? "Rádio ligada"
          : "Rádio desligada"
        : radioOn
          ? "Radio on"
          : "Radio off";
    tuneButton!.textContent = language === "pt-PT" ? "Próxima estação" : "Next station";
  }
  function syncRadioControls() {
    tuneButton!.hidden = program!.hidden = !(enabled && radioOn);
  }
  function nextStation() {
    if (!enabled || !radioOn) return;
    stationId = audio.nextRadioStation();
    refreshProgram();
  }
  document.querySelector<HTMLElement>("#sound-controls")?.removeAttribute("hidden");
  soundButton.hidden = false;
  radioButton.hidden = false;
  radioButton.disabled = true;
  game.dataset.audio = "idle";
  audio.lifecycle.onChange((state) => {
    game.dataset.audio = state;
  });
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      for (const line of timers.keys()) clearLine(line);
      removeMove();
      removeImpact();
      void audio.dispose();
    }
  });

  soundButton.addEventListener("click", async () => {
    soundButton.disabled = true;
    if (enabled) {
      enabled = false;
      audio.setMasterVolume(0);
      await audio.pause();
    } else {
      enabled = await audio.unlock();
      if (enabled) audio.setMasterVolume(volume);
      if (enabled && silent()) await audio.pause();
    }
    soundButton.disabled = false;
    radioButton.disabled = !enabled;
    localize();
    soundButton.setAttribute("aria-pressed", String(enabled));
    syncRadioControls();
  });
  radioButton.addEventListener("click", () => {
    radioOn = !radioOn;
    audio.setRadioVolume(radioOn ? radioVolume : 0);
    audio.setRadioEnabled(radioOn, stationId ?? undefined);
    refreshProgram();
    radioButton.setAttribute("aria-pressed", String(radioOn));
    localize();
    syncRadioControls();
  });
  tuneButton.addEventListener("click", nextStation);

  function refreshProgram() {
    if (radioOn) {
      const current = audio.radio?.currentStation;
      if (!current) return;
      const detail = audio.nowPlaying?.title;
      const station = `${current.name} ${current.frequencyMhz}`;
      const text = detail ? `${station} · ${detail}` : station;
      if (program!.textContent !== text) program!.textContent = text;
    }
  }

  return {
    get enabled() {
      return enabled && !silent();
    },
    nextStation,
    setPursuit(wanted?: RadioPursuit) {
      if (!wanted || silent()) return;
      const line = transmission(previous, wanted);
      previous = wanted;
      if (!line) return;
      if (enabled) audio.dispatch(line);
      say(DISPATCH[line][language], true);
    },
    setMix(mix: SoundMix & { radioVolume: number; captions: boolean }) {
      captions = mix.captions;
      if (!captions) for (const line of timers.keys()) clearLine(line);
      radioVolume = mix.radioVolume;
      audio.setMix(mix);
      if (radioOn) audio.setRadioVolume(radioVolume);
    },
    setVolume(value: number) {
      volume = value;
      if (enabled) audio.setMasterVolume(volume);
    },
    setLanguage(value: GameLanguage) {
      language = value;
      localize();
    },
    setPaused(value: boolean) {
      paused = value;
      syncPause();
    },
    /** The game loop is standing still behind the map or the phone. */
    setHeld(value: boolean) {
      if (held === value) return;
      held = value;
      syncPause();
    },
    /** Plays a feedback cue now, at a world position when it has one. */
    cue(name: AudioCueName, gain = 1, position?: Vec3) {
      if (!enabled || silent()) return;
      audio.cue(name, { gain, position });
      game.dataset.audioCue = name;
    },
    honk(position?: Vec3) {
      if (!position || nearby(position)) say(language === "pt-PT" ? "[Buzina]" : "[Car horn]");
      if (enabled && !silent()) audio.honk(position);
    },
    bell(position: Vec3) {
      if (nearby(position)) say(language === "pt-PT" ? "[Campainha do elétrico]" : "[Tram bell]");
      if (enabled && !silent()) audio.bell(position);
    },
    gunshot(position: Vec3, kind: GunshotKind, damage?: "shatter" | "burst") {
      if (nearby(position)) {
        const pt = language === "pt-PT";
        if (damage === "shatter")
          say(pt ? "[Tiro · vidro a partir-se]" : "[Gunshot · glass breaks]");
        else if (damage === "burst")
          say(pt ? "[Tiro · pneu a rebentar]" : "[Gunshot · tyre bursts]");
        else say(pt ? "[Tiro]" : "[Gunshot]");
      }
      if (enabled && !silent()) audio.gunshot(position, kind);
    },
    update(
      delta: number,
      position: Vec3,
      heading: number,
      throttle: number | null,
      street?: StreetAudioFrame,
    ) {
      if (!enabled) return;
      audio.setListener(position, heading);
      audio.setEngineThrottle(throttle);
      audio.update(delta, street);
      listener = position;
      refreshProgram();
    },
  };
}
