import { gameplayCode } from "../player/controls";
import type { GeoSource, RoadEdge, RoadGraph, RoadNode, Vec2, Vec3 } from "../contracts";
import { parseRoadGraph, createRoadGraph, parseRoadGraphData } from "../world/roads";
import { mountMapUi, type MapUiHandle, type RouteTurnPolicy } from "../ui";
import { DISTRICTS } from "../world/districts";
import type { PhoneAction } from "../ui/ui";
import type { GameLanguage } from "../ui/game-settings";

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

function turnPolicy(turns: readonly MappedTurn[]): RouteTurnPolicy {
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

function withMotorRouting(graph: RoadGraph, metadata: RoadMetadata): RoadGraph {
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
  const driveNodes = new Set<string>();
  for (const edge of graph.edges.values()) {
    if (!motorRoad(edge)) continue;
    driveNodes.add(edge.from);
    driveNodes.add(edge.to);
  }
  return {
    ...graph,
    outgoing: (id) => graph.outgoing(id).filter(motorRoad),
    nearestNode(point, distance = Infinity) {
      let best: RoadNode | undefined;
      let bestSquared = distance * distance;
      for (const id of driveNodes) {
        const node = graph.nodes.get(id);
        if (!node) continue;
        const squared = (point.x - node.position.x) ** 2 + (point.z - node.position.z) ** 2;
        if (squared <= bestSquared) {
          best = node;
          bestSquared = squared;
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
  let busy = false;
  let delivery = false;
  let position = start;
  let heading = startHeading;
  let speed = 0;
  let hours = 15;
  let safeUiRefreshAt = 0;
  let language: GameLanguage = "en";
  button.hidden = false;

  const open = async (phone = false) => {
    if (busy) return;
    if (ui) {
      ui.openMap(ui.element.dataset.map !== "open");
      return;
    }
    busy = true;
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
      const graph = withMotorRouting(await loadGraph(graphUrl, almada), routing);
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
        locale: language,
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
        defaultRoute: delivery
          ? undefined
          : {
              start: position,
              end: destination.position,
              label: { en: destination.name, "pt-PT": destination.name },
            },
        maxSnapDistanceM: 120,
        turnPolicy: metadata.turns.length ? turnPolicy(metadata.turns) : undefined,
        onPauseChange,
        onRouteChange: recordA5,
      });
      recordA5(ui.route);
      if (phone) ui.openPhone(true);
      else ui.openMap(true);
      button.textContent = language === "pt-PT" ? "Mapa" : "Map";
    } catch (error) {
      console.warn("Could not load Lisbon road map", error);
      button.textContent = language === "pt-PT" ? "Tentar o mapa novamente" : "Retry map";
    } finally {
      busy = false;
      button.disabled = false;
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
    setPhoneActions(actions: () => readonly PhoneAction[]) {
      phoneActions = actions;
    },
    navigate(destination: Vec2, label: string) {
      ui?.planTo(destination, { en: label, "pt-PT": label });
      ui?.openMap(true);
    },
    get phoneOpen() {
      return Boolean(ui?.element.querySelector(".lisboa-modal:not([hidden]) .lisboa-phone"));
    },
    setLanguage(next: GameLanguage) {
      language = next;
      button.textContent = language === "pt-PT" ? "Mapa" : "Map";
      ui?.setLocale(language);
    },
    get route() {
      return ui?.route?.status === "ok" ? ui.route.points : [];
    },
    get keyboardOwned() {
      return (
        busy ||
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
      ui.setMission(missionLabel ?? null);
    },
  };
}
