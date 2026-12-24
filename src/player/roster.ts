import type { LocalizedText } from "../contracts";

/** The three playable Lisboetas. Order is the wheel and cycle order. */
export type CharacterId = "rui" | "amelia" | "ines";

export const CHARACTER_IDS: readonly CharacterId[] = ["rui", "amelia", "ines"];

export interface CharacterDefinition {
  readonly id: CharacterId;
  /** Proper name, the same in both locales. */
  readonly name: string;
  readonly role: LocalizedText;
  readonly bio: LocalizedText;
  /** HUD accent colour. */
  readonly accent: string;
  /** Where they are the first time the player looks in on them. Rui starts at the spawn. */
  readonly home?: { readonly x: number; readonly z: number; readonly heading: number };
}

export const CHARACTERS: readonly CharacterDefinition[] = [
  {
    id: "rui",
    name: "Rui",
    role: { en: "Courier · Alfama", "pt-PT": "Estafeta · Alfama" },
    bio: {
      en: "Born in Alfama, knows every shortcut and every pastelaria.",
      "pt-PT": "Nascido em Alfama, conhece todos os atalhos e todas as pastelarias.",
    },
    accent: "#8fb07a",
  },
  {
    id: "amelia",
    name: "Amélia",
    role: { en: "Tram driver · 28E", "pt-PT": "Guarda-freio · 28E" },
    bio: {
      en: "Fifteen years on the 28E. Knows every cobble from Martim Moniz to Campo de Ourique.",
      "pt-PT":
        "Quinze anos no 28E. Conhece cada pedra da calçada do Martim Moniz a Campo de Ourique.",
    },
    accent: "#f2c230",
    // By the 28E stop at Largo das Portas do Sol.
    home: { x: 504.4, z: -533.4, heading: -2.5 },
  },
  {
    id: "ines",
    name: "Inês",
    role: { en: "Fado singer · Mouraria", "pt-PT": "Fadista · Mouraria" },
    bio: {
      en: "Sings in a small house in Mouraria. Her red shawl has seen a thousand nights.",
      "pt-PT": "Canta numa pequena casa da Mouraria. O seu xaile vermelho já viu mil noites.",
    },
    accent: "#e4574f",
    // Outside the safe house in Mouraria, Casa da Inês.
    home: { x: 228.4, z: -744.3, heading: -0.82 },
  },
];

export function characterById(id: string): CharacterDefinition | undefined {
  return CHARACTERS.find((character) => character.id === id);
}

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === "string" && CHARACTER_IDS.includes(value as CharacterId);
}

/** The next character in wheel order, wrapping around. */
export function nextCharacterId(id: CharacterId, direction: 1 | -1 = 1): CharacterId {
  const index = CHARACTER_IDS.indexOf(id);
  return CHARACTER_IDS[(index + direction + CHARACTER_IDS.length) % CHARACTER_IDS.length]!;
}
