import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { createServer } from "vite";

const graphPath = process.argv[2] ?? "public/lisbon/road-graph.json";
const normalizedPath = process.argv[3] ?? ".cache/lisbon/normalized-world.json";
const fidelityPath = process.argv[4];
const graph = JSON.parse(await readFile(graphPath, "utf8"));
const source = JSON.parse(await readFile(normalizedPath, "utf8"));
const fidelity = fidelityPath ? JSON.parse(await readFile(fidelityPath, "utf8")) : undefined;
if (fidelity && fidelity.schema !== "lisboa.road-fidelity/1")
  throw new Error("Unsupported road-fidelity snapshot");
const prohibited = new Set([
  "no",
  "private",
  "agricultural",
  "forestry",
  "delivery",
  "destination",
]);
const restrictedWays = source.roads
  .filter(({ tags }) => {
    const access = tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle ?? tags.access;
    return prohibited.has(access) || tags.oneway === "alternating" || tags.oneway === "reversible";
  })
  .map(({ id }) => id);
const mappedWidths = source.roads.flatMap(({ id, tags }) => {
  const metres = /^\s*(\d+(?:[.,]\d+)?)\s*m?\s*$/u.exec(tags.width ?? "")?.[1];
  const width = Number(metres?.replace(",", "."));
  return width >= 0.75 && width <= 80 ? [[id, width]] : [];
});
const noLaneMarkings = source.roads
  .filter(({ tags }) => tags.lane_markings === "no")
  .map(({ id }) => id);
const directionalLanes = source.roads.flatMap(({ id, oneway, tags }) => {
  if (oneway !== "both" || tags["lanes:both_ways"]) return [];
  const parse = (value) => (/^\d+$/u.test(value ?? "") ? Number(value) : undefined);
  const total = parse(tags.lanes);
  const f = parse(tags["lanes:forward"]);
  const b = parse(tags["lanes:backward"]);
  if (!total || (f === undefined && b === undefined)) return [];
  const forward = f ?? total - b;
  const reverse = b ?? total - f;
  return forward > 0 && reverse > 0 && forward + reverse === total
    ? [[id, { forward, reverse }]]
    : [];
});

const signals = {};
for (const { position } of fidelity?.signals ?? []) {
  const tile = `${Math.floor(position.x / 250)},${Math.floor(position.z / 250)}`;
  (signals[tile] ??= []).push(position);
}

const carKeys = new Set([
  "restriction",
  "restriction:motorcar",
  "restriction:motor_vehicle",
  "restriction:vehicle",
]);
const viaRules = new Map();
for (const rule of fidelity?.turnRestrictions ?? []) {
  if (
    !carKeys.has(rule.restrictionKey) ||
    (rule.restrictionKind !== "only" && rule.restrictionKind !== "no") ||
    rule.conditional ||
    rule.viaNodes.length !== 1 ||
    rule.viaWayIds.length ||
    rule.except.some((mode) => ["motorcar", "motor_vehicle", "vehicle"].includes(mode)) ||
    !rule.resolved.fromWays ||
    !rule.resolved.toWays ||
    !rule.fromWayIds.length ||
    !rule.toWayIds.length
  )
    continue;
  const node = rule.viaNodes[0].id;
  const list = viaRules.get(node) ?? [];
  list.push(rule);
  viaRules.set(node, list);
}
const turnJunctions = new Map();
function registerTurnWay(id, way, kind) {
  const osmNode = /^n:(node\/\d+)@/u.exec(id)?.[1];
  if (!osmNode || !viaRules.has(osmNode)) return;
  const entry = turnJunctions.get(id) ?? { osmNode, incoming: new Set(), outgoing: new Set() };
  entry[kind].add(way);
  turnJunctions.set(id, entry);
}
for (const edge of graph.edges) {
  const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
  if (!way || edge.lanes < 1) continue;
  if (edge.oneway !== "reverse") {
    registerTurnWay(edge.from, way, "outgoing");
    registerTurnWay(edge.to, way, "incoming");
  }
  if (edge.oneway !== "forward") {
    registerTurnWay(edge.from, way, "incoming");
    registerTurnWay(edge.to, way, "outgoing");
  }
}
const turns = [];
for (const [node, { osmNode, incoming, outgoing }] of turnJunctions) {
  for (const rule of viaRules.get(osmNode)) {
    if (!rule.toWayIds.every((way) => outgoing.has(way))) continue;
    for (const from of rule.fromWayIds) {
      if (incoming.has(from))
        turns.push([node, from, rule.restrictionKind, rule.toWayIds, rule.restriction]);
    }
  }
}

