#!/usr/bin/env node
/**
 * Runs the TypeScript chunk builder without a separate build step.
 * Vite is already a pinned dependency, so its SSR module runner loads the CLI.
 */
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});

try {
  const module = await server.ssrLoadModule("/tools/chunks/cli.ts");
  await module.main(process.argv.slice(2));
} catch (error) {
  if (error && error.constructor && error.constructor.name === "HelpRequested") {
    console.log(error.message);
  } else {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
} finally {
  await server.close();
}
