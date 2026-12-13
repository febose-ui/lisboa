# R1 · GPU pass timings

Production runtime e40e646 on Apple M4 at DPR 1. Run the fixed-view rig against that preview with `LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r1/<preset> --preset=<preset> --only=praca-overview,rua-augusta-day,calcada-close,graca-skyline,hero-car-three-quarter,bridge-sunset,car-night-rain,hud-driving` for each preset. Regenerate with `node tools/perf/profile-report.mjs .cache/r1`.

Timing method: fenced. ANGLE Metal's elapsed timer queries are inclusive on this machine, so the capture harness serialises a short fenced window with one-pixel readbacks and subtracts an empty round trip. This makes neighbouring passes comparable, but it also drains the GPU pipeline; use the numbers for pass attribution and budget enforcement, not as proof of the unconstrained frame rate. Whole-frame pacing is enforced separately from the unfenced five-second frame-time sample.

Across all captured framesets the largest mean pass intervals are opaque (0.68 ms), luminance (0.20 ms), bloom (0.18 ms).

Times are milliseconds per frame, averaged over the fenced sample. The total is the independent whole-frame fence. Bold cells mark the three longest pass intervals per view. A dash means that the pass did not run.

## low

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

View | Total | aa | grade | luminance | opaque | shadow0 | shadow1 | sharpen | transparent | Texture MiB
--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---
praca-overview | 0.595 | 0.032 | 0.028 | **0.150** | **0.303** | — | — | 0.035 | **0.047** | 43.5
rua-augusta-day | 0.613 | 0.037 | **0.052** | **0.135** | **0.298** | — | — | 0.050 | 0.042 | 65.5
calcada-close | 0.750 | 0.050 | 0.042 | **0.227** | **0.328** | — | — | 0.047 | **0.057** | 65.5
graca-skyline | 0.753 | 0.047 | **0.057** | **0.258** | **0.298** | — | — | 0.052 | 0.042 | 66.1
hero-car-three-quarter | 0.790 | 0.040 | 0.040 | **0.278** | **0.320** | — | — | 0.047 | **0.065** | 66.1
bridge-sunset | 0.548 | 0.052 | **0.067** | **0.143** | **0.232** | — | — | 0.055 | — | 43.2
car-night-rain | 0.593 | 0.042 | **0.060** | **0.148** | **0.247** | — | — | 0.048 | 0.048 | 64.6
hud-driving | 0.858 | 0.040 | 0.050 | **0.172** | **0.420** | **0.068** | 0.000 | 0.047 | 0.062 | 65.2

## medium

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

View | Total | aa | ao | bloom | grade | luminance | opaque | shadow0 | shadow1 | shadow2 | sharpen | transparent | Texture MiB
--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---
praca-overview | 0.960 | 0.072 | 0.082 | **0.142** | 0.052 | **0.195** | **0.318** | — | — | — | 0.053 | 0.047 | 109.0
rua-augusta-day | 0.860 | 0.063 | 0.072 | **0.142** | 0.048 | **0.165** | **0.277** | — | — | — | 0.042 | 0.052 | 130.9
calcada-close | 0.960 | 0.060 | 0.065 | **0.135** | 0.050 | **0.187** | **0.362** | — | — | — | 0.052 | 0.050 | 130.9
graca-skyline | 1.055 | 0.055 | 0.078 | **0.187** | 0.035 | **0.272** | **0.340** | — | — | — | 0.037 | 0.052 | 131.5
hero-car-three-quarter | 1.142 | 0.068 | 0.087 | **0.153** | 0.045 | **0.222** | **0.463** | — | — | — | 0.048 | 0.055 | 131.5
bridge-sunset | 0.812 | 0.087 | 0.063 | **0.192** | 0.057 | **0.110** | **0.247** | — | — | — | 0.057 | — | 108.7
car-night-rain | 1.047 | 0.065 | 0.073 | **0.200** | 0.048 | **0.178** | **0.363** | — | — | — | 0.055 | 0.063 | 130.0
hud-driving | 1.330 | 0.085 | 0.097 | **0.202** | 0.065 | **0.290** | **0.390** | 0.088 | 0.000 | 0.002 | 0.050 | 0.062 | 130.6

## high

1920×1080, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

View | Total | aa | ao | bloom | grade | luminance | opaque | shadow0 | shadow1 | shadow2 | shadow3 | sharpen | transparent | Texture MiB
--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---
praca-overview | 1.070 | 0.078 | 0.113 | **0.265** | 0.058 | **0.153** | **0.238** | — | — | — | — | 0.065 | 0.098 | 155.2
rua-augusta-day | 0.928 | 0.060 | 0.060 | **0.173** | 0.045 | **0.102** | **0.338** | — | — | — | — | 0.060 | 0.090 | 176.6
calcada-close | 0.807 | 0.057 | 0.070 | **0.138** | 0.048 | **0.083** | **0.315** | — | — | — | — | 0.040 | 0.055 | 176.9
graca-skyline | 0.987 | 0.065 | 0.050 | **0.142** | 0.048 | **0.247** | **0.340** | — | — | — | — | 0.053 | 0.042 | 177.2
hero-car-three-quarter | 0.830 | 0.082 | 0.063 | **0.175** | 0.033 | 0.080 | **0.250** | — | — | — | — | 0.042 | **0.105** | 177.2
bridge-sunset | 0.750 | 0.080 | 0.068 | **0.167** | 0.050 | **0.123** | **0.207** | — | — | — | — | 0.055 | — | 154.6
car-night-rain | 0.943 | 0.080 | 0.077 | **0.203** | 0.043 | **0.112** | **0.315** | — | — | — | — | 0.042 | 0.072 | 176.2
hud-driving | 1.617 | 0.102 | 0.138 | **0.333** | 0.065 | **0.153** | **0.480** | 0.130 | 0.000 | 0.003 | 0.000 | 0.067 | 0.145 | 176.6

## ultra

2560×1440, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

View | Total | aa | ao | bloom | grade | luminance | opaque | shadow0 | shadow1 | shadow2 | shadow3 | sharpen | transparent | Texture MiB
--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---
praca-overview | 1.690 | 0.098 | 0.165 | **0.340** | 0.060 | **0.253** | **0.597** | — | — | — | — | 0.040 | 0.137 | 250.8
rua-augusta-day | 2.008 | 0.118 | 0.133 | **0.313** | 0.058 | **0.228** | **1.020** | — | — | — | — | 0.037 | 0.100 | 272.1
calcada-close | 2.032 | 0.137 | 0.155 | **0.457** | 0.092 | **0.287** | **0.633** | — | — | — | — | 0.085 | 0.187 | 262.5
graca-skyline | 3.552 | 0.127 | 0.117 | **0.318** | 0.047 | **0.453** | **2.345** | — | — | — | — | 0.060 | 0.085 | 272.3
hero-car-three-quarter | 3.055 | 0.132 | 0.215 | **0.468** | 0.087 | **0.293** | **1.527** | — | — | — | — | 0.088 | 0.245 | 273.2
bridge-sunset | 0.895 | 0.078 | 0.090 | **0.205** | 0.045 | **0.120** | **0.292** | — | — | — | — | 0.065 | — | 250.4
car-night-rain | 8.152 | 0.138 | 0.167 | **0.365** | 0.067 | **0.285** | **6.873** | — | — | — | — | 0.070 | 0.187 | 252.1
hud-driving | 1.803 | 0.095 | 0.138 | **0.327** | 0.057 | **0.173** | **0.758** | 0.082 | 0.005 | 0.003 | 0.005 | 0.053 | 0.107 | 251.7

