import { createAudioSystem, type StreetAudioFrame } from "../audio";
import type { GunshotKind } from "../audio/gunshot";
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
  let volume = 0.68;
  let radioVolume = 0.68;
  let captions = true;
  let previous: RadioPursuit = { level: 0, evading: false };
  const caption = document.createElement("div");
  caption.className = "sound-caption";
  caption.hidden = true;
  caption.setAttribute("role", "status");
  game.append(caption);
  let captionTimer: number | undefined;
  const say = (text: string, dispatch = false) => {
    if (
      !captions ||
      paused ||
      (!dispatch && !caption.hidden && caption.dataset.dispatch === "true")
    )
      return;
    if (!caption.hidden && text === caption.textContent) return;
    caption.dataset.dispatch = String(dispatch);
    caption.hidden = false;
    caption.textContent = text;
    window.clearTimeout(captionTimer);
    captionTimer = window.setTimeout(
      () => {
        caption.hidden = true;
      },
      dispatch ? 3600 : 1550,
    );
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
      window.clearTimeout(captionTimer);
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
      if (enabled && paused) await audio.pause();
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
      return enabled && !paused;
    },
    nextStation,
    setPursuit(wanted?: RadioPursuit) {
      if (!wanted || paused) return;
      const line = transmission(previous, wanted);
      previous = wanted;
      if (!line) return;
      if (enabled) audio.dispatch(line);
      say(DISPATCH[line][language], true);
    },
    setMix(mix: SoundMix & { radioVolume: number; captions: boolean }) {
      captions = mix.captions;
      if (!captions) caption.hidden = true;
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
      if (enabled) void (paused ? audio.pause() : audio.resume());
    },
    honk(position?: Vec3) {
      if (!position || nearby(position)) say(language === "pt-PT" ? "[Buzina]" : "[Car horn]");
      if (enabled && !paused) audio.honk(position);
    },
    bell(position: Vec3) {
      if (nearby(position)) say(language === "pt-PT" ? "[Campainha do elétrico]" : "[Tram bell]");
      if (enabled && !paused) audio.bell(position);
    },
    gunshot(position: Vec3, kind: GunshotKind) {
      if (nearby(position)) say(language === "pt-PT" ? "[Tiro]" : "[Gunshot]");
      if (enabled && !paused) audio.gunshot(position, kind);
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
