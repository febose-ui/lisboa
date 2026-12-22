import type { Vec2 } from "../../../contracts";
import { createTrafficFixture, type TrafficFixture } from "../fixtures";
import { createTrafficSystem } from "../system";
import { TRAM_HALF_LENGTH, TRAM_HALF_WIDTH } from "../../../transit/lisbon/models";
import { transitObstacleDiscs } from "../../../transit/lisbon";
import type { SignalAspect } from "../signals";
import type { TrafficObstacle, TrafficWaitReason } from "../types";

const DT = 1 / 60;
const FOCUS: Vec2 = { x: 0, z: -70 };
const SPAWN_Z = -20;
const TRAM_Z = -70;
const PED_Z = -65;
const STOP_LINE_Z = -70;
const VIEW_X = { min: -5.8, max: 5.8 };
const VIEW_Z = { min: -105, max: 5 };

type Kind = "tram" | "ped" | "signal";

interface Scenario {
  readonly kind: Kind;
  readonly fixture: TrafficFixture;
  readonly system: ReturnType<typeof createTrafficSystem>;
  readonly id: string;
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly status: HTMLElement;
  lastX: number;
  lastZ: number;
  stopped: boolean;
  speed: number;
  reason: TrafficWaitReason;
}

const globalControls = {
  freeze: false,
  release: { tram: false, ped: false, signal: false } as Record<Kind, boolean>,
};

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(300, canvas.clientWidth || 360);
  const height = Math.max(300, canvas.clientHeight || 430);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  return context;
}

function makeScenario(
  kind: Kind,
  canvasSelector: string,
  statusSelector: string,
  options: {
    obstacles?: () => readonly TrafficObstacle[];
    signalAt?: () => { aspect: SignalAspect; setbackM: number };
  } = {},
): Scenario {
  const fixture = createTrafficFixture("straight", { hour: 8 });
  const system = createTrafficSystem({
    graph: fixture.graph,
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    seed: 3,
    config: { maxVehicles: 0 },
    ...(options.obstacles ? { obstacles: options.obstacles } : {}),
    ...(options.signalAt ? { signalAt: options.signalAt } : {}),
  });
  const id = system.spawn({
    edgeId: "straight:road",
    direction: "forward",
    lane: 0,
    distanceM: Math.abs(SPAWN_Z),
  })!;
  const snapshot = system.state.vehicles.find((vehicle) => vehicle.id === id)!;
  return {
    kind,
    fixture,
    system,
    id,
    canvas: requireElement<HTMLCanvasElement>(canvasSelector),
    context: setupCanvas(requireElement<HTMLCanvasElement>(canvasSelector)),
    status: requireElement<HTMLElement>(statusSelector),
    lastX: snapshot.position.x,
    lastZ: snapshot.position.z,
    stopped: false,
    speed: 0,
    reason: "none",
  };
}

const tramDiscs = (): TrafficObstacle[] => {
  if (globalControls.release.tram) return [];
  return transitObstacleDiscs(0, TRAM_Z, 0, Math.PI, TRAM_HALF_LENGTH, TRAM_HALF_WIDTH);
};

const pedObstacles = (): TrafficObstacle[] => {
  if (globalControls.release.ped) return [];
  return [{ position: { x: 1.55, y: 0, z: PED_Z }, radiusM: 0.45, person: true }];
};

let signalRed = true;
const scenarios: Scenario[] = [
  makeScenario("tram", "#tram-view", "#tram-status", { obstacles: tramDiscs }),
  makeScenario("ped", "#ped-view", "#ped-status", { obstacles: pedObstacles }),
  makeScenario("signal", "#signal-view", "#signal-status", {
    signalAt: () => ({ aspect: signalRed ? "red" : "green", setbackM: 329 }),
  }),
];

function toScreen(point: { x: number; z: number }, width: number, height: number) {
  const pad = 12;
  const scaleX = (width - pad * 2) / (VIEW_X.max - VIEW_X.min);
  const scaleY = (height - pad * 2) / (VIEW_Z.max - VIEW_Z.min);
  return {
    x: width / 2 + point.x * scaleX,
    y: pad + (VIEW_Z.max - point.z) * scaleY,
    scaleX,
    scaleY,
  };
}

