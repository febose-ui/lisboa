import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { HeightGrid, WorldLod } from "../../../contracts";
import {
  buildBuildingsGroup,
  buildChunkBuildingGeometry,
  createBuildingMassingMaterial,
  disposeBuildingMassingMaterial,
  disposeBuildingsGroup,
  loadBuildingsFixture,
  type BuildingsFixture,
  type BuildingsFixtureName,
  type BuildingsGroupResult,
} from "../index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Buildings demo is missing ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>("#buildings-view");
const stats = requireElement<HTMLPreElement>("#stats");
const hover = requireElement<HTMLParagraphElement>("#hover");
const fixtureRow = requireElement<HTMLDivElement>("#fixtures");
const lodRow = requireElement<HTMLDivElement>("#lods");
const wireframeInput = requireElement<HTMLInputElement>("#wireframe");
const shadowsInput = requireElement<HTMLInputElement>("#shadows");
const groundInput = requireElement<HTMLInputElement>("#ground");
const pitchedInput = requireElement<HTMLInputElement>("#pitched");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#d7dde3");
scene.fog = new THREE.Fog("#d7dde3", 700, 1700);

const camera = new THREE.PerspectiveCamera(46, 1, 0.5, 4000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA building massing test scene");
view.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 30;
controls.maxDistance = 1800;

const hemisphere = new THREE.HemisphereLight("#e8f0ff", "#4e4a3d", 1.55);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight("#ffe4bd", 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 1800;
sun.shadow.camera.left = -520;
sun.shadow.camera.right = 520;
sun.shadow.camera.top = 520;
sun.shadow.camera.bottom = -520;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.5;
const sunTarget = new THREE.Object3D();
scene.add(sun, sunTarget);
sun.target = sunTarget;

const buildingMaterial = createBuildingMassingMaterial();
const groundMaterial = new THREE.MeshLambertMaterial({ color: "#b8b1a2" });
const fixtureGroup = new THREE.Group();
scene.add(fixtureGroup);

let fixture: BuildingsFixture = loadBuildingsFixture("grey-district");
let built: BuildingsGroupResult = buildBuildingsGroup(fixture.chunks, buildingMaterial, {
  sampler: fixture.sampler,
  pitchedRoofs: true,
});
const groundGeometries: THREE.BufferGeometry[] = [];
let lodMode: WorldLod = 0;
let averageBuildMs = 0;
let frameCount = 0;
let frameAccumulator = 0;
let lastStatsUpdate = 0;
let previousFrame = performance.now();

function groundGeometry(heightmap: HeightGrid): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const { columns, rows, samples, bounds } = heightmap;
  for (let row = 0; row < rows; row++) {
    const z = bounds.minZ + (row * (bounds.maxZ - bounds.minZ)) / (rows - 1);
    for (let column = 0; column < columns; column++) {
      const x = bounds.minX + (column * (bounds.maxX - bounds.minX)) / (columns - 1);
      const sample = samples[row * columns + column];
      positions.push(x, (sample ?? 0) - 0.15, z);
    }
  }
  for (let row = 0; row + 1 < rows; row++) {
    for (let column = 0; column + 1 < columns; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, d, b, a, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

function fixtureCentre(): THREE.Vector3 {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const chunk of fixture.chunks) {
    minX = Math.min(minX, chunk.bounds.minX);
    minZ = Math.min(minZ, chunk.bounds.minZ);
    maxX = Math.max(maxX, chunk.bounds.maxX);
    maxZ = Math.max(maxZ, chunk.bounds.maxZ);
  }
  const x = (minX + maxX) / 2;
  const z = (minZ + maxZ) / 2;
  return new THREE.Vector3(x, fixture.sampler.getHeightAt(x, z) ?? 0, z);
}

function measureBuildMs(
  target: BuildingsFixture,
  lod: WorldLod,
  pitchedRoofs: boolean,
  iterations = 3,
): number {
  const started = performance.now();
  for (let pass = 0; pass < iterations; pass++) {
    for (const chunk of target.chunks) {
      const result = buildChunkBuildingGeometry(chunk, {
        sampler: target.sampler,
        lod,
        pitchedRoofs,
      });
      result.geometry.dispose();
    }
  }
  return (performance.now() - started) / Math.max(1, iterations);
}

function clearFixture(): void {
  disposeBuildingsGroup(built.group);
  for (const geometry of groundGeometries) geometry.dispose();
  groundGeometries.length = 0;
  fixtureGroup.clear();
}

function rebuild(): void {
  clearFixture();
  averageBuildMs = measureBuildMs(fixture, lodMode, pitchedInput.checked);
  built = buildBuildingsGroup(fixture.chunks, buildingMaterial, {
    sampler: fixture.sampler,
    lod: lodMode,
    pitchedRoofs: pitchedInput.checked,
  });
  fixtureGroup.add(built.group);
  for (const chunk of fixture.chunks) {
    const geometry = groundGeometry(chunk.terrain.heightmap);
    groundGeometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, groundMaterial);
    mesh.name = `ground:${chunk.id}`;
    mesh.visible = groundInput.checked;
    mesh.receiveShadow = true;
    fixtureGroup.add(mesh);
  }
  updateStats(true);
}

function updateHover(event: PointerEvent): void {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(built.group.children, false)[0];
  if (!hit) {
    hover.textContent = "Hover a mass to inspect its chunk and building counters";
    return;
  }
  const info = hit.object.userData.buildings as
    { accepted: number; triangles: number; rejected: number; seamEdgesSkipped: number } | undefined;
  hover.textContent = info
    ? `${hit.object.name} · ${info.accepted} buildings · ${info.triangles.toLocaleString()} tris · ${info.rejected} rejected · ${info.seamEdgesSkipped} seam walls skipped`
    : hit.object.name;
}

function updateStats(force = false): void {
  const now = performance.now();
  if (!force && now - lastStatsUpdate < 250) return;
  lastStatsUpdate = now;
  const info = renderer.info.render;
  const averageFrame = frameCount > 0 ? frameAccumulator / frameCount : 0;
  const totals = built.totals;
  const grounds = groundGeometries.length;
  const draws = totals.drawCalls + (groundInput.checked ? grounds : 0);
  stats.textContent = [
    `fixture       ${fixture.label}`,
    `chunks        ${fixture.chunks.length} × 250 m`,
    `lod           ${lodMode}`,
    `buildings     ${totals.accepted} / ${totals.buildings} (${totals.rejected} rejected)`,
    `draws         ${totals.drawCalls} building + ${groundInput.checked ? grounds : 0} ground`,
    `triangles     ${totals.triangles.toLocaleString()} building tris`,
    `vertices      ${totals.vertices.toLocaleString()}`,
    `memory        ${(totals.estimatedBytes / 1024).toFixed(1)} kB geometry`,
    `walls / roofs ${totals.wallQuads} quads · ${totals.roofTriangles} tris`,
    `pitched       ${totals.pitchedRoofs} roofs · ${totals.roofGableTriangles} gable tris`,
    `seam walls    ${totals.seamEdgesSkipped} skipped`,
    `build         ${averageBuildMs.toFixed(2)} ms avg · ${totals.buildMs.toFixed(2)} ms this pass`,
    `render        ${info.calls} draws · ${info.triangles.toLocaleString()} tris · ${averageFrame.toFixed(2)} ms`,
  ].join("\n");

  view.dataset.ready = "true";
  view.dataset.draws = String(draws);
  view.dataset.triangles = String(totals.triangles);
  view.dataset.buildMs = averageBuildMs.toFixed(3);
  view.dataset.buildings = String(totals.accepted);
  view.dataset.vertices = String(totals.vertices);
  view.dataset.rejected = String(totals.rejected);
  view.dataset.chunks = String(fixture.chunks.length);
  view.dataset.lod = String(lodMode);
  view.dataset.pitchedRoofs = String(totals.pitchedRoofs);
  frameCount = 0;
  frameAccumulator = 0;
}

function setFixture(name: BuildingsFixtureName): void {
  fixture = loadBuildingsFixture(name);
  const centre = fixtureCentre();
  controls.target.copy(centre);
  camera.position.set(centre.x + 430, centre.y + 300, centre.z + 480);
  sun.position.set(centre.x - 380, centre.y + 620, centre.z - 320);
  sunTarget.position.copy(centre);
  sun.target.updateMatrixWorld();
  controls.update();
  for (const button of fixtureRow.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-fixture") === name);
  }
  rebuild();
}

function setLod(next: WorldLod): void {
  lodMode = next;
  for (const button of lodRow.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-lod") === String(next));
  }
  rebuild();
}

for (const button of fixtureRow.querySelectorAll<HTMLButtonElement>("button[data-fixture]")) {
  button.addEventListener("click", () =>
    setFixture(button.dataset.fixture as BuildingsFixtureName),
  );
}
for (const button of lodRow.querySelectorAll<HTMLButtonElement>("button[data-lod]")) {
  button.addEventListener("click", () => setLod(Number(button.dataset.lod) as WorldLod));
}
wireframeInput.addEventListener("change", () => {
  buildingMaterial.wireframe = wireframeInput.checked;
});
shadowsInput.addEventListener("change", () => {
  renderer.shadowMap.enabled = shadowsInput.checked;
  sun.castShadow = shadowsInput.checked;
  buildingMaterial.needsUpdate = true;
  groundMaterial.needsUpdate = true;
});
groundInput.addEventListener("change", () => {
  for (const child of fixtureGroup.children) {
    if (child instanceof THREE.Mesh && child.name.startsWith("ground:")) {
      child.visible = groundInput.checked;
    }
  }
  updateStats(true);
});
pitchedInput.addEventListener("change", rebuild);
renderer.domElement.addEventListener("pointermove", updateHover);
renderer.domElement.addEventListener("pointerleave", () => {
  hover.textContent = "Hover a mass to inspect its chunk and building counters";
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

function animate(): void {
  const now = performance.now();
  frameAccumulator += now - previousFrame;
  previousFrame = now;
  frameCount++;
  controls.update();
  renderer.render(scene, camera);
  updateStats();
  requestAnimationFrame(animate);
}

resize();
setFixture("grey-district");
animate();

window.addEventListener("pagehide", () => {
  observer.disconnect();
  clearFixture();
  disposeBuildingMassingMaterial(buildingMaterial);
  groundMaterial.dispose();
  renderer.dispose();
});
