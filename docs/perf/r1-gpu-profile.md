# R1 · GPU pass timings

Production runtime 92f772d on Apple M4 at DPR 1. Run the fixed-view rig against that preview with `LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r27-profile/<preset> --preset=<preset> --only=praca-overview,rua-augusta-day,calcada-close,graca-skyline,hero-car-three-quarter,bridge-sunset,car-night-rain,hud-driving` for each preset. Regenerate with `node tools/perf/profile-report.mjs .cache/r27-profile docs/perf/r1-gpu-profile.md 92f772d`.

Timing method: fenced. ANGLE Metal's elapsed timer queries are inclusive on this machine, so the capture harness serialises a short fenced window with one-pixel readbacks and subtracts an empty round trip. This makes neighbouring passes comparable, but it also drains the GPU pipeline; use the numbers for pass attribution and budget enforcement, not as proof of the unconstrained frame rate. Whole-frame pacing is enforced separately from the unfenced five-second frame-time sample.

Across all captured framesets the largest mean pass intervals are opaque (0.83 ms), luminance (0.25 ms), bloom (0.25 ms).

This is a diagnostic run on a shared machine. Concurrent workloads varied. The capture gate below includes every recorded miss.

## Pass investigations

- **Opaque** — compare the cost of overlapping pavement layers and the two shadow kernels at fixed buffer dimensions. Preserve the blocker and filter sample counts.
- **Luminance** — the reduction levels now store scalar log luminance. Compare a fused reduction against the same log average, especially on the frames where metering runs.
- **Bloom** — measure the HDR pyramid with the composite folded into grading against this separate bloom pass. Inspect night lamps and daylight wheels for lost highlights.

Times are milliseconds per frame, averaged over the fenced sample. For fenced samples the total sums the per-pass waits after subtracting idle round trips. Elapsed queries use an independent whole-frame interval. Bold cells mark the three longest pass intervals per view. A dash means that the pass did not run.

## low

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total | aa    | grade     | luminance | opaque    | shadow0   | shadow1 | sharpen   | transparent | Texture MiB |
| ---------------------- | ----- | ----- | --------- | --------- | --------- | --------- | ------- | --------- | ----------- | ----------- |
| praca-overview         | 0.670 | 0.043 | 0.052     | **0.198** | **0.295** | —         | —       | 0.028     | **0.053**   | 42.0        |
| rua-augusta-day        | 0.697 | 0.040 | 0.052     | **0.190** | **0.302** | —         | —       | 0.048     | **0.065**   | 63.9        |
| calcada-close          | 0.623 | 0.037 | 0.052     | **0.143** | **0.302** | —         | —       | 0.037     | **0.053**   | 63.9        |
| graca-skyline          | 0.772 | 0.048 | **0.053** | **0.245** | **0.332** | —         | —       | 0.052     | 0.042       | 64.5        |
| hero-car-three-quarter | 0.672 | 0.050 | 0.043     | **0.173** | **0.287** | —         | —       | **0.062** | 0.057       | 64.5        |
| bridge-sunset          | 0.497 | 0.053 | 0.057     | **0.145** | **0.180** | —         | —       | **0.062** | —           | 41.7        |
| car-night-rain         | 0.515 | 0.045 | 0.033     | **0.110** | **0.240** | —         | —       | 0.042     | **0.045**   | 63.0        |
| hud-driving            | 0.843 | 0.040 | 0.047     | **0.210** | **0.385** | **0.065** | 0.000   | 0.035     | 0.062       | 63.6        |

**Capture budgets passed.**

| View                   | Buffer widths (px) | FPS   | p50 / p95 / p99 / max (ms) | >33 / >50 ms | CPU p95 (ms) | Draws | Triangles | Programs | Geometry / textures | Heap (MiB) |
| ---------------------- | ------------------ | ----- | -------------------------- | ------------ | ------------ | ----- | --------- | -------- | ------------------- | ---------- |
| praca-overview         | 1094 → 1152        | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.7          | 134   | 563585    | 122      | 131 / 41            | 92.89      |
| rua-augusta-day        | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 1.9          | 133   | 469809    | 123      | 183 / 44            | 92.89      |
| calcada-close          | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 3.2          | 123   | 405504    | 125      | 203 / 44            | 92.89      |
| graca-skyline          | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.6          | 151   | 399276    | 125      | 177 / 46            | 92.89      |
| hero-car-three-quarter | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.5          | 137   | 436226    | 128      | 227 / 46            | 92.89      |
| bridge-sunset          | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 3.5          | 39    | 111489    | 117      | 102 / 40            | 92.89      |
| car-night-rain         | 1152               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 3.5          | 109   | 308054    | 125      | 125 / 41            | 92.89      |
| hud-driving            | 1152               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 2.2          | 177   | 378411    | 128      | 155 / 43            | 92.89      |

