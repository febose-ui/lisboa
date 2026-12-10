import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  PEDESTRIAN_PALETTE,
  createPedestrianBatch,
  createPedestrianSystem,
  createPlazaFixture,
} from "../../ai/peds/index";
import {
  createTransitFixtureSet,
  createTransitFollower,
  describeRoute,
  type TransitFollower,
  type TransitRoute,
} from "../index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Transit demo is missing ${selector}`);
  return element;
}

const view = requireElement<HTMLDivElement>("#view");
const stats = requireElement<HTMLPreElement>("#stats");
const statusLine = requireElement<HTMLParagraphElement>("#status");
const startleButton = requireElement<HTMLButtonElement>("#startle");
const recoverButton = requireElement<HTMLButtonElement>("#recover");
const pauseButton = requireElement<HTMLButtonElement>("#pause");
const visibleInput = requireElement<HTMLInputElement>("#visible");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#dfe3dd");
scene.fog = new THREE.Fog("#dfe3dd", 480, 1000);

const camera = new THREE.PerspectiveCamera(46, 1, 0.5, 2200);
camera.position.set(20, 55, 122);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA pedestrian and transit test scene");
view.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(20, 2, 34);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 30;
controls.maxDistance = 900;

scene.add(new THREE.HemisphereLight("#f3f0df", "#5a5b4a", 1.9));
const sun = new THREE.DirectionalLight("#ffe6bb", 2.1);
sun.position.set(-120, 240, -90);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(900, 900),
  new THREE.MeshLambertMaterial({ color: "#a5a48d" }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.set(170, -0.05, 170);
scene.add(ground);

const plaza = createPlazaFixture();
const system = createPedestrianSystem({
  navData: plaza.navData,
  maxPedestrians: 160,
  seed: 0x11_2026,
  wanderIdleSeconds: 2.4,
});
system.spawnCrowd(84);

const navPositions: number[] = [];
for (const edge of system.nav.edges) {
  const from = system.nav.nodePosition(edge.from);
  const to = system.nav.nodePosition(edge.to);
  if (!from || !to) continue;
  navPositions.push(from.x, 0.03, from.z, to.x, 0.03, to.z);
}
const navGeometry = new THREE.BufferGeometry();
navGeometry.setAttribute("position", new THREE.Float32BufferAttribute(navPositions, 3));
const navLines = new THREE.LineSegments(
  navGeometry,
  new THREE.LineBasicMaterial({ color: 0x7d8573, transparent: true, opacity: 0.65 }),
);
scene.add(navLines);

const batch = createPedestrianBatch(system, {
  capacity: 160,
  yOffset: 0.02,
  scale: 1.35,
  castShadow: true,
  colors: PEDESTRIAN_PALETTE,
});
scene.add(batch.object3D);

const fixtures = createTransitFixtureSet();
const followers: TransitFollower[] = [];
const vehicleGroups: THREE.Group[] = [];
const lastBoardingStop = new Map<string, string | null>();

function routeLine(route: TransitRoute, color: number): THREE.Line {
  const positions: number[] = [];
  for (const point of route.points) positions.push(point.x, point.y + 0.12, point.z);
  const first = route.points[0];
  const last = route.points[route.points.length - 1];
  if (first && last && (first.x !== last.x || first.z !== last.z)) {
    positions.push(first.x, first.y + 0.12, first.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
}

function makeTram(): THREE.Group {
  const group = new THREE.Group();
  const bodyMaterial = new THREE.MeshLambertMaterial({ color: 0xe0b43c });
  const roofMaterial = new THREE.MeshLambertMaterial({ color: 0x38403f });
  const glassMaterial = new THREE.MeshLambertMaterial({ color: 0x2f464b });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.9, 8.4), bodyMaterial);
  body.position.y = 1.28;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.32, 8.0), roofMaterial);
  roof.position.y = 2.4;
  const windowBand = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.62, 7.4), glassMaterial);
  windowBand.position.y = 1.86;
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.4, 7.8), roofMaterial);
  skirt.position.y = 0.22;
  group.add(body, roof, windowBand, skirt);
  for (const offset of [-2.4, 2.4]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.34, 1.1), roofMaterial);
    bogie.position.set(0, 0.15, offset);
    group.add(bogie);
  }
  return group;
}

