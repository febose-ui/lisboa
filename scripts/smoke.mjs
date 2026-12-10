import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";

const origin = "http://127.0.0.1:4173";
const server = spawn(
  "npm",
  ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
  {
    detached: process.platform !== "win32",
    stdio: ["ignore", "inherit", "inherit"],
    shell: process.platform === "win32",
  },
);
const stopped = once(server, "exit");
let browser;

async function waitForServer() {
  for (let attempt = 0; attempt < 60 && server.exitCode === null; attempt++) {
    try {
      if ((await fetch(origin)).ok && server.exitCode === null) return;
    } catch {
      // Vite is starting.
    }
    await delay(250);
  }
  throw new Error("The Vite dev server did not start.");
}

try {
  await waitForServer();
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(origin);
  const game = page.locator("#game[data-state=ready]");
  await game.waitFor();
  await page.waitForFunction(() => Number(document.querySelector("#game")?.dataset.frame) >= 5);

  const start = await game.getAttribute("data-position");
  await page.keyboard.down("KeyW");
  await delay(250);
  await page.keyboard.up("KeyW");
  if ((await game.getAttribute("data-position")) === start)
    throw new Error("Walking did not move the player.");

  await page.keyboard.press("KeyE");
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "vehicle");
  const parked = await game.getAttribute("data-position");
  await page.keyboard.down("KeyW");
  await delay(500);
  await page.keyboard.up("KeyW");
  if ((await game.getAttribute("data-position")) === parked)
    throw new Error("Driving did not move the car.");
  await page.keyboard.press("KeyE");
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "on-foot");

  const firstFrame = Number(await game.getAttribute("data-frame"));
  await delay(30_000);
  const lastFrame = Number(await game.getAttribute("data-frame"));
  if (lastFrame - firstFrame < 30)
    throw new Error("The render loop stopped during the smoke test.");
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    `Smoke passed: walk, enter, drive, exit and ${lastFrame - firstFrame} frames over 30 s with zero console or page errors.`,
  );
} finally {
  try {
    await browser?.close();
  } finally {
    if (server.exitCode === null && server.pid !== undefined) {
      process.kill(process.platform === "win32" ? server.pid : -server.pid, "SIGTERM");
      await stopped;
    }
  }
}
