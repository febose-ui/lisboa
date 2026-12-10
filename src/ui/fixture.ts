import type { GeoSource, RoadEdge, RoadGraph, RoadGraphData, RoadNode, Vec2 } from "../contracts";
import { createRoadGraph } from "./graph";
import type { MapDestination } from "./types";

/**
 * Deterministic, hand-authored road network for the W13 demo and tests.
 *
 * It is deliberately fictional: eleven nodes on a 260 m x 220 m grid with two
 * curved avenues, a one-way street pair, a service spur and a single
 * roundabout-free crossroad layout. Nothing here is traced from real
 * OpenStreetMap or Copernicus data, and the demo labels it as synthetic.
 */

function node(id: string, x: number, z: number): RoadNode {
  return { id, position: { x, y: 0, z } };
}

function point(x: number, z: number): Vec2 {
  return { x, z };
}

interface EdgeSpec {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly points: readonly Vec2[];
  readonly class: RoadEdge["class"];
  readonly lanes: number;
  readonly oneway: RoadEdge["oneway"];
  readonly speedKph: number;
  readonly name: string;
  readonly layer?: number;
  readonly bridge?: boolean;
  readonly tunnel?: boolean;
}

function edge(spec: EdgeSpec): RoadEdge {
  return {
    id: spec.id,
    from: spec.from,
    to: spec.to,
    points: spec.points.map((entry) => ({ x: entry.x, y: 0, z: entry.z })),
    class: spec.class,
    lanes: spec.lanes,
    oneway: spec.oneway,
    speedKph: spec.speedKph,
    layer: spec.layer ?? 0,
    bridge: spec.bridge ?? false,
    tunnel: spec.tunnel ?? false,
    name: spec.name,
  };
}

const FIXTURE_NODES: readonly RoadNode[] = [
  node("fx-a1", 0, 0),
  node("fx-a2", 130, 0),
  node("fx-a3", 260, 0),
  node("fx-b1", 0, 110),
  node("fx-b2", 130, 110),
  node("fx-b3", 260, 110),
  node("fx-c1", 0, 220),
  node("fx-c2", 130, 220),
  node("fx-c3", 260, 220),
  node("fx-s1", 130, 180),
];