function makeFunicular(): THREE.Group {
  const group = new THREE.Group();
  const bodyMaterial = new THREE.MeshLambertMaterial({ color: 0xb8503b });
  const trimMaterial = new THREE.MeshLambertMaterial({ color: 0xe4d9bd });
  const glassMaterial = new THREE.MeshLambertMaterial({ color: 0x33474c });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.9, 4.8), bodyMaterial);
  body.position.y = 1.25;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.24, 4.9), trimMaterial);
  roof.position.y = 2.3;
  const windows = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.6, 4.1), glassMaterial);
  windows.position.y = 1.82;
  group.add(body, roof, windows);
  return group;
}

function addFollower(route: TransitRoute, group: THREE.Group, color: number): void {
  scene.add(routeLine(route, color));
  scene.add(group);
  followers.push(createTransitFollower({ route }));
  vehicleGroups.push(group);
  lastBoardingStop.set(route.id, null);
}

addFollower(fixtures.tram, makeTram(), 0x9a7b32);
for (const [index, route] of fixtures.funiculars.entries()) {
  addFollower(route, makeFunicular(), [0x8b4a3a, 0x44706d, 0x5c5f8a][index] ?? 0x555555);
}

for (const [index, stop] of fixtures.tram.stops.slice(0, 3).entries()) {
  const point = fixtures.tram.path.at(stop.distanceM);
  system.spawnQueue({ x: point.x, y: point.y, z: point.z }, 8, {
    radius: 3.4,
    idPrefix: `tram-wait-${index}`,
    wander: false,
  });
}

function syncVehicle(follower: TransitFollower, group: THREE.Group): void {
  const state = follower.state;
  group.position.set(state.position.x, state.position.y, state.position.z);
  group.rotation.y = state.heading;
}

function boardNearby(follower: TransitFollower): number {
  const state = follower.state;
  const route = follower.route;
  const stop = route.stops.find((candidate) => candidate.id === state.currentStopId);
  if (!stop) return 0;
  const stopPoint = route.path.at(stop.distanceM);
  let boarded = 0;
  for (const pedestrian of system.agents()) {
    if (boarded >= 6) break;
    const pedestrianState = pedestrian.state;
    if (pedestrianState.activity === "ride" || pedestrianState.activity === "react") continue;
    if (
      Math.hypot(
        pedestrianState.position.x - stopPoint.x,
        pedestrianState.position.z - stopPoint.z,
      ) > 24
    ) {
      continue;
    }
    if (!follower.board(pedestrianState.id)) continue;
    system.setRiding(pedestrianState.id, true);
    boarded += 1;
  }
  return boarded;
}

function unload(follower: TransitFollower): number {
  const alighted = follower.alightAll();
  for (const id of alighted) {
    system.setRiding(id, false, follower.state.position);
  }
  return alighted.length;
}

function tickRiders(follower: TransitFollower): void {
  const state = follower.state;
  if (state.status !== "boarding") {
    lastBoardingStop.set(state.routeId, null);
    return;
  }
  if (lastBoardingStop.get(state.routeId) === state.currentStopId) return;
  lastBoardingStop.set(state.routeId, state.currentStopId);
  unload(follower);
  boardNearby(follower);
}

startleButton.addEventListener("click", () => {
  const center = { x: 46, y: 0, z: 38 };
  const amount = system.reactTo(center, 48);
  statusLine.textContent = `Startled ${amount} pedestrians around the plaza.`;
});

recoverButton.addEventListener("click", () => {
  const follower = followers[0];
  if (!follower) return;
  const sample = follower.route.path.at(follower.state.distanceM);
  const offset = {
    x: sample.x + sample.normalX * 26,
    y: sample.y,
    z: sample.z + sample.normalZ * 26,
  };
  follower.recover(offset);
  statusLine.textContent = "Tram recovered: snapped 26 m back to the alignment.";
});

