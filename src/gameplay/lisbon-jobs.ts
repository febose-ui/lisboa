import { chapter, ground, miradouro, near, stage, text, tramStopAfter } from "./mission-kit";

/**
 * Jobs around Lisbon (R7 C11): repeatable side activities on real streets.
 * Fares need the vehicle from the rank (a taxi at Rossio, a tuk-tuk at the Sé);
 * the race, the 28E trial and the deliveries run against the clock; the photo
 * challenge and the azulejo hunt are on foot. All businesses are invented.
 */

/** Rank anchors; the parked vehicle is fitted to the nearest kerb when the tile loads. */
export const HIRE_RANKS = [
  { id: "rank-taxi-rossio", type: "taxi", anchor: { x: -253, z: -694 } },
  { id: "rank-tuktuk-se", type: "tuktuk", anchor: near(38.70985, -9.13357) },
] as const;

const rossio = ground(-253, -694);
const caisDoSodre = ground(-801, 269);
const se = near(38.70985, -9.13357);
const restauradores = near(38.71554, -9.14157);
const marques = near(38.72515, -9.15001);
const belemBakery = ground(-5809.5, 1123.7);
const arcade = ground(-8, -45);
const ribeira = ground(-854, 78.6);
const bairroAlto = ground(-771.2, -564.8);

