import type { LocalizedText, Mission } from "../contracts";
import { chapter, ground, near, stage, text, tramStopAfter } from "./mission-kit";

// Low Tide is an independent serial so an existing save can begin at the bakery.
// Keep the objective IDs stable across routes and saves.
const bakery = ground(-5809.5, 1123.7);
const compass = near(38.69435, -9.20554);
const dock = near(38.70067, -9.17379);
const press = ground(-530, -345);
const archive = ground(-5809.5, 1123.7);
const bairro = ground(-771.2, -564.8);
const pier = ground(-801, 269);
const rossio = ground(-253, -694);
const market = ground(-854, 78.6);

export const LOW_TIDE = [
  chapter(
    "carbon-copy",
    text("Carbon Copy", "Papel químico"),
    text(
      "A baker in Belém found a second bill under the flour sacks. Inês wants the mark on it matched against the compass rose.",
      "Uma padeira de Belém encontrou uma segunda fatura debaixo dos sacos de farinha. A Inês quer comparar a marca com a rosa dos ventos.",
    ),
    95,
    [
      stage(
        "bill",
        "pickup",
        bakery,
        30,
        text(
          "Collect the duplicate at the Belém bakery",
          "Recolha o duplicado na pastelaria de Belém",
        ),
        { requirement: "walk" },
      ),
      stage(
        "rose",
        "photograph",
        compass,
        54,
        text(
          "Photograph the compass rose by the Padrão",
          "Fotografe a rosa dos ventos junto ao Padrão",
        ),
        { requirement: "walk", photoTarget: "compass-rose" },
      ),
    ],
  ),
  chapter(
    "ink-or-ash",
    text("Ink or Ash", "Tinta ou cinza"),
    text(
      "A printer is waiting in Alcântara. His proof names the night crew. Choose who keeps the only surviving copy.",
      "Um tipógrafo espera em Alcântara. A prova identifica o turno da noite. Escolha quem guarda o único exemplar.",
    ),
    145,
    [
      stage(
        "imprint",
        "pickup",
        dock,
        55,
        text(
          "Pick up the proof by car at the Alcântara docks",
          "Recolha a prova de carro nas docas de Alcântara",
        ),
        { requirement: "drive" },
      ),
      stage(
        "custody",
        "deliver",
        press,
        32,
        text("Take the proof to the Chiado press", "Leve a prova à tipografia do Chiado"),
        { timeout: 320 },
      ),
    ],
  ),
  chapter(
    "blue-ticket",
    text("The Blue Ticket", "O bilhete azul"),
    text(
      "The punch on a tram ticket matches the mark. Follow the conductor from Graça and recover his notebook in Alfama.",
      "O furo num bilhete de elétrico coincide com a marca. Siga o revisor da Graça e recupere o caderno em Alfama.",
    ),
    130,
    [
      stage(
        "graca",
        "pickup",
        tramStopAfter("graca", 9000),
        36,
        text("Board the 28E towards Prazeres at Graça", "Entre no 28E para os Prazeres na Graça"),
        { requirement: "tram", destination: "prazeres" },
      ),
      stage(
        "balcony",
        "checkpoint",
        tramStopAfter("portas-do-sol", 9000),
        38,
        text("Watch the doors at Portas do Sol", "Vigie as portas nas Portas do Sol"),
        { requirement: "tram", timeout: 310 },
      ),
      stage(
        "notebook",
        "deliver",
        tramStopAfter("se", 9000),
        44,
        text("Step off at Sé and collect the notebook", "Saia na Sé e recolha o caderno"),
        { requirement: "walk", timeout: 290 },
      ),
    ],
  ),
  chapter(
    "behind-the-shutters",
    text("Behind the Shutters", "Por trás das portadas"),
    text(
      "A night porter in Bairro Alto copied the last page. A private buyer offers cash for the negatives. Inês asks for the originals.",
      "Um porteiro do Bairro Alto copiou a última página. Um comprador oferece dinheiro pelos negativos. A Inês pede os originais.",
    ),
    155,
    [
      stage(
        "porters-window",
        "pickup",
        bairro,
        36,
        text(
          "Walk quietly to the porter in Bairro Alto",
          "Caminhe discretamente até ao porteiro no Bairro Alto",
        ),
        { requirement: "quiet" },
      ),
      stage(
        "negatives",
        "deliver",
        market,
        40,
        text("Meet Inês by the Ribeira market", "Encontre a Inês junto ao Mercado da Ribeira"),
        { timeout: 210 },
      ),
    ],
  ),
  chapter(
    "parallel-wake",
    text("Parallel Wake", "Esteiras paralelas"),
    text(
      "The courier is leaving the quay in a yellow launch. Catch the Cacilhas ferry and photograph him as he draws level with the deck.",
      "O estafeta deixa o cais numa lancha amarela. Apanhe o barco para Cacilhas e fotografe-o quando passar ao lado do convés.",
    ),
    215,
    [
      stage(
        "quay",
        "reach",
        pier,
        30,
        text("Find the courier at Cais do Sodré", "Encontre o estafeta no Cais do Sodré"),
        { requirement: "walk" },
      ),
      stage(
        "boarding",
        "checkpoint",
        ground(-790, 345),
        118,
        text("Catch the ferry to Cacilhas", "Embarque no barco para Cacilhas"),
        { requirement: "ferry", destination: "cacilhas", timeout: 360 },
      ),
      stage(
        "yellow-launch",
        "photograph",
        ground(-820, 700),
        165,
        text(
          "Follow the yellow launch and photograph it from the ferry",
          "Siga a lancha amarela e fotografe-a do barco",
        ),
        { requirement: "ferry", destination: "cacilhas", photoTarget: "launch", timeout: 160 },
      ),
      stage(
        "south-bank",
        "deliver",
        ground(-985, 2150),
        60,
        text("Follow the courier ashore in Cacilhas", "Siga o estafeta até terra em Cacilhas"),
        { requirement: "walk", timeout: 290 },
      ),
    ],
  ),
  chapter(
    "morning-edition",
    text("The Morning Edition", "A edição da manhã"),
    text(
      "The photograph ties the courier to the bill. Return to Lisbon and decide where the story will live.",
      "A fotografia liga o estafeta à fatura. Regresse a Lisboa e descubra onde ficará esta história.",
    ),
    250,
    [
      stage(
        "witness",
        "pickup",
        pier,
        40,
        text(
          "Return to Cais do Sodré and meet Inês",
          "Regresse ao Cais do Sodré e encontre a Inês",
        ),
        { requirement: "walk" },
      ),
      stage(
        "print-run",
        "checkpoint",
        rossio,
        50,
        text(
          "Drive the signed statement to Rossio",
          "Leve a declaração assinada de carro ao Rossio",
        ),
        { requirement: "drive", timeout: 250 },
      ),
      stage(
        "destination",
        "deliver",
        press,
        36,
        text(
          "Deliver the article to the Chiado press",
          "Entregue o artigo na tipografia do Chiado",
        ),
        { requirement: "walk", timeout: 480 },
      ),
    ],
  ),
] as const;

