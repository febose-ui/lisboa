import { districtAt } from "../world/districts";
import { createAudioCues } from "./audio-cues";
import type { GameRuntime } from "./runtime";
import type { MovingSound } from "../audio";
import type { Vec3 } from "../contracts";

const SHORE_PROBES = Array.from({ length: 8 }, (_, index) => {
  const heading = (index * Math.PI) / 4;
  return { x: Math.cos(heading), z: Math.sin(heading) };
});

function nearestSound<T extends { readonly position: Vec3 }>(
  candidates: readonly T[],
  listener: Vec3,
  range: number,
  audible: (candidate: T) => boolean,
) {
  let nearest: T | undefined;
  let distance = range;
  for (const candidate of candidates) {
    if (!audible(candidate)) continue;
    const { position } = candidate;
    const next = Math.hypot(
      position.x - listener.x,
      position.y - listener.y,
      position.z - listener.z,
    );
    if (next >= distance) continue;
    nearest = candidate;
    distance = next;
  }
  return nearest;
}

/** The slower shore, patrol and tram queries are shared across audio frames. */
export function createStreetAudio(runtime: GameRuntime) {
  const { world, audio, traffic } = runtime;
  const cues = createAudioCues(runtime);
  let nextSoundUpdate = -1;
  let district: string | undefined;
  let soundShore: Vec3 | null = null;
  let soundSiren: MovingSound | undefined;
  let soundTram: MovingSound | undefined;

  return {
    get shore() {
      return soundShore;
    },
    get siren() {
      return soundSiren;
    },
    get tram() {
      return soundTram;
    },
    get ride() {
      return cues.ride;
    },
    get district() {
      return district;
    },
    sample(
      now: number,
      p: Vec3,
      transitTraffic: readonly { position: Vec3; velocity: Vec3; station?: string }[],
    ) {
      cues.update(now, p);
      if (audio?.enabled && now >= nextSoundUpdate) {
        nextSoundUpdate = now + 190;
        district = districtAt(p).id;
        const shore = world?.environment?.shoreField;
        soundShore = null;
        if (shore) {
          shoreSearch: for (const radius of [10, 28, 54, 92, 136]) {
            for (const direction of SHORE_PROBES) {
              const x = p.x + radius * direction.x;
              const z = p.z + radius * direction.z;
              if (shore.isWater(x, z)) {
                soundShore = { x, y: 1, z };
                break shoreSearch;
              }
            }
          }
        }
        soundSiren = nearestSound(
          traffic?.snapshots ?? [],
          p,
          125,
          (car) => car.policeMode !== undefined,
        );
        const tram = nearestSound(transitTraffic, p, 85, ({ station }) => !station);
        soundTram = tram && {
          position: tram.position,
          speedMps: Math.hypot(tram.velocity.x, tram.velocity.z),
        };
      }
    },
  };
}
