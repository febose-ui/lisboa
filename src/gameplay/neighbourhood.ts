import type { VehicleType } from "../contracts";

/** Stable save codes. Append new models instead of reordering existing ones. */
const MODELS: readonly VehicleType[] = ["hatchback", "taxi", "van", "motorbike", "tuktuk"];
export const FINISHES = [0x216c71, 0xad4838, 0xf2c67b, 0x293449, 0xeee9db];
export const JACKETS = ["#64705c", "#a93423", "#243e68", "#e0b054", "#297b74"];
interface Ledger {
  stat(key: string): number | undefined;
  setStat(key: string, value: number | undefined): void;
}

export function personalGarage(book: Ledger) {
  function car() {
    const model = MODELS[book.stat("garage:model") ?? -1];
    if (!model) return;
    const colour = book.stat("garage:colour");
    return {
      model,
      colour: colour ?? FINISHES[0]!,
      tuned: book.stat("garage:tuned") === 1,
      sedan: model === "hatchback" && book.stat("garage:sedan") === 1,
    };
  }
  return {
    car,
    park(model: VehicleType, colour: number, tuned = false, sedan = false) {
      const code = MODELS.indexOf(model);
      if (code < 0) return false;
      book.setStat("garage:model", code);
      book.setStat("garage:colour", colour);
      book.setStat("garage:tuned", tuned ? 1 : 0);
      book.setStat("garage:sedan", sedan && model === "hatchback" ? 1 : 0);
      return true;
    },
    repaint() {
      const saved = car();
      if (!saved) return;
      const colour = FINISHES[(FINISHES.indexOf(saved.colour) + 1) % FINISHES.length]!;
      book.setStat("garage:colour", colour);
      return colour;
    },
    outfit() {
      const next = ((book.stat("wardrobe") ?? 0) + 1) % JACKETS.length;
      book.setStat("wardrobe", next);
      return next;
    },
  };
}

export const PHOTOS = [
  { name: "Praça do Comércio", x: 2.62, z: 10.39 },
  { name: "Portas do Sol", x: 533, z: -524 },
  { name: "Torre de Belém", x: -6845, z: 1686 },
];
