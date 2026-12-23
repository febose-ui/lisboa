# W15 end-to-end tests

Playwright coverage for the fixture and the local Lisbon city pack. The suite owns its Vite server, boots the real
`index.html` build and asserts against the diagnostics the lead entry point already publishes on
`#game`: `data-state`, `data-frame`, `data-mode` and `data-position`.

It does not modify `scripts/smoke.mjs`, the entry point or `src/contracts`.

## Run

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

The suite reads `LISBOA_HOST` and `LISBOA_PORT` (defaults `127.0.0.1:5173`) and probes upward for a free port before starting its own Vite server. Use `LISBOA_PORT=5291 npm run test:e2e` while the owner's live preview occupies 5173; the suite neither reuses nor stops that preview. Set `LISBOA_E2E_ORIGIN` only when intentionally testing an already-running checkout. Chromium launches
with `--enable-unsafe-swiftshader`, so its frame rates reflect software rendering.

Results:

- `test-results/e2e/results.json` — machine-readable status and per-test annotations (fps, path
  length, frame counts, renderer).
- `test-results/e2e/` — traces on failure.
- `test-results/playwright-report/index.html` — HTML report.

## Specs

| Spec              | What it proves                                                                                                                                                                                     | Duration |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `boot.spec.ts`    | Cold boot reaches `data-state=ready`, the canvas has a size, the clock renders, frames advance, `#game` diagnostics parse, the overlay reports fps/draw calls/triangles, zero console/page errors. | ~15 s    |
| `walk.spec.ts`    | Six `walk 7 s + idle 3 s` cycles (60 s session) move the player, leave idle drift under 5 cm, keep `data-mode=on-foot` and the frame counter advancing.                                            | ~65 s    |
| `drive.spec.ts`   | Enters the car with `E`, drives `W + D` for exactly 60 s (in-page 250 ms sampler), accumulates path length, checks `data-mode=vehicle` throughout, brakes, exits with `E` and re-checks `on-foot`. | ~65 s    |
| `map.spec.ts`     | Opens the real Lisbon map with M, checks the Rossio route, closes it and captures the radar.                                                                                                       | varies   |
| `topdown.spec.ts` | Opens the city map and exports a 512 × 512 PNG of central Lisbon.                                                                                                                                  | varies   |

The city tests require the local map pack in `public/lisbon`. They fail on a missing
pack or a broken integration. The fixtures need no external map downloads.

## Integration interfaces

1. **Diagnostics (already present)** — keep `#game` attributes `data-state`, `data-frame`,
   `data-mode`, `data-position`.
2. **World label (optional but recommended)** — set `#game[data-world="real"]` or
   `window.__lisboaQA.world = "real"` once real geodata is streamed, so the overlay and budget
   report stop labelling the run as a synthetic fixture.
3. **Map / GPS (W13)** — `#game[data-map="ready"]` once the OSM-derived map has rendered, plus
   route data either as `#game[data-route]` JSON or `window.__lisboaQA.map.route`:

   ```json
   { "points": 42, "distanceM": 1830.5 }
   ```

   `#minimap` (or `[data-role=minimap]`) is optional and screenshotted when present.

4. **Top-down capture (W02/W13)** — `window.__lisboaQA.captureTopDown(bounds, { size })` returning
   `Promise<"data:image/png;base64,...">`. The view must be north-up, orthographic, axis-aligned to
   `bounds` (game metres, `{minX,minZ,maxX,maxZ}`), HUD-free, and exactly `size × size` pixels.

Any other shape is fine if it is documented; send the lead the exact attribute or function and W15
will adapt the gated specs.

## Scope

Owned by W15: `tests/e2e/**`, `tools/perf/**`, `demo/qa.html`. The suite imports no other worker's
internals and uses only the documented `#game` surface plus browser APIs.
