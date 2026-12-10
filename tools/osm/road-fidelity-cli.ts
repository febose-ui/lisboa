import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { performance } from "node:perf_hooks";

import type { OverpassElement } from "./osm-types";
import {
  buildRoadFidelityIndex,
  formatRoadFidelityReport,
  type RoadFidelityIndex,
} from "./road-fidelity";

interface CliOptions {
  readonly inputs: readonly string[];
  readonly out?: string;
  readonly generatedAt?: string;
  readonly quiet: boolean;
}

interface LoadedInput {
  readonly elements: OverpassElement[];
  readonly layerKeys: string[];
  readonly timestamp?: string;
  readonly filesRead: number;
  readonly filesSkipped: number;
}

const USAGE = `Usage: node tools/osm/road-fidelity-cli.mjs [options]

Build the road-fidelity sidecar from cached Overpass responses.

Options:
  --input <path>        Response JSON file or directory; repeatable
  --osm-cache <dir>     Alias for --input <dir> (default: .cache/osm)
  --out <path>          Write the compact sidecar JSON here
  --generated-at <ISO>  Override the sidecar generation timestamp
  --quiet               Print only the summary line
  --help                Show this help
`;

function parseArgs(argv: readonly string[]): CliOptions {
  const inputs: string[] = [];
  let out: string | undefined;
  let generatedAt: string | undefined;
  let quiet = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      process.stdout.write(USAGE);
      process.exit(0);
    } else if (argument === "--quiet") {
      quiet = true;
    } else if (argument === "--input" || argument === "--osm-cache") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${argument} needs a path`);
      inputs.push(value);
      index += 1;
    } else if (argument === "--out") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--out needs a path");
      out = value;
      index += 1;
    } else if (argument === "--generated-at") {
      const value = argv[index + 1];
      if (value === undefined) throw new Error("--generated-at needs an ISO timestamp");
      generatedAt = value;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${argument}`);
    }
  }
  return {
    inputs: inputs.length > 0 ? inputs : [".cache/osm"],
    ...(out !== undefined ? { out } : {}),
    ...(generatedAt !== undefined ? { generatedAt } : {}),
    quiet,
  };
}

function isOverpassElement(value: unknown): value is OverpassElement {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.type === "node" || record.type === "way" || record.type === "relation") &&
    typeof record.id === "number" &&
    Number.isFinite(record.id)
  );
}

function parseResponseFile(
  file: string,
): { elements: OverpassElement[]; timestamp?: string } | null {
  const text = readFileSync(file, "utf8");
  if (!text.trimStart().startsWith("{")) return null;
  const parsed = JSON.parse(text) as {
    elements?: unknown;
    osm3s?: { timestamp_osm_base?: string };
  };
  if (!Array.isArray(parsed.elements)) return null;
  const elements = parsed.elements.filter(isOverpassElement);
  const timestamp = parsed.osm3s?.timestamp_osm_base;
  return { elements, ...(timestamp !== undefined ? { timestamp } : {}) };
}

function readMetaTimestamp(file: string): string | undefined {
  const metaFile = `${file.replace(/\.json$/u, "")}.meta.json`;
  if (!existsSync(metaFile)) return undefined;
  try {
    const meta = JSON.parse(readFileSync(metaFile, "utf8")) as { osmTimestamp?: string };
    return meta.osmTimestamp;
  } catch {
    return undefined;
  }
}

function listResponseFiles(path: string): string[] {
  if (!existsSync(path)) throw new Error(`input not found: ${path}`);
  const stats = statSync(path);
  if (!stats.isDirectory()) return [path];
  return readdirSync(path)
    .filter((name) => name.endsWith(".json") && !name.endsWith(".meta.json"))
    .sort()
    .map((name) => join(path, name));
}

function loadInputs(paths: readonly string[]): LoadedInput {
  const elements: OverpassElement[] = [];
  const layerKeys = new Set<string>();
  let timestamp: string | undefined;
  let filesRead = 0;
  let filesSkipped = 0;
  for (const path of paths) {
    for (const file of listResponseFiles(path)) {
      let response: { elements: OverpassElement[]; timestamp?: string } | null;
      try {
        response = parseResponseFile(file);
      } catch (error) {
        if (statSync(path).isFile()) throw error;
        filesSkipped += 1;
        continue;
      }
      if (response === null) {
        filesSkipped += 1;
        continue;
      }
      filesRead += 1;
      layerKeys.add(basename(file).replace(/\.json$/u, ""));
      elements.push(...response.elements);
      const fileTimestamp = response.timestamp ?? readMetaTimestamp(file);
      if (fileTimestamp !== undefined && (timestamp === undefined || fileTimestamp > timestamp)) {
        timestamp = fileTimestamp;
      }
    }
  }
  return {
    elements,
    layerKeys: [...layerKeys].sort(),
    ...(timestamp !== undefined ? { timestamp } : {}),
    filesRead,
    filesSkipped,
  };
}

function writeSidecar(path: string, index: RoadFidelityIndex): number {
  const body = `${JSON.stringify(index)}\n`;
  writeFileSync(path, body);
  return Buffer.byteLength(body);
}

function main(): void {
  const started = performance.now();
  const options = parseArgs(process.argv.slice(2));
  const loaded = loadInputs(options.inputs);
  const index = buildRoadFidelityIndex(loaded.elements, {
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    ...(loaded.timestamp !== undefined ? { osmTimestamp: loaded.timestamp } : {}),
    layerKeys: loaded.layerKeys,
  });
  const elapsed = performance.now() - started;

  if (options.quiet) {
    process.stdout.write(
      `${index.osm.elementCount} elements, ${index.signals.length} signals, ` +
        `${index.turnRestrictions.length} restrictions, ` +
        `${index.wayTags.length} lane/width ways, ${elapsed.toFixed(0)} ms\n`,
    );
  } else {
    process.stdout.write(`${formatRoadFidelityReport(index)}\n`);
    process.stdout.write(
      `\nInputs: ${loaded.filesRead} response files` +
        (loaded.filesSkipped > 0 ? `, ${loaded.filesSkipped} skipped` : "") +
        `; addressed in ${elapsed.toFixed(0)} ms\n`,
    );
  }

  if (options.out !== undefined) {
    const bytes = writeSidecar(options.out, index);
    process.stdout.write(`Wrote ${options.out} (${bytes.toLocaleString("en-GB")} bytes)\n`);
  }
}

main();
