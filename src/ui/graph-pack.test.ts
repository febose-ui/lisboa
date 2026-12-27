import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoadGraphData } from "../contracts";
import {
  decodePackedRoadGraph,
  encodePackedRoadGraph,
  isPackedRoadGraph,
  packRoadGraph,
  unpackRoadGraph,
} from "./graph-pack";
import { fetchRoadGraph } from "./graph-worker";

const data: RoadGraphData = {
  nodes: [
    { id: "node/1", position: { x: 0, y: 1, z: 0 } },
    { id: "node/2", position: { x: 10, y: 2, z: 0 } },
    { id: "node/3", position: { x: 10, y: 3, z: 10 } },
  ],
  edges: [
    {
      id: "way/1",
      from: "node/1",
      to: "node/2",
      points: [
        { x: 0, y: 1, z: 0 },
        { x: 10, y: 2, z: 0 },
      ],
      class: "residential",
      oneway: "both",
      bridge: false,
      tunnel: false,
      lanes: 2,
      speedKph: 30,
      layer: 0,
      name: "Rua A",
    },
    {
      id: "way/2",
      from: "node/2",
      to: "node/3",
      points: [
        { x: 10, y: 2, z: 0 },
        { x: 10, y: 3, z: 10 },
      ],
      class: "primary",
      oneway: "forward",
      bridge: true,
      tunnel: false,
      lanes: 4,
      speedKph: 50,
      layer: 1,
    },
  ],
  junctions: [
    { id: "node/2", nodeIds: ["node/2"], kind: "intersection", trafficLightIds: ["light/1"] },
  ],
  trafficLights: [{ id: "light/1", nodeId: "node/2", controlledEdgeIds: ["way/1", "way/2"] }],
};

describe("packed road graph", () => {
  it("round-trips the binary form without losing graph data", async () => {
    const packed = packRoadGraph(data);
    const bytes = encodePackedRoadGraph(packed);
    expect(isPackedRoadGraph(bytes)).toBe(true);
    const decoded = decodePackedRoadGraph(bytes);
    expect(decoded.nodeIds).toBe(packed.nodeIds);
    expect(decoded.edgeIds).toBe(packed.edgeIds);
    expect(decoded.names).toBe(packed.names);
    expect(decoded.positions).toEqual(packed.positions);
    expect(decoded.edges).toEqual(packed.edges);
    expect(decoded.points).toEqual(packed.points);
    expect(decoded.starts).toEqual(packed.starts);
    expect(decoded.outgoing).toEqual(packed.outgoing);
    expect(decoded.junctions).toEqual(packed.junctions);
    expect(decoded.trafficLights).toEqual(packed.trafficLights);
    const graph = await unpackRoadGraph(decoded);
    expect(graph.nodes.get("node/2")?.position).toEqual({ x: 10, y: 2, z: 0 });
    expect(graph.edges.get("way/2")?.bridge).toBe(true);
    expect(graph.outgoing("node/2").map((edge) => edge.id)).toEqual(["way/1", "way/2"]);
  });

  it("rejects JSON bytes and truncated binary graphs", () => {
    expect(isPackedRoadGraph(new TextEncoder().encode('{"nodes":[]}'))).toBe(false);
    const bytes = encodePackedRoadGraph(packRoadGraph(data));
    expect(() => decodePackedRoadGraph(bytes.subarray(0, bytes.length - 4))).toThrow(/truncated/u);
  });

  it("joins the Almada approaches to the base in id order and keeps one-way turns", async () => {
    const south = { id: "almada", position: { x: 10, y: 2, z: 25 } };
    const bridge = {
      ...data.edges[1]!,
      from: "node/2",
      to: south.id,
      points: [data.nodes[1]!.position, south.position],
    };
    const graph = await unpackRoadGraph(packRoadGraph(data), {
      supplement: {
        nodes: [south],
        edges: [
          { ...bridge, id: "approach", oneway: "forward" },
          { ...bridge, id: "return", oneway: "reverse" },
        ],
      },
    });
    const outgoing = (id: string) => graph.outgoing(id).map((edge) => edge.id);
    expect(outgoing("node/2")).toEqual(["approach", "way/1", "way/2"]);
    expect(outgoing("almada")).toEqual(["return"]);
    expect(outgoing("node/3")).toEqual([]);
    expect(graph.nearestNode(south.position)).toEqual(south);
  });

  it("stops unpacking if the map is closed between slices", async () => {
    const controller = new AbortController();
    const pause = vi.fn(async () => controller.abort());
    await expect(
      unpackRoadGraph(packRoadGraph(data), { signal: controller.signal, pause }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(pause).toHaveBeenCalledTimes(1);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("fetches the binary gzipped graph without parsing JSON", async () => {
    const bytes = encodePackedRoadGraph(packRoadGraph(data));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        expect(String(input)).toBe("https://example.test/road-graph.json.gz");
        return new Response(gzipSync(bytes), {
          headers: { "content-type": "application/gzip" },
        });
      }),
    );
    const packed = await fetchRoadGraph("https://example.test/road-graph.json");
    expect(packed.nodeIds).toBe("node/1\nnode/2\nnode/3");
    expect(packed.edges.length).toBe(20);
  });

  it("reads a binary graph already decompressed by the server", async () => {
    const bytes = encodePackedRoadGraph(packRoadGraph(data));
    vi.stubGlobal(
      "fetch",
      async () => new Response(bytes.slice(), { headers: { "content-encoding": "gzip" } }),
    );
    expect(await fetchRoadGraph("/road-graph.json")).toEqual(packRoadGraph(data));
  });

  it("keeps the legacy gzipped JSON pack usable", async () => {
    vi.stubGlobal("fetch", async () => new Response(gzipSync(JSON.stringify(data))));
    expect(await fetchRoadGraph("/road-graph.json")).toEqual(packRoadGraph(data));
  });

  it("falls back to the plain JSON graph when the compressed one is missing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        if (String(input).endsWith(".gz")) return new Response(null, { status: 404 });
        return Response.json(data);
      }),
    );
    const packed = await fetchRoadGraph("https://example.test/road-graph.json");
    expect(packed.nodeIds).toBe("node/1\nnode/2\nnode/3");
  });
});
