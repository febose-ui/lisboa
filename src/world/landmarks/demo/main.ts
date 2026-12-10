import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import {
  buildArcoDaRuaAugusta,
  buildArcadeRow,
  buildPracaArcades,
  buildTorreDeBelem,
  loadLandmarksFixture,
} from "../index";
import {
  buildPracaFurniture,
  buildVegetation,
  pracaFurnitureLayout,
  scatterTrees,
} from "../../props/index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Landmarks demo is missing ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>("#landmarks-view");
const stats = requireElement<HTMLPreElement>("#stats");
const note = requireElement<HTMLParagraphElement>("#note");
const modeRow = requireElement<HTMLDivElement>("#modes");
const viewRow = requireElement<HTMLDivElement>("#views");
const shadowsInput = requireElement<HTMLInputElement>("#shadows");
const wireframeInput = requireElement<HTMLInputElement>("#wireframe");
const glowInput = requireElement<HTMLInputElement>("#glow");
const lodInput = requireElement<HTMLInputElement>("#lod0");

type Mode = "praca" | "belem" | "monsanto";

const scene = new THREE.Scene();
scene.background = new THREE.Color("#cddde3");
scene.fog = new THREE.Fog("#cddde3", 480, 1900);

const camera = new THREE.PerspectiveCamera(46, 1, 0.5, 16000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA W06 landmark test scene");
view.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 4;
controls.maxDistance = 900;

const hemisphere = new THREE.HemisphereLight("#e4f0ff", "#6f6752", 1.95);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight("#ffe2b6", 2.45);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 5;
sun.shadow.camera.far = 1300;
sun.shadow.camera.left = -260;
sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260;
sun.shadow.camera.bottom = -260;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
const sunTarget = new THREE.Object3D();
scene.add(sun, sunTarget);
sun.target = sunTarget;

/* ---------------------------------------------------------------- */
/* Original procedural textures                                      */
/* ---------------------------------------------------------------- */

function seededRandom(seed: number): () => number {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

/** Portuguese calçada: limestone base with black basalt wave bands. */
function calcadaTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the calçada texture");
  const random = seededRandom(1846);
  context.fillStyle = "#ded2b8";
  context.fillRect(0, 0, size, size);
  // Limestone cube joints.
  context.strokeStyle = "rgba(120, 108, 84, 0.22)";
  context.lineWidth = 1;
  for (let x = 0; x <= size; x += 16) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, size);
    context.stroke();
  }
  for (let y = 0; y <= size; y += 16) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(size, y);
    context.stroke();
  }
  // Basalt wave bands.
  context.fillStyle = "#57544a";
  context.globalAlpha = 0.42;
  const bands = 6;
  const bandWidth = size / bands;
  for (let band = 0; band < bands; band++) {
    context.beginPath();
    const base = band * bandWidth;
    for (let x = 0; x <= size; x += 8) {
      const y = base + Math.sin((x / size) * Math.PI * 2 + band * 0.7) * 34;
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    for (let x = size; x >= 0; x -= 8) {
      const y = base + bandWidth * 0.34 + Math.sin((x / size) * Math.PI * 2 + band * 0.7) * 34;
      context.lineTo(x, y);
    }
    context.closePath();
    context.fill();
  }
  context.globalAlpha = 1;
  // Worn flecks.
  for (let index = 0; index < 900; index++) {
    const x = random() * size;
    const y = random() * size;
    context.fillStyle = random() > 0.5 ? "rgba(255,255,255,0.13)" : "rgba(20,20,20,0.10)";
    context.fillRect(x, y, 1.6, 1.6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(34, 17);
  texture.anisotropy = 8;
  return texture;
}

/** Tagus chop: long, low-contrast streaks that scroll with the clock. */
function waterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the Tagus texture");
  const random = seededRandom(25);
  context.fillStyle = "#3d6c76";
  context.fillRect(0, 0, size, size);
  for (let index = 0; index < 220; index++) {
    const y = random() * size;
    const x = random() * size;
    const width = 6 + random() * 40;
    context.strokeStyle = random() > 0.4 ? "rgba(214,238,238,0.16)" : "rgba(24,58,64,0.2)";
    context.lineWidth = 0.6 + random() * 1.4;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(x + width / 2, y + (random() - 0.5) * 4, x + width, y);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(90, 90);
  return texture;
}

const calcada = calcadaTexture();
const waterMap = waterTexture();

/* ---------------------------------------------------------------- */
/* Scene fixtures                                                    */
/* ---------------------------------------------------------------- */

const pracaFixture = loadLandmarksFixture("praca-do-comercio");
const belemFixture = loadLandmarksFixture("belem");
const buildStarted = performance.now();

const pracaGroup = new THREE.Group();
pracaGroup.name = "praca-slice";
scene.add(pracaGroup);

const arch = buildArcoDaRuaAugusta({ survey: pracaFixture.arch });
pracaGroup.add(arch.group);

const arcades = buildPracaArcades({
  centre: pracaFixture.plaza.centre,
  width: pracaFixture.plaza.width,
  depth: pracaFixture.plaza.depth,
  groundY: pracaFixture.plaza.surfaceY,
  archGap: 32,
  archGapCentreX: pracaFixture.arch.centre.x,
});
pracaGroup.add(arcades.group);

// A warm practical inside the passage shows off the carved ribs and keystone;
// the lead's real scene should light this from its own lamp system.
const passageLight = new THREE.PointLight("#ffd39a", 26, 22, 2);
passageLight.position.set(
  pracaFixture.arch.centre.x,
  pracaFixture.arch.groundY + 5.5,
  pracaFixture.arch.centre.z,
);
pracaGroup.add(passageLight);

const furnitureLayout = pracaFurnitureLayout({
  centre: pracaFixture.plaza.centre,
  width: pracaFixture.plaza.width,
  depth: pracaFixture.plaza.depth,
  arch: { centre: pracaFixture.arch.centre, yaw: pracaFixture.arch.yaw },
});
const furniture = buildPracaFurniture(furnitureLayout, {
  sampler: pracaFixture.sampler,
  lampGlow: Number(glowInput.value),
});
pracaGroup.add(furniture.group);

const pracaTrees = scatterTrees([pracaFixture.grove], {
  sampler: pracaFixture.sampler,
  seed: 12,
  densityPerHectare: 170,
  minSpacingM: 4.2,
});
const pracaVegetation = buildVegetation(pracaTrees, { lod: 0 });
pracaGroup.add(pracaVegetation.group);

// Plaza paving, quay wall and the river promenade.
const paving = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 154),
  new THREE.MeshStandardMaterial({ map: calcada, roughness: 0.94, metalness: 0 }),
);
paving.rotation.x = -Math.PI / 2;
paving.position.set(
  pracaFixture.plaza.centre.x,
  pracaFixture.plaza.surfaceY - 0.02,
  pracaFixture.plaza.centre.z + 0.5,
);
paving.receiveShadow = true;
paving.name = "praca:paving";
pracaGroup.add(paving);

