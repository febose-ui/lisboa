import { clamp, clamp01, createRandom } from "./random";
import type { RandomSource } from "./random";

export type RadioSegmentKind = "song" | "ad" | "dj";

export type RadioVoice = "lead" | "pad" | "bass" | "pluck" | "bell" | "kick" | "snare" | "hat";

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

export interface RadioProgramOptions {
  readonly startAt?: number;
  readonly seed?: string | number;
  readonly format?: RadioFormat;
  readonly rotation?: RadioRotation;
}

/** Where a station had got to, kept while the player listens to another one. */
export interface RadioRotation {
  readonly cycleIndex: number;
  readonly songIndex: number;
}

interface Song {
  readonly title: string;
  readonly bpm: number;
  readonly seedSalt: string;
}

interface RadioFormat {
  readonly id: string;
  readonly name: string;
  readonly frequencyMhz: number;
  readonly tagline: string;
  readonly arrangement: "synth" | "fado" | "club" | "tide" | "swing" | "serao" | "festa";
  /** Output gain that levels the stations against each other (offline renders). */
  readonly level: number;
  readonly songs: readonly Song[];
  readonly dj: readonly string[];
}

const SONGS = [
  { title: "Maré de Sete", bpm: 92, seedSalt: "mare" },
  { title: "Rua da Saudade", bpm: 86, seedSalt: "rua" },
  { title: "Elétrico 28", bpm: 104, seedSalt: "eletrico" },
  { title: "Luz de Alfama", bpm: 78, seedSalt: "luz" },
  { title: "Cais do Sodré", bpm: 98, seedSalt: "cais" },
  { title: "Noite no Bairro", bpm: 88, seedSalt: "noite" },
  { title: "Pedra e Cal", bpm: 96, seedSalt: "pedra" },
] as const;

const ADS = [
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
] as const;

const DJ_LINES = [
  "Rádio Vaga, noventa e oito ponto seis. Lisboa de ponta a ponta.",
  "Boa noite, Lisboa. A cidade soa melhor depois do pôr do sol.",
  "Seguimos com fado novo e estrada aberta. Conduzam com calma.",
  "São horas de atravessar a ponte. Vamos juntos.",
  "Para quem vai para casa: o Tejo fica à vossa direita.",
  "Mais uma para quem ainda anda a pé. A noite é longa.",
] as const;

const DJ_NAMES = ["Inês Mourão", "Tomás Vidigal", "Rita Salgueiro"] as const;

export const RADIO_FORMATS = [
  {
    id: "vaga",
    name: "Rádio Vaga",
    frequencyMhz: 98.6,
    tagline: "A voz do rio",
    arrangement: "synth",
    level: 0.82,
    songs: SONGS,
    dj: DJ_LINES,
  },
  {
    id: "mirante",
    name: "Rádio Mirante",
    frequencyMhz: 91.3,
    tagline: "Guitarras da cidade",
    arrangement: "fado",
    level: 1.22,
    songs: [
      { title: "Janela na Mouraria", bpm: 76, seedSalt: "janela" },
      { title: "Depois da Chuva", bpm: 82, seedSalt: "chuva" },
      { title: "A Última Varanda", bpm: 69, seedSalt: "varanda" },
    ],
    dj: ["Da Mouraria ao Castelo, há sempre uma guitarra acesa.", "Mais uma do Mirante."],
  },
  {
    id: "linha",
    name: "Linha Noite",
    frequencyMhz: 104.2,
    tagline: "A cidade depois das duas",
    arrangement: "club",
    level: 0.88,
    songs: [
      { title: "Túnel Azul", bpm: 126, seedSalt: "tunel" },
      { title: "Última Volta", bpm: 132, seedSalt: "volta" },
      { title: "Ponte às Quatro", bpm: 123, seedSalt: "ponte" },
    ],
    dj: ["Linha Noite, cento e quatro ponto dois.", "Ainda há luzes acesas no Cais."],
  },
  {
    id: "costa",
    name: "Costa Lenta",
    frequencyMhz: 87.9,
    tagline: "O som da vazante",
    arrangement: "tide",
    level: 0.82,
    songs: [
      { title: "Farol de Papel", bpm: 64, seedSalt: "farol" },
      { title: "Espelho de Água", bpm: 72, seedSalt: "espelho" },
      { title: "Luz de Bombordo", bpm: 59, seedSalt: "bombordo" },
    ],
    dj: ["Costa Lenta. Agora só se ouve o cais.", "Mais uma viagem até à foz."],
  },
  {
    id: "patio",
    name: "Pátio",
    frequencyMhz: 101.5,
    tagline: "A festa no largo",
    arrangement: "swing",
    level: 1.16,
    songs: [
      { title: "Mesa para Cinco", bpm: 110, seedSalt: "mesa" },
      { title: "Sábado no Mercado", bpm: 117, seedSalt: "mercado" },
      { title: "Janela Aberta", bpm: 106, seedSalt: "aberta" },
    ],
    dj: ["Na Pátio, a rua é nossa.", "Abram as janelas. Hoje há baile no largo."],
  },
] as const satisfies readonly RadioFormat[];

