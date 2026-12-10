import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { WorldChunk, WorldLod } from "../../../contracts";
import {
  buildTerrainMesh,
  createStaticTerrainSampler,
  createTerrainSplatMaterial,
  disposeTerrainSplatMaterial,
  loadTerrainFixture,
  preparedHeightGrid,
  sampleHeight,
  type TerrainFixtureName,
  type TerrainNeighbourGrids,
  type TerrainTileSampler,
} from "../index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Terrain demo is missing ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>("#terrain-view");
const stats = requireElement<HTMLPreElement>("#stats");
const hover = requireElement<HTMLParagraphElement>("#hover");
const regionRow = requireElement<HTMLDivElement>("#regions");
const lodRow = requireElement<HTMLDivElement>("#lods");
const wireframeInput = requireElement<HTMLInputElement>("#wireframe");
const shadowsInput = requireElement<HTMLInputElement>("#shadows");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#cdd8e5");
scene.fog = new THREE.Fog("#cdd8e5", 620, 1600);

const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 4000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA terrain test scene");
view.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 40;
controls.maxDistance = 1500;

const hemisphere = new THREE.HemisphereLight("#e2ecff", "#4b4432", 1.5);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight("#ffe2b6", 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 1800;
sun.shadow.camera.left = -420;
sun.shadow.camera.right = 420;
sun.shadow.camera.top = 420;
sun.shadow.camera.bottom = -420;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
const sunTarget = new THREE.Object3D();
scene.add(sun, sunTarget);
sun.target = sunTarget;

const material = createTerrainSplatMaterial();
const terrainGroup = new THREE.Group();
scene.add(terrainGroup);

const marker = new THREE.Group();
const markerMaterial = new THREE.MeshBasicMaterial({ color: "#ffd27a", depthTest: false });
const markerSphere = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12), markerMaterial);
const markerRing = new THREE.Mesh(new THREE.RingGeometry(3, 4, 40), markerMaterial);
markerRing.rotation.x = -Math.PI / 2;
marker.add(markerSphere, markerRing);
marker.visible = false;
marker.renderOrder = 10;
scene.add(marker);

let region: TerrainFixtureName = "monsanto";
let fixture = loadTerrainFixture(region, { overlay: true });
let sampler: TerrainTileSampler = createStaticTerrainSampler(fixture.chunks);
let lodMode: WorldLod = 0;
let buildMs = 0;
let frameCount = 0;
let frameAccumulator = 0;
let lastStatsUpdate = 0;
let seams = "—";

const clock = new THREE.Clock();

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
  const height = sampler.getHeightAt(x, z) ?? 0;
  return new THREE.Vector3(x, height, z);
}

function disposeTerrain(): void {
  for (const child of [...terrainGroup.children]) {
    if (child instanceof THREE.Mesh) child.geometry.dispose();
    terrainGroup.remove(child);
  }
}

function measureSeams(chunks: readonly WorldChunk[]): string {
  let maxDelta = 0;
  let pairs = 0;
  const grids = chunks.map((chunk) => preparedHeightGrid(chunk.terrain.heightmap));
  for (let i = 0; i < chunks.length; i++) {
    for (let j = i + 1; j < chunks.length; j++) {
      const a = chunks[i]!;
      const b = chunks[j]!;
      let x: number | undefined;
      if (Math.abs(a.bounds.maxX - b.bounds.minX) < 1e-6) x = a.bounds.maxX;
      if (Math.abs(b.bounds.maxX - a.bounds.minX) < 1e-6) x = b.bounds.maxX;
      if (x === undefined) {
        // Vertical seam: compare rows instead of columns.
        let z: number | undefined;
        if (Math.abs(a.bounds.maxZ - b.bounds.minZ) < 1e-6) z = a.bounds.maxZ;
        if (Math.abs(b.bounds.maxZ - a.bounds.minZ) < 1e-6) z = b.bounds.maxZ;
        if (z === undefined) continue;
        pairs++;
        const minX = Math.max(a.bounds.minX, b.bounds.minX);
        const maxX = Math.min(a.bounds.maxX, b.bounds.maxX);
        for (let px = minX; px <= maxX; px += 5) {
          const ha = sampleHeight(grids[i]!, px, z);
          const hb = sampleHeight(grids[j]!, px, z);
          if (ha !== undefined && hb !== undefined) {
            maxDelta = Math.max(maxDelta, Math.abs(ha - hb));
          }
        }
        continue;
      }
      pairs++;
      const minZ = Math.max(a.bounds.minZ, b.bounds.minZ);
      const maxZ = Math.min(a.bounds.maxZ, b.bounds.maxZ);
      for (let z = minZ; z <= maxZ; z += 5) {
        const ha = sampleHeight(grids[i]!, x, z);
        const hb = sampleHeight(grids[j]!, x, z);
        if (ha !== undefined && hb !== undefined) {
          maxDelta = Math.max(maxDelta, Math.abs(ha - hb));
        }
      }
    }
  }
  return `${pairs} shared edges · max Δ ${maxDelta.toFixed(5)} m`;
}

function neighbourGrids(index: number): TerrainNeighbourGrids {
  const chunk = fixture.chunks[index];
  if (!chunk) return {};
  const [columnText, rowText] = chunk.id.split(",");
  const column = Number(columnText);
  const row = Number(rowText);
  const at = (dc: number, dr: number) => {
    const candidate = fixture.chunks.find((other) => other.id === `${column + dc},${row + dr}`);
    return candidate?.terrain.heightmap;
  };
  return { west: at(-1, 0), east: at(1, 0), north: at(0, -1), south: at(0, 1) };
}

