import type { WeatherState } from "../contracts";

/** A full day takes 48 minutes of active play. QA can compress a day for a replay. */
export function cycleRate(search: URLSearchParams) {
  const seconds = Number(search.get("daySeconds"));
  return search.get("qa") === "1" && seconds >= 40 && seconds <= 86400 ? 24 / seconds : 1 / 120;
}

export const fronts = {
  clear: { kind: "clear", cloudCover: 0.06, precipitation: 0, fog: 0.02 },
  haze: { kind: "cloudy", cloudCover: 0.34, precipitation: 0, fog: 0.47 },
  cloudy: { kind: "cloudy", cloudCover: 0.72, precipitation: 0, fog: 0.14 },
  rain: { kind: "rain", cloudCover: 0.93, precipitation: 0.78, fog: 0.3 },
  storm: { kind: "rain", cloudCover: 1, precipitation: 1, fog: 0.58 },
  fog: { kind: "fog", cloudCover: 0.58, precipitation: 0, fog: 0.96 },
} as const satisfies Record<string, WeatherState>;

export type Front = keyof typeof fronts;
export type Forecast = WeatherState & { front: Front };

// Fractions of an active day since starting. Sleeping, manually changing the
// clock or stopping in a menu must never jump directly from clear to a storm.
const passage: readonly [number, Front][] = [
  [0, "clear"],
  [0.065, "clear"],
  [0.115, "haze"],
  [0.15, "haze"],
  [0.2, "rain"],
  [0.24, "rain"],
  [0.29, "storm"],
  [0.33, "storm"],
  [0.38, "rain"],
  [0.46, "cloudy"],
  [0.55, "cloudy"],
  [0.62, "fog"],
  [0.68, "fog"],
  [0.76, "haze"],
  [0.81, "haze"],
  [0.88, "clear"],
  [1, "clear"],
];

export function forecast(days: number, mode: Front | "auto" = "auto"): Forecast {
  if (mode !== "auto") return { front: mode, ...fronts[mode] };
  const fraction = days - Math.floor(days);
  const next = passage.findIndex(([when]) => when > fraction);
  const [begin, a] = passage[next - 1]!;
  const [end, b] = passage[next]!;
  const t = (fraction - begin) / (end - begin);
  const s = t * t * (3 - 2 * t);
  const mix = (x: number, y: number) => x + (y - x) * s;
  const from = fronts[a],
    to = fronts[b];
  const front = t < 0.5 ? a : b;
  return {
    front,
    kind: fronts[front].kind,
    cloudCover: mix(from.cloudCover, to.cloudCover),
    precipitation: mix(from.precipitation, to.precipitation),
    fog: mix(from.fog, to.fog),
  };
}

export function weatherFootfall({ precipitation, fog }: WeatherState) {
  return Math.max(0.3, 1 - 0.58 * precipitation - 0.16 * Math.max(0, fog - 0.05));
}
