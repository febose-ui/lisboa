import { clamp, clamp01, createRandom } from "./random";
import type { RandomSource } from "./random";

export type RadioSegmentKind = "song" | "ad" | "dj";

export type RadioVoice =
  "lead" | "pad" | "bass" | "bell" | "kick" | "snare" | "hat" | "pluck" | "brass";

export interface RadioNote {
  /** Absolute context time in seconds. */
  readonly at: number;
  readonly midi: number;
  readonly duration: number;
  readonly voice: RadioVoice;
  /** Linear gain in [0, 1]. */
  readonly gain: number;
}

export interface RadioSegment {
  readonly id: string;
  readonly kind: RadioSegmentKind;
  readonly title: string;
  readonly startsAt: number;
  readonly endsAt: number;
  /** Spoken/printed station copy. The demo shows these lines as the program airs. */
  readonly lines: readonly string[];
  readonly host: string;
  readonly notes: readonly RadioNote[];
}

export interface RadioStationMeta {
  readonly id: string;
  readonly name: string;
  readonly frequencyMhz: number;
  readonly tagline: string;
}

export type RadioMusicStyle = "synthpop" | "fado" | "festa";

export interface RadioSong {
  readonly title: string;
  readonly bpm: number;
  readonly seedSalt: string;
}

export interface RadioAd {
  readonly title: string;
  readonly lines: readonly string[];
}

/** Everything that makes one original procedural station sound and sound like itself. */
export interface RadioStationConfig {
  readonly meta: RadioStationMeta;
  readonly style: RadioMusicStyle;
  /** Name shown on DJ links. */
  readonly djTitle: string;
  /** Short description of the generated music shown with song titles. */
  readonly musicCopy: string;
  readonly songs: readonly RadioSong[];
  readonly ads: readonly RadioAd[];
  readonly djLines: readonly string[];
  readonly djNames: readonly string[];
}

export interface RadioProgramRotation {
  readonly cycleIndex: number;
  readonly songIndex: number;
}

export interface RadioProgramOptions {
  readonly startAt?: number;
  readonly seed?: string | number;
  readonly station?: RadioStationConfig;
  readonly stationId?: string;
  /** Continue a station's rotation after a retune instead of replaying song one. */
  readonly rotation?: RadioProgramRotation;
}

/** Ad and DJ links were 4 to 18 dB below the songs; these trims even them out. */
const AD_TRIM: Readonly<Record<RadioMusicStyle, number>> = {
  synthpop: 2.9,
  fado: 1.2,
  festa: 1.7,
};
const DJ_TRIM: Readonly<Record<RadioMusicStyle, number>> = {
  synthpop: 3.4,
  fado: 5.5,
  festa: 2.2,
};