function rebuild(): void {
  const started = performance.now();
  disposeTerrain();
  fixture.chunks.forEach((chunk, index) => {
    const mesh = buildTerrainMesh(chunk, material, {
      lod: lodMode,
      skirt: 0,
      splat: true,
      neighbours: neighbourGrids(index),
    });
    mesh.userData.lod = lodMode;
    terrainGroup.add(mesh);
  });
  buildMs = performance.now() - started;
  seams = measureSeams(fixture.chunks);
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
  const hit = sampler.raycastGround(camera.position, raycaster.ray.direction, 2200);
  if (!hit) {
    marker.visible = false;
    hover.textContent = "Move the pointer over the terrain to raycast the ground";
    return;
  }
  marker.visible = true;
  marker.position.set(hit.position.x, hit.position.y + 0.6, hit.position.z);
  const chunk = sampler.getChunkAt(hit.position.x, hit.position.z);
  const mesh = terrainGroup.children.find(
    (child) =>
      child instanceof THREE.Mesh &&
      child.userData.lod !== undefined &&
      child.name.includes(hit.chunkId),
  );
  const lod = mesh?.userData.lod as WorldLod | undefined;
  hover.textContent = `ground  x ${hit.position.x.toFixed(1)}  z ${hit.position.z.toFixed(1)}  y ${hit.position.y.toFixed(1)} m  ·  chunk ${hit.chunkId}  ·  LOD ${lod ?? chunk?.lod ?? "?"}  ·  normal ${hit.normal.x.toFixed(2)}, ${hit.normal.y.toFixed(2)}, ${hit.normal.z.toFixed(2)}`;
}

function updateStats(force = false): void {
  const now = performance.now();
  if (!force && now - lastStatsUpdate < 250) return;
  lastStatsUpdate = now;
  const info = renderer.info.render;
  const triangles = info.triangles;
  const calls = info.calls;
  const averageFrame = frameCount > 0 ? frameAccumulator / frameCount : 0;
  stats.textContent = [
    `region        ${fixture.name}`,
    `source        ${fixture.source.name} (${fixture.source.license})`,
    `heights       ${fixture.minHeight.toFixed(1)}–${fixture.maxHeight.toFixed(1)} m`,
    `chunks        ${fixture.chunks.length} × 250 m`,
    `lod           ${lodMode}`,
    `frames        draws ${calls} (shadow pass incl.)  ·  tris ${triangles.toLocaleString()}  ·  ${averageFrame.toFixed(2)} ms`,
    `build         ${buildMs.toFixed(2)} ms for ${fixture.chunks.length} tiles`,
    `seams         ${seams}`,
  ].join("\n");
  frameCount = 0;
  frameAccumulator = 0;
}

function setRegion(next: TerrainFixtureName): void {
  region = next;
  fixture = loadTerrainFixture(region, { overlay: true });
  sampler = createStaticTerrainSampler(fixture.chunks);
  const centre = fixtureCentre();
  controls.target.copy(centre);
  camera.position.set(centre.x + 380, centre.y + 205, centre.z + 420);
  sun.position.set(centre.x - 360, centre.y + 520, centre.z - 280);
  sunTarget.position.copy(centre);
  sun.target.updateMatrixWorld();
  controls.update();
  for (const button of regionRow.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-region") === next);
  }
  marker.visible = false;
  hover.textContent = "Move the pointer over the terrain to raycast the ground";
  rebuild();
}

function setLod(next: WorldLod): void {
  lodMode = next;
  for (const button of lodRow.querySelectorAll("button")) {
    button.classList.toggle("active", button.getAttribute("data-lod") === String(next));
  }
  rebuild();
}

for (const button of regionRow.querySelectorAll<HTMLButtonElement>("button[data-region]")) {
  button.addEventListener("click", () => setRegion(button.dataset.region as TerrainFixtureName));
}
for (const button of lodRow.querySelectorAll<HTMLButtonElement>("button[data-lod]")) {
  button.addEventListener("click", () => {
    setLod(Number(button.dataset.lod) as WorldLod);
  });
}
wireframeInput.addEventListener("change", () => {
  material.wireframe = wireframeInput.checked;
});
shadowsInput.addEventListener("change", () => {
  renderer.shadowMap.enabled = shadowsInput.checked;
  sun.castShadow = shadowsInput.checked;
  material.needsUpdate = true;
});
renderer.domElement.addEventListener("pointermove", updateHover);
renderer.domElement.addEventListener("pointerleave", () => {
  marker.visible = false;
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
  const delta = clock.getDelta();
  frameAccumulator += delta * 1000;
  frameCount++;
  controls.update();
  renderer.render(scene, camera);
  updateStats();
  requestAnimationFrame(animate);
}

// Initial camera frame: south-east, slightly above the ridge.
const centre = fixtureCentre();
camera.position.set(centre.x + 380, centre.y + 205, centre.z + 420);
controls.target.copy(centre);
sun.position.set(centre.x - 360, centre.y + 520, centre.z - 280);
sunTarget.position.copy(centre);
sun.target.updateMatrixWorld();
resize();
setRegion(region);
animate();

window.addEventListener("pagehide", () => {
  observer.disconnect();
  disposeTerrain();
  disposeTerrainSplatMaterial(material);
  renderer.dispose();
});
