import { keyName, type Control } from "../player/controls";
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
      fast: ["Low", "Baixo"],
      balanced: ["Medium", "Médio"],
      cinematic: ["High", "Alto"],
      ultra: ["Ultra", "Ultra"],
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

// Embedded shortcuts are explicit so articles, names and player text never
// get interpreted as bindings. Resolve at display time after settings change.
export const ACTION_PROMPTS = {
  waypoint: [
    "KeyM",
    "Set a waypoint on the map first ({key}, then click a street)",
    "Marque primeiro um destino no mapa ({key} e depois clique numa rua)",
  ],
  wreck: ["KeyE", "Vehicle wrecked · {key} exit", "Veículo destruído · {key} sair"],
  capture: ["KeyC", "{key} take photo", "{key} fotografar"],
  postcard: ["KeyC", "{key} · €12", "{key} · 12 €"],
  buy: [
    "KeyP",
    "Car bought · {key} to request delivery",
    "Carro comprado · {key} para pedir a entrega",
  ],
  store: ["KeyP", "Store a car first · {key}", "Guarde um carro primeiro · {key}"],
  registered: [
    "KeyP",
    "Car registered · {key} on foot for delivery",
    "Carro registado · {key} a pé para pedir a entrega",
  ],
} as const satisfies Record<string, readonly [Control, string, string]>;

export function actionPrompt(
  id: keyof typeof ACTION_PROMPTS,
  tr: (en: string, pt: string) => string,
) {
  const [code, en, pt] = ACTION_PROMPTS[id];
  return tr(en, pt).replace("{key}", tr(keyName(code), keyName(code, true)));
}