const quay = new THREE.Mesh(
  new THREE.BoxGeometry(320, 4.4, 4.2),
  new THREE.MeshStandardMaterial({ color: "#a79c84", roughness: 0.95 }),
);
quay.position.set(
  pracaFixture.plaza.centre.x,
  2.1,
  pracaFixture.plaza.centre.z + pracaFixture.plaza.depth / 2 + 4.9,
);
quay.receiveShadow = true;
quay.castShadow = true;
quay.name = "praca:quay";
pracaGroup.add(quay);

// North of the arch: the Baixa continues, so the passage does not open onto
// water. These are original demo massing blocks, not W05 building output.
const northGround = new THREE.Mesh(
  new THREE.PlaneGeometry(2400, 1616),
  new THREE.MeshStandardMaterial({ color: "#cfc3a8", roughness: 0.97 }),
);
northGround.rotation.x = -Math.PI / 2;
northGround.position.set(pracaFixture.plaza.centre.x, pracaFixture.plaza.surfaceY - 0.03, -892);
northGround.receiveShadow = true;
northGround.name = "praca:north-ground";
pracaGroup.add(northGround);

const streetDirection = {
  x: Math.sin(pracaFixture.arch.yaw),
  z: Math.cos(pracaFixture.arch.yaw),
};
const street = new THREE.Mesh(
  new THREE.BoxGeometry(13, 0.03, 420),
  new THREE.MeshStandardMaterial({ color: "#7d7a70", roughness: 0.95 }),
);
street.position.set(
  pracaFixture.arch.centre.x - streetDirection.x * 210,
  pracaFixture.plaza.surfaceY + 0.01,
  pracaFixture.arch.centre.z - streetDirection.z * 210,
);
street.rotation.y = pracaFixture.arch.yaw;
street.receiveShadow = true;
street.name = "praca:rua-augusta";
pracaGroup.add(street);

