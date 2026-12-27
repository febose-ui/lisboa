import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const world = "public/lisbon";
const normalized = ".cache/lisbon/normalized-world.json";
const fidelity = ".cache/lisbon/road-fidelity.json";
const steps = [
  ["tools/osm/cli.mjs", "world", "--out", normalized],
  ["tools/osm/road-fidelity-capture-cli.mjs"],
  [
    "tools/osm/road-fidelity-cli.mjs",
    "--osm-cache",
    ".cache/osm",
    "--input",
    ".cache/osm/supplemental/controls.json",
    "--out",
    fidelity,
  ],
  ["tools/chunks/run.mjs", "--input", normalized, "--bridge-clearance", "0", "--output", world],
  ["scripts/build-lisbon-bare-earth.mjs"],
  ["scripts/build-lisbon-transit.mjs"],
  ["scripts/build-lisbon-plaza.mjs"],
  ["scripts/build-lisbon-street-inventory.mjs"],
  // The worker reads the packed base from road-graph.json.gz, then joins the Almada delta.
  ["scripts/compress-lisbon-map.mjs", `${world}/road-graph.json`, normalized, fidelity],
  ["tools/chunks/almada.mjs"],
  ["scripts/build-lisbon-roadworks.mjs"],
  ["tools/chunks/run.mjs", "--fixture", "--output", "public/world"],
];

function checkFile(path) {
  const info = statSync(join(root, path), { throwIfNoEntry: false });
  if (!info?.isFile() || !info.size) throw Error(`Missing or empty build output: ${path}`);
}

function build() {
  const { values } = parseArgs({ options: { help: { type: "boolean", short: "h" } } });
  if (values.help) {
    console.log("npm run build:lisbon — rebuild public/lisbon and public/world using .cache/");
    return;
  }
  for (const [index, args] of steps.entries()) {
    const step = `[${index + 1}/${steps.length}] ${args.join(" ")}`;
    console.log(`\n${step}`);
    if (args[0] === "scripts/build-lisbon-bare-earth.mjs") {
      rmSync(join(root, ".cache/lisbon/dsm-chunks"), { recursive: true, force: true });
    }
    const result = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
    if (result.status !== 0) {
      const cause = result.error?.message ?? result.signal ?? `exit ${result.status}`;
      throw Error(
        `${step} failed (${cause}). Rerun npm run build:lisbon to reuse cached downloads.`,
      );
    }
  }
  for (const file of [
    "road-graph.json.gz",
    "road-graph.json",
    "road-metadata.json",
    "roadworks.bin",
    "roadworks/index.json",
    "bica.json",
    "praca-paving.json",
    "street-inventory/index.json",
    "almada/map.json",
  ])
    checkFile(join(world, file));
  for (const dir of [world, "public/world"]) {
    const { chunks } = JSON.parse(readFileSync(join(root, dir, "manifest.json"), "utf8"));
    if (!chunks.length) throw Error(`Empty manifest in ${dir}`);
    for (const chunk of chunks) {
      for (const lod of chunk.lods) if (lod) checkFile(join(dir, lod.url));
    }
    console.log(`${dir}: ${chunks.length} chunks`);
  }
}

try {
  build();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