function drawRoad(context: CanvasRenderingContext2D, width: number, height: number) {
  const a = toScreen({ x: 0, z: VIEW_Z.max }, width, height);
  const b = toScreen({ x: 0, z: VIEW_Z.min }, width, height);
  context.fillStyle = "#cfc7b4";
  context.fillRect(0, 0, width, height);
  // Sidewalks and kerbs.
  const leftKerb = toScreen({ x: -5.4, z: 0 }, width, height).x;
  const rightKerb = toScreen({ x: 5.4, z: 0 }, width, height).x;
  context.fillStyle = "#b8ae97";
  context.fillRect(0, a.y, leftKerb, b.y - a.y);
  context.fillRect(rightKerb, a.y, width - rightKerb, b.y - a.y);
  context.fillStyle = "#e3dccb";
  context.fillRect(leftKerb, a.y, 6, b.y - a.y);
  context.fillRect(rightKerb - 6, a.y, 6, b.y - a.y);
  // Carriageway.
  context.fillStyle = "#5c5a56";
  context.fillRect(leftKerb, a.y, rightKerb - leftKerb, b.y - a.y);
  // Tram rails.
  for (const offset of [-0.45, 0.45]) {
    const railX = toScreen({ x: offset, z: 0 }, width, height).x;
    context.strokeStyle = "#c9c2b0";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(railX, a.y);
    context.lineTo(railX, b.y);
    context.stroke();
  }
  // Lane line at the edge of the car's lane.
  const laneX = toScreen({ x: 1.55, z: 0 }, width, height).x;
  context.strokeStyle = "rgba(240,232,214,0.55)";
  context.lineWidth = 1.5;
  context.setLineDash([12, 12]);
  context.beginPath();
  context.moveTo(laneX, a.y);
  context.lineTo(laneX, b.y);
  context.stroke();
  context.setLineDash([]);
}

function drawCar(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  point: { x: number; z: number; heading: number },
  stopping: boolean,
) {
  const screen = toScreen(point, width, height);
  const length = 4.3 * screen.scaleY;
  const breadth = 1.8 * screen.scaleX;
  context.save();
  context.translate(screen.x, screen.y);
  // Heading π points down the screen (forward is -z, which is downward here).
  context.rotate(Math.PI - point.heading);
  context.fillStyle = "#9a3f2b";
  context.strokeStyle = "#40231b";
  context.lineWidth = 1.2;
  roundRect(context, -breadth / 2, -length / 2, breadth, length, 5);
  context.fill();
  context.stroke();
  context.fillStyle = "#d9ecf2";
  roundRect(context, -breadth * 0.32, -length * 0.3, breadth * 0.64, length * 0.22, 3);
  context.fill();
  roundRect(context, -breadth * 0.32, length * 0.1, breadth * 0.64, length * 0.2, 3);
  context.fill();
  // Brake lights.
  context.fillStyle = stopping ? "#ff4a2f" : "#7d2014";
  context.fillRect(-breadth * 0.42, length / 2 - 3, breadth * 0.24, 3);
  context.fillRect(breadth * 0.18, length / 2 - 3, breadth * 0.24, 3);
  context.restore();
}

function drawTram(context: CanvasRenderingContext2D, width: number, height: number) {
  if (globalControls.release.tram) return;
  const screen = toScreen({ x: 0, z: TRAM_Z }, width, height);
  const length = TRAM_HALF_LENGTH * 2 * screen.scaleY;
  const breadth = TRAM_HALF_WIDTH * 2 * screen.scaleX;
  context.save();
  context.translate(screen.x, screen.y);
  context.fillStyle = "#dfb240";
  context.strokeStyle = "#6b5116";
  context.lineWidth = 1.4;
  roundRect(context, -breadth / 2, -length / 2, breadth, length, 6);
  context.fill();
  context.stroke();
  context.fillStyle = "#3e4e58";
  for (let index = 0; index < 4; index += 1) {
    const y = -length / 2 + length * (0.15 + index * 0.18);
    context.fillRect(-breadth * 0.32, y, breadth * 0.64, length * 0.1);
  }
  context.fillStyle = "#fff6d8";
  context.fillRect(-breadth * 0.22, -length / 2 + 4, breadth * 0.44, length * 0.07);
  context.restore();
  // The yield discs the traffic system sees.
  context.strokeStyle = "rgba(223,178,64,0.75)";
  context.lineWidth = 1.2;
  context.setLineDash([4, 4]);
  for (const disc of tramDiscs()) {
    const at = toScreen(disc.position, width, height);
    context.beginPath();
    context.ellipse(
      at.x,
      at.y,
      disc.radiusM * at.scaleX,
      disc.radiusM * at.scaleY,
      0,
      0,
      Math.PI * 2,
    );
    context.stroke();
  }
  context.setLineDash([]);
}

