import { LOW_TIDE } from "./low-tide";
import { bridgeAlignment } from "../world/landmarks/lisbon/bridge";
import {
  chapter,
  ground,
  near,
  stage,
  type StoryRule,
  text,
  tramStop,
  miradouro,
  type MissionFrame,
} from "./mission-kit";
import { GARAGE_ANCHORS } from "./garages";
import { LISBON_JOBS } from "./lisbon-jobs";
import type { LocalizedText, MissionObjective } from "../contracts";
import type { GameplaySystem } from "./runtime";

export type { MissionFrame } from "./mission-kit";

const quay = ground(-801, 326);
const cacilhas = ground(-985, 2150);
const calhariz = ground(-752.4, -347.7);
const conceicao = ground(-208, -176);
const alfama = near(38.71156, -9.13061);
const saoVicente = near(38.71487, -9.12943);
const belem = near(38.69179, -9.21604);
const padrao = near(38.69435, -9.20554);
const santaCatarina = near(38.70917, -9.14752);
const graca = near(38.71645, -9.13232);
const martimMoniz = near(38.71625, -9.13605);
const chafarizDeDentro = near(38.71118, -9.12807);
const fadoHouse = ground(639.3, -401.9);
const portasDoSol = miradouro("portas-do-sol");

const bridge = bridgeAlignment();
const bridgeRace = [80, 650, bridge.northTower, bridge.southTower, bridge.length - 48];
const bridgeStages = bridgeRace.map((distance, index) => {
  const { position, normal } = bridge.frame(distance);
  // Middle southbound lane, between the paint at 3.8 m and 7.3 m.
  const gate = { x: position.x + normal.x * 5.55, y: position.y, z: position.z + normal.z * 5.55 };
  return stage(
    `bridge-gate-${index + 1}`,
    "checkpoint",
    gate,
    20,
    text(
      `Pass bridge gate ${index + 1} of ${bridgeRace.length}`,
      `Passe o pórtico ${index + 1} de ${bridgeRace.length}`,
    ),
    { requirement: "drive", heightToleranceM: 4, timeout: index === 0 ? undefined : 105 },
  );
});

