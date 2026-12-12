import type { VehicleType } from "../contracts";

/** Selectors are populated both by markup and by the weather cycle. Values
 * are stable even if a new preset is inserted before an existing option. */
export const CITY_CHOICES = {
  "time-mode": {
    label: ["Time of day", "Hora do dia"],
    options: {
      "8": ["Morning", "Manhã"],
      "15": ["Afternoon", "Tarde"],
      "20.5": ["Sunset", "Pôr do sol"],
      "23": ["Night", "Noite"],
    },
  },
  "weather-mode": {
    label: ["Weather", "Meteorologia"],
    options: {
      auto: ["Automatic", "Automático"],
      clear: ["Clear", "Limpo"],
      cloudy: ["Cloudy", "Nublado"],
      rain: ["Rain", "Chuva"],
      fog: ["Fog", "Nevoeiro"],
      haze: ["Haze", "Bruma"],
      storm: ["Storm", "Tempestade"],
    },
  },
  "graphics-mode": {
    label: ["Graphics", "Gráficos"],
    options: {
      fast: ["Fast", "Rápido"],
      balanced: ["Balanced", "Equilibrado"],
      cinematic: ["Cinematic", "Cinemático"],
    },
  },
} as const satisfies Record<
  string,
  { label: readonly [string, string]; options: Record<string, readonly [string, string]> }
>;

export const VEHICLES_PT: Record<VehicleType, string> = {
  hatchback: "Utilitário de Lisboa",
  taxi: "Táxi preto e verde",
  van: "Carrinha de entregas",
  motorbike: "Scooter urbana",
  tuktuk: "Tuk-tuk turístico",
  bus: "Autocarro urbano",
  police: "Carro da polícia",
};
