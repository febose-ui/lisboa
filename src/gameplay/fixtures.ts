import type { LocalizedText, Mission, MissionObjective, Vec3 } from "../contracts";
import type { GameplayEvent } from "./runtime";

/**
 * The five original mission briefs from `.agents/worker-briefs.md` (W12), expressed as
 * contract missions. Positions are derived from published real-world anchors projected into the
 * shared UTM 29N frame, but `y` is a placeholder at 0 m and the radii are gameplay tuning, not
 * surveyed extents. Every position is open ground beside a mapped street, clear of buildings
 * and the river, because players have to be able to stand on it.
 */

export const FIXTURE_ALTITUDE_Y = 0;

export interface MissionAnchor {
  readonly place: string;
  readonly latitude: number;
  readonly longitude: number;
}

export interface MissionBrief {
  readonly mission: Mission;
  readonly anchors: Readonly<Record<string, MissionAnchor>>;
  /** Fixture data is real-world anchored but not yet placed on the integrated world. */
  readonly integration: "pending-real-map";
  readonly notes: string;
}

interface ObjectiveInput {
  readonly id: string;
  readonly type: MissionObjective["type"];
  readonly label: LocalizedText;
  readonly anchor: MissionAnchor;
  readonly position: Vec3;
  readonly radiusM: number;
  readonly timeLimitSeconds?: number;
  readonly targetId?: string;
}

interface BriefInput {
  readonly id: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly rewardEur: number;
  readonly objectives: readonly ObjectiveInput[];
  readonly notes: string;
}

/** Anchors supplied by the brief and projected with proj4 to the game frame (see fixtures.test.ts). */
const PLACES = {
  caisSodre: { place: "Cais do Sodré", latitude: 38.706858, longitude: -9.1448039 },
  chiado: { place: "Chiado", latitude: 38.7106, longitude: -9.1425 },
  alfragide: { place: "Alfragide retail area", latitude: 38.7330282, longitude: -9.2199519 },
  marques: { place: "Marquês de Pombal", latitude: 38.7256, longitude: -9.1501 },
  rossio: { place: "Rossio, Baixa", latitude: 38.7139, longitude: -9.1394 },
  monsanto: { place: "Monsanto viewpoint", latitude: 38.73, longitude: -9.19 },
  serafina: { place: "Alto da Serafina", latitude: 38.7355, longitude: -9.182 },
  ponte: {
    place: "Avenida de Brasília under the Ponte 25 de Abril",
    latitude: 38.6999802,
    longitude: -9.1786576,
  },
  alcantara: { place: "Alcântara", latitude: 38.705063, longitude: -9.1900101 },
  belem: { place: "Riverside road at Belém", latitude: 38.691926, longitude: -9.2147551 },
  torreBelem: {
    place: "Lawn facing the Torre de Belém",
    latitude: 38.6923038,
    longitude: -9.2151702,
  },
  padrao: {
    place: "Forecourt of the Padrão dos Descobrimentos",
    latitude: 38.6937451,
    longitude: -9.2054578,
  },
  jeronimos: {
    place: "Praça do Império, facing the Mosteiro dos Jerónimos",
    latitude: 38.697331,
    longitude: -9.205928,
  },
  comercio: { place: "Praça do Comércio", latitude: 38.707616, longitude: -9.13649 },
} as const satisfies Record<string, MissionAnchor>;

/** UTM easting/northing minus the Praça do Comércio origin, rounded to centimetres. */
const POSITIONS = {
  caisSodre: { x: -723, y: FIXTURE_ALTITUDE_Y, z: 83 },
  chiado: { x: -522.04, y: FIXTURE_ALTITUDE_Y, z: -331.92 },
  alfragide: { x: -7250, y: FIXTURE_ALTITUDE_Y, z: -2834 },
  marques: { x: -1180.08, y: FIXTURE_ALTITUDE_Y, z: -1997.46 },
  rossio: { x: -251.95, y: FIXTURE_ALTITUDE_Y, z: -697.69 },
  monsanto: { x: -4647.39, y: FIXTURE_ALTITUDE_Y, z: -2492.15 },
  serafina: { x: -3950.81, y: FIXTURE_ALTITUDE_Y, z: -3101.05 },
  ponte: { x: -3668, y: FIXTURE_ALTITUDE_Y, z: 841.01 },
  alcantara: { x: -4654, y: FIXTURE_ALTITUDE_Y, z: 275 },
  belem: { x: -6809, y: FIXTURE_ALTITUDE_Y, z: 1728.01 },
  torreBelem: { x: -6845, y: FIXTURE_ALTITUDE_Y, z: 1686 },
  padrao: { x: -6000, y: FIXTURE_ALTITUDE_Y, z: 1528 },
  jeronimos: { x: -6040, y: FIXTURE_ALTITUDE_Y, z: 1130 },
  comercio: { x: 0, y: FIXTURE_ALTITUDE_Y, z: 0 },
} as const satisfies Record<string, Vec3>;

