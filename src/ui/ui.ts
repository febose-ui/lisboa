import {
  createMapScale,
  fitScale,
  clampCenter,
  niceScaleDistance,
  worldPoint,
} from "./map/viewport";
import { mapGestures } from "./map/interaction";
import { navigationRadius } from "./minimap/navigation";
import { gameplayCode, controlHints, keyName } from "../player/controls";
import { themeForVision } from "./colour-vision";
import {
  type GeoPoint,
  type GeoSource,
  type LocalizedText,
  type RoadClass,
  type RoadGraph,
  type Vec2,
  type Vec3,
} from "../contracts";
import { createDiagnosticsPublisher } from "./diagnostics";
import { asBounds, clamp, el, setText } from "./dom";
import {
  isPhoneTab,
  renderPhone as renderPhoneView,
  type PhoneAction,
  type PhoneTab,
} from "./phone/phone";
import { renderCredits, renderMapSettings } from "./settings/map-sheet";
import { buildHud } from "./hud/overlay-dom";
import { buildMapPanel } from "./map/panel-dom";
import { buildPhoneShell } from "./phone/shell";
import { buildPauseDialog } from "./pause/dialog";
import { buildSheet } from "./settings/sheet-dom";
import { MAP_THEMES, MapPainter, type MapTheme } from "./map-painter";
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

export type { PhoneAction } from "./phone/phone";

export interface MapUiOptions {
  readonly phoneActions?: () => readonly PhoneAction[];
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
  readonly pois?: readonly GeoPoint[];
  readonly destinations?: readonly MapDestination[];
  readonly missionDestination?: () => MapDestination | undefined;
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

export function mountMapUi(options: MapUiOptions): MapUiHandle {
  const graph = options.roadGraph;
  const routeOptions: RouteOptions = {
    maxSnapDistanceM: options.maxSnapDistanceM,
    turnPolicy: options.turnPolicy,
  };
  const painter = new MapPainter(graph, {
    labels: options.labels,
    pois: options.pois,
  });

  let locale: Locale = options.locale ?? "pt-PT";
  let settings: MapSettings = {
    locale,
    minimap: options.minimapOrientation ?? "heading",
    oneWayArrows: options.oneWayArrows ?? true,
    labels: options.showLabels ?? true,
    units: options.units ?? "metric",
    theme: options.theme ?? "light",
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
  const zoom = createMapScale(painter.bounds);
  let disconnectResize: (() => void) | null = null;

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

  const {
    minimapFrame,
    minimapCanvas,
    minimapRouteText,
    minimapClockText,
    gpsCard,
    gpsTitle,
    gpsDetail,
    bottomLeft,
    speedValue,
    speedUnit,
    clockPill,
    moneyPill,
    healthWrap,
    healthBar,
    missionCard,
    missionText,
    hint,
    fixtureBadge,
  } = buildHud(options);
  root.append(minimapFrame, gpsCard, bottomLeft, missionCard, hint, fixtureBadge);

  const {
    mapOverlay,
    mapPanel,
    mapStage,
    mapCanvas,
    scaleLine,
    scaleText,
    mapPlace,
    missionPin,
    legend,
  } = buildMapPanel();

  const { phoneOverlay, phone, phoneClock, phoneTabs, phoneBody } = buildPhoneShell();

  const { pauseOverlay, pauseHint } = buildPauseDialog();

  const { sheetOverlay, sheetDialog, sheetTitle, sheetBody } = buildSheet();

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
      if (key && key in table)
        node.textContent =
          key === "hint" ? controlHints(table[key], locale === "pt-PT") : table[key];
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria as UiStringKey | undefined;
      if (key && key in table) node.setAttribute("aria-label", table[key]);
    }
    minimapCanvas.setAttribute("aria-label", table.minimap);
  }

