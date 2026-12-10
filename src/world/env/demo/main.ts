import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ClockState, WeatherKind, WorldChunk } from "../../../contracts";
import {
  TagusEnvironment,
  fixtureBankZ,
  fixtureWeather,
  loadEnvironmentFixture,
  type EnvironmentFixture,
  type EnvironmentFixtureName,
} from "../index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Environment demo is missing ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>("#environment-view");
const stats = requireElement<HTMLPreElement>("#stats");
const clockLabel = requireElement<HTMLSpanElement>("#clock-label");
const hourInput = requireElement<HTMLInputElement>("#hour");
const timeButtons = requireElement<HTMLDivElement>("#times");
const weatherButtons = requireElement<HTMLDivElement>("#weather");
const fixtureButtons = requireElement<HTMLDivElement>("#fixtures");
const playInput = requireElement<HTMLInputElement>("#play");
const mistLabel = requireElement<HTMLElement>("#note");

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 6000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA Tagus environment test scene");
view.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 20;
controls.maxDistance = 2200;

const environment = new TagusEnvironment(scene, {
  renderer,
  shadows: true,
  shoreField: { cellSize: 6 },
  rain: { drops: 1700, radius: 90 },
});

const fixtureGroup = new THREE.Group();
scene.add(fixtureGroup);

const groundMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.94,
  metalness: 0,
});
const townMaterial = new THREE.MeshStandardMaterial({
  color: "#ffffff",
  roughness: 0.82,
  metalness: 0,
});
const quayMaterial = new THREE.MeshStandardMaterial({ color: "#a2947d", roughness: 0.9 });
const ownedMeshes: THREE.Mesh[] = [];

let fixture: EnvironmentFixture = loadEnvironmentFixture("tagus-bank");
let hour = 8;
let weatherKind: WeatherKind = "clear";
let elapsed = 0;
let advancing = false;
let ferry: THREE.Group | null = null;
let ferryX = 120;

const palette = ["#d9b98c", "#c98f74", "#e6d6b8", "#a9b6b2", "#d8c0a2", "#b98d7d"];

function disposeFixture(): void {
  for (const chunk of fixture.chunks) environment.detachChunk(chunk.id);
  for (const mesh of ownedMeshes) {
    fixtureGroup.remove(mesh);
    mesh.geometry.dispose();
  }
  ownedMeshes.length = 0;
  for (const child of fixtureGroup.children) {
    if (child instanceof THREE.Group) {
      child.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
    }
  }
  fixtureGroup.clear();
  ferry = null;
}

