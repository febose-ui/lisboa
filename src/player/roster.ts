import type { LocalizedText } from "../contracts";

/** The three playable Lisbon characters. Order is the wheel and cycle order. */
export type CharacterId = "rui" | "amelia" | "ines";

export const CHARACTER_IDS: readonly CharacterId[] = ["rui", "amelia", "ines"];

export type CharacterAccessory = "satchel" | "tram" | "fadista";

export interface CharacterPalette {
  readonly jacket: string;
  readonly jacketDark: string;
  readonly shirt: string;
  readonly trousers: string;
  readonly skin: string;
  readonly hair: string;
  readonly shoes: string;
  readonly sole: string;
  readonly satchel: string;
  readonly buckle: string;
  readonly eye: string;
}

export interface CharacterDefinition {
  readonly id: CharacterId;
  /** Proper name, the same in both locales. */
  readonly name: string;
  readonly role: LocalizedText;
  readonly bio: LocalizedText;
  /** HUD accent colour. */
  readonly accent: string;
  readonly palette: CharacterPalette;
  readonly accessory: CharacterAccessory;
  /** Subtle cloth tint for the sculpted model; white leaves it untouched. */
  readonly sculptTint: string;
}

export const CHARACTERS: readonly CharacterDefinition[] = [
  {
    id: "rui",
    name: "Rui",
    role: { en: "Lisbon local", "pt-PT": "Lisboeta" },
    bio: {
      en: "Born in Alfama, knows every shortcut and every pastelaria.",
      "pt-PT": "Nascido em Alfama, conhece todos os atalhos e todas as pastelarias.",
    },
    accent: "#d9653b",
    accessory: "satchel",
    sculptTint: "#ffffff",
    palette: {
      jacket: "#b24226",
      jacketDark: "#712d24",
      shirt: "#e6e1d6",
      trousers: "#2a4357",
      skin: "#c88d62",
      hair: "#2b2019",
      shoes: "#ece9e2",
      sole: "#9f9a91",
      satchel: "#96532d",
      buckle: "#e9b86c",
      eye: "#1c1612",
    },
  },
  {
    id: "amelia",
    name: "Amélia",
    role: { en: "Tram driver · Carris 28E", "pt-PT": "Condutora de elétrico · Carris 28E" },
    bio: {
      en: "Fifteen years on the 28E. She knows every cobble between Martim Moniz and Campo de Ourique.",
      "pt-PT":
        "Quinze anos no 28E. Conhece cada calçada entre o Martim Moniz e o Campo de Ourique.",
    },
    accent: "#e8b93a",
    accessory: "tram",
    sculptTint: "#fff4d6",
    palette: {
      jacket: "#e8b93a",
      jacketDark: "#b98a1e",
      shirt: "#f4efe2",
      trousers: "#3a3f45",
      skin: "#d6a077",
      hair: "#4a3324",
      shoes: "#2b2b2b",
      sole: "#1a1a1a",
      satchel: "#8a6a2a",
      buckle: "#e9b86c",
      eye: "#1c1612",
    },
  },
  {
    id: "ines",
    name: "Inês",
    role: { en: "Fado singer · Alfama", "pt-PT": "Fadista · Alfama" },
    bio: {
      en: "Sings fado in a small Alfama house. Her red shawl has seen a thousand nights.",
      "pt-PT": "Canta fado numa pequena casa de Alfama. O seu xaile vermelho já viu mil noites.",
    },
    accent: "#b8323f",
    accessory: "fadista",
    sculptTint: "#ffe9ec",
    palette: {
      jacket: "#1f1d24",
      jacketDark: "#141218",
      shirt: "#7a1f2b",
      trousers: "#1f1d24",
      skin: "#d9a982",
      hair: "#1a1412",
      shoes: "#2a1a1a",
      sole: "#141414",
      satchel: "#7a1f2b",
      buckle: "#e9b86c",
      eye: "#1c1612",
    },
  },
];

export const DEFAULT_CHARACTER: CharacterDefinition = CHARACTERS[0]!;

export function characterById(id: string): CharacterDefinition | undefined {
  return CHARACTERS.find((character) => character.id === id);
}

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === "string" && CHARACTER_IDS.includes(value as CharacterId);
}

/** The next character in wheel order, wrapping around. */
export function nextCharacterId(id: CharacterId, direction: 1 | -1 = 1): CharacterId {
  const index = CHARACTER_IDS.indexOf(id);
  const next = (index + direction + CHARACTER_IDS.length) % CHARACTER_IDS.length;
  return CHARACTER_IDS[next]!;
}
