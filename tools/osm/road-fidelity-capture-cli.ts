import { resolve } from "node:path";

import {
  CAPTURE_USAGE,
  buildCaptureQuery,
  capturePaths,
  captureRoadControls,
  formatCaptureResult,
  formatCaptureSummary,
  parseCaptureArgs,
} from "./road-fidelity-capture";

async function main(): Promise<void> {
  let options;
  try {
    options = parseCaptureArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`error: ${(error as Error).message}\n\n${CAPTURE_USAGE}`);
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    process.stdout.write(CAPTURE_USAGE);
    return;
  }

  const paths = capturePaths(options.cacheDir);
  if (options.dryRun) {
    process.stdout.write("Road-fidelity capture dry run: no network, no writes\n");
    process.stdout.write(
      `Endpoints: ${options.endpoints.map((endpoint) => `${endpoint.id} ${endpoint.url}`).join("\n           ")}\n`,
    );
    process.stdout.write(`Data: ${resolve(paths.dataPath)}\n`);
    process.stdout.write(`Meta: ${resolve(paths.metaPath)}\n`);
    process.stdout.write(`Import: ${options.importPath ?? "(none)"}\n`);
    process.stdout.write(`Offline: ${options.offline}; refresh: ${options.refresh}\n`);
    process.stdout.write(
      `Max age: ${options.maxAgeHours !== undefined ? `${options.maxAgeHours} h` : "(no limit)"}\n`,
    );
    process.stdout.write(`Query:\n${buildCaptureQuery()}\n`);
    return;
  }

  try {
    const progress = options.json ? process.stderr : process.stdout;
    const result = await captureRoadControls({
      cacheDir: options.cacheDir,
      refresh: options.refresh,
      offline: options.offline,
      ...(options.maxAgeHours !== undefined ? { maxAgeHours: options.maxAgeHours } : {}),
      endpoints: options.endpoints,
      ...(options.importPath !== undefined ? { importPath: options.importPath } : {}),
      log: options.quiet ? () => undefined : (message) => progress.write(`${message}\n`),
    });
    if (options.json) {
      process.stdout.write(`${JSON.stringify(result.record, null, 2)}\n`);
    } else if (options.quiet) {
      process.stdout.write(`${formatCaptureSummary(result)}\n`);
    } else {
      process.stdout.write(`${formatCaptureResult(result)}\n`);
    }
  } catch (error) {
    process.stderr.write(`error: ${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}

await main();
