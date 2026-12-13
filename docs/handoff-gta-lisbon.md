# LISBOA engineering handoff

## F9.9 Calçada underfoot and under the tyres

F9.8 landed in `f21ebb5`. Run `node tools/play/audio.mjs .cache/audio` with
the R20 origin. The [live graph](screenshots/r20/audio/audio.json) received
100% stone contact over 67 moving frames on Rua Augusta and 12% over 73 on
Avenida 24 de Julho. The previous Rua Augusta test point was close to Rua da
Prata. Both points remain covered. Offline at 14 m/s, isolating the new
resonance gave 0.00831 RMS on four tyres and 0.00416 on two. Parked output
differed by less than 0.0000001. All five stations, mixer buses, mute, pause,
footstep playback and English and Portuguese dispatch captions passed.
I verified the signal numerically. Speaker listening remains untested.

Lint, formatting, build and 1,035 tests passed with one skip. Software smokes
passed over 210, 129 and 503 frames. Next fix the Baixa pursuit failure in
`tools/play/pursuit.mjs` where a first assault generated two stars.

## F9.8 Reversing in narrow streets

F9.7 landed in `d2e430b`. Its Bica software run also passed with 162 frames.
Reproduce with `node tools/play/bumper.mjs .cache/bumper` on the R20 server.
The seven runs hold a real throttle or reverse input for 2.95 seconds. The
audit checks the lower rear corners in camera space including near-plane loss.
The [original Bica view](screenshots/r20/bumper-before/bica-reverse.jpg)
showed the roof instead of the road behind the car. [After](screenshots/r20/bumper-after/bica-reverse.jpg)
the camera rises as the available horizontal space shrinks. It checks clearance
again along the lifted eye line. Compare [Alfama before](screenshots/r20/bumper-before/alfama-reverse.jpg)
and [after](screenshots/r20/bumper-after/alfama-reverse.jpg). The roof glare
in Bica is excessive from above.

[Seven drives](screenshots/r20/bumper-after/bumper.json) lost zero of 1,246
frames, down from 178/178 in Bica and 152/178 in Alfama on the two reverse
starts alone. Run `node tools/play/camera-clearance.mjs .cache/clearance` for
[three longer routes](screenshots/r20/camera-clearance/results.json). All 4,429
samples kept the car visible and the camera clear, with zero recoveries.

Rerun `node tools/play/realism-review.mjs .cache/views --districts --metrics-only --gfx=cinematic --size=1920x1080`.
[M4 Metal Cinematic](screenshots/r20/camera-cinematic/realism-review.json)
averaged 60 fps in Praça, Baixa, Alfama, Bica and Belém. Respective p95 ms,
draws and triangles were 16.8/260/946177, 16.7/174/597209, 16.7/146/442214,
16.8/115/325962 and 16.7/79/239186. The instantaneous Praça counter read 59.
[Balanced](screenshots/r20/camera-balanced/realism-review.json) and
[Fast](screenshots/r20/camera-fast/realism-review.json) averaged 60 at 1280x720
on the same GPU. No physical low-end GPU tested.

Lint, formatting and build passed. Vitest passed 1,035 with one skip on retry
after a timeout under concurrent build load. Software smokes recorded 206, 77
and 402 frames on fixture, Lisbon and Bica with no errors. Next align calçada
audio with wheel contact and mapped stone streets.

## F9.7 Dispatch at Dawn guidance

F9.6 landed in `53ebcd7`. In the first lesson after the envelope, the
[old HUD](screenshots/r18/pre/starter/envelope.jpg) marked the distant shop
while the card pointed left to a car. The [new HUD](screenshots/r20/opening/envelope.jpg)
puts the yellow pointer, radar and distance on the hatchback until entry. Picking
up the car early prompts the player to leave it to collect the envelope. Players
can still skip the lesson or finish on foot. The delivery timer remains visible.

Open the map with M and select [Chiado print shop](screenshots/r20/opening/printshop-pin.jpg)
or Tipografia do Chiado. The button tracks the loaded map projection. The
[route](screenshots/r20/opening/map.jpg) fits the map and the label includes
the travel binding. Follow it or press T. The idle GPS card disappears after arrival.
This works with the extended Almada map that broke the old test's fixed pixel maths.

Run `node tools/play/starter.mjs .cache/opening` with the R20 origin. The
[New Game run](screenshots/r20/opening/starter.json) uses real keys and mouse
input for movement, acceleration, braking and map travel. It selected (−524, −325),
earned [€75](screenshots/r20/opening/delivery.jpg) and unlocked Baixa Getaway
with zero recoveries. It uses fast travel for the last leg, so it does not
validate a continuous manual drive up the hill.

Lint, format, build, 1,028 unit tests (one skipped) and six E2E cases passed.
Fixture and Lisbon software checks recorded 372 and 31 frames. Metal Lisbon
and Bica both recorded 1,801 frames, zero errors.

## F9.6 Cais do Sodré landing

R20 recovered the F9.5 carry in `c706c42`. The Lisbon software smoke retry
also passed with 46 frames. [Before](screenshots/r18/pre/cais-terminal/terminal-gangway.png)
the gangway ended in water east of the pontoon. [After](screenshots/r20/cais/terminal-gangway.png)
it meets the pontoon and passes through the boarding point. The old test accepted
a recovery to a different position if the height looked right. The revised
[probe](screenshots/r20/cais/cais-terminal.json) checks X/Z as well as height
and streams in from Alfama first. At (−801, 326) the player now stands at 1.235 m
instead of falling to −2.064 m and recovering inland. At (−803, 345) they stand
at 1.26 m instead of returning to the previous safe position.

Run the commands below with the R20 exports and server described in the next section.

```sh
node tools/play/cais-terminal.mjs .cache/cais
node tools/play/story.mjs .cache/story
node tools/play/low-tide.mjs .cache/low-tide
node tools/play/ferry.mjs .cache/ferry --walk
node tools/play/neighbourhood.mjs .cache/neighbourhood
npm run test:e2e
```

[Story](screenshots/r20/story/story.json) completed all eight chapters, saved,
reloaded and retained €1,265 including the azulejo. The test now sails beyond
the search before advancing the timetable. Advancing the boat alone left the
search active at the destination. [Low Tide](screenshots/r20/low-tide/results.json)
completed six chapters, retained €1,050 on replay and checked Portuguese.
Both runners use QA positioning and stop advancement. They are separate from
the keyboard-only opening. The [round trip](screenshots/r20/ferry/ferry.json)
includes walking through Cacilhas and disembarking at the north pier without
a recovery. The northbound exit now resolves the deck instead of spawning on
the submerged terrain. The [north view](screenshots/r20/ferry/north.jpg)
still shows the stale boarding notice briefly after the accelerated return.

Playwright now uses the configured local origin for the server and browser.
All six E2E cases passed. Fixture and Bica recorded 310 and 65 software frames.
Lisbon passed on retry with 253 software frames. Metal Lisbon and Bica recorded 1,801
and 1,799 frames, zero errors.

[Neighbourhood](screenshots/r20/neighbourhood/neighbourhood.json) passed with €26,
a saved jacket and personal car. Lint, formatting, build and Vitest passed with
1,028 tests and one skipped. Two CPU-heavy cases exceeded five seconds under load.

Repeat `node tools/play/realism-review.mjs .cache/solo --districts --metrics-only`.
[Isolated M4 Cinematic at 1080p](screenshots/r20/districts/solo.json) measured
60 fps at Praça, Baixa, Alfama and Belém. Bica averaged 59.06. All five p95s
were 16.7–16.8 ms. [Overlapping Vitest](screenshots/r20/districts/realism-review.json)
reduced Baixa to 41.35 while Bica held 60. Use isolated measurements for comparisons.

## R20 carry review

The session started on the primary checkout. R20 uses a new isolated branch from
R19 at `f788f91`, which already includes the Dec 11 integration. The primary checkout
stayed clean. Applied `r18.patch` with three-way merge and extracted `r18_untracked.tgz`.
Only the board conflicted. Kept the R20 claim here and recorded the R18 work below.
Used the extended R13 Lisbon output plus primary fixture and `npm ci`.

Run from the R20 root. Keep the exports in both shells and check the port first.

```sh
export LISBOA_ORIGIN=http://127.0.0.1:5284 LISBOA_NO_HMR=1
export LISBOA_SMOKE_ORIGIN="$LISBOA_ORIGIN" LISBOA_E2E_ORIGIN="$LISBOA_ORIGIN"
npx vite --host 127.0.0.1 --port 5284 --strictPort
# Second shell
node tools/play/realism-review.mjs .cache/car --only=vehicle-front,vehicle-close
node tools/play/realism-review.mjs .cache/day --only=baixa-cross,alfama-lane,belem-waterfront,player-portrait,storm-baixa,night-augusta
node tools/play/starter.mjs .cache/opening
node tools/play/story.mjs .cache/story
```

[Front and rear retest](screenshots/r20/car/realism-review.json) held 60 fps at
1920×1080 Cinematic on Apple M4 with 16.8 ms p95. The inset bumper and grille now
meet the body. The front wheel arch still has an angular black seam. The rear
window is uniformly dark. Both the opening and story failures reproduced here.
The real map click snapped to (−423, −44). Story reached €785 and stalled before
boarding at Cais after six completions.

F9.5 gates on R20 passed lint, format, build and default Vitest (1,027 passed,
one skipped across 145 files after a crowd-test timeout under load). Fixture
recorded 208 frames. SwiftShader timed out on Lisbon startup and Bica arrival.
With `--gpu`, Lisbon and Bica passed at 1,802 and 1,799 frames, zero errors.

### Art review before the next change

[Daylight and weather frames](screenshots/r20/day/realism-review.json) put the
portrait and all three day streets at 60 fps. The face is pinched below the eyes
and the jacket shoulders are much wider than the hips. Baixa has a step across the
junction where the cobbles should meet asphalt. Alfama has a basement roof level
with the street, too much empty paving and identical clipped tree crowns. Belém
needs better separation between the tower's stone courses in backlight. At night
the same merchandise repeats behind adjacent doors. Night and storm averaged 54.29
and 57.03 fps while other checks ran. Recheck in isolation. The storm frame clips
the car because the probe explicitly overrides the eye and target. It cannot
establish a chase-camera fault. Measure the moving bumper independently.

## R18 review before F9.5

R18 fast-forwarded from 99de22c to 58640c4, including F9.4 (b30ba81).
No pending carry. Used the extended R8 Lisbon pack and primary fixture. Port 5173
was free. Use the root commands below with both origins set to http://127.0.0.1:5173.

The [front](screenshots/r18/before/vehicle-front.png) shows an exposed black dashboard
bar, lamps colliding with the grille and square bumper ends hanging in space.
The [rear](screenshots/r18/before/vehicle-close.png) has vertical glazing, a flat lid
and a strong diagonal crease over the wheel. The revised player looks better in motion
than in portrait. Fingers are still thin and the dark neck opening looks detached.
Real Baixa streets would have lighter bounced shade and uninterrupted crossings.
The raised kerb cuts across the road here. Alfama has a wide bare apron, ball-shaped
tree crowns and a roof level with the footpath. The tower in Belém loses stone relief
against the bright estuary. Night shopfronts repeat the same shelves and awnings.