const right = { x: Math.cos(pracaFixture.arch.yaw), z: -Math.sin(pracaFixture.arch.yaw) };
// Rua Augusta north of the arch: two Pombaline rows frame the street canyon.
for (const side of [-1, 1]) {
  const canyon = buildArcadeRow({ length: 150, height: 14.2, detail: "full" });
  canyon.group.position.set(
    pracaFixture.arch.centre.x - streetDirection.x * 95 + right.x * side * 11.5,
    pracaFixture.plaza.surfaceY,
    pracaFixture.arch.centre.z - streetDirection.z * 95 + right.z * side * 11.5,
  );
  canyon.group.rotation.y = pracaFixture.arch.yaw + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
  canyon.group.name = `praca:canyon-${side === -1 ? "west" : "east"}`;
  pracaGroup.add(canyon.group);
}

const belemGroup = new THREE.Group();
belemGroup.name = "belem-slice";
scene.add(belemGroup);

const belem = buildTorreDeBelem({ survey: belemFixture.belem });
belemGroup.add(belem.group);

const belemGround = new THREE.Mesh(
  new THREE.CircleGeometry(170, 48),
  new THREE.MeshStandardMaterial({ color: "#bfb39a", roughness: 0.97 }),
);
belemGround.rotation.x = -Math.PI / 2;
belemGround.position.set(
  belemFixture.belem.centre.x,
  belemFixture.surfaceY - 0.02,
  belemFixture.belem.centre.z,
);
belemGround.receiveShadow = true;
belemGround.name = "belem:ground";
belemGroup.add(belemGround);

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(24000, 12000),
  new THREE.MeshStandardMaterial({
    map: waterMap,
    color: "#a8c8cc",
    roughness: 0.28,
    metalness: 0.16,
  }),
);
water.rotation.x = -Math.PI / 2;
water.position.set(-3000, 0.2, 5600);
water.receiveShadow = true;
water.name = "tagus";
scene.add(water);

// Monsanto: an original hill with pine and eucalyptus forest, 1.5 km north.
const MONSANTO_Z = -1500;
function hillHeight(x: number, z: number): number {
  const localZ = z - MONSANTO_Z;
  const radius = Math.hypot(x * 0.85, localZ * 1.05);
  return (
    18 +
    34 * Math.exp(-(radius * radius) / (2 * 300 * 300)) +
    5 * Math.sin(x / 95) * Math.cos(localZ / 130) +
    2.5 * Math.sin((x + localZ) / 47)
  );
}

