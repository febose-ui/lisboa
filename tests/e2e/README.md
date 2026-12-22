# W15 end-to-end tests

Playwright coverage for the LISBOA scaffold. The suite owns its Vite server, boots the real
`index.html` build and asserts against the diagnostics the lead entry point already publishes on
`#game`: `data-state`, `data-frame`, `data-mode` and `data-position`.

It does not modify `scripts/smoke.mjs`, the entry point or `src/contracts`.

## Run

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

Optional: `LISBOA_E2E_PORT=4190 npm run test:e2e`.

The config starts `npm run dev -- --host 127.0.0.1 --port 4180 --strictPort` from the repository
root and uses one worker, so a stale server on the QA port fails loudly instead of testing an older
checkout. Chromium is launched with `--enable-unsafe-swiftshader`. The default macOS smoke check requests Metal. Neither run establishes the 2020 laptop GPU benchmark.

Results:

- `test-results/e2e/results.json` — machine-readable status and per-test annotations (fps, path
  length, frame counts, renderer).
- `test-results/e2e/` — traces and failure screenshots.
- `test-results/playwright-report/index.html` — HTML report.

## Specs

| Spec              | What it proves                                                                                                                                                                                     | Duration  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `boot.spec.ts`    | Cold boot reaches `data-state=ready`, the canvas has a size, the clock renders, frames advance, `#game` diagnostics parse, the overlay reports fps/draw calls/triangles, zero console/page errors. | ~15 s     |
| `walk.spec.ts`    | Six `walk 7 s + idle 3 s` cycles (60 s session) move the player, leave idle drift under 5 cm, keep `data-mode=on-foot` and the frame counter advancing.                                            | ~65 s     |
| `drive.spec.ts`   | Enters the car with `E`, drives `W + D` for exactly 60 s (in-page 250 ms sampler), accumulates path length, checks `data-mode=vehicle` throughout, brakes, exits with `E` and re-checks `on-foot`. | ~65 s     |
| `map.spec.ts`     | Opens the local minimap, checks deferred routing, clears and restores a route, travels to Rossio and enters the car.                                                                               | City data |
| `topdown.spec.ts` | Opens the city map and captures a PNG through the top-down hook.                                                                                                                                   | City data |
| `hud.spec.ts`     | Exercises scene settings and hiding the HUD across viewport sizes.                                                                                                                                 | City data |
| `lisbon.spec.ts`  | Checks city startup, crowds and the speedometer.                                                                                                                                                   | City data |

The four city checks run when the corresponding generated assets are installed. The fixture checks always use `?world=fixture`.

## Exact interfaces requested from the lead

These are the only external changes W15 needs. W15 does not edit these files itself.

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
