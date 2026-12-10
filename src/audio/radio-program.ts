import { clamp, clamp01, createRandom } from "./random";
import type { RandomSource } from "./random";

export type RadioSegmentKind = "song" | "ad" | "dj";

export type RadioVoice = "lead" | "pad" | "bass" | "bell" | "kick" | "snare" | "hat";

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

export const RADIO_STATION = {
  id: "vaga",
  name: "Rádio Vaga",
  frequencyMhz: 98.6,
  tagline: "A voz do rio",
} as const;

/** A-minor-with-raised-sixth pad progression, four bars. */
const PROGRESSIONS: readonly (readonly number[])[] = [
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [50, 53, 57, 60],
  [55, 58, 62, 65],
];

const MELODY_SCALE = [57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76] as const;

function buildSongNotes(
  startsAt: number,
  endsAt: number,
  random: RandomSource,
): readonly RadioNote[] {
  const duration = endsAt - startsAt;
  const bpm = random.between(84, 104);
  const beat = 60 / bpm;
  const bar = beat * 4;
  const bars = Math.max(1, Math.floor(duration / bar));
  const notes: RadioNote[] = [];

  for (let barIndex = 0; barIndex < bars; barIndex += 1) {
    const barStart = startsAt + barIndex * bar;
    const chord = PROGRESSIONS[barIndex % PROGRESSIONS.length] ?? PROGRESSIONS[0]!;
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
      const midi = random.pick(MELODY_SCALE) + (random.chance(0.18) ? 12 : 0);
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
      gain: 0.08,
    });
  });
  const beat = 0.5;
  for (let at = startsAt; at < endsAt - 0.2; at += beat * 2) {
    notes.push({ at, midi: 45, duration: 1.4, voice: "pad", gain: 0.022 });
  }
  return notes;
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
      gain: 0.075,
    });
  });
  for (let at = startsAt; at < endsAt - 0.1; at += 1.6) {
    notes.push({ at, midi: 52, duration: 2.2, voice: "pad", gain: 0.02 });
  }
  return notes;
}

/**
 * Generates a continuous, deterministic radio rotation: song, ad, song, DJ, on
 * repeat. Text stays in the segment so a UI can show what is airing; the notes
 * are absolute-time events the station schedules with Web Audio.
 */
export class RadioProgram {
  private readonly seed: string | number;
  private random: RandomSource;
  private cursor: number;
  private cycleIndex = 0;
  private songIndex = 0;

  constructor(options: RadioProgramOptions = {}) {
    this.seed = options.seed ?? RADIO_STATION.id;
    this.random = createRandom(this.seed);
    this.cursor = options.startAt ?? 0;
  }

  /** Restart the rotation at a new context time (used when a station starts). */
  reset(startAt: number): void {
    this.random = createRandom(this.seed);
    this.cursor = startAt;
    this.cycleIndex = 0;
    this.songIndex = 0;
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
      const song = SONGS[this.songIndex % SONGS.length] ?? SONGS[0]!;
      this.songIndex += 1;
      const duration = this.random.between(46, 66);
      const endsAt = startsAt + duration;
      this.cursor = endsAt;
      return {
        id: `song:${this.songIndex}:${startsAt.toFixed(2)}`,
        kind,
        title: song.title,
        startsAt,
        endsAt,
        lines: [`${RADIO_STATION.name} — ${song.title}`, "Música original, gerada em direto."],
        host: "",
        notes: buildSongNotes(startsAt, endsAt, createRandom(`${seed}:${song.seedSalt}`)),
      };
    }

    if (kind === "ad") {
      const ad = ADS[Math.floor(this.random.next() * ADS.length)] ?? ADS[0]!;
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

    const lines = [DJ_LINES[Math.floor(this.random.next() * DJ_LINES.length)] ?? DJ_LINES[0]!];
    const endsAt = startsAt + this.random.between(5, 8);
    this.cursor = endsAt;
    return {
      id: `dj:${startsAt.toFixed(2)}`,
      kind,
      title: "Estúdio Vaga",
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
