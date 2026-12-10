# LISBOA overnight handoff — "GTA, but only Lisbon"

Branch: `overnight/gta-lisbon-dec11` (branched from `main` at `c19e9f2`). No remote; commits are
local only. Never commit on or merge into `main` from this branch. A later thread on a new branch
should first `git merge overnight/gta-lisbon-dec11`, then continue from this file.

## How to run the game

```sh
npm ci
npx playwright install chromium
# Generated Lisbon data is gitignored. Clone it from the primary checkout (APFS clone, no copy cost):
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/lisbon public/
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/world public/
npx vite --host 127.0.0.1 --port 5181 --strictPort
open "http://127.0.0.1:5181/?world=lisbon"
```

Port 5173 is used by the primary checkout's own dev server; use 5181 for this worktree. Vite's
command lock refuses a second dev server for the same project, so stop the 5181 server before
`npm run smoke` (the smoke starts its own on 4173).

Checks (all must pass before a commit): `npm run lint`, `npm run format:check`, `npm run build`,
`npm test`, `npm run smoke`, `npm run smoke -- --lisbon`, `npm run smoke -- --bica`.

### QA tools added on this branch

- `tools/play/shots.mjs <outDir> '<json views>'` — Metal-GPU screenshots of `?world=lisbon` views.
- `tools/play/drive-audit.mjs <outDir> '<json legs>'` — teleports (via `__lisboaQA.teleport`), holds
  keys, traces position/speed, screenshots each leg and reports fps.
- `tools/play/eval.mjs '<json steps>'` — runs JS expressions / waits / key presses in a live page.
- `tools/play/perf-lisbon.mjs [gfx]` — 1080p real-Lisbon GPU probe at Praça, Baixa, Alfama and
  Belém using the W15 overlay (fps, frame times, draws, triangles, heap).
- `tools/play/geo.mjs name=lat,lon …` — WGS84 → game X/Z (mirrors `src/world/geo.ts`).
- `window.__lisboaQA.teleport(x, z, heading, drive)` streams the destination first, refuses building
  interiors (snaps to the nearest ground road) and returns where it landed. `sinkCar()` and
  `recoveries` exercise the fall-through watchdog.

## Goals

| Goal                       | State | Commit              |
| -------------------------- | ----- | ------------------- |
| G1 Baseline and play audit | done  | see git log (`G1:`) |
| G2 Landmarks               | next  |                     |

## G1 play audit (2026-12-10, Apple M4, Chromium + Metal, 1280×720 and 1920×1080)

Route: Praça do Comércio → north through the arch into Baixa → Sé → Alfama/Portas do Sol → castle
hill → Cais do Sodré/Ribeira → Alcântara (25 de Abril approach) → Belém. Driven with real key
input; long hops by `__lisboaQA.teleport`. Frame rate was a flat 60 fps (vsync) everywhere at
Cinematic on the M4; 146–464 draw calls and 123k–612k triangles per frame (see G11 baseline).

The 15 worst problems, worst first:

1. **It is not a game yet.** The page opens on a developer panel (City view / Map / Time / Weather /
   Graphics selects) instead of a HUD; there is no title screen, objective, money, health or reason to
   drive anywhere. The bare URL `/` opens a grey test fixture, not Lisbon.
2. **Fall-through / void (blocker, fixed in G1).** A teleport or fast travel while the car was still
   rolling raced the frame loop's streamer update: the old area was re-requested, the destination
   tiles were unloaded, and the car landed in an unloaded void (no ground, grey screen, traffic 0).
   Placing the car on a building footprint (e.g. Jerónimos) sank it through the terrain trimesh.
3. **Stuck inside buildings (blocker, fixed in G1).** Resets inside a footprint (Rua Áurea block)
   left the car frozen in the building's collider with zero speed; B reset re-placed it in the same
   spot.
4. **Crashes are dead stops.** Hitting a facade at 45 km/h stops the car instantly with no bounce,
   sound, damage, smoke or consequence. No damage model at all.
5. **Vehicle camera clips into buildings** in narrow Baixa/Alfama streets and after collisions, showing
   facade interiors; no camera collision when driving.
6. **No police, no wanted level, no consequences.** Hitting pedestrians or driving on the pavement does
   nothing. `src/gameplay/wanted.ts` is unused by the live game.
7. **Missions are five fixture briefs in a `<details>` dropdown** with no world markers, no story, no
   fail states or rewards that the player can see.
