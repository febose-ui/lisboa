import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoadClass, RoadEdge, RoadGraph } from "../contracts";
import { MAP_THEMES, MapPainter, type MapFrame } from "./map-painter";
import type { RoutePlan } from "./route";

class FakePath2D {
  readonly ops: string[] = [];
  moveTo(x: number, y: number) {
    this.ops.push(`M${x.toFixed(1)},${y.toFixed(1)}`);
  }
  lineTo(x: number, y: number) {
    this.ops.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
  }
}

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly strokeStyle?: unknown;
  readonly fillStyle?: unknown;
  readonly lineWidth?: unknown;
  readonly text?: string;
}

function fakeContext() {
  const calls: Call[] = [];
  const context: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    stroke(path?: unknown) {
      calls.push({
        name: "stroke",
        args: [path],
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
      });
    },
    fill(path?: unknown) {
      calls.push({ name: "fill", args: [path], fillStyle: this.fillStyle });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ name: "fillRect", args: [x, y, w, h], fillStyle: this.fillStyle });
    },
    fillText(text: string, x: number, y: number) {
      calls.push({ name: "fillText", args: [x, y], fillStyle: this.fillStyle, text });
    },
    strokeText(text: string, x: number, y: number) {
      calls.push({ name: "strokeText", args: [x, y], strokeStyle: this.strokeStyle, text });
    },
    measureText: (text: string) => ({ width: text.length * 6 }),
  };
  for (const name of [
    "clearRect",
    "beginPath",
    "moveTo",
    "lineTo",
    "arc",
    "closePath",
    "save",
    "restore",
    "translate",
    "rotate",
    "setTransform",
    "setLineDash",
  ]) {
    context[name] = (...args: unknown[]) => {
      calls.push({ name, args });
    };
  }
  return { context, calls };
}

function road(
  id: string,
  cls: RoadClass,
  points: readonly { x: number; z: number; y?: number }[],
  extra: Partial<RoadEdge> = {},
): RoadEdge {
  return {
    id,
    from: "a",
    to: "b",
    class: cls,
    speedKph: 40,
    lanes: 2,
    layer: 0,
    bridge: false,
    tunnel: false,
    oneway: "both",
    points: points.map((point) => ({ x: point.x, y: point.y ?? 0, z: point.z })),
    ...extra,
  };
}

function graph(edges: RoadEdge[]): RoadGraph {
  return {
    nodes: new Map(),
    edges: new Map(edges.map((edge) => [edge.id, edge])),
    junctions: new Map(),
    trafficLights: new Map(),
    outgoing: () => [],
    nearestNode: () => undefined,
  };
}

function frame(overrides: Partial<MapFrame> = {}): MapFrame {
  return {
    mode: "full",
    theme: MAP_THEMES.light,
    center: { x: 0, z: 0 },
    scale: 1,
    rotation: 0,
    width: 200,
    height: 200,
    route: null,
    player: null,
    settings: { oneWayArrows: false, labels: true },
    ...overrides,
  };
}

function routePlan(): RoutePlan {
  return {
    status: "ok",
    requestedStart: { x: -40, z: 0 },
    requestedGoal: { x: 40, z: 0 },
    start: null,
    goal: null,
    points: [
      { x: -40, z: 0 },
      { x: 0, z: 0 },
      { x: 40, z: 0 },
    ],
    nodeIds: ["a", "b"],
    edgeIds: ["e1"],
    distanceM: 80,
    durationS: 8,
  };
}

