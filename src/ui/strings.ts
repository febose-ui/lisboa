/**
 * W13 UI localization. `pt-PT` is the default locale and every user-facing
 * string in the overlay is resolved through this table, so a language switch
 * never leaves a stray English label behind.
 */
export type Locale = "pt-PT" | "en";

export const LOCALES: readonly Locale[] = ["pt-PT", "en"];

const EN = {
  enterNearbyVehicle: "E enter {vehicle}",
  vehicleCondition: "Vehicle condition",
  driveDirection: "Drive direction",
  graphicsTab: "Graphics",
  displayTab: "Display",
  cameraTab: "Camera",
  controlsTab: "Controls",
  graphicsHelp: "Higher render scales sharpen distant details. Lower the scale to ease GPU load.",
  captionSize: "Caption size",
  captionBackground: "Caption background",
  colourVision: "Colour vision",
  visionStandard: "Standard",
  visionDeuteranopia: "Deuteranopia (green-weak)",
  visionProtanopia: "Protanopia (red-weak)",
  visionTritanopia: "Tritanopia (blue-weak)",
  highContrast: "High-contrast HUD",
  fieldOfView: "Field of view",
  toggleSprint: "Sprint: press to toggle",
  reduceFlashing: "Reduce flashing lights",
  visionHelp:
    "Map, radar, route and wanted colours change to stay distinct. Radar symbols stay on.",
  exposureLock: "Lock exposure",
  profileDraws: "{calls} draws · {triangles} triangles",
  profilePrograms: "{count} programs · ~{size} MiB",
  profileInclusive: "Overlapping GPU intervals · do not add",
  profilePending: "measuring",
  profileUnavailable: "unavailable",
  frameRateCap: "Frame rate limit",
  filmGrain: "Film grain",
  vignette: "Vignette",
  motionBlur: "Motion blur while driving",
  distantBlur: "Distant blur",
  rerunBenchmark: "Re-run benchmark",
  benchmarking: "Testing graphics…",
  graphicsCustom: "Custom",
  graphicsAuto: "Auto",
  appName: "LISBOA",
  map: "Map",
  close: "Close",
  gps: "GPS",
  gpsIdle: "No destination set",
  gpsPlanning: "Planning route…",
  gpsArrived: "You have arrived",
  travel: "Travel",
  gpsNoPosition: "Waiting for your position",
  gpsDestination: "To {destination}",
  gpsSummary: "{distance} · {duration}",
  gpsArrival: "Arrive at {time}",
  gpsFailed: "No route available",
  gpsFailedStart: "You are off the road network",
  gpsFailedGoal: "That destination is off the road network",
  gpsFailedUnreachable: "No connected road route",
  distance: "Distance",
  duration: "Duration",
  route: "Route",
  routeStart: "Start",
  routeEnd: "Destination",
  speed: "Speed",
  health: "Health",
  money: "Cash",
  time: "Time",
  mission: "Mission",
  noMission: "No active mission",
  mapTitle: "Road map",
  mapHint: "Drag to pan · wheel to zoom · click to route",
  mapHintTouch: "Drag to pan · pinch to zoom · tap to route",
  mapLegend: "Road classes",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  resetView: "Reset view",
  oneWay: "One-way",
  north: "N",
  minimap: "Minimap",
  phone: "Phone",
  phoneTitle: "Phone",
  phoneGps: "GPS",
  phoneMessages: "Messages",
  phoneAbout: "About",
  messagesEmpty: "No messages",
  pause: "Paused",
  pauseSubtitle: "The city waits.",
  resume: "Resume",
  settings: "Settings",
  credits: "Credits",
  language: "Language",
  minimapRotation: "Minimap orientation",
  northUp: "North up",
  headingUp: "Heading up",
  showArrows: "One-way arrows",
  showLabels: "Place labels",
  units: "Speed units",
  metric: "Metric (km/h)",
  imperial: "Imperial (mph)",
  mapStyle: "Map style",
  styleLight: "Paper",
  styleDark: "Night",
  dataSources: "Data sources",
  creditsIntro:
    "LISBOA combines open geographic data with original game art. Geographic data keeps its own licence and is credited separately below.",
  gameAssets: "Game art and audio",
  gameAssetsValue: "Original or CC0, made for this project.",
  contract: "Version",
  fixtureBadge: "Demo world",
  fixtureNotice:
    "This demo uses an original road network made for testing. It is not real map data, does not depict Lisbon, and is not derived from the sources listed above.",
  sourceLicence: "Licence: {licence}",
  sourceVersion: "Version: {version}",
  openSource: "Open source page",
  driving: "km/h",
  unitsMph: "mph",
  metres: "{value} m",
  kilometres: "{value} km",
  minutes: "{value} min",
  hoursMinutes: "{hours} h {minutes} min",
  seconds: "{value} s",
  hint: "M map · P phone · Esc pause",
  hudHintMuted: "Map and GPS ready",
  roadMotorway: "Motorway",
  roadTrunk: "Trunk",
  roadPrimary: "Primary",
  roadSecondary: "Secondary",
  roadTertiary: "Tertiary",
  roadResidential: "Residential",
  roadUnclassified: "Unclassified",
  roadService: "Service",
  roadLivingStreet: "Living street",
  roadPedestrian: "Pedestrian",
  roadPath: "Path",
  phoneMessageFrom: "From {name}",
  tackDestination: "Route",
  layerGround: "Ground level",
  layerBridge: "Bridge",
  layerTunnel: "Tunnel",
  closePanel: "Close panel",
  fixtureLabel: "Demo world",
  attributionFallback: "Source attribution unavailable",
} as const;

