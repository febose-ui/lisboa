import { getPreferences, subscribePreferences } from "./preferences";
import { STRINGS, translate, type Locale, type StringVars, type UiStringKey } from "./strings";

export function currentLocale(): Locale {
  return getPreferences().locale;
}

export function t(key: UiStringKey, vars?: StringVars): string {
  return translate(currentLocale(), key, vars);
}

const DYNAMIC_PT: Readonly<Record<string, string>> = {
  "Taxi fare: Cais do Sodré to Chiado": "Corrida de táxi: Cais do Sodré a Chiado",
  "Delivery: Alfragide to Baixa": "Entrega: Alfragide a Baixa",
  "Monsanto race": "Corrida no Monsanto",
  "Chase on the 25 de Abril bridge": "Fuga na Ponte 25 de Abril",
  "Belém photo tour": "Rota fotográfica em Belém",
  "Carry the passenger and reach Chiado before time runs out.":
    "Leve o passageiro e chegue ao Chiado dentro do tempo.",
  "Collect the parcel in Alfragide, pass Marquês de Pombal and deliver it at Rossio.":
    "Recolha a encomenda em Alfragide, passe pelo Marquês e entregue no Rossio.",
  "Start the clock, climb to Alto da Serafina and return to the viewpoint.":
    "Ligue o cronómetro, suba ao Alto da Serafina e regresse ao miradouro.",
  "Leave the bridge, cut through Alcântara and disappear near Belém.":
    "Saia da ponte, atravesse Alcântara e desapareça perto de Belém.",
  "Photograph Belém Tower, the Monument to the Discoveries, Jerónimos and Praça do Comércio.":
    "Fotografe a Torre de Belém, o Padrão, os Jerónimos e a Praça do Comércio.",
  "Pick up the passenger at Cais do Sodré": "Recolher o passageiro no Cais do Sodré",
  "Drop the passenger off in Chiado": "Deixar o passageiro no Chiado",
  "Collect the parcel in Alfragide": "Recolher a encomenda em Alfragide",
  "Pass through Marquês de Pombal": "Passar no Marquês de Pombal",
  "Deliver the parcel at Rossio": "Entregar a encomenda no Rossio",
  "Start at the Monsanto viewpoint": "Partida no miradouro do Monsanto",
  "Checkpoint at Alto da Serafina": "Checkpoint no Alto da Serafina",
  "Return to the Monsanto viewpoint": "Regressar ao miradouro do Monsanto",
  "Escape the bridgehead": "Escapar da cabeceira da ponte",
  "Cut through Alcântara": "Atravessar Alcântara",
  "Disappear in Belém": "Desaparecer em Belém",
  "Photograph Belém Tower": "Fotografar a Torre de Belém",
  "Photograph the Monument to the Discoveries": "Fotografar o Padrão dos Descobrimentos",
  "Photograph Jerónimos Monastery": "Fotografar o Mosteiro dos Jerónimos",
  "Photograph Praça do Comércio": "Fotografar a Praça do Comércio",
  "Mission complete": "Missão concluída",
  "Mission failed": "Missão falhada",
  "Mission saved": "Missão guardada",
  "Mission loaded": "Missão carregada",
  "Mission abandoned": "Missão abandonada",
  "No playable save": "Sem gravação jogável",
  "Save unavailable": "Gravação indisponível",
  "C take photo": "C tirar foto",
  "Tlim-tlim! The 28E wants its track back": "Tlim-tlim! Deixe os carris livres",
  "Too fast · Step in front to stop it": "Demasiado rápido · Ponha-se à frente para o parar",
  "Too fast": "Demasiado rápido",
  "Step in front to stop it": "Ponha-se à frente para o parar",
  "No car within reach · Yours is on the minimap": "Sem carro ao alcance · O seu está no minimapa",
  "No car within reach": "Sem carro ao alcance",
  "Yours is on the minimap": "O seu está no minimapa",
  "Destination unavailable · Try another street": "Destino indisponível · Tente outra rua",
  "Destination unavailable": "Destino indisponível",
  "Try another street": "Tente outra rua",
  "You have the controls: W power": "Tem o controlo: W acelerar",
  "Esc resume": "Esc continuar",
  Headlights: "Faróis",
  auto: "automáticos",
  on: "ligados",
  off: "desligados",
  Busted: "Apanhado",
  "Lose the police before travelling": "Afaste a polícia antes de viajar",
  "Set a waypoint on the map first (M, then click a street)":
    "Defina primeiro um destino no mapa (M e clique numa rua)",
  "Arrived at the waypoint": "Chegou ao destino",
  "Hit a pedestrian": "Atropelou um peão",
  "Wait for the lift": "Aguarde o elevador",
  "Tram 28E": "Elétrico 28E",
  "Ferry Cais do Sodré – Cacilhas": "Barco Cais do Sodré – Cacilhas",
  "Ferry Terreiro do Paço – Barreiro": "Barco Terreiro do Paço – Barreiro",
  "Ferry Belém – Trafaria": "Barco Belém – Trafaria",
  // Hint buttons split the key cap from its text: "F" + " enter Mosteiro…".
  "enter Mosteiro dos Jerónimos": "entrar no Mosteiro dos Jerónimos",
  "enter Castelo de São Jorge": "entrar no Castelo de São Jorge",
  "enter Elevador de Santa Justa": "entrar no Elevador de Santa Justa",
  "ride Elevador de Santa Justa": "subir no Elevador de Santa Justa",
  "leave Mosteiro dos Jerónimos": "sair do Mosteiro dos Jerónimos",
  "leave Castelo de São Jorge": "sair do Castelo de São Jorge",
  "ride down": "descer",
  "or W to look away": "ou W para olhar para o lado",
  "F enter Mosteiro dos Jerónimos": "F entrar no Mosteiro dos Jerónimos",
  "F enter Castelo de São Jorge": "F entrar no Castelo de São Jorge",
  "F enter Elevador de Santa Justa": "F entrar no Elevador de Santa Justa",
  "F leave Mosteiro dos Jerónimos": "F sair do Mosteiro dos Jerónimos",
  "F leave Castelo de São Jorge": "F sair do Castelo de São Jorge",
  "F ride Elevador de Santa Justa": "F subir no Elevador de Santa Justa",
  "F ride down · Elevador de Santa Justa": "F descer · Elevador de Santa Justa",
  "Recovered the car to the road": "Carro recuperado para a estrada",
  "Car freed": "Carro desencravado",
  "Back on the street": "De volta à rua",
  "Car reset": "Carro reiniciado",
  "Back on dry land": "De volta a terra firme",
  "The car is wrecked. Get out and find another (E near a car)":
    "O carro está destruído. Saia e encontre outro (E junto a um carro)",
  "The engine is smoking: it is losing power": "O motor está a fumar: está a perder potência",
  "You have the controls: W power · S brake · H bell · G hand back":
    "Tem o controlo: W acelerar · S travar · H sino · G devolver",
  "Back to the timetable": "De volta ao horário",
  "Wait for the next stop": "Aguarde a próxima paragem",
  "Get off at the next stop": "Saia na próxima paragem",
  "Get off Bica": "Saia do Bica",
  "F or W to look away": "F ou W para olhar para o lado",
  "WASD walk · Shift run · Space jump · Drag to look · E enter car":
    "WASD andar · Shift correr · Space saltar · Drag olhar · E entrar no carro",
  "WASD walk · Shift run · E enter car": "WASD andar · Shift correr · E entrar no carro",
  "WASD drive · Space handbrake · Drag to look · H horn · L lights · X look back · B reset · E exit":
    "WASD conduzir · Space travão de mão · Drag olhar · H buzina · L luzes · X olhar para trás · B reiniciar · E sair",
  "WASD drive · Space handbrake · L lights · X look back · B reset · E exit":
    "WASD conduzir · Space travão de mão · L luzes · X olhar para trás · B reiniciar · E sair",
  "Bica · Get off at the next stop": "Bica · Saia na próxima paragem",
  "F board Bica · WASD walk": "F entrar no Bica · WASD andar",
  "F get off Bica": "F sair do Bica",
  "F take in the view": "F apreciar a vista",
  "F board Bica": "F entrar no Bica",
  "F get off": "F sair",
  "G drive": "G conduzir",
  "G stow": "G guardar",
  "G leash ball": "G bola com trela",
  "M map": "M mapa",
  "T travel": "T viajar",
  "C photo": "C foto",
  "E enter car": "E entrar no carro",
  "E exit": "E sair",
  "WASD walk": "WASD andar",
  "WASD drive": "WASD conduzir",
  "Shift run": "Shift correr",
  "Space jump": "Space saltar",
  "Space handbrake": "Space travão de mão",
  "Drag to look": "Drag olhar",
  "H horn": "H buzina",
  "L lights": "L luzes",
  "X look back": "X olhar para trás",
  "B reset": "B reiniciar",
  "H bell": "H sino",
  "W power": "W acelerar",
  "S brake": "S travar",
  "G hand back": "G devolver",
  "K Kick": "K chutar",
  "R Recall": "R chamar",
  "G Stow": "G guardar",
  "Leash ball": "Bola com trela",
  Kick: "Chutar",
  Recall: "Chamar",
  Stow: "Guardar",
  Ready: "Pronta",
  "In flight": "Em voo",
  Taut: "Esticada",
  Stowed: "Guardada",
  Paused: "Em pausa",
  resume: "continuar",
  "Paused · Esc resume": "Em pausa · Esc continuar",
  "Travelling…": "A viajar…",
  "City view": "Vista da cidade",
  "Street view": "Vista da rua",
  Map: "Mapa",
  "Loading map…": "A carregar mapa…",
  "Retry map": "Tentar mapa novamente",
  "Enable sound": "Ligar som",
  "Mute sound": "Silenciar som",
  "Radio off": "Rádio desligada",
  "Radio on": "Rádio ligada",
  "Next station": "Próxima estação",
  "Training ground": "Campo de treino",
  "Streamed world preview": "Pré-visualização do mundo em streaming",
  "Preparing the view…": "A preparar a vista…",
  "Try again": "Tentar novamente",
  "Loading Lisboa…": "A carregar Lisboa…",
  "Lisboa couldn’t load. Check your connection and try again.":
    "Não foi possível carregar Lisboa. Verifique a ligação e tente novamente.",
  walk: "andar",
  run: "correr",
  jump: "saltar",
  "enter car": "entrar no carro",
  exit: "sair",
  drive: "conduzir",
  handbrake: "travão de mão",
  look: "olhar",
  horn: "buzina",
  lights: "luzes",
  "look back": "olhar para trás",
  reset: "reiniciar",
  "take car": "apanhar carro",
  "take taxi": "apanhar táxi",
  "take police car": "apanhar carro da polícia",
  "take van": "apanhar carrinha",
  "take bus": "apanhar autocarro",
  "take motorbike": "apanhar mota",
  map: "mapa",
  travel: "viajar",
  photo: "foto",
  "board Bica": "entrar no Bica",
  "get off Bica": "sair do Bica",
  "get off": "sair",
  "take in the view": "apreciar a vista",
  "look away": "olhar para o lado",
  stow: "guardar",
  "leash ball": "bola com trela",
  "to look": "olhar",
  power: "acelerar",
  brake: "travar",
  bell: "sino",
  "hand back": "devolver",
};

