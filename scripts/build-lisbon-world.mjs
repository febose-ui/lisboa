#!/usr/bin/env node
/**
 * Rebuilds the real Lisbon world from source geodata in one command.
 *
 * Fetches OpenStreetMap and Copernicus GLO-30 (using the caches under
 * `.cache/`), writes `public/lisbon`, and refreshes the road-map water asset.
 * Stops on the first failing step. Generated data stays out of Git.
 *
 *   npm run build:lisbon
 *   node scripts/build-lisbon-world.mjs
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORLD = "public/lisbon";
const NORMALIZED = ".cache/lisbon/normalized-world.json";
const FIDELITY = ".cache/lisbon/road-fidelity.json";
const DSM_BACKUP = ".cache/lisbon/dsm-chunks";
const NODE = process.execPath;

const STEPS = [
  {
    title: "Fetch OSM + Copernicus DEM and normalize the world",
    args: ["tools/osm/cli.mjs", "world", "--out", NORMALIZED],
  },
  {
    title: "Capture road-fidelity controls",
    args: ["tools/osm/road-fidelity-capture-cli.mjs"],
  },
  {
    title: "Build the road-fidelity sidecar",
    args: [
      "tools/osm/road-fidelity-cli.mjs",
      "--osm-cache",
      ".cache/osm",
      "--input",
      ".cache/osm/supplemental/controls.json",
      "--out",
      FIDELITY,
    ],
  },
  {
    title: "Build 250 m world chunks",
    args: [
      "tools/chunks/run.mjs",
      "--input",
      NORMALIZED,
      "--bridge-clearance",
      "0",
      "--output",
      WORLD,
    ],
  },
  {
    title: "Compress the road map and metadata",
    args: ["scripts/compress-lisbon-map.mjs", `${WORLD}/road-graph.json`, NORMALIZED, FIDELITY],
  },
  {
    title: "Estimate bare-earth terrain",
    args: ["scripts/build-lisbon-bare-earth.mjs"],
    prepare: () => {
      // The fresh chunks are the new DSM; keep the backup aligned with them.
      rmSync(join(ROOT, DSM_BACKUP), { recursive: true, force: true });
    },
  },
  {
    title: "Grade ground to roads (roadworks)",
    args: ["scripts/build-lisbon-roadworks.mjs"],
  },
  {
    title: "Write whole outlines for cut buildings",
    args: ["scripts/build-lisbon-cut-buildings.mjs", NORMALIZED, WORLD],
  },
  {
    title: "Write street pieces for cut junctions",
    args: ["scripts/build-lisbon-cut-streets.mjs", WORLD],
  },
  {
    title: "Write tile margins",
    args: ["scripts/build-lisbon-tile-margins.mjs", WORLD],
  },
  {
    title: "Write Bica transit alignment",
    args: ["scripts/build-lisbon-transit.mjs", NORMALIZED, `${WORLD}/bica.json`],
  },
  {
    title: "Write Praça do Comércio paving",
    args: ["scripts/build-lisbon-plaza.mjs"],
  },
  {
    title: "Fetch or rebuild the municipal street inventory",
    args: ["scripts/build-lisbon-street-inventory.mjs"],
  },
  {
    title: "Write the road-map water asset",
    args: ["tools/chunks/map-water.mjs", WORLD, "src/assets/map-water.json"],
  },
];

const REQUIRED_OUTPUTS = [
  NORMALIZED,
  FIDELITY,
  `${WORLD}/manifest.json`,
  `${WORLD}/road-graph.json.gz`,
  `${WORLD}/road-metadata.json`,
  `${WORLD}/roadworks.bin`,
  `${WORLD}/cut-buildings.json`,
  `${WORLD}/cut-streets.json`,
  `${WORLD}/tile-margins.json`,
  `${WORLD}/bica.json`,
  `${WORLD}/praca-paving.json`,
  `${WORLD}/street-inventory/index.json`,
  "src/assets/map-water.json",
];

function usage() {
  return [
    "LISBOA real-world builder",
    "",
    "Usage: node scripts/build-lisbon-world.mjs [--help]",
    "",
    "Runs the full real Lisbon pipeline in order, using .cache/ for source",
    "downloads and public/lisbon for generated world data.",
    "",
    "  --help   Show this help",
    "",
    "Environment:",
    "  The OSM fetch honours --refresh only through tools/osm/cli.mjs;",
    "  cached Overpass responses are reused when present.",
  ].join("\n");
}

function formatDuration(milliseconds) {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function directoryBytes(path) {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const entry of readdirSync(path)) total += directoryBytes(join(path, entry));
  return total;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage());
    return;
  }
  const unknown = argv.find((argument) => argument !== "--help" && argument !== "-h");
  if (unknown !== undefined) {
    console.error(`error: unknown argument "${unknown}"\n\n${usage()}`);
    process.exitCode = 1;
    return;
  }

  const started = Date.now();
  console.log(`Building the real Lisbon world in ${ROOT}`);
  for (let index = 0; index < STEPS.length; index += 1) {
    const step = STEPS[index];
    console.log(`\n[${index + 1}/${STEPS.length}] ${step.title}`);
    step.prepare?.();
    const stepStarted = Date.now();
    const result = spawnSync(NODE, step.args, { cwd: ROOT, stdio: "inherit" });
    if (result.error || result.status !== 0) {
      const reason = result.error
        ? result.error.message
        : result.signal
          ? `signal ${result.signal}`
          : `exit code ${result.status}`;
      console.error(
        `\nBuild failed at step ${index + 1}/${STEPS.length} (${step.title}): ${reason}`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(`  done in ${formatDuration(Date.now() - stepStarted)}`);
  }

  const missing = REQUIRED_OUTPUTS.filter((path) => !existsSync(join(ROOT, path)));
  if (missing.length > 0) {
    console.error(`\nBuild finished but required outputs are missing:\n  ${missing.join("\n  ")}`);
    process.exitCode = 1;
    return;
  }

  const manifest = JSON.parse(readFileSync(join(ROOT, WORLD, "manifest.json"), "utf8"));
  const worldBytes = directoryBytes(join(ROOT, WORLD));
  const cacheBytes = directoryBytes(join(ROOT, ".cache"));
  console.log("\nLisbon world build complete");
  console.log(`  time      ${formatDuration(Date.now() - started)}`);
  console.log(`  chunks    ${manifest.chunks.length}`);
  console.log(`  world     ${WORLD} (${formatBytes(worldBytes)})`);
  console.log(`  cache     .cache (${formatBytes(cacheBytes)})`);
  console.log("  preview   npm run dev → http://localhost:5173/?world=lisbon");
  console.log("  smoke     npm run smoke -- --lisbon");
}

main();
