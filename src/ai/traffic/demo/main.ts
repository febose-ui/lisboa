import type { RoadEdge, Vec2, VehicleType } from "../../../contracts";
import {
  buildSignalPlan,
  createLanePath,
  createTrafficSystem,
  laneCountFor,
  signalAspect,
  type LanePath,
  type SignalPlan,
  type TrafficSystem,
} from "../index";
import { createTrafficFixture, graphBounds, type TrafficFixture } from "../fixtures";

const VIEW_PADDING_PX = 64;
const MAX_VEHICLES = 40;
const SEED = 90210;

const view = requireElement<HTMLDivElement>("#traffic-view");
const stats = requireElement<HTMLPreElement>("#stats");
const clockInput = requireElement<HTMLInputElement>("#clock");
const clockValue = requireElement<HTMLOutputElement>("#clock-value");
const densityInput = requireElement<HTMLInputElement>("#density");
const densityValue = requireElement<HTMLOutputElement>("#density-value");
const playButton = requireElement<HTMLButtonElement>("#play");
const resetButton = requireElement<HTMLButtonElement>("#reset");
const lanesButton = requireElement<HTMLButtonElement>("#lanes");

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Traffic demo is missing ${selector}`);
  return element;
}

const canvas = document.createElement("canvas");
canvas.setAttribute("aria-label", "Top-down traffic simulation");
view.appendChild(canvas);
const maybeContext = canvas.getContext("2d");
if (!maybeContext) throw new Error("Traffic demo needs a 2D canvas context");
const context: CanvasRenderingContext2D = maybeContext;

interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

interface ViewTransform {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly minX: number;
  readonly minZ: number;
}

let fixture: TrafficFixture;
let system: TrafficSystem;
let plan: SignalPlan;
let lanePaths: readonly LanePath[];
let focus: Vec2 = { x: 120, z: 120 };
let viewTransform: ViewTransform = { scale: 1, offsetX: 0, offsetY: 0, minX: 0, minZ: 0 };
let playing = true;
let showLanes = false;
let densityMultiplier = 1;
let totalSpawned = 0;
let totalDespawned = 0;
let updateMs = 0;
let fps = 60;
let frameCount = 0;
let lastFrame = performance.now();

const CAR_COLOURS: Readonly<Record<VehicleType, string>> = {
  hatchback: "#b8492f",
  taxi: "#2f4a3a",
  van: "#6b7f9e",
  motorbike: "#6e4a86",
  tuktuk: "#2f7f78",
  bus: "#a8762b",
  police: "#35507a",
};

const CAR_WIDTH_M = 1.9;

function buildLanePaths(): LanePath[] {
  const paths: LanePath[] = [];
  const edges = [...fixture.graph.edges.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const edge of edges) {
    const directions =
      edge.oneway === "forward"
        ? (["forward"] as const)
        : edge.oneway === "reverse"
          ? (["reverse"] as const)
          : (["forward", "reverse"] as const);
    for (const direction of directions) {
      const count = laneCountFor(edge, direction);
      for (let lane = 0; lane < count; lane += 1) {
        paths.push(createLanePath(edge, direction, lane, 3.1));
      }
    }
  }
  return paths;
}

function createWorld(hour: number): void {
  fixture = createTrafficFixture("grid", { hour });
  system = createTrafficSystem({
    graph: fixture.graph,
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    seed: SEED,
    config: { maxVehicles: MAX_VEHICLES },
  });
  system.setDensityMultiplier(densityMultiplier);
  plan = buildSignalPlan(fixture.graph);
  lanePaths = buildLanePaths();
  totalSpawned = 0;
  totalDespawned = 0;
  updateMs = 0;
}

function layout(): void {
  const width = view.clientWidth;
  const height = view.clientHeight;
  const dpr = Math.min(window.devicePixelRatio, 2);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const bounds = graphBounds(fixture.graph);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const scale = Math.max(
    0.1,
    Math.min(
      (width - VIEW_PADDING_PX * 2) / Math.max(1, spanX),
      (height - VIEW_PADDING_PX * 2) / Math.max(1, spanZ),
    ),
  );
  viewTransform = {
    scale,
    offsetX: (width - spanX * scale) / 2,
    offsetY: (height - spanZ * scale) / 2,
    minX: bounds.minX,
    minZ: bounds.minZ,
  };
}

function toScreen(point: Vec2): ScreenPoint {
  return {
    x: viewTransform.offsetX + (point.x - viewTransform.minX) * viewTransform.scale,
    y: viewTransform.offsetY + (point.z - viewTransform.minZ) * viewTransform.scale,
  };
}

function fromScreen(x: number, y: number): Vec2 {
  return {
    x: (x - viewTransform.offsetX) / viewTransform.scale + viewTransform.minX,
    z: (y - viewTransform.offsetY) / viewTransform.scale + viewTransform.minZ,
  };
}

function edgePath(edge: RoadEdge): ScreenPoint[] {
  return edge.points.map((point) => toScreen(point));
}

function strokePolyline(points: readonly ScreenPoint[]): void {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(points[0]?.x ?? 0, points[0]?.y ?? 0);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point) context.lineTo(point.x, point.y);
  }
  context.stroke();
}

function drawRoads(): void {
  context.lineCap = "round";
  context.lineJoin = "round";
  const edges = [...fixture.graph.edges.values()].sort((a, b) => (a.id < b.id ? -1 : 1));

  context.strokeStyle = "#c9c2b1";
  for (const edge of edges) {
    context.lineWidth = Math.max(3, edge.lanes * 3.1 * viewTransform.scale + 2);
    strokePolyline(edgePath(edge));
  }
  context.strokeStyle = "#4f5752";
  for (const edge of edges) {
    context.lineWidth = Math.max(2, edge.lanes * 3.1 * viewTransform.scale);
    strokePolyline(edgePath(edge));
  }

  context.strokeStyle = "rgba(240, 235, 220, 0.65)";
  context.lineWidth = 1;
  context.setLineDash([6, 8]);
  for (const edge of edges) {
    if (edge.oneway !== "both") continue;
    strokePolyline(edgePath(edge));
  }

  if (showLanes) {
    context.strokeStyle = "rgba(235, 220, 180, 0.32)";
    context.lineWidth = 1;
    context.setLineDash([3, 5]);
    for (const path of lanePaths) strokePolyline(path.points.map((point) => toScreen(point)));
  }
  context.setLineDash([]);

  for (const edge of edges) {
    if (edge.oneway === "both") continue;
    drawOneWayArrow(edge);
  }
}

function drawOneWayArrow(edge: RoadEdge): void {
  const start = edge.points[0];
  const end = edge.points[edge.points.length - 1];
  if (!start || !end) return;
  const forward = edge.oneway === "forward";
  const dx = (forward ? end.x - start.x : start.x - end.x) * viewTransform.scale;
  const dz = (forward ? end.z - start.z : start.z - end.z) * viewTransform.scale;
  const length = Math.hypot(dx, dz);
  if (length < 24) return;
  const ux = dx / length;
  const uz = dz / length;
  const midpoint = toScreen({
    x: (start.x + end.x) / 2,
    z: (start.z + end.z) / 2,
  });
  const size = 5;
  context.strokeStyle = "rgba(240, 235, 220, 0.8)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(midpoint.x - ux * size - uz * size, midpoint.y - uz * size + ux * size);
  context.lineTo(midpoint.x, midpoint.y);
  context.lineTo(midpoint.x - ux * size + uz * size, midpoint.y - uz * size - ux * size);
  context.stroke();
}

function drawSignals(): void {
  const elapsed = fixture.clock.state.elapsedSeconds;
  const byNode = new Map<string, string[]>();
  for (const light of fixture.graph.trafficLights.values()) {
    const bucket = byNode.get(light.nodeId);
    if (bucket) bucket.push(light.id);
    else byNode.set(light.nodeId, [light.id]);
  }
  for (const [nodeId, lightIds] of byNode) {
    const node = fixture.graph.nodes.get(nodeId);
    if (!node) continue;
    const sorted = [...lightIds].sort();
    sorted.forEach((lightId, index) => {
      const screen = toScreen(node.position);
      const offset = (index - (sorted.length - 1) / 2) * 12;
      const aspect = signalAspect(plan, lightId, elapsed);
      context.beginPath();
      context.arc(screen.x + offset, screen.y - 10, 4, 0, Math.PI * 2);
      context.fillStyle =
        aspect === "green" ? "#4f8f52" : aspect === "amber" ? "#d8a13b" : "#a83a2d";
      context.fill();
      context.strokeStyle = "rgba(20, 30, 26, 0.55)";
      context.lineWidth = 1;
      context.stroke();
    });
  }
}

function drawVehicles(): void {
  const state = system.state;
  for (const vehicle of state.vehicles) {
    const screen = toScreen(vehicle.position);
    const forwardX = -Math.sin(vehicle.heading);
    const forwardZ = -Math.cos(vehicle.heading);
    const angle = Math.atan2(forwardZ, forwardX);
    const scale = viewTransform.scale;
    const length = Math.max(7, (vehicle.type === "bus" ? 10 : 4.4) * scale);
    const width = Math.max(4, CAR_WIDTH_M * scale);

    context.save();
    context.translate(screen.x, screen.y);
    context.rotate(angle);
    if (vehicle.waitReason !== "none") {
      context.beginPath();
      context.arc(0, 0, width * 0.95, 0, Math.PI * 2);
      context.fillStyle = "rgba(216, 161, 59, 0.28)";
      context.fill();
    }
    context.fillStyle = CAR_COLOURS[vehicle.type];
    context.fillRect(-length / 2, -width / 2, length, width);
    context.fillStyle = "rgba(245, 240, 225, 0.75)";
    context.fillRect(-length * 0.08, -width / 2, length * 0.22, width);
    context.strokeStyle = "rgba(25, 32, 28, 0.55)";
    context.lineWidth = 1;
    context.strokeRect(-length / 2, -width / 2, length, width);
    context.restore();
  }
}

function drawFocus(): void {
  const centre = toScreen(focus);
  context.setLineDash([5, 6]);
  context.lineWidth = 1;
  context.strokeStyle = "rgba(154, 63, 43, 0.45)";
  for (const radius of [50, 180]) {
    context.beginPath();
    context.arc(centre.x, centre.y, radius * viewTransform.scale, 0, Math.PI * 2);
    context.stroke();
  }
  context.setLineDash([]);
  context.strokeStyle = "#9a3f2b";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(centre.x - 7, centre.y);
  context.lineTo(centre.x + 7, centre.y);
  context.moveTo(centre.x, centre.y - 7);
  context.lineTo(centre.x, centre.y + 7);
  context.stroke();
}

function draw(): void {
  const width = view.clientWidth;
  const height = view.clientHeight;
  const dpr = Math.min(window.devicePixelRatio, 2);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#e5dfd1";
  context.fillRect(0, 0, width, height);
  drawRoads();
  drawSignals();
  drawVehicles();
  drawFocus();
}

function formatHour(hour: number): string {
  const minutes = Math.floor(hour * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function updateStats(): void {
  const state = system.state;
  const stopped = state.vehicles.filter((vehicle) => vehicle.waitReason !== "none").length;
  stats.textContent = [
    `time    ${formatHour(fixture.clock.state.timeOfDay)}`,
    `active  ${String(state.activeCount).padStart(3)} / ${state.targetCount} target`,
    `demand  ${state.density.toFixed(2)} × ${densityMultiplier.toFixed(2)}`,
    `spawn   ${totalSpawned}  despawn ${totalDespawned}`,
    `yield   ${stopped}`,
    `update  ${updateMs.toFixed(2)} ms   fps ${fps.toFixed(0)}`,
    `seed    ${SEED}`,
  ].join("\n");
  clockValue.value = formatHour(fixture.clock.state.timeOfDay);
}

function frame(now: number): void {
  const raw = (now - lastFrame) / 1000;
  lastFrame = now;
  const dt = Math.min(0.1, Math.max(0, raw));
  fps = fps * 0.9 + (1 / Math.max(0.001, raw)) * 0.1;

  if (playing && dt > 0) {
    const start = performance.now();
    fixture.clock.tick(dt);
    const report = system.update(dt, focus);
    totalSpawned += report.spawned;
    totalDespawned += report.despawned;
    updateMs = updateMs * 0.9 + (performance.now() - start) * 0.1;
  }

  draw();
  frameCount += 1;
  if (frameCount % 6 === 0) updateStats();
  requestAnimationFrame(frame);
}

clockInput.addEventListener("input", () => {
  fixture.clock.setTimeOfDay(Number(clockInput.value));
  clockValue.value = formatHour(fixture.clock.state.timeOfDay);
});

densityInput.addEventListener("input", () => {
  densityMultiplier = Number(densityInput.value) / 100;
  densityValue.value = `${Math.round(densityMultiplier * 100)}%`;
  system.setDensityMultiplier(densityMultiplier);
});

playButton.addEventListener("click", () => {
  playing = !playing;
  playButton.textContent = playing ? "pause" : "play";
  playButton.classList.toggle("active", playing);
});

resetButton.addEventListener("click", () => {
  const hour = fixture.clock.state.timeOfDay;
  system.dispose();
  createWorld(hour);
  focus = { x: 120, z: 120 };
  lastFrame = performance.now();
  updateStats();
});

lanesButton.addEventListener("click", () => {
  showLanes = !showLanes;
  lanesButton.classList.toggle("active", showLanes);
});

canvas.addEventListener("pointerdown", (event) => {
  const rect = canvas.getBoundingClientRect();
  focus = fromScreen(event.clientX - rect.left, event.clientY - rect.top);
});

window.addEventListener("resize", () => {
  layout();
});

createWorld(8);
clockInput.value = "8";
layout();
updateStats();
requestAnimationFrame(frame);
