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
audio.update(deltaSeconds, streetAudioFrame);

// From the existing gesture handler, or rely on the automatic
// pointerdown/keydown gate:
await audio.unlock();

// Teardown:
await audio.dispose();
```

The system subscribes to `vehicle:state`, `vehicle:enter`, `vehicle:exit`, `vehicle:impact`,
`player:move`, `clock:tick`, `weather:change` and `ui:pause` and unsubscribes on
dispose. It is safe to construct before the first gesture: no `AudioContext`
exists until `unlock()`.

Useful extras for the lead / W09 / W13:

- `audio.setVehicle(state)` and `audio.setListener(position, heading)` when the
  game already has the state without emitting events.
- `audio.setEngineThrottle(0..1)` for a direct throttle hint; with `null` the
  model derives load from acceleration in `vehicle:state`.
- `audio.honk()` for the vehicle horn.
- `audio.radio` / `audio.nowPlaying` for the UI; `radio.onProgram` reports the
  current song, ad or DJ link with its text.
- `audio.setRadioEnabled(true)`, `audio.setRadioStation("mirante")`, `audio.nextRadioStation()`,
  `audio.setRadioVolume(0..1)`, `audio.setMasterVolume(0..1)`.

## Layers

The continuous bed mixes Tagus wash, street hiss, traffic rumble, crowd murmur,
rain and wind. `ambience-plan.ts` owns the hour, weather, shoreline and vehicle
mix and schedules gull clusters, horns, crowd voices and evening fado. The
simulation frame supplies the closest audible siren and tram positions and
the current footstep surface. Actual transit and AI events trigger bells and
driver horns. Vehicle impacts and grounded steps have their own short voices.

`engine-model.ts` maps speed and load to a six-speed automatic gearbox with
hysteresis; `engine-audio.ts` turns rpm into firing frequency, two detuned saws,
a sub, intake, exhaust, tyre and wind noise. Load, gear changes and shift dips
are audible. Lateral slip and hard braking raise the tyre hiss and squeal.
Mapped stone setts add a speed-dependent resonance from the tyre noise. Its
level follows the fraction of wheels bearing on stone and drops during a skid.

## Radio stations

Rádio Vaga 98.6 plays synth music, Rádio Mirante 91.3 plays acoustic fado-inspired
instrumentals and Linha Noite 104.2 plays club tracks. Costa Lenta 87.9 pairs
bells with suspended ninths. Pátio 101.5 adds a walking bass and triplet swing.
Rádio Fanal 95.7 and Rádio Tasca 102.8 complete the playable `RADIO_LINEUP`.
The names, music, DJ copy
and programme metadata are generated from each station's authored playlist.

The audio system registers all seven `RadioStationFactory` instances at unlock.
`RadioDeck` uses equal-power crossfades, cycles with `next()`, and forwards program text.
Each station creates nodes in `start`, schedules ahead in `update` and releases
its voices in `dispose`.

## Sound settings and captions

The master fader follows the General setting. The Audio tab adds independent
controls for engine, street, ambience, radio and police radio. Set them before
or after unlocking. In Baixa the market bed thickens by day. Turn at night in an Alfama
lane to hear a guitar from one of five fixed windows. Along the river the wind
follows the distance to the nearest streamed water.

`dispatch.ts` renders six short original syllable scores with filtered noise
and a pair of vowel resonances. These are stylised radio sounds. EN and PT-PT
captions convey the complete lines even with audio muted. Accessibility also
toggles captions for nearby tram bells, horns and vehicle impacts.

## Cost

Engine, siren, tram and ambience loops share a fixed graph. Footsteps and other
short effects add temporary voices. The radio schedules a 1.2 s lookahead and
releases the old station after its fade. The ambience planner emits at most
48 cues per update and usually fewer than one per second. The game samples the
shoreline, police and tram sources about five times per second while sound is on.

## Tests

With the preview port free, run `LISBOA_PORT=5291 node scripts/verify-audio.mjs .cache/audio.json`
for an offline Web Audio analysis in Chromium. This includes levels and gaps for
all seven programmes, transitions, the siren's stereo image, individual cues,
footsteps, ride motors and a simultaneous loud-source test.

`npm test` covers the gearbox mapping and hysteresis, day/night/weather layer
mix, deterministic cue scheduling, program rotation and note bounds, plus the
gesture gate, pause/resume and disposal lifecycle. Run `node tools/play/audio.mjs`
against the dev server for live sound and station controls, plus offline rendering
of each station and the street voices using Chromium Web Audio. The standalone
audio demo is available at `demo/audio.html`.