Metal keyboard runs at 1280×720 held 60 fps through the sampled sections of Bica,
Baixa and Belém. The Alfama start met an obstacle within four metres. The Bica car
was in frame at 58 km/h, but the storm Baixa shot cropped the bumper. The starter
map click again selected (−423, −44), leaving the first delivery unfinished. The HUD
points to a car 42 m away and a shop 607 m away at the same time. Neighbourhood,
terminal, café, safe house and repaint passed.

### Earlier one-shot checkout notes (historical)

Use the existing `overnight/gta-lisbon-oneshot-20261212` worktree. The primary checkout
is read-only. This branch fast-forwarded from `06e64d4` to R16/R17 `99de22c`. R15 evidence
staged by a previous session was byte-identical to that commit. The packs were already
here from R13 (worktree suffix e91c1b0de0a5f83e). Verified all 4,264 Lisbon and 72 fixture
LOD files are nonempty. npm ci installed 168 packages. Chromium was present.

Applied r16.patch and r16_untracked.tgz from the designated carry directory. See F9.4 for
the portrait comparison. The following commands assume port 5197 is free. Check with
`lsof -nP -iTCP:5197 -sTCP:LISTEN` and use a new free port throughout if occupied.

```sh
export LISBOA_ORIGIN=http://127.0.0.1:5197 LISBOA_NO_HMR=1
export LISBOA_SMOKE_ORIGIN="$LISBOA_ORIGIN" LISBOA_E2E_ORIGIN="$LISBOA_ORIGIN"
npx vite --host 127.0.0.1 --port 5197 --strictPort
```

Dec 11 `4e78b17` and `0bd9f78` diverged at G3. A merge-tree trial identified 22 conflicts.
The owner chose to retain the later playable systems for overlaps and integrate unique
Dec 11 features, tests and evidence. No other overnight tip is missing from this base.
After the carry, run `git merge --no-edit --no-commit overnight/gta-lisbon-dec11` here,
reconcile the OSM grid, roadway clearance, districts, cab and QA evidence, then gate.
Do not start O0.1 measurements until that integration passes.

Opening check using the previous session's local extended-map diagnostic
(`node .cache/expanded-opening.mjs .cache/recheck-opening`) reached the envelope,
hatchback, acceleration, brake and map using real input. Clicked (−524, −325), earned
€75 at Chiado, zero recoveries and zero errors. The checked-in starter still hardcodes
the old bounds. O0.2 must derive the projection from the loaded map. O9.2 must gate
both installQA and the map diagnostics publisher behind qa=1 and update QA clients.

R16 carry `b30ba81` passed lint, format, build and Vitest (1,006 passed, 1 skipped,
1,007 total in 142 files). Fixture, Lisbon and Bica recorded 570, 130 and 457 frames
in 30 seconds each, zero console or page errors. Walk and sprint crossed both stride
gates. Inspected both pairs of stride images, eight opening frames and the three
carried character images. The strap is visible but the collar has a deep shadow and
the hands are still very thin. The R16 archives are now in applied/. E2E awaits O1.3.

### Earlier checkout history

R12 ran on `overnight/gta-lisbon-dec12-r12` from R9 `c6582a0`. The interrupted R10
carry (`r10.patch` plus `r10_untracked.tgz`) was applied with `git apply --3way` and
extracted at the worktree root on 12 Dec; it contains the F5 people/movement pass and
its audit evidence. The primary generated pack had only 2,116 tiles, so R12 synchronized
the read-only R8 generated Lisbon output instead, restoring the 2,132-tile manifest with
the 20-tile Almada extension and four edge replacements. No other worktree was edited.

## Current build

Enter starts a new game at Praça do Comércio. Collect the envelope by the arch and look
west along the kerb for the turquoise hatchback. E enters or leaves, W accelerates, Space
brakes, Esc opens the menu and M opens the map. The goal is the print shop in Chiado.
The title, pause, controls, story and job text support English and European Portuguese.

- [G1 through R6](history/lisbon-g1-r6.md) covers the original city, world pipeline, gameplay,
  player, police and previous graphics work.
- [C1 through C12](history/lisbon-r7.md) covers the Praça, landmarks, HUD, onboarding, traffic,
  police, missions and interiors. [R8 audit captures](screenshots/r8/) include the first mission,
  driving, night rain and the original signal obstruction.
- [C13 performance](history/lisbon-performance.md) records the hardware, commands, limitations,
  before and after counts and memory diagnostics. [Canvas replay at 12×](screenshots/r8/c13/drive-12x.webm).
  Peak frame interval fell from 133.3 to 49.9 ms in the recorded closed-road benchmark.
  The final 30-minute soak passed. The M4 and CPU throttling do not certify an older laptop.

## How to run the game

```sh
npm ci
npx playwright install chromium
# Generated Lisbon data is gitignored. Clone it from the primary checkout (APFS clone, no copy cost):
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/lisbon public/
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/world public/
# Extend an older base pack before the first build (requires access to OSM and Copernicus).
npm run world:almada
npm run dev
```

