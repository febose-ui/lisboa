# R8 C13 performance

Measured in headless Chromium on Apple M4 with ANGLE Metal. The second profile uses Chromium
3× CPU throttling starting at 1440 × 810 in the same 1920 × 1080 viewport. Reducing the
render scale relieves fill pressure. Neither profile measures a 2020 GPU. M5 stays open.

- The automatic preset for a fresh hardware session is Balanced. If scaling down to 80% or
  below still leaves sustained misses, the current tab recommends Fast. Software starts at Fast.
  Manual settings and explicit graphics URLs take precedence. The browser test induces stalls
  to check fallback, menu sync, switching to Cinematic and back, and reload behavior.
- Balanced keeps HDR for the scene and bloom. The graded output going into FXAA uses RGBA8
  without depth. Fast releases post targets. At 1080p the display texture alone saves 7.91 MiB.
- Terrain and road surfaces are culled against their actual bounds. Near façades can hide a
  distant box only when the rays to all eight corners cross one opaque wall. Lamp batches
  retire past 265 m. Daytime traffic beyond 56 m uses a single diffuse mesh per car with
  simple tyres. Full rigs return inside 48 m, at night and when taking the wheel.
- Traffic indexes a 464 m neighbourhood, with room for travel and routing beyond the 280 m
  retirement radius. A distant tile swap no longer rebuilds the entire graph. Scooter and
  tuk-tuk paints are released even if they had no visible mesh. Unloading the Praça releases
  parked instance buffers as well as geometry.

### Reproduce on the dev server

```sh
node tools/play/quality.mjs
node tools/play/laptop.mjs .cache/play/native
LISBOA_CPU=3 node tools/play/laptop.mjs .cache/play/throttle
LISBOA_DRIVE_SPEED=21 node tools/play/coastal-drive.mjs .cache/play/drive --benchmark --closed-road --video
LISBOA_GFX=fast node tools/play/laptop.mjs .cache/play/fast
LISBOA_MINUTES=40 LISBOA_HEAPS=1 node tools/play/laptop.mjs .cache/play/memory
```

The four probes use live traffic and fixed car poses at 15:00. They sample after three seconds
of settling. FPS is the last second of animation callbacks, rounded by frame count. Draws and
triangles are the last 60 frames. Traffic can vary between runs. Full-size captures and raw
measurements are in [the C13 evidence directory](../screenshots/r8/c13/).

| Pose   | Balanced draws before → after | Triangles before → after | Native FPS | 3× CPU FPS before → after |
| ------ | ----------------------------: | -----------------------: | ---------: | ------------------------: |
| Praça  |                     175 → 164 |        463,208 → 453,654 |    60 → 60 |                   59 → 59 |
| Baixa  |                     290 → 198 |        396,927 → 372,717 |    60 → 60 |                   60 → 45 |
| Alfama |                     193 → 158 |        309,226 → 290,809 |    60 → 60 |                   60 → 60 |
| Belém  |                       67 → 65 |          97,798 → 97,728 |    60 → 60 |                   60 → 60 |

The worst native interval in the four sampling windows was 16.8 ms before and after.
Estimated 2D textures at the Praça fell from 65.52 to 57.61 MiB. The throttled profile
uses a 0.75 device scale. The first after run dropped to 1296 × 729 in Baixa with a worst
interval of 49.9 ms, then to 1152 × 648 in Alfama. All four before samples kept 1440 × 810.
A second throttled run reached 58/54/55/59 fps, with a 50.1 ms spike in Baixa. There
is still a gap to 60 fps under CPU load. These measurements include WebGL allocation probes
and can be sensitive to machine load. The drive uses a separate plain frame timer.

Fast at native 1080p reached 60/60/60/59 fps. At the Praça it used 33.88 MiB of tracked
textures, 46 GL programs and 162 draws, down from 57.61 MiB, 81 programs and 164 draws
on Balanced. The daytime scene skips bloom, so Fast saves the display and FXAA passes.
The picker test also checks that changing volume cannot save a transient Fast recommendation
as the player's permanent preference.

### Coastal drive

The live-traffic pilot ran into a standing queue and ended in arrest. For the matched runs
I used the QA-only closed road switch to suppress civilian spawning and police dispatch.
The real road graph, pedestrians, transit, streaming, dynamics and world renderer stayed
active. This measures a 6,548 m streaming run at up to 75.5 km/h with 1440 × 900 Balanced
and canvas recording. It cannot certify live pursuit performance.

| Recorded run | Seconds | Frames | p99 ms | Worst ms | Over 50 ms | Recoveries |
| ------------ | ------: | -----: | -----: | -------: | ---------: | ---------: |
| Before       |  324.49 | 19,449 |   16.8 |    133.3 |          3 |          0 |
| After        |  324.62 | 19,474 |   16.8 |     49.9 |          0 |          0 |

