import type { LocalizedText, Vec2 } from "../contracts";

/**
 * Enterable places (R7 C12), only where they add play:
 * - the safe house: lie low out of sight, sleep to save, heal and let the
 *   heat go;
 * - the café: a bica heals for a euro and a half, and the jobs board hands
 *   out the next job;
 * - the repaint garage: the car is driven inside while the crew works.
 * These are the rules; the sets, doors and fades live in the stubs.
 */

export type ShopKind = "tasca" | "clothes" | "mechanic" | "news";
export type InteriorKind = "safehouse" | "cafe" | "garage" | ShopKind;

export interface InteriorPlace {
  readonly id: string;
  readonly kind: InteriorKind;
  readonly name: string;
  /** Doorway centre at street level. */
  readonly door: Vec2;
  /** Facing out of the door, radians (0 faces −Z). */
  readonly heading: number;
}

export type EntryRefusal = "driving" | "watched" | "wanted";

export interface EntryContext {
  readonly driving: boolean;
  readonly observed: boolean;
  readonly wantedLevel: number;
}

/** Why the door stays shut, or undefined when the player may go in. */
export function entryRefusal(kind: InteriorKind, context: EntryContext): EntryRefusal | undefined {
  if (kind === "garage") return undefined;
  if (context.driving) return "driving";
  // Nobody hides somewhere a patrol just watched them walk into.
  if (context.observed) return "watched";
  // The café will not serve someone the police are looking for.
  if (kind !== "safehouse" && context.wantedLevel > 0) return "wanted";
  return undefined;
}

export type InteriorActionId =
  "sleep" | "coffee" | "jobs" | "rumour" | "outfit" | "upgrade" | "buy" | "photo";

export interface InteriorAction {
  readonly id: InteriorActionId;
  /** Keyboard code that triggers it. */
  readonly key: "Digit1" | "Digit2";
  readonly label: LocalizedText;
}

export const COFFEE_EUR = 1.5;
export const COFFEE_HEAL = 25;
/** Heat decays this many times faster while lying low in the safe house. */
export const SAFEHOUSE_DECAY = 3;

export function interiorActions(kind: InteriorKind): readonly InteriorAction[] {
  if (kind === "tasca")
    return [
      {
        id: "rumour",
        key: "Digit1",
        label: { en: "1 Ask for a tip", "pt-PT": "1 Pedir uma dica" },
      },
    ];
  if (kind === "clothes")
    return [
      {
        id: "outfit",
        key: "Digit1",
        label: { en: "1 Change jacket", "pt-PT": "1 Mudar de casaco" },
      },
    ];
  if (kind === "news")
    return [
      {
        id: "photo",
        key: "Digit1",
        label: { en: "1 Take a photo assignment", "pt-PT": "1 Aceitar reportagem fotográfica" },
      },
    ];
  if (kind === "mechanic")
    return [
      {
        id: "buy",
        key: "Digit1",
        label: { en: "1 Buy used hatchback (€60)", "pt-PT": "1 Comprar carro usado (60 €)" },
      },
      {
        id: "upgrade",
        key: "Digit2",
        label: { en: "2 Tune stored car (€25)", "pt-PT": "2 Afinar carro guardado (25 €)" },
      },
    ];
  if (kind === "safehouse")
    return [
      {
        id: "sleep",
        key: "Digit1",
        label: { en: "1 Sleep (saves the game)", "pt-PT": "1 Dormir (guarda o jogo)" },
      },
    ];
  if (kind === "cafe")
    return [
      {
        id: "coffee",
        key: "Digit1",
        label: {
          en: `1 Order a bica (€${COFFEE_EUR.toFixed(2)})`,
          "pt-PT": `1 Pedir uma bica (${COFFEE_EUR.toFixed(2).replace(".", ",")} €)`,
        },
      },
      {
        id: "jobs",
        key: "Digit2",
        label: { en: "2 Read the jobs board", "pt-PT": "2 Ler o quadro de trabalhos" },
      },
    ];
  return [];
}

/** Waking hour after sleeping from `hour`: the next 08:00 or 20:00 at least six hours on. */
export function wakeHour(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  for (const candidate of [8, 20, 32, 44]) if (candidate - h >= 6) return candidate % 24;
  return 8;
}

export interface SleepResult {
  readonly wakeHour: number;
  readonly heal: true;
  readonly clearHeat: boolean;
}

/** Sleeping in the safe house: wakes at `wakeHour`, fully healed, heat gone. */
export function sleep(hour: number): SleepResult {
  return { wakeHour: wakeHour(hour), heal: true, clearHeat: true };
}

export type CoffeeResult =
  | { readonly ok: true; readonly costEur: number; readonly heal: number }
  | { readonly ok: false; readonly reason: "money" | "healthy" };

export function orderCoffee(moneyEur: number, health: number): CoffeeResult {
  if (moneyEur < COFFEE_EUR) return { ok: false, reason: "money" };
  if (health >= 100) return { ok: false, reason: "healthy" };
  return { ok: true, costEur: COFFEE_EUR, heal: COFFEE_HEAL };
}

/** Within reach of a door on foot. */
export function nearestPlace(
  places: Iterable<InteriorPlace>,
  point: Vec2,
  reach = 2.6,
): InteriorPlace | undefined {
  let best: InteriorPlace | undefined;
  let bestDistance = reach;
  for (const place of places) {
    if (place.kind === "garage") continue;
    const distance = Math.hypot(place.door.x - point.x, place.door.z - point.z);
    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The fade between street and interior: out to black, switch, back in. The
 * view switches exactly once, at full black.
 */
export const FADE_SECONDS = 0.32;

export type FadePhase = "idle" | "out" | "in";

export function createFade(seconds = FADE_SECONDS) {
  let phase: FadePhase = "idle";
  let t = 0;
  let onBlack: (() => void) | undefined;
  return {
    get phase() {
      return phase;
    },
    /** Opacity of the black overlay, 0–1. */
    get opacity() {
      return phase === "out" ? Math.min(1, t / seconds) : phase === "in" ? 1 - t / seconds : 0;
    },
    get busy() {
      return phase !== "idle";
    },
    start(switchAtBlack: () => void) {
      if (phase !== "idle") return false;
      phase = "out";
      t = 0;
      onBlack = switchAtBlack;
      return true;
    },
    step(deltaSeconds: number) {
      if (phase === "idle") return;
      t += Math.max(0, Math.min(deltaSeconds, 0.1));
      if (t < seconds) return;
      if (phase === "out") {
        onBlack?.();
        onBlack = undefined;
        phase = "in";
        t = 0;
      } else {
        phase = "idle";
        t = 0;
      }
    },
  };
}
