# LISBOA Revolution

Worktree `/Users/ops/.t3/worktrees/2026-12-10-role-you-are-the-lead-dd1d9757/lisboa-revolution-r26`  
Branch `overnight/gta-lisbon-dec13-r26-revolution`  
Base `overnight/gta-lisbon-dec13-r25` at `13a5a4c`  
carry-over: none pending

## Previously done (V0 to V11)

The visual overhaul added fixed views, comparison and blessing tools, shader prewarming,
cascades, colour grading, luminance adaptation, design tokens, bundled fonts and teleport stress checks.
Later commits refined car panels, foliage cards, stone wear and player-facing HUD captures.
See [the earlier handoff](docs/handoff-gta-lisbon.md) and `git log --oneline 280001f..13a5a4c`.

## Phase ledger

| Phase | Scope                      | Status      |
| ----- | -------------------------- | ----------- |
| R0    | Metrics and baselines      | in progress |
| R1    | GPU profiler               | todo        |
| R2    | Graphics settings          | todo        |
| R3    | Lighting                   | todo        |
| R4    | Shadows                    | todo        |
| R5    | Sky and weather            | todo        |
| R6    | Tagus                      | todo        |
| R7    | Materials                  | todo        |
| R8    | Architecture and LOD       | todo        |
| R9    | Vegetation                 | todo        |
| R10   | People                     | todo        |
| R11   | Vehicles and trams         | todo        |
| R12   | Post processing            | todo        |
| R13   | Camera                     | todo        |
| R14   | Streaming and warm-up      | todo        |
| R15   | UI                         | todo        |
| R16   | Accessibility              | todo        |
| R17   | Regression gates and soaks | todo        |
| R18   | Final review and book      | todo        |

## R0 · 2026-12-13

Base 13a5a4c, Apple M4 (`sysctl -n machdep.cpu.brand_string`), Node v24.19.0
(`node -v`). Local checks without browser, viewport or preset. APFS-cloned both
generated packs per the earlier handoff and ran `npm ci --no-audit --no-fund`.
`npm run build` reported a Vite build of 3.54 s, index JS 113.12 kB (41.46 kB gzip).
`npm test` reported 1,106 passed, one skipped and two failures. Both hatchback
checks measured 6,404 triangles against a strict limit below 5,000.
