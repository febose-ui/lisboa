import type { ColourVision } from "../game/accessibility";
import type { MapTheme } from "./map-painter";
import type { RadarBlip } from "./pursuit-hud";

/**
 * Colour-vision palettes (R16.1) for the map, radar, GPS route and wanted
 * indicator. The colours come from the Okabe–Ito set. Each palette is checked
 * in colour-vision.test.ts with the Machado et al. (2009) full-severity
 * simulation, so every pair that must differ stays apart for the deficiency
 * it targets and for standard vision.
 */
type Rgb = readonly [number, number, number];

const MACHADO: Readonly<Record<Exclude<ColourVision, "standard">, readonly number[]>> = {
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};

const toLinear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb;
}

/** Linear RGB as seen with the given deficiency (full severity). */
export function simulateVision(hex: string, vision: ColourVision): Rgb {
  const linear = hexToRgb(hex).map(toLinear) as unknown as Rgb;
  if (vision === "standard") return linear;
  const m = MACHADO[vision];
  return [0, 1, 2].map((row) =>
    Math.max(
      0,
      Math.min(
        1,
        m[row * 3]! * linear[0] + m[row * 3 + 1]! * linear[1] + m[row * 3 + 2]! * linear[2],
      ),
    ),
  ) as unknown as Rgb;
}

function lab([r, g, b]: Rgb): Rgb {
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIE76 colour difference between two colours as seen with `vision`. */
export function visionDeltaE(a: string, b: string, vision: ColourVision) {
  const p = lab(simulateVision(a, vision));
  const q = lab(simulateVision(b, vision));
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

export interface VisionPalette {
  readonly blips: Readonly<Record<RadarBlip["kind"], string>>;
  readonly route: string;
  readonly routeStart: string;
  readonly routeEnd: string;
  readonly wanted: string;
}

export const VISION_PALETTES: Readonly<Record<Exclude<ColourVision, "standard">, VisionPalette>> = {
  deuteranopia: {
    blips: {
      car: "#f0e442",
      police: "#5aa8ff",
      mission: "#ffffff",
      waypoint: "#d55e00",
      garage: "#aa4499",
      safehouse: "#009e73",
    },
    route: "#0072b2",
    routeStart: "#009e73",
    routeEnd: "#d55e00",
    wanted: "#56b4e9",
  },
  protanopia: {
    blips: {
      car: "#f0e442",
      police: "#56b4e9",
      mission: "#ffffff",
      waypoint: "#d55e00",
      garage: "#aa4499",
      safehouse: "#9e9e9e",
    },
    route: "#0072b2",
    routeStart: "#009e73",
    routeEnd: "#d55e00",
    wanted: "#56b4e9",
  },
  tritanopia: {
    blips: {
      car: "#ddcc77",
      police: "#56b4e9",
      mission: "#ffffff",
      waypoint: "#e69f00",
      garage: "#aa4499",
      safehouse: "#117733",
    },
    route: "#cc3311",
    routeStart: "#e69f00",
    routeEnd: "#882255",
    wanted: "#ee3377",
  },
};

export function currentVision(): ColourVision {
  const value =
    typeof document === "undefined" ? undefined : document.documentElement.dataset.colourVision;
  return value === "deuteranopia" || value === "protanopia" || value === "tritanopia"
    ? value
    : "standard";
}

/** The map theme with its route colours swapped for the active palette. */
export function themeForVision(theme: MapTheme, vision: ColourVision = currentVision()): MapTheme {
  if (vision === "standard") return theme;
  const palette = VISION_PALETTES[vision];
  return {
    ...theme,
    route: palette.route,
    routeStart: palette.routeStart,
    routeEnd: palette.routeEnd,
  };
}

export function blipColour(
  kind: RadarBlip["kind"],
  fallback: string,
  vision: ColourVision = currentVision(),
) {
  return vision === "standard" ? fallback : VISION_PALETTES[vision].blips[kind];
}
