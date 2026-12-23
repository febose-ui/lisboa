# W13 map, GPS and UI

Owner: W13. Runtime: `src/ui/**`. Demo: `demo/ui.html`.

The overlay is a mountable Canvas 2D UI for the HUD, minimap, full road map, A\* GPS,
phone, pause menu, settings and manifest-driven credits. It imports only
`src/contracts` and its own modules; the world graph and the manifest attribution are
injected by the lead's entry point.

## Mount

```ts
import { mountMapUi } from "./ui";

const ui = mountMapUi({
  roadGraph, // contract RoadGraph built from the manifest roadGraphUrl
  sources: manifest.sources, // OSM, Copernicus DEM, ... rendered verbatim in Credits
  locale: "pt-PT",
  fixture: false, // true only for the synthetic demo
  theme: "light",
  diagnosticsElement: document.querySelector("#game"),
  player: { position: player.state.position, heading: player.state.heading },
  // Optional: publish a route immediately so the map is useful at boot.
  defaultRoute: {
    start: startPoint,
    end: destinationPoint,
    label: { "pt-PT": "Destino", en: "Destination" },
  },
  destinations, // phone GPS list
  messages, // phone messages
  labels, // optional place labels drawn on the full map
  onPauseChange: (paused) => game.setPaused(paused),
  onRouteChange: (plan) => gpsBanner.render(plan),
});

// Per frame, after the gameplay update:
ui.setPlayer(player.state.position, player.state.heading, vehicle.state.speedMps);
ui.setClock(clock.state.timeOfDay);
ui.setMoney(money);
ui.setHealth(playerHealth);
ui.setMission(mission.title);

// Teardown (removes DOM, listeners, rAF and QA hooks):
ui.dispose();
```

`ui.setSpeed`, `setHealth`, `setMoney`, `setClock`, `setMission`, `setRoute`, `planTo`,
`setPaused`, `openMap`, `openPhone`, `openSettings`, `openCredits`, `setSettings`,
`redraw` and `captureTopDown` are also on the handle. Settings expose `locale`,
`minimap` (`north`/`heading`), `oneWayArrows`, `labels`, `units` and `theme`.
`ui.settings`, `ui.route` and `ui.diagnostics` are read-only snapshots.

Keyboard: `M` toggles the full map, `P` the phone and `Escape` closes the top panel or
toggles pause. On the map, drag to pan, wheel to zoom, click to compute a route from
the current player position, `+`/`-` to zoom and `0` to recentre.

## GPS routing

`planRoute(graph, start, end)` is exported from `src/ui/route.ts`:

- Traversal comes from `graph.outgoing(nodeId)`, so `forward`, `reverse` and `both`
  edges keep their one-way rules.
- Edge `points` are concatenated in travel order, reversing an edge only when it is
  driven against its stored direction; curves therefore stay on the road.
- Cost is travel time (`speedKph`, with class fallbacks). The A\* heuristic is
  straight-line distance divided by the fastest edge, so it stays admissible.
- Both endpoints snap to `graph.nearestNode` within `maxSnapDistanceM` (default 80 m).
  Failures are explicit: `start-off-network`, `goal-off-network`, `unreachable` and
  `no-start-position` when no player exists.

`RoutePlan` contains `points`, `distanceM`, `durationS`, `nodeIds`, `edgeIds`, snapped
endpoints and the status. A same-node plan is a single point with zero distance and is
not published as a drawable route; plan between distinct nodes for a meaningful GPS.

## W15 readiness and routing diagnostics

This is the interface documented in [tests/e2e/README.md](../../tests/e2e/README.md).
On mount, and after every route or player change, the UI publishes:

- `#game[data-map="ready"]` once the minimap has rendered.
- `#game[data-route='{"points":42,"distanceM":1830.5}']` while a drawable route is active.
  `points` is the polyline length and `distanceM` is rounded to 0.1 m.
- `#game[data-map-fixture="true"]` **only** for the synthetic fixture. Real data must not
  set it.
- `window.__lisboaQA.map = { ready, roadCount, route }`, equivalent to the attributes.
  The publisher owns only the `map` key and preserves other hooks.
- `window.__lisboaQA.captureTopDown(bounds, { size })` returns a HUD-free, north-up PNG
  data URL of the road network only (no route, labels or player), axis-aligned to
  `bounds` (default: the graph bounds) and exactly `size × size` pixels (default 1024).
  The UI restores any previous hook on `dispose()`.
  If W02 or the lead supplies the authoritative top-down capture, mount the UI with
  `publishDiagnostics: false` or let the later writer win deliberately.

