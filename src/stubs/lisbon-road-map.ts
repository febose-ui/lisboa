import type { GeoSource, RoadEdge, RoadGraph, RoadNode, Vec2, Vec3 } from "../contracts";
import { unpackRoadGraph, type PackedRoadGraph } from "../ui/graph-pack";
import { fetchRoadGraph, type GraphReply } from "../ui/graph-worker";
import { mountMapUi, type MapUiHandle, type RouteTurnPolicy } from "../ui";
import { currentLocale } from "../ui/i18n";
import { getPreferences } from "../ui/preferences";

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

/** Parses the graph in a worker, so the game keeps running while the map loads. */
async function loadGraph(url: string): Promise<RoadGraph> {
  const absolute = new URL(url, location.href).href;
  const packed = await new Promise<PackedRoadGraph>((resolve, reject) => {
    if (typeof Worker === "undefined") {
      fetchRoadGraph(absolute).then(resolve, reject);
      return;
    }
    const worker = new Worker(new URL("../ui/graph-worker.ts", import.meta.url), {
      type: "module",
      name: "road-graph",
    });
    worker.onmessage = ({ data }: MessageEvent<GraphReply>) => {
      worker.terminate();
      if (data.packed) resolve(data.packed);
      else reject(new Error(data.error));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Road map worker failed"));
    };
    worker.postMessage(absolute);
  });
  return unpackRoadGraph(packed);
}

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
  previewA5: boolean,
) {
  let ui: MapUiHandle | undefined;
  let busy = false;
  let position = start;
  let heading = startHeading;
  let speed = 0;
  let hours = 15;
  let safeUiRefreshAt = 0;
  button.hidden = false;

  const open = async () => {
    if (busy) return;
    if (ui) {
      ui.openMap(ui.element.dataset.map !== "open");
      return;
    }
    busy = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "Loading map…";
    try {
      const [roads, { default: water }] = await Promise.all([
        loadGraph(graphUrl),
        import("../assets/map-water.json"),
      ]);
      const graph = withMotorRouting(roads, metadata);
      const destination = stops[2];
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
        locale: currentLocale(),
        theme: getPreferences().mapTheme,
        water,
        labels: [
          { text: { en: "River Tagus", "pt-PT": "Rio Tejo" }, position: { x: -900, z: 900 } },
          ...stops.map(({ name, position }) => ({ text: name, position })),
          { text: "Baixa", position: { x: -94, z: -284 } },
          { text: "Alfama", position: { x: 533, z: -524 } },
          { text: "Bica", position: { x: -811, z: -350 } },
          { text: "Praça do Comércio", position: { x: 0, z: 0 } },
          { text: "Montes Claros", position: { x: -5690, z: -1090 } },
        ],
        className: "lisboa-live-map",
        player: { position, heading },
        clockHours: hours,
        destinations: stops.map(({ id, name, position }) => ({
          id,
          label: { en: name, "pt-PT": name },
          position,
        })),
        externalMinimap: true,
        defaultRoute: previewA5
          ? {
              start: position,
              end: destination.position,
              label: { en: destination.name, "pt-PT": destination.name },
            }
          : undefined,
        maxSnapDistanceM: 120,
        turnPolicy: metadata.turns.length ? turnPolicy(metadata.turns) : undefined,
        onPauseChange,
        onRouteChange: recordA5,
      });
      recordA5(ui.route);
      ui.openMap(true);
      button.textContent = "Map";
    } catch (error) {
      console.warn("Could not load Lisbon road map", error);
      button.textContent = "Retry map";
    } finally {
      busy = false;
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  };
  button.addEventListener("click", () => {
    void open();
  });
  window.addEventListener("keydown", (event) => {
    if (
      !ui &&
      event.code === "KeyM" &&
      !event.repeat &&
      !(event.target instanceof HTMLElement && event.target.closest("input, select, textarea"))
    ) {
      void open();
    }
  });

  return {
    get route() {
      return ui?.route;
    },
    get northUp() {
      return ui?.settings.minimap === "north";
    },
    get keyboardOwned() {
      return (
        Boolean(ui?.isPaused()) ||
        Boolean(ui?.element.querySelector("[role=dialog]:not([hidden], [hidden] *)"))
      );
    },
    get ready() {
      return Boolean(ui);
    },
    get open() {
      return ui?.element.dataset.map === "open";
    },
    close() {
      ui?.openMap(false);
    },
    /**
     * Plans a driving route from the player to `goal` over the road graph
     * (loading the map once, without opening it) and shows it as the GPS route.
     */
    async planTo(goal: Vec2) {
      if (!ui) await open();
      // `open` assigns `ui`; re-read it rather than trust the narrowed type.
      const map = ui as MapUiHandle | undefined;
      if (!map) return undefined;
      map.openMap(false);
      map.setPlayer(position, heading, speed);
      return map.planTo(goal);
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
    update(next: Vec3, nextHeading: number, nextSpeed: number, nextHours: number) {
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
    },
  };
}