interface DynamicRule {
  readonly pattern: RegExp;
  readonly replace: (match: RegExpMatchArray, locale: Locale) => string;
}

const CAR_NAMES_PT: Readonly<Record<string, string>> = {
  car: "carro",
  taxi: "táxi",
  "police car": "carro da polícia",
  van: "carrinha",
  bus: "autocarro",
  motorbike: "mota",
};

function translateCar(name: string): string {
  return CAR_NAMES_PT[name] ?? name;
}

function stopName(name: string): string {
  return name === "terminus" ? "terminal" : name;
}

// Transit labels name a line and, when headed somewhere, its destination.
function transitParts(label: string): { readonly noun: string; readonly to: string } | undefined {
  const tram = /^Tram (28E)(?: to (.+))?$/u.exec(label);
  if (tram) return { noun: `Elétrico ${tram[1]}`, to: tram[2] ?? "" };
  const ferry = /^Ferry (.+?)(?: to (.+))?$/u.exec(label);
  if (ferry) return { noun: `Barco ${ferry[1]}`, to: ferry[2] ?? "" };
  const lift = /^(Elevador .+?)(?: to (.+))?$/u.exec(label);
  if (lift) return { noun: lift[1] ?? label, to: lift[2] ?? "" };
  return undefined;
}

function translateTransit(label: string): string {
  const parts = transitParts(label);
  return parts ? `${parts.noun}${parts.to ? ` para ${parts.to}` : ""}` : label;
}