const hillGeometry = new THREE.PlaneGeometry(840, 840, 90, 90);
const hillPositions = hillGeometry.getAttribute("position");
for (let index = 0; index < hillPositions.count; index++) {
  const x = hillPositions.getX(index) + 0;
  const localZ = hillPositions.getY(index);
  const worldZ = MONSANTO_Z - localZ;
  hillPositions.setZ(index, hillHeight(x, worldZ) - 2);
}
// Original grass/scrub/rock tinting so the hill reads as terrain, not a plane.
{
  const colors = new Float32Array(hillPositions.count * 3);
  const grass = new THREE.Color("#849067");
  const scrub = new THREE.Color("#68784f");
  const rock = new THREE.Color("#a39a80");
  const tint = new THREE.Color();
  for (let index = 0; index < hillPositions.count; index++) {
    const x = hillPositions.getX(index);
    const worldZ = MONSANTO_Z - hillPositions.getY(index);
    const height = hillHeight(x, worldZ);
    const slope = Math.hypot(
      hillHeight(x + 6, worldZ) - hillHeight(x - 6, worldZ),
      hillHeight(x, worldZ + 6) - hillHeight(x, worldZ - 6),
    );
    const elevation = Math.min(1, Math.max(0, (height - 18) / 36));
    tint.copy(grass).lerp(scrub, elevation * 0.8);
    tint.lerp(rock, Math.min(0.8, Math.max(0, (slope - 2.2) / 6)));
    colors[index * 3] = tint.r;
    colors[index * 3 + 1] = tint.g;
    colors[index * 3 + 2] = tint.b;
  }
  hillGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}
hillGeometry.computeVertexNormals();
const hill = new THREE.Mesh(
  hillGeometry,
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98 }),
);
hill.rotation.x = -Math.PI / 2;
hill.position.set(0, 0, MONSANTO_Z);
hill.receiveShadow = true;
hill.name = "monsanto:ground";
scene.add(hill);

const monsantoSampler: TerrainSampler = {
  getHeightAt: (x, z) => hillHeight(x, z) - 0.35,
  raycastGround: () => undefined,
};
const forestArea: GeoArea = {
  id: "fixture/monsanto-ridge",
  tags: { natural: "wood", landuse: "forest", name: "Monsanto ridge (fixture)" },
  footprint: {
    outer: [
      { x: -390, z: MONSANTO_Z - 360 },
      { x: 390, z: MONSANTO_Z - 360 },
      { x: 390, z: MONSANTO_Z + 360 },
      { x: -390, z: MONSANTO_Z + 360 },
    ],
    holes: [],
  },
};
const monsantoTrees = scatterTrees([forestArea], {
  sampler: monsantoSampler,
  seed: 99,
  densityPerHectare: 16,
  minSpacingM: 8,
  maxTrees: 900,
});
const monsantoVegetation = buildVegetation(monsantoTrees, { lod: 1 });
scene.add(monsantoVegetation.group);

const buildMs = performance.now() - buildStarted;

/* ---------------------------------------------------------------- */
/* Views                                                             */
/* ---------------------------------------------------------------- */

interface CameraView {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly label: string;
}

const VIEWS: Readonly<Record<Mode, readonly CameraView[]>> = {
  praca: [
    {
      label: "From the river",
      position: [-4, 17, 52],
      target: [-28, 15, -92],
    },
    {
      label: "Arch steps",
      position: [-58, 17, -40],
      target: [-26, 15, -92],
    },
    {
      label: "Arcade",
      position: [-87, 7.5, -46],
      target: [-70, 9, 30],
    },
    {
      label: "Jacarandas",
      position: [-8, 8, 62],
      target: [-62, 10, 40],
    },
  ],
  belem: [
    {
      label: "From the Tagus",
      position: [-6964, 19, 1724],
      target: [-6910, 14, 1764],
    },
    {
      label: "Bastion",
      position: [-6926, 10, 1746],
      target: [-6914, 8.5, 1762],
    },
    {
      label: "Tower",
      position: [-6952, 42, 1806],
      target: [-6910, 20, 1764],
    },
  ],
  monsanto: [
    {
      label: "Ridge",
      position: [180, 118, -1235],
      target: [0, 52, -1510],
    },
    {
      label: "Grove",
      position: [52, 44, -1400],
      target: [0, 30, -1520],
    },
    {
      label: "Valley",
      position: [-240, 92, -1350],
      target: [-20, 44, -1560],
    },
  ],
};

