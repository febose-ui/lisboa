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
  if (process.env.LISBOA_NO_HMR)
    await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  await mkdir(output, { recursive: true });
  const shot = async (name) => page.screenshot({ path: join(output, name + ".jpg"), quality: 90 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /AudioContext.*not allowed to start/iu.test(message.text()))
      errors.push(message.text());
  });
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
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
  const pause = () => page.keyboard.press("Escape");
  await pause();
  await page.getByRole("button", { name: "Enable sound" }).click();
  await expectState("paused");
  await pause();
  await expectState("running");
  assert.equal(await getContextCount(), 1);
  await page.waitForFunction(() => {
    const analyser = window.__audioAnalyser;
    const samples = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);
    return samples.some((sample) => Math.abs(sample) > 0.001);
  });
  await pause();
  await radio.click();
  await waitStation("Rádio Vaga 98.6");
  stations.push(await program.textContent());
  const tune = page.getByRole("button", { name: "Next station" });
  await tune.click();
  await waitStation("Rádio Mirante 91.3");
  stations.push(await program.textContent());
  await pause();
  await expectState("running");
  await page.keyboard.press("KeyR");
  await waitStation("Linha Noite 104.2");
  stations.push(await program.textContent());
  await pause();
  await radio.click();
  await program.waitFor({ state: "hidden" });
  await radio.click();
  await waitStation("Linha Noite 104.2");

  for (const name of ["Costa Lenta 87.9", "Pátio 101.5"]) {
    await tune.click();
    await waitStation(name);
    stations.push(await program.textContent());
  }
  await shot("radio");
  await pause();
  await expectState("running");
  await pause();
  await expectState("paused");
  await page.getByRole("button", { name: "Mute sound" }).click();
  await program.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Enable sound" }).click();
  await expectState("paused");
  assert.equal(await getContextCount(), 1);
  const settings = page.locator('[data-action="settings"]:visible');
  await settings.click();
  await page.locator('[data-tab="mixer"]').click();
  const levels = {};
  for (const name of [
    "radioVolume",
    "engineVolume",
    "streetVolume",
    "ambienceVolume",
    "dispatchVolume",
  ]) {
    const range = page.locator('input[name="' + name + '"]');
    await range.focus();
    await range.press("Home");
    assert.equal(await range.inputValue(), "0");
    await range.press("End");
    await range.press("ArrowLeft");
    levels[name] = await range.inputValue();
    assert.equal(levels[name], "0.99");
  }
  await shot("mixer");
  await pause();
  await pause();
  await expectState("running");
  // Observe the actual live graph before triggering the pursuit. Drive
  // both roads with the same input so a disconnected surface feed fails.
  await page.evaluate(async () => {
    const resource = performance
      .getEntriesByType("resource")
      .find((r) => r.name.includes("/src/audio/engine-audio.ts"));
    const { EngineAudio } = await import(resource.name);
    const update = EngineAudio.prototype.update;
    window.roadSamples = [];
    EngineAudio.prototype.update = function (now, telemetry, slip, stone) {
      if (Math.abs(telemetry.speedMps) > 1) window.roadSamples.push(stone);
      return update.call(this, now, telemetry, slip, stone);
    };
  });
  const roads = {};
  for (const [name, x, z, h] of [
    ["augusta", -97, -320, 0.295],
    ["julho", -2657.9, 441.1, 1.9],
  ]) {
    await page.evaluate(([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true), [x, z, h]);
    await page.waitForTimeout(1700);
    await page.evaluate(() => {
      window.roadSamples.length = 0;
    });
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1400);
    await page.keyboard.up("KeyW");
    const values = await page.evaluate(() => window.roadSamples);
    roads[name] = {
      frames: values.length,
      contact: values.reduce((total, x) => total + x, 0) / values.length,
    };
  }
  console.log(roads);
  assert.ok(roads.augusta.frames > 10 && roads.julho.frames > 10);
  assert.ok(roads.augusta.contact > 0.75 && roads.julho.contact < 0.25);
  await page.evaluate(() => window.__lisboaQA.teleport(15, -200, 0.295, false));
  const caption = page.locator('.sound-caption[data-dispatch="true"]');
  await page.evaluate(() => window.__lisboaQA.crime(0.09));
  await caption.waitFor();
  assert.match(await caption.textContent(), /^Dispatch/);
  await shot("dispatch-en");
  await pause();
  await settings.click();
  await page.locator('[data-tab="general"]').click();
  await page.locator('select[name="language"]').selectOption("pt-PT");
  await pause();
  await pause();
  await page.evaluate(() => window.__lisboaQA.crime(1));
  await page.waitForFunction(() =>
    document.querySelector(".sound-caption")?.textContent?.startsWith("Central"),
  );
  await shot("dispatch-pt");
  await pause();
  await settings.click();
  await page.locator('[data-tab="accessibility"]').click();
  await page.locator('[name="captions"]').uncheck();
  await pause();
  await pause();
  await caption.waitFor({ state: "hidden" });
  const graph = await page.evaluate(async () => {
    const { StreetAudio } = await import("/src/audio/street-audio.ts");
    const { EngineAudio } = await import("/src/audio/engine-audio.ts");
    const { RADIO_STATIONS, RadioDeck } = await import("/src/audio/radio.ts");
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
    const tyre = async (slip, stone = 0, speedMps = 14) => {
      const audio = context();
      const engine = new EngineAudio(audio, audio.destination);
      engine.setActive(true);
      engine.update(0, { rpm: 3200, throttle: 0.1, load: 0.1, speedMps }, slip, stone);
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
    const { DispatchReceiver } = await import("/src/audio/dispatch.ts");
    const { createMixer, DEFAULT_MIX } = await import("/src/audio/mixer.ts");
    const buses = {};
    for (const name of ["dispatch", "engine", "street", "ambience"]) {
      const samples = [];
      for (const volume of [0, 1]) {
        const audio = context();
        const mixer = createMixer(audio, audio.destination, {
          ...DEFAULT_MIX,
          [name + "Volume"]: volume,
        });
        if (name === "dispatch") {
          const receiver = new DispatchReceiver(audio, mixer.dispatch);
          receiver.play("urgent");
        } else {
          const source = audio.createOscillator();
          source.connect(mixer[name]);
          source.start();
        }
        samples.push(rms(await waveform(audio)));
        mixer.dispose();
      }
      buses[name] = samples;
    }
    const cross = new OfflineAudioContext(2, 44100, 22050);
    const deck = new RadioDeck(cross, cross.destination, { volume: 1, fadeSeconds: 0.4 });
    for (const factory of RADIO_STATIONS) deck.register(factory);
    deck.play("costa");
    const tune = cross.suspend(0.65).then(async () => {
      deck.play("patio");
      await cross.resume();
    });
    const rendered = await waveform(cross);
    await tune;
    const crossfade = [0.5, 0.75, 1, 1.1].map((time) =>
      rms(rendered.slice(Math.round(22050 * time), Math.round(22050 * (time + 0.12)))),
    );
    deck.dispose();
    const walk = { speedMps: 2, grounded: true, surface: "calcada" };
    const rolling = await tyre(0);
    const skidding = await tyre(1);
    const stone = await tyre(0, 1);
    const half = await tyre(0, 0.5);
    const stopped = await tyre(0, 0, 0);
    const parkedStone = await tyre(0, 1, 0);
    const difference = (a, b) => rms(a.map((sample, index) => sample - b[index]));
    return {
      silent: await street({}),
      siren: await street({ siren: movement }),
      tram: await street({ tram: movement }),
      impact: await street({}, true),
      feet: await street({ walk }),
      airborne: await street({ walk: { ...walk, grounded: false } }),
      tyres: {
        rolling: rms(rolling),
        stone: difference(stone, rolling),
        half: difference(half, rolling),
        parked: difference(parkedStone, stopped),
        skidding: rms(skidding),
        difference: rms(skidding.map((sample, index) => sample - rolling[index])),
      },
      radio,
      buses,
      crossfade,
    };
  });
  assert.deepEqual(graph.silent, [0, 0]);
  assert.deepEqual(graph.airborne, [0, 0]);
  for (const stream of [graph.siren, graph.tram, graph.impact]) {
    assert.ok(stream[1] > 0.002 && stream[1] > stream[0] * 2);
  }
  assert.ok(graph.feet.every((level) => level > 0.001));
  assert.ok(graph.tyres.rolling > 0.01 && graph.tyres.skidding > 0.01);
  assert.ok(graph.tyres.parked < 1e-7, JSON.stringify(graph.tyres));
  assert.ok(
    graph.tyres.stone > 0.001 && graph.tyres.stone < graph.tyres.rolling * 0.5,
    JSON.stringify(graph.tyres),
  );
  assert.ok(Math.abs(graph.tyres.half / graph.tyres.stone - 0.5) < 0.01);
  assert.ok(graph.tyres.difference > 0.002, JSON.stringify(graph.tyres));
  assert.ok(graph.radio.every(({ rms }) => rms > 0.003));
  for (const pair of Object.values(graph.buses))
    assert.ok(pair[0] === 0 && pair[1] > 0.005, JSON.stringify(graph.buses));
  assert.ok(graph.crossfade.every((level) => level > 0.001));
  assert.deepEqual(errors, []);
  await mkdir(output, { recursive: true });
  await writeFile(
    join(output, "audio.json"),
    JSON.stringify({ stations, levels, roads, graph, errors }, null, 2) + "\n",
  );
  console.log("Audio verified", stations, graph);
} finally {
  await browser.close();
}
