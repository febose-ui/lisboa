import * as THREE from "three";
import type { Vec3 } from "../contracts";

/**
 * World-space smoke and flame for damaged vehicles: a fixed pool of sprites
 * that rise, drift, grow and fade. Grey smoke below 40% integrity, black
 * smoke and flames for a wreck. One emitter serves every vehicle.
 */
const POOL = 48;

function puffTexture() {
  if (typeof document === "undefined") return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d");
  if (!g) return undefined;
  const gradient = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.55)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface Particle {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  flame: boolean;
  peak: number;
}

export function createSmokeEmitter(scene: THREE.Scene) {
  const texture = puffTexture();
  const group = new THREE.Group();
  group.name = "vehicle-smoke";
  scene.add(group);
  const particles: Particle[] = [];
  for (let i = 0; i < POOL; i++) {
    const material = new THREE.SpriteMaterial({
      map: texture ?? null,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    group.add(sprite);
    particles.push({
      sprite,
      material,
      age: 0,
      life: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 1,
      flame: false,
      peak: 0.5,
    });
  }
  let next = 0;
  // Deterministic jitter so screenshots repeat.
  let seed = 0x2f6e2b1;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const accumulators = new Map<string, number>();

  function spawn(at: Vec3, flame: boolean, darkness: number) {
    const p = particles[next]!;
    next = (next + 1) % POOL;
    p.age = 0;
    p.flame = flame;
    p.life = flame ? 0.45 + random() * 0.3 : 2.2 + random() * 1.4;
    p.vx = (random() - 0.5) * 0.6;
    p.vz = (random() - 0.5) * 0.6;
    p.vy = flame ? 1.4 + random() : 0.9 + random() * 0.6;
    p.size = flame ? 0.45 + random() * 0.25 : 0.6 + random() * 0.4;
    p.peak = flame ? 0.9 : 0.35 + 0.3 * darkness;
    p.sprite.position.set(
      at.x + (random() - 0.5) * 0.5,
      at.y + (random() - 0.5) * 0.2,
      at.z + (random() - 0.5) * 0.5,
    );
    p.material.blending = flame ? THREE.AdditiveBlending : THREE.NormalBlending;
    const shade = flame ? 1 : 0.75 - 0.62 * darkness;
    if (flame) p.material.color.setRGB(1, 0.45 + random() * 0.25, 0.12);
    else p.material.color.setRGB(shade, shade, shade * 0.98);
    p.material.needsUpdate = true;
    p.sprite.visible = true;
  }

  return {
    /**
     * Emits from `at` (a vehicle's bonnet) for `seconds`. `integrity` picks the
     * look: nothing above 0.4, thickening grey smoke below, black smoke and
     * flames at 0. `key` keeps a separate emission rate per vehicle.
     */
    emit(key: string, at: Vec3, integrity: number, seconds: number) {
      if (integrity >= 0.4) {
        accumulators.delete(key);
        return;
      }
      const wreck = integrity <= 0;
      const rate = wreck ? 14 : 3 + (0.4 - integrity) * 20;
      let acc = (accumulators.get(key) ?? 0) + rate * seconds;
      while (acc >= 1) {
        acc -= 1;
        spawn(at, false, wreck ? 1 : (0.4 - integrity) * 1.5);
        if (wreck && random() < 0.6) spawn(at, true, 0);
      }
      accumulators.set(key, acc);
    },
    update(seconds: number) {
      for (const p of particles) {
        if (!p.sprite.visible) continue;
        p.age += seconds;
        if (p.age >= p.life) {
          p.sprite.visible = false;
          continue;
        }
        const t = p.age / p.life;
        p.sprite.position.x += p.vx * seconds;
        p.sprite.position.y += p.vy * seconds;
        p.sprite.position.z += p.vz * seconds;
        p.vx += 0.25 * seconds; // a light breeze off the Tagus
        const grow = p.flame ? 1 - t * 0.5 : 1 + t * 2.6;
        p.sprite.scale.setScalar(p.size * grow);
        p.material.opacity = p.peak * Math.min(1, t * 6) * (1 - t);
      }
    },
    get active() {
      return particles.filter((p) => p.sprite.visible).length;
    },
    dispose() {
      scene.remove(group);
      for (const p of particles) p.material.dispose();
      texture?.dispose();
    },
  };
}
export type SmokeEmitter = ReturnType<typeof createSmokeEmitter>;
