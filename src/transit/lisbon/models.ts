import * as THREE from "three";
import { MeshKit } from "../../world/landmarks/lisbon/kit";

/**
 * Original low-poly transit models, vertex coloured, one geometry each.
 * Local frame: forward is −Z, up +Y, origin on the rails/water line.
 */

const TRAM_YELLOW = "#f2b51d";
const TRAM_CREAM = "#efe6cf";
const TRAM_GLASS = "#22313a";
const TRAM_DARK = "#2a2a2a";
const TRAM_ROOF = "#8f9190";

export const TRAM_HALF_LENGTH = 4.3;
export const TRAM_HALF_WIDTH = 1.12;

/** A two-axle Lisbon street tram: yellow lower body, cream window band. */
export function buildTramGeometry() {
  const kit = new MeshKit();
  const glow = new MeshKit();
  const L = TRAM_HALF_LENGTH;
  const W = TRAM_HALF_WIDTH;
  // Running gear and underframe.
  kit.box(0, 0.42, 0, W - 0.15, 0.22, L - 0.6, 0, TRAM_DARK);
  for (const z of [-1.6, 1.6])
    for (const x of [-0.5, 0.5]) kit.box(x, 0.38, z, 0.08, 0.34, 0.34, 0, "#1b1b1b");
  // Lower body and platforms.
  kit.box(0, 1.2, 0, W, 0.56, L, 0, TRAM_YELLOW);
  kit.box(0, 0.7, 0, W - 0.02, 0.08, L + 0.05, 0, "#d1361f"); // red rubbing strip
  // Window band: cream pillars over glass.
  kit.box(0, 2.15, 0, W - 0.08, 0.4, L - 0.25, 0, TRAM_GLASS);
  const bays = 7;
  for (let i = 0; i <= bays; i++) {
    const z = -L + 0.4 + ((2 * L - 0.8) * i) / bays;
    for (const side of [-1, 1]) kit.box(side * (W - 0.05), 2.15, z, 0.05, 0.4, 0.1, 0, TRAM_CREAM);
  }
  // Ends: windscreens, dash and destination boxes.
  for (const end of [-1, 1]) {
    kit.box(0, 2.15, end * (L - 0.2), W - 0.12, 0.4, 0.06, 0, TRAM_GLASS);
    kit.box(0, 1.25, end * (L + 0.18), W - 0.25, 0.5, 0.18, 0, TRAM_YELLOW, 0.9);
    kit.box(0, 0.62, end * (L + 0.32), W - 0.35, 0.1, 0.12, 0, TRAM_DARK); // fender
    glow.box(0, 2.72, end * (L - 0.05), 0.55, 0.13, 0.04, 0, "#fff3c4"); // destination
    glow.box(0, 1.35, end * (L + 0.36), 0.14, 0.1, 0.03, 0, "#fff8e0"); // headlamp
  }
  // Cream upper band and grey roof with clerestory.
  kit.box(0, 2.68, 0, W, 0.13, L, 0, TRAM_CREAM);
  kit.box(0, 2.9, 0, W - 0.05, 0.09, L - 0.05, 0, TRAM_ROOF, 0.95);
  kit.box(0, 3.06, 0, W * 0.5, 0.08, L * 0.7, 0, TRAM_ROOF);
  // Trolley pole from the roof to the contact wire, trailing backwards.
  kit.beam({ x: 0, y: 3.12, z: 0.6 }, { x: 0, y: 5.55, z: 3.9 }, 0.06, 0.06, TRAM_DARK);
  kit.box(0, 5.58, 3.95, 0.05, 0.06, 0.12, 0, "#3a3a3a");
  return { body: kit.build(), lights: glow.build() };
}

/** A Tagus commuter ferry: white twin hull with an orange band and two decks. */
export const FERRY_HALF_LENGTH = 20;
export const FERRY_HALF_WIDTH = 5;
export function buildFerryGeometry() {
  const kit = new MeshKit();
  const glow = new MeshKit();
  const L = FERRY_HALF_LENGTH;
  const W = FERRY_HALF_WIDTH;
  // Twin hulls with pointed bows.
  for (const x of [-W + 1.4, W - 1.4]) {
    kit.box(x, -0.4, 0.8, 1.3, 1.2, L - 1.6, 0, "#f4f4f2");
    kit.box(x, -0.4, -L + 0.8, 1.0, 1.2, 1.2, 0, "#f4f4f2", 0.6);
  }
  // Main deck, orange sheer band, cabins.
  kit.box(0, 1.0, 0.5, W, 0.3, L - 0.8, 0, "#f6f6f4");
  kit.box(0, 0.55, 0.5, W + 0.02, 0.16, L - 0.7, 0, "#e8692a");
  kit.box(0, 2.3, 1.2, W - 0.4, 1.0, L - 4.5, 0, "#f2f2ef");
  kit.box(0, 2.35, 1.2, W - 0.35, 0.45, L - 4.8, 0, "#2b3a44"); // window band
  kit.box(0, 4.0, 2.5, W - 1.3, 0.75, L - 9, 0, "#f2f2ef");
  kit.box(0, 4.05, 2.5, W - 1.25, 0.32, L - 9.3, 0, "#2b3a44");
  // Wheelhouse, mast and funnel.
  kit.box(0, 5.25, -4, 2.2, 0.55, 1.8, 0, "#f2f2ef");
  kit.box(0, 5.3, -4.9, 2.1, 0.28, 0.9, 0, "#2b3a44");
  kit.box(0, 6.4, -3.6, 0.08, 1.2, 0.08, 0, "#d8d8d8");
  kit.box(0, 5.4, 7.5, 0.7, 0.9, 1.0, 0, "#e8692a", 0.85);
  // Bow ramp and rails.
  kit.box(0, 1.35, -L + 1.2, W - 0.8, 0.05, 1.2, 0, "#7c8287");
  glow.box(0, 6.0, -4.8, 0.18, 0.12, 0.05, 0, "#ffffff");
  glow.box(-W + 0.2, 3.0, -4, 0.05, 0.12, 0.12, 0, "#ff4040");
  glow.box(W - 0.2, 3.0, -4, 0.05, 0.12, 0.12, 0, "#40ff60");
  return { body: kit.build(), lights: glow.build() };
}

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
  return { body: kit.build(), lights: glow.build() };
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
    wake: new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  };
}
export type TransitMaterials = ReturnType<typeof createTransitMaterials>;