export type UiStringKey = keyof typeof EN;
export type UiStrings = { readonly [K in UiStringKey]: string };

const PT: UiStrings = {
  enterNearbyVehicle: "E entrar · {vehicle}",
  vehicleCondition: "Estado do veículo",
  driveDirection: "Sentido de marcha",
  graphicsTab: "Gráficos",
  displayTab: "Ecrã",
  cameraTab: "Câmara",
  controlsTab: "Controlos",
  graphicsHelp:
    "Uma escala de renderização maior melhora a nitidez à distância. Reduza a escala para aliviar a carga da placa gráfica.",
  captionSize: "Tamanho das legendas",
  captionBackground: "Fundo das legendas",
  colourVision: "Visão das cores",
  visionStandard: "Padrão",
  visionDeuteranopia: "Deuteranopia (verde fraco)",
  visionProtanopia: "Protanopia (vermelho fraco)",
  visionTritanopia: "Tritanopia (azul fraco)",
  highContrast: "HUD de alto contraste",
  fieldOfView: "Campo de visão",
  toggleSprint: "Correr: premir para alternar",
  reduceFlashing: "Reduzir luzes intermitentes",
  visionHelp:
    "As cores do mapa, do radar, da rota e da procura mudam para se distinguirem. Os símbolos do radar ficam visíveis.",
  exposureLock: "Bloquear exposição",
  profileDraws: "{calls} chamadas · {triangles} triângulos",
  profilePrograms: "{count} programas · ~{size} MiB",
  profileInclusive: "Intervalos da GPU sobrepostos · não somar",
  profilePending: "a medir",
  profileUnavailable: "indisponível",
  frameRateCap: "Limite de fotogramas por segundo",
  filmGrain: "Grão de película",
  vignette: "Vinheta",
  motionBlur: "Desfocagem de movimento ao conduzir",
  distantBlur: "Desfocagem ao longe",
  rerunBenchmark: "Repetir teste de desempenho",
  benchmarking: "A testar os gráficos…",
  graphicsCustom: "Personalizado",
  graphicsAuto: "Automático",
  appName: "LISBOA",
  map: "Mapa",
  close: "Fechar",
  gps: "GPS",
  gpsIdle: "Sem destino definido",
  gpsPlanning: "A calcular rota…",
  gpsArrived: "Chegou ao destino",
  travel: "Viajar",
  gpsNoPosition: "À espera da sua posição",
  gpsDestination: "Até {destination}",
  gpsSummary: "{distance} · {duration}",
  gpsArrival: "Chegada às {time}",
  gpsFailed: "Sem rota disponível",
  gpsFailedStart: "Está fora da rede viária",
  gpsFailedGoal: "Esse destino está fora da rede viária",
  gpsFailedUnreachable: "Sem ligação rodoviária",
  distance: "Distância",
  duration: "Duração",
  route: "Rota",
  routeStart: "Início",
  routeEnd: "Destino",
  speed: "Velocidade",
  health: "Saúde",
  money: "Dinheiro",
  time: "Hora",
  mission: "Missão",
  noMission: "Sem missão ativa",
  mapTitle: "Mapa rodoviário",
  mapHint: "Arraste para mover · roda para ampliar · clique para traçar a rota",
  mapHintTouch: "Arraste para mover · afaste os dedos para ampliar · toque para traçar a rota",
  mapLegend: "Classes de via",
  zoomIn: "Ampliar",
  zoomOut: "Reduzir",
  resetView: "Recentrar",
  oneWay: "Sentido único",
  north: "N",
  minimap: "Minimapa",
  phone: "Telemóvel",
  phoneTitle: "Telemóvel",
  phoneGps: "GPS",
  phoneMessages: "Mensagens",
  phoneAbout: "Sobre",
  messagesEmpty: "Sem mensagens",
  pause: "Pausa",
  pauseSubtitle: "A cidade espera.",
  resume: "Continuar",
  settings: "Definições",
  credits: "Créditos",
  language: "Idioma",
  minimapRotation: "Orientação do minimapa",
  northUp: "Norte para cima",
  headingUp: "Direção para cima",
  showArrows: "Setas de sentido único",
  showLabels: "Nomes dos lugares",
  units: "Unidades de velocidade",
  metric: "Métrico (km/h)",
  imperial: "Imperial (mph)",
  mapStyle: "Estilo do mapa",
  styleLight: "Papel",
  styleDark: "Noite",
  dataSources: "Fontes de dados",
  creditsIntro:
    "LISBOA combina dados geográficos abertos com arte original. Os dados geográficos mantêm a sua própria licença e são creditados em separado abaixo.",
  gameAssets: "Arte e áudio do jogo",
  gameAssetsValue: "Originais ou CC0, criados para este projeto.",
  contract: "Versão",
  fixtureBadge: "Mundo de demonstração",
  fixtureNotice:
    "Esta demonstração usa uma rede viária original criada para testes. Não são dados cartográficos reais, não representam Lisboa e não derivam das fontes acima.",
  sourceLicence: "Licença: {licence}",
  sourceVersion: "Versão: {version}",
  openSource: "Abrir página da fonte",
  driving: "km/h",
  unitsMph: "mph",
  metres: "{value} m",
  kilometres: "{value} km",
  minutes: "{value} min",
  hoursMinutes: "{hours} h {minutes} min",
  seconds: "{value} s",
  hint: "M mapa · P telemóvel · Esc pausa",
  hudHintMuted: "Mapa e GPS prontos",
  roadMotorway: "Autoestrada",
  roadTrunk: "Via rápida",
  roadPrimary: "Via principal",
  roadSecondary: "Secundária",
  roadTertiary: "Terciária",
  roadResidential: "Residencial",
  roadUnclassified: "Não classificada",
  roadService: "Serviço",
  roadLivingStreet: "Zona residencial",
  roadPedestrian: "Pedonal",
  roadPath: "Caminho",
  phoneMessageFrom: "De {name}",
  tackDestination: "Traçar",
  layerGround: "Nível do solo",
  layerBridge: "Ponte",
  layerTunnel: "Túnel",
  closePanel: "Fechar painel",
  fixtureLabel: "Mundo de demonstração",
  attributionFallback: "Atribuição da fonte indisponível",
};

