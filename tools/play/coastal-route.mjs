import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/** Reuse the mapped Baixa to Belém test route across live browser playthroughs. */
export async function planCoastalDrive(page) {
  const [raw, metadata] = await Promise.all([
    readFile("public/lisbon/road-graph.json", "utf8").then(JSON.parse),
    readFile("public/lisbon/road-metadata.json", "utf8").then(JSON.parse),
  ]);
  const restricted = new Set(metadata.restrictedWays);
  const checkedDecks = new Set(metadata.gradeCheckedElevatedWays);
  const edges = raw.edges.filter((edge) => {
    const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
    return (
      edge.lanes > 0 &&
      !edge.tunnel &&
      edge.class !== "pedestrian" &&
      edge.class !== "path" &&
      !restricted.has(way) &&
      (!edge.bridge || checkedDecks.has(way)) &&
      edge.points.some(({ x, z }) => x > -6390 && x < 90 && z > -175 && z < 1500)
    );
  });
  const ids = new Set(edges.flatMap(({ from, to }) => [from, to]));
  const data = {
    edges,
    nodes: raw.nodes.filter(({ id }) => ids.has(id)),
    junctions: [],
    trafficLights: [],
  };
  const route = await page.evaluate(async (data) => {
    const { createRoadGraph } = await import("/src/world/roads/graph.ts");
    const { planRoute } = await import("/src/ui/route.ts");
    const graph = createRoadGraph(data);
    const route = planRoute(graph, { x: -44, z: 104 }, { x: -5925, z: 1160 });
    const streets = [
      ...new Set(route.edgeIds.map((id) => graph.edges.get(id)?.name).filter(Boolean)),
    ];
    return { status: route.status, points: route.points, streets, distance: route.distanceM };
  }, data);
  assert.equal(route.status, "ok");
  assert.ok(
    route.distance > 5700 && route.distance < 7000,
    `Unexpected route length ${route.distance}`,
  );
  const [a, b] = route.points;
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const offset = Number(process.env.LISBOA_DRIVE_OFFSET ?? 1.2);
  const entry = {
    x: a.x - ((b.z - a.z) * offset) / length,
    z: a.z + ((b.x - a.x) * offset) / length,
    heading: Math.atan2(a.x - b.x, a.z - b.z),
  };
  return { ...route, offset, entry };
}
