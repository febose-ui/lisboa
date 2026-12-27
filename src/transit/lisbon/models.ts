import * as THREE from "three";
import { MeshKit } from "../../world/landmarks/lisbon/kit";

export { buildTramGeometry, TRAM_HALF_LENGTH, TRAM_HALF_WIDTH } from "./tram-model";

/** A funicular cabin with a stepped floor for a steep grade. */
export function buildFunicularGeometry(color = "#f0b323") {
  const kit = new MeshKit();
  const glow = new MeshKit();
  kit.box(0, 0.35, 0, 1.0, 0.25, 4.2, 0, "#2d2a26");
  for (let i = 0; i < 3; i++) {
    const z = -2.8 + i * 2.8;
    kit.box(0, 1.35, z, 1.05, 0.7, 1.35, 0, color);
    kit.box(0, 2.25, z, 1.02, 0.35, 1.3, 0, "#2a3a44");
    kit.box(0, 2.72, z, 1.08, 0.12, 1.4, 0, "#eee3c8");
  }
  glow.box(0, 1.6, -4.25, 0.3, 0.12, 0.03, 0, "#fff4cf");
  glow.box(0, 1.6, 4.25, 0.3, 0.12, 0.03, 0, "#fff4cf");
  return { body: kit.build().scale(1, 1, 0.73), lights: glow.build().scale(1, 1, 0.73) };
}

/** Short Bica car with a stepped roof, cream stiles and recessed windows. */
export function buildBicaGeometry() {
  const kit = new MeshKit();
  const yellow = "#dba324";
  const cream = "#e8dbc1";
  const glass = "#354850";
  const rail = "#403c35";
  kit.box(0, 0.3, 0, 0.91, 0.22, 3.02, 0, rail);
  for (const z of [-1.76, 1.76]) {
    for (const x of [-0.72, 0.72]) kit.box(x, 0.18, z, 0.18, 0.17, 0.31, 0, "#272728", 0.84);
  }
  for (const bay of [-1, 0, 1]) {
    const z = bay * 2.03;
    const step = bay * 0.12;
    kit.box(0, 0.97 + step, z, 1.024, 0.53, 1.018, 0, yellow);
    kit.box(0, 0.55 + step, z, 1.038, 0.036, 1.018, 0, "#752f25");
    kit.box(0, 1.87 + step, z, 1.01, 0.38, 1.016, 0, cream);
    kit.box(0, 2.32 + step, z, 1.065, 0.092, 1.025, 0, cream, 0.94);
    kit.box(0, 2.423 + step, z, 1.032, 0.065, 1.025, 0, "#8e8f85", 0.86);
    for (const side of [-1, 1]) {
      const x = side * 1.019;
      for (const window of [-0.48, 0.48]) {
        kit.box(x, 1.895 + step, z + window, 0.014, 0.274, 0.409, 0, glass, 0.96);
        kit.box(x + side * 0.016, 1.747 + step, z + window, 0.006, 0.027, 0.403, 0, "#637779");
      }
      if (bay === 0) {
        for (const jamb of [-0.9, 0.9]) kit.box(x, 1.34, jamb, 0.021, 0.8, 0.022, 0, rail);
        kit.box(x + side * 0.042, 1.26, 0.12, 0.021, 0.035, 0.11, 0, "#b0a48e");
        kit.box(x, 0.45, 0, 0.18, 0.046, 0.88, 0, rail);
      }
    }
  }
  for (const end of [-1, 1]) {
    const z = end * 3.053;
    for (const x of [-0.42, 0.42])
      kit.box(x, 1.895 + end * 0.12, z, 0.375, 0.266, 0.014, 0, glass, 0.95);
    kit.box(0, 0.57 + end * 0.12, z, 0.89, 0.075, 0.085, 0, rail);
    kit.box(0, 1.15 + end * 0.12, z + end * 0.012, 0.15, 0.112, 0.034, 0, rail);
    kit.box(0, 1.15 + end * 0.12, z + end * 0.05, 0.112, 0.079, 0.016, 0, "#eee4c9", 0.93);
  }
  return kit.build();
}

export function createTransitMaterials() {
  return {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }),
    tramGlass: new THREE.MeshStandardMaterial({
      color: "#7398a0",
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
    lights: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      emissive: "#fff1c8",
      emissiveIntensity: 0.15,
    }),
    rail: new THREE.MeshStandardMaterial({
      color: "#b9bcbd",
      roughness: 0.4,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    wire: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.32,
    }),
    wake: new THREE.MeshBasicMaterial({
      color: "#ffffff",
      vertexColors: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  };
}
export type TransitMaterials = ReturnType<typeof createTransitMaterials>;