export const LISBON_STORY = [
  chapter(
    "dispatch-at-dawn",
    text("Dispatch at Dawn", "Entrega ao Amanhecer"),
    text(
      "Inês needs a duplicate harbour manifest. Collect her envelope and take it to the print shop in Chiado.",
      "A Inês precisa de uma cópia do manifesto do porto. Leve o envelope à tipografia no Chiado.",
    ),
    75,
    [
      stage(
        "envelope",
        "pickup",
        ground(-8, -45),
        12,
        text("Collect Inês’s envelope by the arch", "Recolha o envelope da Inês junto ao arco"),
        { requirement: "walk" },
      ),
      stage(
        "printshop",
        "deliver",
        ground(-530, -345),
        25,
        text("Deliver the envelope in Chiado", "Entregue o envelope no Chiado"),
        { timeout: 220 },
      ),
    ],
  ),
  chapter(
    "baixa-getaway",
    text("The Baixa Getaway", "Fuga pela Baixa"),
    text(
      "Someone followed the messenger. Take a car out of Baixa and bring the duplicate to the overlook after the search clears.",
      "Seguiram o estafeta. Saia da Baixa de carro e leve a cópia ao miradouro quando terminar a busca.",
    ),
    150,
    [
      stage(
        "departure",
        "checkpoint",
        conceicao,
        60,
        text("Bring a car to Rua da Conceição", "Leve um carro à Rua da Conceição"),
        { requirement: "drive" },
      ),
      stage(
        "getaway",
        "escape",
        santaCatarina,
        45,
        text(
          "Lose the police and reach Santa Catarina",
          "Despiste a polícia e vá até Santa Catarina",
        ),
        { requirement: "escape", alert: 0.5, timeout: 240 },
      ),
    ],
  ),
  chapter(
    "yellow-line",
    text("The Yellow Line", "A Linha Amarela"),
    text(
      "The man with the depot key is on the 28E. Get aboard at Calhariz and follow him to the Sé.",
      "O homem com a chave do armazém vai no 28E. Entre no Calhariz e siga-o até à Sé.",
    ),
    115,
    [
      stage(
        "calhariz",
        "pickup",
        calhariz,
        25,
        text(
          "Board the 28E towards Martim Moniz at Calhariz",
          "Entre no 28E para o Martim Moniz no Calhariz",
        ),
        { requirement: "tram", destination: "martim-moniz" },
      ),
      stage(
        "se",
        "checkpoint",
        tramStop("se"),
        32,
        text("Stay on the 28E until the Sé", "Fique no 28E até à Sé"),
        { requirement: "tram", timeout: 450 },
      ),
      stage(
        "key",
        "deliver",
        tramStop("se"),
        40,
        text("Alight and collect the depot key", "Saia e recolha a chave do armazém"),
        { requirement: "walk", timeout: 45 },
      ),
    ],
  ),
  chapter(
    "april-crossing",
    text("April Crossing", "Travessia de Abril"),
    text(
      "Amélia bet that the old hatchback would stall before Almada. Prove her wrong at the bridge gates.",
      "A Amélia apostou que o carro velho não chegava a Almada. Prove o contrário entre os pórticos.",
    ),
    190,
    bridgeStages,
  ),
  chapter(
    "proof-in-belem",
    text("Proof in Belém", "Provas em Belém"),
    text(
      "A comparison of two waterfront photographs will show which cargo entered the wrong dock.",
      "Duas fotografias da frente ribeirinha revelam a carga que entrou na doca errada.",
    ),
    120,
    [
      stage(
        "tower-photo",
        "photograph",
        belem,
        48,
        text("Photograph the Belém Tower", "Fotografe a Torre de Belém"),
        { photoTarget: "belem-tower", requirement: "walk" },
      ),
      stage(
        "padrao-photo",
        "photograph",
        padrao,
        50,
        text("Photograph the Padrão from the waterfront", "Fotografe o Padrão junto ao rio"),
        { photoTarget: "padrao", requirement: "walk" },
      ),
    ],
  ),
  chapter(
    "quiet-delivery",
    text("A Quiet Delivery", "Entrega Discreta"),
    text(
      "Take the photographs up through Alfama. Inês wants the square to stay quiet.",
      "Leve as fotografias por Alfama. A Inês quer que o largo fique sossegado.",
    ),
    135,
    [
      stage(
        "watch",
        "checkpoint",
        alfama,
        35,
        text("Take cover by a wall near Santa Luzia", "Abrigue-se junto a um muro em Santa Luzia"),
        { requirement: "cover" },
      ),
      stage(
        "hand-off",
        "deliver",
        saoVicente,
        40,
        text("Walk the photographs to São Vicente", "Leve as fotografias a pé até São Vicente"),
        { requirement: "quiet", timeout: 210 },
      ),
    ],
  ),
  chapter(
    "last-ferry",
    text("The Last Ferry", "O Último Barco"),
    text(
      "The dock foreman identified the prints. Cross the Tagus before the search reaches the pier.",
      "O encarregado reconheceu as fotografias. Atravesse o Tejo antes de a busca chegar ao cais.",
    ),
    170,
    [
      stage(
        "pier",
        "reach",
        quay,
        30,
        text("Reach the Cais do Sodré ferry pier", "Vá até ao cais fluvial do Cais do Sodré"),
        { requirement: "walk" },
      ),
      stage(
        "ferry",
        "checkpoint",
        quay,
        108,
        text("Board the Cacilhas ferry", "Embarque no barco para Cacilhas"),
        { requirement: "ferry", destination: "cacilhas", alert: 0.42, timeout: 240 },
      ),
      stage(
        "cacilhas",
        "escape",
        cacilhas,
        60,
        text(
          "Disembark in Cacilhas after the search clears",
          "Desembarque em Cacilhas quando terminar a busca",
        ),
        { requirement: "walk", timeout: 330 },
      ),
    ],
  ),
  chapter(
    "the-open-ledger",
    text("The Open Ledger", "O Manifesto Aberto"),
    text(
      "Bring the real manifest back to Lisbon. Inês will hand it over where the whole city can see.",
      "Traga o manifesto verdadeiro de volta a Lisboa. A Inês vai entregá-lo à vista de toda a cidade.",
    ),
    290,
    [
      stage(
        "manifest",
        "pickup",
        quay,
        34,
        text("Collect the manifest at Cais do Sodré", "Recolha o manifesto no Cais do Sodré"),
        { requirement: "walk" },
      ),
      stage(
        "rossio",
        "checkpoint",
        ground(-253, -694),
        55,
        text(
          "Drive through Rossio with the manifest",
          "Passe pelo Rossio de carro com o manifesto",
        ),
        { requirement: "drive", alert: 0.52, timeout: 230 },
      ),
      stage(
        "lookout",
        "escape",
        graca,
        48,
        text(
          "Lose the police and meet Inês at Graça",
          "Despiste a polícia e encontre a Inês na Graça",
        ),
        { requirement: "escape", timeout: 280 },
      ),
    ],
  ),
  chapter(
    "a-new-coat",
    text("A New Coat", "Pintura Nova"),
    text(
      "Every patrol in the Baixa knows Rui’s hatchback by now. Drive it past Martim Moniz, then get it repainted at Pinturas Martim before anyone reads the plate.",
      "Todas as patrulhas da Baixa já conhecem o carro do Rui. Passe pelo Martim Moniz e mande-o pintar na Pinturas Martim antes que alguém leia a matrícula.",
    ),
    160,
    [
      stage(
        "martim-moniz",
        "checkpoint",
        martimMoniz,
        45,
        text("Drive through Martim Moniz", "Passe de carro pelo Martim Moniz"),
        { requirement: "drive", alert: 0.5, timeout: 200 },
      ),
      stage(
        "repaint",
        "escape",
        GARAGE_ANCHORS["oficina-mouraria"],
        // The door is fitted within 90 m of the anchor; the bay sits a lane out.
        110,
        text(
          "Lose the description: repaint the car at Pinturas Martim",
          "Perca a descrição: pinte o carro na Pinturas Martim",
        ),
        { requirement: "escape", timeout: 300 },
      ),
    ],
  ),
  chapter(
    "fado-at-midnight",
    text("Fado at Midnight", "Fado à Meia-Noite"),
    text(
      "Inês’s cousin sings in a small fado house below the castle and kept a copy of the ledger. Walk in quietly, and leave by the lanes before the street wakes up.",
      "A prima da Inês canta numa pequena casa de fado por baixo do castelo e guardou uma cópia do manifesto. Entre em silêncio e saia pelas vielas antes que a rua acorde.",
    ),
    180,
    [
      stage(
        "chafariz",
        "reach",
        chafarizDeDentro,
        30,
        text("Meet her at Chafariz de Dentro", "Encontre-a no Chafariz de Dentro"),
        { requirement: "walk" },
      ),
      stage(
        "fado-house",
        "pickup",
        fadoHouse,
        22,
        text(
          "Walk calmly to the fado house on Rua de São Miguel",
          "Vá com calma até à casa de fado na Rua de São Miguel",
        ),
        { requirement: "quiet", timeout: 150 },
      ),
      stage(
        "portas-do-sol",
        "escape",
        portasDoSol,
        40,
        text(
          "Climb to Portas do Sol and lose anyone following",
          "Suba às Portas do Sol e despiste quem o segue",
        ),
        { requirement: "escape", alert: 0.3, timeout: 240 },
      ),
    ],
  ),
  ...LOW_TIDE,
] as const;