function groundGeometry(chunk: WorldChunk): THREE.BufferGeometry {
  const grid = chunk.terrain.heightmap;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const water = fixture.waterLevel;
  const silt = new THREE.Color("#5d5b4b");
  const sand = new THREE.Color("#9a8e74");
  const pave = new THREE.Color("#8e8677");
  const green = new THREE.Color("#6d7549");
  for (let row = 0; row < grid.rows; row++) {
    const z = grid.bounds.minZ + (row * (grid.bounds.maxZ - grid.bounds.minZ)) / (grid.rows - 1);
    for (let column = 0; column < grid.columns; column++) {
      const x =
        grid.bounds.minX + (column * (grid.bounds.maxX - grid.bounds.minX)) / (grid.columns - 1);
      const sample = grid.samples[row * grid.columns + column] ?? 0;
      positions.push(x, sample, z);
      const colour = new THREE.Color();
      if (sample < water + 0.15) colour.copy(silt);
      else if (sample < water + 1.2) colour.copy(sand);
      else if (sample > 12 && Math.sin(x * 0.02) + Math.cos(z * 0.017) > 1.1) colour.copy(green);
      else colour.copy(pave);
      const grain = 0.9 + 0.2 * (Math.sin(x * 1.7 + z * 0.9) * 0.5 + 0.5);
      colour.multiplyScalar(grain);
      colors.push(colour.r, colour.g, colour.b);
    }
  }
  for (let row = 0; row + 1 < grid.rows; row++) {
    for (let column = 0; column + 1 < grid.columns; column++) {
      const a = row * grid.columns + column;
      const b = a + 1;
      const c = a + grid.columns;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(Float32Array.from(colors), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function quayGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const stone = new THREE.Color("#b3a48b");
  const wet = new THREE.Color("#7d7462");
  const from = -160;
  const to = 1160;
  const step = 8;
  let previousTop = 0;
  let previousBottom = 0;
  for (let x = from; x <= to; x += step) {
    const bank = fixtureBankZ(x);
    const top = Math.max(fixture.waterLevel + 0.8, fixture.heightAt(x, bank - 3) + 0.2);
    const bottom = fixture.waterLevel - 1.6;
    const topIndex = positions.length / 3;
    positions.push(x, top, bank);
    colors.push(stone.r, stone.g, stone.b);
    positions.push(x, bottom, bank);
    colors.push(wet.r, wet.g, wet.b);
    const bottomIndex = topIndex + 1;
    if (x > from) {
      indices.push(previousTop, previousBottom, bottomIndex);
      indices.push(previousTop, bottomIndex, topIndex);
    }
    previousTop = topIndex;
    previousBottom = bottomIndex;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(Float32Array.from(colors), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addTown(): void {
  const count = 26;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geometry, townMaterial, count);
  mesh.name = "fixture-town";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  for (let index = 0; index < count; index++) {
    const x = 40 + index * 34 + ((index * 37) % 11);
    const bank = fixtureBankZ(x);
    const depth = 26 + ((index * 13) % 18);
    const z = bank - 62 - ((index * 29) % 90);
    const height = 11 + ((index * 17) % 16);
    const width = 16 + ((index * 7) % 9);
    matrix.compose(
      new THREE.Vector3(x, fixture.heightAt(x, z) + height / 2 - 1, z),
      new THREE.Quaternion(),
      new THREE.Vector3(width, height, depth),
    );
    mesh.setMatrixAt(index, matrix);
    colour.set(palette[index % palette.length] as string).multiplyScalar(0.82 + (index % 5) * 0.04);
    mesh.setColorAt(index, colour);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  fixtureGroup.add(mesh);
  ownedMeshes.push(mesh);
}

function addFerry(): void {
  const group = new THREE.Group();
  group.name = "fixture-ferry";
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(34, 2.4, 8.4),
    new THREE.MeshStandardMaterial({ color: "#2f4d5a", roughness: 0.7 }),
  );
  hull.position.y = 0.7;
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(19, 3.2, 6.2),
    new THREE.MeshStandardMaterial({ color: "#e7e2d4", roughness: 0.75 }),
  );
  deck.position.set(-1, 3.2, 0);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(34.4, 0.55, 8.5),
    new THREE.MeshStandardMaterial({ color: "#c2663d", roughness: 0.8 }),
  );
  stripe.position.y = 1.6;
  for (const part of [hull, deck, stripe]) part.castShadow = true;
  group.add(hull, deck, stripe);
  group.position.set(ferryX, fixture.waterLevel + 0.15, fixtureBankZ(ferryX) + 62);
  fixtureGroup.add(group);
  ferry = group;
}

function buildFixture(name: EnvironmentFixtureName): void {
  disposeFixture();
  fixture = loadEnvironmentFixture(name);
  for (const chunk of fixture.chunks) environment.attachChunk(chunk);
  environment.flushShoreField();

  for (const chunk of fixture.chunks) {
    const ground = new THREE.Mesh(groundGeometry(chunk), groundMaterial);
    ground.name = `fixture-ground:${chunk.id}`;
    ground.receiveShadow = true;
    fixtureGroup.add(ground);
    ownedMeshes.push(ground);
  }

  if (name === "tagus-bank") {
    const quay = new THREE.Mesh(quayGeometry(), quayMaterial);
    quay.name = "fixture-quay";
    quay.castShadow = true;
    quay.receiveShadow = true;
    fixtureGroup.add(quay);
    ownedMeshes.push(quay);
    addTown();
    addFerry();
  }

  const target = fixture.camera.target;
  const position = fixture.camera.position;
  controls.target.set(target.x, target.y, target.z);
  camera.position.set(position.x, position.y, position.z);
  controls.update();
  for (const button of fixtureButtons.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-fixture") === name);
  }
  view.dataset.fixture = name;
  updateStats(true);
}

function clockState(): ClockState {
  const weather = fixtureWeather(weatherKind);
  return { day: 0, timeOfDay: hour, weather, elapsedSeconds: elapsed };
}

function setHour(next: number): void {
  hour = ((next % 24) + 24) % 24;
  hourInput.value = hour.toFixed(2);
  clockLabel.textContent = `${String(Math.floor(hour)).padStart(2, "0")}:${String(
    Math.floor((hour % 1) * 60),
  ).padStart(2, "0")}`;
  for (const button of timeButtons.querySelectorAll("button")) {
    button.classList.toggle(
      "active",
      Math.abs(Number(button.getAttribute("data-hour")) - hour) < 0.02,
    );
  }
}

function setWeather(next: WeatherKind): void {
  weatherKind = next;
  for (const button of weatherButtons.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-weather") === next);
  }
  view.dataset.weather = next;
}

for (const button of timeButtons.querySelectorAll<HTMLButtonElement>("button[data-hour]")) {
  button.addEventListener("click", () => setHour(Number(button.dataset.hour)));
}
for (const button of weatherButtons.querySelectorAll<HTMLButtonElement>("button[data-weather]")) {
  button.addEventListener("click", () => setWeather(button.dataset.weather as WeatherKind));
}
for (const button of fixtureButtons.querySelectorAll<HTMLButtonElement>("button[data-fixture]")) {
  button.addEventListener("click", () =>
    buildFixture(button.dataset.fixture as EnvironmentFixtureName),
  );
}
hourInput.addEventListener("input", () => {
  advancing = false;
  playInput.checked = false;
  setHour(Number(hourInput.value));
});
playInput.addEventListener("change", () => {
  advancing = playInput.checked;
});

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

let windowFrames = 0;
let windowStart = performance.now();
let lastStatsUpdate = 0;
let previousFrame = performance.now();
let totalFrames = 0;

function updateStats(force = false): void {
  const now = performance.now();
  if (!force && now - lastStatsUpdate < 250) return;
  lastStatsUpdate = now;
  const info = renderer.info.render;
  const state = environment.state;
  const windowSeconds = Math.max(0.001, (now - windowStart) / 1000);
  const framesPerSecond = windowFrames / windowSeconds;
  const averageFrame = framesPerSecond > 0 ? 1000 / framesPerSecond : 0;
  stats.textContent = [
    `time          ${clockLabel.textContent} · day ${state.sun.azimuth.toFixed(0)}° azimuth`,
    `sun           ${state.sun.altitude.toFixed(1)}° altitude · ${state.sunIntensity.toFixed(2)} intensity`,
    `light         daylight ${state.daylight.toFixed(2)} · night ${state.night.toFixed(2)}`,
    `weather       ${weatherKind} · cloud ${state.cloudCover.toFixed(2)} · rain ${state.precipitation.toFixed(2)}`,
    `wetness       ${state.wetness.toFixed(2)} · fog ${state.fogDensity.toFixed(4)}/m`,
    `water         ${state.waterChunks} chunks · ${state.waterTriangles.toLocaleString()} tris · ${state.waterDrawCalls} draws`,
    `shore         ${environment.shoreStats ? `${environment.shoreStats.columns}×${environment.shoreStats.rows} cells @ ${environment.shoreStats.cellSize} m` : "disabled"}`,
    `render        ${info.calls} draws · ${info.triangles.toLocaleString()} tris · ${averageFrame.toFixed(2)} ms`,
  ].join("\n");
  const shore = environment.shoreStats;
  mistLabel.textContent = shore
    ? `Shore field ${shore.columns}×${shore.rows} cells at ${shore.cellSize} m, rebuilt ${shore.rebuildMs.toFixed(1)} ms.`
    : "Shore field disabled.";
  view.dataset.ready = "true";
  view.dataset.hour = hour.toFixed(2);
  view.dataset.sunAltitude = state.sun.altitude.toFixed(2);
  view.dataset.draws = String(info.calls);
  view.dataset.triangles = String(state.waterTriangles);
  view.dataset.waterChunks = String(state.waterChunks);
  view.dataset.frames = String(totalFrames);
  windowFrames = 0;
  windowStart = now;
}

function animate(): void {
  const now = performance.now();
  const delta = Math.min(0.25, (now - previousFrame) / 1000);
  previousFrame = now;
  windowFrames++;
  totalFrames++;
  elapsed += delta;

  if (advancing) {
    setHour(hour + delta * (24 / 240));
  }

  if (ferry) {
    ferryX += delta * 6.5;
    if (ferryX > 1040) ferryX = -60;
    ferry.position.set(ferryX, fixture.waterLevel + 0.15, fixtureBankZ(ferryX) + 62);
  }

  controls.update();
  environment.update(clockState(), camera);
  renderer.render(scene, camera);
  updateStats();
  requestAnimationFrame(animate);
}

resize();
setHour(hour);
setWeather("clear");
buildFixture("tagus-bank");
animate();

window.addEventListener("pagehide", () => {
  observer.disconnect();
  disposeFixture();
  environment.dispose();
  groundMaterial.dispose();
  townMaterial.dispose();
  quayMaterial.dispose();
  renderer.dispose();
});