const FOG: Readonly<Record<Mode, readonly [string, number, number]>> = {
  praca: ["#cddde3", 480, 1900],
  belem: ["#c9dde4", 700, 3200],
  monsanto: ["#c3d2c0", 120, 1350],
};

const SUN_TARGETS: Readonly<Record<Mode, readonly [number, number, number]>> = {
  praca: [-28, 12, -60],
  belem: [-6910, 12, 1764],
  monsanto: [0, 40, MONSANTO_Z],
};

let mode: Mode = "praca";
let viewIndex = 0;

function applyView(modeName: Mode, index: number): void {
  const views = VIEWS[modeName];
  const current = views[index] ?? views[0];
  if (!current) return;
  camera.position.set(...current.position);
  controls.target.set(...current.target);
  const [fogColor, near, far] = FOG[modeName];
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.Fog(fogColor, near, far);
  const target = SUN_TARGETS[modeName];
  sunTarget.position.set(...target);
  sun.position.set(target[0] + 340, target[1] + 430, target[2] + 240);
  sun.target.updateMatrixWorld();
  sun.shadow.camera.updateProjectionMatrix();
  controls.update();
  note.textContent =
    modeName === "praca"
      ? "The arch stands on its OSM footprint at X −28.1, Z −91.7 m, facing the square; the passage is a real tunnel in the facade extrusion."
      : modeName === "belem"
        ? "Torre de Belém on its surveyed riverside footprint, with the Manueline bastion, turrets and Virgin facing the Tagus."
        : "Monsanto fixture: instanced stone pines and eucalyptus on an original hill, LOD 1 by default (360 instances, two draw calls).";
  updateStats(true);
}

const MONSANTO_OBJECTS = [hill, monsantoVegetation.group];

function setMode(next: Mode): void {
  mode = next;
  pracaGroup.visible = next === "praca";
  belemGroup.visible = next === "belem";
  for (const object of MONSANTO_OBJECTS) object.visible = next === "monsanto";
  for (const button of modeRow.querySelectorAll<HTMLButtonElement>("button[data-mode]")) {
    button.classList.toggle("active", button.dataset.mode === next);
  }
  viewIndex = 0;
  renderViewButtons();
  applyView(mode, viewIndex);
}

function renderViewButtons(): void {
  const views = VIEWS[mode];
  viewRow.querySelectorAll<HTMLButtonElement>("button[data-view]").forEach((button) => {
    const index = Number(button.dataset.view);
    button.textContent = views[index]?.label ?? "";
    button.hidden = index >= views.length;
    button.classList.toggle("active", index === viewIndex);
  });
}

for (const button of modeRow.querySelectorAll<HTMLButtonElement>("button[data-mode]")) {
  button.addEventListener("click", () => setMode(button.dataset.mode as Mode));
}
for (const button of viewRow.querySelectorAll<HTMLButtonElement>("button[data-view]")) {
  button.addEventListener("click", () => {
    viewIndex = Number(button.dataset.view);
    renderViewButtons();
    applyView(mode, viewIndex);
  });
}

/* ---------------------------------------------------------------- */
/* Controls and stats                                                */
/* ---------------------------------------------------------------- */

shadowsInput.addEventListener("change", () => {
  renderer.shadowMap.enabled = shadowsInput.checked;
  sun.castShadow = shadowsInput.checked;
  updateStats(true);
});

wireframeInput.addEventListener("change", () => {
  const wireframe = wireframeInput.checked;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if ("wireframe" in material) {
        (material as THREE.MeshStandardMaterial).wireframe = wireframe;
        material.needsUpdate = true;
      }
    }
  });
});

glowInput.addEventListener("input", () => {
  furniture.setLampGlow(Number(glowInput.value));
});

lodInput.addEventListener("change", () => {
  const lod = lodInput.checked ? 0 : 1;
  pracaVegetation.setLod(lod);
  monsantoVegetation.setLod(lod);
  note.textContent = `Tree LOD ${lod}: jacaranda geometry ${
    pracaVegetation.stats.triangles / Math.max(1, pracaTrees.length)
  } tris/tree, forest ${(
    monsantoVegetation.stats.triangles / Math.max(1, monsantoTrees.length)
  ).toFixed(0)} tris/tree.`;
  updateStats(true);
});

