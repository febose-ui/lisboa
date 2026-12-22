import { DataTexture, LinearFilter } from "three";
export function falloff() {
  const data = new Uint8Array(64 * 64 * 4).fill(255);
  for (let i = 0; i < 4096; i++) {
    const d = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    data[i * 4 + 3] = 255 * Math.max(0, 1 - d * d) ** 3;
  }
  const texture = new DataTexture(data, 64, 64);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