const VAGA_CONFIG: RadioStationConfig = {
  meta: {
    id: "vaga",
    name: "Rádio Vaga",
    frequencyMhz: 98.6,
    tagline: "A voz do rio",
  },
  style: "synthpop",
  djTitle: "Estúdio Vaga",
  musicCopy: "Música original, gerada em direto.",
  songs: [
    { title: "Maré de Sete", bpm: 92, seedSalt: "mare" },
    { title: "Rua da Saudade", bpm: 86, seedSalt: "rua" },
    { title: "Elétrico 28", bpm: 104, seedSalt: "eletrico" },
    { title: "Luz de Alfama", bpm: 78, seedSalt: "luz" },
    { title: "Cais do Sodré", bpm: 98, seedSalt: "cais" },
    { title: "Noite no Bairro", bpm: 88, seedSalt: "noite" },
    { title: "Pedra e Cal", bpm: 96, seedSalt: "pedra" },
  ],
  ads: [
    {
      title: "Pastelaria Maré Doce",
      lines: [
        "Pastelaria Maré Doce. Pastéis de nata quentinhos, ao lado da Rua Augusta.",
        "Aberto até à meia-noite. Leve uma dúzia para casa.",
      ],
    },
    {
      title: "Lavandaria Espuma do Tejo",
      lines: [
        "Lavandaria Espuma do Tejo. Lavamos, passamos e entregamos em Alfama.",
        "Peça pelo telefone antes das seis e receba no mesmo dia.",
      ],
    },
    {
      title: "Oficina Motor do Marquês",
      lines: [
        "Oficina Motor do Marquês. Revisão completa antes do verão.",
        "Garantia de seis meses e carro de substituição.",
      ],
    },
    {
      title: "Casa de Fados Mouraria Nova",
      lines: [
        "Casa de Fados Mouraria Nova. Todas as noites, às nove e meia.",
        "Guitarra portuguesa, vinho da casa e a melhor vista do bairro.",
      ],
    },
    {
      title: "Farmácia Boa Vista",
      lines: ["Farmácia Boa Vista, na Graça. Turno permanente esta semana."],
    },
  ],
  djLines: [
    "Rádio Vaga, noventa e oito ponto seis. Lisboa de ponta a ponta.",
    "Boa noite, Lisboa. A cidade soa melhor depois do pôr do sol.",
    "Seguimos com fado novo e estrada aberta. Conduzam com calma.",
    "São horas de atravessar a ponte. Vamos juntos.",
    "Para quem vai para casa: o Tejo fica à vossa direita.",
    "Mais uma para quem ainda anda a pé. A noite é longa.",
  ],
  djNames: ["Inês Mourão", "Tomás Vidigal", "Rita Salgueiro"],
};

const FANAL_CONFIG: RadioStationConfig = {
  meta: {
    id: "fanal",
    name: "Rádio Fanal",
    frequencyMhz: 104.2,
    tagline: "Luz do Tejo",
  },
  style: "fado",
  djTitle: "Serão Fanal",
  musicCopy: "Fado original de guitarra portuguesa, gerado em direto.",
  songs: [
    { title: "Saudade do Cais", bpm: 68, seedSalt: "saudade" },
    { title: "Gaivota de Prata", bpm: 72, seedSalt: "gaivota" },
    { title: "Rua da Bica", bpm: 64, seedSalt: "bica" },
    { title: "Canto do Tejo", bpm: 70, seedSalt: "canto" },
    { title: "Noite de Fado", bpm: 62, seedSalt: "noite-fado" },
    { title: "Linha do Horizonte", bpm: 74, seedSalt: "horizonte" },
  ],
  ads: [
    {
      title: "Casa de Vinho Porto Velho",
      lines: [
        "Casa de Vinho Porto Velho. Garrafas guardadas na cave desde o avô.",
        "Prove ao balcão da Rua das Flores, todos os dias a partir das cinco.",
      ],
    },
    {
      title: "Chapelaria Beira-Tejo",
      lines: [
        "Chapelaria Beira-Tejo. Chapéus feitos à mão, um a um, como antigamente.",
        "Encomende na loja e leve pronto na semana seguinte.",
      ],
    },
    {
      title: "Livraria Página 28",
      lines: [
        "Livraria Página 28. Poesia portuguesa e histórias de bairro.",
        "Aberto até tarde, com chá quente e uma cadeira à janela.",
      ],
    },
    {
      title: "Pastelaria Convento",
      lines: [
        "Pastelaria Convento. Doces de amêndoa e queijadas ainda mornas.",
        "Fica ao lado da escadinha, onde o cheiro chega primeiro.",
      ],
    },
    {
      title: "Ourivesaria Fio de Ouro",
      lines: [
        "Ourivesaria Fio de Ouro. Reparação de correntes e relógios de família.",
        "Trabalho cuidado, orçamento na hora.",
      ],
    },
  ],
  djLines: [
    "Rádio Fanal, cento e quatro ponto dois. A noite começa devagar.",
    "Boa noite, Lisboa. Aqui há fado, silêncio e guitarra portuguesa.",
    "Alfama ainda canta. Deixem a janela aberta.",
    "Para quem desce à Baixa: devagar na calçada.",
    "Seguimos no Serão Fanal, sem pressa.",
    "Esta vai para quem ficou acordado a ouvir o rio.",
  ],
  djNames: ["Madalena Corte-Real", "Duarte Vilhena", "Célia Soveral"],
};

