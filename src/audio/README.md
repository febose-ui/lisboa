# W14 · Audio and radio

Everything in this folder is original and generated at runtime. There are no
audio files, no external music and no recorded effects. The only imports are
`src/contracts` types.

## Integration

```ts
import { createAudioSystem } from "./audio";

const audio = createAudioSystem({
  events, // shared EventBus
  clock, // optional GameClock, only read for the initial state
  // origin: { x, y, z }, // world anchor for river/street/fado (default 0,0,0)
});

// Once per rendered frame, after the simulation step:
audio.update(deltaSeconds);

// From the existing gesture handler, or rely on the automatic
// pointerdown/keydown gate:
await audio.unlock();

// Teardown:
await audio.dispose();
```

The system subscribes to `vehicle:state`, `vehicle:enter`, `vehicle:exit`,
`player:move`, `clock:tick`, `weather:change` and `ui:pause` and unsubscribes on
dispose. Only the player's own enter/exit moves the listener into the car; other
characters parking or driving the same car are ignored. It is safe to construct
before the first gesture: no `AudioContext` exists until `unlock()`.

Useful extras for the lead / W09 / W13:

- `audio.setVehicle(state)` and `audio.setListener(position, heading)` when the
  game already has the state without emitting events.
- `audio.setEngineThrottle(0..1)` for a direct throttle hint; with `null` the
  model derives load from acceleration in `vehicle:state`.
- `audio.honk()` for the vehicle horn.
- `audio.radio` / `audio.nowPlaying` for the UI; `radio.onProgram` reports the
  current song, ad or DJ link with its text.
- `audio.setRadioStation("vaga")`, `audio.nextRadioStation()`,
  `audio.setRadioVolume(0..1)`, `audio.setMasterVolume(0..1)`.
- `audio.cue(name)` for short feedback sounds (`mission-start`, `mission-complete`,
  `mission-failed`, `objective`, `busted`, `door`, `lift-doors`, `lift-ding`,
  `tram-door`, `ui-click`, `ui-confirm`, `photo`, `reload`, `empty`,
  `rain-start`, `rain-stop`, `wind-gust`), `audio.footstep(surface, options)` for
  material footsteps (`calcada`, `asphalt`, `grass`, `interior`) and
  `audio.setRideHum(kind | null, level)` for the lift/funicular/tram/ferry hum.
  Cues are ignored while paused or locked so nothing fires on resume.

## Layers

Continuous: Tagus wash, street hiss, traffic rumble, crowd murmur, rain, wind and
a seeded fado layer that plays only in Alfama at night (district read from
`src/world/districts.ts`). One-shots: gull clusters, tram pass with bell, car
and ferry horns, crowd voices, fado melody, bass and guitar arpeggios.
`ambience-plan.ts` owns the pure day/night/weather/vehicle/district mix and the
deterministic cue cadence.

`engine-model.ts` maps speed and load to a six-speed automatic gearbox with
hysteresis; `engine-audio.ts` turns rpm into firing frequency, two detuned saws,
a sub, intake, exhaust, tyre and wind noise. Load, gear changes and shift dips
are audible.

## Cues, footsteps and gating

`cues.ts` holds the original one-shots and the ride hum. `FootstepPlanner` is a
pure heel-strike detector over the animation cycle (no phantom first step, no
burst after a teleport) and `resolveFootstepSurface` picks interior stone,
mapped grass, calçada setts or asphalt from the loaded chunks, surface grid and
interior state. `src/stubs/lisbon-audio.ts` wires all of it to the existing
observables (mission events, interior and weapon data attributes, notices,
buttons and the single audio block in `main.ts`), and pauses audio for the
character wheel, fast travel, the full map and a hidden tab in addition to the
pause menu. `AudioLifecycle` treats any non-running context (including iOS
`interrupted`) as resumable on the next gesture and serialises pause/resume so a
rapid toggle cannot leave sound playing while paused.

## Measurement

`node scripts/verify-audio.mjs [out.json]` renders every sound offline through
the real master gain, compressor and limiter in headless Chromium and prints
RMS, peak, clipping, spectral centroid and band energy, station segment
balance, crossfade continuity, ambience mixes, cue levels and footsteps as
JSON. No ear audition is involved.

## Three original radio stations

`radio.ts` defines `RadioStation` and `RadioStationFactory`. A station is a small
port: create nodes in `start(context, destination, startAt)`, call `update(now)`
to schedule ahead, report `nowPlaying` and release everything in `dispose()`.
`RADIO_STATIONS` and `RADIO_STATION_FACTORIES` ship three fully procedural
stations, all registered by `AudioSystem`:

- `RADIO_STATION` / `VAGA_STATION` — Rádio Vaga 98.6, synthpop, "A voz do rio".
- `FANAL_STATION_META` / `FANAL_STATION` — Rádio Fanal 104.2, slow fado with
  Portuguese-guitar plucks, "Luz do Tejo".
- `TASCA_STATION_META` / `TASCA_STATION` — Rádio Tasca 91.3, upbeat brass and
  percussion, "Casa cheia, som aberto".

Each has its own songs, fictional Portuguese ads, DJ lines and hosts.
`RadioDeck` crossfades stations, cycles with `next()`, and forwards program text.
A recorded CC0 station can use the same interface and a decoded buffer.

## Siren

`AudioSystem.setSiren(level)` feeds a two-tone `Siren`; `pursuitSirenLevel`
turns wanted level and patrol positions into 0 (no chase) to 1 (car alongside).

## Cost

Static graph: about 46 nodes with the radio on foot, about 74 while driving
(engine usually adds one panner, four oscillators, four noise loops and their
filters/gains). One-shots add 2–6 nodes for well under a second. The radio
schedules a 1.2 s lookahead, roughly 10–20 short-lived notes at a time. The
ambience planner emits at most 48 cues per update, normally fewer than one cue
per second. The only per-frame work is parameter smoothing on ~15 params, the
Web Audio graph itself and one analyser read for the demo.

## Tests

`npm test` covers the gearbox mapping and hysteresis, day/night/weather layer
mix, Alfama night fado gating and cues, deterministic cue scheduling, all three
station lineups and note bounds, station/deck lifecycle and retune resume, the siren tone, pan and
release, all cue and footstep envelopes, footstep heel-strike detection and
surface probes, ride hum, plus the gesture gate, pause/resume race, interrupted
context recovery and disposal lifecycle. The audible
check is `demo/audio.html` in `npm run dev`.
