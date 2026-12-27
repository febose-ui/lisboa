import { MeshKit } from "../../world/landmarks/lisbon/kit";

/** Original two-deck Tagus catamaran. Local -Z points towards the bow. */
export const FERRY_HALF_LENGTH = 20;
export const FERRY_HALF_WIDTH = 5;

export function buildFerryGeometry(distant = false) {
  const kit = new MeshKit();
  const glow = new MeshKit();
  const ivory = "#f8f2df",
    amber = "#e67227",
    petrol = "#104953",
    rubber = "#252f36",
    glass = "#20404e",
    steel = "#819599",
    deck = "#9c8260";
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    tint: string,
    top = 1,
  ) => kit.box(x, y, z, w / 2, h / 2, l / 2, 0, tint, top);
  const cabin = (w: number, bow: number, stern: number, cut: number) => [
    { x: -w, z: stern },
    { x: -w, z: bow + cut },
    { x: -w + cut, z: bow },
    { x: w - cut, z: bow },
    { x: w, z: bow + cut },
    { x: w, z: stern },
  ];
  // Knife bows, anti-fouling, and a continuous rubbing strake.
  for (const side of [-1, 1]) {
    const mid = 3.45 * side;
    const hull = [
      { x: mid, z: -20 },
      { x: mid + 1.24, z: -15 },
      { x: mid + 1.24, z: 19.8 },
      { x: mid - 1.24, z: 19.8 },
      { x: mid - 1.24, z: -15 },
    ];
    kit.prism(hull, -1.05, 0.52, petrol);
    kit.prism(hull, 0.52, 1.18, ivory);
  }
  const pontoon = cabin(4.94, -19, 19.92, 2.1);
  kit.prism(pontoon, 0.88, 1.45, ivory, deck);
  kit.prism(cabin(5, -19.05, 20, 2.12), 0.92, 1.13, rubber);
  kit.prism(cabin(4.96, -19, 19.94, 2.1), 1.19, 1.38, amber);
  // The river is visible from both banks. Keep just the profile at distance.
  if (distant) {
    for (const [w, z, y, l] of [
      [4.32, -0.4, 1.45, 30.7],
      [3.65, -1.7, 3.79, 20.8],
    ] as const) {
      box(0, y + 0.36, z, 2 * w, 0.72, l, ivory);
      box(0, y + 1.33, z, 2 * w, 1.22, l, glass);
      box(0, y + 2.14, z + 0.35, 2 * w + 0.6, 0.4, l + 1.3, ivory);
    }
    box(0, 7.1, -8.4, 5.75, 1.98, 5.2, glass);
    box(0, 8.05, -8.4, 6.2, 0.18, 5.6, ivory);
    for (const x of [-2.21, 2.21]) box(x, 7, 5.25, 1.08, 1.8, 2.44, amber, 0.79);
    glow.box(0, 10.22, -6.8, 0.09, 0.13, 0.09, 0, "#ffedab");
    return { body: kit.build(), lights: glow.build() };
  }
  // Foredeck stanchions and a low gate frame the passenger view.
  for (const side of [-1, 1]) {
    for (const x of [0.46, 1.56, 2.77]) box(x * side, 1.97, -18.88, 0.07, 1.05, 0.07, ivory);
    for (const h of [1.95, 2.44]) {
      box(side * 1.61, h, -18.88, 2.35, 0.065, 0.065, ivory);
      kit.beam(
        { x: side * 2.77, y: h, z: -18.88 },
        { x: side * 4.83, y: h, z: -16.84 },
        0.068,
        0.068,
        ivory,
      );
      box(side * 4.83, h, -15.58, 0.068, 0.068, 2.52, ivory);
    }
    box(side * 4.83, 1.97, -16.84, 0.07, 1.05, 0.07, ivory);
    box(side * 2.4, 1.52, -17.55, 1.05, 0.14, 0.56, steel);
    for (const offset of [-0.26, 0.26]) {
      box(side * 2.4 + offset, 1.76, -17.55, 0.22, 0.35, 0.22, rubber);
      box(side * 2.4 + offset, 1.95, -17.55, 0.33, 0.06, 0.33, rubber);
    }
  }
  box(0, 1.92, -18.88, 0.87, 0.94, 0.055, amber);
  // Split the window bands with mullions. A recessed rear door opens onto each sun deck.
  function salon(w: number, front: number, rear: number, y: number) {
    const ring = cabin(w, front, rear, 1.45);
    kit.prism(ring, y, y + 0.73, ivory);
    kit.prism(ring, y + 0.73, y + 1.94, glass);
    kit.prism(ring, y + 1.94, y + 2.18, ivory);
    kit.prism(cabin(w + 0.29, front - 0.3, rear + 1, 1.5), y + 2.18, y + 2.34, petrol, ivory);
    for (const side of [-1, 1]) {
      for (let z = front + 1.5; z < rear; z += 2.05)
        box(side * w, y + 1.34, z, 0.06, 1.22, 0.095, ivory);
      // Recessed overhead strips sit just below the window headers.
      for (let z = front + 2.525; z < rear - 0.85; z += 2.05)
        glow.box(side * (w + 0.006), y + 1.81, z, 0.012, 0.04, 0.62, 0, "#ffcb83");
      box(side * w, y + 0.42, (front + 1.5 + rear) / 2, 0.05, 0.22, rear - front - 1.5, amber);
      for (const x of [1.18, w - 0.16])
        box(side * x, y + 1.1, rear + 0.035, 0.24, 2.2, 0.12, ivory);
      box(side * 0.48, y + 1, rear + 0.08, 0.89, 2, 0.08, petrol);
      box(side * 0.48, y + 1.33, rear + 0.13, 0.72, 1.04, 0.04, "#557b82");
      box(side * 0.12, y + 1, rear + 0.18, 0.05, 0.4, 0.06, steel);
      box(side * 1.58, y + 1.32, rear + 0.07, 0.08, 1.24, 0.15, steel);
    }
    glow.box(0, y + 1.88, rear + 0.17, 0.52, 0.034, 0.05, 0, "#fff4be");
  }
  salon(4.32, -15.8, 14.95, 1.45);
  salon(3.65, -12.1, 8.75, 3.79);
  // Passengers share the body mesh. They face aft, with feet on the deck
  // and a little variation in leaning angle and coat colour.
  function passenger(x: number, y: number, z: number, coat: string, lean: number) {
    const skin = lean > 0 ? "#ce916b" : "#995f45";
    const pants = lean > 0 ? "#45546a" : "#323039";
    const point = (dx: number, dy: number, dz: number) => ({ x: x + dx, y: y + dy, z: z + dz });
    kit.beam(point(0, 0.52, 0), point(lean, 1.08, 0.04), 0.38, 0.25, coat);
    box(x + lean, y + 1.2, z + 0.08, 0.19, 0.25, 0.19, skin, 0.96);
    box(x + lean, y + 1.32, z + 0.05, 0.22, 0.11, 0.24, lean > 0 ? "#44261c" : "#201c1a", 0.78);
    for (const side of [-1, 1]) {
      const knee = point(side * 0.125, 0.5, 0.43);
      kit.beam(point(side * 0.09, 0.53, 0), knee, 0.154, 0.15, pants);
      kit.beam(knee, point(side * 0.125, 0.08, 0.51), 0.112, 0.105, pants);
      box(x + side * 0.125, y + 0.054, z + 0.58, 0.14, 0.103, 0.25, rubber);
      const elbow = point(side * 0.232, 0.73, 0.11);
      kit.beam(point(lean + side * 0.19, 1.045, 0.04), elbow, 0.115, 0.115, coat);
      kit.beam(elbow, point(side * 0.12, 0.63, 0.36), 0.098, 0.097, coat);
      box(x + side * 0.094, y + 0.618, z + 0.395, 0.095, 0.086, 0.117, skin);
    }
  }
  // Aft terraces, guard rails and lifebuoys.
  function terrace(w: number, y: number, z: number, run: number) {
    box(0, y - 0.045, z - run / 2, w * 2, 0.09, run, deck);
    for (const side of [-1, 1]) {
      const x = side * (w - 0.08);
      for (const h of [0.48, 1.02]) {
        box(x, y + h, z - run / 2, 0.055, 0.065, run, ivory);
        box(x / 2, y + h, z, Math.abs(x), 0.065, 0.055, ivory);
      }
      for (let i = 0; i < 5; i++) {
        box(x, y + 0.51, z - (run * i) / 5, 0.065, 1.02, 0.065, ivory);
        box((x * i) / 5, y + 0.51, z, 0.065, 1.02, 0.065, ivory);
      }
      for (let i = 0; i < 12; i++) {
        const at = (n: number) => ({
          x: side * (w - 1.14) + Math.sin((n * Math.PI) / 6) * 0.375,
          y: y + 0.68 + Math.cos((n * Math.PI) / 6) * 0.375,
          z: z + 0.07,
        });
        kit.beam(at(i), at(i + 1), 0.117, 0.12, i % 3 === 0 ? ivory : "#fb5524");
      }
      for (let row = 0; row < (run > 5 ? 3 : 1); row++) {
        const sz = z - 1.45 - row * 1.34;
        if (row === 0 && (side > 0 || run > 5)) {
          passenger(side * 1.83, y, sz, run > 5 ? "#a44b32" : "#6a8f84", side * 0.053);
          if (side < 0 || run < 5) passenger(side * 2.7, y, sz, "#64839e", -0.025);
        } else if (row === 2)
          passenger(side * 2.46, y, sz, side > 0 ? "#c5b087" : "#8c9969", side * 0.042);
        box(side * 2.35, y + 0.38, sz, 2.18, 0.18, 0.61, ivory);
        box(side * 2.35, y + 0.7, sz - 0.24, 2.16, 0.62, 0.12, petrol);
        for (const x0 of [1.55, 3.15]) box(side * x0, y + 0.18, sz, 0.085, 0.36, 0.33, rubber);
      }
    }
  }
  terrace(4.85, 1.47, 19.72, 4.52);
  terrace(4.52, 3.81, 15.78, 6.83);
  // Raised wheelhouse with a visor and signal mast.
  kit.prism(cabin(2.84, -11, -5.85, 1.04), 6.13, 6.79, ivory);
  kit.prism(cabin(2.88, -11.08, -5.82, 1.04), 6.79, 7.88, glass);
  kit.prism(cabin(3.14, -11.39, -5.53, 1.12), 7.88, 8.11, petrol, ivory);
  for (const side of [-1, 1]) {
    box(2.55 * side, 7.28, -5.82, 0.15, 1.2, 0.14, ivory);
    box(side * 1.85, 7.28, -11.09, 0.12, 1.2, 0.1, ivory);
    glow.box(3 * side, 8.17, -7, 0.082, 0.08, 0.14, 0, side < 0 ? "#fa3921" : "#27e19b");
    // Exhaust cowls, vent grilles and canisters on roof saddles.
    box(side * 2.21, 6.95, 5.25, 1.08, 1.64, 2.44, amber, 0.79);
    box(side * 2.21, 7.86, 5.25, 0.95, 0.25, 2.02, rubber);
    for (let i = 0; i < 4; i++)
      box(side * 2.21, 6.65 + 0.18 * i, 6.46 - 0.027 * i, 0.74, 0.07, 0.07, petrol);
    for (let i = 0; i < 3; i++) {
      const z = -3 + i * 2.32;
      box(side * 2.86, 6.28, z, 0.88, 0.25, 1.86, steel);
      box(side * 2.86, 6.56, z, 0.76, 0.55, 1.62, ivory, 0.82);
      for (const offset of [-0.49, 0.49])
        box(side * 2.86, 6.58, z + offset, 0.79, 0.55, 0.09, petrol);
    }
  }
  box(0, 9.12, -6.8, 0.14, 2.12, 0.14, steel);
  box(0, 9.58, -6.8, 2.5, 0.1, 0.14, ivory);
  box(0, 8.45, -8.7, 1.5, 0.58, 0.96, ivory, 0.66);
  glow.box(0, 10.22, -6.8, 0.09, 0.13, 0.09, 0, "#ffedab");
  return { body: kit.build(), lights: glow.build() };
}