function paint(painter: MapPainter, mapFrame: MapFrame) {
  const { context, calls } = fakeContext();
  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === "2d" ? context : null),
  } as unknown as HTMLCanvasElement;
  painter.draw(canvas, mapFrame);
  return { canvas, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("map painter coverage", () => {
  it("falls back to a default extent for an empty graph", () => {
    expect(new MapPainter(graph([])).bounds).toEqual({ minX: 0, minZ: 0, maxX: 100, maxZ: 100 });
  });

  it("sizes the canvas, paints the theme background and strokes visible roads", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(
      graph([
        road("near", "residential", [
          { x: -50, z: 0 },
          { x: 50, z: 0 },
        ]),
        road("far", "motorway", [
          { x: 500, z: 500 },
          { x: 600, z: 500 },
        ]),
      ]),
    );
    const { canvas, calls } = paint(painter, frame());
    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(200);
    expect(calls.find((c) => c.name === "setTransform")?.args).toEqual([1, 0, 0, 1, 0, 0]);
    expect(calls.find((c) => c.name === "fillRect")?.fillStyle).toBe(MAP_THEMES.light.background);
    const strokes = calls.filter((c) => c.name === "stroke" && c.args[0] instanceof FakePath2D);
    expect(strokes.length).toBe(2);
    expect(strokes[0]!.strokeStyle).toBe(MAP_THEMES.light.casing);
    expect(strokes[1]!.strokeStyle).toBe(MAP_THEMES.light.fill.residential);
    expect((strokes[0]!.args[0] as FakePath2D).ops).toEqual(["M50.0,100.0", "L150.0,100.0"]);
  });

  it("scales and rotates the world around the frame centre", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(
      graph([
        road("r", "residential", [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
        ]),
      ]),
    );
    const { calls } = paint(
      painter,
      frame({ center: { x: 10, z: 0 }, scale: 2, rotation: Math.PI / 2, width: 100, height: 100 }),
    );
    const roadStroke = calls.find((c) => c.name === "stroke" && c.args[0] instanceof FakePath2D);
    const ops = (roadStroke!.args[0] as FakePath2D).ops;
    expect(ops[0]).toBe("M50.0,30.0");
    expect(ops[1]).toBe("L50.0,50.0");
  });

  it("draws water with even-odd fill and the grid only when requested", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(
      graph([
        road("r", "residential", [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
        ]),
      ]),
      {
        water: [
          [
            [-50, -50, 50, -50, 50, 50, -50, 50],
            [-10, -10, 10, -10, 10, 10, -10, 10],
          ],
        ],
      },
    );
    const withGrid = paint(painter, frame({ showGrid: true }));
    const fills = withGrid.calls.filter((c) => c.name === "fill");
    expect(fills[0]!.args[0]).toBe("evenodd");
    expect(fills[0]!.fillStyle).toBe(MAP_THEMES.light.water);
    expect(
      withGrid.calls.some((c) => c.name === "stroke" && c.strokeStyle === MAP_THEMES.light.grid),
    ).toBe(true);

    const noGrid = paint(painter, frame());
    expect(
      noGrid.calls.some((c) => c.name === "stroke" && c.strokeStyle === MAP_THEMES.light.grid),
    ).toBe(false);
  });

  it("draws a route with its casing, line and start/end markers", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(graph([]));
    const live = paint(painter, frame({ route: routePlan() }));
    const routeStrokes = live.calls.filter(
      (c) => c.name === "stroke" && c.args[0] === undefined && c.strokeStyle !== undefined,
    );
    expect(
      routeStrokes.some((c) => c.strokeStyle === MAP_THEMES.light.routeCasing && c.lineWidth === 7),
    ).toBe(true);
    expect(
      routeStrokes.some((c) => c.strokeStyle === MAP_THEMES.light.route && c.lineWidth === 4),
    ).toBe(true);
    const arcs = live.calls.filter((c) => c.name === "arc");
    expect(arcs).toHaveLength(2);
    const endFills = live.calls.filter(
      (c) => c.name === "fill" && c.fillStyle === MAP_THEMES.light.routeEnd,
    );
    expect(endFills).toHaveLength(1);

    const captured = paint(painter, frame({ route: routePlan(), capture: true }));
    expect(captured.calls.filter((c) => c.name === "arc")).toHaveLength(1);
    expect(
      captured.calls.some((c) => c.name === "fill" && c.fillStyle === MAP_THEMES.light.routeEnd),
    ).toBe(false);
  });

  it("renders labels in the requested locale, culls off-screen ones and draws POIs", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(graph([]), {
      labels: [
        {
          text: { "pt-PT": "Rossio", en: "Rossio Square" },
          position: { x: 0, z: 0 },
          kind: "place",
        },
        { text: "Mouraria", position: { x: 20, z: 40 }, kind: "district" },
        { text: "Far away", position: { x: 5000, z: 5000 } },
      ],
      pois: [
        { id: "poi", tags: {}, position: { x: 0, z: 10 } },
        { id: "off", tags: {}, position: { x: 900, z: 0 } },
      ],
    });
    const en = paint(painter, frame({ locale: "en" }));
    const texts = en.calls.filter((c) => c.name === "fillText").map((c) => c.text);
    expect(texts).toContain("Rossio Square");
    expect(texts).toContain("Mouraria");
    expect(texts).not.toContain("Rossio");
    expect(texts).not.toContain("Far away");
    const district = en.calls.find((c) => c.name === "fillText" && c.text === "Mouraria");
    expect(district!.fillStyle).toBe(MAP_THEMES.light.textMuted);
    expect(en.calls.some((c) => c.name === "fillText" && c.text === "N")).toBe(false);
    const poiFills = en.calls.filter((c) => c.name === "fill" && c.args[0] === undefined);
    expect(poiFills).toHaveLength(1);

    const captured = paint(painter, frame({ capture: true }));
    expect(captured.calls.some((c) => c.name === "fillText" && c.text === "Rossio")).toBe(true);
    expect(captured.calls.some((c) => c.name === "strokeText" && c.text === "Rossio")).toBe(true);
  });

  it("skips labels on the minimap and draws the north marker", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(graph([]), {
      labels: [{ text: "Rossio", position: { x: 0, z: 0 } }],
    });
    const { calls } = paint(painter, frame({ mode: "minimap", rotation: 0 }));
    const texts = calls.filter((c) => c.name === "fillText").map((c) => c.text);
    expect(texts).toEqual(["N"]);
  });

  it("draws the player marker and heading cone", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(graph([]));
    const { calls } = paint(
      painter,
      frame({ player: { position: { x: 0, z: 0 }, heading: Math.PI / 2 } }),
    );
    const playerFill = calls.find(
      (c) => c.name === "fill" && c.fillStyle === MAP_THEMES.light.player,
    );
    expect(playerFill).toBeDefined();
    expect(calls.filter((c) => c.name === "arc").length).toBeGreaterThanOrEqual(2);
    expect(calls.some((c) => c.name === "rotate" && c.args[0] === -Math.PI / 2)).toBe(true);
  });

  it("draws one-way arrows when enabled at a close zoom only", () => {
    vi.stubGlobal("Path2D", FakePath2D);
    const painter = new MapPainter(
      graph([
        road(
          "one",
          "residential",
          [
            { x: -80, z: 0 },
            { x: 80, z: 0 },
          ],
          { oneway: "forward" },
        ),
      ]),
    );
    const arrows = paint(
      painter,
      frame({ settings: { oneWayArrows: true, labels: false }, scale: 1 }),
    );
    expect(
      arrows.calls.filter((c) => c.name === "stroke" && c.lineWidth === 1.2).length,
    ).toBeGreaterThan(0);
    const off = paint(
      painter,
      frame({ settings: { oneWayArrows: true, labels: false }, scale: 0.1 }),
    );
    expect(off.calls.filter((c) => c.name === "stroke" && c.lineWidth === 1.2)).toHaveLength(0);
  });

  it("draws nothing when the canvas has no 2D context and capture needs a document", () => {
    const painter = new MapPainter(graph([]));
    const canvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() => painter.draw(canvas, frame())).not.toThrow();
    expect(
      painter.capture(100, { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, MAP_THEMES.dark),
    ).toBeNull();
  });
});