8. **Landmarks missing.** Castle hill is an empty paved plaza; no 25 de Abril bridge (the A2 approach
   shows grey piers with an invisible deck), no Cristo Rei, Padrão, Jerónimos, Santa Justa lift. Only
   the arch, Belém Tower and the D. José statue exist.
9. **Pedestrians are dark box figures**, ~25–35 nearby, that do not react to the car.
10. **Traffic is thin and dumb:** exactly 7 cars wherever you are, no signals, no reaction to the
    player, cannot be entered or stolen.
11. **Location label never changes** — it says "Praça do Comércio" in Belém. No district names, no
    speedometer, no minimap on screen while driving.
12. **Driving feel is floaty-arcade:** steady acceleration to ~27 m/s, little weight transfer, handbrake
    is the same as the brake, no surface grip differences, only one drivable car.
13. **Lisbon identity is generic at street level:** facades read as Central European blocks; no
    azulejos except odd tiles, no calçada pattern visible at speed, no trams on the streets (only the
    Bica preview), no ferries on the Tagus.
14. **Audio is opt-in and thin:** silent until "Enable sound"; no sirens, tyres, crash sounds, trams or
    seagulls; one radio station.
15. **Robustness/perf debt:** a recurring WebGL warning (`glTexSubImage2D: Offset overflows texture
dimensions`, fixed in G1), the Lisbon smoke on SwiftShader can drop below its 30-frame floor when
    the machine is loaded, and frame-rate on a 2020 laptop GPU is still unmeasured.

### Fixed in G1

- Streaming race: the frame loop no longer re-streams while a teleport/fast travel is in flight, and
  self-heals if the ground under the actor is missing for more than 1 s (`src/main.ts`).
- Safe placement: `src/game/placement.ts` (`nearestRoad`, `insideBuilding`, `safeGroundPoint`) with
  tests. B reset, fast-travel parking and QA teleport use it.
- Watchdog (every 0.5 s): car below terrain by >5 m (not in a tunnel) or inside a footprint → back on
  the nearest ground road; same for the walking player.
- `src/world/env/shore-field.ts` disposes the shore-distance texture when its size changes (immutable
  WebGL2 storage), removing the texSubImage2D warning.
- Runtime projection `src/world/geo.ts` (`geoToLocal`) cross-checked against the pipeline projection.

Verified: lint, format, build, 633 tests, fixture smoke (863 frames), Lisbon smoke (257 frames on
rerun; first run in the batch hit the SwiftShader starvation flake), Bica smoke (335 frames). In
Chromium/Metal: teleport into the Rua Áurea block snapped to the road and drove off at 12 m/s;
Baixa → Jerónimos teleport while rolling loaded Belém and drove; `sinkCar()` recovered once.

## Performance baselines

Fixture budget (`npm run perf:budget -- --skip-build`, SwiftShader, before any G11 work): ready
491 ms, 1.32 MB transfer, 47 fps, 9 draws, 828 tris.

Build (before G11): entry `index` 24.0 kB (10.1 kB gzip); largest JS `three.module` 352 kB,
`rapier` 296 kB, `three.core` 232 kB, `streamed-scene` 150 kB; Rapier WASM 3.08 MB; total gzip of
`dist/assets` 1.57 MB. (The 544 kB entry chunk quoted in STATUS.md is stale: the entry was already
split.)

Real Lisbon (`node tools/play/perf-lisbon.mjs cinematic`, 1920×1080, Apple M4 Metal, driving):

| Spot   | fps | avg ms | p95 ms | draws | triangles |
| ------ | --- | ------ | ------ | ----- | --------- |
| Praça  | 60  | 16.67  | 16.7   | 290   | 425,262   |
| Baixa  | 60  | 16.74  | 16.7   | 409   | 342,239   |
| Alfama | 59  | 16.67  | 16.7   | 464   | 611,508   |
| Belém  | 60  | 16.67  | 16.7   | 146   | 123,152   |

Ready in 0.78 s from a warm dev server. The M4 hits vsync everywhere; draw calls and triangles are the
numbers to drive down for a 2020-class laptop GPU.

## Known issues

- Lisbon smoke on SwiftShader is CPU-starved when run right after another smoke; rerun passes.
- Bbox south edge is z = 3090 (38.68° N): the bridge's south end (z ≈ 3118) and Cristo Rei
  (z ≈ 3212) are just outside the streamed terrain.

## Next

G2: landmarks (bridge, castle, Cristo Rei, Padrão, Jerónimos, Santa Justa, arcade wings).
