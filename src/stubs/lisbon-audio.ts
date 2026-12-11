import { createAudioSystem, type StreetAudioFrame } from "../audio";
import type { EventBus, GameClock, Vec3 } from "../contracts";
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
    if (!enabled || !radioOn || paused) return;
    stationId = audio.nextRadioStation();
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
    if (!event.persisted) void audio.dispose();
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
    audio.setRadioVolume(radioOn ? 0.68 : 0);
    audio.setRadioEnabled(radioOn, stationId ?? undefined);
    radioButton.setAttribute("aria-pressed", String(radioOn));
    localize();
    syncRadioControls();
  });
  tuneButton.addEventListener("click", nextStation);

  return {
    get enabled() {
      return enabled && !paused;
    },
    nextStation,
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
      if (enabled && !paused) audio.honk(position);
    },
    bell(position: Vec3) {
      if (enabled && !paused) audio.bell(position);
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
      if (radioOn) {
        const current = audio.radio?.currentStation;
        if (!current) return;
        const detail = audio.nowPlaying?.title;
        const station = `${current.name} ${current.frequencyMhz}`;
        const text = detail ? `${station} · ${detail}` : station;
        if (program.textContent !== text) program.textContent = text;
      }
    },
  };
}