export const RADIO_STATION = RADIO_FORMATS[0];

export const RADIO_LINEUP = [
  ...RADIO_FORMATS,
  {
    id: "fanal",
    name: "Rádio Fanal",
    frequencyMhz: 95.7,
    tagline: "Luz do Tejo",
    arrangement: "serao",
    level: 1.12,
    songs: [
      { title: "Saudade do Cais", bpm: 68, seedSalt: "saudade" },
      { title: "Gaivota de Prata", bpm: 72, seedSalt: "gaivota" },
      { title: "Rua da Bica", bpm: 64, seedSalt: "bica" },
      { title: "Canto do Tejo", bpm: 70, seedSalt: "canto" },
      { title: "Noite de Fado", bpm: 62, seedSalt: "noite-fado" },
      { title: "Linha do Horizonte", bpm: 74, seedSalt: "horizonte" },
    ],
    dj: [
      "Serão Fanal. A luz do Tejo, em noventa e cinco ponto sete.",
      "Uma guitarra na janela e a cidade a ouvir.",
    ],
  },
  {
    id: "tasca",
    name: "Rádio Tasca",
    frequencyMhz: 102.8,
    tagline: "Casa cheia, som aberto",
    arrangement: "festa",
    level: 1.65,
    songs: [
      { title: "Baile na Praça", bpm: 124, seedSalt: "baile" },
      { title: "Arraial do Bairro", bpm: 128, seedSalt: "arraial" },
      { title: "Sardinha Assada", bpm: 132, seedSalt: "sardinha" },
      { title: "Dança do Rossio", bpm: 120, seedSalt: "rossio" },
      { title: "Festa da Graça", bpm: 126, seedSalt: "graca" },
      { title: "Marcha de Santo António", bpm: 134, seedSalt: "marcha" },
    ],
    dj: [
      "Cento e dois ponto oito. Está aberto o Baile da Tasca!",
      "Dos becos aos largos, toda a gente a dançar.",
    ],
  },
] as const satisfies readonly RadioFormat[];

/** A-minor-with-raised-sixth pad progression, four bars. */
const PROGRESSIONS: readonly (readonly number[])[] = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [50, 53, 57, 60],
  [55, 58, 62, 65],
];

const MELODY_SCALE = [57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76] as const;
const CLUB_SCALE = [54, 57, 59, 61, 64, 66, 69, 71, 73, 76] as const;
const FADO_CHORDS = [
  [45, 57, 60, 64],
  [40, 56, 59, 62],
  [50, 57, 62, 65],
  [40, 52, 56, 62],
];

