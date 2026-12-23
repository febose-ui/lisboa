import { createWipers } from "../vehicles/wipers";
import { vehicleSpec } from "../vehicles/specs";
import type { GameRuntime } from "./runtime";
import { cycleRate, forecast, fronts, type Front } from "./forecast";
export { cycleRate } from "./forecast";

export function createWeatherCycle({
  clock,
  real,
  search,
  game,
  tr,
  scene,
  play,
  camera,
  traffic,
  crowd,
}: GameRuntime) {
  const blades = createWipers();
  if (real) scene.add(blades.object);
  const selector = document.querySelector<HTMLSelectElement>("#weather-mode");
  const period = 24 / cycleRate(search);
  const initial = search.get("weather") ?? (search.get("qa") === "1" ? "clear" : "auto");
  const modeFor = (value: string): Front | "auto" =>
    Object.hasOwn(fronts, value) ? (value as Front) : "auto";
  let mode = modeFor(initial);
  let sampleAt = 0;
  function update() {
    const { elapsedSeconds, weather } = clock.state;
    if (!real || elapsedSeconds < sampleAt) return;
    sampleAt = elapsedSeconds + 0.1;
    if (search.has("qa")) {
      game.dataset.weatherDay = (elapsedSeconds / period).toFixed(5);
      game.dataset.umbrellas = String(crowd?.umbrellaCount ?? 0);
      game.dataset.wipers = String(blades.object.count / 2);
    }
    const front = forecast(elapsedSeconds / period, mode);
    if (
      game.dataset.front === front.front &&
      front.precipitation === weather.precipitation &&
      front.cloudCover === weather.cloudCover &&
      front.fog === weather.fog
    )
      return;
    clock.setWeather(front);
    game.dataset.front = front.front;
    game.dataset.rain = front.precipitation.toFixed(3);
  }
  if (real && selector) {
    selector.hidden = false;
    selector.add(new Option(tr("Automatic", "Automático"), "auto"));
    selector.add(new Option(tr("Haze", "Bruma"), "haze"));
    selector.add(new Option(tr("Storm", "Tempestade"), "storm"));
    selector.value = mode;
    selector.addEventListener("change", () => {
      mode = modeFor(selector.value);
      sampleAt = 0;
      update();
    });
  }
  function setMode(next: string) {
    mode = modeFor(next);
    sampleAt = 0;
    if (selector && selector.value !== mode) selector.value = mode;
    update();
  }
  update();
  return {
    update,
    setMode,
    get mode() {
      return mode;
    },
    visibilityLights() {
      const { precipitation, fog } = clock.state.weather;
      return Math.max(precipitation, (fog - 0.5) * 2);
    },
    wipers(driving: boolean) {
      if (!real || !blades.begin(clock.state.elapsedSeconds, clock.state.weather.precipitation))
        return;
      if (driving && play.motor && play.motorVisual)
        blades.fit(play.motorVisual.group, play.motor.spec);
      if (traffic)
        for (const { id, type } of traffic.snapshots) {
          const group = traffic.visual(id)?.group;
          if (
            !group?.visible ||
            group === play.motorVisual?.group ||
            group.position.distanceToSquared(camera.position) > 28 * 28
          )
            continue;
          blades.fit(group, vehicleSpec(type), id.charCodeAt(id.length - 1));
        }
      blades.end();
    },
  };
}