export const STRINGS: Readonly<Record<Locale, UiStrings>> = { "pt-PT": PT, en: EN };

export const ROAD_LABEL_KEYS = {
  motorway: "roadMotorway",
  trunk: "roadTrunk",
  primary: "roadPrimary",
  secondary: "roadSecondary",
  tertiary: "roadTertiary",
  residential: "roadResidential",
  unclassified: "roadUnclassified",
  service: "roadService",
  living_street: "roadLivingStreet",
  pedestrian: "roadPedestrian",
  path: "roadPath",
} as const satisfies Record<string, UiStringKey>;

export type StringVars = Readonly<Record<string, string | number>>;

export function strings(locale: Locale): UiStrings {
  return STRINGS[locale];
}

/** Replace `{name}` placeholders without touching unrelated braces. */
export function interpolate(template: string, vars: StringVars = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value === undefined ? match : String(value);
  });
}

export function translate(locale: Locale, key: UiStringKey, vars?: StringVars): string {
  return interpolate(strings(locale)[key], vars);
}

export function intlLocale(locale: Locale): string {
  return locale === "pt-PT" ? "pt-PT" : "en-GB";
}

const NUMBER_FORMATS = new Map<string, Intl.NumberFormat>();
const MONEY_FORMATS = new Map<Locale, Intl.NumberFormat>();

