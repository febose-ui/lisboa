# R1 · GPU pass timings

Production runtime c528f42 on Apple M4 at DPR 1. Run the fixed-view rig against that preview with `LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r1/<preset> --preset=<preset> --only=praca-overview,rua-augusta-day,calcada-close,graca-skyline,hero-car-three-quarter,bridge-sunset,car-night-rain,hud-driving` for each preset. Regenerate with `node tools/perf/profile-report.mjs .cache/r1`.

Across all captured framesets the largest mean intervals are aa (9.96 ms), sharpen (9.76 ms), grade (9.65 ms). The per-pass intervals can exceed the independently measured frame duration in aggregate. The pass measurements include backend scheduling and render-target transitions. They cannot establish how much time removing a shader would save. All four performance gates failed. The original limits remain in force.

Investigate the final sharpen and grade together by eliminating the intermediate display target. Check AA for redundant multisample resolves and avoid sampling resolved depth outside effects which require it. Measure the effect on whole frames with identical cameras. Compare opaque geometry separately with stable nested distance tiers.

Times are milliseconds per frame, averaged over the rolling sample. The total is an independent whole-frame query. Bold cells mark the three longest pass intervals per view. A dash means that the pass did not run.

## low

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total  | aa        | bloom | grade | luminance | opaque    | shadow0 | shadow1 | sharpen   | transparent | Texture MiB |
| ---------------------- | ------ | --------- | ----- | ----- | --------- | --------- | ------- | ------- | --------- | ----------- | ----------- |
| praca-overview         | 15.924 | **5.728** | —     | 5.085 | **5.302** | 5.198     | 0.362   | 0.222   | **6.438** | 2.990       | 53.2        |
| rua-augusta-day        | 14.425 | **5.216** | —     | 4.238 | 4.431     | **5.148** | 0.384   | 0.271   | **5.764** | 2.703       | 53.7        |
| calcada-close          | 17.226 | **6.514** | —     | 5.608 | **6.146** | 5.740     | 0.427   | 0.246   | **7.131** | 4.039       | 53.7        |
| graca-skyline          | 13.915 | **5.635** | —     | 4.837 | **5.049** | 4.669     | 0.337   | 0.152   | **6.433** | 2.924       | 54.4        |
| hero-car-three-quarter | 14.425 | **5.649** | —     | 5.025 | **5.293** | 5.040     | 0.390   | 0.215   | **6.164** | 3.315       | 54.4        |
| bridge-sunset          | 11.299 | **5.405** | —     | 4.892 | 5.239     | **6.188** | 1.731   | 0.732   | **5.869** | —           | 53.0        |
| car-night-rain         | 16.215 | 4.791     | 5.054 | 4.357 | **5.343** | **7.548** | 1.343   | 0.509   | **5.176** | 4.925       | 57.4        |
| hud-driving            | 13.543 | **5.123** | —     | 4.468 | 5.032     | **7.339** | 0.420   | 0.225   | **5.524** | 4.679       | 57.4        |

## medium

1440×900, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total  | aa        | bloom | grade     | luminance | opaque    | shadow0 | shadow1 | shadow2 | sharpen   | transparent | Texture MiB |
| ---------------------- | ------ | --------- | ----- | --------- | --------- | --------- | ------- | ------- | ------- | --------- | ----------- | ----------- |
| praca-overview         | 12.785 | 4.454     | —     | **4.668** | 3.724     | **6.578** | 0.367   | 0.224   | 0.136   | **5.139** | 3.062       | 94.8        |
| rua-augusta-day        | 12.260 | 3.955     | —     | **4.091** | 3.269     | **6.077** | 0.414   | 0.223   | 0.178   | **4.541** | 2.680       | 95.4        |
| calcada-close          | 11.995 | 4.153     | —     | **4.265** | 3.575     | **5.679** | 0.403   | 0.200   | 0.158   | **4.696** | 2.972       | 95.4        |
| graca-skyline          | 11.199 | 3.597     | —     | **3.769** | 3.062     | **5.925** | 0.438   | 0.205   | 0.093   | **4.148** | 2.864       | 96.0        |
| hero-car-three-quarter | 11.732 | 3.847     | —     | **3.953** | 3.298     | **6.057** | 0.421   | 0.186   | 0.101   | **4.282** | 3.078       | 96.0        |
| bridge-sunset          | 9.714  | **3.539** | —     | **3.902** | 2.810     | 2.961     | 0.513   | 0.234   | 0.143   | **4.335** | —           | 94.6        |
| car-night-rain         | 19.247 | 5.320     | 4.836 | **5.400** | 4.555     | **5.526** | 0.472   | 0.209   | 0.102   | **5.999** | 4.002       | 99.0        |
| hud-driving            | 16.825 | 5.945     | —     | **6.086** | 5.708     | **8.250** | 0.344   | 0.183   | 0.096   | **6.504** | 5.082       | 99.1        |

