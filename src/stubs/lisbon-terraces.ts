import { Mesh, MeshStandardMaterial, ConeGeometry } from "three";
import type { TerrainSampler } from "../contracts";
import { CarvedStone } from "../world/landmarks/stone";

// Distances along the pedestrian blocks, measured from the arch. The two
// building lines are 6–7 m off centre. Leave the cross streets open.
export const terraces = [
  [4.5, 58],
  [4.5, 62],
  [4.5, 66],
  [4.5, 70],
  [-5, 72],
  [-5, 76],
  [-5, 80],
  [-5, 84],
  [4.8, 108],
  [4.8, 112],
  [4.8, 116],
] as const;

export function augustaPoint(across: number, along: number) {
  return { x: -28.125 + 0.957 * across - 0.29 * along, z: -91.699 - 0.29 * across - 0.957 * along };
}
export function ruaAugusta(terrain: TerrainSampler) {
  const stone = new CarvedStone(0.045);
  const bronze = "#333936",
    wood = "#945b38",
    cream = "#f4e3ba";
  for (const [across, along] of terraces) {
    const { x, z } = augustaPoint(across, along);
    const y = terrain.getHeightAt(x, z);
    if (y === undefined) continue;
    const fabric = across < 0 ? cream : along > 90 ? "#34706b" : "#b74b38";
    stone.cylinder(0.043, 0.056, 2.88, 8, { x, y: y + 1.44, z }, bronze);
    stone.cylinder(0.08, 1.51, 0.55, 10, { x, y: y + 2.67, z }, fabric);
    stone.cylinder(1.51, 1.51, 0.15, 10, { x, y: y + 2.33, z }, fabric);
    stone.cylinder(1.517, 1.517, 0.03, 10, { x, y: y + 2.27, z }, across < 0 ? wood : cream);
    stone.sphere(0.089, { x, y: y + 2.99, z }, bronze, 6, 4);
    stone.cylinder(0.48, 0.48, 0.07, 12, { x, y: y + 0.78, z }, cream);
    stone.cylinder(0.3, 0.34, 0.11, 8, { x, y: y + 0.055, z }, bronze);
    for (const side of [-1, 1]) {
      const cx = x + 0.225 * side,
        cz = z + 0.735 * side;
      stone.cylinder(0.245, 0.24, 0.065, 8, { x: cx, y: y + 0.46, z: cz }, wood);
      for (const dx of [-0.135, 0.135])
        for (const dz of [-0.135, 0.135]) {
          const back = dz * side > 0;
          stone.cylinder(
            0.021,
            0.028,
            back ? 1.06 : 0.6,
            5,
            { x: cx + dx, y: y + (back ? 0.37 : 0.14), z: cz + dz },
            bronze,
          );
        }
      for (const h of [0.72, 0.84])
        stone.box(
          0.41,
          0.084,
          0.055,
          { x: cx + 0.045 * side, y: y + h, z: cz + 0.15 * side, rotationY: 0.294 },
          wood,
        );
      stone.cylinder(
        0.075,
        0.054,
        0.107,
        8,
        { x: x + 0.18 * side, y: y + 0.87, z: z + 0.22 * side },
        cream,
      );
    }
    if (along === 58 || along === 84 || along === 108) {
      const px = x - 0.4,
        pz = z - 1.42;
      stone.cylinder(0.34, 0.24, 0.61, 9, { x: px, y: y + 0.27, z: pz }, "#ac5332");
      stone.cylinder(0.38, 0.38, 0.095, 9, { x: px, y: y + 0.54, z: pz }, "#c6754c");
      stone.cylinder(0.06, 0.085, 1.3, 6, { x: px, y: y + 1, z: pz }, wood);
      for (let i = 0; i < 8; i++)
        stone.sphere(
          0.39,
          {
            x: px + 0.26 * Math.cos(i * 2),
            y: y + 1.48 + i * 0.075,
            z: pz + 0.26 * Math.sin(i * 2),
          },
          i % 2 ? "#517739" : "#385733",
          7,
          5,
        );
    }
  }
  // Suspended festoon lines sag toward the pendant, between facing walls.
  const colours = ["#bd4235", "#d9a124", "#28675c", "#efdfc3", "#416588"];
  for (const along of [28, 42, 59, 76, 98, 114]) {
    const anchor = augustaPoint(0, along);
    const ground = terrain.getHeightAt(anchor.x, anchor.z);
    if (ground === undefined) continue;
    const base = ground + 6.05;
    for (let i = -13; i <= 13; i++) {
      const across = i * 0.52;
      const { x, z } = augustaPoint(across, along);
      const y = base + 0.024 * across ** 2;
      stone.box(
        0.55,
        0.029,
        0.035,
        { x, y, z, rotationY: 0.294, rotationZ: Math.atan(0.048 * across) },
        bronze,
      );
      if (i !== 0 && Math.abs(i) < 12) {
        stone.add(
          new ConeGeometry(0.21, 0.56, 3),
          {
            x,
            y: y - 0.26,
            z,
            rotationY: 0.294 + i * 0.11,
            rotationX: Math.PI + 0.2 * Math.sin(i + along),
          },
          colours[(i + along) % 5]!,
        );
      }
    }
    const { x, z } = anchor;
    stone.cylinder(0.024, 0.024, 0.52, 6, { x, y: base - 0.25, z }, bronze);
    stone.cylinder(0.06, 0.32, 0.23, 10, { x, y: base - 0.57, z }, bronze);
    stone.sphere(0.156, { x, y: base - 0.7, z }, cream, 8, 6);
  }
  const geometry = stone.build();
  if (!geometry) return;
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
  );
  mesh.name = "Rua Augusta esplanadas";
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