## medium

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total | aa    | ao    | bloom     | grade | luminance | opaque    | shadow0 | shadow1 | shadow2 | sharpen | transparent | Texture MiB |
| ---------------------- | ----- | ----- | ----- | --------- | ----- | --------- | --------- | ------- | ------- | ------- | ------- | ----------- | ----------- |
| praca-overview         | 1.250 | 0.070 | 0.080 | **0.210** | 0.052 | **0.232** | **0.475** | —       | —       | —       | 0.048   | 0.083       | 107.0       |
| rua-augusta-day        | 1.070 | 0.080 | 0.073 | **0.218** | 0.047 | **0.232** | **0.298** | —       | —       | —       | 0.070   | 0.052       | 128.9       |
| calcada-close          | 1.390 | 0.088 | 0.087 | **0.217** | 0.057 | **0.250** | **0.575** | —       | —       | —       | 0.058   | 0.058       | 128.9       |
| graca-skyline          | 1.173 | 0.082 | 0.090 | **0.225** | 0.040 | **0.283** | **0.347** | —       | —       | —       | 0.053   | 0.053       | 129.5       |
| hero-car-three-quarter | 0.945 | 0.067 | 0.080 | **0.163** | 0.048 | **0.195** | **0.298** | —       | —       | —       | 0.052   | 0.042       | 129.5       |
| bridge-sunset          | 0.970 | 0.098 | 0.085 | **0.263** | 0.070 | **0.150** | **0.242** | —       | —       | —       | 0.062   | —           | 106.7       |
| car-night-rain         | 4.463 | 0.093 | 0.098 | **0.267** | 0.053 | **0.280** | **3.548** | —       | —       | —       | 0.057   | 0.067       | 128.0       |
| hud-driving            | 1.363 | 0.073 | 0.070 | **0.247** | 0.055 | **0.327** | **0.355** | 0.105   | 0.000   | 0.000   | 0.068   | 0.063       | 128.6       |

**Capture budgets passed.**

| View                   | Buffer widths (px) | FPS   | p50 / p95 / p99 / max (ms) | >33 / >50 ms | CPU p95 (ms) | Draws | Triangles | Programs | Geometry / textures | Heap (MiB) |
| ---------------------- | ------------------ | ----- | -------------------------- | ------------ | ------------ | ----- | --------- | -------- | ------------------- | ---------- |
| praca-overview         | 1231 → 1296        | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.5          | 189   | 784782    | 143      | 161 / 62            | 117.3      |
| rua-augusta-day        | 1296               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.7          | 172   | 555580    | 148      | 229 / 65            | 117.3      |
| calcada-close          | 1296               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.6          | 176   | 546723    | 148      | 232 / 65            | 117.3      |
| graca-skyline          | 1296               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 2.7          | 217   | 524201    | 150      | 245 / 67            | 117.3      |
| hero-car-three-quarter | 1296               | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.4          | 177   | 578273    | 150      | 270 / 67            | 117.3      |
| bridge-sunset          | 1231 → 1296        | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 2.5          | 74    | 129326    | 134      | 149 / 61            | 117.3      |
| car-night-rain         | 1296               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 3.7          | 146   | 355767    | 141      | 142 / 62            | 117.3      |
| hud-driving            | 1296               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 4.7          | 246   | 852806    | 145      | 194 / 64            | 117.3      |

## high