/** "entrar no Elétrico 28E para Rossio", "entrar em Somewhere" for a plain label. */
function boardPhrase(label: string): string {
  const parts = transitParts(label);
  if (!parts) return `entrar em ${label}`;
  return `entrar no ${parts.noun}${parts.to ? ` para ${parts.to}` : ""}`;
}

const DYNAMIC_RULES: readonly DynamicRule[] = [
  { pattern: /^Loading (.+)…$/, replace: (m) => `A carregar ${m[1]}…` },
  { pattern: /^Busted · Fined €(\d+)$/, replace: (m) => `Apanhado · Multa €${m[1]}` },
  { pattern: /^Fined €(\d+)$/, replace: (m) => `Multa €${m[1]}` },
  { pattern: /^miradouro (\d) of 5 found$/, replace: (m) => `miradouro ${m[1]} de 5 encontrados` },
  { pattern: /^get off at (.+)$/, replace: (m) => `sair em ${m[1]}` },
  { pattern: /^Mission complete · €(\d+)$/, replace: (m) => `Missão concluída · €${m[1]}` },
  {
    pattern: /^(.+) Pays €(\d+)\.$/,
    replace: (m, locale) => `${translateCore(m[1] ?? "", locale, 1)} Paga €${m[2]}.`,
  },
  { pattern: /^Wanted level (\d) of 5$/, replace: (m) => `Nível de procurado ${m[1]} de 5` },
  {
    pattern: /^Headlights · (auto|on|off)$/,
    replace: (m) =>
      `Faróis · ${m[1] === "auto" ? "automáticos" : m[1] === "on" ? "ligados" : "desligados"}`,
  },
  {
    pattern: /^Wait for the next stop: (.+)$/,
    replace: (m) => `Aguarde a próxima paragem: ${stopName(m[1] ?? "")}`,
  },
  {
    pattern: /^Boarded (.+)$/,
    replace: (m) => `Entrou ${boardPhrase(m[1] ?? "").replace(/^entrar /u, "")}`,
  },
  { pattern: /^F enter ([^·]+)$/, replace: (m) => `F entrar em ${(m[1] ?? "").trim()}` },
  { pattern: /^F leave ([^·]+)$/, replace: (m) => `F sair de ${(m[1] ?? "").trim()}` },
  { pattern: /^F ride ([^·]+)$/, replace: (m) => `F subir em ${(m[1] ?? "").trim()}` },
  { pattern: /^enter ([^·]+)$/, replace: (m) => `entrar em ${(m[1] ?? "").trim()}` },
  { pattern: /^leave ([^·]+)$/, replace: (m) => `sair de ${(m[1] ?? "").trim()}` },
  { pattern: /^ride ([^·]+)$/, replace: (m) => `subir em ${(m[1] ?? "").trim()}` },
  {
    pattern: /^(.+) · miradouro (\d) of 5 found$/,
    replace: (m) => `${m[1]} · miradouro ${m[2]} de 5 encontrados`,
  },
  {
    pattern: /^E take (.+?) · (.+)$/,
    replace: (m, locale) =>
      `E apanhar ${translateCar(m[1] ?? "")} · ${translateCore(m[2] ?? "", locale, 1)}`,
  },
  {
    pattern: /^C photo · (.+)$/,
    replace: (m, locale) => `C foto · ${translateCore(m[1] ?? "", locale, 1)}`,
  },
  {
    pattern: /^Driving the (.+?) · W power · S brake · H bell · G hand back( · F get off)?$/,
    replace: (m) =>
      `A conduzir o ${translateTransit(m[1] ?? "")} · W acelerar · S travar · H sino · G devolver${m[2] ? " · F sair" : ""}`,
  },
  {
    pattern: /^(.+?) · F get off at (.+)$/,
    replace: (m) => `${translateTransit(m[1] ?? "")} · F sair em ${m[2]}`,
  },
  { pattern: /^(.+?) · F get off$/, replace: (m) => `${translateTransit(m[1] ?? "")} · F sair` },
  {
    pattern: /^(.+?) · Next stop: (.+)$/,
    replace: (m) => `${translateTransit(m[1] ?? "")} · Próxima paragem: ${stopName(m[2] ?? "")}`,
  },
  {
    pattern: /^F board (.+?) · WASD walk$/,
    replace: (m) => `F ${boardPhrase(m[1] ?? "")} · WASD andar`,
  },
  {
    pattern: /^(.+?) · F or W to look away$/,
    replace: (m) => `${m[1]} · F ou W para olhar para o lado`,
  },
  {
    pattern: /^F take in the view · (.+)$/,
    replace: (m) => `F apreciar a vista · ${m[1]}`,
  },
  {
    pattern: /^Get off (.+) before travelling$/,
    replace: (m) => {
      const where =
        m[1] === "at the next stop" ? "na próxima paragem" : m[1] === "Bica" ? "do Bica" : m[1];
      return `Saia ${where} antes de viajar`;
    },
  },
  {
    pattern: /^Driving the (.+)$/,
    replace: (m) => `A conduzir o ${translateTransit(m[1] ?? "")}`,
  },
  { pattern: /^Next stop: (.+)$/, replace: (m) => `Próxima paragem: ${stopName(m[1] ?? "")}` },
  { pattern: /^board (.+)$/, replace: (m) => boardPhrase(m[1] ?? "") },
  { pattern: /^take (.+)$/, replace: (m) => `apanhar ${translateCar(m[1] ?? "")}` },
];

