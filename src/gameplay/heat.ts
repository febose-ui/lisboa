import type { Vec2 } from "../contracts";

/**
 * District heat (R7 C10). A fictional game simulation only: how quickly the
 * stylised police response notices, how hard it presses and how fast it gives
 * up depends on where the chase is, and a district remembers trouble for a
 * while. It models no real agency, deployment or person.
 *
 * - Presence: the wide, busy centre (Baixa, the Avenida, Marquês, Belém) is
 *   watched closely; the alleys of Alfama, Mouraria and the Castelo lose a
 *   pursuer quickly.
 * - Notoriety: every reported crime raises its district's notoriety, which
 *   multiplies later heat there and fades over about ten minutes.
 */

const PRESENCE: Readonly<Record<string, number>> = {
  baixa: 1.35,
  chiado: 1.15,
  avenida: 1.3,
  marques: 1.3,
  belem: 1.2,
  "cais-do-sodre": 1.1,
  rato: 1.1,
  alfama: 0.6,
  mouraria: 0.65,
  castelo: 0.7,
  "bairro-alto": 0.75,
  graca: 0.8,
  bica: 0.75,
  monsanto: 0.45,
};

/** Police presence in a district: 1 is ordinary, above watches closer, below loses you faster. */
export function districtPresence(district: string) {
  return PRESENCE[district] ?? 1;
}

/** Districts whose streets are narrow enough for the alleys to break a chase. */
export const NARROW_DISTRICTS: ReadonlySet<string> = new Set([
  "alfama",
  "mouraria",
  "castelo",
  "bairro-alto",
  "bica",
]);

export interface HeatTuning {
  /** Multiplier on heat for a crime reported here. */
  readonly crime: number;
  /** Multiplier on how fast heat decays once the police have lost sight. */
  readonly decay: number;
  /** Multiplier on how long the suspect must stay unseen before heat decays. */
  readonly cooloff: number;
  /** Radius multiplier for the search area drawn on the radar. */
  readonly search: number;
}

const NOTORIETY_FADE_PER_SECOND = 1 / 600;
const NOTORIETY_PER_HEAT = 1.6;

/** How the response behaves in `district` with the given notoriety (0–1). */
export function heatTuning(district: string, notoriety = 0): HeatTuning {
  const presence = districtPresence(district);
  const n = Math.min(1, Math.max(0, notoriety));
  return {
    crime: presence * (1 + n * 0.6),
    decay: (1 / presence) * (1 - n * 0.35),
    cooloff: presence * (1 + n * 0.5),
    search: Math.sqrt(presence),
  };
}

export type DistrictHeatSave = Readonly<Record<string, number>>;

/** Where notoriety lives: a plain map by default, or the save's stats. */
export interface NotorietyStore {
  keys(): Iterable<string>;
  get(district: string): number | undefined;
  set(district: string, value: number | undefined): void;
}

function mapStore(initial: DistrictHeatSave): NotorietyStore {
  const values = new Map<string, number>();
  for (const [id, value] of Object.entries(initial)) values.set(id, value);
  return {
    keys: () => values.keys(),
    get: (id) => values.get(id),
    set: (id, value) => (value === undefined ? values.delete(id) : values.set(id, value)),
  };
}

const valid = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) && value > 0 ? Math.min(1, value) : 0;

export function createDistrictHeat(
  districtAt: (point: Vec2) => string,
  initial: DistrictHeatSave | NotorietyStore = {},
) {
  const store: NotorietyStore =
    typeof (initial as NotorietyStore).get === "function"
      ? (initial as NotorietyStore)
      : mapStore(initial as DistrictHeatSave);
  const notoriety = (district: string) => valid(store.get(district));
  return {
    districtAt,
    notoriety,
    /** Tuning at a point. */
    tuning(point: Vec2) {
      const district = districtAt(point);
      return heatTuning(district, notoriety(district));
    },
    /** Scales a crime's base heat for where it happened and marks the district. */
    crime(point: Vec2, baseHeat: number) {
      const district = districtAt(point);
      const before = notoriety(district);
      const scaled = baseHeat * heatTuning(district, before).crime;
      store.set(district, +Math.min(1, before + baseHeat * NOTORIETY_PER_HEAT).toFixed(4));
      return Math.min(1, scaled);
    },
    step(deltaSeconds: number) {
      if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
      for (const id of [...store.keys()]) {
        const next = notoriety(id) - NOTORIETY_FADE_PER_SECOND * deltaSeconds;
        store.set(id, next > 0 ? +next.toFixed(4) : undefined);
      }
    },
    save(): DistrictHeatSave {
      const out: Record<string, number> = {};
      for (const id of store.keys()) {
        const value = notoriety(id);
        if (value > 0) out[id] = +value.toFixed(3);
      }
      return out;
    },
    restore(save: DistrictHeatSave | undefined) {
      for (const id of [...store.keys()]) store.set(id, undefined);
      for (const [id, value] of Object.entries(save ?? {}))
        if (valid(value) > 0) store.set(id, valid(value));
    },
  };
}

export type DistrictHeat = ReturnType<typeof createDistrictHeat>;