const rules = new Map(
  [...LISBON_STORY, ...LISBON_JOBS].map(({ mission, rules }) => [mission.id, rules]),
);
const tiles = [
  { id: "azulejo-arcades", position: ground(-40, -8), name: "Praça arcades" },
  { id: "azulejo-santa-luzia", position: ground(513.9, -440.8), name: "Santa Luzia" },
  { id: "azulejo-chiado", position: ground(-507, -346.3), name: "Chiado" },
  { id: "azulejo-belem", position: near(38.69198, -9.21498), name: "Belém" },
  { id: "azulejo-graca", position: ground(350.1, -977.6), name: "Graça" },
  // R7 C11: three more hidden in plain sight.
  { id: "azulejo-mouraria", position: near(38.71557, -9.13456), name: "Mouraria" },
  { id: "azulejo-bairro-alto", position: ground(-767.8, -536.7), name: "Bairro Alto" },
  { id: "azulejo-cais-sodre", position: near(38.70661, -9.14389), name: "Cais do Sodré" },
] as const;

export const AZULEJO_TILES = tiles;

export function missionRule(missionId: string | null, objectiveId: string): StoryRule {
  if (missionId === "taxi-cais-chiado") return { requirement: "taxi" };
  if (missionId === "race-monsanto-loop") return { requirement: "drive" };
  if (missionId === "chase-ponte-25-abril" && objectiveId !== "checkpoint-alcantara")
    return { requirement: "escape", ...(objectiveId === "escape-ponte" ? { alert: 0.4 } : {}) };
  return (missionId && rules.get(missionId)?.get(objectiveId)) || {};
}

