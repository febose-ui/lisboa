import { register } from "node:module";

// Run with: node tools/osm/cli.mjs [command] [options]
register("./ts-loader.mjs", import.meta.url);
await import("./cli.ts");
