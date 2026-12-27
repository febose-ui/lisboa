import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  type Scene,
} from "three";
import type { Vec2 } from "../../contracts";
import type { StreetGround } from "../../game/street-ground";

/** Sample the surveyed alignment at metre intervals, with a continuous normal
 * at each joint. Each grooved rail has a dark slot and polished running band. */
export function railStrip(
  points: readonly Vec2[],
  height: (x: number, z: number) => number | undefined,
) {
  const path: Vec2[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    for (let j = 0; j < steps; j++)
      path.push({ x: a.x + ((b.x - a.x) * j) / steps, z: a.z + ((b.z - a.z) * j) / steps });
  }
  if (!path.length) return;
  path.push(points[points.length - 1]!);
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)]!,
      b = path[Math.min(path.length - 1, i + 1)]!,
      p = path[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = (b.z - a.z) / length,
      nz = (a.x - b.x) / length;
    for (const sign of [-1, 1]) {
      for (const [left, right, tint, lift] of [
        [-0.09, -0.032, 0.036, 0.095],
        [-0.032, 0.032, 0.62, 0.102],
        [0.032, 0.064, 0.085, 0.096],
      ] as const) {
        const base = positions.length / 3;
        for (const edge of [left, right]) {
          const x = p.x + nx * sign * (0.45 + edge),
            z = p.z + nz * sign * (0.45 + edge);
          const y = height(x, z);
          if (y === undefined) return;
          positions.push(x, y + lift, z);
          colors.push(tint * 0.94, tint, tint * 1.04);
        }
        if (i) {
          const prev = base - 12;
          if (sign > 0) indices.push(prev, base, base + 1, prev, base + 1, prev + 1);
          else indices.push(prev, base + 1, base, prev, prev + 1, base + 1);
        }
      }
    }
  }
  return { positions, colors, indices };
}

export function bicaRails(
  scene: Scene,
  street: Pick<StreetGround, "getHeightAt" | "deckCount">,
  points: readonly Vec2[],
) {
  const geometry = new BufferGeometry();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.72,
    roughness: 0.29,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "Bica grooved steel rails";
  mesh.receiveShadow = true;
  mesh.visible = false;
  let installed = false;
  /** Decks under the line when the rails were laid, checked about once a second. */
  let decks = 0;
  let tick = 0;
  const middle = points[Math.floor(points.length / 2)]!;
  return {
    update(focus: Vec2) {
      const first = points[0]!;
      if (Math.hypot(first.x - focus.x, first.z - focus.z) > 480) {
        mesh.visible = false;
        return;
      }
      const deckCount = tick++ % 60 === 0 ? street.deckCount(middle, 130) : decks;
      if (!installed || deckCount !== decks) {
        const strip = railStrip(points, (x, z) => street.getHeightAt(x, z));
        if (!strip) return;
        decks = deckCount;
        geometry.dispose();
        geometry.setAttribute("position", new Float32BufferAttribute(strip.positions, 3));
        geometry.setAttribute("color", new Float32BufferAttribute(strip.colors, 3));
        geometry.setIndex(strip.indices);
        geometry.computeVertexNormals();
        scene.add(mesh);
        installed = true;
      }
      mesh.visible = true;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