function translateCore(core: string, locale: Locale, depth: number): string {
  if (locale === "en") return core;
  const exact = DYNAMIC_PT[core];
  if (exact !== undefined) return exact;
  const transit = translateTransit(core);
  if (transit !== core) return transit;
  for (const rule of DYNAMIC_RULES) {
    const match = core.match(rule.pattern);
    if (match) return rule.replace(match, locale);
  }
  if (depth < 2 && core.includes(" · ")) {
    return core
      .split(" · ")
      .map((part) => translateCore(part, locale, depth + 1))
      .join(" · ");
  }
  return core;
}

// The game flashes the 28E line for any nearby transit bell, including the
// Glória and Lavra funiculars, and passes no line in the text. A neutral
// message is true for every rail vehicle; per-line wording needs the line
// passed from the bell handler.
const BELL_FLASH = "Tlim-tlim! The 28E wants its track back";
const BELL_NEUTRAL: Readonly<Record<Locale, string>> = {
  en: "Tlim-tlim! Clear the rails",
  "pt-PT": "Tlim-tlim! Deixe os carris livres",
};

/** Translate a dynamic English UI string into the active locale, preserving whitespace. */
export function translateDynamic(raw: string, locale: Locale): string {
  if (raw === "") return raw;
  const lead = raw.match(/^\s*/)?.[0] ?? "";
  const trail = raw.match(/\s*$/)?.[0] ?? "";
  const start = lead.length;
  const end = raw.length - trail.length;
  if (end <= start) return raw;
  const core = raw.slice(start, end);
  if (core === BELL_FLASH) return `${lead}${BELL_NEUTRAL[locale]}${trail}`;
  if (locale === "en") return raw;
  const translated = translateCore(core, locale, 0);
  return `${lead}${translated}${trail}`;
}