export const LISBON_JOBS = [
  chapter(
    "fare-rossio-cais",
    text("Taxi fare: Rossio to Cais do Sodré", "Corrida de táxi: Rossio ao Cais do Sodré"),
    text(
      "Take the taxi waiting at the Rossio rank and get a hurried passenger to the ferry at Cais do Sodré.",
      "Pegue no táxi parado na praça do Rossio e leve um passageiro apressado ao barco no Cais do Sodré.",
    ),
    55,
    [
      stage(
        "rossio-rank",
        "pickup",
        rossio,
        40,
        text("Pick up the passenger at the Rossio rank", "Apanhe o passageiro na praça do Rossio"),
        { requirement: "taxi" },
      ),
      stage(
        "cais-ferry",
        "deliver",
        caisDoSodre,
        45,
        text("Drop them at the Cais do Sodré ferry", "Deixe-o no barco do Cais do Sodré"),
        { requirement: "taxi", timeout: 240 },
      ),
    ],
  ),
  chapter(
    "fare-tuktuk-graca",
    text("Tuk-tuk tour: Sé to Senhora do Monte", "Passeio de tuk-tuk: Sé à Senhora do Monte"),
    text(
      "Two visitors want the view everyone talks about. Take the tuk-tuk from the Sé, show them Portas do Sol on the way and finish at Senhora do Monte.",
      "Dois visitantes querem a vista de que toda a gente fala. Leve o tuk-tuk da Sé, mostre-lhes as Portas do Sol e acabe na Senhora do Monte.",
    ),
    70,
    [
      stage(
        "se-rank",
        "pickup",
        se,
        35,
        text(
          "Collect the visitors at the Sé in the tuk-tuk",
          "Apanhe os visitantes na Sé de tuk-tuk",
        ),
        { requirement: "tuktuk" },
      ),
      stage(
        "portas-do-sol",
        "checkpoint",
        miradouro("portas-do-sol"),
        40,
        text("Pass Portas do Sol", "Passe pelas Portas do Sol"),
        { requirement: "tuktuk", timeout: 180 },
      ),
      stage(
        "senhora-do-monte",
        "deliver",
        miradouro("senhora-do-monte"),
        45,
        text("Finish at Senhora do Monte", "Termine na Senhora do Monte"),
        { requirement: "tuktuk", timeout: 260 },
      ),
    ],
  ),
  chapter(
    "race-avenida",
    text("Street race: the Avenida sprint", "Corrida de rua: sprint da Avenida"),
    text(
      "Restauradores to the Marquês roundabout and back before the lights catch you. Any car will do.",
      "Dos Restauradores à rotunda do Marquês e de volta antes que os semáforos o apanhem. Serve qualquer carro.",
    ),
    90,
    [
      stage(
        "start",
        "checkpoint",
        restauradores,
        35,
        text("Line up at Restauradores", "Alinhe nos Restauradores"),
        { requirement: "drive" },
      ),
      stage("marques", "checkpoint", marques, 40, text("Round the Marquês", "Contorne o Marquês"), {
        requirement: "drive",
        timeout: 80,
      }),
      stage(
        "finish",
        "checkpoint",
        restauradores,
        35,
        text("Back to Restauradores", "Volte aos Restauradores"),
        { requirement: "drive", timeout: 80 },
      ),
    ],
  ),
  chapter(
    "trial-28e",
    text("Tram time trial: Graça to the Sé", "Contra-relógio no 28E: Graça à Sé"),
    text(
      "Catch the 28E at Graça towards Prazeres and stay aboard past Portas do Sol to the Sé, each leg against the clock.",
      "Apanhe o 28E na Graça para os Prazeres e fique a bordo pelas Portas do Sol até à Sé, cada troço contra o relógio.",
    ),
    60,
    [
      stage(
        "graca",
        "pickup",
        tramStopAfter("graca", 9000),
        30,
        text("Board the 28E to Prazeres at Graça", "Entre no 28E para os Prazeres na Graça"),
        { requirement: "tram", destination: "prazeres" },
      ),
      stage(
        "portas-do-sol",
        "checkpoint",
        tramStopAfter("portas-do-sol", 10000),
        32,
        text("Ride to Portas do Sol", "Siga até às Portas do Sol"),
        { requirement: "tram", timeout: 240 },
      ),
      stage(
        "se",
        "checkpoint",
        tramStopAfter("se", 11000),
        32,
        text("Ride on to the Sé", "Continue até à Sé"),
        { requirement: "tram", timeout: 180 },
      ),
    ],
  ),
  chapter(
    "photo-miradouros",
    text("Photo challenge: three miradouros", "Desafio fotográfico: três miradouros"),
    text(
      "A postcard printer wants the city from three terraces: Santa Luzia, Senhora do Monte and São Pedro de Alcântara.",
      "Uma gráfica de postais quer a cidade vista de três terraços: Santa Luzia, Senhora do Monte e São Pedro de Alcântara.",
    ),
    75,
    [
      stage(
        "santa-luzia",
        "photograph",
        miradouro("santa-luzia"),
        30,
        text("Photograph the view from Santa Luzia", "Fotografe a vista de Santa Luzia"),
        { photoTarget: "view-santa-luzia", requirement: "walk" },
      ),
      stage(
        "senhora-do-monte",
        "photograph",
        miradouro("senhora-do-monte"),
        30,
        text("Photograph the view from Senhora do Monte", "Fotografe a vista da Senhora do Monte"),
        { photoTarget: "view-senhora-do-monte", requirement: "walk" },
      ),
      stage(
        "sao-pedro",
        "photograph",
        miradouro("sao-pedro-de-alcantara"),
        30,
        text(
          "Photograph the view from São Pedro de Alcântara",
          "Fotografe a vista de São Pedro de Alcântara",
        ),
        { photoTarget: "view-sao-pedro-de-alcantara", requirement: "walk" },
      ),
    ],
  ),
  chapter(
    "azulejo-hunt-alfama",
    text("Azulejo hunt: the lanes of Alfama", "Caça ao azulejo: as vielas de Alfama"),
    text(
      "A collector heard of four loose tiles hidden in Alfama’s lanes. Find them on foot; the clues lead from the Chafariz de Dentro up to Santo Estêvão.",
      "Um colecionador ouviu falar de quatro azulejos soltos nas vielas de Alfama. Encontre-os a pé; as pistas sobem do Chafariz de Dentro a Santo Estêvão.",
    ),
    80,
    [
      stage(
        "tile-chafariz",
        "pickup",
        ground(737, -423.3),
        12,
        text("A tile off Rua de São Pedro", "Um azulejo junto à Rua de São Pedro"),
        { requirement: "walk" },
      ),
      stage(
        "tile-sao-miguel",
        "pickup",
        ground(614.6, -406.7),
        12,
        text("One on Rua de São Miguel", "Um na Rua de São Miguel"),
        { requirement: "walk" },
      ),
      stage(
        "tile-sao-rafael",
        "pickup",
        ground(565.9, -330),
        12,
        text("One near Largo de São Rafael", "Um junto ao Largo de São Rafael"),
        { requirement: "walk" },
      ),
      stage(
        "tile-santo-estevao",
        "pickup",
        ground(682, -487.2),
        12,
        text("The last below Santo Estêvão", "O último por baixo de Santo Estêvão"),
        { requirement: "walk" },
      ),
    ],
  ),
  chapter(
    "delivery-belem-pastries",
    text(
      "Delivery: pastries from Belém to the Praça",
      "Entrega: pastéis de nata de Belém para a Praça",
    ),
    text(
      "A café in the Praça arcades ran out. Collect a box from a Belém bakery and bring it to the arcade while it is still warm.",
      "Um café das arcadas da Praça ficou sem pastéis. Recolha uma caixa numa pastelaria de Belém e leve-a às arcadas ainda quente.",
    ),
    65,
    [
      stage(
        "bakery",
        "pickup",
        belemBakery,
        30,
        text("Collect the box in Belém", "Recolha a caixa em Belém"),
      ),
      stage(
        "arcade",
        "deliver",
        arcade,
        30,
        text("Deliver it to the Praça arcade", "Entregue-a nas arcadas da Praça"),
        { timeout: 420 },
      ),
    ],
  ),
  chapter(
    "delivery-market-bairro-alto",
    text("Delivery: market to Bairro Alto", "Entrega: do mercado ao Bairro Alto"),
    text(
      "A Bairro Alto kitchen needs fish from the riverside market before the evening rush. Drive it up the hill and carry it the last stretch.",
      "Uma cozinha do Bairro Alto precisa de peixe do mercado da Ribeira antes do jantar. Leve-o de carro pela colina acima e a pé no fim.",
    ),
    50,
    [
      stage(
        "market",
        "pickup",
        ribeira,
        35,
        text("Load the fish at the riverside market", "Carregue o peixe no mercado da Ribeira"),
        { requirement: "drive" },
      ),
      stage(
        "kitchen",
        "deliver",
        bairroAlto,
        30,
        text("Carry it to the kitchen on Rua da Barroca", "Leve-o à cozinha na Rua da Barroca"),
        // The last stretch is a pedestrian lane: park and carry the crate in.
        { timeout: 200 },
      ),
    ],
  ),
] as const;
