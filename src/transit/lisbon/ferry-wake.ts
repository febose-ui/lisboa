import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  DataTexture,
  LinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import { WATER_LEVEL } from "../../world/env/water";

/** One shared wake mesh. Faded bands follow the chines, then spread out
 * behind the two propellers. Local z=0 sits at the stern so a slow ferry
 * leaves a shorter trail without pulling it through the bow. */
export function buildWake() {
  const position: number[] = [],
    colour: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  let seed = 341;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (const side of [-1, 1]) {
    for (const band of [0, 1, 2]) {
      const offset = position.length / 3;
      const wash = band === 0;
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        const z = wash ? t * 46 : -34 + t * 83;
        const line = wash ? 3.45 + t * 1.1 : 4.65 + (z + 34) * (0.13 + 0.041 * band);
        const width = (wash ? 1.18 + t * 2.15 : 0.23 + t * 1.63) * (0.64 + 0.6 * random());
        const strength =
          (1 - t) ** 1.55 * (wash ? 0.87 : 0.65) * Math.min(1, (i + (wash ? 4 : 0)) / 4);
        const x = line + (random() - 0.5) * width * 0.5;
        for (let j = 0; j <= 4; j++) {
          const dx = (j - 2) / 2;
          position.push(side * (x + dx * width), 0, z);
          colour.push(0.65, 0.94, 1, (1 - Math.abs(dx)) * strength * (0.55 + 0.45 * random()));
          uv.push(dx * width * 0.3 + side * band, z * 0.16);
          if (i && j) {
            const a = offset + i * 5 + j;
            indices.push(a - 6, a - 5, a, a - 6, a, a - 1);
          }
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colour, 4));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  // A small periodic texture breaks the highlights up as the wake slides aft.
  const noise = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < noise.length; i += 4) {
    const value = random();
    noise.set([255, 255, 255, Math.round(255 * value * value)], i);
  }
  const foam = new DataTexture(noise, 64, 64);
  foam.name = "ferry-wake-foam-noise";
  foam.colorSpace = SRGBColorSpace;
  foam.wrapS = foam.wrapT = RepeatWrapping;
  foam.magFilter = foam.minFilter = LinearFilter;
  foam.needsUpdate = true;
  return { geometry, foam };
}

export function positionWake(wake: Mesh, speed: number, y: number, distance: number) {
  wake.visible = speed > 0.6 && distance < 520;
  if (!wake.visible) return;
  const power = Math.min(1, speed / 9);
  wake.position.set(0, WATER_LEVEL + 0.038 - y, 19.5);
  wake.scale.set(0.84 + 0.16 * power, 1, power);
}
