/**
 * Offline audio verification for LISBOA.
 *
 * Renders every procedural sound through the game's own master chain in
 * headless Chromium and measures RMS, peak, clipped samples and gating. Nothing
 * here listens to the result: the numbers catch silence, clipping and level
 * mistakes, not whether a sound is pleasant.
 *
 * Usage: node scripts/verify-audio.mjs [output.json] [--report]
 * `--report` prints the numbers without failing on a missed limit.
 */
import { writeFileSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const reportOnly = process.argv.includes("--report");
const outputPath = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const server = await createServer({
  cacheDir: ".cache/vite-verify-audio",
  server: {
    host: "127.0.0.1",
    port: Number(process.env.LISBOA_PORT ?? 5291),
    strictPort: true,
    open: false,
    hmr: false,
  },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/verify-audio.html", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html><body></body></html>",
    }),
  );
  await page.goto(`${origin}/verify-audio.html`);
  const results = await page.evaluate(async () => {
    const optional = (path) => import(path).catch(() => ({}));
    const { RADIO_STATIONS, RadioDeck } = await import("/src/audio/radio.ts");
    const { Ambience } = await import("/src/audio/ambience.ts");
    const { AmbiencePlanner } = await import("/src/audio/ambience-plan.ts");
    const { EngineAudio } = await import("/src/audio/engine-audio.ts");
    const { StreetAudio } = await import("/src/audio/street-audio.ts");
    const { createMasterChain } = await optional("/src/audio/mixer.ts");
    const { playCue, playFootstep, RideHum, AUDIO_CUES } = await optional("/src/audio/cues.ts");

    const db = (value) => (value <= 1e-7 ? -120 : +(20 * Math.log10(value)).toFixed(2));

    function analyze(buffer, from = 0, to = buffer.duration) {
      const start = Math.max(0, Math.floor(from * buffer.sampleRate));
      const end = Math.min(buffer.length, Math.floor(to * buffer.sampleRate));
      let peak = 0,
        sum = 0,
        clipped = 0,
        count = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = start; i < end; i++) {
          const abs = Math.abs(data[i]);
          if (abs > peak) peak = abs;
          if (abs >= 0.99) clipped++;
          sum += abs * abs;
          count++;
        }
      }
      return { rmsDb: db(Math.sqrt(sum / Math.max(1, count))), peakDb: db(peak), clipped };
    }

    /** Loudest 50 ms block, which is what a short cue is judged by. */
    function activeDb(buffer, from = 0, to = buffer.duration) {
      let best = -120;
      for (let t = from; t < to; t += 0.05)
        best = Math.max(best, analyze(buffer, t, t + 0.05).rmsDb);
      return best;
    }

    function chain(context, volume) {
      if (createMasterChain) return createMasterChain(context, volume).input;
      // The chain before the limiter was added, for a baseline run.
      const master = context.createGain();
      master.gain.value = volume;
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 20;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.24;
      master.connect(compressor).connect(context.destination);
      return master;
    }

    async function render(seconds, build, volume = 0.68, sampleRate = 44100) {
      const context = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
      await build(context, chain(context, volume));
      return context.startRendering();
    }

    // ------------------------------------------------------------- radio ---
    const radio = [];
    for (const factory of RADIO_STATIONS) {
      const seconds = 160;
      const segments = [];
      let station;
      const buffer = await render(
        seconds,
        (context, master) => {
          station = factory.create();
          station.onProgram((segment) => segments.push(segment));
          station.start(context, master, 0);
          for (let t = 0.1; t <= seconds + 1.2; t += 0.1) station.update(t);
        },
        0.68,
        22050,
      );
      const kinds = {};
      for (const kind of ["song", "ad", "dj"]) {
        const levels = segments
          .filter((segment) => segment.kind === kind && segment.endsAt <= seconds)
          .map(({ startsAt, endsAt }) => analyze(buffer, startsAt, endsAt).rmsDb);
        kinds[kind] = levels.length
          ? +(levels.reduce((total, level) => total + level, 0) / levels.length).toFixed(2)
          : null;
      }
      let longestGapSeconds = 0,
        gap = 0;
      for (let t = 0; t < seconds; t += 0.05) {
        gap = analyze(buffer, t, t + 0.05).rmsDb < -50 ? gap + 0.05 : 0;
        longestGapSeconds = Math.max(longestGapSeconds, gap);
      }
      radio.push({
        id: factory.id,
        ...analyze(buffer),
        kinds,
        longestGapSeconds: +longestGapSeconds.toFixed(2),
      });
      station.dispose();
    }

    // The outgoing station must be gone, and the incoming one up, after the fade.
    const retune = await (async () => {
      const seconds = 7;
      const context = new OfflineAudioContext(2, 22050 * seconds, 22050);
      const deck = new RadioDeck(context, chain(context, 0.68), { volume: 1, fadeSeconds: 0.8 });
      for (const factory of RADIO_STATIONS) deck.register(factory);
      const outgoing = { gain: null };
      deck.play(RADIO_STATIONS[0].id);
      outgoing.gain = deck.slots[0].gain.gain;
      for (let t = 0.5; t < seconds; t += 0.5)
        void context.suspend(t).then(() => {
          if (t === 3) deck.play(RADIO_STATIONS[2].id);
          if (t === 5) outgoing.after = outgoing.gain.value;
          deck.update(t);
          void context.resume();
        });
      const buffer = await context.startRendering();
      let quietest = 0;
      for (let t = 2.5; t < 4.5; t += 0.1)
        quietest = Math.min(quietest, analyze(buffer, t, t + 0.1).rmsDb);
      const result = {
        beforeDb: analyze(buffer, 2, 3).rmsDb,
        duringDb: analyze(buffer, 3, 3.8).rmsDb,
        afterDb: analyze(buffer, 4, 6).rmsDb,
        quietestDb: quietest,
        outgoingGainAfter: +(outgoing.after ?? 0).toFixed(4),
      };
      deck.dispose();
      return result;
    })();

    // ---------------------------------------------------------- ambience ---
    const clear = { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 };
    const rain = { kind: "rain", cloudCover: 0.93, precipitation: 0.78, fog: 0.3 };
    // Positions taken from the city: Baixa, the river front, an Alfama lane away
    // from the fixed guitar windows, and Belém far from the world origin.
    const baixa = { listener: { x: -90, y: 4, z: -310 }, district: "baixa", shore: null };
    const alfama = { listener: { x: 640, y: 30, z: -250 }, district: "alfama", shore: null };
    const belem = {
      listener: { x: -6790, y: 4, z: 1624 },
      district: "belem",
      shore: { x: -6760, y: 1, z: 1650 },
    };
    const scenarios = {
      baixaNoon: { ...baixa, timeOfDay: 12, weather: clear },
      baixaNight: { ...baixa, timeOfDay: 23, weather: clear },
      baixaRain: { ...baixa, timeOfDay: 12, weather: rain },
      baixaRainInCar: { ...baixa, timeOfDay: 12, weather: rain, inVehicle: true, speedMps: 10 },
      baixaNoonInCar: { ...baixa, timeOfDay: 12, weather: clear, inVehicle: true, speedMps: 10 },
      alfamaNoon: { ...alfama, timeOfDay: 12, weather: clear },
      alfamaNight: { ...alfama, timeOfDay: 23, weather: clear },
      belemNoon: { ...belem, timeOfDay: 12, weather: clear },
    };
    const ambience = {};
    const fadoNotes = {};
    const listen = (context, position) => {
      const { listener } = context;
      listener.positionX.value = position.x;
      listener.positionY.value = position.y;
      listener.positionZ.value = position.z;
    };
    for (const [id, scenario] of Object.entries(scenarios)) {
      const frame = { inVehicle: false, speedMps: 0, heading: 0, ...scenario };
      const buffer = await render(
        10,
        (context, master) => {
          listen(context, frame.listener);
          const instance = new Ambience(context, master, { seed: "verify" });
          for (let t = 0; t < 10; t += 0.5) instance.update(t, frame, 1);
        },
        0.68,
        22050,
      );
      ambience[id] = analyze(buffer, 2, 10);
      fadoNotes[id] = new AmbiencePlanner("verify")
        .cues(0, 20, frame)
        .filter((cue) => cue.kind === "fado-note").length;
    }

    // One-shot street voices are judged against the bed they have to cut through.
    const planned = {};
    for (const [kind, cue] of Object.entries({
      gull: { duration: 0.35, gain: 0.7, distance: 80 },
      horn: { duration: 0.4, gain: 0.5, distance: 50, variant: "car" },
      ferryHorn: { kind: "horn", duration: 2.2, gain: 0.5, distance: 200, variant: "ferry" },
      crowd: { kind: "crowd-voice", duration: 0.4, gain: 0.3, distance: 30 },
      fado: {
        kind: "fado-note",
        duration: 1.2,
        gain: 0.35,
        distance: 25,
        midi: 65,
        variant: "melody",
      },
    })) {
      const buffer = await render(3, (context, master) => {
        const instance = new Ambience(context, master, { seed: "verify" });
        instance.scheduleCue({ kind, pan: 0, at: 0.1, ...cue }, 0);
      });
      planned[kind] = { ...analyze(buffer), activeDb: activeDb(buffer) };
    }

    // ------------------------------------------------------------ street ---
    const at = { x: 0, y: 0, z: -8 };
    const street = {};
    const streetFrames = {
      silent: {},
      siren: { siren: { position: at, speedMps: 12 } },
      tram: { tram: { position: at, speedMps: 8 } },
      walk: { walk: { speedMps: 1.6, grounded: true, surface: "calcada" } },
      run: { walk: { speedMps: 4.6, grounded: true, surface: "calcada" } },
    };
    for (const [id, frame] of Object.entries(streetFrames)) {
      const buffer = await render(3, (context, master) => {
        const instance = new StreetAudio(context, master);
        for (let t = 0; t < 3; t += 1 / 60) instance.update(1 / 60, t, frame);
      });
      street[id] = { ...analyze(buffer, 0.5, 3), activeDb: activeDb(buffer, 0.5) };
    }
    const sides = {};
    for (const [id, x] of [
      ["left", -20],
      ["right", 20],
    ]) {
      const buffer = await render(2, (context, master) => {
        const instance = new StreetAudio(context, master);
        const siren = { position: { x, y: 0, z: 0 }, speedMps: 10 };
        for (let t = 0; t < 2; t += 0.05) instance.update(0.05, t, { siren });
      });
      const level = (channel) => {
        const data = buffer.getChannelData(channel).slice(44100);
        return db(Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length));
      };
      sides[id] = { left: level(0), right: level(1) };
    }
    const impactLight = await render(2, (context, master) =>
      new StreetAudio(context, master).impact(at, 0.15),
    );
    const impactHard = await render(2, (context, master) =>
      new StreetAudio(context, master).impact(at, 1),
    );
    street.impactLight = { ...analyze(impactLight), activeDb: activeDb(impactLight) };
    street.impactHard = { ...analyze(impactHard), activeDb: activeDb(impactHard) };
    for (const [id, play] of [
      ["honk", (instance) => instance.honk(0.05)],
      ["bell", (instance) => instance.bell(0.05)],
    ]) {
      const buffer = await render(2, (context, master) =>
        play(new Ambience(context, master, { seed: "verify" })),
      );
      street[id] = { ...analyze(buffer), activeDb: activeDb(buffer) };
    }

    // ------------------------------------------------------------ engine ---
    const engine = {};
    for (const [id, rpm, load, speedMps, slip, stone, active] of [
      ["idle", 820, 0, 0, 0, 0, true],
      ["cruise", 2500, 0.25, 15, 0, 0, true],
      ["cruiseOnSetts", 2500, 0.25, 15, 0, 1, true],
      ["fullLoad", 5200, 1, 30, 0, 0, true],
      ["skid", 3000, 0.2, 18, 1, 0, true],
      ["inactive", 820, 0, 0, 0, 0, false],
    ]) {
      const buffer = await render(3, (context, master) => {
        const instance = new EngineAudio(context, master, { seed: "verify" });
        instance.setActive(active);
        const telemetry = { rpm, load, speedMps, speedKph: speedMps * 3.6, gear: 2 };
        instance.update(0, telemetry, slip, stone);
      });
      engine[id] = analyze(buffer, 1.5, 3);
    }

    // -------------------------------------------------------------- cues ---
    const cues = {};
    const footsteps = {};
    const rideHum = {};
    if (AUDIO_CUES) {
      for (const name of AUDIO_CUES) {
        const buffer = await render(2.8, (context, master) =>
          playCue(context, master, name, { at: 0 }),
        );
        cues[name] = { ...analyze(buffer), activeDb: activeDb(buffer) };
      }
      for (const surface of ["calcada", "asphalt", "grass", "interior"])
        for (const run of [false, true]) {
          const buffer = await render(0.8, (context, master) =>
            playFootstep(context, master, surface, { at: 0, run, seed: 7 }),
          );
          footsteps[surface + (run ? "Run" : "Walk")] = {
            ...analyze(buffer),
            activeDb: activeDb(buffer),
          };
        }
      for (const kind of ["lift", "funicular", "tram", "ferry", null]) {
        const buffer = await render(3, (context, master) => {
          const hum = new RideHum(context, master);
          hum.set("lift", kind ? 1 : 0);
          hum.set(kind, 1);
        });
        rideHum[kind ?? "off"] = analyze(buffer, 2, 3);
      }
    }

    // Everything loud at once at full master volume.
    const stress = await render(
      4,
      (context, master) => {
        const engineAudio = new EngineAudio(context, master, { seed: "stress" });
        engineAudio.setActive(true);
        engineAudio.update(0, { rpm: 5200, load: 1, speedMps: 30 }, 1, 1);
        const scene = new StreetAudio(context, master);
        const near = { position: { x: 2, y: 0, z: -2 }, speedMps: 20 };
        for (let t = 0; t < 4; t += 0.05) scene.update(0.05, t, { siren: near, tram: near });
        for (let i = 0; i < 3; i++) scene.impact({ x: 0, y: 0, z: -1 }, 1);
        const bed = new Ambience(context, master, { seed: "stress" });
        bed.honk(0.1);
        for (let t = 0; t < 4; t += 0.5)
          bed.update(t, {
            ...baixa,
            listener: at,
            timeOfDay: 18.5,
            weather: rain,
            inVehicle: false,
            speedMps: 30,
          });
        const station = RADIO_STATIONS[2].create();
        station.start(context, master, 0);
        for (let t = 0.1; t < 4; t += 0.1) station.update(t);
      },
      1,
    );
    return {
      stress: analyze(stress),
      radio,
      retune,
      ambience,
      fadoNotes,
      planned,
      street,
      sirenSides: sides,
      engine,
      cues,
      footsteps,
      rideHum,
    };
  });

  const failures = [...errors.map((error) => `console: ${error}`)];
  const need = (condition, message) => {
    if (!condition) failures.push(message);
  };
  const { ambience, radio, street, engine, planned } = results;
  need(results.stress.clipped === 0, `stress mix clips ${results.stress.clipped} samples`);
  need(results.stress.peakDb < -0.5, `stress mix peaks at ${results.stress.peakDb} dBFS`);
  const levels = radio.map(({ rmsDb }) => rmsDb);
  need(Math.max(...levels) - Math.min(...levels) < 3, `stations differ in level: ${levels}`);
  for (const { id, clipped, kinds, longestGapSeconds } of radio) {
    need(clipped === 0, `${id} clips`);
    need(longestGapSeconds < 1, `${id} is silent for ${longestGapSeconds} s`);
    const known = Object.values(kinds).filter((level) => level !== null);
    need(Math.max(...known) - Math.min(...known) < 7, `${id} segments: ${JSON.stringify(kinds)}`);
  }
  need(results.retune.outgoingGainAfter < 0.001, "the outgoing station outlives its fade");
  need(results.retune.quietestDb > -45, "retuning leaves a hole");
  need(ambience.baixaRain.rmsDb - ambience.baixaNoon.rmsDb < 8, "rain buries the city bed");
  need(ambience.baixaRainInCar.rmsDb < ambience.baixaRain.rmsDb - 3, "rain is not ducked in cars");
  need(
    Math.abs(ambience.belemNoon.rmsDb - ambience.baixaNoon.rmsDb) < 10,
    "the bed fades in Belém",
  );
  need(results.fadoNotes.alfamaNight > 8, "no night fado in Alfama");
  need(results.fadoNotes.baixaNight === 0, "night fado outside Alfama");
  need(results.fadoNotes.alfamaNoon === 0, "fado at noon");
  for (const [kind, { activeDb }] of Object.entries(planned))
    need(activeDb > ambience.baixaNoon.rmsDb - 8, `${kind} is inaudible at ${activeDb} dBFS`);
  need(street.silent.rmsDb === -120, "street voices are not silent when nothing is near");
  need(engine.inactive.rmsDb < -80, "the engine sounds with nobody driving");
  need(engine.idle.rmsDb < engine.fullLoad.rmsDb - 6, "idle is as loud as full load");
  const { left, right } = results.sirenSides;
  need(left.left > left.right + 6 && right.right > right.left + 6, "the siren is not panned");
  for (const [name, cue] of Object.entries(results.cues)) {
    need(cue.clipped === 0 && cue.peakDb < -1, `${name} peaks at ${cue.peakDb} dBFS`);
    need(cue.activeDb > -48, `${name} is inaudible at ${cue.activeDb} dBFS`);
  }
  for (const [name, step] of Object.entries(results.footsteps))
    need(step.activeDb > -48 && step.peakDb < -6, `${name} footstep: ${JSON.stringify(step)}`);
  if (results.rideHum.off) need(results.rideHum.off.rmsDb < -70, "the ride hum does not fade out");

  const text = JSON.stringify({ failures, ...results }, null, 1);
  if (outputPath) writeFileSync(outputPath, `${text}\n`);
  console.log(text);
  if (failures.length && !reportOnly) process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
