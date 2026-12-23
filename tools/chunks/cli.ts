import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { NormalizedWorldData } from "../../src/contracts";
import {
  buildWorld,
  parseBridgeDeckProfiles,
  worldBuildBytes,
  type BridgeDeckProfile,
} from "../../src/world/streaming";
import { createMultiTileFixture } from "./fixture";

export interface CliOptions {
  readonly input?: string;
  readonly fixture: boolean;
  readonly output: string;
  readonly lod1Samples: number | null | undefined;
  readonly bridgeProfile?: string;
  readonly bridgeClearance?: number;
  readonly json: boolean;
}

export interface CliResult {
  readonly outputDir: string;
  readonly chunks: number;
  readonly tiles: number;
  readonly bytes: number;
  readonly elapsedMs: number;
  readonly manifestPath: string;
  readonly roadGraphPath: string;
}

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let input: string | undefined;
  let output = "dist/world";
  let fixture = false;
  let lod1Samples: number | null | undefined;
  let bridgeProfile: string | undefined;
  let bridgeClearance: number | undefined;
  let json = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) continue;
    switch (argument) {
      case "--input": {
        const value = argv[++index];
        if (!value) throw new Error("--input needs a path");
        input = value;
        break;
      }
      case "--fixture":
        fixture = true;
        break;
      case "--output": {
        const value = argv[++index];
        if (!value) throw new Error("--output needs a directory");
        output = value;
        break;
      }
      case "--lod1-samples": {
        const value = Number(argv[++index]);
        if (!Number.isInteger(value) || value < 2)
          throw new Error("--lod1-samples needs an integer ≥ 2");
        lod1Samples = value;
        break;
      }
      case "--no-lod1":
        lod1Samples = null;
        break;
      case "--bridge-profile": {
        const value = argv[++index];
        if (!value) throw new Error("--bridge-profile needs a JSON path");
        bridgeProfile = value;
        break;
      }
      case "--bridge-clearance": {
        const value = Number(argv[++index]);
        if (!Number.isFinite(value) || value < 0)
          throw new Error("--bridge-clearance needs non-negative metres");
        bridgeClearance = value;
        break;
      }
      case "--json":
        json = true;
        break;
      case "--help":
      case "-h":
        throw new HelpRequested();
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (!input) fixture = true;
  if (input && fixture) throw new Error("Choose --input or --fixture, not both");
  return {
    input,
    fixture,
    output,
    lod1Samples,
    ...(bridgeProfile === undefined ? {} : { bridgeProfile }),
    ...(bridgeClearance === undefined ? {} : { bridgeClearance }),
    json,
  };
}

export class HelpRequested extends Error {
  constructor() {
    super(
      [
        "LISBOA chunk builder",
        "",
        "Usage: node tools/chunks/run.mjs [options]",
        "",
        "  --fixture                 Build the original multi-tile fixture (default)",
        "  --input <file.json>       Build from NormalizedWorldData JSON (W01 output)",
        "  --output <dir>            Output directory (default dist/world)",
        "  --lod1-samples <n>        Sample count per LOD1 edge (default 26)",
        "  --no-lod1                 Emit only LOD0",
        "  --bridge-profile <file>   Surveyed bridge deck Y profiles (JSON array)",
        "  --bridge-clearance <m>    Minimum clearance for estimated decks (default 6)",
        "  --json                    Print the summary as JSON",
        "  --help                    Show this help",
      ].join("\n"),
    );
  }
}

async function loadInput(options: CliOptions, cwd: string): Promise<NormalizedWorldData> {
  if (options.fixture) return createMultiTileFixture();
  const path = isAbsolute(options.input!) ? options.input! : resolve(cwd, options.input!);
  return JSON.parse(await readFile(path, "utf8")) as NormalizedWorldData;
}

async function loadBridgeProfiles(
  options: CliOptions,
  cwd: string,
): Promise<readonly BridgeDeckProfile[] | undefined> {
  if (!options.bridgeProfile) return undefined;
  const path = isAbsolute(options.bridgeProfile)
    ? options.bridgeProfile
    : resolve(cwd, options.bridgeProfile);
  return parseBridgeDeckProfiles(JSON.parse(await readFile(path, "utf8")));
}

export async function main(
  argv: readonly string[],
  io: { readonly cwd?: string; readonly log?: (line: string) => void } = {},
): Promise<CliResult> {
  const cwd = io.cwd ?? process.cwd();
  const log = io.log ?? ((line: string) => console.log(line));
  const options = parseCliArgs(argv);
  const outputDir = isAbsolute(options.output) ? options.output : resolve(cwd, options.output);
  const started = performance.now();

  const data = await loadInput(options, cwd);
  const bridgeProfiles = await loadBridgeProfiles(options, cwd);
  const build = buildWorld(data, {
    lod1Samples: options.lod1Samples,
    ...(bridgeProfiles === undefined ? {} : { bridgeProfiles }),
    ...(options.bridgeClearance === undefined ? {} : { bridgeClearance: options.bridgeClearance }),
  });
  const bytes = worldBuildBytes(build);

  await mkdir(outputDir, { recursive: true });
  // The manifest is fetched on every boot; compact JSON keeps it small.
  await writeFile(
    join(outputDir, build.manifestPath),
    `${JSON.stringify(build.result.manifest)}\n`,
  );
  await writeFile(join(outputDir, build.roadGraphPath), build.roadGraphText);
  for (const tile of build.tiles) {
    const path = join(outputDir, tile.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, tile.bytes);
  }

  const result: CliResult = {
    outputDir,
    chunks: build.result.manifest.chunks.length,
    tiles: build.tiles.length,
    bytes,
    elapsedMs: Math.round((performance.now() - started) * 100) / 100,
    manifestPath: join(outputDir, build.manifestPath),
    roadGraphPath: join(outputDir, build.roadGraphPath),
  };

  if (options.json) {
    log(JSON.stringify(result));
  } else {
    log(
      `Built ${result.chunks} chunks (${result.tiles} tiles), ${Math.round(result.bytes / 1024)} KiB in ${result.elapsedMs} ms`,
    );
    log(`Manifest: ${result.manifestPath}`);
    log(`Road graph: ${result.roadGraphPath}`);
  }
  return result;
}