export function meetsMissionRule(
  rule: StoryRule,
  objective: MissionObjective,
  frame: MissionFrame,
  wantedLevel: number,
) {
  if (rule.destination && frame.destination !== rule.destination) return false;
  if (
    rule.heightToleranceM !== undefined &&
    (!frame.onDeck || Math.abs(frame.position.y - objective.position.y) > rule.heightToleranceM)
  )
    return false;
  switch (rule.requirement) {
    case undefined:
      return true;
    case "cover":
      return frame.mode === "walk" && frame.covering === true;
    case "quiet":
      return frame.mode === "walk" && !frame.sprinting;
    case "escape":
      return wantedLevel === 0;
    case "drive":
      return frame.mode === "drive" || frame.mode === "taxi" || frame.mode === "tuktuk";
    default:
      return frame.mode === rule.requirement && (objective.type !== "escape" || wantedLevel === 0);
  }
}

/** What the current objective still waits for, once the player is at its marker. A hired
 * vehicle is named from the start, because its rank can be across town. */
export function missingRequirement(
  rule: StoryRule,
  objective: MissionObjective,
  frame: MissionFrame,
  wantedLevel: number,
): LocalizedText | undefined {
  if (rule.requirement === "taxi" && frame.mode !== "taxi")
    return text("needs the taxi from the Rossio rank", "precisa do táxi da praça do Rossio");
  if (rule.requirement === "tuktuk" && frame.mode !== "tuktuk")
    return text("needs the tuk-tuk from the Sé", "precisa do tuk-tuk da Sé");
  const { x, z } = objective.position;
  if (
    Math.hypot(x - frame.position.x, z - frame.position.z) > objective.radiusM ||
    meetsMissionRule(rule, objective, frame, wantedLevel)
  )
    return undefined;
  if (rule.requirement === "escape" || (objective.type === "escape" && wantedLevel > 0))
    return text("lose the police", "despiste a polícia");
  if (rule.requirement === "drive") return text("come by car", "venha de carro");
  if (rule.requirement === "cover" && frame.mode === "walk")
    return text("take cover against a wall", "abrigue-se junto a uma parede");
  if (rule.requirement === "quiet" && frame.mode === "walk")
    return text("walk, do not run", "ande, não corra");
  if (["walk", "cover", "quiet"].includes(rule.requirement ?? "") && frame.mode !== "walk")
    return text("continue on foot", "vá a pé");
  return undefined;
}

export function updateStoryObjective(system: GameplaySystem, frame: MissionFrame) {
  const { objective, missionId, wanted } = system.snapshot;
  if (
    objective &&
    meetsMissionRule(missionRule(missionId, objective.id), objective, frame, wanted.level)
  )
    return system.updatePosition(frame.position);
  return { kind: "none" } as const;
}