const TASCA_CONFIG: RadioStationConfig = {
  meta: {
    id: "tasca",
    name: "Rádio Tasca",
    frequencyMhz: 91.3,
    tagline: "Casa cheia, som aberto",
  },
  style: "festa",
  djTitle: "Baile da Tasca",
  musicCopy: "Festa original de metais e percussão, gerada em direto.",
  songs: [
    { title: "Baile na Praça", bpm: 124, seedSalt: "baile" },
    { title: "Arraial do Bairro", bpm: 128, seedSalt: "arraial" },
    { title: "Sardinha Assada", bpm: 132, seedSalt: "sardinha" },
    { title: "Dança do Rossio", bpm: 120, seedSalt: "rossio" },
    { title: "Festa da Graça", bpm: 126, seedSalt: "graca" },
    { title: "Marcha de Santo António", bpm: 134, seedSalt: "marcha" },
    { title: "Verão no Cais", bpm: 118, seedSalt: "verao" },
  ],
  ads: [
    {
      title: "Churrasqueira Brasa Nova",
      lines: [
        "Churrasqueira Brasa Nova. Frango assado no carvão, com molho da casa.",
        "Leve ou sente-se na esplanada. Servimos até à uma da manhã.",
      ],
    },
    {
      title: "Sumo Pomar do Tejo",
      lines: [
        "Sumo Pomar do Tejo. Laranja, pêssego e maçã espremidos no momento.",
        "Sem açúcar adicionado, fresco em toda a cidade.",
      ],
    },
    {
      title: "Mercearia Bairro Unido",
      lines: [
        "Mercearia Bairro Unido. Encomendas para toda a vizinhança.",
        "Batatas, azeite e bacalhau, entregues à porta antes do jantar.",
      ],
    },
    {
      title: "Padaria Pão Quente da Graça",
      lines: [
        "Padaria Pão Quente da Graça. Fornadas de duas em duas horas.",
        "Pão de fermentação lenta e bolo de arroz acabado de sair.",
      ],
    },
    {
      title: "Auto-Serviço Rotunda",
      lines: [
        "Auto-Serviço Rotunda. Lavagem, muda de óleo e pneus sem marcação.",
        "Na saída da cidade, aberto todos os dias.",
      ],
    },
  ],
  djLines: [
    "Rádio Tasca, noventa e um ponto três. A festa já começou!",
    "Ó Lisboa, abram as janelas, que hoje há baile até tarde.",
    "Música nova, calorosa e feita aqui mesmo.",
    "Se vai para casa, leve um sorriso e uma sardinha.",
    "Já pediu a sua mesa? A Tasca ainda tem lugar.",
    "Palmas para quem trabalha a noite toda. Isto é para vocês!",
  ],
  djNames: ["Zé da Tasca", "Nina Fialho", "Rui Ferrão"],
};

export const RADIO_STATIONS: readonly RadioStationConfig[] = [
  VAGA_CONFIG,
  FANAL_CONFIG,
  TASCA_CONFIG,
];

export const RADIO_STATION = VAGA_CONFIG.meta;
export const FANAL_STATION_META = FANAL_CONFIG.meta;
export const TASCA_STATION_META = TASCA_CONFIG.meta;

export function radioStationConfig(id: string): RadioStationConfig {
  return RADIO_STATIONS.find((station) => station.meta.id === id) ?? VAGA_CONFIG;
}

/** A-minor-with-raised-sixth pad progression, four bars. */
function finalizeNotes(
  notes: readonly RadioNote[],
  startsAt: number,
  endsAt: number,
  trim = 1,
): readonly RadioNote[] {
  const latest = Math.max(startsAt, endsAt - 0.01);
  return notes
    .map((note) => ({
      ...note,
      at: clamp(note.at, startsAt, latest),
      gain: clamp01(note.gain * trim),
    }))
    .sort((a, b) => a.at - b.at);
}

