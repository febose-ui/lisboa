import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/g10";
const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /AudioContext.*not allowed to start/iu.test(message.text()))
      errors.push(message.text());
  });
  await page.addInitScript(() => {
    window.__audioContexts = [];
    window.AudioContext = class extends window.AudioContext {
      constructor(...options) {
        super(...options);
        window.__audioContexts.push(this);
      }
      createAnalyser() {
        const analyser = super.createAnalyser();
        window.__audioAnalyser = analyser;
        return analyser;
      }
    };
  });
  await page.goto(`${origin}/?world=lisbon`);
  const game = page.locator("#game[data-state=ready]");
  await game.waitFor({ timeout: 60_000 });
  const getContextCount = () => page.evaluate(() => window.__audioContexts.length);
  assert.equal(await getContextCount(), 0);
  await page.locator("#game canvas").click({ position: { x: 650, y: 430 } });
  assert.equal(await getContextCount(), 0);

  const expectState = (state) =>
    page.waitForFunction((state) => document.querySelector("#game").dataset.audio === state, state);
  const radio = page.locator("#radio-toggle");
  const program = page.locator("#radio-program");
  const waitStation = (name) =>
    page.waitForFunction((name) => {
      const output = document.querySelector("#radio-program");
      return !output.hidden && output.textContent.startsWith(name + " · ");
    }, name);
  const stations = [];
  await page.getByRole("button", { name: "Enable sound" }).click();
  await expectState("running");
  assert.equal(await getContextCount(), 1);
  await page.waitForFunction(() => {
    const analyser = window.__audioAnalyser;
    const samples = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);
    return samples.some((sample) => Math.abs(sample) > 0.001);
  });
  await radio.click();
  await waitStation("Rádio Vaga 98.6");
  stations.push(await program.textContent());
  const tune = page.getByRole("button", { name: "Next station" });
  await tune.click();
  await waitStation("Rádio Mirante 91.3");
  stations.push(await program.textContent());
  await page.keyboard.press("KeyR");
  await waitStation("Linha Noite 104.2");
  stations.push(await program.textContent());
  await radio.click();
  await program.waitFor({ state: "hidden" });
  await radio.click();
  await waitStation("Linha Noite 104.2");

  await page.keyboard.press("Escape");
  await expectState("paused");
  await page.keyboard.press("Escape");
  await expectState("running");
  await page.getByRole("button", { name: "Mute sound" }).click();
  await expectState("paused");
  await program.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Enable sound" }).click();
  await expectState("running");
  assert.equal(await getContextCount(), 1);

  const graph = await page.evaluate(async () => {
    const { StreetAudio } = await import("/src/audio/street-audio.ts");
    const { EngineAudio } = await import("/src/audio/engine-audio.ts");
    const { RADIO_STATIONS } = await import("/src/audio/radio.ts");
    const context = () => new OfflineAudioContext(2, 22050, 22050);
    const waveform = async (audio, channel = 0) =>
      (await audio.startRendering()).getChannelData(channel);
    const rms = (channel) =>
      Math.sqrt(channel.reduce((sum, sample) => sum + sample ** 2, 0) / channel.length);
    const movement = { position: { x: 12, y: 0, z: -2 }, speedMps: 8 };
    const street = async (state, impact = false) => {
      const audio = context();
      const scene = new StreetAudio(audio, audio.destination);
      scene.update(1 / 60, 0, state);
      if (impact) scene.impact(movement.position, 0.4);
      const result = await audio.startRendering();
      return [...Array(2)].map((_, index) => rms(result.getChannelData(index)));
    };
    const tyre = async (slip) => {
      const audio = context();
      const engine = new EngineAudio(audio, audio.destination);
      engine.setActive(true);
      engine.update(0, { rpm: 3200, throttle: 0.1, load: 0.1, speedMps: 14 }, slip);
      return waveform(audio);
    };
    const radio = [];
    for (const factory of RADIO_STATIONS) {
      const audio = context();
      const station = factory.create();
      station.start(audio, audio.destination, 0);
      radio.push({ id: station.id, rms: rms(await waveform(audio)) });
      station.dispose();
    }
    const walk = { speedMps: 2, grounded: true, surface: "calcada" };
    const rolling = await tyre(0);
    const skidding = await tyre(1);
    return {
      silent: await street({}),
      siren: await street({ siren: movement }),
      tram: await street({ tram: movement }),
      impact: await street({}, true),
      feet: await street({ walk }),
      airborne: await street({ walk: { ...walk, grounded: false } }),
      tyres: {
        rolling: rms(rolling),
        skidding: rms(skidding),
        difference: rms(skidding.map((sample, index) => sample - rolling[index])),
      },
      radio,
    };
  });
  assert.deepEqual(graph.silent, [0, 0]);
  assert.deepEqual(graph.airborne, [0, 0]);
  for (const stream of [graph.siren, graph.tram, graph.impact]) {
    assert.ok(stream[1] > 0.002 && stream[1] > stream[0] * 2);
  }
  assert.ok(graph.feet.every((level) => level > 0.001));
  assert.ok(graph.tyres.rolling > 0.01 && graph.tyres.skidding > 0.01);
  assert.ok(graph.tyres.difference > 0.002, JSON.stringify(graph.tyres));
  assert.ok(graph.radio.every(({ rms }) => rms > 0.003));
  assert.deepEqual(errors, []);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "audio.json"), JSON.stringify({ stations, graph, errors }, null, 2));
  console.log("Audio verified", stations, graph);
} finally {
  await browser.close();
}
