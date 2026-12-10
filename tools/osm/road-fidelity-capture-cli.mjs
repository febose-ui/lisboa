import { register } from "node:module";

// Run with: node tools/osm/road-fidelity-capture-cli.mjs [options]
register("./ts-loader.mjs", import.meta.url);
await import("./road-fidelity-capture-cli.ts");