const SYNTHPOP_PROGRESSIONS: readonly (readonly number[])[] = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [50, 53, 57, 60],
  [55, 58, 62, 65],
];

const SYNTHPOP_SCALE = [57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76] as const;

function buildSynthpopNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  bpm: number,
): readonly RadioNote[] {
  const duration = endsAt - startsAt;
  const beat = 60 / clamp(bpm + random.between(-4, 4), 74, 112);
  const bar = beat * 4;
  const bars = Math.max(1, Math.ceil(duration / bar - 1e-6));
  const notes: RadioNote[] = [];

  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const barStart = startsAt + barIndex * bar;
    if (barStart >= endsAt - 0.05) break;
    const chord =
      SYNTHPOP_PROGRESSIONS[barIndex % SYNTHPOP_PROGRESSIONS.length] ?? SYNTHPOP_PROGRESSIONS[0]!;
    for (const midi of chord) {
      notes.push({
        at: barStart,
        midi,
        duration: bar * 0.94,
        voice: "pad",
        gain: 0.045,
      });
    }

    notes.push({
      at: barStart,
      midi: (chord[0] ?? 57) - 12,
      duration: beat * 1.7,
      voice: "bass",
      gain: 0.11,
    });
    notes.push({
      at: barStart + beat * 2,
      midi: (chord[0] ?? 57) - 12 + (random.chance(0.4) ? 7 : 0),
      duration: beat * 1.6,
      voice: "bass",
      gain: 0.09,
    });

    const phrase = 3 + random.int(0, 3);
    for (let step = 0; step < phrase; step += 1) {
      const at = barStart + (step * bar) / phrase + random.between(0, beat * 0.2);
      const midi = random.pick(SYNTHPOP_SCALE) + (random.chance(0.18) ? 12 : 0);
      notes.push({
        at,
        midi,
        duration: beat * random.between(0.6, 1.5),
        voice: "lead",
        gain: random.between(0.05, 0.085),
      });
    }

    for (const offset of [0, 1, 2, 3]) {
      notes.push({
        at: barStart + offset * beat,
        midi: 36,
        duration: 0.22,
        voice: "kick",
        gain: offset === 0 || offset === 2 ? 0.32 : 0.18,
      });
    }
    for (const offset of [1, 3]) {
      notes.push({
        at: barStart + offset * beat,
        midi: 60,
        duration: 0.16,
        voice: "snare",
        gain: 0.09,
      });
    }
    for (let eighth = 0; eighth < 8; eighth += 1) {
      notes.push({
        at: barStart + eighth * (beat / 2),
        midi: 72,
        duration: 0.05,
        voice: "hat",
        gain: eighth % 2 === 0 ? 0.035 : 0.018,
      });
    }
  }

  return finalizeNotes(notes, startsAt, endsAt);
}

/** Slow minor fado changes: Am, F, Dm, E, with a Portuguese-guitar arpeggio. */
const FADO_PROGRESSIONS: readonly (readonly number[])[] = [
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [50, 53, 57, 62],
  [52, 56, 59, 64],
];

const FADO_SCALE = [57, 59, 60, 62, 64, 65, 68, 69, 72, 74, 76, 77] as const;

function buildFadoNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  bpm: number,
): readonly RadioNote[] {
  const duration = endsAt - startsAt;
  const beat = 60 / clamp(bpm + random.between(-3, 3), 58, 80);
  const bar = beat * 4;
  const bars = Math.max(1, Math.ceil(duration / bar - 1e-6));
  const notes: RadioNote[] = [];
  const arpeggioOrder = [0, 1, 2, 3, 2, 1, 2, 1] as const;

  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const barStart = startsAt + barIndex * bar;
    if (barStart >= endsAt - 0.05) break;
    const chord = FADO_PROGRESSIONS[barIndex % FADO_PROGRESSIONS.length] ?? FADO_PROGRESSIONS[0]!;
    for (const midi of chord) {
      notes.push({
        at: barStart,
        midi,
        duration: bar * 0.96,
        voice: "pad",
        gain: 0.028,
      });
    }

    const root = chord[0] ?? 57;
    notes.push({
      at: barStart,
      midi: root - 12,
      duration: beat * 2.5,
      voice: "bass",
      gain: 0.1,
    });
    if (random.chance(0.55)) {
      notes.push({
        at: barStart + beat * 2.5,
        midi: root - 12 + (random.chance(0.5) ? 7 : 5),
        duration: beat * 1.3,
        voice: "bass",
        gain: 0.07,
      });
    }

    for (let eighth = 0; eighth < 8; eighth += 1) {
      const chordIndex = arpeggioOrder[eighth] ?? 0;
      const midi = (chord[chordIndex] ?? root) + 12;
      notes.push({
        at: barStart + eighth * (beat / 2) + random.between(0, 0.02),
        midi,
        duration: beat * random.between(0.45, 0.9),
        voice: "pluck",
        gain: eighth % 2 === 0 ? 0.052 : 0.034,
      });
    }

    const phrase = 2 + random.int(0, 2);
    for (let step = 0; step < phrase; step += 1) {
      const at = barStart + (step * bar) / phrase + random.between(0, beat * 0.18);
      const midi = random.pick(FADO_SCALE) + (random.chance(0.16) ? -12 : 0);
      notes.push({
        at,
        midi,
        duration: beat * random.between(0.95, 1.8),
        voice: "lead",
        gain: random.between(0.05, 0.08),
      });
    }

    if (barIndex % 2 === 0) {
      notes.push({
        at: barStart + beat * 3.5,
        midi: (chord[2] ?? root) + 12,
        duration: beat * 0.9,
        voice: "bell",
        gain: 0.025,
      });
    }
  }

  return finalizeNotes(notes, startsAt, endsAt);
}

/** Bright major festival changes: C, G, Am, F with brass, kick, snare and hats. */
const FESTA_PROGRESSIONS: readonly (readonly number[])[] = [
  [60, 64, 67, 72],
  [55, 59, 62, 67],
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [60, 64, 67, 72],
  [50, 53, 57, 62],
  [55, 59, 62, 67],
  [55, 62, 67, 71],
];

const FESTA_SCALE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 84] as const;

function buildFestaNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  bpm: number,
): readonly RadioNote[] {
  const duration = endsAt - startsAt;
  const beat = 60 / clamp(bpm + random.between(-4, 4), 112, 140);
  const bar = beat * 4;
  const bars = Math.max(1, Math.ceil(duration / bar - 1e-6));
  const notes: RadioNote[] = [];

  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const barStart = startsAt + barIndex * bar;
    if (barStart >= endsAt - 0.05) break;
    const chord =
      FESTA_PROGRESSIONS[barIndex % FESTA_PROGRESSIONS.length] ?? FESTA_PROGRESSIONS[0]!;
    const root = chord[0] ?? 60;
    for (const offset of [0, 2]) {
      for (const midi of chord) {
        notes.push({
          at: barStart + offset * beat,
          midi,
          duration: beat * 0.9,
          voice: "pad",
          gain: 0.03,
        });
      }
    }

    for (const [offset, length, level] of [
      [0, 1.4, 0.11],
      [1.5, 0.7, 0.085],
      [2.5, 1.1, 0.095],
      [3.5, 0.5, 0.075],
    ] as const) {
      notes.push({
        at: barStart + offset * beat,
        midi: root - 12 + (offset === 2.5 ? 7 : 0),
        duration: beat * length,
        voice: "bass",
        gain: level,
      });
    }

    const phrase = 3 + random.int(0, 2);
    for (let step = 0; step < phrase; step += 1) {
      const at = barStart + (step * bar) / phrase + random.between(0, beat * 0.08);
      const midi = random.pick(FESTA_SCALE) + (random.chance(0.12) ? 12 : 0);
      notes.push({
        at,
        midi: Math.min(96, midi),
        duration: beat * random.between(0.35, 0.75),
        voice: "brass",
        gain: random.between(0.055, 0.09),
      });
    }

    for (const offset of [0, 1, 2, 3]) {
      notes.push({
        at: barStart + offset * beat,
        midi: 36,
        duration: 0.2,
        voice: "kick",
        gain: offset === 0 || offset === 2 ? 0.34 : 0.2,
      });
    }
    if (random.chance(0.6)) {
      notes.push({
        at: barStart + beat * 2.5,
        midi: 36,
        duration: 0.16,
        voice: "kick",
        gain: 0.15,
      });
    }
    for (const offset of [1, 3]) {
      notes.push({
        at: barStart + offset * beat,
        midi: 61,
        duration: 0.16,
        voice: "snare",
        gain: 0.11,
      });
    }
    for (let eighth = 0; eighth < 8; eighth += 1) {
      notes.push({
        at: barStart + eighth * (beat / 2),
        midi: 72,
        duration: 0.05,
        voice: "hat",
        gain: eighth % 2 === 0 ? 0.04 : 0.02,
      });
    }
    if (barIndex % 4 === 3) {
      notes.push({
        at: barStart + beat * 3.5,
        midi: (chord[2] ?? root) + 12,
        duration: beat * 0.5,
        voice: "bell",
        gain: 0.04,
      });
    }
  }

  return finalizeNotes(notes, startsAt, endsAt);
}

function buildSongNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  style: RadioMusicStyle,
  bpm: number,
): readonly RadioNote[] {
  if (style === "fado") return buildFadoNotes(startsAt, endsAt, random, bpm);
  if (style === "festa") return buildFestaNotes(startsAt, endsAt, random, bpm);
  return buildSynthpopNotes(startsAt, endsAt, random, bpm);
}

function buildAdNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  style: RadioMusicStyle,
): readonly RadioNote[] {
  const notes: RadioNote[] = [];
  const beat = 0.5;
  if (style === "fado") {
    const motif = random.chance(0.5) ? [69, 72, 76, 74] : [64, 69, 71, 69];
    motif.forEach((midi, index) => {
      notes.push({
        at: startsAt + 0.15 + index * 0.2,
        midi,
        duration: 1.1,
        voice: "pluck",
        gain: 0.065,
      });
    });
    for (let at = startsAt; at < endsAt - 0.2; at += beat * 4) {
      notes.push({ at, midi: 45, duration: 2.4, voice: "pad", gain: 0.024 });
      notes.push({ at, midi: 45, duration: 1.8, voice: "bass", gain: 0.06 });
    }
    return finalizeNotes(notes, startsAt, endsAt, AD_TRIM[style]);
  }
  if (style === "festa") {
    const motif = random.chance(0.5) ? [72, 76, 79, 76] : [67, 72, 76, 79];
    motif.forEach((midi, index) => {
      notes.push({
        at: startsAt + 0.12 + index * 0.14,
        midi,
        duration: 0.55,
        voice: "brass",
        gain: 0.075,
      });
    });
    for (let at = startsAt; at < endsAt - 0.2; at += beat) {
      notes.push({
        at,
        midi: 36,
        duration: 0.18,
        voice: "kick",
        gain: at - startsAt < 0.01 ? 0.22 : 0.12,
      });
      notes.push({ at, midi: 67, duration: 0.08, voice: "hat", gain: 0.025 });
    }
    for (let at = startsAt; at < endsAt - 0.2; at += beat * 2) {
      notes.push({ at, midi: 60, duration: 1.3, voice: "pad", gain: 0.024 });
      notes.push({ at, midi: 48, duration: 1.2, voice: "bass", gain: 0.055 });
    }
    return finalizeNotes(notes, startsAt, endsAt, AD_TRIM[style]);
  }
  const motif = random.chance(0.5) ? [72, 76, 79] : [69, 72, 76];
  motif.forEach((midi, index) => {
    notes.push({
      at: startsAt + 0.15 + index * 0.16,
      midi,
      duration: 0.9,
      voice: "bell",
      gain: 0.08,
    });
  });
  for (let at = startsAt; at < endsAt - 0.2; at += beat * 2) {
    notes.push({ at, midi: 45, duration: 1.6, voice: "pad", gain: 0.024 });
    notes.push({ at, midi: 57, duration: 1.2, voice: "lead", gain: 0.035 });
  }
  return finalizeNotes(notes, startsAt, endsAt, AD_TRIM[style]);
}

function buildDjNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  style: RadioMusicStyle,
): readonly RadioNote[] {
  const notes: RadioNote[] = [];
  if (style === "fado") {
    const motif = random.chance(0.5) ? [69, 72, 74, 72] : [65, 69, 72, 69];
    motif.forEach((midi, index) => {
      notes.push({
        at: startsAt + 0.1 + index * 0.18,
        midi,
        duration: 1.0,
        voice: "pluck",
        gain: 0.06,
      });
    });
    for (let at = startsAt; at < endsAt - 0.1; at += 2.2) {
      notes.push({ at, midi: 50, duration: 2.6, voice: "pad", gain: 0.022 });
    }
    return finalizeNotes(notes, startsAt, endsAt, DJ_TRIM[style]);
  }
  if (style === "festa") {
    const motif = random.chance(0.5) ? [67, 72, 76, 79] : [72, 76, 79, 84];
    motif.forEach((midi, index) => {
      notes.push({
        at: startsAt + 0.08 + index * 0.12,
        midi,
        duration: 0.45,
        voice: "brass",
        gain: 0.07,
      });
    });
    for (let at = startsAt; at < endsAt - 0.1; at += 0.9) {
      notes.push({ at, midi: 36, duration: 0.15, voice: "kick", gain: 0.11 });
      notes.push({ at, midi: 60, duration: 0.85, voice: "pad", gain: 0.02 });
      notes.push({ at, midi: 48, duration: 0.8, voice: "bass", gain: 0.05 });
    }
    return finalizeNotes(notes, startsAt, endsAt, DJ_TRIM[style]);
  }
  const motif = random.chance(0.5) ? [69, 72, 76, 81] : [74, 72, 69, 64];
  motif.forEach((midi, index) => {
    notes.push({
      at: startsAt + 0.1 + index * 0.13,
      midi,
      duration: 0.75,
      voice: "bell",
      gain: 0.075,
    });
  });
  for (let at = startsAt; at < endsAt - 0.1; at += 1.0) {
    notes.push({ at, midi: 52, duration: 1.6, voice: "pad", gain: 0.022 });
    notes.push({ at, midi: 57, duration: 0.9, voice: "lead", gain: 0.035 });
  }
  return finalizeNotes(notes, startsAt, endsAt, DJ_TRIM[style]);
}

/**
 * Generates a continuous, deterministic radio rotation: song, ad, song, DJ, on
 * repeat. Text stays in the segment so a UI can show what is airing; the notes
 * are absolute-time events the station schedules with Web Audio.
 */
export class RadioProgram {
  private readonly seed: string | number;
  private readonly station: RadioStationConfig;
  private random: RandomSource;
  private cursor: number;
  private cycleIndex = 0;
  private songIndex = 0;
  private adOrder: number[] = [];

  constructor(options: RadioProgramOptions = {}) {
    this.station = options.station ?? radioStationConfig(options.stationId ?? RADIO_STATION.id);
    this.seed = options.seed ?? this.station.meta.id;
    this.random = createRandom(this.seed);
    this.cursor = options.startAt ?? 0;
    this.cycleIndex = options.rotation?.cycleIndex ?? 0;
    this.songIndex = options.rotation?.songIndex ?? 0;
  }