export const STORY_CHOICES: Readonly<Record<string, readonly [LocalizedText, LocalizedText]>> = {
  "ink-or-ash": [
    text("Print the names in Chiado", "Publique os nomes no Chiado"),
    text("Seal the proof in Belém", "Guarde a prova em Belém"),
  ],
  "behind-the-shutters": [
    text("Trust Inês at the market", "Confie na Inês no mercado"),
    text("Sell in Rossio · +€60", "Venda no Rossio · +60 €"),
  ],
};

export const choiceKey = (id: string) => "low-tide:" + id;

export function resolveStory(mission: Mission, stats: ReadonlyMap<string, number>): Mission {
  const sealed = stats.get(choiceKey("ink-or-ash")) === 1;
  const sold = stats.get(choiceKey("behind-the-shutters")) === 1;
  const objectives = mission.objectives.slice();
  if (mission.id === "ink-or-ash" && sealed) {
    objectives[1] = {
      ...objectives[1]!,
      position: archive,
      label: text("Hide the proof with the Belém baker", "Esconda a prova com a padeira de Belém"),
    };
  } else if (mission.id === "behind-the-shutters" && sold) {
    objectives[1] = {
      ...objectives[1]!,
      position: rossio,
      label: text(
        "Sell the negatives to the buyer in Rossio",
        "Venda os negativos ao comprador no Rossio",
      ),
    };
    return { ...mission, objectives, rewardEur: mission.rewardEur + 60 };
  } else if (mission.id === "morning-edition") {
    if (sold)
      objectives[1] = {
        ...objectives[1]!,
        position: dock,
        label: text(
          "Drive to Alcântara for a replacement print",
          "Vá de carro a Alcântara buscar outra cópia",
        ),
      };
    if (sealed)
      objectives[2] = {
        ...objectives[2]!,
        position: archive,
        label: text("Return the anonymous account to Belém", "Devolva o relato anónimo em Belém"),
      };
    return { ...mission, objectives, rewardEur: mission.rewardEur + (sold ? 0 : 95) };
  } else return mission;
  return { ...mission, objectives };
}

/** Each narrative has its own entry chapter. Jobs and activities are always free to select. */
export function storyLocks(story: readonly Mission[]) {
  const locks = new Map<string, Mission>();
  for (const [i, mission] of story.entries()) {
    if (i === 0 || mission.id === "a-new-coat" || mission.id === LOW_TIDE[0].mission.id) continue;
    locks.set(mission.id, story[i - 1]!);
  }
  return locks;
}