1920×1080, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total | aa    | ao    | bloom     | grade | luminance | opaque    | shadow0 | shadow1 | shadow2 | shadow3 | sharpen | transparent | Texture MiB |
| ---------------------- | ----- | ----- | ----- | --------- | ----- | --------- | --------- | ------- | ------- | ------- | ------- | ------- | ----------- | ----------- |
| praca-overview         | 1.243 | 0.112 | 0.148 | **0.358** | 0.052 | **0.167** | **0.240** | —       | —       | —       | —       | 0.060   | 0.107       | 152.4       |
| rua-augusta-day        | 1.617 | 0.108 | 0.132 | **0.343** | 0.052 | **0.178** | **0.578** | —       | —       | —       | —       | 0.062   | 0.163       | 173.7       |
| calcada-close          | 0.983 | 0.080 | 0.110 | **0.290** | 0.045 | **0.158** | **0.207** | —       | —       | —       | —       | 0.037   | 0.057       | 174.0       |
| graca-skyline          | 1.728 | 0.100 | 0.123 | **0.390** | 0.085 | **0.512** | **0.362** | —       | —       | —       | —       | 0.078   | 0.078       | 174.3       |
| hero-car-three-quarter | 0.820 | 0.067 | 0.075 | **0.207** | 0.037 | **0.092** | **0.213** | —       | —       | —       | —       | 0.065   | 0.065       | 174.3       |
| bridge-sunset          | 1.198 | 0.108 | 0.117 | **0.313** | 0.065 | **0.205** | **0.352** | —       | —       | —       | —       | 0.038   | —           | 151.7       |
| car-night-rain         | 3.285 | 0.318 | 0.310 | **0.777** | 0.118 | **0.647** | **0.828** | —       | —       | —       | —       | 0.092   | 0.195       | 173.4       |
| hud-driving            | 2.505 | 0.120 | 0.143 | **0.368** | 0.063 | **0.260** | **1.125** | 0.165   | 0.002   | 0.003   | 0.003   | 0.068   | 0.183       | 173.7       |

**Capture budgets failed.**

| View                   | Buffer widths (px) | FPS   | p50 / p95 / p99 / max (ms) | >33 / >50 ms | CPU p95 (ms) | Draws | Triangles | Programs | Geometry / textures | Heap (MiB) |
| ---------------------- | ------------------ | ----- | -------------------------- | ------------ | ------------ | ----- | --------- | -------- | ------------------- | ---------- |
| praca-overview         | 1550 → 1632        | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 5            | 256   | 1030472   | 161      | 217 / 67            | 124.93     |
| rua-augusta-day        | 1632               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 7.1          | 203   | 617255    | 165      | 317 / 68            | 124.93     |
| calcada-close          | 1632               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 5.8          | 252   | 808162    | 165      | 336 / 69            | 124.93     |
| graca-skyline          | 1632               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 5.2          | 240   | 558878    | 162      | 317 / 70            | 124.93     |
| hero-car-three-quarter | 1632               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 4.5          | 245   | 777214    | 162      | 350 / 70            | 124.93     |
| bridge-sunset          | 1550 → 1632        | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 3.5          | 97    | 159504    | 152      | 238 / 66            | 124.93     |
| car-night-rain         | 1632               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 6.4          | 193   | 481441    | 159      | 179 / 67            | 124.93     |
| hud-driving            | 1632               | 55.26 | 16.7 / 33.3 / 33.4 / 33.5  | 24 / 0       | 9.6          | 322   | 1237984   | 163      | 254 / 68            | 124.93     |

- car-night-rain: GPU bloom 0.777 ms exceeds 0.6 ms budget by 0.177 ms
- hud-driving: p95 33.3 ms > 16.8 ms
- hud-driving: p99 33.4 ms > 20 ms
- hud-driving: max frame 33.5 ms > 33 ms

## ultra

2560×1440, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total | aa    | ao    | bloom     | grade | luminance | opaque    | shadow0 | shadow1 | shadow2 | shadow3 | sharpen | transparent | Texture MiB |
| ---------------------- | ----- | ----- | ----- | --------- | ----- | --------- | --------- | ------- | ------- | ------- | ------- | ------- | ----------- | ----------- |
| praca-overview         | 1.050 | 0.087 | 0.090 | **0.282** | 0.040 | **0.130** | **0.297** | —       | —       | —       | —       | 0.053   | 0.072       | 246.3       |
| rua-augusta-day        | 3.658 | 0.143 | 0.152 | **0.363** | 0.067 | **0.250** | **2.500** | —       | —       | —       | —       | 0.063   | 0.120       | 267.6       |
| calcada-close          | 2.522 | 0.148 | 0.185 | **0.483** | 0.082 | **0.252** | **1.188** | —       | —       | —       | —       | 0.068   | 0.115       | 258.5       |
| graca-skyline          | 4.832 | 0.210 | 0.265 | **0.627** | 0.158 | **0.923** | **2.433** | —       | —       | —       | —       | 0.085   | 0.130       | 267.8       |
| hero-car-three-quarter | 3.158 | 0.168 | 0.185 | **0.463** | 0.077 | **0.335** | **1.655** | —       | —       | —       | —       | 0.065   | 0.210       | 268.7       |
| bridge-sunset          | 0.718 | 0.065 | 0.055 | **0.158** | 0.047 | **0.107** | **0.242** | —       | —       | —       | —       | 0.045   | —           | 245.9       |
| car-night-rain         | 4.660 | 0.058 | 0.068 | **0.180** | 0.035 | **0.117** | **4.102** | —       | —       | —       | —       | 0.038   | 0.062       | 257.8       |
| hud-driving            | 3.580 | 0.162 | 0.237 | **0.510** | 0.097 | **0.285** | **1.663** | 0.250   | 0.010   | 0.002   | 0.000   | 0.102   | 0.263       | 248.5       |