const nodeHeight = new Map(graph.nodes.map(({ id, position }) => [id, position.y]));
const driveAtGrade = new Set();
const elevatedByNode = new Map();
const elevated = [];
for (const edge of graph.edges) {
  if (!edge.lanes || edge.tunnel || edge.class === "path" || edge.class === "pedestrian") continue;
  if (edge.bridge || edge.id.startsWith("ramp:")) {
    elevated.push(edge);
    for (const id of [edge.from, edge.to]) {
      const items = elevatedByNode.get(id) ?? [];
      items.push(edge);
      elevatedByNode.set(id, items);
    }
  } else {
    driveAtGrade.add(edge.from);
    driveAtGrade.add(edge.to);
  }
}

const unsettled = new Set(elevated);
const gradeCheckedElevatedWays = new Set();
while (unsettled.size) {
  const component = [unsettled.values().next().value];
  unsettled.delete(component[0]);
  const exits = new Set();
  let continuous = true;
  for (const edge of component) {
    const first = edge.points[0];
    const last = edge.points.at(-1);
    const length = Math.hypot(last.x - first.x, last.z - first.z);
    if (
      length < 0.03 ||
      Math.abs(last.y - first.y) > length * 0.18 ||
      Math.abs(first.y - nodeHeight.get(edge.from)) > 0.09 ||
      Math.abs(last.y - nodeHeight.get(edge.to)) > 0.09
    )
      continuous = false;
    for (const id of [edge.from, edge.to]) {
      if (driveAtGrade.has(id)) exits.add(id);
      for (const next of elevatedByNode.get(id) ?? [])
        if (unsettled.delete(next)) component.push(next);
    }
  }
  if (continuous && exits.size >= 2) {
    for (const { id } of component) {
      const way = /^(?:ramp:)?(way\/\d+)/u.exec(id)?.[1];
      if (way) gradeCheckedElevatedWays.add(way);
    }
  }
}
const metadata = {
  restrictedWays: restrictedWays.sort(),
  gradeCheckedElevatedWays: [...gradeCheckedElevatedWays].sort(),
  mappedWidths,
  noLaneMarkings,
  directionalLanes,
  signals,
  turns,
  ...(fidelity ? { controlSource: fidelity.osm.timestampBase } : {}),
};
const metadataPath = join(dirname(graphPath), "road-metadata.json");
const stagedGraph = `${graphPath}.gz.${process.pid}.tmp`;
const stagedMetadata = `${metadataPath}.${process.pid}.tmp`;
const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, ws: false },
  appType: "custom",
});
try {
  const { packRoadGraph, encodePackedRoadGraph } =
    await server.ssrLoadModule("/src/ui/graph-pack.ts");
  const packed = encodePackedRoadGraph(packRoadGraph(graph));
  await writeFile(stagedMetadata, `${JSON.stringify(metadata)}\n`);
  await writeFile(stagedGraph, gzipSync(packed, { level: 9 }));
  await rename(stagedGraph, `${graphPath}.gz`);
  await rename(stagedMetadata, metadataPath);
} finally {
  await server.close();
  await Promise.all([rm(stagedGraph, { force: true }), rm(stagedMetadata, { force: true })]);
}
console.log(
  `Road map · ${restrictedWays.length} access-filtered ways · ${gradeCheckedElevatedWays.size} grade-checked deck ways · ${mappedWidths.length} mapped widths · ${directionalLanes.length} directional counts · ${fidelity?.signals.length ?? 0} signals · ${turns.length} matched junction turn rules`,
);
