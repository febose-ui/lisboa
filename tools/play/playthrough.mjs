import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { localGame } from "./local-game.mjs";

const output = process.argv[2] ?? "test-results/playthrough";
const stages = [
  ["starter", "New game, tutorial and Dispatch at Dawn"],
  ["chase", "Pursuit, escape and repaint"],
  ["interiors", "Café, home and garage"],
  ["ferry", "Ferry to Cacilhas"],
  ["coastal-drive", "Baixa to Belém"],
  ["soak-lisbon", "Ten-minute city soak"],
];

async function probe(origin, id) {
  const dir = join(output, id);
  await mkdir(dir, { recursive: true });
  const args =
    id === "soak-lisbon"
      ? ["10", dir]
      : id === "coastal-drive"
        ? [dir, "--closed-road", "--benchmark"]
        : [dir];
  const child = spawn(process.execPath, [`tools/play/${id}.mjs`, ...args], {
    env: { ...process.env, LISBOA_NO_HMR: "1", LISBOA_ORIGIN: origin },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const collect = (chunk) => {
    log += chunk;
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const started = Date.now();
  const passed = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve(code === 0));
  });
  await writeFile(join(dir, "probe.log"), log);
  return { passed, seconds: Math.round((Date.now() - started) / 1000) };
}

await localGame(
  async (origin) => {
    const results = [];
    for (const [id, title] of stages) {
      console.log(`Running ${title}`);
      const status = await probe(origin, id);
      results.push({ id, title, ...status });
      await writeFile(join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
      if (!status.passed) process.exitCode = 1;
    }
    const lines = [
      "LISBOA · Browser playthrough",
      origin,
      "",
      ...results.map(
        ({ title, passed, seconds }) =>
          `${passed ? "PASS" : "FAIL"}   ${title.padEnd(42)} ${seconds}s`,
      ),
      "",
      `${results.filter((r) => r.passed).length} of ${stages.length} passed in ${results.reduce((n, r) => n + r.seconds, 0)} s.`,
      "Each probe uses a fresh browser and checks page and console errors.",
      "Ferry service advances after departure. The coastal drive uses a closed road.",
      `Details, screenshots and logs are in ${output}.`,
    ];
    await writeFile(join(output, "report.txt"), lines.join("\n") + "\n");
    console.log("\n" + lines.join("\n"));
  },
  { dev: true },
);
