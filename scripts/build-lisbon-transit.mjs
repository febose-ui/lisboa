import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const input = process.argv[2] ?? ".cache/lisbon/normalized-world.json";
const output = process.argv[3] ?? "public/lisbon/bica.json";
const world = JSON.parse(await readFile(input, "utf8"));
const bica = world.rail.find(({ id }) => id === "way/1378977865");
if (bica?.tags.railway !== "funicular" || bica.points.length < 2) {
  throw new Error("Normalized OSM data is missing the outdoor Bica alignment (way/1378977865).");
}
// Start at the exposed end near Calhariz, then run downhill to the station portal.
const points = [...bica.points];
if (points[0].z > points.at(-1).z) points.reverse();
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify({ ...bica, points })}\n`);
console.log(`Wrote ${points.length} Bica track points to ${output}.`);