function buildFadoNotes(start: number, bars: number, beat: number, random: RandomSource) {
  const notes: RadioNote[] = [];
  for (let index = 0; index < bars; index += 1) {
    const chord = FADO_CHORDS[index % FADO_CHORDS.length]!;
    const barStart = start + index * beat * 4;
    for (const [step, pitch] of [0, 3, 1, 2, 0, 2, 3, 1].entries()) {
      notes.push({
        at: barStart + step * beat * 0.5,
        midi: chord[pitch]!,
        duration: beat * 0.85,
        voice: "pluck",
        gain: step % 4 === 0 ? 0.16 : 0.09,
      });
    }
    for (const offset of [0.75, 1.5, 2.25, 3.25]) {
      notes.push({
        at: barStart + offset * beat,
        midi: random.pick(chord.slice(1)) + 12,
        duration: beat * random.between(0.55, 1.2),
        voice: "pluck",
        gain: random.between(0.09, 0.16),
      });
    }
  }
  return notes.sort((a, b) => a.at - b.at);
}

// Slow, suspended ninths and a high bell answer on Costa Lenta. Pátio
// uses a walking bass, offbeat chords and the last triplet of each beat.
function buildQuayNotes(
  start: number,
  bars: number,
  beat: number,
  random: RandomSource,
  swing: boolean,
) {
  const notes: RadioNote[] = [];
  const chords = swing
    ? [
        [41, 57, 60, 64],
        [43, 58, 62, 65],
        [48, 58, 62, 64],
        [45, 55, 60, 64],
      ]
    : [
        [38, 57, 64, 65],
        [34, 53, 60, 62],
        [41, 57, 60, 67],
        [36, 55, 62, 65],
      ];
  for (let i = 0; i < bars; i++) {
    const chord = chords[i % 4]!;
    const add = (voice: RadioVoice, midi: number, offset: number, length: number, gain: number) => {
      notes.push({
        voice,
        midi,
        at: start + (i * 4 + offset) * beat,
        duration: length * beat,
        gain,
      });
    };
    if (swing) {
      for (const [b, pitch] of [0, 7, 12, random.pick([5, 9, 10])].entries()) {
        add("bass", chord[0]! + pitch, b, 0.83, 0.15);
        add(b % 2 ? "snare" : "kick", 55, b, 0.22, 0.075);
        add("hat", 72, b + 2 / 3, 0.09, 0.037);
      }
      for (const b of [2 / 3, 2 + 2 / 3])
        for (const midi of chord.slice(1)) add("pluck", midi, b, 0.57, 0.073);
      if (i % 4 !== 3)
        for (const b of [1, 1 + 2 / 3, 2, 3 + 2 / 3])
          add("lead", random.pick(chord.slice(1)) + 12, b, 0.36, 0.069);
    } else {
      add("bass", chord[0]!, 0, 3.8, 0.086);
      for (const midi of chord.slice(1)) add("pad", midi, 0, 4, 0.065);
      for (const b of i % 2 ? [0.5, 1.25, 2] : [0, 2.5])
        add("bell", random.pick(chord.slice(1)) + 12, b, 1.45, 0.086);
    }
  }
  return notes.sort((a, b) => a.at - b.at);
}