## high

1920×1080, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total  | aa         | ao     | bloom      | grade      | luminance | opaque     | shadow0 | shadow1 | shadow2 | shadow3 | sharpen    | transparent | Texture MiB |
| ---------------------- | ------ | ---------- | ------ | ---------- | ---------- | --------- | ---------- | ------- | ------- | ------- | ------- | ---------- | ----------- | ----------- |
| praca-overview         | 27.765 | **9.440**  | 7.968  | 8.346      | 9.260      | 6.617     | **10.686** | 1.561   | 0.623   | 0.389   | 0.525   | **9.716**  | 6.277       | 179.2       |
| rua-augusta-day        | 31.013 | **11.408** | 10.485 | 11.009     | **11.157** | 5.754     | 9.809      | 1.828   | 0.894   | 0.468   | 0.429   | **11.696** | 5.385       | 179.2       |
| calcada-close          | 33.979 | **12.178** | 11.651 | **12.322** | 11.842     | 6.693     | 11.194     | 1.965   | 0.981   | 0.478   | 0.466   | **12.177** | 6.471       | 179.5       |
| graca-skyline          | 25.567 | **9.102**  | 7.384  | 7.941      | **8.900**  | 5.930     | 8.525      | 1.620   | 0.808   | 0.399   | 0.401   | **9.444**  | 5.701       | 179.9       |
| hero-car-three-quarter | 29.866 | **11.013** | 9.823  | 10.589     | **10.735** | 6.372     | 9.963      | 1.811   | 0.907   | 0.475   | 0.397   | **11.284** | 6.059       | 179.9       |
| bridge-sunset          | 19.610 | **7.205**  | 4.781  | 5.316      | **7.280**  | 3.274     | 4.226      | 0.457   | 0.241   | 0.114   | 0.119   | **7.617**  | —           | 179.0       |
| car-night-rain         | 34.139 | **13.484** | 12.844 | **13.441** | 12.806     | 7.563     | 8.768      | 2.131   | 1.070   | 0.505   | 0.309   | **13.213** | 7.211       | 179.0       |
| hud-driving            | 31.704 | **11.547** | 10.219 | 10.761     | **10.959** | 6.773     | 10.867     | 1.730   | 0.864   | 0.428   | 0.442   | **11.299** | 6.497       | 179.1       |

## ultra

2560×1440, Chromium 159.0.8154.6, ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)

| View                   | Total  | aa         | ao         | bloom      | grade      | luminance | opaque     | shadow0 | shadow1 | shadow2 | shadow3 | sharpen    | transparent | Texture MiB |
| ---------------------- | ------ | ---------- | ---------- | ---------- | ---------- | --------- | ---------- | ------- | ------- | ------- | ------- | ---------- | ----------- | ----------- |
| praca-overview         | 47.581 | **17.598** | 13.661     | 15.473     | **17.764** | 12.322    | **18.756** | 3.460   | 1.675   | 0.822   | 0.857   | 15.888     | 11.479      | 306.9       |
| rua-augusta-day        | 48.173 | **21.501** | 15.938     | 17.334     | **21.880** | 9.814     | 15.455     | 3.317   | 1.674   | 0.808   | 0.777   | **20.959** | 9.321       | 306.9       |
| calcada-close          | 59.979 | 19.808     | **22.437** | **23.809** | **20.117** | 11.994    | 18.851     | 3.710   | 1.458   | 0.978   | 1.210   | 17.880     | 11.414      | 307.2       |
| graca-skyline          | 43.829 | **17.955** | 12.430     | **13.778** | **16.294** | 9.708     | 12.811     | 2.872   | 1.497   | 0.743   | 0.661   | 13.442     | 9.221       | 307.6       |
| hero-car-three-quarter | 48.648 | **17.171** | **17.100** | 16.540     | **17.552** | 10.305    | 15.752     | 3.205   | 1.510   | 0.836   | 0.808   | 16.240     | 9.758       | 307.6       |
| bridge-sunset          | 41.115 | **16.526** | 12.156     | 13.416     | **15.373** | 9.207     | 13.436     | 2.917   | 1.452   | 0.717   | 0.724   | **15.997** | —           | 306.7       |
| car-night-rain         | 68.258 | **26.440** | **26.514** | **28.024** | 24.553     | 13.631    | 15.150     | 3.833   | 2.053   | 1.004   | 0.898   | 21.481     | 13.038      | 306.7       |
| hud-driving            | 54.596 | 17.318     | **20.922** | **20.778** | 17.718     | 11.805    | **18.320** | 3.310   | 1.776   | 0.886   | 0.856   | 15.709     | 11.252      | 306.8       |