function fixedNumber(value: number, locale: Locale, digits: number): string {
  const key = `${intlLocale(locale)}:${digits}`;
  let formatter = NUMBER_FORMATS.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlLocale(locale), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    NUMBER_FORMATS.set(key, formatter);
  }
  return formatter.format(value);
}

function moneyFormat(locale: Locale): Intl.NumberFormat {
  let formatter = MONEY_FORMATS.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlLocale(locale), {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 0,
    });
    MONEY_FORMATS.set(locale, formatter);
  }
  return formatter;
}

export function formatDistance(
  metres: number,
  locale: Locale,
  units: "metric" | "imperial" = "metric",
): string {
  const safe = Number.isFinite(metres) ? Math.max(0, metres) : 0;
  if (units === "imperial") {
    const miles = safe / 1609.344;
    return miles < 0.1 ? `${Math.round(safe / 0.3048)} ft` : `${fixedNumber(miles, locale, 1)} mi`;
  }
  if (safe < 1000) {
    return translate(locale, "metres", { value: Math.round(safe) });
  }
  return translate(locale, "kilometres", { value: fixedNumber(safe / 1000, locale, 1) });
}

export function formatDuration(seconds: number, locale: Locale): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes < 1) return translate(locale, "seconds", { value: Math.round(safe) });
  if (totalMinutes < 60) return translate(locale, "minutes", { value: totalMinutes });
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return translate(locale, "hoursMinutes", { hours, minutes });
}

/** Format decimal hours as a 24-hour clock, the convention in both locales. */
export function formatClock(hours: number): string {
  const wrapped = (((Number.isFinite(hours) ? hours : 0) % 24) + 24) % 24;
  const totalMinutes = Math.round(wrapped * 60) % (24 * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatSpeed(
  speedMps: number,
  locale: Locale,
  units: "metric" | "imperial",
): string {
  const safe = Number.isFinite(speedMps) ? Math.max(0, speedMps) : 0;
  const value = units === "imperial" ? safe * 2.2369362920544 : safe * 3.6;
  return String(Math.round(value));
}

export function formatMoney(euros: number, locale: Locale): string {
  const safe = Number.isFinite(euros) ? euros : 0;
  return moneyFormat(locale).format(safe);
}

export function roadLabel(locale: Locale, roadClass: string): string {
  const key = (ROAD_LABEL_KEYS as Record<string, UiStringKey>)[roadClass];
  return key ? strings(locale)[key] : roadClass;
}
