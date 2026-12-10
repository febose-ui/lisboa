import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { EventBus, GameEvents } from "../../contracts";
import {
  chaseCameraTargets,
  createVehicleFixtureWorld,
  createVehicleSystem,
  createVehicleVisual,
  syncVehicleVisual,
  type VehicleFixtureBox,
} from "../index";

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Vehicle demo is missing ${selector}`);
  return element;
}

function createBus(): EventBus {
  const listeners = new Map<keyof GameEvents, Set<(event: never) => void>>();
  return {
    on(name, listener) {
      const set = listeners.get(name) ?? new Set();
      set.add(listener as (event: never) => void);
      listeners.set(name, set);
      return () => set.delete(listener as (event: never) => void);
    },
    emit(name, event) {
      for (const listener of listeners.get(name) ?? []) {
        (listener as (value: typeof event) => void)(event);
      }
    },
  };
}

const view = requireElement<HTMLDivElement>("#vehicle-view");
const stats = {
  speed: requireElement<HTMLElement>("#speed"),
  gear: requireElement<HTMLElement>("#gear"),
  driver: requireElement<HTMLElement>("#driver"),
  integrity: requireElement<HTMLElement>("#integrity"),
  contacts: requireElement<HTMLElement>("#contacts"),
  position: requireElement<HTMLElement>("#position"),
  heading: requireElement<HTMLElement>("#heading"),
  suspension: requireElement<HTMLElement>("#suspension"),
  physics: requireElement<HTMLElement>("#physics"),
  frame: requireElement<HTMLElement>("#frame"),
  draws: requireElement<HTMLElement>("#draws"),
  triangles: requireElement<HTMLElement>("#triangles"),
  log: requireElement<HTMLElement>("#log"),
  hint: requireElement<HTMLElement>("#hint"),
  fixtures: requireElement<HTMLElement>("#fixtures"),
};
const buttons = {
  enter: requireElement<HTMLButtonElement>("#enter"),
  horn: requireElement<HTMLButtonElement>("#horn"),
  damage: requireElement<HTMLButtonElement>("#damage"),
  repair: requireElement<HTMLButtonElement>("#repair"),
  reset: requireElement<HTMLButtonElement>("#reset"),
  camera: requireElement<HTMLButtonElement>("#camera"),
};

await RAPIER.init();
const events = createBus();
let fixtureName: "flat" | "slope" | "kerb" | "camber" | "mixed" = "mixed";
let fixture = createVehicleFixtureWorld(RAPIER, fixtureName);
let system = createVehicleSystem({
  world: fixture.world,
  physics: RAPIER,
  events,
  stateEventIntervalSeconds: 0.1,
  onHorn: (vehicle) => log(`horn · ${vehicle.id}`),
});

const scene = new THREE.Scene();
scene.background = new THREE.Color("#c9d6dd");
scene.fog = new THREE.Fog("#c9d6dd", 90, 320);

const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 900);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(view.clientWidth, view.clientHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute("aria-label", "LISBOA vehicle drive test");
view.appendChild(renderer.domElement);

const hemisphere = new THREE.HemisphereLight("#e6f0f4", "#5a5b47", 1.5);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight("#ffe7c0", 2.2);
sun.position.set(-60, 95, 45);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 220;
sun.shadow.camera.left = -70;
sun.shadow.camera.right = 70;
sun.shadow.camera.top = 70;
sun.shadow.camera.bottom = -70;
scene.add(sun);

const terrain = new THREE.Group();
scene.add(terrain);

function addTerrainBox(box: VehicleFixtureBox): void {
  const geometry = new THREE.BoxGeometry(
    box.halfExtents.x * 2,
    box.halfExtents.y * 2,
    box.halfExtents.z * 2,
  );
  const material = new THREE.MeshStandardMaterial({
    color: box.kind === "kerb" ? 0xd8d1c2 : box.color,
    roughness: 0.94,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(box.position.x, box.position.y, box.position.z);
  mesh.quaternion.set(box.rotation.x, box.rotation.y, box.rotation.z, box.rotation.w);
  mesh.receiveShadow = true;
  terrain.add(mesh);
}

function rebuildTerrain(name: typeof fixtureName): void {
  for (const child of [...terrain.children]) {
    terrain.remove(child);
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
  }
  for (const box of fixture.layout.boxes) addTerrainBox(box);
  for (const button of stats.fixtures.querySelectorAll<HTMLButtonElement>("button")) {
    button.classList.toggle("active", button.dataset.fixture === name);
  }
}

let visual = createVehicleVisual("hatchback", { castShadow: true, receiveShadow: true });
scene.add(visual.group);

const spawn = { x: 0, y: 0, z: 0 };
const heading = 0;
let vehicle = system.spawn({ id: "demo-car", type: "hatchback", position: spawn, heading });
visual.group.position.set(0, vehicle.pose.position.y, 0);
visual.group.quaternion.set(0, 0, 0, 1);

function respawnFixture(name: typeof fixtureName): void {
  system.dispose();
  visual.dispose();
  scene.remove(visual.group);
  fixture.dispose();
  fixture = createVehicleFixtureWorld(RAPIER, name);
  fixtureName = name;
  // A system is bound to one world, so recreate both together.
  system = createVehicleSystem({
    world: fixture.world,
    physics: RAPIER,
    events,
    stateEventIntervalSeconds: 0.1,
    onHorn: (item) => log(`horn · ${item.id}`),
  });
  vehicle = system.spawn({ id: "demo-car", type: "hatchback", position: spawn, heading });
  visual = createVehicleVisual("hatchback", { castShadow: true, receiveShadow: true });
  scene.add(visual.group);
  driverId = null;
  cameraReady = false;
  buttons.enter.textContent = "Enter car";
  stats.hint.textContent = "Press E beside the car to drive";
  rebuildTerrain(name);
  log(`fixture · ${name}`);
}

rebuildTerrain(fixtureName);

const keys = new Set<string>();
const input = {
  throttle: 0,
  steering: 0,
  brake: 0,
  handbrake: false,
  horn: false,
};
let driverId: string | null = null;
let cameraReady = false;
let cameraMode: "chase" | "side" = "chase";
let lastFrame = performance.now();
let accumulator = 0;
let physicsMs = 0;
let hudClock = 0;
const step = 1 / 60;
const logLines: string[] = [];

function log(line: string): void {
  logLines.unshift(line);
  if (logLines.length > 5) logLines.pop();
  stats.log.textContent = logLines.join("\n");
}

log("ready · press E to drive");

function enter(): void {
  if (driverId) return;
  if (vehicle.enter("player")) {
    driverId = "player";
    buttons.enter.textContent = "Exit car";
    stats.hint.textContent = "WASD drive · Space brake · Shift handbrake · E exit · R reset";
    log("driver entered");
  }
}

function exit(): void {
  if (!driverId) return;
  const point = vehicle.exit("player");
  driverId = null;
  input.throttle = 0;
  input.steering = 0;
  input.brake = 1;
  input.handbrake = false;
  input.horn = false;
  buttons.enter.textContent = "Enter car";
  stats.hint.textContent = "Press E beside the car to drive";
  if (point) log(`driver left at ${point.x.toFixed(1)}, ${point.z.toFixed(1)}`);
}

function reset(): void {
  vehicle.reset(spawn, heading);
  vehicle.repair();
  cameraReady = false;
  log("reset to start");
}

function toggle(): void {
  if (driverId) exit();
  else enter();
}

buttons.enter.addEventListener("click", toggle);
buttons.horn.addEventListener("click", () => {
  input.horn = true;
  window.setTimeout(() => (input.horn = false), 180);
});
buttons.damage.addEventListener("click", () => {
  const integrity = vehicle.damage(0.2);
  log(`damage · integrity ${(integrity * 100).toFixed(0)}%`);
});
buttons.repair.addEventListener("click", () => {
  vehicle.repair();
  log("repaired");
});
buttons.reset.addEventListener("click", reset);
buttons.camera.addEventListener("click", () => {
  cameraMode = cameraMode === "chase" ? "side" : "chase";
  buttons.camera.textContent = cameraMode === "chase" ? "Side camera (C)" : "Chase camera (C)";
  cameraReady = false;
});
stats.fixtures.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  const name = button?.dataset.fixture as typeof fixtureName | undefined;
  if (!name || name === fixtureName) return;
  respawnFixture(name);
});

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (event.code === "KeyE" && !event.repeat) toggle();
  if (event.code === "KeyH" && !event.repeat) {
    input.horn = true;
    window.setTimeout(() => (input.horn = false), 160);
  }
  if (event.code === "KeyR" && !event.repeat) reset();
  if (event.code === "KeyC" && !event.repeat) buttons.camera.click();
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
    event.preventDefault();
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());

events.on("vehicle:enter", (event) => log(`vehicle:enter · ${event.actorId}`));
events.on("vehicle:exit", (event) => log(`vehicle:exit · ${event.actorId}`));

function pressed(code: string): number {
  return keys.has(code) ? 1 : 0;
}

function applyInput(): void {
  if (!driverId) {
    input.throttle = 0;
    input.steering = 0;
    input.brake = 1;
    input.handbrake = false;
    return;
  }
  input.throttle = pressed("KeyW") - pressed("KeyS");
  input.steering = pressed("KeyD") - pressed("KeyA");
  input.brake = keys.has("Space") ? 1 : 0;
  input.handbrake = keys.has("ShiftLeft") || keys.has("ShiftRight");
}

function resize(): void {
  const width = view.clientWidth;
  const height = Math.max(1, view.clientHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
window.addEventListener("resize", resize);
resize();

const cameraPosition = new THREE.Vector3();
const cameraTarget = new THREE.Vector3();

function syncCamera(frameSeconds: number): void {
  const pose = vehicle.pose;
  if (cameraMode === "side") {
    cameraPosition.set(
      pose.groundPosition.x + pose.right.x * 7.2 + pose.forward.x * 1.4,
      pose.groundPosition.y + 3.1,
      pose.groundPosition.z + pose.right.z * 7.2 + pose.forward.z * 1.4,
    );
    cameraTarget.set(pose.groundPosition.x, pose.groundPosition.y + 0.65, pose.groundPosition.z);
  } else {
    const targets = chaseCameraTargets(pose, { distance: 7.4, height: 3.5 });
    cameraPosition.set(targets.position.x, targets.position.y, targets.position.z);
    cameraTarget.set(targets.target.x, targets.target.y, targets.target.z);
  }
  if (!cameraReady) {
    camera.position.copy(cameraPosition);
    camera.lookAt(cameraTarget);
    cameraReady = true;
    return;
  }
  camera.position.lerp(cameraPosition, 1 - Math.exp(-7 * frameSeconds));
  camera.lookAt(cameraTarget);
}

function updateHud(): void {
  const state = vehicle.state;
  const pose = vehicle.pose;
  const speedKph = Math.abs(state.speedMps) * 3.6;
  const gear = state.speedMps > 0.4 ? "D" : state.speedMps < -0.4 ? "R" : "N";
  const contacts = pose.wheels.filter((wheel) => wheel.contact).length;
  const averageSuspension =
    pose.wheels.reduce((total, wheel) => total + wheel.suspensionLength, 0) /
    Math.max(1, pose.wheels.length);
  stats.speed.textContent = speedKph.toFixed(0);
  stats.gear.textContent = gear;
  stats.driver.textContent = state.driverId ? "player" : "parked";
  stats.integrity.textContent = `${(state.integrity * 100).toFixed(0)}%`;
  stats.contacts.textContent = `${contacts}/${pose.wheels.length}`;
  stats.position.textContent = `${state.position.x.toFixed(1)}, ${state.position.y.toFixed(1)}, ${state.position.z.toFixed(1)}`;
  stats.heading.textContent = `${THREE.MathUtils.radToDeg(state.heading).toFixed(0)}°`;
  stats.suspension.textContent = `${(averageSuspension * 100).toFixed(0)} cm`;
  stats.physics.textContent = `${physicsMs.toFixed(2)} ms`;
  stats.frame.textContent = `${(1000 / Math.max(1, frameSecondsAverage)).toFixed(1)} fps`;
  stats.draws.textContent = String(renderer.info.render.calls);
  stats.triangles.textContent = String(renderer.info.render.triangles);
}

let frameSecondsAverage = 1 / 60;

function frame(): void {
  // RAF timestamps can be synthetic in headless Chromium; simulation time uses
  // the monotonic clock so a headless drive check matches wall time.
  const now = performance.now();
  const frameSeconds = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  frameSecondsAverage = frameSecondsAverage * 0.9 + frameSeconds * 0.1;
  accumulator += frameSeconds;
  applyInput();
  vehicle.setInputs(input);

  const physicsStart = performance.now();
  while (accumulator >= step) {
    vehicle.step(step);
    fixture.step(step);
    accumulator -= step;
  }
  physicsMs = physicsMs * 0.9 + (performance.now() - physicsStart) * 0.1;

  syncVehicleVisual(visual, vehicle.pose);
  syncCamera(frameSeconds);
  renderer.render(scene, camera);
  hudClock += frameSeconds;
  if (hudClock >= 0.1) {
    hudClock = 0;
    updateHud();
  }
}

updateHud();
renderer.setAnimationLoop(frame);