  function renderLegend(): void {
    legend.replaceChildren();
    const theme: MapTheme = themeForVision(MAP_THEMES[settings.theme]);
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

  function renderPhone(): void {
    renderPhoneView(
      { clock: phoneClock, tabs: phoneTabs, body: phoneBody },
      {
        tab: phoneTab,
        locale,
        clockHours,
        player: player?.position ?? null,
        destinations,
        messages,
        actions: options.phoneActions?.() ?? [],
        fixture: Boolean(options.fixture),
        t,
        close: () => setPhoneOpen(false),
      },
    );
  }

  function renderSheet(): void {
    sheetOverlay.hidden = sheet === null;
    if (!sheet) return;
    sheetTitle.textContent = sheet === "settings" ? t("settings") : t("credits");
    sheetBody.replaceChildren();
    if (sheet === "settings") renderMapSettings(sheetBody, { locale, settings, t });
    else renderCredits(sheetBody, { sources, fixture: Boolean(options.fixture), t });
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

  function isMissionRoute(destination?: MapDestination) {
    return (
      destination &&
      routeLabel &&
      route?.status === "ok" &&
      planarDistance(route.requestedGoal, destination.position) < 0.1
    );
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

    const placeVisible = Boolean(routeLabel) && mapOpen;
    if (mapPlace.hidden !== !placeVisible) mapPlace.hidden = !placeVisible;
    const street = routeLabel?.[locale] ?? "";
    const travelHint = isMissionRoute(options.missionDestination?.());
    setText(
      mapPlace,
      travelHint
        ? `${street} · ${keyName("KeyT")} ${locale === "pt-PT" ? "Viajar" : "Travel"}`
        : street,
    );
    updateMinimapMeta();
  }

  function syncPanels(): void {
    mapOverlay.hidden = !mapOpen;
    phoneOverlay.hidden = !phoneOpen;
    pauseOverlay.hidden = !(paused && !mapOpen && !phoneOpen && sheet === null);
    sheetOverlay.hidden = sheet === null;
    root.dataset.paused = String(paused);
    root.dataset.map = mapOpen ? "open" : "closed";
  }

  // ----------------------------------------------------------- geography ---

  function resetView(width?: number, height?: number): void {
    const w = width ?? mapCanvas.clientWidth ?? 800;
    const h = height ?? mapCanvas.clientHeight ?? 600;
    viewCenter = {
      x: (painter.bounds.minX + painter.bounds.maxX) / 2,
      z: (painter.bounds.minZ + painter.bounds.maxZ) / 2,
    };
    zoom.resize(w, h, true);
    scheduleDraw();
  }

  function zoomAt(factor: number, x?: number, y?: number): void {
    const width = Math.max(40, mapCanvas.clientWidth);
    const height = Math.max(40, mapCanvas.clientHeight);
    gestures.stop();
    const sx = x ?? width / 2;
    const sy = y ?? height / 2;
    const minScale = fitScale(painter.bounds, width, height) * 0.72;
    const maxScale = fitScale(painter.bounds, width, height) * 16;
    const nextScale = clamp(zoom.value * factor, minScale, maxScale);
    const anchor = worldPoint(viewCenter, zoom.value, sx, sy, width, height);
    viewCenter = clampCenter(painter.bounds, {
      x: anchor.x - (sx - width / 2) / nextScale,
      z: anchor.z - (sy - height / 2) / nextScale,
    });
    zoom.value = nextScale;
    scheduleDraw();
  }

  function updateScaleBar(): void {
    const metres = niceScaleDistance(zoom.value);
    scaleLine.style.width = `${Math.max(16, Math.round(metres * zoom.value))}px`;
    scaleText.textContent = formatDistance(metres, locale);
  }

  // ----------------------------------------------------------- painting ---

  function drawNow(): void {
    if (destroyed) return;
    const minimapWidth = Math.max(80, Math.round(minimapCanvas.clientWidth || 180));
    const minimapHeight = Math.max(80, Math.round(minimapCanvas.clientHeight || minimapWidth));
    const minimapCenter = player
      ? player.position
      : {
          x: (painter.bounds.minX + painter.bounds.maxX) / 2,
          z: (painter.bounds.minZ + painter.bounds.maxZ) / 2,
        };
    const minimapScale =
      (Math.min(minimapWidth, minimapHeight) / 2 - 10) /
      navigationRadius(minimapRadiusM, player?.speedMps ?? 0);
    const minimapRotation = settings.minimap === "heading" ? (player?.heading ?? 0) : 0;
    painter.draw(minimapCanvas, {
      mode: "minimap",
      theme: themeForVision(MAP_THEMES[settings.theme]),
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

    if (!mapOpen) return;
    const width = Math.round(mapCanvas.clientWidth);
    const height = Math.round(mapCanvas.clientHeight);
    if (width < 2 || height < 2) return;
    if (!zoom.ready) resetView(width, height);
    else zoom.resize(width, height);
    painter.draw(mapCanvas, {
      mode: "full",
      theme: themeForVision(MAP_THEMES[settings.theme]),
      center: viewCenter,
      scale: zoom.value,
      rotation: 0,
      width,
      height,
      route,
      player: player ? { position: player.position, heading: player.heading } : null,
      settings: { oneWayArrows: settings.oneWayArrows, labels: settings.labels },
      locale,
      showGrid: true,
    });
    const available = options.missionDestination?.();
    const mission = isMissionRoute(available) ? undefined : available;
    missionPin.hidden = !mission;
    if (mission) {
      const x = width / 2 + (mission.position.x - viewCenter.x) * zoom.value;
      const y = height / 2 + (mission.position.z - viewCenter.z) * zoom.value;
      missionPin.hidden = x < 0 || y < 0 || x > width || y > height;
      missionPin.style.left = x + "px";
      missionPin.style.top = y + "px";
      setText(missionPin, mission.label[locale]);
    }
    updateScaleBar();
  }

  function scheduleDraw(): void {
    if (destroyed || frameHandle !== 0) return;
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
    paused = value;
    syncPanels();
    options.onPauseChange?.(paused);
  }

  function setMapOpen(open: boolean): void {
    if (mapOpen === open) return;
    gestures.stop();
    mapOpen = open;
    if (open) {
      phoneOpen = false;
      sheet = null;
      renderSheet();
      requestAnimationFrame(() => {
        if (!zoom.ready) resetView();
        mapPanel.focus({ preventScroll: true });
        scheduleDraw();
      });
    }
    syncPanels();
    updateHud();
    scheduleDraw();
  }

  function setPhoneOpen(open: boolean): void {
    if (phoneOpen === open) return;
    phoneOpen = open;
    if (open) {
      mapOpen = false;
      sheet = null;
      renderSheet();
      renderPhone();
      phone.focus({ preventScroll: true });
    }
    syncPanels();
    scheduleDraw();
  }

  function setSheetOpen(next: SheetKind | null): void {
    sheet = next;
    if (next) {
      phoneOpen = false;
      renderSheet();
      requestAnimationFrame(() => sheetDialog.focus({ preventScroll: true }));
    } else {
      renderSheet();
    }
    syncPanels();
  }

  function setLocale(next: Locale): void {
    if (locale === next) {
      // The player may have changed a shortcut without changing language.
      hint.textContent = pauseHint.textContent = controlHints(
        STRINGS[locale].hint,
        locale === "pt-PT",
      );
      return;
    }
    locale = next;
    settings = { ...settings, locale };
    applyLocale();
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
      case "mission-route": {
        const destination = options.missionDestination?.();
        if (!destination) return;
        const plan = planTo(destination.position, destination.label);
        if (plan.status !== "ok" || !plan.points.length) return;
        // Show the entire approach even when the map was opened at city scale.
        const width = mapCanvas.clientWidth;
        const height = mapCanvas.clientHeight;
        let minX = destination.position.x,
          maxX = minX;
        let minZ = destination.position.z,
          maxZ = minZ;
        for (const point of plan.points) {
          minX = Math.min(minX, point.x);
          minZ = Math.min(minZ, point.z);
          maxX = Math.max(maxX, point.x);
          maxZ = Math.max(maxZ, point.z);
        }
        viewCenter = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
        zoom.value = Math.min(
          fitScale(painter.bounds, width, height) * 16,
          (width * 0.78) / Math.max(1, maxX - minX),
          (height * 0.7) / Math.max(1, maxZ - minZ),
        );
        scheduleDraw();
        return;
      }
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
        if (isPhoneTab(tab)) {
          phoneTab = tab;
          renderPhone();
        }
        break;
      }
      case "plan-destination": {
        const destination = findDestination(target.dataset.id);
        if (destination) {
          planTo(destination.position, destination.label);
          setPhoneOpen(false);
        }
        break;
      }
      case "locale": {
        const value = target.dataset.locale;
        if (value === "pt-PT" || value === "en") setLocale(value);
        break;
      }
      case "minimap-rotation": {
        const value = target.dataset.value;
        if (value === "north" || value === "heading") {
          setSettings({ minimap: value });
        }
        break;
      }
      case "theme": {
        const value = target.dataset.value;
        if (value === "light" || value === "dark") setSettings({ theme: value });
        break;
      }
      case "units": {
        const value = target.dataset.value;
        if (value === "metric" || value === "imperial") setSettings({ units: value });
        break;
      }
      case "toggle-arrows":
        setSettings({ oneWayArrows: !settings.oneWayArrows });
        break;
      case "toggle-labels":
        setSettings({ labels: !settings.labels });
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

  const gestures = mapGestures(
    mapCanvas,
    (dx, dy) => {
      viewCenter = clampCenter(painter.bounds, {
        x: viewCenter.x - dx / zoom.value,
        z: viewCenter.z - dy / zoom.value,
      });
      scheduleDraw();
    },
    (x, y) => {
      const rect = mapCanvas.getBoundingClientRect();
      planTo(worldPoint(viewCenter, zoom.value, x, y, rect.width, rect.height));
    },
  );

  const onKeyDown = (event: KeyboardEvent): void => {
    const code = gameplayCode(event.code);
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
    if (code === "KeyM" && !event.repeat) {
      event.preventDefault();
      setMapOpen(!mapOpen);
      return;
    }
    if (code === "KeyP" && !event.repeat) {
      event.preventDefault();
      setPhoneOpen(!phoneOpen);
      return;
    }
    if (code === "Escape") {
      event.preventDefault();
      if (sheet) setSheetOpen(null);
      else if (phoneOpen) setPhoneOpen(false);
      else if (mapOpen) setMapOpen(false);
      else setPaused(!paused);
      return;
    }
    if (!mapOpen) return;
    if (code === "Equal" || code === "NumpadAdd") {
      event.preventDefault();
      zoomAt(1.4);
    } else if (code === "Minus" || code === "NumpadSubtract") {
      event.preventDefault();
      zoomAt(1 / 1.4);
    } else if (code === "Digit0") {
      event.preventDefault();
      resetView();
    }
  };
  window.addEventListener("keydown", onKeyDown);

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
    const url = painter.capture(size, target, themeForVision(MAP_THEMES[settings.theme]), {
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
      window.removeEventListener("resize", onResize);
      root.removeEventListener("click", onClick);
      mapOverlay.removeEventListener("click", onMapOverlayClick);
      phoneOverlay.removeEventListener("click", onPhoneOverlayClick);
      sheetOverlay.removeEventListener("click", onSheetOverlayClick);
      mapCanvas.removeEventListener("wheel", onWheel);
      gestures.dispose();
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
