import { gameplayCode } from "../player/controls";
import type { GeoSource, RoadEdge, RoadGraph, RoadNode, Vec2, Vec3 } from "../contracts";
import { parseRoadGraph, createRoadGraph, parseRoadGraphData } from "../world/roads";
import { mountMapUi, type MapUiHandle, type RouteTurnPolicy } from "../ui";
import { DISTRICTS } from "../world/districts";
import type { PhoneAction } from "../ui/ui";
import type { GameLanguage, GameSettings } from "../ui/game-settings";
import type { MapSettings } from "../ui/types";

export type MappedTurn = readonly [
  node: string,
  fromWay: string,
  kind: "no" | "only",
  toWays: readonly string[],
  tag?: string,
];

export interface RoadMetadata {
  readonly restrictedWays: ReadonlySet<string>;
  readonly gradeCheckedElevatedWays: ReadonlySet<string>;
  readonly turns: readonly MappedTurn[];
}

function sourcedWay(edge: RoadEdge) {
  return /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
}

export function turnPolicy(turns: readonly MappedTurn[]): RouteTurnPolicy {
  const junctions = new Map<string, MappedTurn[]>();
  for (const rule of turns) {
    const rules = junctions.get(rule[0]) ?? [];
    rules.push(rule);
    junctions.set(rule[0], rules);
  }
  return {
    tracksIncoming: (node) => junctions.has(node),
    allows(node, incoming, outgoing) {
      const source = sourcedWay(incoming);
      const destination = sourcedWay(outgoing);
      if (!source || !destination) return true;
      for (const [, from, kind, to, tag] of junctions.get(node) ?? []) {
        if (from !== source) continue;
        const sameWay = source === destination;
        const sameEdge = incoming.id === outgoing.id;
        const matches = to.includes(destination) && (!(sameWay && tag === "no_u_turn") || sameEdge);
        if ((kind === "no" && matches) || (kind === "only" && !matches)) return false;
      }
      return true;
    },
  };
}

export function withMotorRouting(graph: RoadGraph, metadata: RoadMetadata): RoadGraph {
  function motorRoad(edge: RoadEdge) {
    if (edge.lanes < 1 || edge.tunnel || edge.class === "path" || edge.class === "pedestrian")
      return false;
    const way = sourcedWay(edge);
    if (!way) return true;
    if (metadata.restrictedWays.has(way)) return false;
    return (
      (!edge.bridge && !edge.id.startsWith("ramp:")) || metadata.gradeCheckedElevatedWays.has(way)
    );
  }
  let nodes: ReturnType<typeof createNodeGrid> | undefined;
  return {
    ...graph,
    outgoing: (id) => graph.outgoing(id).filter(motorRoad),
    nearestNode(point, distance = Infinity) {
      nodes ??= createNodeGrid(graph, motorRoad);
      return nodes.nearest(point, distance);
    },
  };
}

const CELL = 200;

/** Finds the nearest node a car can use without looking at the whole city. */
export function createNodeGrid(graph: RoadGraph, usable: (edge: RoadEdge) => boolean) {
  const cells = new Map<string, RoadNode[]>();
  const added = new Set<string>();
  let reach = 0;
  for (const edge of graph.edges.values()) {
    if (!usable(edge)) continue;
    for (const id of [edge.from, edge.to]) {
      const node = graph.nodes.get(id);
      if (!node || added.has(id)) continue;
      added.add(id);
      const column = Math.floor(node.position.x / CELL);
      const row = Math.floor(node.position.z / CELL);
      reach = Math.max(reach, Math.abs(column), Math.abs(row));
      const key = `${column},${row}`;
      const cell = cells.get(key);
      if (cell) cell.push(node);
      else cells.set(key, [node]);
    }
  }
  return {
    nearest(point: Vec2, distance = Infinity): RoadNode | undefined {
      const column = Math.floor(point.x / CELL);
      const row = Math.floor(point.z / CELL);
      const rings = reach + Math.max(Math.abs(column), Math.abs(row)) + 1;
      let best: RoadNode | undefined;
      let limit = distance;
      // Everything in ring n is at least n - 1 cells away.
      for (let ring = 0; ring <= rings && (ring - 1) * CELL <= limit; ring += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          const edgeColumn = Math.abs(dx) === ring;
          for (let dz = -ring; dz <= ring; dz += edgeColumn ? 1 : Math.max(1, 2 * ring)) {
            for (const node of cells.get(`${column + dx},${row + dz}`) ?? []) {
              const away = Math.hypot(point.x - node.position.x, point.z - node.position.z);
              if (away > limit) continue;
              best = node;
              limit = away;
            }
          }
        }
      }
      return best;
    },
  };
}