export function applyStaticLocale(root: ParentNode, locale: Locale): void {
  const table = STRINGS[locale];
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = node.dataset.i18n as UiStringKey | undefined;
    if (key && key in table) node.textContent = table[key];
  }
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
    const key = node.dataset.i18nAria as UiStringKey | undefined;
    if (key && key in table) node.setAttribute("aria-label", table[key]);
  }
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    const key = node.dataset.i18nTitle as UiStringKey | undefined;
    if (key && key in table) node.setAttribute("title", table[key]);
  }
  for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]")) {
    const key = node.dataset.i18nPlaceholder as UiStringKey | undefined;
    if (key && key in table) node.setAttribute("placeholder", table[key]);
  }
}

type Cleanup = () => void;

const WRAPPED_SELECTORS = [
  "#objective",
  "#mission-status",
  "#mission-brief",
  ".location span",
  ".ball-dock [role=status]",
  "#radio-program",
  "#view-mode",
  "#sound-toggle",
  "#radio-toggle",
  "#radio-station",
  "#road-map",
] as const;

let installedCleanup: Cleanup | null = null;

/**
 * Localize the static shell and the dynamic text written by the game loop and
 * the audio/mission/road-map stubs. Wrapped leaf elements keep their raw English
 * `textContent` for the code that compares it every frame, while the DOM shows
 * the translated text.
 */
