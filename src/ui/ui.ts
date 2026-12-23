import {
  CONTRACT_VERSION,
  type BoundsXZ,
  type GeoPoint,
  type GeoSource,
  type LocalizedText,
  type RoadClass,
  type RoadGraph,
  type Vec2,
  type Vec3,
} from "../contracts";
import { CREDIT_ENTRIES, uncreditedSources } from "./credits";
import { createDiagnosticsPublisher } from "./diagnostics";
import { MAP_THEMES, MapPainter, type MapTheme } from "./map-painter";
import {
  getPreferences,
  setPreferences,
  storedPreferences,
  subscribePreferences,
} from "./preferences";
import {
  emptyRoutePlan,
  planRoute,
  planarDistance,
  routeDiagnostics,
  type RouteOptions,
  type RoutePlan,
  type RouteStatus,
} from "./route";
import {
  formatClock,
  formatDistance,
  formatDuration,
  formatMoney,
  formatSpeed,
  roadLabel,
  STRINGS,
  translate,
  type Locale,
  type StringVars,
  type UiStringKey,
  type UiStrings,
} from "./strings";
import { UI_STYLES } from "./styles";
import type {
  MapDestination,
  MapDiagnostics,
  MapLabel,
  MapSettings,
  MapThemeName,
  MapWater,
  MinimapOrientation,
  PhoneMessage,
  PlayerPose,
  SpeedUnits,
} from "./types";

/**
 * Mountable W13 overlay: HUD, minimap, full road map with A* GPS, phone, pause
 * menu, settings and manifest-driven credits.
 *
 * The only world dependency is the contract `RoadGraph`; attribution comes
 * from the manifest's `sources`. The caller owns the game loop, so the API is
 * a small imperative handle with `dispose()`.
 */

export interface MapUiOptions {
  readonly roadGraph: RoadGraph;
  readonly turnPolicy?: RouteOptions["turnPolicy"];
  /** `ChunkManifest.sources`; rendered verbatim in the credits panel. */
  readonly sources?: readonly GeoSource[];
  readonly locale?: Locale;
  readonly host?: HTMLElement;
  /**
   * Element that receives the W15 diagnostics. Defaults to `#game` if it
   * exists. Pass `null` to disable DOM diagnostics but keep the QA hook.
   */
  readonly diagnosticsElement?: HTMLElement | null;
  /** True only for the synthetic demo; never for real geodata. */
  readonly fixture?: boolean;
  readonly theme?: MapThemeName;
  readonly labels?: readonly MapLabel[];
  readonly water?: readonly MapWater[];
  readonly pois?: readonly GeoPoint[];
  readonly destinations?: readonly MapDestination[];
  readonly messages?: readonly PhoneMessage[];
  readonly player?: { readonly position: Vec2; readonly heading?: number };
  readonly clockHours?: number;
  readonly moneyEur?: number;
  readonly health?: number;
  readonly defaultRoute?: {
    readonly start: Vec2;
    readonly end: Vec2;
    readonly label?: LocalizedText;
  };
  readonly minimapOrientation?: MinimapOrientation;
  readonly minimapRadiusM?: number;
  readonly units?: SpeedUnits;
  readonly oneWayArrows?: boolean;
  readonly showLabels?: boolean;
  readonly maxSnapDistanceM?: number;
  readonly onPauseChange?: (paused: boolean) => void;
  readonly onRouteChange?: (plan: RoutePlan | null) => void;
  readonly captureSize?: number;
  readonly publishDiagnostics?: boolean;
  readonly minimapId?: string;
  readonly externalMinimap?: boolean;
  readonly className?: string;
}

export interface MapUiHandle {
  readonly element: HTMLElement;
  readonly minimap: HTMLCanvasElement;
  readonly canvas: HTMLCanvasElement;
  readonly settings: Readonly<MapSettings>;
  readonly route: RoutePlan | null;
  readonly diagnostics: MapDiagnostics;
  setLocale(locale: Locale): void;
  setPlayer(position: Vec2 | Vec3, heading?: number, speedMps?: number): void;
  setSpeed(speedMps: number): void;
  setHealth(value: number): void;
  setMoney(euros: number): void;
  setClock(hours: number): void;
  setMission(label: LocalizedText | null): void;
  setRoute(plan: RoutePlan | null, label?: LocalizedText | null): void;
  planTo(goal: Vec2, label?: LocalizedText | null): RoutePlan;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  openMap(open?: boolean): void;
  openPhone(open?: boolean): void;
  openSettings(open?: boolean): void;
  openCredits(open?: boolean): void;
  setSettings(settings: Partial<MapSettings>): void;
  captureTopDown(bounds?: unknown, options?: unknown): string;
  redraw(): void;
  dispose(): void;
}

type PhoneTab = "gps" | "messages" | "about";
type SheetKind = "settings" | "credits";

const LEGEND_CLASSES: readonly RoadClass[] = [
  "motorway",
  "primary",
  "secondary",
  "residential",
  "service",
  "path",
];

const FAILURE_KEYS: Readonly<Record<Exclude<RouteStatus, "ok">, UiStringKey>> = {
  "no-start-position": "gpsNoPosition",
  "start-off-network": "gpsFailedStart",
  "goal-off-network": "gpsFailedGoal",
  unreachable: "gpsFailedUnreachable",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function uiButton(text: string, action: string, className = "lisboa-btn"): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.dataset.action = action;
  return node;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Avoid redundant DOM writes when the host updates the pose every frame. */
function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function asBounds(value: unknown): BoundsXZ | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const minX = record.minX;
  const minZ = record.minZ;
  const maxX = record.maxX;
  const maxZ = record.maxZ;
  if (
    typeof minX !== "number" ||
    typeof minZ !== "number" ||
    typeof maxX !== "number" ||
    typeof maxZ !== "number" ||
    ![minX, minZ, maxX, maxZ].every((entry) => Number.isFinite(entry))
  ) {
    return null;
  }
  return { minX, minZ, maxX, maxZ };
}

interface DragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly center: Vec2;
  moved: boolean;
}

