import * as THREE from "three";

const SIZE = 128;

/** A wrap-safe value field. Each channel uses a separate seed. */
function noiseField(cells: number, seed: number) {
  const lattice = new Float32Array(cells * cells);
  for (let i = 0; i < lattice.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    lattice[i] = (seed >>> 0) / 0x100000000;
  }
  const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)]!;
  return (u: number, v: number) => {
    const x = u * cells;
    const y = v * cells;
    const col = Math.floor(x);
    const row = Math.floor(y);
    const dx = x - col;
    const dy = y - row;
    const a = dx * dx * (3 - 2 * dx);
    const b = dy * dy * (3 - 2 * dy);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(col, row), at(col + 1, row), a),
      THREE.MathUtils.lerp(at(col, row + 1), at(col + 1, row + 1), a),
      b,
    );
  };
}

/** Original periodic normal slopes in RG and two independent cloud fields in BA. */
export function createWeatherDetailTexture(): THREE.DataTexture {
  const wave = noiseField(12, 0x125ba);
  const fine = noiseField(25, 0x537db);
  const clouds = noiseField(8, 0x217aa);
  const cloudsFine = noiseField(19, 0x724b9);
  const heights = new Float32Array(SIZE * SIZE);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const pack = (value: number) => Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      const u = col / SIZE;
      const v = row / SIZE;
      const index = row * SIZE + col;
      const broad = clouds(u, v);
      const detail = cloudsFine(u, v);
      heights[index] = wave(u, v) * 0.78 + fine(u, v) * 0.22;
      data[index * 4 + 2] = pack(broad * 0.75 + detail * 0.25);
      data[index * 4 + 3] = pack(detail);
    }
  }
  const heightAt = (col: number, row: number) =>
    heights[((row + SIZE) % SIZE) * SIZE + ((col + SIZE) % SIZE)]!;
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      const index = (row * SIZE + col) * 4;
      data[index] = pack(0.5 + 2.4 * (heightAt(col + 1, row) - heightAt(col - 1, row)));
      data[index + 1] = pack(0.5 + 2.4 * (heightAt(col, row + 1) - heightAt(col, row - 1)));
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.name = "lisboa-weather-detail";
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
