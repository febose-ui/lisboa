// Plan the three R13.5 camera routes on the mapped road graph and freeze them
// in tools/play/camera-routes.json, so every build drives identical paths.
//   LISBOA_PORT=5291 node tools/play/camera-routes-plan.mjs
// Needs the dev server (it imports the route planner from /src).
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { localGame } from "./local-game.mjs";

/** Legs are chained start → via → … → goal; bbox keeps the planner on the intended streets. */
const ROUTES = [
  {
    name: "river",
    label: "Baixa to Belém along the river",
    bbox: [-6390, 90, -175, 1500],
    stops: [
      { x: -44, z: 104 },
      { x: -5925, z: 1160 },
    ],
  },
  {
    name: "alfama",
    label: "Alfama climb to Graça",
    // Alfama and Bica are residents-only, largely one-way lanes. The camera test
    // drives the 28E climb in a closed city (traffic=0), so both are allowed.
    open: true,
    bbox: [-400, 1600, -1700, 300],
    stops: [
      { x: 330, z: -260 },
      { x: 510, z: -400 },
      { x: 560, z: -470 },
      // Escolas Gerais is tram-wide only; the car climbs by São Tomé instead.
      { x: 507, z: -640 },
      { x: 483, z: -745 },
      { x: 475, z: -800 },
      { x: 540, z: -960 },
    ],
  },
  {
    // The Bica lanes are not reachable by car: a generated building blocks the
    // top of Rua Marechal Saldanha (docs/qa/visual-bugs.md). Rua do Alecrim is
    // the steep drivable descent beside them, 44 m down from Chiado to the river.
    name: "chiado",
    label: "Chiado descent by Rua do Alecrim, beside the Bica",
    open: true,
    bbox: [-1300, -300, -600, 200],
    stops: [
      { x: -600, z: -335 },
      { x: -568, z: -309 },
      { x: -590, z: -100 },
      { x: -609, z: 95 },
    ],
  },
];

const [raw, metadata] = await Promise.all([
  readFile("public/lisbon/road-graph.json", "utf8").then(JSON.parse),
  readFile("public/lisbon/road-metadata.json", "utf8").then(JSON.parse),
]);
const restricted = new Set(metadata.restrictedWays);
const checkedDecks = new Set(metadata.gradeCheckedElevatedWays);

function subgraph([x0, x1, z0, z1], open = false) {
  const edges = raw.edges.filter((edge) => {
    const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
    return (
      edge.lanes > 0 &&
      !edge.tunnel &&
      edge.class !== "pedestrian" &&
      edge.class !== "path" &&
      (open || !restricted.has(way)) &&
      (!edge.bridge || checkedDecks.has(way)) &&
      edge.points.some(({ x, z }) => x > x0 && x < x1 && z > z0 && z < z1)
    );
  });
  const ids = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return {
    edges: open ? edges.map((edge) => ({ ...edge, oneway: "both" })) : edges,
    nodes: raw.nodes.filter(({ id }) => ids.has(id)),
    junctions: [],
    trafficLights: [],
  };
}

await localGame(
  async (origin) => {
    const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
    try {
      const page = await browser.newPage();
      await page.goto(origin + "/package.json");
      const planned = [];
      for (const route of ROUTES) {
        const result = await page.evaluate(
          async ({ data, stops }) => {
            const { createRoadGraph } = await import("/src/world/roads/graph.ts");
            const { planRoute } = await import("/src/ui/route.ts");
            const graph = createRoadGraph(data);
            const points = [];
            const streets = [];
            let distance = 0;
            for (let i = 1; i < stops.length; i++) {
              const leg = planRoute(graph, stops[i - 1], stops[i]);
              if (leg.status !== "ok") return { status: leg.status, leg: i };
              distance += leg.distanceM;
              for (const point of points.length ? leg.points.slice(1) : leg.points)
                points.push({ x: +point.x.toFixed(2), z: +point.z.toFixed(2) });
              for (const id of leg.edgeIds) {
                const name = graph.edges.get(id)?.name;
                if (name && streets.at(-1) !== name) streets.push(name);
              }
            }
            return { status: "ok", points, streets, distance };
          },
          { data: subgraph(route.bbox, route.open), stops: route.stops },
        );
        assert.equal(result.status, "ok", `${route.name}: ${JSON.stringify(result)}`);
        console.log(route.name, Math.round(result.distance), "m", result.streets.join(" → "));
        planned.push({
          name: route.name,
          label: route.label,
          distanceM: Math.round(result.distance),
          streets: result.streets,
          points: result.points,
        });
      }
      await writeFile(
        "tools/play/camera-routes.json",
        JSON.stringify({ routes: planned }, null, 1) + "\n",
      );
    } finally {
      await browser.close();
    }
  },
  { dev: true },
);