function buildNeighbourhoodNotes(
  start: number,
  bars: number,
  beat: number,
  random: RandomSource,
  festa: boolean,
) {
  const notes: RadioNote[] = [];
  const changes = festa
    ? [
        [43, 59, 62, 67],
        [38, 57, 62, 66],
        [45, 57, 61, 64],
        [38, 57, 60, 66],
      ]
    : [
        [40, 55, 59, 66],
        [36, 55, 59, 64],
        [45, 57, 60, 64],
        [35, 54, 57, 63],
      ];
  for (let bar = 0; bar < bars; bar++) {
    const chord = changes[bar % changes.length]!;
    const hit = (voice: RadioVoice, midi: number, offset: number, length: number, gain: number) => {
      notes.push({
        at: start + (bar * 4 + offset) * beat,
        duration: beat * length,
        voice,
        midi,
        gain,
      });
    };
    for (const t of [0, 2]) {
      hit("bass", chord[0]! + (t === 2 ? 7 : 0), t, festa ? 0.6 : 1.4, festa ? 0.105 : 0.075);
      if (festa) {
        hit("kick", 36, t, 0.35, 0.14);
        hit("snare", 38, t + 1, 0.25, 0.07);
        for (const pitch of chord.slice(1)) hit("pluck", pitch, t + 0.5, 0.4, 0.09);
        hit("lead", random.pick(chord.slice(1)) + 12, t + 1, 0.55, 0.065);
        hit("lead", chord[2]! + 12, t + 1.65, 0.3, 0.055);
      } else {
        for (const [i, pitch] of [1, 3, 2, 1, 2, 3].entries()) {
          hit("pluck", chord[pitch]!, t + i / 3, 0.72, i === 0 ? 0.16 : 0.1);
        }
        if (bar % 2 === t / 2) hit("bell", random.pick(chord.slice(1)) + 12, t + 1.25, 0.7, 0.05);
      }
    }
  }
  return notes.sort((a, b) => a.at - b.at);
}

function buildSongNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
  bpm: number,
  arrangement: RadioFormat["arrangement"],
): readonly RadioNote[] {
  const duration = endsAt - startsAt;
  const beat = 60 / bpm;
  const bar = beat * 4;
  const bars = Math.max(1, Math.floor(duration / bar + 1e-8));
  if (arrangement === "fado") return buildFadoNotes(startsAt, bars, beat, random);
  if (arrangement === "serao" || arrangement === "festa")
    return buildNeighbourhoodNotes(startsAt, bars, beat, random, arrangement === "festa");
  if (arrangement === "tide" || arrangement === "swing")
    return buildQuayNotes(startsAt, bars, beat, random, arrangement === "swing");
  const club = arrangement === "club";
  const notes: RadioNote[] = [];

  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const barStart = startsAt + barIndex * bar;
    const base = PROGRESSIONS[barIndex % PROGRESSIONS.length]!;
    const chord = club ? base.map((pitch) => pitch - 3) : base;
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
      const midi = random.pick(club ? CLUB_SCALE : MELODY_SCALE) + (random.chance(0.18) ? 12 : 0);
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
        gain: club || offset === 0 || offset === 2 ? 0.32 : 0.18,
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

  return notes.sort((a, b) => a.at - b.at);
}

function buildAdNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
): readonly RadioNote[] {
  const notes: RadioNote[] = [];
  const motif = random.chance(0.5) ? [72, 76, 79] : [69, 72, 76];
  motif.forEach((midi, index) => {
    notes.push({
      at: startsAt + 0.15 + index * 0.16,
      midi,
      duration: 0.9,
      voice: "bell",
      gain: 0.21,
    });
  });
  const beat = 0.5;
  for (let at = startsAt; at < endsAt - 0.2; at += beat * 2) {
    notes.push({ at, midi: 45, duration: 1.4, voice: "pad", gain: 0.085 });
  }
  return notes.sort((a, b) => a.at - b.at);
}

function buildDjNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
): readonly RadioNote[] {
  const notes: RadioNote[] = [];
  const motif = random.chance(0.5) ? [69, 72, 76, 81] : [74, 72, 69, 64];
  motif.forEach((midi, index) => {
    notes.push({
      at: startsAt + 0.1 + index * 0.13,
      midi,
      duration: 0.75,
      voice: "bell",
      gain: 0.19,
    });
  });
  for (let at = startsAt; at < endsAt - 0.1; at += 1.6) {
    notes.push({ at, midi: 52, duration: 2.2, voice: "pad", gain: 0.075 });
  }
  return notes.sort((a, b) => a.at - b.at);
}