Open [LISBOA](http://127.0.0.1:5173/) to play. `/?world=lisbon` enters the city directly,
`/?world=lisbon&qa=1` exposes developer controls and `/?world=fixture` opens the test scene.
Dev, `npm run preview` after a build, and the QA tools use `127.0.0.1:5173`. The address stays fixed when Vite encounters a port
conflict. To run smoke while the game is already serving
from this checkout, set `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173`.

Checks (all must pass before a commit): `npm run lint`, `npm run format:check`, `npm run build`,
`npm test`, `npm run smoke`, `npm run smoke -- --lisbon`, `npm run smoke -- --bica`.

Run `npm run test:e2e` with the port free. It owns a Vite server. The remaining probes use
the existing server. Keep source files unchanged during playthroughs to avoid Vite reloads.

```sh
node tools/play/interiors.mjs .cache/play/interiors
node tools/play/jobs.mjs .cache/play/jobs
node tools/play/chase.mjs .cache/play/chase
node tools/play/polish.mjs .cache/play/polish
node tools/play/quality.mjs
node tools/play/camera-clearance.mjs .cache/play/camera
```

[Browser tools and QA reference](history/lisbon-tools.md). The optional `--quick` flag on
polish omits the long coastal drive. The drive uses `qa=1&traffic=0` for repeatability.
Earlier gameplay checks and the separate five-star pursuit use live traffic.

## Goals

| Goal                       | State | Commit    |
| -------------------------- | ----- | --------- |
| G1 Baseline and play audit | done  | `bf97ec7` |
| G2 Landmarks               | done  | `cdde6f8` |
| G3 Lisbon character        | done  | `324bef4` |
| G4 Driving feel            | done  | `9d63a73` |
| G5 On foot                 | done  | `416513e` |
| G6 Traffic and NPC life    | done  | `3a5a876` |
| G7 Police and wanted       | done  | `d38849f` |
| G8 Missions and story      | done  | `5fc748b` |
| G9 HUD and UI              | done  | `0df7e2b` |
| G10 Audio                  | done  | `cfbd177` |
| G11 Performance            | done  | `a2aacce` |
| G12 Polish                 | done  | `bccd4a4` |

### One-shot goals

| Goal      | State                       | Commit    | Evidence                                                    |
| --------- | --------------------------- | --------- | ----------------------------------------------------------- |
| R16 carry | Verified                    | `b30ba81` | [F9.4 portrait](screenshots/r16/player/realism-review.json) |
| O0.1      | Awaiting Dec 11 integration | —         | Full gate, fixed views and tier measurements pending        |

### Review fixes

| Goal                                     | State | Commit    |
| ---------------------------------------- | ----- | --------- |
| C1 False "Recovered the car" at Praça    | done  | `bff0f6b` |
| C2 Living Praça do Comércio              | done  | `8e25e1f` |
| C3 Ground and calçada readability        | done  | `9a8abb9` |
| C4 Landmarks at the spawn                | done  | `2e08afd` |
| C5 Arcades, façades and light            | done  | `b6961c2` |
| C6 Characters and reactions              | done  | `1aa51ec` |
| C7 HUD cleanup                           | done  | `930c691` |
| C8 Onboarding and first ten minutes      | done  | `7cfe4da` |
| C9 Living city systems                   | done  | `76839b7` |
| C10 Deeper crime and police play         | done  | `0d291fe` |
| C11 More missions and side activities    | done  | `728c2ad` |
| C12 Interiors and enterable places       | done  | `6de9f64` |
| C13 Laptop performance                   | done  | `b57d5a1` |
| C14 Codebase health                      | done  | `87d4d2a` |
| D1 Driving camera clearance              | done  | `97f8e37` |
| D2 Night and vehicle lighting            | done  | `b543c73` |
| D3 Belém waterfront and tower base       | done  | `5d307b1` |
| D4 Vehicles and characters               | done  | `c90e647` |
| D5 Street life                           | done  | `4902d31` |
| D6 Safe landings and first drive         | done  | `773554a` |
| D7 Low Tide and the noticeboard          | done  | `cfc2ff5` |
| D8 Neighbourhood services                | done  | `bb47a40` |
| D9 Daylight and weather                  | done  | `6303df4` |
| D10 Radio and district sound             | done  | `236d0c1` |
| D11 The Almada approach                  | done  | `8dde59e` |
| D12 Controls, captions and accessibility | done  | `ad1c403` |
| D13 Offline build and cinematic capture  | done  | `4d57136` |
| D14 Browser playthrough                  | done  | `0cabbaa` |
| D3+ Belém street life                    | done  | `78b06d2` |
| D4+ Fleet and driving views              | done  | `11640cf` |
| E1 Shared rails on the 28E               | done  | `06fc339` |
| E2 Remapped actions in play              | done  | `5f4ca8b` |
| E3 Tagus ferry and bow view              | done  | `6cf3364` |
| E4 Quays and bridge checkpoints          | done  | `42a0679` |
| E5 Open water at the map edge            | done  | `9a45f05` |
| E6 Terminal Fluvial de Cacilhas          | done  | `836144e` |
| E7 Cinematic rendering default           | done  | `a0b5be3` |
| E8 Realistic visual transformation       | done  | `33017b2` |

## C14 runtime structure

`src/main.ts` owns the frame loop and input. `src/game/runtime.ts` builds the live city
or fixture and returns the shared services. Read mutable vehicle, ride and streaming state
through `runtime.play` so a car change or teleport remains visible to every subsystem.
The code in `src/game/` now separates display settings, camera, street sounds, car access,
mission travel, police radar, outcomes, recovery, interiors, autopilot and browser QA.

The entry point went from 2,619 to 1,003 lines. Twelve extracted modules range from
27 to 436 lines. The handoff went from 1,787 lines to 147. Historical links now
point into `docs/history/`. No zz-debug test was present. Three fixture-only implementations
of mission progress, pedestrian movement and road lookup were removed. Their contract
tests now exercise the real game systems. Keep the fixture player, car and terrain
because the browser smokes use them.

The old polish script still waited for a pre-C8 button. It now starts Dispatch at Dawn
from the title, takes the envelope on foot, enters the starter by the kerb, accelerates and
brakes with real input. It stages the last street in Chiado before walking into the delivery
trigger. The HUD script now visits Missions on the way to Settings using the gamepad.

[C14 evidence](screenshots/r8/c14/) includes the pickup, café, tram, chase, Portuguese
settings, weather and arrival. All three interiors passed. Jobs restored ten completions
and €735. A five-star pursuit ended after 54 s in Alfama and the repaint test passed.
Full polish delivered for €75, tested a witnessed offence, escape, rain and intentional
fall-through, then reached Belém with zero drive recoveries and full integrity over
1,181 samples. The arrival cuts over a verge. This test checks continuity only.
Lint, formatting, build, 858 unit passes (one skipped), 4 E2E passes (two gated) and all smokes passed
(1,632/369/406 frames). The controller and PT settings survived reload.

## D1 driving camera

The requested Baixa point (−60, −250) is inside a building. The safe landing was
(−51.95, −223.83), facing along the cross street. A signal at (−57.418, −222.173)
was just 1.4 m from the eye. The apparent large red polygon was its lens.
The wall and terrain boom now has a separate visibility check. A tapered box from
the eye to the car masks individual signals, lenses, street lights, trees, Praça
furniture and fitted door signs during the draw. Transforms return before simulation.
This can pop a prop out briefly. It does not change traffic or collision physics.

[Before](screenshots/r8/d1/before.jpg), [after](screenshots/r8/d1/after.jpg),
[five stars](screenshots/r8/d1/pursuit.jpg), [4× canvas recording](screenshots/r8/d1/streets-4x.webm)
and [frame counts](screenshots/r8/d1/results.json). The pursuit used live traffic.
The three timed drives used empty roads with a separate start per street. Rua do Ouro
is Rua Áurea in the graph. The QA probe tests camera height, solid walls, visible prop
bounds, the centre ray and car projection. It does not measure pixel coverage or
occlusion by other moving vehicles.

Across 4,443 frames over approximately 1,083 m, the audit reported zero inside,
obstructed, off-screen or missed frames and zero recoveries. It masked props on
156 frames on Prata and 283 on Ouro. Lint, formatting, build, 862 unit tests
(one skipped), four end-to-end tests (two gated) and fixture, Lisbon and Bica
smokes passed with 1,613, 278 and 684 frames respectively.

## D2 night and vehicle lighting

Night lighting no longer uses additive ground discs. A 256×256 texel field (1 m per texel,
two channels for warmth and street height) is baked around the camera from the lamps on loaded
near tiles. Roads, terrain and façades sample it in their existing shaders; the strongest local
lamp wins rather than summing overlapping sources into white. The fill hemisphere is warmer at
sunset and cooler after dark. Where the municipal lamp inventory leaves a mapped central street
dark, original bracket lanterns are fitted to real walls that face a parallel ground-level street,
kept 18 m apart and 14 m from mapped poles. This is a lighting approximation: it has no per-lamp
shadows, and traffic headlights use lamp meshes rather than projecting individual road beams.

The player's car combines one low-intensity physical spot with an analytical dipped-beam footprint
in the road shader. Parked owned vehicles now keep their lamps dark. Car headlamps and tail lamps
sit in dark housings with original segmented clusters. The tail lens shader needed UVs, but the
vehicle merge silently discarded them; `mergeByMaterial` now preserves UVs for that material and
the regression test inspects the merged geometry. Unoccupied rank vehicles no longer shine their
headlamps simply because it is night.

[Before and after evidence](screenshots/r8/d2/) includes Praça do Comércio, Rua Augusta, Baixa,
Alfama and Belém at 20:30 and 23:00, plus [tail](screenshots/r8/d2/after/tail-close.jpg) and
[headlamp](screenshots/r8/d2/after/front-close.jpg) close-ups. The matched probe
([results](screenshots/r8/d2/after/lighting.json)) held 59–60 fps at Balanced on the Apple GPU;
p95 was 16.7–16.8 ms in every pose. Night draw calls were 77–202 and triangles 93k–420k depending
on district. Lint, formatting, build and 867 unit tests (one skipped) passed. Fixture, Lisbon and
Bica smokes passed with 1,800, 569 and 1,169 frames and zero browser errors; four Playwright
end-to-end tests passed with two gated skips.

## D3 Belém waterfront and tower grounding

The tower no longer stands over a grass lens and open water. A continuous original masonry
apron follows the surveyed OSM ring, with deeper wave-washed footings under both the bastion
and the tower block. The real access footway (`way/118490306`, ODbL) is rebuilt as a pale
stone bridge on that exact alignment, with individual piers, low parapets, a landing and a
small plinth doorway. This is grounding and access scenery, not a tower interior; enterable
monument interiors remain later interaction work.

Belém now has an afternoon tourist demand curve. More importantly, the walk-network builder
accepts the shore predicate and treats ground-level pedestrian paths within about 16 m of
water as promenades, rather than reserving that status for Rua Augusta. The existing extra
pavement population is therefore distributed along the Tagus footpaths. In the browser QA
probe at 15:00 there were 152 pedestrians in the active Belém tiles, 38 of them in the
waterfront rectangle, against one visible person in the before view. The crowd remains a
streamed-street simulation rather than monument visitors on a walkable tower deck.

[Before and after evidence](screenshots/r8/d3/) includes the empty shore, the former floating
base, the stone access bridge and the active promenade. The matched daylight probe
([results](screenshots/r8/d3/after/performance.json)) held 60 fps at Balanced on the Apple M4;
Belém cost 65 draw calls and about 98k triangles with the crowd active. Lint, formatting,
build and 872 unit tests (one skipped) passed. Fixture, Lisbon and Bica smokes passed with
1,774, 476 and 874 frames and zero browser errors; four Playwright end-to-end tests passed
with two gated skips.

## D4 vehicles and characters

Enclosed traffic cars are no longer empty. Hatchbacks, sedans, taxis and police cars have an
original dashboard, seats, a left-hand driving position, steering wheel and two simplified
occupants behind translucent glazing. Traffic spawns occupied; owned parked cars start empty,
the player's current car shows occupants only while driven, and the Praça parked-car baker now
respects visibility through a parent group. The hatchback also gained a roof-edge high brake
lamp, tailgate seams and an exhaust, while pedestrians gained an occasional original cap variant
inside the same instanced crowd draw.

[Evidence](screenshots/r8/d4/) keeps the previous Praça view for comparison and adds close side,
front and rear views. The close chase view remains at 60 fps in the game HUD. The full hatchback
visual is 4,552 triangles, still under its 5,000-triangle budget. Lint, formatting, production
build and 874 unit tests (one skipped) passed. Fixture, Lisbon and Bica smokes passed with
1,693, 506 and 979 frames and zero browser errors; four Playwright end-to-end tests passed with
two gated skips.

## D5 Street life

Shop signs, café seating, bicycles, tiled panels, laundry and street furniture follow the rendered walls of Baixa, Chiado, Alfama and Bairro Alto.

Reproduce with `node tools/play/streets.mjs .cache/play/streets`. M4 Metal Balanced 1440 × 900 matched views at Rua Augusta, Garrett, Santiago and Atalaia ran at 60, 60, 59 and 59 fps. Draw calls rose from 140/91/100/126 to 150/98/108/133. Triangles rose from 406051/199845/228782/261078 to 431754/208643/233638/274265. The Salvador view shows laundry. These are visual props with camera clearance, limited to hardware street detail. Four end-to-end checks passed and two were gated. The first Lisbon smoke timed out in aerial view. The isolated rerun passed.

[Browser evidence](screenshots/r8/d5/). Integrated checks passed lint, formatting and build. Vitest recorded 914 passed | 1 skipped (915). Fixture, Lisbon and Bica recorded 1799/492/862 frames with zero console or page errors.

## D6 Safe landings and first drive

Travel and recovery check the car’s footprint against props, buildings, trees and static colliders. The tutorial points towards the starter car and the time selector follows URL and clock changes.

Run `node tools/play/starter.mjs` and `node tools/play/placement.mjs`. A fresh profile used Enter, movement keys, E, throttle and brake, then M, a Chiado waypoint click and T to deliver the envelope for €75 with zero errors or recoveries. Direct QA keeps the nearby smoke-test hatchback. New game parks at (−40.93, −61.89). Portas do Sol landed at (525.3, −517.46) with four contacts and drove free after both travel and recovery. The hour checks cover 23, 20.5, 8 and 15. The final narrow-road correction passed the targeted tests and all three interior visits.

[Browser evidence](screenshots/r8/d6/). Integrated checks passed lint, formatting and build. Vitest recorded 935 passed (935). Fixture, Lisbon and Bica recorded 1758/358/994 frames with zero console or page errors.

## D7 Low Tide and the noticeboard

Six Low Tide missions link the river, Belém and the hill districts. Choose two handoffs, follow the story on 28E and photograph the launch from the ferry. The board supports unlocks, replay, introductions and chapter rewards.

Use the board near (−19, 26), the pause menu or J at a job marker. Run `node tools/play/low-tide.mjs`, `node tools/play/story.mjs` and `node tools/play/jobs.mjs`. The six chapters, both choice prompts, moving ferry photo, 28E, bilingual menus and save/replay passed. Replay kept €1,050. The original eight chapters and ten jobs also passed, with €1,265 and €735 saved respectively. These probes advance scheduled services and stage objectives using QA travel. A New Coat still accepts losing heat without buying paint.

[Browser evidence](screenshots/r8/d7/). Integrated checks passed lint, formatting and build. Vitest recorded 936 passed (936). Fixture, Lisbon and Bica recorded 1772/393/894 frames with zero console or page errors.

## D8 Neighbourhood services

Press P for Inês, GPS contacts, gigs and a one-car garage. Visit the tasca, tailor, newsstand and mechanic with F. Register a stopped civilian car, including a stolen one, or buy a hatchback for €60.

`node tools/play/neighbourhood.mjs` enters and leaves four fitted shops, routes to a photo, earns €12 and shares €4 in musician tips. Repeat claims were blocked. With €100 QA starting funds, the €60 car, €25 tune and €5 paint left €26. Save/load restored the jacket, finish and tuned delivery with four tyres grounded. Photos use a proximity check and C. The garage stores one small civilian vehicle and tuning takes effect on collection.

[Browser evidence](screenshots/r8/d8/). Integrated checks passed lint, formatting and build. Vitest recorded 939 passed (939). Fixture, Lisbon and Bica recorded 1463/435/442 frames with zero console or page errors.

## D9 Daylight and weather

Automatic weather cycles through clear spells, haze, rain, a storm and Tagus fog. Rain thins foot traffic, brings out umbrellas and activates windscreen wipers and lights.

The [30-minute run](screenshots/r8/d9/README.md) recorded 1,806.6 seconds of real time at 59.78 fps on M4 Metal Balanced, with no browser errors. The storm frame recorded 41 open umbrellas and three blades. Run `node tools/play/weather.mjs .cache/play/weather --seconds=1800`. The [12× video](screenshots/r8/d9/time-lapse.webm) contains only the game canvas. QA defaults to clear unless `weather=auto` is supplied. The hour setting shifts daylight independently of the repeating forecast. The shared settings schema is included here. Standalone checkouts of D6 through D8 lack that schema for the binding tests. The D9 index now compiles independently.

[Browser evidence](screenshots/r8/d9/). Integrated checks passed lint, formatting and build. Vitest recorded 947 passed (947). Fixture, Lisbon and Bica recorded 1643/194/402 frames with zero console or page errors.

## D10 Radio and district sound

Costa Lenta and Pátio join the three original stations. Five mixer controls cover ambience, music and effects. Police dispatch has English and Portuguese captions.

`node tools/play/audio.mjs` verified five stations, manual audio activation, keyboard volume controls, dispatch captions in both locales and continuous crossfades without browser errors. The browser check used one audio context after a gesture and none before it. The complete words appear in captions. Spoken dispatch is synthesised and stylised. The mixer and remapping controls share the settings UI.

[Browser evidence](screenshots/r8/d10/). Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1132/123/516 frames with zero console or page errors.

## D11 The Almada approach

The 25 de Abril bridge continues onto mapped roads in Almada. Cristo Rei stands on the Copernicus hillside. Supplemental routing connects both banks.

`npm run world:almada` replaces four edge tiles and adds sixteen, for 2,132 tiles spanning the original city plus a corridor at x −3750…−2750, z 3000…4250. The abutment meets the deck at 71.88 m. A 55 m terrain ring estimates ground under the monument, avoiding the statue in the surface model. This covers the bridge approach, not the whole municipality.

`node tools/play/almada.mjs .cache/play/almada` recorded the [closed-road crossing](screenshots/r8/d11/crossing.webm) with the physics car from z −74.78 to 3446.84. Across 10,621 frames including 9,631 on the deck, at least two wheels stayed in contact. Zero recoveries or browser errors. The follow-up `--short` GPS check returned a 309-point, 8,654.1 m route to Rossio.

[Browser evidence](screenshots/r8/d11/). Integrated checks passed lint, formatting and build. Vitest recorded 947 passed (947). Fixture, Lisbon and Bica recorded 1001/354/411 frames with zero console or page errors.

## D12 Controls, captions and accessibility

Settings now support remapping, stick swap, sensitivity, invert, text scale, motion and shake controls, high-contrast symbols and captions in English and European Portuguese.

`node tools/play/accessibility.mjs docs/screenshots/r8/d12` and `node tools/play/hud.mjs` passed. The remapped I key and simulated left bumper moved the player from z 34 to 30.89 then 27.87. O opened the phone. The probe checked reset, Portuguese labels, weather selections and 125% type with no browser errors. Translation tests cover settings, actions, onboarding and radar symbols. Incidental world text is not exhaustively audited. A physical controller remains untested.

[Browser evidence](screenshots/r8/d12/). Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1331/183/497 frames with zero console or page errors.

## D13 Offline build and cinematic capture

The first launch recommends a graphics setting. The static production build includes the generated terrain, route graph and simulation files. `npm run capture` records one minute from the game canvas.

`npm run build` then `node tools/play/offline.mjs docs/screenshots/r8/d13` opened a production preview on port 5173. With off-origin requests blocked, the title recommended Balanced. New game, walking and the map loaded 158 local files, with no external requests or errors. `npm run perf:budget -- --strict --skip-build --gpu` passed on the M4 at 60 fps, 257 ms cold start, 9 draws and 828 triangles on the **fixture**. The report identifies the pre-commit HEAD of the integrated build. City figures are recorded separately.

`npm run capture -- .cache/r8/capture.webm` produced a 59.998 s VP8 WebM, 1,799 frames at 1600 × 900. Seeking to 53 s worked. The [contact sheet](screenshots/r8/d13/capture-grid.jpg) samples the silent game canvas. Without FFmpeg, the script retains the browser’s unindexed stream.

[Browser evidence](screenshots/r8/d13/). Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1176/150/307 frames with zero console or page errors.

## D14 Browser playthrough

`npm run playthrough` runs six fresh Chromium sessions and writes a [one-page report](screenshots/r8/d14/report.txt). The route and aerial Playwright checks now load real Lisbon data.

With generated packs installed, run `npm ci`, `npx playwright install chromium` and `npm run playthrough`. An existing game at 127.0.0.1:5173 is reused. Otherwise the command opens and closes its own Vite server. Default output is `test-results/playthrough/`.

All six passed in 1,217 seconds. Enter, walking, E and driving used real controls. A map click and T completed Dispatch at Dawn (€75). The five-star pursuit ended after 54 s in hiding. Café, safe house, garage and the accelerated Cacilhas ferry passed. The closed-road physics drive covered 6,548 m with no recovery, p99 16.8 ms, one zero-contact sample and a 100 ms worst frame during concurrent checks. Eight city stops over 617 seconds recorded zero failures or page errors. The longest stationary traffic sample was 38 s and the longest pedestrian hold was 10 s. All six Playwright e2e tests passed without skips.

[Browser evidence](screenshots/r8/d14/). Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1409/280/449 frames with zero console or page errors.

## D3+ Belém street life

The waterfront now includes the Forno da Rosa counter and terrace, a pastry queue, a 15E shelter, runners, cyclists and evening promenade lamps.

`node tools/play/belem-life.mjs` checked nine views on the M4 at 59–60 fps with no browser errors. At 15:00 the plan added 12 café customers, seven at the shelter, seven runners and four cyclists to the existing promenade. Rain produced twenty umbrellas. The shelter is scenery. Boarding is available on the 28E. All 28 focused tests passed.

[Browser evidence](screenshots/r8/belem-life/). Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1326/336/955 frames with zero console or page errors.

## D4+ Fleet and driving views

A boxy saloon joins the compact fleet. Paint and body style persist in the garage. Scooter and tuk-tuk owners stay seated when driving. The chase camera clears the bus roof. Crowd photographers now grip a landscape phone with both hands.

`node tools/play/fleet.mjs` rendered [eight vehicles](screenshots/r8/fleet/fleet.jpg) and [18 poses](screenshots/r8/fleet/poses.jpg). Occupied hatchback and saloon each took 24 close draws, with 4,540 and 4,552 triangles respectively. `node tools/play/drive-fleet.mjs` staged each vehicle in Baixa with `qa=1&vehicle=…`, then drove using W. All eight kept wheel contact, with zero recoveries and browser errors. The [photographer close-ups](screenshots/r8/fleet/photo.jpg) show the handset, grip, screen, brows and expression. A photo pose uses one draw and 1,440 triangles. All 68 focused vehicle tests passed.

[Browser evidence](screenshots/r8/fleet/). Integrated checks passed lint, formatting and build. Vitest recorded 952 passed (952). Fixture, Lisbon and Bica recorded 775/203/582 frames with zero console or page errors.

## E1 Shared rails on the 28E

Trams now wait outside occupied single track, reversing loops and crossing points. The existing slow fallback for blocked road traffic cannot bypass these limits.

A three-hour replay of six production trams at 0.1 s per step originally found 112 overlapping pairs of bodies across sampled frames, first at 325.2 s. The new limits produced no overlaps and a longest standstill of 34 s on the same route. A separate six-hour simulation injected parked cars and temporary obstructions. All six trams passed seven laps with no overlap. The optional `LISBOA_TRANSIT_SOAK=1 npx vitest run src/transit/lisbon src/ai/peds` ran 33 tests. Ordinary tests retain the shorter full-loop regression. The limits are specific to this route and assume the seam is clear of crossings. All six Low Tide missions and the replay passed again in Chromium with €1,050 retained. All six e2e scenarios passed.

[Browser evidence](screenshots/r8/e1/). Integrated checks passed lint, formatting and build. Vitest recorded 952 passed (952). Fixture, Lisbon and Bica recorded 865/162/533 frames with zero console or page errors.

## E2 Remapped actions in play

Shop, mission, phone and travel notices now follow the saved keyboard bindings. Remapped pause controls also resume play.

`node tools/play/neighbourhood.mjs .cache/play/services --remap` swapped C and P, moved the map to U and selected Portuguese. The assignment, waypoint and garage prompts reflected the new keys. The service run with remapping and the default run both finished with €26, a saved jacket and four grounded tyres. `node tools/play/accessibility.mjs` checked K and a virtual stick button for pause and resume, including holding the button through both transitions. Standard menu confirmation and directional controls remain available. Twelve focused tests and all six browser e2e scenarios passed.

[Browser evidence](screenshots/r8/e2/). Integrated checks passed lint, formatting and build. Vitest recorded 954 passed (954). Fixture, Lisbon and Bica recorded 750/234/831 frames with zero console or page errors.

## E3 Tagus ferry and bow view

The Tagus fleet now has two decks, seating, lit cabins, passengers and an animated wake. Q switches between the bow and an exterior view.

`node tools/play/ferry.mjs docs/screenshots/r8/e3 --views` in Chromium on Apple M4 Metal, 1280×800 Balanced. F boarded at Cais do Sodré. Q switched views twice. After 145 m of sailing, daylight reached 60 fps, p95 16.7 ms, 42 draws and 49,971 triangles. At 23:00 the sample reached 60 fps, p95 16.8 ms, 56 draws and 50,559 triangles. QA advanced the remaining crossing and F disembarked in Cacilhas. No browser errors. `node tools/play/low-tide.mjs` also passed all six chapters and replay, including the yellow launch photograph. Compare [old ferry](screenshots/r8/d14/crossing.jpg) with [day](screenshots/r8/e3/underway.jpg), [night](screenshots/r8/e3/night.jpg), [bow](screenshots/r8/e3/bow.jpg) and [story](screenshots/r8/e3/story.jpg). The Almada arrival is still sparse.

[Browser evidence](screenshots/r8/e3/). Integrated checks passed lint, formatting and build. Vitest recorded 956 passed (956). Fixture, Lisbon and Bica recorded 1732/383/677 frames with zero console or page errors.

## E4 Quays and bridge checkpoints

Ferries board within 30 m of a usable quay. The two scenic loops disclose the return pier in English and Portuguese. Story markers now lead to the quay, and April Crossing places its gates in the southbound carriageway.

`node tools/play/round-trips.mjs docs/screenshots/r8/e4` used Metal Chromium and real F presses at both quays, both offshore turns and both returns, advancing the route clock between stops. No false exit, displacement or browser errors. The earlier Terreiro do Paço and Belém positions snapped away from buildings. Both new positions held after return. [English loop](screenshots/r8/e4/barreiro-offshore.jpg) and [Portuguese loop](screenshots/r8/e4/trafaria-offshore.jpg).

`node tools/play/low-tide.mjs` passed six chapters and replay. `node tools/play/story.mjs` initially stalled on April Crossing. The terrain is only about one metre below the last checkpoint. The old restore put the car underneath the bridge, with zero wheel contacts. Restoring the deck position exposed a second issue with the centre divider. All five gates now sit 5.55 m to its right. The rerun completed all eight chapters (€1,245), including [April Crossing](screenshots/r8/e4/bridge.jpg) with three deck contacts sampled at the last gate and [The Last Ferry](screenshots/r8/e4/cacilhas.jpg). No browser errors. The grass at the offshore cut line still needs correction.

[Browser evidence](screenshots/r8/e4/). Integrated checks passed lint, formatting and build. Vitest recorded 961 passed (961). Fixture, Lisbon and Bica recorded 1302/329/752 frames with zero console or page errors.

## E5 Open water at the map edge

The ferry view and radar agree at the east and south limits of the Tagus. The green terrain strip no longer cuts across either excursion.

`node tools/play/round-trips.mjs docs/screenshots/r8/e5` verified the English and Portuguese runs in Metal Chromium, both F returns and the radar. Compare [east before](screenshots/r8/e4/barreiro-offshore.jpg) and [after](screenshots/r8/e5/barreiro-offshore.jpg), [south before](screenshots/r8/e4/trafaria-offshore.jpg) and [after](screenshots/r8/e5/trafaria-offshore.jpg). The mesh retains one draw per water tile. The radar still allocates a 300 × 300 tile. Tests cover attach, detach, foam mask, rejection of non-rectangular land boundaries and cache reuse. Before the radar change the Cacilhas probe recorded 60/59 fps by day/night at Balanced and 42/56 calls with no errors, and all six E2E cases passed.

[Browser evidence](screenshots/r8/e5/). Integrated checks passed lint, formatting and build. Vitest recorded 966 passed (966). Fixture, Lisbon and Bica recorded 1727/329/770 frames with zero console or page errors.

## E6 Terminal Fluvial de Cacilhas

The Cacilhas ferry now arrives at a paved quay with a covered, walkable route through Terminal Fluvial de Cacilhas to the street.

OpenStreetMap way/39627722 now becomes separate east and west masses before rendering, collision, routing and radar consume it. The fourteen-metre centre is an original procedural concourse: a continuous terrain-following deck, calçada strips, railings, mooring fittings, life rings, blue ironwork, a terracotta roof, tiled waiting walls, timber benches, floodlights and exterior/interior CACILHAS, FERRY and SAÍDA boards. The hall has collision at its furnishings and edges, but none across the passenger line.

`node tools/play/ferry.mjs .cache/r8/e6-final --walk` used real F, W and S input in Metal Chromium. After landing at (−985, 2,150), the player crossed the hall at z 2,160, reached the street at z 2,174, returned to the quay at z 2,150 and reboarded for Cais do Sodré. The recorded x positions stayed between −982.82 and −987.28 and the deck heights between 1.04 and 1.49 m. The same walkthrough passed again against the production preview. Compare [before](screenshots/r8/e6/cacilhas-before.jpg) with [arrival](screenshots/r8/e6/arrival.jpg), [hall](screenshots/r8/e6/hall.jpg), [street](screenshots/r8/e6/street.jpg) and [return](screenshots/r8/e6/return.jpg). Eight fixed day/night inspection views cover the high, quay, water and inland angles. `node tools/play/low-tide.mjs` passed all six chapters and replay, including Parallel Wake, with €1,050 retained.

A production-preview measurement at the quay on Apple M4 Metal, 1280×800 Balanced, held 60 fps at 15:00 and 23:00. p95 was 16.8/16.7 ms, with 72/192 draws and 149,207/163,841 triangles. The night count includes the lit city and vessel visible behind the terminal. The separate ferry crossing measurement also held 60 fps at both hours with no browser errors.

[Browser evidence](screenshots/r8/e6/). Integrated checks passed lint, formatting and build. Vitest recorded 969 passed (969). Fixture, Lisbon and Bica recorded 1782/430/795 frames with zero console or page errors. All six Playwright end-to-end scenarios passed.

## E7 Cinematic rendering default

Cinematic is now the adaptive hardware default rather than a manual showcase mode. The preset enables GTAO, SMAA, higher rendering resolution, bloom/HDR intermediates and PCF soft shadows, with automatic fallback through Balanced to Fast when sustained GPU cost is too high. The output grade gained contrast, saturation and warm shadow tint, and procedural window glass was brightened.

[Browser evidence](screenshots/r8/e7/). Integrated checks passed lint, formatting and build. The full unit suite passed, the Lisbon browser smoke recorded 528 frames with zero console or page errors, and the Cinematic terminal view held 60 fps by day and night on Apple M4.

## E8 Realistic visual transformation

The city presentation received a coordinated procedural realism pass across lighting, atmosphere, materials, vegetation and characters. Shaded streets receive stronger sky and ground bounce; the cinematic grade lifts deep shadows without flattening contrast; clear skies include subtle moving cirrus. Facades have stronger plaster grain, runoff and weathering, denser geometric cornices/sills/balconies and sun-sensitive reflective window glass. Asphalt is now aged bitumen with exposed aggregate, wheel polishing, oil grime, kerbside dust, utility patches and segmented cracks. Calcada joints, basalt setts, stone wear and roughness respond at close range. Trees gained visible woody structure, irregular clustered foliage and per-instance variation; grass uses arched multi-blade tufts with splat-accurate placement and distance culling.

The player was rebuilt as a sculpted skinned avatar with shaped clothing, face, hair, hands, trousers and sneakers. Crowd pedestrians use continuous anatomical limbs, reshaped heads and hair, hands, shoes, clothing and correct phone-grip anchoring while retaining one instanced draw. All art remains procedural/original; no external models or textures were added.

Compare [Rua Augusta](screenshots/r8/e8/augusta-street.png), [Baixa](screenshots/r8/e8/baixa-street.png), [Alfama](screenshots/r8/e8/alfama-street.png), the [player](screenshots/r8/e8/player-front.png) and [crowd](screenshots/r8/e8/pedestrians-close.png). [Performance evidence](screenshots/r8/e8/perf/probe.json) on Apple M4 Metal at 1920x1080 Cinematic recorded 60 fps in Praca, Baixa, Alfama and Belem. p95 was 16.7 ms in every view; draw/triangle counts were 363/1.30m, 353/1.09m, 386/735k and 172/406k respectively, with zero long tasks.

Integrated checks passed lint, formatting and build. Vitest recorded 987 passed (987) in 138 files. Fixture, Lisbon and Bica smokes recorded 1793/501/1001 frames with zero console or page errors. Pedestrian, player, vegetation, grass, terrain and road-material focused suites also passed.

## F1 Realism review and implementation plan (R9)

R9 starts from r8 `fa4c759`; no carry-over patch existed. The generated Lisbon and world packs were copied from the newer r8 worktree cache, including Almada. The fixed-camera harness is `node tools/play/realism-review.mjs docs/screenshots/r9/f1/baseline --size=1920x1080`; it uses `qa=1`, one game canvas screenshot per named view and the same camera positions for later before/after comparisons. The harness cleans only capture-time DOM overlays, so the game continues rendering normally between shots.

The first R9 baseline is [13 canvas views](screenshots/r9/f1/baseline/) with [machine metrics](screenshots/r9/f1/baseline/realism-review.json): Praça, Rua Augusta, Baixa, Alfama, Bica, Belém, Cais do Sodré, crowd, player, golden hour, night, vehicle close-up and storm. Apple M4 Metal at 1920×1080 Cinematic recorded 135–597 draws and 0.48–1.89 M triangles with zero browser errors. Several dense street samples dropped to 47–56 fps while tiles and lighting settled after rapid teleports; r8's steady-state probes were 60 fps, so F7 must separate streaming hitches from sustained rendering cost. The browser still warns that removed `PCFSoftShadowMap` is requested and falls back to PCF shadows.

The game loop was played rather than only staged: title/new game, first drive and Dispatch at Dawn, a witnessed offence and police escape, rain and wet paving, the café/jobs board, safe house sleep/save, garage repaint, ferry boarding, crossing, Terminal Fluvial de Cacilhas walk-through/reboarding, a five-star pursuit escape, and keyboard driving in Baixa, Alfama, Bica and Belém. Evidence is under [play](screenshots/r9/f1/play/), [interiors](screenshots/r9/f1/interiors/), [ferry](screenshots/r9/f1/ferry/), [chase](screenshots/r9/f1/chase/) and [drive](screenshots/r9/f1/drive/). `tools/play/polish.mjs` now selects the exact OpenStreetMap attribution link after the Almada credit added in D11.

Integrated F1 checks passed lint, formatting and build. Vitest recorded 986 passed and 1 skipped (987 total) in 138 files. Against this worktree's dev server, fixture/Lisbon/Bica smokes recorded 1765/378/729 frames with zero console or page errors; the Lisbon smoke includes walking, jumping, driving, traffic, mission save/load, sound, radio, lamps, arch passage, Belém and Monsanto, while the Bica smoke boarded, rode and alighted.

### Ranked realism findings

1. **Tagus edge and water integration is the largest failure.** At [Cais do Sodré](screenshots/r9/f1/baseline/tagus-cais.png) the quay/water junction is abrupt and geometrically implausible, foam is a uniform cyan noise pattern, the water scale is too small for the Tagus, and city/bridge reflections do not anchor vessels or walls.
2. **Buildings remain repetitive extruded miniatures.** [Baixa](screenshots/r9/f1/baseline/baixa-cross.png) and [Rua Augusta](screenshots/r9/f1/baseline/augusta-street.png) have shallow window inserts, repeated balconies and cornices, limited district-specific massing and too little grime/weathering; they read as a scale model rather than stone and plaster buildings.
3. **Ground planes are too clean, broad and empty.** The [Praça](screenshots/r9/f1/baseline/praca-overview.png) is a pale vacant expanse; streets lack believable kerb build-up, drains, patches, oil, tyre polish, puddles, litter, bins, bollards, signs and enough calçada scale variation.
4. **Vehicles are toys.** The [player car](screenshots/r9/f1/baseline/vehicle-close.png) has flat saturated paint, slab sides, simplified wheels, little glass depth, no convincing interior or panel gaps, and lighting equipment that reads as stickers.
5. **Vegetation is broccoli.** [Alfama](screenshots/r9/f1/baseline/alfama-lane.png) shows repeated lollipop trunks and clustered saturated foliage masses, with little species, branch, silhouette or seasonal variation.
6. **The sky exposes its procedural construction.** Parallel cirrus bands repeat across several views, distant haze is too weak over the city and Tagus, and clouds do not yet modulate light convincingly.
7. **Lighting and shadowing remain game-like.** Even [golden hour](screenshots/r9/f1/baseline/golden-hour-praca.png) lacks long warm shadows, strong sun/sky separation and atmospheric depth; shaded facades are uniformly lifted, contact shadows are weak, and the PCF fallback warning means the intended shadow filter is not active.
8. **People are present but not yet human.** The [crowd](screenshots/r9/f1/baseline/crowd-close.png) and [player](screenshots/r9/f1/baseline/player-close.png) have improved geometry but stiff poses, limited weight transfer, similar clothing/body proportions, plastic skin/hair and little situational behaviour.
9. **Night is descriptive rather than photographic.** [Rua Augusta at night](screenshots/r9/f1/baseline/night-augusta.png) has lit windows and lamps but not distinct sodium/LED pools, sign spill, deep blue shadows, wet reflections or believable exposure adaptation.
10. **Distant silhouettes and landmarks still read as miniatures.** Belém and the Praça arcades are recognisable but smooth, repetitive and under-detailed; distant rooflines lack terracotta texture, chimneys, dormers, wires and clutter, while the presentation lacks a photographic camera mode for assessment.

### Implementation order

F2 attacks findings 2, 3 and 10 with district facade variation, roofline detail, recessed openings, shopfronts, Lisbon street furniture, wires, road wear and instanced clutter. F3 attacks 6, 7 and 9 with physically plausible Lisbon sun/sky, shadow filtering, exposure, haze, cloud modulation and night/wet lighting. F4 attacks 4, F5 attacks 8, and F6 attacks 1 plus the Cais do Sodré terminal/north-bank approach. F7 then measures and tunes dense streets at Cinematic and lower-end fallbacks; no visual goal counts as complete if M4 Cinematic cannot sustain 60 fps after streaming settles. F8 adds the photographic presentation needed to judge the result, and F9 is a continuing play/polish loop.

## F2 Buildings, streets and rooflines (`385b2be`)

The first construction pass stayed procedural and instanced: the 28E now has a continuous contact wire, sagging span wires, brackets and poles at Lisbon-like spacing, generated around the moving focus with the existing rail mesh. Facade glass is darker inside with view-angle reflection rather than flat cyan; plaster palettes are less plastic and gain broad patch staining and damp. Flat roofs now have gravel, patching and slab seams instead of blank planes. Close rooflines gain instanced chimneys and dormer fronts derived from real facade walls. Most importantly, unmapped gaps in the close urban core no longer default to lawn: they are paved calçada/asphalt unless a real park or landuse polygon says otherwise, correcting the false green square seen in Chiado.

Evidence: compare [the F1/F2 contact sheet](screenshots/r9/f2/comparison.jpg), [Chiado tram wires and corrected paving](screenshots/r9/f2/tram-wires-chiado-clean.png), [Baixa roofscape](screenshots/r9/f2/roofscape-baixa-high.png) and the final [close Baixa street](screenshots/r9/f2/baixa-final-close.png). The full fixed-camera set is under [F2 review](screenshots/r9/f2/review/) with [machine metrics](screenshots/r9/f2/review/realism-review.json). Apple M4 Metal at 1920×1080 Cinematic held 60 fps in 12 of 13 views and 59 fps in the vehicle close-up; p95 remained 16.7–16.8 ms. Draws were 135–596 and triangles 0.48–1.92 M, so the additions did not break the performance budget. The same removed-shadow-map warning remains for F3.

Focused tests cover the overhead-wire geometry, the urban-paving fallback and chimney instancing. Integrated checks passed lint, formatting and build. Vitest recorded 988 passed and 1 skipped (989 total) in 139 files. Fixture/Lisbon/Bica smokes recorded 1592/399/897 frames with zero console or page errors. Known limitations: facade extrusions are still architecturally repetitive, dormers are approximate rather than roof-surface aligned, catenary poles are not yet building-collision aware, and several dense streets still lack enough small clutter.

## F3 Light, sky, weather and atmosphere (`5ee1abd`)

The lighting pass corrected a real renderer fault and rebalanced exposure: Three.js no longer receives the removed `PCFSoftShadowMap` constant, so the browser warning is gone and the intended PCF path is explicit. Direct sun is stronger relative to sky fill, giving facades and ground more separation; the clear Lisbon zenith is deeper while the horizon remains hazier. The old globally parallel cirrus bands were replaced with patched, domain-warped wind streaks. Night ambient blue wash was reduced so sodium lamp pools and lit windows carry more local contrast.

Evidence: compare [F2/F3 light](screenshots/r9/f3/comparison.jpg) and inspect the full [F3 fixed-camera set](screenshots/r9/f3/review/) plus [metrics](screenshots/r9/f3/review/realism-review.json). Apple M4 Metal at 1920×1080 Cinematic held 59–60 fps in daylight/night views; the storm view recorded 56 fps during weather and streaming settle, with p95 16.7–16.8 ms in steady views. Draws were 135–636 and triangles 0.48–1.94 M. Browser errors were zero and the former PCF warning did not recur.

Focused environment, solar, sky and lamp-pool tests passed. Integrated checks passed lint, formatting and build. Vitest recorded 988 passed and 1 skipped (989 total) in 139 files. Fixture/Lisbon/Bica smokes recorded 1704/336/682 frames with zero console or page errors. Remaining lighting limitations: cloud shadows are still not spatially coupled to the cloud deck, storm wetness needs time to accumulate before reflections appear, and night signage does not yet cast independent coloured light.

## F4 Vehicles (`12b9bda`)

The first vehicle material pass made the close car less like a clean toy: procedural road film and stone-chip speckling now concentrates low on the painted shell, glazing is transparent enough to reveal dashboard, seats and occupants, and wheel spokes are recessed steel-wheel detail rather than bright flat chrome. The existing panel seams, lamp clusters, brake/headlight logic, visible interior, damage deformation and suspension motion were retained; physics were untouched.

Evidence: [F4 vehicle close-up](screenshots/r9/f4/vehicle-close.png). The deterministic hatchback visual cost remains 4,540 triangles against the suite's 5,000-triangle budget. Focused vehicle tests passed; lint, formatting and build passed. Vitest recorded 988 passed and 1 skipped (989 total) in 139 files. Fixture/Lisbon/Bica smokes recorded 1704/336/989 frames over 30 s each, with zero console or page errors. Remaining vehicle realism issues: proportions are still deliberately low-poly and the player's teal paint is too saturated; indicators are not yet independent animated lamps; dirt does not yet respond to mileage, weather or collision history.

## R10 art review before F5

R9 completed F1–F4. R10 repeated the [fixed cameras](screenshots/r10/audit/fixed/)
with `node tools/play/realism-review.mjs docs/screenshots/r10/audit/fixed --size=1280x720`
and [Belém](screenshots/r10/f5/before/) with `node tools/play/belem-life.mjs docs/screenshots/r10/f5/before`.
Both capture the game in Metal Chromium. Time of day and framing repeat, crowd positions vary.

The [bakery queue](screenshots/r10/f5/before/cafe-15.jpg) looks like a line of shop dummies.
Hands hang clear of cuffs, several sleeves disappear against the body and every customer
holds the same rigid stance. One of the player's jeans legs is green. The [front view](screenshots/r10/audit/fixed/player-close.png)
shows daylight at the shoulders and wrists. Runners kick back too high while the planted
shoe floats. The three people on the tram bench look straight ahead in formation.
Start with connected anatomy, foot contact, weight transfer and individual gestures.

The most serious location error remains the [north quay](screenshots/r10/audit/fixed/tagus-cais.png).
The water cuts straight through residential windows, and white noise covers the whole river.
Fix the terminal footprint and water response in F6. Alfama's hollow treetops and cliff-like
building bases, uniformly empty tables on Rua Augusta and the very bright untextured
interior walls are good F9 targets. [Night rain](screenshots/r10/audit/polish/rain-and-lamps.png)
reads well at lamp height but the pavement returns little more than a soft glow.

## F5 People and movement

[Opening and night rain](screenshots/r10/audit/polish/), [interiors](screenshots/r10/audit/interiors/),
[ferry](screenshots/r10/audit/ferry/), [pursuit](screenshots/r10/audit/chase/) and
[district drives](screenshots/r10/audit/drive/) were replayed on the inherited build.
The opening delivered Dispatch at Dawn for €75 after staging the last approach. Three units
responded to five stars. The search ended after 63 seconds in Alfama and the repaint also
worked. The café, safe house, Cacilhas landing, walk to the street and reboarding passed.
The first Bica input reached a wall after two metres. Starting at (−843, −246)
with heading 2.81 instead, W drove [25 m downhill](screenshots/r10/audit/drive/bica-descent.png)
at 60 fps, ending at 15.61 m/s. The [side-on walking and sprint captures](screenshots/r10/f5/stride/)
caught a backward lean. After correcting the pitch, a rig test checks forward lean and the
support ankle in world space.

Compare the [bakery before](screenshots/r10/f5/before/cafe-15.jpg) and
[after](screenshots/r10/f5/after/cafe-15.jpg), [stop before](screenshots/r10/f5/before/stop-15.jpg)
and [after](screenshots/r10/f5/after/stop-15.jpg), and [player before](screenshots/r10/audit/fixed/player-close.png)
and [after](screenshots/r10/f5/portraits/player-close.png). The player's jacket used authoring
order to recolour a mesh sorted by material. Its indices now target the cloth group. Reversing
descending contour rings restores outward-facing arms and legs. The crowd uses one animated
draw and one shared contact-shadow draw, plus umbrellas in rain. Phone users look down,
seated visitors talk and others glance around while waiting. The gait solver tracks stride
distance, counter-swings arms and plants each foot on level ground. Five tests reconstruct
ankle paths from hip and knee angles. Abrupt turns, acceleration and uneven slopes still
lack terrain-aware foot placement.

Run against this checkout with port 5173 free. For an alternate Vite port set both origin
variables below to that port. The E2E suite currently requires 5173.

```sh
export LISBOA_ORIGIN=http://127.0.0.1:5173 LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173
export LISBOA_E2E_ORIGIN=$LISBOA_ORIGIN LISBOA_NO_HMR=1
node tools/play/polish.mjs .cache/play/opening --quick
node tools/play/interiors.mjs .cache/play/interiors
node tools/play/ferry.mjs .cache/play/ferry --walk
node tools/play/chase.mjs .cache/play/chase
node tools/play/belem-life.mjs .cache/play/people
node tools/play/stride.mjs .cache/play/stride
LISBOA_QUERY='&qa=1' node tools/play/drive-audit.mjs .cache/play/stride '[{"name":"bica-descent","x":-843,"z":-246,"heading":2.81,"drive":true,"keys":[["KeyW",2950]]}]'
node tools/play/realism-review.mjs .cache/play/portraits --only=player-close,crowd-close --size=1280x720
node tools/play/realism-review.mjs .cache/play/cinematic --districts --metrics-only
for gfx in balanced fast; do
  node tools/play/realism-review.mjs .cache/play/$gfx --gfx=$gfx --size=960x540 --districts --metrics-only
done
```

R12 verified the carry on its own 5183 server because the older R8 server still owns 5173.
For the F5 carry, `npm run lint`, `npm run format:check` and `npm run build` passed. Vitest recorded 994
passed and 1 skipped (995 total) in 140 files. Fixture/Lisbon/Bica smokes recorded
1796/479/789 frames over 30 s with zero console or page errors. The stride probe hit both
walk and sprint gates; [Belém life](screenshots/r12/f5/people/belem-life.json) held 59–60 fps
and found the cafe, stop, promenade and umbrella actors. [Portrait metrics](screenshots/r12/f5/portraits/realism-review.json)
held 60 fps at 1280×720 Cinematic. [Cinematic](screenshots/r12/f5/cinematic/realism-review.json),
[Balanced](screenshots/r12/f5/balanced/realism-review.json) and [Fast](screenshots/r12/f5/fast/realism-review.json)
district metrics all held 60 fps on Apple M4; Cinematic at 1920×1080 recorded p95 16.7–16.8 ms,
79–265 draws and 0.24–0.92 M triangles across Praça, Baixa, Alfama, Bica and Belém.
After F6, lint, format:check and build passed again; Vitest recorded 997 passed and 1
skipped (998 total) in 141 files. Fixture/Lisbon/Bica smokes recorded 1800/480/883 frames
over 30 s with zero console or page errors. `npm run test:e2e` was not run because its
configuration hard-codes the occupied 5173 port; running it there would test the older checkout.

## F6 Tagus water, ferry approach and Cais do Sodré (`15703c6`)

The north-bank terminal no longer uses the mapped transportation footprint as a housing
extrusion. `src/world/landmarks/lisbon/cais-do-sodre.ts` replaces the whole pier footprint
with an original procedural stone quay, two low transport halls, a glazed central
concourse, canopy, ticket readers, benches, signs, rails, gangway and pontoon. The source
footprint is split seam-safely before collision/routing, then removed from generic massing;
ferry-terminal vertices also carry a bare-facade attribute so domestic windows cannot be
painted across transport sheds. The landing moved from the old in-building point at
(-801, 269) to the open gangway at (-801, 326), and the Low Tide quay objective uses the
same point. Boarding now rejects positions physically inside a berthed ferry hull even
when the hull lies inside the broad quay-access radius.

Tagus shading remains one opaque water draw per water-bearing chunk. The wave frequencies
were broadened for river scale, high-frequency sun glitter now fades with camera distance,
cloud reflections are less marbled, shoreline foam is broken into lace-like bands, and the
shader adds cheap analytic waterfront streaks plus a chopped red/night-light reflection
around the 25 de Abril centreline. This is not a planar scene reflection; it is an artful
approximation within the existing performance budget. Static elevated-deck support now
raycasts all deck colliders once when any conservative bounds match, fixing overlapping
gangway/pontoon misses, and teleport landing can use an already-loaded elevated deck over
a riverbed.

Evidence: [tagus-cais](screenshots/r12/f6/tagus-cais.png) is the fixed R10 waterline camera,
[terminal-water](screenshots/r12/f6/terminal-water.png),
[terminal-concourse](screenshots/r12/f6/terminal-concourse.png) and
[terminal-gangway](screenshots/r12/f6/terminal-gangway.png) are the repeatable terminal
views. The fixed Cinematic view held 60 fps on Apple M4 at 1280x720, p95 16.8 ms, 174
draws and 500,516 triangles with zero console/page errors. `tools/play/cais-terminal.mjs`
warmed the landmark physics at the landward door, then stood at y 1.135 in the concourse
and y 1.235 on the gangway, found the Cais do Sodré-Cacilhas offer at the gangway, and
found no residual way/39658869 generic building pieces. Focused Vitest coverage passed
43/43 across the terminal, boarding, story and Low Tide tests. The pontoon is the visual
berth extension; the supported boarding proof is the gangway at (-801, 326).

## F7 Performance scaling and dense streets

The quality preset now scales the Lisbon streaming radius and LOD0 radius as well as
post-processing. Cinematic keeps the existing 920/1180/340 m budgets. Balanced uses
790/1010/285 m and Fast uses 650/850/230 m, so lower tiers stream less distant geometry
and convert dense streets to impostors sooner. Dynamic resolution remains the first
response to transient frame pressure.

Evidence: [Cinematic](screenshots/r12/f7/cinematic.json), [Balanced](screenshots/r12/f7/balanced.json)
and [Fast](screenshots/r12/f7/fast.json). At 1920x1080 Cinematic on Apple M4 every fixed
district view held 60 fps with p95 16.7-16.8 ms, 79-267 draws and 0.24-0.94 M triangles.
At 960x540 Balanced held 60 fps with 54-220 draws and 0.23-0.88 M triangles. Fast held
59-60 fps with 73-181 draws and 0.27-0.82 M triangles; before tuning Fast reached 244
draws and 0.94 M triangles at the Praça, so the densest measured view fell by 26% in
draws and 13% in triangles while Alfama fell 28%/24%. No visual pop-in was accepted in
the close fixed views; the tradeoff is shorter distant skyline persistence on Fast.
Gates: lint, format:check, build, 997 passed plus one skipped unit test, and
fixture/Lisbon/Bica smokes at 1800/418/906 frames with zero errors.

## F8 Cinematic photo mode and smooth chase camera (`25c2cde`)

Photo mode is now a first-class photographic camera rather than the existing mission-only
job-photo event. **O** enters it during play. The camera starts from the current view (or,
when no rendered camera pose exists yet, just behind the player) and can fly freely with
WASD, rise/fall on E/Q, drag look, Shift fast movement and a 28-85 mm-equivalent lens
control. The in-game panel exposes time, weather, focus distance, depth of field and lens,
and can be hidden with H or its button. O/Esc exits and restores the prior gameplay camera
override; while composing, player/vehicle controls are suppressed and the simulation clock
is frozen, then time resumes normally on exit. **C** or the Capture button writes a PNG
through the canvas path used by the game, so captures retain the game's tone mapping but
omit interface chrome. The small OpenStreetMap attribution remains visible in the page and
is not hidden by photo-mode CSS.

Depth of field uses the existing scene depth produced by the normal render, not a second
scene render. A single full-screen depth-copy pass copies that depth before any composer
buffer swap; the adapted Bokeh pass samples the copy. This keeps instanced/skinning poses
correct and avoids the feedback loop and duplicate scene cost of the stock `BokehPass`.
The driving chase camera also now shortest-path wraps and damps heading/target motion and
respects an optional camera-override field of view, removing the snap visible when a car
crosses the ±pi heading seam or when photo mode changes focal length.

Evidence: [interface](screenshots/r13/f8/photo/photo-mode-interface.png),
[in-game capture](screenshots/r13/f8/photo/in-game-capture.png),
[Praça](screenshots/r13/f8/photo/praca-overview.png),
[Rua Augusta](screenshots/r13/f8/photo/augusta-street.png),
[Alfama](screenshots/r13/f8/photo/alfama-lane.png),
[Bica](screenshots/r13/f8/photo/bica-steep.png),
[Belém](screenshots/r13/f8/photo/belem-waterfront.png), plus golden-hour, rainy-night and
haze showcase frames in the same directory. The fixed pre-photo baselines are beside them in
`screenshots/r13/f8/baseline/` for the four matching R13 views. Browser interaction was
verified rather than inferred: W moved the free camera, mouse-drag changed yaw, the panel
controls changed hour/weather/focus/aperture/fov, H hid the panel and HUD, exit restored
the normal camera and the clock resumed. The Capture button produced a valid 373,942-byte
PNG download in Chromium. Photo mode held 60 fps on Apple M4 at 1920x1080 Cinematic in all
five district views: p95 16.7-16.8 ms, 42-272 draws and 62,642-1,171,005 triangles
([metrics](screenshots/r13/f8/perf/photo-mode.json)); the 1280x720 capture run is recorded
in [photo-mode.json](screenshots/r13/f8/photo/photo-mode.json). Both runs had zero browser
console/page errors.

Gates: lint passed; format:check passed; build passed; Vitest 1003 passed plus 1 skipped
(1004 total) in 142 files; fixture/Lisbon/Bica smokes passed with 1765/386/532 frames over
30 s and zero errors. `npm run test:e2e` remains unsafe to run against hard-coded port 5173
because that port serves the older R8 checkout.

## F9.1 Night rain cloud deck (`49de3dc`, wetness follow-up `73812c8`)

The first F9 polish target came from the new photo-mode showcase: rain clouds read as hard
black geometric slabs against the night sky. `lisboaClouds` now domain-warps the projected
cloud plane and combines broad, middle and fine noise octaves, so cloud edges break up instead
of following the original low-frequency lattice. Night overcast palettes also pick up a dim
warm-grey city-light component; they remain dark, but no longer become near-black cutouts.
The shared water-reflection cloud function receives the same shape improvement without an
extra render pass.

Evidence: compare [before](screenshots/r13/f8/photo/showcase-night-rain-augusta.png) with
[after](screenshots/r13/f9-clouds/night-rain-clouds.png). The revised fixed Rua Augusta rain
view held 60 fps at 1920x1080 Cinematic on Apple M4, p95 16.8 ms, 283 draws and 624,814
triangles ([metrics](screenshots/r13/f9-clouds/perf.json)), with zero browser errors. A new
palette regression checks that rainy-night cloud shadow stays dim but city-lit. Gates: lint,
format:check and build passed; Vitest 1004 passed plus 1 skipped (1005 total) in 142 files;
fixture/Lisbon/Bica smokes passed at 1608/323/590 frames with zero errors.

F9.1 follow-up: choosing rain in photo mode now also composes road wetness immediately. The
clock remains frozen, so wetness could never integrate from zero; `TagusEnvironment.setWetness`
lets the photographic weather control apply the current precipitation target explicitly, then
normal drying resumes after exit. [Wet Rua Augusta](screenshots/r13/f9-clouds/night-rain-wet.png)
shows the intended cobblestone reflection and was captured with zero browser errors. Gates after
this follow-up: lint, format:check and build passed; Vitest 1004 passed plus 1 skipped (1005
total); fixture/Lisbon/Bica smokes passed at 1790/353/603 frames with zero errors.

## F9.2 Close-up passenger-car sculpture (`c8cbe5a`)

The fixed close portrait showed the compact as a constant-width extruded brick: a blank painted
rear face, invisible side glazing, wheel openings cut to the wrong width and solid disc-like
wheels. The passenger-car shell now receives a plan-view taper after extrusion, strongest at
the hatchback nose and milder on the classic body, while the cabin/waist keeps its width. The
wheel-arch lip builder samples the same taper, so the dark trim follows the actual skin instead
of the old maximum-width rectangle. Hatchback and saloon tails now have a framed sloped rear
screen, a small wiper/trim blade, narrower light clusters and a less oversized black surround.
A/B/C pillars are thinner, side rubbing strips and a raised shoulder break up the flanks, and
the glazing material is double-sided so the side windows remain visible instead of reading as
open holes. Wheels are slightly wider and use an open rim ring, hub cap and six spokes rather
than a solid cylinder cap; tyre and sidewall segment counts were reduced at the same time to
pay for that detail. Paint is less mirror-metallic, glass is darker, and paint-wear noise is
three-dimensional rather than planar striping.

Evidence: compare [before](screenshots/r14/f9-vehicle/baseline/vehicle-close.png) with the
matching [after](screenshots/r14/f9-vehicle/review/vehicle-close.png) and the additional
[side view](screenshots/r14/f9-vehicle/review/vehicle-side.png). These are canvas captures at
the same repeatable Praça position. The after view held 60 fps at 1920x1080 Cinematic on Apple
M4/Metal, p95 16.8 ms, 182 draws and 643,944 triangles, with zero browser console/page errors;
the matching baseline recorded 59-60 fps, 183 draws and 659,134 triangles, so the visible detail
did not increase the whole-scene cost. The deterministic hatchback visual cost is 20 meshes and
4,540 triangles, with controller+world cost about 0.008 ms/step over 600 steps in the unit run.
The sculpture is still intentionally low-poly: the front mask, pillar thickness, faceted shoulder
and very simple lamp shapes remain the next vehicle-art limitations.

Gates: lint passed; format:check passed; build passed; Vitest 1005 passed plus 1 skipped
(1006 total) in 142 files; fixture/Lisbon/Bica smokes passed at 1798/122/553 frames over 30 s
with zero console or page errors. The Lisbon count is again a SwiftShader/CPU-load outlier, not
a browser error. `npm run test:e2e` remains unsafe because its configuration is tied to the
occupied port 5173 serving the older R8 checkout.

## F9.3 Dense night street-light spill (`06e64d4`)

The fixed Rua Augusta night view showed bright shop windows and distant lamp lenses but almost no
warm spill reaching the foreground pavement. The wall-lantern filler was also suppressed across a
14 m radius around mapped centreline lamps, so narrow streets with any municipal coverage often
received no bracket fixtures at all. Bracket spacing is now 19 m with a 13 m self-overlap radius,
and only mapped lamps within 8 m suppress a wall fitting. The analytic light pool is modestly
stronger and falls off over a taller vertical range, so first-floor brackets warm both the facade
and the calcada below without adding real-time lights or another render pass; the field remains a
single 256x256 local texture and lamp meshes remain instanced.

Evidence: compare [before](screenshots/r14/f9-night-spill/baseline/night-augusta.png) with
[after](screenshots/r14/f9-night-spill/review/night-augusta.png). The revised fixed view held 60
fps at 1920x1080 Cinematic on Apple M4/Metal, p95 16.7 ms, 293 draws and 571,619 triangles, with
zero browser console/page errors. The small triangle increase comes from additional instanced
bracket geometry in the dense street. Gates: lint, format:check and build passed; Vitest 1005
passed plus 1 skipped (1006 total) in 142 files; fixture/Lisbon/Bica smokes passed at 1529/290/592
frames over 30 s with zero errors. `npm run test:e2e` remains unsafe against the older checkout on
hard-coded port 5173.

## R16 carry and art review before F9.4 (`99de22c`)

R16 started at `06e64d4`, shared with R14 and R15. Applied the outstanding R15 patch
and extracted its archive. It contained a branch-local board claim, [13 fixed canvas
captures](screenshots/r15/baseline/) and [metrics](screenshots/r15/baseline/realism-review.json),
with no runtime changes. The JSON received whitespace-only formatting. As in R12, the
primary pack had 2,116 tiles. Used the R8 extended 2,132-tile pack for this checkout.
Create `public/` before copying packs into a new worktree.

From the repo root, start `npx vite --host 127.0.0.1 --port 5186 --strictPort`.
In the test shell run the following, changing both ports together if needed.

```sh
export LISBOA_ORIGIN=http://127.0.0.1:5186
export LISBOA_SMOKE_ORIGIN="$LISBOA_ORIGIN"
node tools/play/realism-review.mjs .cache/review
node tools/play/realism-review.mjs .cache/steady --districts --metrics-only
node tools/play/starter.mjs .cache/starter
node tools/play/story.mjs .cache/story
node tools/play/neighbourhood.mjs .cache/neighbourhood
```

The carried short samples dip to 45 fps in Baixa and Bica despite 60 at the Praça and
Belém. Measure again after streaming settles. The [player](screenshots/r15/baseline/player-close.png)
has a tall glossy skull, widely set staring eyes, shoulders like two separate balls, thin
hands and a strap that vanishes inside the jacket. The [compact](screenshots/r15/baseline/vehicle-close.png)
has an oversized straight bumper sticking out beyond both corners. Its upright glass and
abrupt roof edge make the cabin look like a box. A front three-quarter view is needed.

In [Alfama](screenshots/r15/baseline/alfama-lane.png) the pavement is as wide as a square and the
trees look clipped into bunches. [Baixa](screenshots/r15/baseline/baixa-cross.png) has hard
black shade, repetitive shop displays and a raised kerb across the street. [Belém](screenshots/r15/baseline/belem-waterfront.png)
loses the limestone detail of the tower in silhouette. In the opening, the instruction to find
the turquoise car competes with the much farther yellow Chiado target and its countdown.
Check the handoff from walking to driving and what happens if someone gets out early.

Pre-change R16 play on Metal, port 5186. Starter passed the pickup, car, brake and menu
lessons but the map click selected (−423, −44), 320 m from the delivery. Opening the map
defaults to Rossio, regardless of mission. Ferry QA still used z=269, 57 m short of the
Cais landing. Both need new checks. Café, safe house, repaint and five-star chase passed
(65 s to clear in Alfama). In the keyboard drive, the Bica rear bumper went below the
screen on a compressed boom. The existing camera audit only projects the car centre.
The sun also blooms into a large white patch across the rear glass on the Chiado approach.

Carry verification passed lint, format, build, 1,005 unit tests with one skipped, and
fixture/Lisbon/Bica smokes at 455/1,803/60 frames with zero errors. Lisbon used
`npm run smoke -- --lisbon --gpu` after a software-renderer timeout on the sound control.
Bica also passed at 1,800 frames with `--gpu`. The three-street clearance audit sampled
4,413 frames with no centre occlusion, offscreen centres or recoveries.

## F9.4 Player portrait

Compare [before](screenshots/r16/player/before.png) and [after](screenshots/r16/player/player-portrait.png)
or repeat `node tools/play/realism-review.mjs .cache/portrait --only=player-portrait,player-close`.
The skull, eyes, brows and hair share a shorter, slightly wider head shape. Smaller eye
openings reduce the exposed whites. The shoulder cap overlaps the jacket, arms rest
closer to the sides and the collar, zipper and leather strap sit above the fabric.
The face is still stylised, especially the mouth and eyelids. No additional mesh, rig
joint or material. A new geometry test measures crown-to-chin height against stature.

Both [fixed views](screenshots/r16/player/realism-review.json) held 60 fps, p95 16.7–16.8 ms
at 1080p Cinematic on M4. The [district sample](screenshots/r16/districts/realism-review.json)
overlapped a production build and story run. Baixa averaged 54.88 fps there.

## F9.5 Passenger-car front and glass

Compare the [front before](screenshots/r18/before/vehicle-front.png) and
[after](screenshots/r18/after/vehicle-front.png), and [rear before](screenshots/r18/before/vehicle-close.png)
and [after](screenshots/r18/after/vehicle-close.png). The dashboard sits under the
screen. The grille fits between the swept lamps. Shorter bumper corners turn into
the wings. Glass and pillars narrow together under a crowned roof. Side panels
still show a diagonal crease and the wheels look very dark against the pavement.

From the repo root with the R18 server running, repeat the fixed views and benchmarks.

```sh
export LISBOA_ORIGIN=http://127.0.0.1:5173 LISBOA_NO_HMR=1
export LISBOA_SMOKE_ORIGIN="$LISBOA_ORIGIN" LISBOA_E2E_ORIGIN="$LISBOA_ORIGIN"
node tools/play/realism-review.mjs .cache/car --only=vehicle-front,vehicle-close
node tools/play/realism-review.mjs .cache/cinematic --districts --metrics-only
for q in balanced fast; do
  node tools/play/realism-review.mjs .cache/$q --districts --metrics-only --gfx=$q --size=1280x720
done
```

[Both car views](screenshots/r18/after/realism-review.json) averaged 60 fps with
p95 16.8 ms, no browser errors. [Cinematic 1920×1080](screenshots/r18/cinematic/realism-review.json)
on Apple M4 Metal, measured after a five-second settle, with no simultaneous drive.
An earlier run overlapping the camera audit dipped to 57.16 in Alfama.

| View   | Mean fps | p95 ms | Draws | Triangles |
| ------ | -------: | -----: | ----: | --------: |
| Praça  |       60 |   16.7 |   280 |    952575 |
| Baixa  |       60 |   16.8 |   193 |    596583 |
| Alfama |       60 |   16.7 |   154 |    439653 |
| Bica   |    59.69 |   16.7 |   115 |    325962 |
| Belém  |       60 |   16.8 |    79 |    239186 |

[Balanced](screenshots/r18/balanced/realism-review.json) and
[Fast](screenshots/r18/fast/realism-review.json) averaged 60 fps across all five
at 1280×720. This is a reduced-resolution M4 check. No older GPU was available.

The pre-change chase cleared five stars after 58 seconds in Alfama and passed the
repaint escape. Prata, Augusta and Ouro passed 4,369 camera samples with no
centre occlusion, missing frames or recoveries. Story completed six chapters and
then stalled at the Cais objective. From São Vicente, landing at (−801, 326)
put the player in water and sent them to (−814, 273). The gangway misses the marked
landing. The old QA check at (−798, 328) landed on the edge and missed the fault.

## Known issues

- Lisbon smoke on SwiftShader is CPU-starved when run right after another smoke; rerun passes.
- Legacy packs stop at the toll barrier. The supplementary Almada pack covers the bridge approach only.
- The 28E still uses slow forward motion to clear soft traffic obstructions. Occupied track limits take priority.
- Elevador da Glória is shown in service; OSM marks it out of use since the 3 Sep 2025 accident.
  It is presented as everyday heritage transport only — no mission or destruction involves it.
- Lisbon smoke frame counts vary 130–260 on SwiftShader depending on machine load; G11 measures
  on the GPU instead.
- Some OSM turn restrictions and absolute building heights remain estimates.

## Next

Tame the roof glare visible from the raised camera and drive the Chiado route. Fast still shortens the distant skyline; validate that tradeoff on a genuinely lower-end GPU when one is available.

## Visual overhaul V0–V2/V9 foundation (12 December 2026)

The visual-overhaul branch begins at r20 tip `280001f` and remains local. Phase 0 made the capture and smoke tooling port-safe through `LISBOA_PORT`, added deterministic fixed-camera/UI captures, JPEG baselines under `docs/screenshots/v0/baseline/`, comparison/blessing tooling and baseline perf JSON under `docs/perf/`. The baseline contains 48 fixed views plus capture metadata for each of Fast, Balanced and Cinematic.

Phase 1 centralized output grading in `src/rendering/grade-output.ts`, added named looks and an asynchronous GPU luminance probe for adaptive exposure. Focused Metal Chromium captures on Apple M4 at 1920×1080 held 60 fps average with p99 frame times of 16.7–16.8 ms after the change.

Phase 2's first increment texel-snaps the sun shadow focus in light space, refreshes the single sun shadow at roughly 30 ms cadence while the camera or sun moves, and adds restrained time-modulated sky IBL through `scene.environment`. Focused Cinematic captures of Praça, Baixa, golden-hour Praça and Miradouro again held 60 fps average with p99 16.7–16.8 ms and zero browser errors. Cascaded far shadows remain open.

Phase 9's first increment applies the Lisbon design tokens, self-hosted OFL Fraunces/Inter subsets, a polished title/pause/settings visual language and bilingual loading tips. Validation screenshots are in `.cache/visual/ui-p9/`; the title and settings screens showed no overlap or browser errors. Full graphics settings, responsive HUD work and accessibility hardening remain open.

Verification after these increments: lint 0, format 0, build 0 and the full unit suite passed. No remote operation was performed.

## 12 December visual overhaul increment

A local branch `overnight/gta-lisbon-visual-overhaul-dec12` adds visual regression infrastructure, renderer colour/exposure improvements, time-aware sky IBL, initial Lisbon UI typography/design-system work, graphics-control additions, tree canopy improvements, cirrus cleanup and limestone paving corrections. It is verified as an increment but is not the complete visual overhaul. Read root `HANDOFF.md` before continuing.