const FIXTURE_EDGES: readonly RoadEdge[] = [
  edge({
    id: "fx-avenida-1",
    from: "fx-a1",
    to: "fx-a2",
    points: [point(0, 0), point(64, 7), point(130, 0)],
    class: "primary",
    lanes: 4,
    oneway: "both",
    speedKph: 50,
    name: "Avenida da Amostra",
  }),
  edge({
    id: "fx-avenida-2",
    from: "fx-a2",
    to: "fx-a3",
    points: [point(130, 0), point(196, -7), point(260, 0)],
    class: "primary",
    lanes: 4,
    oneway: "both",
    speedKph: 50,
    name: "Avenida da Amostra",
  }),
  edge({
    id: "fx-rua-norte",
    from: "fx-a1",
    to: "fx-b1",
    points: [point(0, 0), point(0, 110)],
    class: "residential",
    lanes: 2,
    oneway: "forward",
    speedKph: 30,
    name: "Rua do Sentido Único",
  }),
  edge({
    id: "fx-rua-meio-1",
    from: "fx-b1",
    to: "fx-b2",
    points: [point(0, 110), point(130, 110)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua do Meio",
  }),
  edge({
    id: "fx-rua-meio-2",
    from: "fx-b2",
    to: "fx-b3",
    points: [point(130, 110), point(260, 110)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua do Meio",
  }),
  edge({
    id: "fx-travessa-central",
    from: "fx-a2",
    to: "fx-b2",
    points: [point(130, 0), point(139, 55), point(130, 110)],
    class: "secondary",
    lanes: 2,
    oneway: "both",
    speedKph: 40,
    name: "Travessa Central",
  }),
  edge({
    id: "fx-travessa-sul",
    from: "fx-b2",
    to: "fx-c2",
    points: [point(130, 110), point(130, 180), point(130, 220)],
    class: "secondary",
    lanes: 2,
    oneway: "forward",
    speedKph: 40,
    name: "Travessa do Sul",
  }),
  edge({
    id: "fx-travessa-norte",
    from: "fx-a3",
    to: "fx-b3",
    points: [point(260, 0), point(260, 110)],
    class: "secondary",
    lanes: 2,
    oneway: "reverse",
    speedKph: 40,
    name: "Travessa do Norte",
  }),
  edge({
    id: "fx-rua-sul-1",
    from: "fx-c1",
    to: "fx-c2",
    points: [point(0, 220), point(130, 220)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua de Baixo",
  }),
  edge({
    id: "fx-rua-sul-2",
    from: "fx-c2",
    to: "fx-c3",
    points: [point(130, 220), point(198, 226), point(260, 220)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua de Baixo",
  }),
  edge({
    id: "fx-rua-alta",
    from: "fx-b3",
    to: "fx-c3",
    points: [point(260, 110), point(260, 220)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua Alta",
  }),
  edge({
    id: "fx-rua-oeste",
    from: "fx-b1",
    to: "fx-c1",
    points: [point(0, 110), point(-8, 165), point(0, 220)],
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    name: "Rua do Mirante",
  }),
  edge({
    id: "fx-beco-servico",
    from: "fx-c2",
    to: "fx-s1",
    points: [point(130, 220), point(130, 180)],
    class: "service",
    lanes: 1,
    oneway: "both",
    speedKph: 20,
    name: "Beco de Serviço",
  }),
];

const FIXTURE_JUNCTIONS: RoadGraphData["junctions"] = FIXTURE_NODES.filter(
  (entry) => entry.id !== "fx-s1",
).map((entry) => ({
  id: `fx-junction-${entry.id}`,
  nodeIds: [entry.id],
  kind: "intersection" as const,
  trafficLightIds: entry.id === "fx-b2" ? ["fx-light-b2"] : [],
}));

const FIXTURE_TRAFFIC_LIGHTS: RoadGraphData["trafficLights"] = [
  {
    id: "fx-light-b2",
    nodeId: "fx-b2",
    controlledEdgeIds: ["fx-travessa-central", "fx-travessa-sul"],
  },
];

/** Metadata for the synthetic fixture. Never present this as real geodata. */
export const FIXTURE_SOURCE: GeoSource = {
  name: "Grafo rodoviário sintético do W13",
  url: "https://creativecommons.org/publicdomain/zero/1.0/",
  license: "CC0-1.0",
  attribution:
    "Grafo rodoviário original e determinístico criado para os testes do W13. Não deriva do OpenStreetMap nem do Copernicus.",
  version: "w13-fixture-1",
};

/**
 * Example manifest credits. The demo displays these to exercise the
 * manifest-driven credits panel; its geometry is still the synthetic fixture
 * and the demo says so explicitly.
 */
export const DEMO_MANIFEST_SOURCES: readonly GeoSource[] = [
  {
    name: "OpenStreetMap",
    url: "https://www.openstreetmap.org/copyright",
    license: "ODbL-1.0",
    attribution:
      "© Contribuidores do OpenStreetMap. Dados disponibilizados sob a Open Database License (ODbL).",
    version: "2026-12-10",
  },
  {
    name: "Copernicus DEM GLO-30",
    url: "https://doi.org/10.5270/ESA-c5d3d65",
    license: "Copernicus DEM licence",
    attribution: "© União Europeia, Copernicus DEM GLO-30 (ESA).",
    version: "2026-12-10",
  },
];

export function createFixtureRoadGraphData(): RoadGraphData {
  return {
    nodes: FIXTURE_NODES,
    edges: FIXTURE_EDGES,
    junctions: FIXTURE_JUNCTIONS,
    trafficLights: FIXTURE_TRAFFIC_LIGHTS,
  };
}

export function createFixtureRoadGraph(): RoadGraph {
  return createRoadGraph(createFixtureRoadGraphData());
}

/** Synthetic destinations used by the demo phone. */
export const FIXTURE_DESTINATIONS: readonly MapDestination[] = [
  {
    id: "praca-amostra",
    label: { "pt-PT": "Praça da Amostra", en: "Sample Square" },
    position: { x: 260, z: 0 },
    kind: "gps",
  },
  {
    id: "miradouro-teste",
    label: { "pt-PT": "Miradouro de Teste", en: "Test Viewpoint" },
    position: { x: 0, z: 220 },
    kind: "gps",
  },
  {
    id: "terminal-sintetico",
    label: { "pt-PT": "Terminal Sintético", en: "Synthetic Terminal" },
    position: { x: 260, z: 220 },
    kind: "gps",
  },
  {
    id: "oficina-fixture",
    label: { "pt-PT": "Oficina do Fixture", en: "Fixture Garage" },
    position: { x: 130, z: 180 },
    kind: "service",
  },
];