async function graphText(url: string) {
  if (typeof DecompressionStream !== "undefined") {
    const response = await fetch(`${url}.gz`);
    if (
      response.ok &&
      response.body &&
      !response.headers.get("content-type")?.includes("text/html")
    ) {
      // Some static servers, including Vite, label the asset as gzip so the
      // browser has already decoded it. Other hosts serve it as opaque bytes.
      const encoded = response.headers.get("content-encoding");
      const text = encoded
        ? await response.text()
        : await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text();
      return text;
    }
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error("Road map missing");
  return response.text();
}

async function loadGraph(url: string, almada: boolean) {
  if (!almada) return parseRoadGraph(await graphText(url));
  const [text, supplement] = await Promise.all([
    graphText(url),
    fetch(new URL("almada/map.json", url)).then(async (response) => {
      if (!response.ok) throw Error("Almada road map missing");
      return (await response.json()) as { nodes: RoadNode[]; edges: RoadEdge[] };
    }),
  ]);
  const base = parseRoadGraphData(text);
  return createRoadGraph({
    ...base,
    nodes: [...base.nodes, ...supplement.nodes],
    edges: [...base.edges, ...supplement.edges],
  });
}

// The delivery door is on the pedestrian side of the block. Route drivers to
// the accessible kerb on Largo do Chiado inside the delivery radius.
const printShop = {
  id: "printshop",
  label: { en: "Chiado print shop", "pt-PT": "Tipografia do Chiado" },
  position: { x: -530, z: -326.2 },
} as const;

const stops = [
  { id: "alfragide", name: "Alfragide", position: { x: -6928.702, z: -2819.068 } },
  { id: "monsanto", name: "A5 · Monsanto", position: { x: -4762.745, z: -1981.045 } },
  { id: "rossio", name: "Rossio", position: { x: -281.368, z: -696.68 } },
  { id: "belem", name: "Belém", position: { x: -6790, z: 1624 } },
] as const;

export function createLisbonRoadMap(
  button: HTMLButtonElement,
  graphUrl: string,
  sources: readonly GeoSource[],
  metadata: RoadMetadata,
  start: Vec3,
  startHeading: number,
  onPauseChange: (paused: boolean) => void,
) {
  let ui: MapUiHandle | undefined;
  let phoneActions: (() => readonly PhoneAction[]) | undefined;
  let travel: (() => void) | undefined;
  let pending: { phone: boolean } | undefined;
  let delivery = false;
  let objective: Parameters<MapUiHandle["setMission"]>[0] = null;
  let defaultRoute = false;
  let position = start;
  let heading = startHeading;
  let speed = 0;
  let hours = 15;
  let safeUiRefreshAt = 0;
  let language: GameLanguage = "en";
  let settings: MapSettings | undefined;
  button.hidden = false;

  const open = async (phone = false) => {
    if (pending) return;
    if (ui) {
      ui.openMap(ui.element.dataset.map !== "open");
      return;
    }
    const request = { phone };
    pending = request;
    button.disabled = true;
    button.textContent = language === "pt-PT" ? "A carregar o mapa…" : "Loading map…";
    try {
      const almada = sources.some((s) => s.name === "OpenStreetMap Almada");
      // Both carriageways have a continuous, manually graded deck on the extended map.
      const routing = almada
        ? {
            ...metadata,
            gradeCheckedElevatedWays: new Set([
              ...metadata.gradeCheckedElevatedWays,
              "way/10073105",
              "way/22286596",
            ]),
          }
        : metadata;
      const loaded = await loadGraph(graphUrl, almada);
      if (pending !== request) return;
      const graph = withMotorRouting(loaded, routing);
      const destination = stops[2];
      defaultRoute = !objective;
      const recordA5 = (route: MapUiHandle["route"]) => {
        let a5 = 0;
        for (const id of route?.edgeIds ?? []) {
          const edge = graph.edges.get(id);
          if (edge?.name !== "Autoestrada da Costa do Estoril") continue;
          const from = edge.points[0];
          const to = edge.points.at(-1);
          if (from && to) a5 += Math.hypot(to.x - from.x, to.z - from.z);
        }
        const game = document.querySelector<HTMLElement>("#game");
        if (game) game.dataset.routeA5 = a5.toFixed(1);
        const goal = route?.status === "ok" ? (route.goal?.point ?? route.requestedGoal) : null;
        if (game) game.dataset.waypoint = goal ? `${goal.x.toFixed(0)},${goal.z.toFixed(0)}` : "";
      };
      ui = mountMapUi({
        roadGraph: graph,
        sources,
        locale: language,
        minimapOrientation: settings?.minimap,
        units: settings?.units,
        theme: settings?.theme,
        oneWayArrows: settings?.oneWayArrows,
        showLabels: settings?.labels,
        labels: DISTRICTS.map(({ name, centre }) => ({
          text: name,
          position: centre,
          kind: "district",
        })),
        missionDestination: () => (delivery ? printShop : undefined),
        phoneActions: () => phoneActions?.() ?? [],
        className: "lisboa-live-map",
        player: { position, heading },
        clockHours: hours,
        destinations: stops.map(({ id, name, position }) => ({
          id,
          label: { en: name, "pt-PT": name },
          position,
        })),
        defaultRoute: defaultRoute
          ? {
              start: position,
              end: destination.position,
              label: { en: destination.name, "pt-PT": destination.name },
            }
          : undefined,
        maxSnapDistanceM: 120,
        turnPolicy: metadata.turns.length ? turnPolicy(metadata.turns) : undefined,
        onPauseChange,
        onRouteChange(route) {
          defaultRoute = false;
          recordA5(route);
        },
        onTravel: travel,
      });
      ui.setMission(objective);
      recordA5(ui.route);
      if (phone) ui.openPhone(true);
      else ui.openMap(true);
      button.textContent = language === "pt-PT" ? "Mapa" : "Map";
    } catch (error) {
      if (pending !== request) return;
      console.warn("Could not load Lisbon road map", error);
      button.textContent = language === "pt-PT" ? "Tentar o mapa novamente" : "Retry map";
    } finally {
      if (pending === request) {
        pending = undefined;
        button.disabled = false;
      }
    }
  };
  button.addEventListener("click", () => {
    void open();
  });
  window.addEventListener("keydown", (event) => {
    const code = gameplayCode(event.code);
    if (
      !ui &&
      (code === "KeyM" || code === "KeyP") &&
      !event.repeat &&
      !(event.target instanceof HTMLElement && event.target.closest("input, select, textarea"))
    ) {
      void open(code === "KeyP");
    }
  });

  return {
    toggle: () => open(),
    setTravel(action: () => void) {
      travel = action;
    },
    setPhoneActions(actions: () => readonly PhoneAction[]) {
      phoneActions = actions;
    },
    navigate(destination: Vec2, label: string) {
      ui?.planTo(destination, { en: label, "pt-PT": label });
      ui?.openMap(true);
    },
    get phoneOpen() {
      return (
        pending?.phone ??
        Boolean(ui?.element.querySelector(".lisboa-modal:not([hidden]) .lisboa-phone"))
      );
    },
    setSettings({ language: next, minimap, units, theme, labels, oneWayArrows }: GameSettings) {
      language = next;
      settings = { locale: next, minimap, units, theme, labels, oneWayArrows };
      button.textContent = language === "pt-PT" ? "Mapa" : "Map";
      ui?.setSettings(settings);
    },
    get route() {
      return ui?.route?.status === "ok" ? ui.route.points : [];
    },
    get keyboardOwned() {
      return (
        Boolean(pending) ||
        Boolean(ui?.isPaused()) ||
        Boolean(ui?.element.querySelector("[role=dialog]:not([hidden], [hidden] *)"))
      );
    },
    get ready() {
      return Boolean(ui);
    },
    get open() {
      return pending ? !pending.phone : ui?.element.dataset.map === "open";
    },
    close() {
      if (pending) {
        pending = undefined;
        button.disabled = false;
        button.textContent = language === "pt-PT" ? "Mapa" : "Map";
      }
      ui?.openPhone(false);
      ui?.openMap(false);
    },
    /** Drops the route once the player has travelled to it. */
    clearWaypoint() {
      ui?.setRoute(null);
    },
    /**
     * The current map waypoint snapped to the road graph, with the heading of
     * the route's final segment so travel lands facing along the street.
     */
    get waypoint(): { position: Vec2; heading: number } | null {
      const route = ui?.route;
      if (!route || route.status !== "ok") return null;
      const position = route.goal?.point ?? route.requestedGoal;
      const end = route.points.at(-1);
      const before = route.points.at(-2);
      const goalHeading =
        end && before && (end.x !== before.x || end.z !== before.z)
          ? Math.atan2(-(end.x - before.x), -(end.z - before.z))
          : heading;
      return { position, heading: goalHeading };
    },
    update(
      next: Vec3,
      nextHeading: number,
      nextSpeed: number,
      nextHours: number,
      delivering = false,
      missionLabel?: { en: string; "pt-PT": string } | null,
    ) {
      delivery = delivering;
      objective = missionLabel ?? null;
      position = next;
      heading = nextHeading;
      speed = nextSpeed;
      hours = nextHours;
      if (!ui) return;
      const now = performance.now();
      if (now < safeUiRefreshAt) return;
      safeUiRefreshAt = now + 100;
      ui.setPlayer(position, heading, speed);
      ui.setClock(hours);
      if (defaultRoute && objective) ui.setRoute(null);
      ui.setMission(objective);
    },
  };
}
