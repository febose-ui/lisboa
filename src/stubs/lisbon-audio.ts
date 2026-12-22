import { createAudioSystem, RADIO_STATION } from "../audio";
import type { EventBus, GameClock, Vec3 } from "../contracts";

export function createLisbonAudio(events: EventBus, clock: GameClock, game: HTMLElement) {
  const soundButton = document.querySelector<HTMLButtonElement>("#sound-toggle");
  const radioButton = document.querySelector<HTMLButtonElement>("#radio-toggle");
  const program = document.querySelector<HTMLOutputElement>("#radio-program");
  if (!soundButton || !radioButton || !program) return;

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
      if (enabled) audio.setMasterVolume(0.68);
      if (enabled && paused) await audio.pause();
    }
    soundButton.disabled = false;
    radioButton.disabled = !enabled;
    soundButton.textContent = enabled ? "Mute sound" : "Enable sound";
    soundButton.setAttribute("aria-pressed", String(enabled));
    program.hidden = !(enabled && radioOn);
  });
  radioButton.addEventListener("click", () => {
    radioOn = !radioOn;
    audio.setRadioVolume(radioOn ? 0.68 : 0);
    radioButton.setAttribute("aria-pressed", String(radioOn));
    radioButton.textContent = radioOn ? "Radio on" : "Radio off";
    program.hidden = !radioOn;
  });

  return {
    setPaused(value: boolean) {
      paused = value;
      if (enabled) void (paused ? audio.pause() : audio.resume());
    },
    honk() {
      if (enabled && !paused) audio.honk();
    },
    /** 0 is silent, 1 is a patrol car right here. */
    siren(level: number) {
      if (enabled) audio.setSiren(level);
    },
    bell(position: Vec3) {
      if (enabled && !paused) audio.bell(position);
    },
    crash(position: Vec3, strength: number) {
      if (enabled && !paused) audio.crash(position, strength);
    },
    update(delta: number, position: Vec3, heading: number, throttle: number | null) {
      if (!enabled) return;
      audio.setListener(position, heading);
      audio.setEngineThrottle(throttle);
      audio.update(delta);
      if (radioOn) {
        const detail = audio.nowPlaying?.title;
        const station = `${RADIO_STATION.name} ${RADIO_STATION.frequencyMhz}`;
        const text = detail ? `${station} · ${detail}` : station;
        if (program.textContent !== text) program.textContent = text;
      }
    },
  };
}