All three original stalls were in the first 17 seconds near (-142, 133), (-246, 165) and
(-324, 189). The first optimisation pass still had three misses. Switching DEM detail on
the four tiles of the Praça rebuilt 5,769 walkable cells and reset the crowd each time.
Both detail levels carry the same road and building masks. The grid now survives height
changes and rebuilds when furniture changes. The regression test changes detail under a
live crowd. Across the final 939 samples, three isolated samples had no tyres touching down.
There were no browser errors. See [the 12× canvas replay](../screenshots/r8/c13/drive-12x.webm)
and [frame summary](../screenshots/r8/c13/after-closed.json) for locations. Real-time files
remain local under `.cache/r8/{before-closed,final-closed}/baixa-belem.webm`.

### Memory

Repeated five-minute circuits revisit each of the four poses with live traffic. The probe forces
a V8 garbage collection before sampling JS heap and backing storage at each stop. A WeakMap
tracks GL objects without retaining them. The estimates count 2D texture and vertex/index
buffer allocation less explicit deletion. They exclude driver copies, back buffers, depth
renderbuffers and cube maps. Direct GPU residency is unavailable.

The [first 30 minutes](../screenshots/r8/c13/memory-before.json) failed the retention guard.
At Belém the count climbed 414 → 428 → 442 → 456 → 470 → 484, adding exactly 10,112
buffer bytes per circuit. The shared mesh cleanup released geometry and materials but missed
the instance transforms of Praça benches, lamps and kiosks. Disposing instanced meshes on
unload fixes this path. The unit test counted no disposal events before the change.
Average JS heap rose from 46.16 MiB on lap two to 48.55 MiB on lap six.

The [40-minute repeat](../screenshots/r8/c13/memory-furniture.json) held exactly 400 buffers
and 4,774,997 buffer bytes in Belém. Mean JS heap still grew from 46.63 to 49.08 MiB over
laps two through eight and tripped the guard. [V8 categories](../screenshots/r8/c13/heap-furniture.json)
include 1,014,304 extra bytes of code. The same snapshots also counted 111 → 270 live
LocalPedestrian objects at the identical Belém pose. A rider on a distant 28E tram kept
its origin crowd and walking graph alive. A ticket now carries identity, heading and station
across eviction and gives up its reference to the source as soon as the crowd leaves range.
The regression test failed before this change. It clears the origin while the tram is away
and checks that the same rider still gets off with the original heading.

The 3× CPU profile also highlighted surface classification and pedestrian snapshots. Each
chunk can now cache up to 64 local lists of roads and areas for tyre and foot probes. The
final weights are evaluated at the exact contact point. A unit grid checks the result at
2,010 points including cell edges and the longer distance to kerbs used inside residential
blocks. Each walker takes a single position snapshot before checking nearby hazards.

The [final 30-minute soak](../screenshots/r8/c13/memory.json) passed with zero browser errors
over 106,946 frames. V8 snapshots at minutes 10 and 30 both held **52** LocalPedestrian
instances at Belém. Each visit held the same 400 buffers and 4,774,997 buffer bytes.
The [heap breakdown](../screenshots/r8/c13/heap-categories.json) includes a 0.76 MiB increase
in V8 code. The mean JS heap rose 0.81 MiB between laps two and six and showed
no sustained growth over the last three laps. The totals fluctuated within a 0.15 MiB range over those three laps. Live traffic affects memory between circuits. The guard flags monotonic
growth above 5% after warm-up. Absolute driver VRAM remains unknown.

| Circuit ending at | Mean JS heap MiB | Mean backing storage MiB | Estimated GL MiB |
| ----------------- | ---------------: | -----------------------: | ---------------: |
| 5 min             |            41.28 |                    51.99 |            77.80 |
| 10 min            |            45.67 |                    52.56 |            78.57 |
| 15 min            |            46.10 |                    52.28 |            77.78 |
| 20 min            |            46.53 |                    52.48 |            78.05 |
| 25 min            |            46.38 |                    52.50 |            78.06 |
| 30 min            |            46.48 |                    52.15 |            77.90 |

The drive was recorded after the streaming fix, before the final resource cleanup and CPU
changes. The soak and subsequent district samples include the cleanup. Adjust
`LISBOA_MINUTES` to 30 for the last run. Heap snapshots are opt-in local files.

### Final checks

After the CPU changes, [native](../screenshots/r8/c13/final-native.json) and
[3× CPU](../screenshots/r8/c13/final-throttle.json) both recorded 60 fps and a 16.8 ms worst
sample in each window. Native draws were 164/198/159/65 with 453,891/372,577/292,633/97,728
triangles. Throttled buffers stayed at 1440 × 810. Machine load was lower for these runs,
so the earlier misses above are still relevant. The comparisons are directional.

Lint, format, strict build, 858 unit passes (one skipped), four E2E passes (two gated), the quality test, the five-star
chase and repaint (86 seconds to lose pursuit) and the fixture/Lisbon/Bica smokes passed
(308/351/700 frames, zero browser errors). SwiftShader timed out twice with other tests
running, once on boot and once loading Monsanto. Both passed in isolation without changing
timeouts. See also the play audit under R8 verification of C12.
