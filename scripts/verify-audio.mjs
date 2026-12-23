/**
 * Offline audio verification for Lisboa.
 *
 * Renders every procedural sound through the game's master gain and
 * compressor in headless Chromium and prints measured RMS, peak, clipping,
 * spectral bands and gating checks as JSON. No ear audition is involved.
 *
 * Usage: node scripts/verify-audio.mjs [output.json]
 */
import { writeFileSync } from "node:fs";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const outputPath = process.argv[2];
const server = await createServer({
  cacheDir: ".cache/vite-verify-audio",
  server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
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
    const { RADIO_STATION_FACTORIES, RadioDeck } = await import("/src/audio/radio.ts");
    const { Ambience } = await import("/src/audio/ambience.ts");
    const { AmbiencePlanner, ambienceLayerMixes, layerMix } =
      await import("/src/audio/ambience-plan.ts");
    const { Siren } = await import("/src/audio/siren.ts");
    const { playCue, playFootstep, RideHum } = await import("/src/audio/cues.ts");
    const { playGunshot } = await import("/src/audio/gunshot.ts");
    const { EngineAudio } = await import("/src/audio/engine-audio.ts");

    const db = (value) => (value <= 1e-7 ? -120 : +(20 * Math.log10(value)).toFixed(2));
    const round = (value, digits = 4) => +value.toFixed(digits);

    function analyze(buffer, from = 0, to = buffer.duration) {
      const sr = buffer.sampleRate;
      const start = Math.max(0, Math.floor(from * sr));
      const end = Math.min(buffer.length, Math.floor(to * sr));
      let peak = 0;
      let sum = 0;
      let clipped = 0;
      let count = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        const data = buffer.getChannelData(channel);
        for (let i = start; i < end; i += 1) {
          const sample = data[i];
          const abs = Math.abs(sample);
          if (abs > peak) peak = abs;
          if (abs >= 0.99) clipped += 1;
          sum += sample * sample;
          count += 1;
        }
      }
      const rms = Math.sqrt(sum / Math.max(1, count));
      return {
        peak: round(peak),
        peakDb: db(peak),
        rms: round(rms),
        rmsDb: db(rms),
        clipped,
      };
    }

    function rmsBlocks(buffer, blockSeconds) {
      const sr = buffer.sampleRate;
      const block = Math.max(1, Math.round(blockSeconds * sr));
      const blocks = [];
      const channels = [];
      for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
        channels.push(buffer.getChannelData(channel));
      }
      for (let start = 0; start < buffer.length; start += block) {
        const end = Math.min(buffer.length, start + block);
        let sum = 0;
        for (const data of channels) {
          for (let i = start; i < end; i += 1) sum += data[i] * data[i];
        }
        blocks.push(Math.sqrt(sum / Math.max(1, (end - start) * channels.length)));
      }
      return blocks;
    }

    function fft(re, im) {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i += 1) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
          [re[i], re[j]] = [re[j], re[i]];
          [im[i], im[j]] = [im[j], im[i]];
        }
      }
      for (let len = 2; len <= n; len <<= 1) {
        const angle = (-2 * Math.PI) / len;
        const wRe = Math.cos(angle);
        const wIm = Math.sin(angle);
        for (let i = 0; i < n; i += len) {
          let curRe = 1;
          let curIm = 0;
          for (let j = 0; j < len / 2; j += 1) {
            const uRe = re[i + j];
            const uIm = im[i + j];
            const vRe = re[i + j + len / 2] * curRe - im[i + j + len / 2] * curIm;
            const vIm = re[i + j + len / 2] * curIm + im[i + j + len / 2] * curRe;
            re[i + j] = uRe + vRe;
            im[i + j] = uIm + vIm;
            re[i + j + len / 2] = uRe - vRe;
            im[i + j + len / 2] = uIm - vIm;
            const nextRe = curRe * wRe - curIm * wIm;
            curIm = curRe * wIm + curIm * wRe;
            curRe = nextRe;
          }
        }
      }
    }

    function spectrum(buffer, seconds = 0.5, at = 0.15) {
      const sr = buffer.sampleRate;
      const size = 2048;
      const data = buffer.getChannelData(0);
      const start = Math.min(buffer.length - size, Math.max(0, Math.floor(at * sr)));
      const re = new Float64Array(size);
      const im = new Float64Array(size);
      for (let i = 0; i < size; i += 1) {
        const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
        re[i] = (data[start + i] ?? 0) * window;
      }
      fft(re, im);
      let total = 0;
      let weighted = 0;
      const bands = { low: 0, mid: 0, high: 0, air: 0 };
      for (let bin = 1; bin < size / 2; bin += 1) {
        const power = re[bin] * re[bin] + im[bin] * im[bin];
        const hz = (bin * sr) / size;
        total += power;
        weighted += power * hz;
        if (hz < 300) bands.low += power;
        else if (hz < 1200) bands.mid += power;
        else if (hz < 4000) bands.high += power;
        else bands.air += power;
      }
      const ratio = (part) => (total > 0 ? round(part / total, 3) : 0);
      return {
        centroidHz: total > 0 ? Math.round(weighted / total) : 0,
        low: ratio(bands.low),
        mid: ratio(bands.mid),
        high: ratio(bands.high),
        air: ratio(bands.air),
        seconds,
      };
    }

    function masterChain(context, masterGain = 0.68) {
      const master = context.createGain();
      master.gain.value = masterGain;
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 20;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.24;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -4;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.08;
      master.connect(compressor).connect(limiter).connect(context.destination);
      return master;
    }

    async function render(seconds, sampleRate, build, channels = 1) {
      const context = new OfflineAudioContext(
        channels,
        Math.ceil(seconds * sampleRate),
        sampleRate,
      );
      const master = masterChain(context);
      await build(context, master);
      const buffer = await context.startRendering();
      return buffer;
    }

    // ---------------------------------------------------------- radio ---
    const radio = [];
    for (const factory of RADIO_STATION_FACTORIES) {
      const sampleRate = 22050;
      const seconds = 160;
      let segments = [];
      let station;
      const buffer = await render(
        seconds,
        sampleRate,
        (context, master) => {
          const gain = context.createGain();
          gain.gain.value = 1;
          gain.connect(master);
          station = factory.create();
          station.onProgram((segment) => segments.push(segment));
          station.start(context, gain, 0);
          for (let t = 0.1; t <= seconds + 1.2; t += 0.1) station.update(t);
        },
        2,
      );
      const overall = analyze(buffer);
      const perKind = {};
      for (const kind of ["song", "ad", "dj"]) {
        const matching = segments.filter((segment) => segment.kind === kind);
        let sum = 0;
        let count = 0;
        let peak = 0;
        let windows = 0;
        let silentWindows = 0;
        for (const segment of matching) {
          const from = Math.max(0, segment.startsAt);
          const to = Math.min(seconds, segment.endsAt);
          if (to <= from) continue;
          for (let t = from; t < to; t += 0.25) {
            const stats = analyze(buffer, t, Math.min(to, t + 0.25));
            sum += stats.rms * stats.rms;
            peak = Math.max(peak, stats.peak);
            windows += 1;
            if (stats.rmsDb < -55) silentWindows += 1;
            count += 1;
          }
        }
        perKind[kind] = {
          segments: matching.length,
          rmsDb: db(Math.sqrt(sum / Math.max(1, count))),
          peak: round(peak),
          silentWindows,
          windows,
        };
      }
      // Single pass over 50 ms windows for silence and gaps.
      const blockRms = rmsBlocks(buffer, 0.05);
      let silentHalfSeconds = 0;
      for (let block = 0; block + 10 <= blockRms.length; block += 10) {
        let sum = 0;
        for (let offset = 0; offset < 10; offset += 1) sum += blockRms[block + offset] ** 2;
        if (db(Math.sqrt(sum / 10)) < -50) silentHalfSeconds += 1;
      }
      let longestGapSeconds = 0;
      let gapRun = 0;
      for (const value of blockRms) {
        if (db(value) < -40) {
          gapRun += 0.05;
          if (gapRun > longestGapSeconds) longestGapSeconds = gapRun;
        } else {
          gapRun = 0;
        }
      }
      const titles = [...new Set(segments.filter((s) => s.kind === "song").map((s) => s.title))];
      const segmentNotes = segments.reduce((sum, segment) => sum + segment.notes.length, 0);
      radio.push({
        id: factory.id,
        name: factory.name,
        ...overall,
        perKind,
        silentHalfSeconds,
        longestGapSeconds: round(longestGapSeconds, 2),
        songTitles: titles,
        segments: segments.length,
        segmentNotes,
      });
      station.dispose();
    }

    // Crossfade: vaga plays, fanal takes over at 2 s with an 0.8 s fade.
    const crossfade = await (async () => {
      const sampleRate = 22050;
      const seconds = 5;
      const context = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
      const master = masterChain(context);
      const deck = new RadioDeck(context, master, { fadeSeconds: 0.8 });
      for (const factory of RADIO_STATION_FACTORIES) deck.register(factory);
      deck.play("vaga");
      for (let t = 0.1; t <= 1.9; t += 0.2) deck.update(t);
      const drive = (time) => {
        context.suspend(time).then(() => {
          if (time === 2) deck.play("fanal");
          deck.update(time);
          if (time + 0.3 < seconds) drive(round(time + 0.3, 2));
          context.resume();
        });
      };
      drive(2);
      const buffer = await context.startRendering();
      const blocks = rmsBlocks(buffer, 0.05);
      let minSwitch = Infinity;
      for (let block = Math.round(1.8 / 0.05); block < Math.round(3.2 / 0.05); block += 1) {
        minSwitch = Math.min(minSwitch, blocks[block] ?? 0);
      }
      const before = analyze(buffer, 1.0, 1.9);
      const during = analyze(buffer, 2.0, 2.9);
      const after = analyze(buffer, 3.2, 4.8);
      deck.update(5);
      const result = {
        current: deck.currentStation?.id ?? null,
        beforeRmsDb: before.rmsDb,
        crossfadeRmsDb: during.rmsDb,
        afterRmsDb: after.rmsDb,
        minSwitch50msDb: minSwitch === Infinity ? -120 : db(minSwitch),
        peak: analyze(buffer).peak,
        clipped: analyze(buffer).clipped,
      };
      deck.dispose();
      return result;
    })();

    // -------------------------------------------------------- ambience ---
    const clear = { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 };
    const rainy = { kind: "rain", cloudCover: 0.93, precipitation: 0, fog: 0.3 };
    const foggy = { kind: "fog", cloudCover: 0.6, precipitation: 0, fog: 0.88 };
    const scenarios = [
      { id: "baixa-noon-clear", hour: 12, weather: clear, district: "baixa", inVehicle: false },
      { id: "baixa-night-clear", hour: 23, weather: clear, district: "baixa", inVehicle: false },
      { id: "alfama-night-fado", hour: 23, weather: clear, district: "alfama", inVehicle: false },
      { id: "alfama-noon-no-fado", hour: 12, weather: clear, district: "alfama", inVehicle: false },
      { id: "baixa-noon-rain", hour: 12, weather: rainy, district: "baixa", inVehicle: false },
      { id: "baixa-noon-fog", hour: 12, weather: foggy, district: "baixa", inVehicle: false },
      { id: "driving-noon-clear", hour: 12, weather: clear, district: "baixa", inVehicle: true },
      { id: "driving-rain", hour: 12, weather: rainy, district: "baixa", inVehicle: true },
    ];
    const ambience = [];
    for (const scenario of scenarios) {
      const seconds = 8;
      const sampleRate = 22050;
      const ctx = {
        timeOfDay: scenario.hour,
        weather: scenario.weather,
        inVehicle: scenario.inVehicle,
        listener: { x: 0, y: 0, z: 0 },
        district: scenario.district,
        speedMps: scenario.inVehicle ? 14 : 0,
      };
      const buffer = await render(
        seconds,
        sampleRate,
        (context, master) => {
          const instance = new Ambience(context, master, { seed: "verify" });
          for (let t = 0; t < seconds; t += 0.5) instance.update(t, ctx, 1);
          instance.__verifyDispose = true;
        },
        2,
      );
      const mix = Object.fromEntries(
        ambienceLayerMixes(ctx).map((layer) => [layer.id, round(layer.gain, 3)]),
      );
      // The bus gain 0.9 belongs to Ambience; dBFS here is after master + limiter.
      ambience.push({
        id: scenario.id,
        ...analyze(buffer, 0.5, seconds),
        spectrum: spectrum(buffer, 0.5, 3),
        mix,
      });
    }
    // One-shot cue counts for gating decisions.
    const cueCounts = {};
    for (const scenario of [scenarios[0], scenarios[2], scenarios[4]]) {
      const planner = new AmbiencePlanner("verify");
      const ctx = {
        timeOfDay: scenario.hour,
        weather: scenario.weather,
        inVehicle: scenario.inVehicle,
        listener: { x: 0, y: 0, z: 0 },
        district: scenario.district,
      };
      const cues = planner.cues(0, 30, ctx);
      cueCounts[scenario.id] = cues.reduce((acc, cue) => {
        acc[cue.kind] = (acc[cue.kind] ?? 0) + 1;
        return acc;
      }, {});
    }
    const precipitationPreset = await (async () => {
      const { precipitationOf } = await import("/src/audio/ambience-plan.ts");
      return {
        rainPresetZeroPrecip: precipitationOf(rainy),
        rainGainPreset: layerMix(
          ambienceLayerMixes({
            timeOfDay: 12,
            weather: rainy,
            inVehicle: false,
            listener: { x: 0, y: 0, z: 0 },
          }),
          "rain",
        ),
        clearGain: layerMix(
          ambienceLayerMixes({
            timeOfDay: 12,
            weather: clear,
            inVehicle: false,
            listener: { x: 0, y: 0, z: 0 },
          }),
          "rain",
        ),
      };
    })();

    // ------------------------------------------------------------ cues ---
    const cueNames = [
      "mission-start",
      "mission-complete",
      "mission-failed",
      "objective",
      "busted",
      "door",
      "lift-doors",
      "lift-ding",
      "tram-door",
      "ui-click",
      "ui-confirm",
      "photo",
      "reload",
      "empty",
      "rain-start",
      "rain-stop",
      "wind-gust",
    ];
    const cues = [];
    for (const name of cueNames) {
      const buffer = await render(2.6, 48000, (context, master) => {
        playCue(context, master, name, { at: 0 });
      });
      const whole = analyze(buffer);
      const envelope = [];
      for (let t = 0; t < 2.6; t += 0.05) envelope.push(analyze(buffer, t, t + 0.05).rms);
      const peakRms = Math.max(...envelope);
      let audible = 0;
      for (const value of envelope) if (value > 0.0005) audible += 1;
      cues.push({
        name,
        ...whole,
        activeRmsDb: db(peakRms),
        audibleMs: audible * 50,
        spectrum: spectrum(buffer, 0.5, 0.02),
      });
    }
    const footsteps = [];
    for (const surface of ["calcada", "asphalt", "grass", "interior"]) {
      for (const run of [false, true]) {
        const buffer = await render(0.8, 48000, (context, master) => {
          playFootstep(context, master, surface, { at: 0, run, seed: 7 });
        });
        const stats = analyze(buffer);
        footsteps.push({
          surface,
          run,
          ...stats,
          spectrum: spectrum(buffer, 0.5, 0.01),
        });
      }
    }
    const gunshots = [];
    for (const kind of ["brisa", "nortada"]) {
      const buffer = await render(1.5, 48000, (context, master) => {
        playGunshot(context, master, { kind, pan: 0, distance: 0, gain: 1 });
      });
      gunshots.push({ kind, ...analyze(buffer), spectrum: spectrum(buffer, 0.5, 0.02) });
    }
    const siren = [];
    for (const level of [0, 0.5, 1]) {
      const buffer = await render(2, 48000, (context, master) => {
        const instance = new Siren(context, master);
        instance.set(level);
      });
      siren.push({ level, ...analyze(buffer, 0.5, 2), spectrum: spectrum(buffer, 0.5, 1) });
    }
    const engine = [];
    const engineCases = [
      { id: "idle", rpm: 820, load: 0, speedMps: 0, active: true },
      { id: "cruise", rpm: 2500, load: 0.25, speedMps: 15, active: true },
      { id: "full-load", rpm: 5200, load: 1, speedMps: 30, active: true },
      { id: "speed-40", rpm: 4200, load: 0.5, speedMps: 40, active: true },
      { id: "inactive", rpm: 820, load: 0, speedMps: 0, active: false },
    ];
    for (const testCase of engineCases) {
      const buffer = await render(2.5, 48000, (context, master) => {
        const instance = new EngineAudio(context, master, { seed: "verify" });
        instance.setActive(testCase.active);
        instance.update(0, {
          speedMps: testCase.speedMps,
          speedKph: testCase.speedMps * 3.6,
          gear: 1,
          rpm: testCase.rpm,
          load: testCase.load,
          brake: 0,
          shifting: false,
          redline: false,
        });
        instance.update(1, {
          speedMps: testCase.speedMps,
          speedKph: testCase.speedMps * 3.6,
          gear: 1,
          rpm: testCase.rpm,
          load: testCase.load,
          brake: 0,
          shifting: false,
          redline: false,
        });
      });
      engine.push({ id: testCase.id, ...analyze(buffer, 1.5, 2.5) });
    }
    const ambienceOneShots = [];
    for (const shot of ["honk", "bell", "crash-light", "crash-hard"]) {
      const buffer = await render(3, 48000, (context, master) => {
        const instance = new Ambience(context, master, { seed: "verify" });
        if (shot === "honk") instance.honk(0.05);
        else if (shot === "bell") instance.bell(0.05);
        else instance.crash(0.05, shot === "crash-light" ? 0.2 : 1);
      });
      ambienceOneShots.push({
        shot,
        ...analyze(buffer, 0, 1.5),
        spectrum: spectrum(buffer, 0.5, 0.08),
      });
    }
    const rideHum = [];
    for (const kind of ["lift", "funicular", "tram", "ferry"]) {
      const buffer = await render(2, 48000, (context, master) => {
        const hum = new RideHum(context, master);
        hum.set(kind, 1);
      });
      rideHum.push({
        kind,
        ...analyze(buffer, 0.5, 2),
        spectrum: spectrum(buffer, 0.5, 1),
      });
    }
    const rideHumSilent = await render(2, 48000, (context, master) => {
      const hum = new RideHum(context, master);
      hum.set("lift", 1);
      hum.set(null);
    });
    const rideNull = analyze(rideHumSilent, 1.0, 2.0);

    // Everything loud at once (engine at full load, siren, two hard crashes and
    // the horn) at master volume 1.0: the master compressor and limiter must
    // still keep the output below full scale.
    const stress = await render(
      3,
      48000,
      (context, master) => {
        const engine = new EngineAudio(context, master, { seed: "stress" });
        engine.setActive(true);
        const telemetry = {
          speedMps: 30,
          speedKph: 108,
          gear: 4,
          rpm: 5200,
          load: 1,
          brake: 0,
          shifting: false,
          redline: false,
        };
        engine.update(0, telemetry);
        engine.update(1, telemetry);
        const sirenInstance = new Siren(context, master);
        sirenInstance.set(1);
        const ambienceInstance = new Ambience(context, master, { seed: "stress" });
        ambienceInstance.crash(0.2, 1);
        ambienceInstance.crash(0.24, 1);
        ambienceInstance.honk(0.3);
        playGunshot(context, master, { kind: "nortada", distance: 0, gain: 1 });
      },
      2,
      1,
    );
    const stressStats = analyze(stress);

    return {
      stressAtMaster1: stressStats,
      radio,
      crossfade,
      ambience,
      cueCounts,
      precipitationPreset,
      cues,
      footsteps,
      gunshots,
      siren,
      engine,
      ambienceOneShots,
      rideHum,
      rideHumNull: rideNull,
    };
  });
  const output = { generatedAt: new Date().toISOString(), errors, ...results };
  const text = JSON.stringify(output, null, 2);
  if (outputPath) writeFileSync(outputPath, `${text}\n`);
  console.log(text);
} finally {
  await browser?.close();
  await server.close();
}