export function mountMapUi(options: MapUiOptions): MapUiHandle {
  const graph = options.roadGraph;
  const routeOptions: RouteOptions = {
    maxSnapDistanceM: options.maxSnapDistanceM,
    turnPolicy: options.turnPolicy,
  };
  const painter = new MapPainter(graph, {
    labels: options.labels,
    water: options.water,
    pois: options.pois,
  });

  const stored = storedPreferences();
  const defaults = getPreferences();
  let locale: Locale = stored.locale ?? options.locale ?? "pt-PT";
  let settings: MapSettings = {
    locale,
    minimap: stored.minimap ?? options.minimapOrientation ?? defaults.minimap,
    oneWayArrows: stored.oneWayArrows ?? options.oneWayArrows ?? defaults.oneWayArrows,
    labels: stored.showLabels ?? options.showLabels ?? defaults.showLabels,
    units: stored.units ?? options.units ?? defaults.units,
    theme: stored.mapTheme ?? options.theme ?? defaults.mapTheme,
  };
  let player: PlayerPose | null = options.player
    ? {
        position: { x: options.player.position.x, z: options.player.position.z },
        heading: options.player.heading ?? 0,
        speedMps: 0,
        mode: "on-foot",
      }
    : null;
  let clockHours = options.clockHours ?? 15;
  let moneyEur = options.moneyEur ?? 40;
  let health = clamp(options.health ?? 1, 0, 1);
  let mission: LocalizedText | null = null;
  let route: RoutePlan | null = null;
  let routeLabel: LocalizedText | null = null;
  let paused = false;
  let mapOpen = false;
  let phoneOpen = false;
  let phoneTab: PhoneTab = "gps";
  let sheet: SheetKind | null = null;
  let destroyed = false;
  let frameHandle = 0;
  let viewCenter: Vec2 = { x: 0, z: 0 };
  let viewScale = 1;
  let viewInitialized = false;
  let drag: DragState | null = null;
  let disconnectResize: (() => void) | null = null;
  let returnFocus: HTMLElement | null = null;
  let returnFocusKeyboard = false;

  function panelOpen(): boolean {
    return mapOpen || phoneOpen || sheet !== null;
  }

  function rememberFocus(): void {
    if (panelOpen()) return;
    const active = document.activeElement;
    returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    returnFocusKeyboard = returnFocus?.matches(":focus-visible") ?? false;
  }

  function restoreFocus(): void {
    if (panelOpen()) return;
    const target = returnFocus;
    const keyboard = returnFocusKeyboard;
    returnFocus = null;
    returnFocusKeyboard = false;
    // A mouse or touch player's next Tab belongs to the game (the character
    // wheel), not to the HUD ring the restored focus would look keyboard-made.
    if (keyboard && target?.isConnected) target.focus({ preventScroll: true });
  }

  const diagnosticsElement =
    options.diagnosticsElement !== undefined
      ? options.diagnosticsElement
      : document.querySelector<HTMLElement>("#game");
  const publisher = createDiagnosticsPublisher();
  const destinations = options.destinations ?? [];
  const messages = options.messages ?? [];
  const sources = options.sources ?? [];
  const minimapRadiusM = Math.max(40, options.minimapRadiusM ?? 150);

  function t(key: UiStringKey, vars?: StringVars): string {
    return translate(locale, key, vars);
  }

  if (options.defaultRoute) {
    const planned = planRoute(
      graph,
      options.defaultRoute.start,
      options.defaultRoute.end,
      routeOptions,
    );
    route = planned;
    routeLabel = options.defaultRoute.label ?? null;
    if (!player) {
      player = {
        position: { x: options.defaultRoute.start.x, z: options.defaultRoute.start.z },
        heading: 0,
        speedMps: 0,
        mode: "on-foot",
      };
    }
  }

  // ---------------------------------------------------------------- DOM ---

  const root = el("div", options.className ? `lisboa-ui ${options.className}` : "lisboa-ui");
  root.dataset.locale = locale;
  root.dataset.theme = settings.theme;
  const style = el("style");
  style.textContent = UI_STYLES;
  root.append(style);

  const minimapFrame = el("div", "lisboa-minimap-frame");
  const minimapCanvas = el("canvas", "lisboa-minimap");
  minimapCanvas.id = options.minimapId ?? "minimap";
  minimapCanvas.dataset.role = "minimap";
  minimapCanvas.dataset.i18nAria = "minimap";
  const minimapMeta = el("div", "lisboa-minimap-meta");
  const minimapRouteText = el("span", undefined, "");
  const minimapClockText = el("span", undefined, "");
  minimapMeta.append(minimapRouteText, minimapClockText);
  minimapFrame.append(minimapCanvas, minimapMeta);

  const gpsCard = el("section", "lisboa-gps");
  const gpsMark = el("span", "lisboa-gps-mark");
  gpsMark.setAttribute("aria-hidden", "true");
  const gpsCopy = el("div", "lisboa-gps-copy");
  const gpsKicker = el("p", "lisboa-kicker", "GPS");
  const gpsTitle = el("p", "lisboa-gps-title", "");
  const gpsDetail = el("p", "lisboa-gps-detail", "");
  gpsCopy.append(gpsKicker, gpsTitle, gpsDetail);
  gpsCard.append(gpsMark, gpsCopy);

  const bottomLeft = el("div", "lisboa-bottom-left");
  const speedCard = el("div", "lisboa-speed-card");
  const speedValue = el("span", "lisboa-speed-value", "0");
  const speedUnit = el("span", "lisboa-speed-unit", "");
  speedCard.append(speedValue, speedUnit);
  const statusRow = el("div", "lisboa-status-row");
  const clockPill = el("span", "lisboa-pill", "");
  const moneyPill = el("span", "lisboa-pill", "");
  const healthWrap = el("span", "lisboa-health");
  healthWrap.setAttribute("role", "progressbar");
  healthWrap.setAttribute("aria-valuemin", "0");
  healthWrap.setAttribute("aria-valuemax", "100");
  healthWrap.dataset.i18nAria = "health";
  const healthBar = el("span");
  healthWrap.append(healthBar);
  statusRow.append(clockPill, moneyPill, healthWrap);
  bottomLeft.append(speedCard, statusRow);

  const missionCard = el("section", "lisboa-mission-card");
  const missionKicker = el("p", "lisboa-kicker");
  missionKicker.dataset.i18n = "mission";
  const missionText = el("p", "lisboa-mission-text", "");
  missionCard.append(missionKicker, missionText);

  const hint = el("p", "lisboa-hint");
  hint.dataset.i18n = "hint";

  const fixtureBadge = el("div", "lisboa-fixture-badge");
  const fixtureLabel = el("span");
  fixtureLabel.dataset.i18n = "fixtureBadge";
  const fixtureDot = el("span", "lisboa-fixture-dot");
  fixtureBadge.append(fixtureDot, fixtureLabel);
  fixtureBadge.hidden = !options.fixture;

  if (!options.externalMinimap) root.append(minimapFrame);
  root.append(gpsCard, bottomLeft, missionCard, hint, fixtureBadge);

  // Full map.
  const mapOverlay = el("div", "lisboa-map-overlay");
  mapOverlay.hidden = true;
  const mapPanel = el("section", "lisboa-map-panel");
  mapPanel.tabIndex = -1;
  mapPanel.setAttribute("role", "dialog");
  mapPanel.setAttribute("aria-modal", "true");
  mapPanel.setAttribute("aria-labelledby", "lisboa-map-title");
  const mapHeader = el("header", "lisboa-map-head");
  const mapHeading = el("div");
  const mapKicker = el("p", "lisboa-kicker", "GPS");
  const mapTitle = el("h2", undefined, "");
  mapTitle.id = "lisboa-map-title";
  mapTitle.dataset.i18n = "mapTitle";
  mapHeading.append(mapKicker, mapTitle);
  const mapActions = el("div", "lisboa-map-actions");
  const zoomOut = uiButton("−", "zoom-out", "lisboa-icon-btn");
  zoomOut.dataset.i18nAria = "zoomOut";
  const zoomIn = uiButton("+", "zoom-in", "lisboa-icon-btn");
  zoomIn.dataset.i18nAria = "zoomIn";
  const resetViewButton = uiButton("", "reset-view", "lisboa-btn lisboa-btn-ghost");
  resetViewButton.dataset.i18n = "resetView";
  const closeMapButton = uiButton("", "close-map", "lisboa-btn lisboa-btn-primary");
  closeMapButton.dataset.i18n = "close";
  const clearRoute = uiButton("", "clear-route", "lisboa-btn lisboa-btn-ghost");
  clearRoute.dataset.i18n = "clearRoute";
  mapActions.append(zoomOut, zoomIn, resetViewButton, clearRoute, closeMapButton);
  mapHeader.append(mapHeading, mapActions);
  const mapStage = el("div", "lisboa-map-stage");
  const mapCanvas = el("canvas", "lisboa-map-canvas");
  mapCanvas.dataset.i18nAria = "mapCanvasLabel";
  const scaleBar = el("div", "lisboa-scale-bar");
  const scaleLine = el("span", "lisboa-scale-line");
  const scaleText = el("span", undefined, "");
  scaleBar.append(scaleText, scaleLine);
  const mapPlace = el("div", "lisboa-map-place");
  mapPlace.hidden = true;
  mapStage.append(mapCanvas, scaleBar, mapPlace);
  const mapFoot = el("footer", "lisboa-map-foot");
  const legend = el("div", "lisboa-legend");
  const mapHint = el("p", "lisboa-map-hint");
  mapHint.dataset.i18n = "mapHint";
  mapFoot.append(legend, mapHint);
  const places = el("nav", "lisboa-places");
  places.dataset.i18nAria = "mapDestinations";
  for (const destination of destinations) {
    const button = uiButton(destination.label[locale], "plan-destination", "lisboa-btn");
    button.dataset.id = destination.id;
    places.append(button);
  }
  mapPanel.append(mapHeader);
  if (destinations.length) mapPanel.append(places);
  mapPanel.append(mapStage, mapFoot);
  mapOverlay.append(mapPanel);

  // Phone.
  const phoneOverlay = el("div", "lisboa-modal");
  phoneOverlay.hidden = true;
  const phone = el("section", "lisboa-phone");
  phone.tabIndex = -1;
  phone.setAttribute("role", "dialog");
  phone.setAttribute("aria-modal", "true");
  phone.setAttribute("aria-labelledby", "lisboa-phone-title");
  const phoneTop = el("div", "lisboa-phone-top");
  const phoneClock = el("span", "lisboa-phone-time", "");
  const notch = el("span", "lisboa-phone-notch");
  const battery = el("span", "lisboa-phone-battery", "100%");
  phoneTop.append(phoneClock, notch, battery);
  const phoneHeader = el("header", "lisboa-phone-head");
  const phoneTitle = el("h2", undefined, "");
  phoneTitle.id = "lisboa-phone-title";
  phoneTitle.dataset.i18n = "phoneTitle";
  const closePhoneButton = uiButton("×", "close-phone", "lisboa-phone-close");
  closePhoneButton.dataset.i18nAria = "close";
  phoneHeader.append(phoneTitle, closePhoneButton);
  const phoneTabs = el("nav", "lisboa-phone-tabs");
  phoneTabs.dataset.i18nAria = "phoneTitle";
  phoneTabs.setAttribute("aria-label", t("phoneTitle"));
  const phoneBody = el("div", "lisboa-phone-body");
  phoneBody.id = "lisboa-phone-panel";
  phoneBody.setAttribute("role", "tabpanel");
  const phoneHome = uiButton("", "close-phone", "lisboa-phone-home");
  phoneHome.dataset.i18nAria = "closePanel";
  phone.append(phoneTop, phoneHeader, phoneTabs, phoneBody, phoneHome);
  phoneOverlay.append(phone);

  // Pause.
  const pauseOverlay = el("div", "lisboa-modal");
  pauseOverlay.hidden = true;
  const pauseDialog = el("section", "lisboa-dialog lisboa-pause");
  pauseDialog.tabIndex = -1;
  pauseDialog.setAttribute("role", "dialog");
  pauseDialog.setAttribute("aria-modal", "true");
  pauseDialog.setAttribute("aria-labelledby", "lisboa-pause-title");
  const pauseKicker = el("p", "lisboa-kicker", "LISBOA");
  const pauseTitle = el("h2");
  pauseTitle.id = "lisboa-pause-title";
  pauseTitle.dataset.i18n = "pause";
  const pauseSubtitle = el("p", "lisboa-muted");
  pauseSubtitle.dataset.i18n = "pauseSubtitle";
  const pauseMenu = el("div", "lisboa-menu");
  const resumeButton = uiButton("", "resume", "lisboa-btn lisboa-btn-primary");
  resumeButton.dataset.i18n = "resume";
  const pauseMapButton = uiButton("", "open-map");
  pauseMapButton.dataset.i18n = "map";
  const pauseSettingsButton = uiButton("", "open-settings");
  pauseSettingsButton.dataset.i18n = "settings";
  const pauseCreditsButton = uiButton("", "open-credits");
  pauseCreditsButton.dataset.i18n = "credits";
  pauseMenu.append(resumeButton, pauseMapButton, pauseSettingsButton, pauseCreditsButton);
  const pauseHint = el("p", "lisboa-small");
  pauseHint.dataset.i18n = "hint";
  pauseDialog.append(pauseKicker, pauseTitle, pauseSubtitle, pauseMenu, pauseHint);
  pauseOverlay.append(pauseDialog);

  // Settings and credits sheet.
  const sheetOverlay = el("div", "lisboa-modal lisboa-modal-top");
  sheetOverlay.hidden = true;
  const sheetDialog = el("section", "lisboa-dialog lisboa-sheet");
  sheetDialog.tabIndex = -1;
  sheetDialog.setAttribute("role", "dialog");
  sheetDialog.setAttribute("aria-modal", "true");
  sheetDialog.setAttribute("aria-labelledby", "lisboa-sheet-title");
  const sheetHeader = el("header", "lisboa-sheet-head");
  const sheetTitle = el("h2", undefined, "");
  sheetTitle.id = "lisboa-sheet-title";
  const closeSheetButton = uiButton("×", "close-sheet", "lisboa-phone-close");
  closeSheetButton.dataset.i18nAria = "close";
  sheetHeader.append(sheetTitle, closeSheetButton);
  const sheetBody = el("div", "lisboa-sheet-body");
  sheetDialog.append(sheetHeader, sheetBody);
  sheetOverlay.append(sheetDialog);

  root.append(mapOverlay, phoneOverlay, pauseOverlay, sheetOverlay);

  const host = options.host ?? document.body;
  host.append(root);

  // ------------------------------------------------------------- render ---

  function applyLocale(): void {
    root.lang = locale;
    root.dataset.locale = locale;
    const table: UiStrings = STRINGS[locale];
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const key = node.dataset.i18n as UiStringKey | undefined;
      if (key && key in table) node.textContent = table[key];
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria as UiStringKey | undefined;
      if (key && key in table) node.setAttribute("aria-label", table[key]);
    }
    minimapCanvas.setAttribute("aria-label", table.minimap);
  }

  function renderLegend(): void {
    legend.replaceChildren();
    const theme: MapTheme = MAP_THEMES[settings.theme];
    for (const roadClass of LEGEND_CLASSES) {
      const item = el("span", "lisboa-legend-item");
      const swatch = el("span", "lisboa-legend-swatch");
      swatch.style.background = theme.fill[roadClass];
      item.append(swatch, document.createTextNode(roadLabel(locale, roadClass)));
      legend.append(item);
    }
    if (settings.oneWayArrows) {
      const item = el("span", "lisboa-legend-item");
      const swatch = el("span", "lisboa-legend-swatch");
      swatch.style.background = theme.textMuted;
      swatch.style.height = "2px";
      item.append(swatch, document.createTextNode(t("oneWay")));
      legend.append(item);
    }
  }

  function renderPhoneTabs(): void {
    phoneTabs.replaceChildren();
    const tabs: readonly { readonly id: PhoneTab; readonly key: UiStringKey }[] = [
      { id: "gps", key: "phoneGps" },
      { id: "messages", key: "phoneMessages" },
      { id: "about", key: "phoneAbout" },
    ];
    for (const tab of tabs) {
      const button = el("button", "lisboa-phone-tab", t(tab.key));
      button.type = "button";
      button.dataset.action = "phone-tab";
      button.dataset.tab = tab.id;
      button.setAttribute("role", "tab");
      button.id = `lisboa-phone-tab-${tab.id}`;
      button.setAttribute("aria-controls", "lisboa-phone-panel");
      button.setAttribute("aria-selected", String(phoneTab === tab.id));
      button.tabIndex = phoneTab === tab.id ? 0 : -1;
      phoneTabs.append(button);
    }
  }

  function renderPhone(): void {
    phoneClock.textContent = formatClock(clockHours);
    renderPhoneTabs();
    phoneBody.replaceChildren();

    if (phoneTab === "gps") {
      const section = el("section", "lisboa-phone-sec");
      section.append(el("h3", undefined, t("phoneGps")));
      if (destinations.length === 0) {
        section.append(el("p", "lisboa-small", t("gpsIdle")));
      }
      for (const destination of destinations) {
        const button = el("button", "lisboa-dest");
        button.type = "button";
        button.dataset.action = "plan-destination";
        button.dataset.id = destination.id;
        const copy = el("div");
        copy.append(
          el("strong", undefined, destination.label[locale]),
          el(
            "span",
            undefined,
            destination.kind === "mission"
              ? t("mission")
              : destination.kind === "service"
                ? t("roadService")
                : "GPS",
          ),
        );
        const distance =
          player !== null
            ? formatDistance(planarDistance(player.position, destination.position), locale)
            : "";
        button.append(copy, el("span", "lisboa-dest-distance", distance));
        section.append(button);
      }
      phoneBody.append(section);
    } else if (phoneTab === "messages") {
      const section = el("section", "lisboa-phone-sec");
      section.append(el("h3", undefined, t("phoneMessages")));
      if (messages.length === 0) section.append(el("p", "lisboa-small", t("messagesEmpty")));
      for (const message of messages) {
        const card = el("article", "lisboa-message");
        const header = el("header");
        const from = el("strong", undefined, message.from[locale]);
        const time = el("time", undefined, message.time);
        header.append(from, time);
        card.append(header, el("p", undefined, message.body[locale]));
        section.append(card);
      }
      phoneBody.append(section);
    } else {
      const section = el("section", "lisboa-phone-sec");
      section.append(el("h3", undefined, t("phoneAbout")));
      if (options.fixture) {
        section.append(el("p", "lisboa-small", t("fixtureNotice")));
      }
      section.append(el("p", "lisboa-small", `LISBOA · ${t("contract")} ${CONTRACT_VERSION}`));
      const creditsButton = uiButton(t("credits"), "phone-credits");
      creditsButton.style.marginTop = "10px";
      section.append(creditsButton);
      phoneBody.append(section);
    }
  }

  function renderSheet(): void {
    sheetOverlay.hidden = sheet === null;
    if (!sheet) return;
    const before = document.activeElement;
    const action =
      before instanceof HTMLElement && sheetBody.contains(before)
        ? before.dataset.action
        : undefined;
    const value =
      before instanceof HTMLElement && sheetBody.contains(before)
        ? before.dataset.value
        : undefined;
    sheetTitle.textContent = sheet === "settings" ? t("settings") : t("credits");
    sheetBody.replaceChildren();
    if (sheet === "settings") renderSettings();
    else renderCredits();
    if (action) {
      const selector = value
        ? `[data-action="${action}"][data-value="${value}"]`
        : `[data-action="${action}"]`;
      sheetBody.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    }
  }

  function segmented(
    label: string,
    entries: readonly {
      readonly value: string;
      readonly text: string;
      readonly selected: boolean;
      readonly action: string;
    }[],
  ): HTMLElement {
    const field = el("div", "lisboa-field");
    field.append(el("span", "lisboa-field-label", label));
    const row = el("div", "lisboa-seg");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    for (const entry of entries) {
      const button = uiButton(entry.text, entry.action);
      button.dataset.value = entry.value;
      button.setAttribute("aria-pressed", String(entry.selected));
      row.append(button);
    }
    field.append(row);
    return field;
  }

  function renderSettings(): void {
    const language = segmented(t("language"), [
      {
        value: "pt-PT",
        text: "Português",
        selected: locale === "pt-PT",
        action: "locale",
      },
      { value: "en", text: "English", selected: locale === "en", action: "locale" },
    ]);
    language.querySelectorAll<HTMLElement>("[data-value]").forEach((node) => {
      node.dataset.locale = node.dataset.value;
    });

    const rotation = segmented(t("minimapRotation"), [
      {
        value: "north",
        text: t("northUp"),
        selected: settings.minimap === "north",
        action: "minimap-rotation",
      },
      {
        value: "heading",
        text: t("headingUp"),
        selected: settings.minimap === "heading",
        action: "minimap-rotation",
      },
    ]);

    const theme = segmented(t("mapStyle"), [
      {
        value: "light",
        text: t("styleLight"),
        selected: settings.theme === "light",
        action: "theme",
      },
      {
        value: "dark",
        text: t("styleDark"),
        selected: settings.theme === "dark",
        action: "theme",
      },
    ]);

    const units = segmented(t("units"), [
      {
        value: "metric",
        text: t("metric"),
        selected: settings.units === "metric",
        action: "units",
      },
      {
        value: "imperial",
        text: t("imperial"),
        selected: settings.units === "imperial",
        action: "units",
      },
    ]);

    const toggles = el("div", "lisboa-field");
    toggles.append(el("span", "lisboa-field-label", t("map")));
    const toggleRow = el("div", "lisboa-seg");
    const arrows = uiButton(t("showArrows"), "toggle-arrows");
    arrows.setAttribute("aria-pressed", String(settings.oneWayArrows));
    const labels = uiButton(t("showLabels"), "toggle-labels");
    labels.setAttribute("aria-pressed", String(settings.labels));
    toggleRow.append(arrows, labels);
    toggles.append(toggleRow);

    sheetBody.append(language, rotation, theme, units, toggles);
  }

  function renderCredits(): void {
    const wrapper = el("div", "lisboa-credits");
    wrapper.append(el("p", "lisboa-small", t("creditsIntro")));
    wrapper.append(el("h3", undefined, t("dataSources")));

    const staticList = el("ul");
    const staticEntries = CREDIT_ENTRIES.map((entry) => ({
      name: t(entry.nameKey),
      value: t(entry.valueKey),
      licence: t(entry.licenceKey),
      ...(entry.url ? { url: entry.url } : {}),
    }));
    for (const entry of staticEntries) {
      const item = el("li");
      if (entry.url) {
        const link = el("a", undefined, entry.name);
        link.href = entry.url;
        link.target = "_blank";
        link.rel = "noreferrer noopener";
        item.append(link);
      } else {
        item.append(el("strong", undefined, entry.name));
      }
      item.append(el("p", "lisboa-credit-line", entry.value));
      item.append(el("p", "lisboa-credit-line", t("sourceLicence", { licence: entry.licence })));
      staticList.append(item);
    }
    wrapper.append(staticList);

    const extraSources = uncreditedSources(sources);
    if (extraSources.length > 0) {
      wrapper.append(el("h3", undefined, t("creditsManifestSources")));
      const list = el("ul");
      for (const source of extraSources) {
        const item = el("li");
        if (source.url) {
          const link = el("a", undefined, source.name);
          link.href = source.url;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
          item.append(link);
        } else {
          item.append(el("strong", undefined, source.name));
        }
        item.append(el("p", "lisboa-credit-line", source.attribution));
        item.append(el("p", "lisboa-credit-line", t("sourceLicence", { licence: source.license })));
        if (source.version) {
          item.append(
            el("p", "lisboa-credit-line", t("sourceVersion", { version: source.version })),
          );
        }
        list.append(item);
      }
      wrapper.append(list);
    } else if (sources.length === 0 && !options.fixture) {
      wrapper.append(el("p", "lisboa-small", t("attributionFallback")));
    }

    wrapper.append(el("h3", undefined, t("gameAssets")));
    wrapper.append(el("p", "lisboa-small", t("gameAssetsValue")));
    wrapper.append(el("h3", undefined, t("contract")));
    wrapper.append(el("p", "lisboa-small", `${CONTRACT_VERSION} · LISBOA`));

    if (options.fixture) {
      wrapper.append(el("p", "lisboa-fixture-notice", t("fixtureNotice")));
    }
    sheetBody.append(wrapper);
  }

  function updateMinimapMeta(): void {
    setText(
      minimapRouteText,
      route && route.status === "ok" && route.distanceM > 0
        ? formatDistance(route.distanceM, locale)
        : t("gpsIdle"),
    );
    setText(minimapClockText, formatClock(clockHours));
  }

  function updateHud(): void {
    setText(speedValue, formatSpeed(player?.speedMps ?? 0, locale, settings.units));
    setText(speedUnit, settings.units === "imperial" ? t("unitsMph") : t("driving"));
    setText(clockPill, formatClock(clockHours));
    setText(moneyPill, formatMoney(moneyEur, locale));
    const percent = Math.round(health * 100);
    const width = `${percent}%`;
    if (healthBar.style.width !== width) healthBar.style.width = width;
    const low = String(health < 0.3);
    if (healthWrap.dataset.low !== low) healthWrap.dataset.low = low;
    const ariaNow = String(percent);
    if (healthWrap.getAttribute("aria-valuenow") !== ariaNow) {
      healthWrap.setAttribute("aria-valuenow", ariaNow);
    }
    setText(missionText, mission ? mission[locale] : t("noMission"));
    const missionEmpty = mission ? "false" : "true";
    if (missionCard.dataset.empty !== missionEmpty) missionCard.dataset.empty = missionEmpty;

    const gpsStatus = !route ? "idle" : route.status === "ok" ? "active" : "failed";
    if (gpsCard.dataset.status !== gpsStatus) gpsCard.dataset.status = gpsStatus;
    if (!route) {
      setText(gpsTitle, player ? t("gpsIdle") : t("gpsNoPosition"));
      setText(gpsDetail, player ? t("hudHintMuted") : "");
    } else if (route.status === "ok") {
      const distance = formatDistance(route.distanceM, locale);
      const duration = formatDuration(route.durationS, locale);
      if (route.distanceM < 1) {
        setText(gpsTitle, t("gpsArrived"));
        setText(gpsDetail, routeLabel ? routeLabel[locale] : "");
      } else {
        setText(
          gpsTitle,
          routeLabel
            ? t("gpsDestination", { destination: routeLabel[locale] })
            : t("gpsSummary", { distance, duration }),
        );
        const arrival = formatClock(clockHours + route.durationS / 3600);
        setText(
          gpsDetail,
          [
            routeLabel ? t("gpsSummary", { distance, duration }) : "",
            t("gpsArrival", { time: arrival }),
          ]
            .filter(Boolean)
            .join(" · "),
        );
      }
    } else {
      setText(gpsTitle, t("gpsFailed"));
      setText(gpsDetail, t(FAILURE_KEYS[route.status]));
    }

    clearRoute.hidden = !route;
    const placeVisible = Boolean(route) && mapOpen;
    if (mapPlace.hidden !== !placeVisible) mapPlace.hidden = !placeVisible;
    setText(
      mapPlace,
      route?.status === "ok"
        ? [
            routeLabel?.[locale],
            formatDistance(route.distanceM, locale),
            formatDuration(route.durationS, locale),
            options.externalMinimap ? t("travelKey") : "",
          ]
            .filter(Boolean)
            .join("  ·  ")
        : (gpsDetail.textContent ?? ""),
    );
    updateMinimapMeta();
  }

  function syncPanels(): void {
    mapOverlay.hidden = !mapOpen;
    phoneOverlay.hidden = !phoneOpen;
    pauseOverlay.hidden = !(paused && !mapOpen && !phoneOpen && sheet === null);
    sheetOverlay.hidden = sheet === null;
    mapPanel.hidden = !mapOpen;
    phone.hidden = !phoneOpen;
    pauseDialog.hidden = !(paused && !mapOpen && !phoneOpen && sheet === null);
    sheetDialog.hidden = sheet === null;
    root.dataset.paused = String(paused);
    root.dataset.map = mapOpen ? "open" : "closed";
  }

  // ----------------------------------------------------------- geography ---

  function fitScale(width: number, height: number): number {
    const spanX = Math.max(1, painter.bounds.maxX - painter.bounds.minX);
    const spanZ = Math.max(1, painter.bounds.maxZ - painter.bounds.minZ);
    return Math.min(width / (spanX * 1.18), height / (spanZ * 1.18));
  }

  function clampCenter(center: Vec2): Vec2 {
    const spanX = painter.bounds.maxX - painter.bounds.minX;
    const spanZ = painter.bounds.maxZ - painter.bounds.minZ;
    const padX = spanX * 0.35 + 40;
    const padZ = spanZ * 0.35 + 40;
    return {
      x: clamp(center.x, painter.bounds.minX - padX, painter.bounds.maxX + padX),
      z: clamp(center.z, painter.bounds.minZ - padZ, painter.bounds.maxZ + padZ),
    };
  }

  function resetView(width?: number, height?: number): void {
    const w = width ?? mapCanvas.clientWidth ?? 800;
    const h = height ?? mapCanvas.clientHeight ?? 600;
    viewCenter = {
      x: (painter.bounds.minX + painter.bounds.maxX) / 2,
      z: (painter.bounds.minZ + painter.bounds.maxZ) / 2,
    };
    viewScale = fitScale(Math.max(40, w), Math.max(40, h));
    viewInitialized = true;
    scheduleDraw();
  }

  function screenToWorld(x: number, y: number, width: number, height: number): Vec2 {
    return {
      x: viewCenter.x + (x - width / 2) / viewScale,
      z: viewCenter.z + (y - height / 2) / viewScale,
    };
  }

  function zoomAt(factor: number, x?: number, y?: number): void {
    const width = Math.max(40, mapCanvas.clientWidth);
    const height = Math.max(40, mapCanvas.clientHeight);
    const sx = x ?? width / 2;
    const sy = y ?? height / 2;
    const minScale = fitScale(width, height) * 0.72;
    const maxScale = Math.max(2, fitScale(width, height) * 16);
    const nextScale = clamp(viewScale * factor, minScale, maxScale);
    const anchor = screenToWorld(sx, sy, width, height);
    viewCenter = clampCenter({
      x: anchor.x - (sx - width / 2) / nextScale,
      z: anchor.z - (sy - height / 2) / nextScale,
    });
    viewScale = nextScale;
    scheduleDraw();
  }

  function niceScaleDistance(scale: number): number {
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
    let best = steps[0] ?? 1;
    for (const step of steps) {
      if (step * scale <= 128) best = step;
      else break;
    }
    return best;
  }

  function updateScaleBar(): void {
    const metres = niceScaleDistance(viewScale);
    scaleLine.style.width = `${Math.max(16, Math.round(metres * viewScale))}px`;
    scaleText.textContent = formatDistance(metres, locale);
  }

  // ----------------------------------------------------------- painting ---

  function drawMinimap(): void {
    const minimapWidth = Math.max(80, Math.round(minimapCanvas.clientWidth || 180));
    const minimapHeight = Math.max(80, Math.round(minimapCanvas.clientHeight || minimapWidth));
    const minimapCenter = player
      ? player.position
      : {
          x: (painter.bounds.minX + painter.bounds.maxX) / 2,
          z: (painter.bounds.minZ + painter.bounds.maxZ) / 2,
        };
    const minimapScale = (Math.min(minimapWidth, minimapHeight) / 2 - 10) / minimapRadiusM;
    const minimapRotation = settings.minimap === "heading" ? (player?.heading ?? 0) : 0;
    painter.draw(minimapCanvas, {
      mode: "minimap",
      theme: MAP_THEMES[settings.theme],
      center: minimapCenter,
      scale: Math.max(0.02, minimapScale),
      rotation: minimapRotation,
      width: minimapWidth,
      height: minimapHeight,
      route,
      player: player ? { position: player.position, heading: player.heading } : null,
      settings: { oneWayArrows: false, labels: settings.labels },
      locale,
    });
  }
  function drawNow(): void {
    if (destroyed) return;
    if (!options.externalMinimap) drawMinimap();
    if (!mapOpen) return;
    const width = Math.round(mapCanvas.clientWidth);
    const height = Math.round(mapCanvas.clientHeight);
    if (width < 2 || height < 2) return;
    if (!viewInitialized) resetView(width, height);
    painter.draw(mapCanvas, {
      mode: "full",
      theme: MAP_THEMES[settings.theme],
      center: viewCenter,
      scale: viewScale,
      rotation: 0,
      width,
      height,
      route,
      player: player ? { position: player.position, heading: player.heading } : null,
      settings: { oneWayArrows: settings.oneWayArrows, labels: settings.labels },
      locale,
      showGrid: true,
    });
    updateScaleBar();
  }

  function scheduleDraw(): void {
    if (destroyed || frameHandle !== 0 || (options.externalMinimap && !mapOpen)) return;
    if (typeof requestAnimationFrame !== "function") {
      drawNow();
      return;
    }
    frameHandle = requestAnimationFrame(() => {
      frameHandle = 0;
      drawNow();
    });
  }

  // ------------------------------------------------------------- panels ---

  function setPaused(value: boolean): void {
    if (paused === value) return;
    if (value) rememberFocus();
    paused = value;
    syncPanels();
    if (value) {
      requestAnimationFrame(() => {
        if (
          paused &&
          !mapOpen &&
          !phoneOpen &&
          sheet === null &&
          !pauseDialog.contains(document.activeElement)
        ) {
          pauseDialog.focus({ preventScroll: true });
        }
      });
    } else {
      restoreFocus();
    }
    options.onPauseChange?.(paused);
  }

  function setMapOpen(open: boolean): void {
    if (mapOpen === open) return;
    if (open) rememberFocus();
    mapOpen = open;
    if (open) {
      phoneOpen = false;
      sheet = null;
      renderSheet();
      requestAnimationFrame(() => {
        if (options.externalMinimap && player && !route) {
          viewCenter = { ...player.position };
          viewScale = Math.max(
            0.16,
            Math.min(mapCanvas.clientHeight / 1800, mapCanvas.clientWidth / 2800),
          );
          viewInitialized = true;
        } else if (!viewInitialized) resetView();
        if (!mapPanel.contains(document.activeElement)) mapPanel.focus({ preventScroll: true });
        scheduleDraw();
      });
    } else {
      restoreFocus();
    }
    syncPanels();
    updateHud();
    scheduleDraw();
  }

  function setPhoneOpen(open: boolean): void {
    if (phoneOpen === open) return;
    if (open) rememberFocus();
    phoneOpen = open;
    if (open) {
      mapOpen = false;
      sheet = null;
      renderSheet();
      renderPhone();
    } else {
      restoreFocus();
    }
    syncPanels();
    if (open)
      requestAnimationFrame(() => {
        if (phoneOpen && !phone.contains(document.activeElement)) {
          phone.focus({ preventScroll: true });
        }
      });
    scheduleDraw();
  }

  function setSheetOpen(next: SheetKind | null): void {
    if (next) rememberFocus();
    sheet = next;
    if (next) {
      phoneOpen = false;
      renderSheet();
      requestAnimationFrame(() => {
        if (sheet !== null && !sheetDialog.contains(document.activeElement)) {
          sheetDialog.focus({ preventScroll: true });
        }
      });
    } else {
      renderSheet();
      restoreFocus();
    }
    syncPanels();
  }

  function setLocale(next: Locale): void {
    if (locale === next) return;
    locale = next;
    settings = { ...settings, locale };
    applyLocale();
    places
      .querySelectorAll("button")
      .forEach((button, index) => setText(button, destinations[index]!.label[locale]));
    renderLegend();
    renderPhone();
    if (sheet) renderSheet();
    updateHud();
    updateMinimapMeta();
    scheduleDraw();
  }

  function setSettings(next: Partial<MapSettings>): void {
    if (next.locale && next.locale !== locale) setLocale(next.locale);
    settings = { ...settings, ...next, locale };
    root.dataset.theme = settings.theme;
    renderLegend();
    if (sheet) renderSheet();
    updateHud();
    scheduleDraw();
  }

  function publish(): void {
    if (options.publishDiagnostics === false) return;
    publisher.publish({
      element: diagnosticsElement ?? null,
      roadCount: graph.edges.size,
      plan: route,
    });
  }

  function setRoutePlan(plan: RoutePlan | null, label: LocalizedText | null = null): void {
    route = plan;
    routeLabel = label;
    updateHud();
    publish();
    scheduleDraw();
    options.onRouteChange?.(route);
  }

  function planTo(goal: Vec2, label: LocalizedText | null = null): RoutePlan {
    const plan = player
      ? planRoute(graph, player.position, goal, routeOptions)
      : emptyRoutePlan("no-start-position", { x: 0, z: 0 }, goal);
    setRoutePlan(plan, label);
    return plan;
  }

  function findDestination(id: string | undefined): MapDestination | undefined {
    return destinations.find((destination) => destination.id === id);
  }

  function handleAction(action: string, target: HTMLElement): void {
    switch (action) {
      case "clear-route":
        setRoutePlan(null);
        break;
      case "close-map":
        setMapOpen(false);
        break;
      case "zoom-in":
        zoomAt(1.4);
        break;
      case "zoom-out":
        zoomAt(1 / 1.4);
        break;
      case "reset-view":
        resetView();
        break;
      case "resume":
        setPaused(false);
        break;
      case "open-map":
        setMapOpen(true);
        break;
      case "open-settings":
        setSheetOpen("settings");
        break;
      case "open-credits":
      case "phone-credits":
        setSheetOpen("credits");
        break;
      case "close-sheet":
        setSheetOpen(null);
        break;
      case "close-phone":
        setPhoneOpen(false);
        break;
      case "phone-tab": {
        const tab = target.dataset.tab;
        if (tab === "gps" || tab === "messages" || tab === "about") {
          phoneTab = tab;
          renderPhone();
          phoneTabs
            .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
            ?.focus({ preventScroll: true });
        }
        break;
      }
      case "plan-destination": {
        const destination = findDestination(target.dataset.id);
        if (destination) {
          const plan = planTo(destination.position, destination.label);
          if (mapOpen && plan.status === "ok") {
            const xs = plan.points.map((p) => p.x),
              zs = plan.points.map((p) => p.z);
            const left = Math.min(...xs),
              top = Math.min(...zs),
              right = Math.max(...xs),
              bottom = Math.max(...zs);
            viewCenter = { x: (left + right) / 2, z: (top + bottom) / 2 };
            viewScale = Math.min(
              0.6,
              mapCanvas.clientWidth / (right - left + 500),
              mapCanvas.clientHeight / (bottom - top + 600),
            );
          }
          setPhoneOpen(false);
        }
        break;
      }
      case "locale": {
        const value = target.dataset.locale;
        if (value === "pt-PT" || value === "en") {
          setLocale(value);
          setPreferences({ locale: value });
        }
        break;
      }
      case "minimap-rotation": {
        const value = target.dataset.value;
        if (value === "north" || value === "heading") {
          setSettings({ minimap: value });
          setPreferences({ minimap: value });
        }
        break;
      }
      case "theme": {
        const value = target.dataset.value;
        if (value === "light" || value === "dark") {
          setSettings({ theme: value });
          setPreferences({ mapTheme: value });
        }
        break;
      }
      case "units": {
        const value = target.dataset.value;
        if (value === "metric" || value === "imperial") {
          setSettings({ units: value });
          setPreferences({ units: value });
        }
        break;
      }
      case "toggle-arrows":
        setSettings({ oneWayArrows: !settings.oneWayArrows });
        setPreferences({ oneWayArrows: settings.oneWayArrows });
        break;
      case "toggle-labels":
        setSettings({ labels: !settings.labels });
        setPreferences({ showLabels: settings.labels });
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------- events ---

  const onClick = (event: MouseEvent): void => {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    if (!target) return;
    handleAction(target.dataset.action ?? "", target);
  };
  root.addEventListener("click", onClick);

  const onMapOverlayClick = (event: MouseEvent): void => {
    if (event.target === mapOverlay) setMapOpen(false);
  };
  mapOverlay.addEventListener("click", onMapOverlayClick);

  const onPhoneOverlayClick = (event: MouseEvent): void => {
    if (event.target === phoneOverlay) setPhoneOpen(false);
  };
  phoneOverlay.addEventListener("click", onPhoneOverlayClick);

  const onSheetOverlayClick = (event: MouseEvent): void => {
    if (event.target === sheetOverlay) setSheetOpen(null);
  };
  sheetOverlay.addEventListener("click", onSheetOverlayClick);

  const onWheel = (event: WheelEvent): void => {
    if (!mapOpen) return;
    event.preventDefault();
    const rect = mapCanvas.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * 0.0016), event.clientX - rect.left, event.clientY - rect.top);
  };
  mapCanvas.addEventListener("wheel", onWheel, { passive: false });

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    mapCanvas.setPointerCapture?.(event.pointerId);
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      center: { ...viewCenter },
      moved: false,
    };
    mapCanvas.dataset.dragging = "true";
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 3) drag.moved = true;
    viewCenter = clampCenter({
      x: drag.center.x - dx / viewScale,
      z: drag.center.z - dy / viewScale,
    });
    scheduleDraw();
  };

  const endDrag = (event: PointerEvent, clickable: boolean): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const wasClick = clickable && !drag.moved;
    drag = null;
    delete mapCanvas.dataset.dragging;
    if (wasClick) {
      const rect = mapCanvas.getBoundingClientRect();
      const point = screenToWorld(
        event.clientX - rect.left,
        event.clientY - rect.top,
        rect.width,
        rect.height,
      );
      planTo(point);
    }
  };

  const onPointerUp = (event: PointerEvent): void => endDrag(event, true);
  const onPointerCancel = (event: PointerEvent): void => endDrag(event, false);
  mapCanvas.addEventListener("pointerdown", onPointerDown);
  mapCanvas.addEventListener("pointermove", onPointerMove);
  mapCanvas.addEventListener("pointerup", onPointerUp);
  mapCanvas.addEventListener("pointercancel", onPointerCancel);

  const onTabTrap = (event: KeyboardEvent): void => {
    if (event.key !== "Tab") return;
    const surface =
      sheet !== null
        ? sheetDialog
        : phoneOpen
          ? phone
          : mapOpen
            ? mapPanel
            : paused && !mapOpen && !phoneOpen
              ? pauseDialog
              : null;
    if (!surface || surface.hidden) return;
    const items = [
      ...surface.querySelectorAll<HTMLElement>(
        'button, a[href], select, input, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter(
      (node) =>
        !node.hasAttribute("disabled") &&
        !node.hasAttribute("hidden") &&
        !node.closest("[hidden]") &&
        node.tabIndex >= 0,
    );
    event.preventDefault();
    event.stopImmediatePropagation();
    if (items.length === 0) {
      surface.focus({ preventScroll: true });
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey
      ? current <= 0
        ? items.length - 1
        : current - 1
      : current === -1 || current >= items.length - 1
        ? 0
        : current + 1;
    items[next]!.focus({ preventScroll: true });
  };
  window.addEventListener("keydown", onTabTrap, true);

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT")
    ) {
      return;
    }
    if (event.code === "KeyM" && !event.repeat) {
      event.preventDefault();
      setMapOpen(!mapOpen);
      return;
    }
    if (event.code === "KeyP" && !event.repeat) {
      event.preventDefault();
      setPhoneOpen(!phoneOpen);
      return;
    }
    if (phoneOpen && event.target instanceof Element && event.target.closest(".lisboa-phone-tab")) {
      const tabs: readonly PhoneTab[] = ["gps", "messages", "about"];
      const current = tabs.indexOf(phoneTab);
      const next =
        event.code === "ArrowRight"
          ? (current + 1) % tabs.length
          : event.code === "ArrowLeft"
            ? (current - 1 + tabs.length) % tabs.length
            : event.code === "Home"
              ? 0
              : event.code === "End"
                ? tabs.length - 1
                : -1;
      if (next >= 0 && tabs[next]) {
        event.preventDefault();
        phoneTab = tabs[next];
        renderPhone();
        phoneTabs
          .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
          ?.focus({ preventScroll: true });
        return;
      }
    }
    if (event.code === "Escape") {
      if (event.repeat) return;
      event.preventDefault();
      if (sheet) setSheetOpen(null);
      else if (phoneOpen) setPhoneOpen(false);
      else if (mapOpen) setMapOpen(false);
      else setPaused(!paused);
      return;
    }
    if (!mapOpen) return;
    if (event.code === "Equal" || event.code === "NumpadAdd") {
      event.preventDefault();
      zoomAt(1.4);
    } else if (event.code === "Minus" || event.code === "NumpadSubtract") {
      event.preventDefault();
      zoomAt(1 / 1.4);
    } else if (event.code === "Digit0") {
      event.preventDefault();
      resetView();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  const unsubscribePreferences = subscribePreferences((preferences) => {
    if (preferences.locale !== locale) setLocale(preferences.locale);
    const next: { -readonly [K in keyof MapSettings]?: MapSettings[K] } = {};
    if (preferences.minimap !== settings.minimap) next.minimap = preferences.minimap;
    if (preferences.mapTheme !== settings.theme) next.theme = preferences.mapTheme;
    if (preferences.units !== settings.units) next.units = preferences.units;
    if (preferences.oneWayArrows !== settings.oneWayArrows) {
      next.oneWayArrows = preferences.oneWayArrows;
    }
    if (preferences.showLabels !== settings.labels) next.labels = preferences.showLabels;
    if (Object.keys(next).length > 0) setSettings(next);
  });

  const onResize = (): void => scheduleDraw();
  window.addEventListener("resize", onResize);
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => scheduleDraw());
    observer.observe(minimapFrame);
    observer.observe(mapStage);
    disconnectResize = () => observer.disconnect();
  }

  // ------------------------------------------------------------ capture ---

  function captureTopDown(bounds?: unknown, captureOptions?: unknown): string {
    const target = asBounds(bounds) ?? painter.bounds;
    const requested =
      captureOptions && typeof captureOptions === "object"
        ? (captureOptions as { size?: unknown }).size
        : undefined;
    const size = clamp(
      Math.round(
        typeof requested === "number" && Number.isFinite(requested)
          ? requested
          : (options.captureSize ?? 1024),
      ),
      64,
      4096,
    );
    const url = painter.capture(size, target, MAP_THEMES[settings.theme], {
      route: null,
      labels: false,
      locale,
    });
    if (!url) throw new Error("W13 map capture is unavailable in this environment");
    return url;
  }

  if (options.publishDiagnostics !== false) {
    publisher.setCapture(captureTopDown);
    if (diagnosticsElement) {
      if (options.fixture) diagnosticsElement.setAttribute("data-map-fixture", "true");
      else diagnosticsElement.removeAttribute("data-map-fixture");
    }
  }

  // ------------------------------------------------------------- bootup ---

  applyLocale();
  renderLegend();
  renderPhone();
  updateHud();
  syncPanels();
  drawNow();
  publish();

  return {
    element: root,
    minimap: minimapCanvas,
    canvas: mapCanvas,
    get settings() {
      return { ...settings };
    },
    get route() {
      return route;
    },
    get diagnostics() {
      return {
        ready: true,
        roadCount: graph.edges.size,
        route: routeDiagnostics(route),
      };
    },
    setLocale,
    setPlayer(position, heading, speedMps) {
      player = {
        position: { x: position.x, z: position.z },
        heading: heading ?? player?.heading ?? 0,
        speedMps: speedMps ?? player?.speedMps ?? 0,
        mode: player?.mode ?? "on-foot",
      };
      updateHud();
      scheduleDraw();
    },
    setSpeed(speedMps) {
      if (!player) {
        player = {
          position: {
            x: (painter.bounds.minX + painter.bounds.maxX) / 2,
            z: (painter.bounds.minZ + painter.bounds.maxZ) / 2,
          },
          heading: 0,
          speedMps,
          mode: "on-foot",
        };
      } else {
        player = { ...player, speedMps };
      }
      updateHud();
      scheduleDraw();
    },
    setHealth(value) {
      health = clamp(value, 0, 1);
      updateHud();
    },
    setMoney(euros) {
      moneyEur = Number.isFinite(euros) ? euros : 0;
      updateHud();
    },
    setClock(hours) {
      clockHours = Number.isFinite(hours) ? ((hours % 24) + 24) % 24 : clockHours;
      phoneClock.textContent = formatClock(clockHours);
      updateHud();
    },
    setMission(label) {
      mission = label;
      updateHud();
    },
    setRoute(plan, label = null) {
      setRoutePlan(plan, label);
    },
    planTo,
    setPaused,
    isPaused: () => paused,
    openMap(open = !mapOpen) {
      setMapOpen(open);
    },
    openPhone(open = !phoneOpen) {
      setPhoneOpen(open);
    },
    openSettings(open = true) {
      setSheetOpen(open ? "settings" : null);
    },
    openCredits(open = true) {
      setSheetOpen(open ? "credits" : null);
    },
    setSettings,
    captureTopDown,
    redraw: drawNow,
    dispose() {
      if (destroyed) return;
      destroyed = true;
      if (frameHandle !== 0) cancelAnimationFrame(frameHandle);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onTabTrap, true);
      window.removeEventListener("resize", onResize);
      unsubscribePreferences();
      root.removeEventListener("click", onClick);
      mapOverlay.removeEventListener("click", onMapOverlayClick);
      phoneOverlay.removeEventListener("click", onPhoneOverlayClick);
      sheetOverlay.removeEventListener("click", onSheetOverlayClick);
      mapCanvas.removeEventListener("wheel", onWheel);
      mapCanvas.removeEventListener("pointerdown", onPointerDown);
      mapCanvas.removeEventListener("pointermove", onPointerMove);
      mapCanvas.removeEventListener("pointerup", onPointerUp);
      mapCanvas.removeEventListener("pointercancel", onPointerCancel);
      disconnectResize?.();
      publisher.dispose();
      if (options.publishDiagnostics !== false && diagnosticsElement) {
        diagnosticsElement.removeAttribute("data-map");
        diagnosticsElement.removeAttribute("data-route");
        diagnosticsElement.removeAttribute("data-map-fixture");
      }
      root.remove();
    },
  };
}