let paused = false;
pauseButton.addEventListener("click", () => {
  paused = !paused;
  pauseButton.textContent = paused ? "Resume" : "Pause";
  statusLine.textContent = paused ? "Simulation paused." : "Simulation running.";
});

visibleInput.addEventListener("change", () => {
  batch.setVisible(visibleInput.checked);
});

const viewPlaza = requireElement<HTMLButtonElement>("#view-plaza");
const viewTram = requireElement<HTMLButtonElement>("#view-tram");
const viewFuniculars = requireElement<HTMLButtonElement>("#view-funiculars");
const viewAll = requireElement<HTMLButtonElement>("#view-all");

function setView(
  position: readonly [number, number, number],
  target: readonly [number, number, number],
): void {
  camera.position.set(position[0], position[1], position[2]);
  controls.target.set(target[0], target[1], target[2]);
  controls.update();
}

viewPlaza.addEventListener("click", () => setView([20, 55, 122], [20, 2, 34]));
viewTram.addEventListener("click", () => setView([240, 78, 305], [240, 2, 140]));
viewFuniculars.addEventListener("click", () => setView([80, 60, 338], [80, 24, 236]));
viewAll.addEventListener("click", () => setView([90, 250, 500], [90, 6, 120]));

const resize = () => {
  const width = view.clientWidth;
  const height = Math.max(1, view.clientHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
};
window.addEventListener("resize", resize);
resize();

let previous = performance.now();
let accumulator = 0;
let frameCount = 0;
let simMs = 0;
let frameMs = 0;
let lastStats = 0;
const fixedStep = 1 / 60;

function frame(): void {
  const now = performance.now();
  const delta = Math.min(Math.max((now - previous) / 1000, 0), 0.1);
  previous = now;
  const measured = delta * 1000;
  frameMs = frameMs === 0 ? measured : frameMs * 0.9 + measured * 0.1;
  if (!paused) {
    accumulator += delta;
    while (accumulator >= fixedStep) {
      const started = performance.now();
      system.update(fixedStep);
      for (const [index, follower] of followers.entries()) {
        follower.step(fixedStep);
        tickRiders(follower);
        const group = vehicleGroups[index];
        if (group) syncVehicle(follower, group);
      }
      simMs = simMs * 0.9 + (performance.now() - started) * 0.1;
      accumulator -= fixedStep;
    }
  }
  batch.update(camera.position);
  controls.update();
  renderer.render(scene, camera);
  frameCount += 1;

  if (now - lastStats > 240) {
    lastStats = now;
    const metrics = system.metrics();
    const tram = followers[0]?.state;
    const funicular = followers[1]?.state;
    stats.textContent = [
      `frame            ${frameMs.toFixed(1)} ms · ${frameCount} frames`,
      `simulation       ${simMs.toFixed(2)} ms/fixed step`,
      `pedestrians      ${metrics.population} (${metrics.walking} walk · ${metrics.idle} idle · ${metrics.reacting} react · ${metrics.riding} ride)`,
      `reactions        ${metrics.reactions}`,
      `batch            ${batch.metrics().instances} instances · ${batch.metrics().drawCalls} draw · ${batch.metrics().triangles} tris`,
      `renderer         ${renderer.info.render.calls} calls · ${renderer.info.render.triangles} tris`,
      `tram             ${tram?.status ?? "?"} · ${tram?.passengers.length ?? 0}/${tram?.capacity ?? 0} · ${tram?.nextStopId ?? "-"}`,
      `funicular        ${funicular?.status ?? "?"} · dir ${funicular?.direction ?? "?"} · ${funicular?.currentStopId ?? "-"}`,
      `routes           ${describeRoute(fixtures.tram)}`,
    ].join("\n");
  }
}

stats.textContent = "Booting transit demo…";
statusLine.textContent =
  "Fixture alignments only. Real 28E, Glória, Bica and Lavra geometry is injected as GeoLine during lead integration.";
renderer.setAnimationLoop(frame);