function drawPedestrian(context: CanvasRenderingContext2D, width: number, height: number) {
  if (globalControls.release.ped) return;
  const screen = toScreen({ x: 1.55, z: PED_Z }, width, height);
  const r = Math.max(6, 0.45 * screen.scaleX * 0.75);
  context.fillStyle = "#2e4d5c";
  context.strokeStyle = "#e8e0cc";
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(screen.x, screen.y, r, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = "#e8e0cc";
  context.beginPath();
  context.arc(screen.x, screen.y - r * 0.15, r * 0.38, 0, Math.PI * 2);
  context.fill();
}

function drawSignal(context: CanvasRenderingContext2D, width: number, height: number) {
  const post = toScreen({ x: 5.9, z: STOP_LINE_Z }, width, height);
  const roadEdge = toScreen({ x: 5.4, z: STOP_LINE_Z }, width, height);
  context.strokeStyle = "#2a322e";
  context.lineWidth = 2.5;
  context.beginPath();
  context.moveTo(post.x, post.y);
  context.lineTo(roadEdge.x, roadEdge.y);
  context.stroke();
  context.fillStyle = "#1f2622";
  roundRect(context, post.x - 8, post.y - 26, 16, 44, 4);
  context.fill();
  const red = signalRed;
  context.fillStyle = red ? "#ff4a2f" : "#3b1f1a";
  context.beginPath();
  context.arc(post.x, post.y - 16, 5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = red ? "#1f3b24" : "#4ee271";
  context.beginPath();
  context.arc(post.x, post.y + 8, 5, 0, Math.PI * 2);
  context.fill();
  // Stop line.
  const a = toScreen({ x: -5.4, z: STOP_LINE_Z }, width, height);
  const b = toScreen({ x: 5.4, z: STOP_LINE_Z }, width, height);
  context.strokeStyle = "#f2ecde";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.stroke();
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function describe(scenario: Scenario): string {
  const label =
    scenario.reason === "transit"
      ? "Giving way to the tram"
      : scenario.reason === "person"
        ? "Braking for the pedestrian"
        : scenario.reason === "signal"
          ? "Stopped at the red light"
          : "Driving on";
  return `<strong>${label}</strong> · ${scenario.speed.toFixed(1)} m/s · wait: ${scenario.reason} · z=${scenario.lastZ.toFixed(1)}`;
}

function drawScenario(scenario: Scenario) {
  const width = scenario.canvas.clientWidth || 360;
  const height = scenario.canvas.clientHeight || 430;
  const context = scenario.context;
  drawRoad(context, width, height);
  if (scenario.kind === "signal") drawSignal(context, width, height);
  if (scenario.kind === "tram") drawTram(context, width, height);
  if (scenario.kind === "ped") drawPedestrian(context, width, height);
  drawCar(
    context,
    width,
    height,
    { x: scenario.lastX, z: scenario.lastZ, heading: Math.PI },
    scenario.reason !== "none" && scenario.speed < 0.6,
  );
  scenario.status.innerHTML = describe(scenario);
}

function stepScenario(scenario: Scenario) {
  scenario.fixture.clock.tick(DT);
  scenario.system.update(DT, FOCUS);
  const snapshot = scenario.system.state.vehicles.find((vehicle) => vehicle.id === scenario.id);
  if (!snapshot) return;
  scenario.lastX = snapshot.position.x;
  scenario.lastZ = snapshot.position.z;
  scenario.speed = snapshot.speedMps;
  scenario.reason = snapshot.waitReason;
  scenario.stopped = snapshot.speedMps < 0.4 && snapshot.waitReason !== "none";
}

interface YieldState {
  readonly stopReason: TrafficWaitReason;
  readonly speedMps: number;
  readonly positionZ: number;
}

declare global {
  interface Window {
    __trafficYieldQA?: {
      readonly state: Record<Kind, YieldState>;
      freeze(value: boolean): void;
      release(kind: Kind): void;
      reset(): void;
    };
  }
}

window.__trafficYieldQA = {
  get state(): Record<Kind, YieldState> {
    const entries = scenarios.map((scenario) => [
      scenario.kind,
      {
        stopReason: scenario.reason,
        speedMps: Number(scenario.speed.toFixed(3)),
        positionZ: Number(scenario.lastZ.toFixed(2)),
      },
    ]);
    return Object.fromEntries(entries) as Record<Kind, YieldState>;
  },
  freeze(value: boolean) {
    globalControls.freeze = value;
  },
  release(kind: Kind) {
    globalControls.release[kind] = true;
    if (kind === "signal") signalRed = false;
  },
  reset() {
    globalControls.release = { tram: false, ped: false, signal: false };
    signalRed = true;
  },
};

let last = performance.now();
let accumulator = 0;
function frame(now: number) {
  const frameSeconds = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (!globalControls.freeze) {
    accumulator += frameSeconds;
    while (accumulator >= DT) {
      for (const scenario of scenarios) stepScenario(scenario);
      accumulator -= DT;
    }
  }
  for (const scenario of scenarios) drawScenario(scenario);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