export function installI18n(): Cleanup {
  if (installedCleanup) return installedCleanup;
  if (typeof document === "undefined") return () => {};

  const refreshers = new Set<() => void>();
  const observers: MutationObserver[] = [];
  const wrapped = new WeakSet<HTMLElement>();
  const observed = new WeakSet<HTMLElement>();
  const locale = (): Locale => currentLocale();

  const wrap = (element: HTMLElement): void => {
    if (wrapped.has(element)) return;
    wrapped.add(element);
    const proto = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
    if (!proto?.get || !proto?.set) return;
    let raw = proto.get.call(element) as string;
    const apply = (): void => {
      const next = translateDynamic(raw, locale());
      if (proto.get!.call(element) !== next) proto.set!.call(element, next);
    };
    Object.defineProperty(element, "textContent", {
      configurable: true,
      enumerable: true,
      get() {
        return raw;
      },
      set(value: string | null) {
        raw = value ?? "";
        apply();
      },
    });
    element.dataset.i18nLive = "true";
    apply();
    refreshers.add(apply);
  };

  const observeText = (container: HTMLElement): void => {
    if (observed.has(container)) return;
    observed.add(container);
    const rawText = new WeakMap<Text, string>();
    const nodes = new Set<Text>();
    const skip = (node: Text): boolean => Boolean(node.parentElement?.closest("[data-i18n-live]"));
    const translateNode = (node: Text): void => {
      if (skip(node)) return;
      nodes.add(node);
      const current = node.nodeValue ?? "";
      const stored = rawText.get(node);
      if (stored !== undefined) {
        const expected = translateDynamic(stored, locale());
        if (current === expected) return;
        if (current === stored) {
          if (current !== expected) node.nodeValue = expected;
          return;
        }
      }
      rawText.set(node, current);
      const next = translateDynamic(current, locale());
      if (current !== next) node.nodeValue = next;
    };
    const walk = (root: Node): void => {
      if (root.nodeType === Node.TEXT_NODE) {
        translateNode(root as Text);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE)
        return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        translateNode(node as Text);
        node = walker.nextNode();
      }
    };
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData" && mutation.target.nodeType === Node.TEXT_NODE) {
          translateNode(mutation.target as Text);
        } else {
          for (const added of mutation.addedNodes) walk(added);
        }
      }
    });
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    walk(container);
    refreshers.add(() => {
      for (const node of nodes) {
        if (!node.isConnected) continue;
        const stored = rawText.get(node);
        if (stored === undefined) continue;
        const next = translateDynamic(stored, locale());
        if (node.nodeValue !== next) node.nodeValue = next;
      }
    });
    observers.push(observer);
  };

  const observeWanted = (element: HTMLElement): void => {
    if (observed.has(element)) return;
    observed.add(element);
    let raw = element.getAttribute("aria-label") ?? "";
    const apply = (): void => {
      const next = translateDynamic(raw, locale());
      if (element.getAttribute("aria-label") !== next) element.setAttribute("aria-label", next);
    };
    const observer = new MutationObserver(() => {
      const current = element.getAttribute("aria-label") ?? "";
      const expected = translateDynamic(raw, locale());
      if (current === expected) return;
      raw = current;
      apply();
    });
    observer.observe(element, { attributes: true, attributeFilter: ["aria-label"] });
    apply();
    refreshers.add(apply);
    observers.push(observer);
  };

  const syncDynamic = (): void => {
    for (const selector of WRAPPED_SELECTORS) {
      document.querySelectorAll<HTMLElement>(selector).forEach(wrap);
    }
    const controls = document.querySelector<HTMLElement>("#controls");
    if (controls) observeText(controls);
    const loading = document.querySelector<HTMLElement>("#loading");
    if (loading) observeText(loading);
    const missionList = document.querySelector<HTMLElement>("#mission-list");
    if (missionList) observeText(missionList);
    const wanted = document.querySelector<HTMLElement>("#wanted");
    if (wanted) observeWanted(wanted);
  };

  const bodyObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const added of mutation.addedNodes) {
        if (added.nodeType !== Node.ELEMENT_NODE) continue;
        const element = added as Element;
        if (
          element.matches("#radio-station, .ball-dock") ||
          element.querySelector("#radio-station, .ball-dock")
        ) {
          syncDynamic();
          return;
        }
      }
    }
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });
  observers.push(bodyObserver);

  let lastLocale = locale();
  const applyLocale = (): void => {
    const next = locale();
    document.documentElement.lang = next;
    applyStaticLocale(document, next);
    for (const refresh of refreshers) refresh();
  };
  const unsubscribe = subscribePreferences((preferences) => {
    if (preferences.locale === lastLocale) return;
    lastLocale = preferences.locale;
    applyLocale();
  });

  syncDynamic();
  applyLocale();

  const cleanup = (): void => {
    unsubscribe();
    for (const observer of observers) observer.disconnect();
    observers.length = 0;
    refreshers.clear();
    installedCleanup = null;
  };
  installedCleanup = cleanup;
  return cleanup;
}