The route attribute is only present for a route with at least two points. Either pass
`defaultRoute` at mount so `data-map=ready` and `data-route` appear together, or call
`ui.setRoute(plan)` right after boot. A failed or same-node route removes `data-route`
and leaves `data-map=ready`.

## Attribution

`sources` accepts `ChunkManifest.sources` unchanged. The credits panel shows each
source's `name`, `url`, `attribution`, `license` and `version`. OSM and Copernicus are
never hard-coded as the fixture's provenance: the demo passes example manifest entries
to exercise the panel and displays a visible notice that its geometry is synthetic.

## Demo

```sh
npm run dev
# http://127.0.0.1:5173/demo/ui.html
```

The demo uses a deterministic, original 10-node/13-edge road graph
(`src/ui/fixture.ts`) with curved avenues, a pair of one-way streets, a service spur
and a traffic light. It is **not real geodata** and does not represent Lisbon. The page
labels it as a synthetic fixture, shows the published `data-map`/`data-route` values,
and can animate a vehicle along the active route. `window.__w13Demo` exposes the mount
handle and graph for inspection.

Tests: `npx vitest run src/ui` covers routing, one-way handling, curved shape
preservation, determinism, localization parity/formatting and fixture integrity.

## Shell UI: onboarding, pause menu, loading and localization

The game shell (`index.html`, `src/style.css`, `src/ui/hud.ts` and one wiring block in
`src/main.ts`) mounts the first-run and pause UI around the W13 overlay:

- `src/ui/preferences.ts` persists the locale, graphics quality, time of day, weather,
  onboarding dismissal and map settings under `lisboa:*` keys. `SAVE_KEYS` lists the
  progress keys cleared by **Reset save** (`lisboa-gameplay-v1`, `lisboa:miradouros`).
  The default locale follows the browser (`pt*` → `pt-PT`, otherwise `en`); an explicit
  choice in Settings is remembered.
- `src/ui/i18n.ts` applies the static `data-i18n` / `data-i18n-aria` / `data-i18n-title`
  attributes and localizes dynamic text written by the game loop and the audio, mission
  and road-map stubs. Leaf elements whose `textContent` is compared every frame keep
  their raw English `textContent` for that comparison while the rendered DOM shows the
  translated text; `innerText` is the displayed locale.
- `src/ui/onboarding.ts` shows the skippable first-run card (walking, driving, missions,
  map/travel, radio, leash ball, pause). It dismisses on **Got it**, **Skip**, Escape or
  the first key/pointer input outside the card, remembers the dismissal, and can be
  reopened from the pause menu's **How to play**.
- `src/ui/menu.ts` is the keyboard-accessible pause menu: resume, settings (language,
  graphics quality, time of day, weather, sound/radio, map settings), controls reference,
  credits (OSM ODbL, Copernicus GLO-30, original assets plus manifest sources), how to
  play and a two-step reset save. Escape backs out of a subview or closes the menu; Tab
  is trapped inside the dialog; focus returns to the previous element on close.
- `src/ui/loading.ts` drives the loading screen: status text, tile progress from the
  streamer diagnostics, an indeterminate bar before the first tile, and an error state
  with **Try again** and a **Play the fixture world** fallback link when city data or a
  module is missing.
- `src/ui/hud.ts` initializes localization, keeps toolbar tooltips in sync, and toggles
  the clean view with a localized label. The HUD adds a pause button, a labelled wanted
  pill, an objective label, a styled radio now-playing pill, a next-station icon, focus
  rings, 44 px touch targets and reduced-motion rules.

## Performance notes

The UI is Canvas 2D and draws only when something changes (dirty-flag rAF), not on a
permanent animation loop apart from the host calling `setPlayer`. The minimap culls
edges through a 250 m uniform grid, so its cost tracks visible roads rather than the
whole graph. Constant screen-space road widths keep the map legible from overview to
street zoom without generating textures. Measured on the demo fixture in headless
Chromium (`--enable-unsafe-swiftshader`) on the W13 checkout:

| Redraw                    | Time per call | Strokes | Fills | Text | Triangles |
| ------------------------- | ------------- | ------- | ----- | ---- | --------- |
| Minimap only              | 0.02 ms       | 27      | 5     | 1    | 0         |
| Minimap + full map (open) | 0.07 ms       | 74      | 10    | 9    | 0         |

Times are Canvas 2D command submission on a software rasterizer, not GPU frame time or
a 2020 laptop benchmark. Real graphs scale with the number of visible edges; the
250 m-grid cull keeps redraw work proportional to the viewport. Runtime diagnostics
are available through `ui.diagnostics` (`ready`, `roadCount`, `route`).