let lastFrame = performance.now();
let lastStats = 0;
let averageFrameMs = 0;

function updateStats(force = false): void {
  const now = performance.now();
  if (!force && now - lastStats < 260) return;
  lastStats = now;
  const info = renderer.info.render;
  const landmarkLabel =
    mode === "praca"
      ? "Praça do Comércio (fixture)"
      : mode === "belem"
        ? "Belém riverside (fixture)"
        : "Monsanto ridge (fixture)";
  const treeLine =
    mode === "praca"
      ? `${pracaTrees.length} jacarandas · LOD 0 · ${pracaVegetation.stats.drawCalls} draw`
      : mode === "monsanto"
        ? `${monsantoTrees.length} pines/eucalyptus · LOD ${monsantoVegetation.lod} · ${monsantoVegetation.stats.drawCalls} draws`
        : "no trees in this view";
  const fps = averageFrameMs > 0 ? 1000 / averageFrameMs : 0;
  stats.textContent = [
    `scene        ${landmarkLabel}`,
    `arch         X -28.1  Z -91.7  yaw 16.2°  height 29.7 m`,
    `draws        ${info.calls} · tris ${info.triangles.toLocaleString()} · ${fps.toFixed(0)} fps`,
    `plaza        ${pracaFixture.plaza.width} × ${pracaFixture.plaza.depth} m · ${pracaFixture.chunks.length} chunks`,
    `arcades      ${arcades.rows.length} wings · ${arcades.stats.triangles.toLocaleString()} tris`,
    `furniture    ${furniture.stats.lamps} lamps · ${furniture.stats.benches} benches · ${furniture.stats.kiosks} kiosks`,
    `trees        ${treeLine}`,
    `landmarks    ${(arch.stats.triangles + belem.stats.triangles).toLocaleString()} tris · ${
      arch.stats.drawCalls + belem.stats.drawCalls
    } draws`,
    `build        ${buildMs.toFixed(0)} ms all three fixture slices`,
    `frame        ${averageFrameMs.toFixed(2)} ms average`,
  ].join("\n");
  const activeTrees =
    mode === "belem" ? 0 : mode === "monsanto" ? monsantoTrees.length : pracaTrees.length;
  view.dataset.ready = "true";
  view.dataset.mode = mode;
  view.dataset.draws = String(info.calls);
  view.dataset.triangles = String(info.triangles);
  view.dataset.buildMs = buildMs.toFixed(2);
  view.dataset.trees = String(activeTrees);
  view.dataset.lamps = String(furniture.stats.lamps);
  view.dataset.archX = arch.group.position.x.toFixed(3);
  view.dataset.archZ = arch.group.position.z.toFixed(3);
  view.dataset.archY = arch.group.position.y.toFixed(3);
}

function resize(): void {
  const width = view.clientWidth;
  const height = view.clientHeight;
  if (width === 0 || height === 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
window.addEventListener("resize", resize);
const observer = new ResizeObserver(resize);
observer.observe(view);

function animate(): void {
  const now = performance.now();
  const delta = now - lastFrame;
  lastFrame = now;
  averageFrameMs = averageFrameMs === 0 ? delta : averageFrameMs * 0.9 + delta * 0.1;
  waterMap.offset.x = (waterMap.offset.x + delta * 0.000006) % 1;
  waterMap.offset.y = (waterMap.offset.y + delta * 0.000002) % 1;
  controls.update();
  renderer.render(scene, camera);
  updateStats();
  requestAnimationFrame(animate);
}

resize();
renderViewButtons();
setMode("praca");
animate();

window.addEventListener("pagehide", () => {
  observer.disconnect();
  disposeAll();
});

function disposeAll(): void {
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  calcada.dispose();
  waterMap.dispose();
  renderer.dispose();
}