/**
 * Generates a continuous, deterministic radio rotation: song, ad, song, DJ, on
 * repeat. Text stays in the segment so a UI can show what is airing; the notes
 * are absolute-time events the station schedules with Web Audio.
 */
export class RadioProgram {
  private readonly seed: string | number;
  private readonly format: RadioFormat;
  private random: RandomSource;
  private cursor: number;
  private cycleIndex = 0;
  private songIndex = 0;
  private adOrder: number[] = [];

  constructor(options: RadioProgramOptions = {}) {
    this.format = options.format ?? RADIO_STATION;
    this.seed = options.seed ?? this.format.id;
    this.random = createRandom(this.seed);
    this.cursor = options.startAt ?? 0;
    this.cycleIndex = options.rotation?.cycleIndex ?? 0;
    this.songIndex = options.rotation?.songIndex ?? 0;
  }

  /** Restart the rotation at a new context time (used when a station starts). */
  reset(startAt: number, rotation?: RadioRotation): void {
    this.random = createRandom(this.seed);
    this.cursor = startAt;
    this.cycleIndex = rotation?.cycleIndex ?? 0;
    this.songIndex = rotation?.songIndex ?? 0;
    this.adOrder = [];
  }

  get rotation(): RadioRotation {
    return { cycleIndex: this.cycleIndex, songIndex: this.songIndex };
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
    const kind = (["song", "ad", "song", "dj"] as const)[this.cycleIndex % 4] ?? "song";
    this.cycleIndex += 1;
    const startsAt = this.cursor;
    const seed = this.random.next();
    const random = createRandom(Math.floor(seed * 0xffffffff));

    if (kind === "song") {
      const { name, songs, arrangement } = this.format;
      const song = songs[this.songIndex % songs.length]!;
      this.songIndex += 1;
      // End on a complete bar, avoiding silent fragments before an ad.
      const bar = 240 / song.bpm;
      const duration = Math.round(this.random.between(46, 66) / bar) * bar;
      const endsAt = startsAt + duration;
      this.cursor = endsAt;
      return {
        id: `song:${this.songIndex}:${startsAt.toFixed(2)}`,
        kind,
        title: song.title,
        startsAt,
        endsAt,
        lines: [`${name} — ${song.title}`, "Música original, gerada em direto."],
        host: "",
        notes: buildSongNotes(
          startsAt,
          endsAt,
          createRandom(`${seed}:${song.seedSalt}`),
          song.bpm,
          arrangement,
        ),
      };
    }

    if (kind === "ad") {
      // Deal the adverts like a shuffled pack, so none repeats until all have aired.
      if (this.adOrder.length === 0) {
        this.adOrder = ADS.map((_, index) => index);
        for (let index = this.adOrder.length - 1; index > 0; index -= 1) {
          const other = Math.floor(this.random.next() * (index + 1));
          [this.adOrder[index], this.adOrder[other]] = [this.adOrder[other]!, this.adOrder[index]!];
        }
      }
      const ad = ADS[this.adOrder.pop() ?? 0] ?? ADS[0]!;
      const endsAt = startsAt + this.random.between(13, 18);
      this.cursor = endsAt;
      return {
        id: `ad:${startsAt.toFixed(2)}`,
        kind,
        title: ad.title,
        startsAt,
        endsAt,
        lines: ad.lines,
        host: "",
        notes: buildAdNotes(startsAt, endsAt, random),
      };
    }

    const lines = [this.random.pick(this.format.dj)];
    const endsAt = startsAt + this.random.between(5, 8);
    this.cursor = endsAt;
    return {
      id: `dj:${startsAt.toFixed(2)}`,
      kind,
      title: `Estúdio · ${this.format.name}`,
      startsAt,
      endsAt,
      lines,
      host: DJ_NAMES[Math.floor(this.random.next() * DJ_NAMES.length)] ?? DJ_NAMES[0]!,
      notes: buildDjNotes(startsAt, endsAt, random),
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
