# W12 · Gameplay systems

Mission runtime, money/health, fictional wanted heat and versioned save/load for LISBOA. Everything
consumes `src/contracts` only; missions are plain contract JSON validated against the published
`urn:lisboa:mission:v1` schema.

## API

```ts
import {
  createGameplaySystem,
  createMissionBriefs,
  createPlaythroughEvents,
} from "/src/gameplay/index.ts";

const briefs = createMissionBriefs();
const system = createGameplaySystem({ missions: briefs.map((brief) => brief.mission) });

system.startById("taxi-cais-chiado"); // or system.start(mission)
for (const event of createPlaythroughEvents(mission)) system.applyEvent(event);

system.step(deltaSeconds);
system.reportCrime("serious");
system.damage(25);
const text = system.serializeSave();
system.load(text);
```

`createGameplaySystem(options)` returns a `MissionSystem` plus the gameplay extensions:

- `start(mission)`, `startById(id)`, `tryStart(mission)` — `tryStart` reports validation errors.
- `completeObjective(id)` — only the current objective advances; repeated or out-of-order calls
  return `false` without mutating state.
- `updatePosition(position)` — completes the current non-photo objective when X/Z is within
  `radiusM`. `takePhoto(targetId)` requires a photograph objective, a recorded position inside the
  radius and a matching `targetId`.
- `applyEvent(event)` — deterministic script interface: `move`, `photo`, `wait`, `crime`, `damage`,
  `objective`.
- `step(dt)` — advances the fictional wanted cool-off and the current objective countdown.
- `damage`/`heal` (health 0–100), `addMoney`, `reportCrime`, `reset`.
- `save()`, `serializeSave()`, `load(save | json)`.
- `snapshot` — mission state, objective and timer, money, health, wanted state and history.
- `events` is optional. Only the existing contract event `mission:change` is published; the shared
  `GameEvents` map has no health, money or wanted events yet (see requested changes below).

Validation:

```ts
parseMission(value); // contract Mission or throws MissionDataError
parseMissionFile(json); // JSON syntax + schema errors
parseMissionSet(values); // unique mission ids
validateMission(value); // errors, never throws
```

The validator mirrors `src/contracts/mission.schema.json` (strict properties, finite numbers,
positive radii, localization keys `pt-PT` and `en`). It adds two runtime rules the JSON Schema
cannot express: objective ids and mission ids must be unique so ordered lookup is unambiguous.
`validation.test.ts` compiles the published schema with Ajv and checks both accept and reject the same
fixtures.

## Missions

All five W12 briefs are contract-valid and complete deterministically through fixture events.

| id                         | Route                                       | Objectives                                 | Reward | Integration      |
| -------------------------- | ------------------------------------------- | ------------------------------------------ | ------ | ---------------- |
| `taxi-cais-chiado`         | Cais do Sodré → Chiado                      | pickup → deliver (300 s)                   | €14    | fixture verified |
| `delivery-alfragide-baixa` | Alfragide → Marquês → Rossio                | pickup → checkpoint → deliver (900 s)      | €85    | fixture verified |
| `race-monsanto-loop`       | Monsanto → Alto da Serafina → Monsanto      | checkpoint → checkpoint (150 s) → finish   | €120   | fixture verified |
| `chase-ponte-25-abril`     | 25 de Abril → Alcântara → Belém             | escape → checkpoint → escape               | €150   | fixture verified |
| `photo-tour-belem`         | Belém Tower → Padrão → Jerónimos → Comércio | four photograph objectives with `targetId` | €60    | fixture verified |

Fixture events prove the ordered flow, timers, rewards and photo gating for every brief. The taxi
fare and Alfragide → Baixa delivery are asserted step by step in `validation.test.ts`.

### Provisional placement

Objective anchors are published real coordinates (Cais do Sodré, Chiado, Alfragide, Marquês,
Rossio, Monsanto, Alto da Serafina, the 25 de Abril Lisbon end, Alcântara, Belém, Padrão, Jerónimos
and Praça do Comércio). `fixtures.ts` stores their UTM 29N projection relative to the contract
origin and the test re-projects every anchor with proj4, asserting agreement within 2 cm and
containment in `GEOGRAPHIC_BOUNDS`.

The `y` value is `0` m and radii are gameplay tuning. Road surfaces, terrain elevation, camera
framing and landmark meshes are owned by W03/W04/W06/W13 and are not integrated, so treat every
position as a **real-location assumption pending world integration**. Mission gameplay itself does
not depend on the map: replace the fixture positions with integrated objective positions when the
lead wires the world.

## Wanted heat and pursuit

`createWantedSystem` is a fictional game simulation:

- four severities add `0.08 / 0.22 / 0.45 / 0.70` heat, capped at 1;
- five star levels derive from heat (`ceil(heat × 5)`), with level 0 only at zero heat;
- any heat starts a pursuit; after 6 seconds without a crime heat decays at 0.05/s and the state
  reports `evading` until it reaches zero;
- there is no real policing data, agency, unit or dispatch behaviour.

The game passes its own `wanted` options: 14 seconds to cool off, then 0.02/s. `spotted()` restarts
the cool-off while a patrol can see the player, and `clearWanted()` ends the pursuit after an arrest.

`reportCrime`, `spotted`, `clearWanted` and `step` are the only inputs, so the progression is deterministic and testable.

## Save format

`GameplaySaveV1` (`schemaVersion: 1`, schema in `gameplay-save.schema.json`):

```json
{
  "schemaVersion": 1,
  "savedAt": "2026-12-10T16:00:00.000Z",
  "moneyEur": 14,
  "health": 90,
  "mission": { "status": "active", "missionId": "taxi-cais-chiado", "objectiveIndex": 1 },
  "objectiveRemainingSeconds": 290,
  "completedMissionIds": [],
  "failedMissionIds": [],
  "wanted": { "heat": 0.22, "secondsSinceCrime": 0, "incidents": 1 }
}
```

Load is transactional:

- invalid JSON, unknown `schemaVersion`, wrong types, non-finite numbers, out-of-range health/heat
  and negative money are rejected; live state is untouched;
- unknown top-level fields are ignored so a newer build can add data;
- duplicate history ids are removed with warnings;
- an active mission that is not registered, or an out-of-range objective index, downgrades the
  mission to inactive with a warning instead of throwing;
- an objective timer that disagrees with the mission data is repaired (ignored for an untimed
  objective, restored from `timeLimitSeconds` when missing);
- completing a mission again after loading does not re-grant its reward.

`parseGameplaySave` and `parseGameplaySaveFile` expose validation without a runtime instance.

## Demo

```sh
npm run dev
# open http://localhost:5173/demo/gameplay.html
```

Start a brief, step its deterministic fixture events, tick the countdown, report crimes and watch
the heat decay, then save, load and corrupt the save. The demo also benchmarks 100 full
five-mission runs on load. It is a DOM HUD: 0 draw calls, 0 triangles.

## Fixtures and measured cost

`src/gameplay/fixtures.ts` is original synthetic gameplay data; the place names and coordinates are
real, the mission text and tuning are original. No game assets are used.

Measured on this checkout with the benchmark case in `src/gameplay/system.test.ts`
(`npx vitest run src/gameplay/system.test.ts --reporter=verbose`):

- 100 full five-mission runs: **37.4 ms** total, **0.374 ms per run**;
- one versioned save: **494 bytes** (mission history after all five completions);
- gameplay suite: **37 tests**, including proj4 projection and Ajv schema checks;
- renderer metrics: not applicable to the DOM demo (0 draw calls, 0 triangles).

## Requested shared/contract changes

These are proposals for the lead; this worker did not edit `src/contracts` or the entry point.

1. Add the gameplay broadcast events to `src/contracts/events.ts` so the HUD, radio and traffic can
   react without importing gameplay internals:

   ```ts
   "mission:objective": {
     readonly missionId: string;
     readonly objectiveId: string;
     readonly objectiveIndex: number;
   };
   "player:vitals": { readonly health: number };
   "economy:change": { readonly moneyEur: number };
   "wanted:change": {
     readonly heat: number;
     readonly level: number;
     readonly pursuit: boolean;
     readonly evading: boolean;
     readonly incidents: number;
   };
   ```

   Until then only `mission:change` is emitted; callers read `snapshot` for the rest.

2. The lead should wire `createGameplaySystem` and `createMissionBriefs` into the executable entry
   point, passing player position from the player/vehicle controller and drawing the mission HUD.
   Missions are already contract objects, so the DOM demo can be replaced by in-game UI without
   changing gameplay code.

3. Once W03/W04/W06 ship, replace each fixture objective `position` (including `y`) with the
   integrated objective point. No contract change is needed: `MissionObjective.position` already
   carries `Vec3`.

## Limits

- Fixture placement only; heights are 0 m and road distances/drive times are unverified.
- Timer and radius tuning are gameplay choices, not measured against the real network.
- Pursuit is numeric only: no police vehicles, spawning or pathing (W09/W10 own that).
- Save storage is caller-owned; the demo uses `localStorage` with key `lisboa.gameplay.demo.v1`.
- Only `mission:change` is emitted today because the contract event map has no gameplay channels.

## Checks

```sh
npx vitest run src/gameplay
npx tsc --noEmit
npx eslint src/gameplay
npx prettier --check src/gameplay demo/gameplay.html
npm run build
npm test
```