function text(pt: string, en: string): LocalizedText {
  return { "pt-PT": pt, en };
}

function createBrief(input: BriefInput): MissionBrief {
  const anchors: Record<string, MissionAnchor> = {};
  const objectives: MissionObjective[] = input.objectives.map((objective) => {
    anchors[objective.id] = objective.anchor;
    return {
      id: objective.id,
      type: objective.type,
      label: objective.label,
      position: objective.position,
      radiusM: objective.radiusM,
      ...(objective.timeLimitSeconds !== undefined
        ? { timeLimitSeconds: objective.timeLimitSeconds }
        : {}),
      ...(objective.targetId !== undefined ? { targetId: objective.targetId } : {}),
    };
  });

  return {
    mission: {
      schemaVersion: 1,
      id: input.id,
      title: input.title,
      description: input.description,
      objectives,
      rewardEur: input.rewardEur,
    },
    anchors,
    integration: "pending-real-map",
    notes: input.notes,
  };
}

const BRIEFS: readonly MissionBrief[] = [
  createBrief({
    id: "taxi-cais-chiado",
    title: text("Corrida de táxi: Cais do Sodré a Chiado", "Taxi fare: Cais do Sodré to Chiado"),
    description: text(
      "Leve o passageiro e chegue ao Chiado dentro do tempo.",
      "Carry the passenger and reach Chiado before time runs out.",
    ),
    rewardEur: 14,
    objectives: [
      {
        id: "pickup-cais-sodre",
        type: "pickup",
        label: text(
          "Recolher o passageiro no Cais do Sodré",
          "Pick up the passenger at Cais do Sodré",
        ),
        anchor: PLACES.caisSodre,
        position: POSITIONS.caisSodre,
        radiusM: 25,
      },
      {
        id: "dropoff-chiado",
        type: "deliver",
        label: text("Deixar o passageiro no Chiado", "Drop the passenger off in Chiado"),
        anchor: PLACES.chiado,
        position: POSITIONS.chiado,
        radiusM: 20,
        timeLimitSeconds: 300,
      },
    ],
    notes:
      "Short taxi fare verified end to end with fixture events. Anchors are real streets; y and " +
      "radii are provisional until roads and terrain land.",
  }),
  createBrief({
    id: "delivery-alfragide-baixa",
    title: text("Entrega: Alfragide a Baixa", "Delivery: Alfragide to Baixa"),
    description: text(
      "Recolha a encomenda em Alfragide, passe pelo Marquês e entregue no Rossio.",
      "Collect the parcel in Alfragide, pass Marquês de Pombal and deliver it at Rossio.",
    ),
    rewardEur: 85,
    objectives: [
      {
        id: "collect-alfragide",
        type: "pickup",
        label: text("Recolher a encomenda em Alfragide", "Collect the parcel in Alfragide"),
        anchor: PLACES.alfragide,
        position: POSITIONS.alfragide,
        radiusM: 35,
      },
      {
        id: "checkpoint-marques",
        type: "checkpoint",
        label: text("Passar no Marquês de Pombal", "Pass through Marquês de Pombal"),
        anchor: PLACES.marques,
        position: POSITIONS.marques,
        radiusM: 45,
      },
      {
        id: "deliver-baixa",
        type: "deliver",
        label: text("Entregar a encomenda no Rossio", "Deliver the parcel at Rossio"),
        anchor: PLACES.rossio,
        position: POSITIONS.rossio,
        radiusM: 30,
        timeLimitSeconds: 900,
      },
    ],
    notes:
      "The second verified route: Alfragide → Marquês → Baixa with an ordered checkpoint. " +
      "Road distances and drive time need the integrated road graph.",
  }),
  createBrief({
    id: "race-monsanto-loop",
    title: text("Corrida no Monsanto", "Monsanto race"),
    description: text(
      "Ligue o cronómetro, suba ao Alto da Serafina e regresse ao miradouro.",
      "Start the clock, climb to Alto da Serafina and return to the viewpoint.",
    ),
    rewardEur: 120,
    objectives: [
      {
        id: "race-start-monsanto",
        type: "checkpoint",
        label: text("Partida no miradouro do Monsanto", "Start at the Monsanto viewpoint"),
        anchor: PLACES.monsanto,
        position: POSITIONS.monsanto,
        radiusM: 35,
      },
      {
        id: "race-serafina",
        type: "checkpoint",
        label: text("Checkpoint no Alto da Serafina", "Checkpoint at Alto da Serafina"),
        anchor: PLACES.serafina,
        position: POSITIONS.serafina,
        radiusM: 40,
        timeLimitSeconds: 150,
      },
      {
        id: "race-finish-monsanto",
        type: "checkpoint",
        label: text("Regressar ao miradouro do Monsanto", "Return to the Monsanto viewpoint"),
        anchor: PLACES.monsanto,
        position: POSITIONS.monsanto,
        radiusM: 35,
        timeLimitSeconds: 150,
      },
    ],
    notes:
      "Timed checkpoint chain. Route shape, terrain-following heights and checkpoint visuals " +
      "depend on W03/W04.",
  }),
  createBrief({
    id: "chase-ponte-25-abril",
    title: text("Fuga na Ponte 25 de Abril", "Chase on the 25 de Abril bridge"),
    description: text(
      "Saia da ponte, atravesse Alcântara e desapareça perto de Belém.",
      "Leave the bridge, cut through Alcântara and disappear near Belém.",
    ),
    rewardEur: 150,
    objectives: [
      {
        id: "escape-ponte",
        type: "escape",
        label: text("Escapar da cabeceira da ponte", "Escape the bridgehead"),
        anchor: PLACES.ponte,
        position: POSITIONS.ponte,
        radiusM: 60,
      },
      {
        id: "checkpoint-alcantara",
        type: "checkpoint",
        label: text("Atravessar Alcântara", "Cut through Alcântara"),
        anchor: PLACES.alcantara,
        position: POSITIONS.alcantara,
        radiusM: 70,
      },
      {
        id: "escape-belem",
        type: "escape",
        label: text("Desaparecer em Belém", "Disappear in Belém"),
        anchor: PLACES.belem,
        position: POSITIONS.belem,
        radiusM: 70,
      },
    ],
    notes:
      "Pursuit pacing is engineered by the fictional wanted system, not by this mission data. " +
      "Ramp and deck placement depend on the 25 de Abril road data.",
  }),
  createBrief({
    id: "photo-tour-belem",
    title: text("Rota fotográfica em Belém", "Belém photo tour"),
    description: text(
      "Fotografe a Torre de Belém, o Padrão, os Jerónimos e a Praça do Comércio.",
      "Photograph Belém Tower, the Monument to the Discoveries, Jerónimos and Praça do Comércio.",
    ),
    rewardEur: 60,
    objectives: [
      {
        id: "photo-torre-belem",
        type: "photograph",
        label: text("Fotografar a Torre de Belém", "Photograph Belém Tower"),
        anchor: PLACES.torreBelem,
        position: POSITIONS.torreBelem,
        radiusM: 45,
        targetId: "torre-belem",
      },
      {
        id: "photo-padrao",
        type: "photograph",
        label: text(
          "Fotografar o Padrão dos Descobrimentos",
          "Photograph the Monument to the Discoveries",
        ),
        anchor: PLACES.padrao,
        position: POSITIONS.padrao,
        radiusM: 40,
        targetId: "padrao-descobrimentos",
      },
      {
        id: "photo-jeronimos",
        type: "photograph",
        label: text("Fotografar o Mosteiro dos Jerónimos", "Photograph Jerónimos Monastery"),
        anchor: PLACES.jeronimos,
        position: POSITIONS.jeronimos,
        radiusM: 45,
        targetId: "mosteiro-jeronimos",
      },
      {
        id: "photo-comercio",
        type: "photograph",
        label: text("Fotografar a Praça do Comércio", "Photograph Praça do Comércio"),
        anchor: PLACES.comercio,
        position: POSITIONS.comercio,
        radiusM: 60,
        targetId: "praca-comercio",
      },
    ],
    notes:
      "Photograph objectives need explicit photo events with a matching targetId. Landmark " +
      "meshes and camera framing are owned by W06/W13 and are not integrated here.",
  }),
];

export function createMissionBriefs(): readonly MissionBrief[] {
  return BRIEFS;
}

export function findMissionBrief(missionId: string): MissionBrief | undefined {
  return BRIEFS.find((brief) => brief.mission.id === missionId);
}

export const TAXI_MISSION_ID = "taxi-cais-chiado";
export const DELIVERY_MISSION_ID = "delivery-alfragide-baixa";
export const MONSANTO_RACE_MISSION_ID = "race-monsanto-loop";
export const BRIDGE_CHASE_MISSION_ID = "chase-ponte-25-abril";
export const PHOTO_TOUR_MISSION_ID = "photo-tour-belem";

/**
 * Deterministic fixture script for one mission: drive to each objective centre, take the photo
 * when the objective requires one, then simulate one second of travel. Timers are generous
 * enough that the script always completes.
 */
export function createPlaythroughEvents(mission: Mission): readonly GameplayEvent[] {
  const events: GameplayEvent[] = [];
  for (const objective of mission.objectives) {
    events.push({ kind: "move", position: objective.position });
    if (objective.type === "photograph") {
      events.push({ kind: "photo", targetId: objective.targetId });
    }
    events.push({ kind: "wait", seconds: 1 });
  }
  return events;
}
