import { createRandom } from "./random";

export const DISPATCH = {
  called: {
    en: "Dispatch · Patrol, we have a report.",
    "pt-PT": "Central · Patrulha, temos uma ocorrência.",
    phrase: "pa tru lia. te mush u ma o ko ren si a",
  },
  backup: {
    en: "Dispatch · Send backup.",
    "pt-PT": "Central · Enviem reforços.",
    phrase: "en vi em re for sush",
  },
  urgent: {
    en: "Dispatch · All units, priority call.",
    "pt-PT": "Central · Todas as unidades, prioridade.",
    phrase: "to daz a z u ni da des. pri o ri da de",
  },
  search: {
    en: "Patrol · We’ve lost sight of them.",
    "pt-PT": "Patrulha · Perdemos o contacto visual.",
    phrase: "per de muz u kon ta tu vi zu al",
  },
  found: {
    en: "Patrol · Back in sight.",
    "pt-PT": "Patrulha · De novo à vista.",
    phrase: "de no vu a vish ta",
  },
  clear: {
    en: "Dispatch · Stand down. Back to patrol.",
    "pt-PT": "Central · Fim da busca. Retomem a patrulha.",
    phrase: "fim da bush ka. re to mem a pa tru lia",
  },
} as const;
export type DispatchLine = keyof typeof DISPATCH;
export interface RadioPursuit {
  readonly level: number;
  readonly evading: boolean;
}

/** Speak on changes of pursuit phase, never on every star lost while cooling. */
export function transmission(
  previous: RadioPursuit,
  current: RadioPursuit,
): DispatchLine | undefined {
  if (!current.level) return previous.level ? "clear" : undefined;
  if (current.evading) return previous.evading ? undefined : "search";
  if (previous.evading) return "found";
  if (current.level >= 5 && previous.level < 5) return "urgent";
  if (current.level >= 3 && previous.level < 3) return "backup";
  return previous.level ? undefined : "called";
}

// A radio-filtered, synthetic Portuguese voice. The short syllable scores
// above drive two vowel resonances per pulse plus noisy consonants. No
// platform voice, network request, sample or live microphone is involved.
const FORMANTS: Record<string, readonly [number, number]> = {
  a: [790, 1330],
  e: [500, 1850],
  i: [310, 2280],
  o: [510, 940],
  u: [320, 850],
  m: [275, 1010],
  n: [300, 1390],
  l: [395, 1350],
  r: [475, 1540],
};
const RATE = 12000;
export function dispatchSamples(line: DispatchLine) {
  const random = createRandom(line);
  const score = DISPATCH[line].phrase;
  const samples: number[] = [];
  let phase = 0;
  let previous = 0;
  const patrol = line === "search" || line === "found";
  const burst = (ms: number) => {
    for (let i = 0; i < ms * 12; i++)
      samples.push(random.between(-0.085, 0.085) * (1 - i / (ms * 12)));
  };
  burst(86);
  for (let k = 0; k < score.length; k++) {
    const c = score[k]!;
    const vowel = "aeiou".includes(c);
    const resonances = FORMANTS[c];
    const length = 12 * (vowel ? 104 : c === "." ? 190 : c === " " ? 18 : resonances ? 44 : 54);
    const pitch = (patrol ? 126 : 173) + random.between(-8, 8) - (18 * k) / score.length;
    for (let i = 0; i < length; i++) {
      const envelope = Math.min(1, i / 55, (length - i) / 80);
      const noise = random.between(-1, 1);
      let value = 0;
      if (resonances) {
        phase = (phase + pitch / RATE) % 1;
        const t = phase / pitch;
        const [low, high] = resonances;
        value =
          (vowel ? 0.31 : 0.14) *
          Math.exp(-405 * t) *
          (Math.sin(2 * Math.PI * low * t) + 0.64 * Math.sin(2 * Math.PI * high * t));
      } else if (c !== " " && c !== ".") {
        value = noise * ("sfhz".includes(c) ? 0.09 : i < 125 ? 0.14 : 0.01);
      }
      samples.push(envelope * (value - 0.52 * previous) + noise * 0.008);
      previous = value;
    }
  }
  burst(115);
  return Float32Array.from(samples);
}

export class DispatchReceiver {
  private readonly cache = new Map<DispatchLine, AudioBuffer>();
  private source?: AudioBufferSourceNode;
  private readonly filter: BiquadFilterNode;
  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.filter = context.createBiquadFilter();
    this.filter.type = "bandpass";
    this.filter.frequency.value = 1550;
    this.filter.Q.value = 0.55;
    this.filter.connect(destination);
  }
  play(line: DispatchLine) {
    let buffer = this.cache.get(line);
    if (!buffer) {
      const samples = dispatchSamples(line);
      buffer = this.context.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      this.cache.set(line, buffer);
    }
    this.source?.stop();
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.filter);
    source.start();
    this.source = source;
  }
  dispose() {
    this.source?.stop();
    this.cache.clear();
    this.filter.disconnect();
  }
}
