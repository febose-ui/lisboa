// Convenience wrapper: build a no-fail comparison sheet for two capture directories.
import { spawn } from "node:child_process";
const [before, after, out] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!before || !after || !out) {
  console.error("Usage: node tools/visual/sheet.mjs <before> <after> <out>");
  process.exit(2);
}
const child = spawn(
  process.execPath,
  ["tools/visual/compare.mjs", before, after, out, "--no-fail"],
  { stdio: "inherit" },
);
child.once("exit", (code) => process.exit(code ?? 1));