  /** Current rotation position, saved across station switches. */
  get rotation(): RadioProgramRotation {
    return { cycleIndex: this.cycleIndex, songIndex: this.songIndex };
  }

  /** Restart the rotation at a new context time (used when a station starts). */
  reset(startAt: number, rotation?: RadioProgramRotation): void {
    this.random = createRandom(this.seed);
    this.cursor = startAt;
    this.cycleIndex = rotation?.cycleIndex ?? 0;
    this.songIndex = rotation?.songIndex ?? 0;
    this.adOrder = [];
  }

  get nextStart(): number {
    return this.cursor;
  }

  /** Build segments until the cursor passes `now + horizon`. */
  segmentsUntil(now: number, horizon: number): readonly RadioSegment[] {
    const limit = now + Math.max(0, horizon);
    const segments: RadioSegment[] = [];
    let guard = 0;
    while (this.cursor < limit && guard < 24) {
      segments.push(this.nextSegment());
      guard += 1;
    }
    return segments;
  }

  private nextSegment(): RadioSegment {
    const station = this.station;
    const kind = (["song", "ad", "song", "dj"] as const)[this.cycleIndex % 4] ?? "song";
    this.cycleIndex += 1;
    const startsAt = this.cursor;
    const seed = this.random.next();
    const random = createRandom(Math.floor(seed * 0xffffffff));

    if (kind === "song") {
      const song = station.songs[this.songIndex % station.songs.length] ?? station.songs[0]!;
      this.songIndex += 1;
      const duration =
        station.style === "fado"
          ? this.random.between(40, 56)
          : station.style === "festa"
            ? this.random.between(38, 52)
            : this.random.between(46, 66);
      const endsAt = startsAt + duration;
      this.cursor = endsAt;
      return {
        id: `${station.meta.id}:song:${this.songIndex}:${startsAt.toFixed(2)}`,
        kind,
        title: song.title,
        startsAt,
        endsAt,
        lines: [`${station.meta.name} — ${song.title}`, station.musicCopy],
        host: "",
        notes: buildSongNotes(
          startsAt,
          endsAt,
          createRandom(`${seed}:${song.seedSalt}`),
          station.style,
          song.bpm,
        ),
      };
    }

    if (kind === "ad") {
      if (this.adOrder.length === 0) {
        this.adOrder = station.ads.map((_, index) => index);
        for (let index = this.adOrder.length - 1; index > 0; index -= 1) {
          const other = Math.floor(this.random.next() * (index + 1));
          [this.adOrder[index], this.adOrder[other]] = [this.adOrder[other]!, this.adOrder[index]!];
        }
      }
      const ad = station.ads[this.adOrder.pop() ?? 0] ?? station.ads[0]!;
      const endsAt = startsAt + this.random.between(13, 18);
      this.cursor = endsAt;
      return {
        id: `${station.meta.id}:ad:${startsAt.toFixed(2)}`,
        kind,
        title: ad.title,
        startsAt,
        endsAt,
        lines: ad.lines,
        host: "",
        notes: buildAdNotes(startsAt, endsAt, random, station.style),
      };
    }

    const lines = [
      station.djLines[Math.floor(this.random.next() * station.djLines.length)] ??
        station.djLines[0]!,
    ];
    const endsAt = startsAt + this.random.between(5, 8);
    this.cursor = endsAt;
    return {
      id: `${station.meta.id}:dj:${startsAt.toFixed(2)}`,
      kind,
      title: station.djTitle,
      startsAt,
      endsAt,
      lines,
      host:
        station.djNames[Math.floor(this.random.next() * station.djNames.length)] ??
        station.djNames[0]!,
      notes: buildDjNotes(startsAt, endsAt, random, station.style),
    };
  }
}

/** Clamp helper used by graph code when a note arrives late. */
export function audibleNote(note: RadioNote, now: number): RadioNote {
  return {
    ...note,
    at: Math.max(note.at, now),
    duration: clamp(note.duration, 0.02, 8),
    gain: clamp01(note.gain),
  };
}