**Capture budgets failed.**

| View                   | Buffer widths (px) | FPS   | p50 / p95 / p99 / max (ms) | >33 / >50 ms | CPU p95 (ms) | Draws | Triangles | Programs | Geometry / textures | Heap (MiB) |
| ---------------------- | ------------------ | ----- | -------------------------- | ------------ | ------------ | ----- | --------- | -------- | ------------------- | ---------- |
| praca-overview         | 1945 → 2048        | 59.22 | 16.7 / 16.8 / 33.3 / 33.4  | 4 / 0        | 5.2          | 320   | 1227661   | 161      | 276 / 68            | 168.8      |
| rua-augusta-day        | 2048               | 56.03 | 16.7 / 33.3 / 33.4 / 33.4  | 20 / 0       | 6.5          | 229   | 634979    | 165      | 397 / 69            | 168.8      |
| calcada-close          | 2048 → 1945        | 47.76 | 16.7 / 33.4 / 33.4 / 66.7  | 60 / 1       | 8.8          | 312   | 987747    | 165      | 428 / 69            | 168.8      |
| graca-skyline          | 1843 → 1945 → 2048 | 60.00 | 16.7 / 16.7 / 16.8 / 16.8  | 0 / 0        | 9.4          | 307   | 689382    | 162      | 424 / 71            | 168.8      |
| hero-car-three-quarter | 2048               | 54.30 | 16.7 / 33.3 / 33.4 / 33.5  | 29 / 0       | 7.5          | 318   | 981616    | 162      | 446 / 71            | 168.8      |
| bridge-sunset          | 2048               | 60.00 | 16.7 / 16.8 / 16.8 / 16.8  | 0 / 0        | 3.3          | 128   | 205004    | 152      | 325 / 67            | 168.8      |
| car-night-rain         | 2048 → 1945        | 51.15 | 16.7 / 33.4 / 33.4 / 50.1  | 44 / 1       | 6.1          | 229   | 575892    | 159      | 205 / 67            | 168.8      |
| hud-driving            | 1945 → 1843        | 47.13 | 16.7 / 33.4 / 33.4 / 66.7  | 63 / 1       | 12.8         | 392   | 1458948   | 163      | 308 / 68            | 168.8      |

- praca-overview: p99 33.3 ms > 22 ms
- praca-overview: max frame 33.4 ms > 33 ms
- rua-augusta-day: p95 33.3 ms > 16.8 ms
- rua-augusta-day: p99 33.4 ms > 22 ms
- rua-augusta-day: max frame 33.4 ms > 33 ms
- calcada-close: fps 47.764729102931014 < 55
- calcada-close: p95 33.4 ms > 16.8 ms
- calcada-close: p99 33.4 ms > 22 ms
- calcada-close: max frame 66.7 ms > 33 ms
- hero-car-three-quarter: fps 54.297574314886525 < 55
- hero-car-three-quarter: p95 33.3 ms > 16.8 ms
- hero-car-three-quarter: p99 33.4 ms > 22 ms
- hero-car-three-quarter: max frame 33.5 ms > 33 ms
- car-night-rain: fps 51.14988884735694 < 55
- car-night-rain: p95 33.4 ms > 16.8 ms
- car-night-rain: p99 33.4 ms > 22 ms
- car-night-rain: max frame 50.1 ms > 33 ms
- hud-driving: fps 47.13057942888825 < 55
- hud-driving: p95 33.4 ms > 16.8 ms
- hud-driving: p99 33.4 ms > 22 ms
- hud-driving: max frame 66.7 ms > 33 ms
