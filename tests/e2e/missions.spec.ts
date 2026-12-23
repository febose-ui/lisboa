import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { RoadGraphData, Vec2 } from "../../src/contracts";
import { createRoadGraph } from "../../src/ui/graph";
import { planRoute } from "../../src/ui/route";
import { bootGame, enterVehicle, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));
const graphPath = new URL("../../public/lisbon/road-graph.json", import.meta.url);

const DRIVABLE = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "service",
  "living_street",
]);

const TAXI_ACCESS: Vec2 = { x: -23.5, z: -76.6 };
const TAXI_PICKUP: Vec2 = { x: -723, z: 83 };
const TAXI_DROPOFF: Vec2 = { x: -522.04, z: -331.92 };
const CHASE_BRIDGEHEAD: Vec2 = { x: -3668, z: 841.01 };

interface QaCar {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly speed: number;
}

interface QaSnapshot {
  readonly status: string;
  readonly objectiveIndex: number;
  readonly objectiveId: string | null;
  readonly remaining: number | null;
  readonly money: number;
  readonly wantedLevel: number;
  readonly evading: boolean;
  readonly completed: readonly string[];
}

interface MissionQa {
  readonly renderer: { render: (...args: unknown[]) => unknown };
  readonly scene: { getObjectByName(name: string): { visible: boolean } | undefined };
  readonly car: QaCar;
  readonly autopilotIndex: number;
  readonly missions: {
    readonly snapshot: {
      readonly mission: { readonly status: string; readonly missionId?: string };
      readonly objectiveIndex: number;
      readonly objective: { readonly id: string } | null;
      readonly objectiveRemainingSeconds: number | null;
      readonly moneyEur: number;
      readonly wanted: { readonly level: number; readonly evading: boolean };
      readonly completedMissionIds: readonly string[];
    };
  };
  autopilot(path: readonly Vec2[] | null, speed?: number, offset?: number, reverse?: boolean): void;
}

let cachedGraph: ReturnType<typeof createRoadGraph> | null = null;

function cityGraph(): ReturnType<typeof createRoadGraph> {
  if (cachedGraph) return cachedGraph;
  const data = JSON.parse(readFileSync(graphPath, "utf8")) as RoadGraphData;
  const edges = data.edges.filter((edge) => DRIVABLE.has(edge.class) && edge.layer >= 0);
  const used = new Set<string>();
  for (const edge of edges) {
    used.add(edge.from);
    used.add(edge.to);
  }
  cachedGraph = createRoadGraph({
    ...data,
    nodes: data.nodes.filter((node) => used.has(node.id)),
    edges,
  });
  return cachedGraph;
}

function planRouteData(from: Vec2, to: Vec2): { points: Vec2[]; edgeIds: string[] } {
  const route = planRoute(cityGraph(), from, to, { maxSnapDistanceM: 160 });
  expect(route.status, `route ${from.x},${from.z} -> ${to.x},${to.z}`).toBe("ok");
  return {
    points: route.points.map((point) => ({ x: point.x, z: point.z })),
    edgeIds: [...route.edgeIds],
  };
}

function plan(from: Vec2, to: Vec2): Vec2[] {
  return planRouteData(from, to).points;
}

function densify(a: Vec2, b: Vec2, stepM = 4): Vec2[] {
  const out: Vec2[] = [];
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const count = Math.max(1, Math.ceil(distance / stepM));
  for (let k = 0; k < count; k++) {
    out.push({ x: a.x + ((b.x - a.x) * k) / count, z: a.z + ((b.z - a.z) * k) / count });
  }
  return out;
}

function resample(points: readonly Vec2[], stepM = 4): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    if (distance < 1e-6) continue;
    const count = Math.max(1, Math.ceil(distance / stepM));
    for (let k = 0; k < count; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / count, z: a.z + ((b.z - a.z) * k) / count });
    }
  }
  const last = points.at(-1);
  if (last) out.push({ x: last.x, z: last.z });
  return out;
}

function wrapAngle(angle: number): number {
  let wrapped = angle;
  while (wrapped > Math.PI) wrapped -= Math.PI * 2;
  while (wrapped < -Math.PI) wrapped += Math.PI * 2;
  return wrapped;
}

function bendAt(points: readonly Vec2[], index: number): number {
  const prev = points[index - 1];
  const point = points[index];
  const next = points[index + 1];
  if (!prev || !point || !next) return 0;
  const ax = point.x - prev.x;
  const az = point.z - prev.z;
  const bx = next.x - point.x;
  const bz = next.z - point.z;
  if (Math.hypot(ax, az) < 0.3 || Math.hypot(bx, bz) < 0.3) return 0;
  return Math.abs(wrapAngle(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)));
}

function pointAlong(points: readonly Vec2[], distance: number): Vec2 {
  let travelled = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const current = points[i]!;
    const next = points[i + 1]!;
    const segment = Math.hypot(next.x - current.x, next.z - current.z);
    if (travelled + segment >= distance) return next;
    travelled += segment;
  }
  return points.at(-1) ?? { x: 0, z: 0 };
}

function initialAngle(car: QaCar, points: readonly Vec2[]): number {
  const withCar = [{ x: car.x, z: car.z }, ...points];
  const target = pointAlong(withCar, 10);
  const desired = Math.atan2(-(target.x - car.x), -(target.z - car.z));
  return wrapAngle(desired - car.heading);
}

function earlyReversal(car: QaCar, points: readonly Vec2[]): boolean {
  const withCar = [{ x: car.x, z: car.z }, ...points];
  let cornerDistance = 0;
  for (let i = 1; i < withCar.length - 1; i++) {
    const prev = withCar[i - 1]!;
    const current = withCar[i]!;
    cornerDistance += Math.hypot(current.x - prev.x, current.z - prev.z);
    if (cornerDistance > 35) break;
    if (bendAt(withCar, i) > 2.2) return true;
  }
  return false;
}

function forwardProjection(car: QaCar, point: Vec2): number {
  const fx = -Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  return (point.x - car.x) * fx + (point.z - car.z) * fz;
}

function trimLeadingBacktrack(car: QaCar, points: readonly Vec2[]): Vec2[] {
  let index = 0;
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    const distance = Math.hypot(point.x - car.x, point.z - car.z);
    if (distance > 1.5 && forwardProjection(car, point) > 0) {
      index = i;
      break;
    }
    index = i + 1;
  }
  if (index > 0 && index < points.length && forwardProjection(car, points[index]!) > 0) {
    const first = points[index]!;
    if (Math.hypot(first.x - car.x, first.z - car.z) < 60) return [...points.slice(index)];
  }
  return [...points];
}

function isDeadEndSpur(car: QaCar, path: readonly Vec2[]): boolean {
  if (path.length < 4) return false;
  const end = path.at(-1)!;
  if (Math.hypot(end.x - car.x, end.z - car.z) > 35) return false;
  let travelled = 0;
  for (let j = path.length - 2; j >= 1; j--) {
    const current = path[j]!;
    const next = path[j + 1]!;
    travelled += Math.hypot(next.x - current.x, next.z - current.z);
    if (travelled > 50) break;
    if (bendAt(path, j) > 1.2) return true;
  }
  return false;
}

function backOutPath(car: QaCar, path: readonly Vec2[]): Vec2[] {
  let nearest = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < path.length; i++) {
    const point = path[i]!;
    const distance = Math.hypot(point.x - car.x, point.z - car.z);
    if (distance < best) {
      best = distance;
      nearest = i;
    }
  }
  const out: Vec2[] = [{ x: car.x, z: car.z }];
  let travelled = 0;
  for (let j = nearest; j >= 0; j--) {
    const point = path[j]!;
    const last = out.at(-1)!;
    const segment = Math.hypot(point.x - last.x, point.z - last.z);
    if (forwardProjection(car, point) < -0.5 && segment > 0.05)
      out.push({ x: point.x, z: point.z });
    travelled += segment;
    if (j > 0 && j < path.length - 1 && bendAt(path, j) > 0.85 && travelled > 3) break;
    if (travelled > 40) break;
  }
  return resample(out, 2);
}

function headingDotRoute(car: QaCar, points: readonly Vec2[]): number {
  let nearest = 0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    const distance = Math.hypot(point.x - car.x, point.z - car.z);
    if (distance < best) {
      best = distance;
      nearest = i;
    }
  }
  const target = points[Math.min(points.length - 1, nearest + 3)] ?? points.at(-1)!;
  const dx = target.x - car.x;
  const dz = target.z - car.z;
  const length = Math.hypot(dx, dz) || 1;
  const fx = -Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  return (fx * dx + fz * dz) / length;
}

function segmentDistance(point: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((point.x - a.x) * dx + (point.z - a.z) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + dx * t), point.z - (a.z + dz * t));
}

function laneOffsetPath(points: readonly Vec2[], edgeIds: readonly string[]): Vec2[] {
  const edges = edgeIds
    .map((id) => cityGraph().edges.get(id))
    .filter((edge): edge is NonNullable<typeof edge> => edge !== undefined);
  if (edges.length === 0) return [...points];
  const raw = points.map((point) => {
    let best = Number.POSITIVE_INFINITY;
    let offset = 0;
    for (const edge of edges) {
      let distance = Number.POSITIVE_INFINITY;
      for (let i = 0; i < edge.points.length - 1; i++) {
        const a = edge.points[i]!;
        const b = edge.points[i + 1]!;
        distance = Math.min(distance, segmentDistance(point, a, b));
      }
      if (distance < best) {
        best = distance;
        const wide =
          edge.class !== "residential" &&
          edge.class !== "service" &&
          edge.class !== "living_street";
        offset = wide && (edge.oneway === "both" || (edge.lanes ?? 1) > 1) ? 1.45 : 0;
      }
    }
    return offset;
  });
  const sharp = points.map((_, i) => i > 0 && i < points.length - 1 && bendAt(points, i) > 0.45);
  for (let i = 0; i < points.length; i++) {
    for (let j = Math.max(0, i - 4); j <= Math.min(points.length - 1, i + 4); j++) {
      if (sharp[j]) {
        raw[i] = 0;
        break;
      }
    }
  }
  const smooth = raw.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(points.length - 1, i + 2); j++) {
      sum += raw[j]!;
      count++;
    }
    return sum / count;
  });
  return points.map((point, i) => {
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(points.length - 1, i + 1)]!;
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const length = Math.hypot(tx, tz) || 1;
    tx /= length;
    tz /= length;
    return { x: point.x - tz * smooth[i]!, z: point.z + tx * smooth[i]! };
  });
}

async function dismissOnboarding(page: Page): Promise<void> {
  const overlay = page.locator(".onboarding");
  if ((await overlay.count()) === 0) return;
  const dismiss = overlay.locator("[data-action=dismiss]");
  if (await dismiss.isVisible().catch(() => false)) {
    await dismiss.click();
    await expect(overlay).toBeHidden();
  }
}

async function hideRenderer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA: MissionQa }).__lisboaQA as unknown as {
      renderer: { render: (...args: unknown[]) => unknown };
    };
    qa.renderer.render = () => {};
  });
}

async function readCar(page: Page): Promise<QaCar> {
  return page.evaluate(() => {
    const { car } = (window as unknown as { __lisboaQA: MissionQa }).__lisboaQA;
    return { x: car.x, z: car.z, heading: car.heading, speed: car.speed };
  });
}

async function readSnapshot(page: Page): Promise<QaSnapshot> {
  return page.evaluate(() => {
    const snapshot = (window as unknown as { __lisboaQA: MissionQa }).__lisboaQA.missions.snapshot;
    return {
      status: snapshot.mission.status,
      objectiveIndex: snapshot.objectiveIndex,
      objectiveId: snapshot.objective?.id ?? null,
      remaining: snapshot.objectiveRemainingSeconds,
      money: snapshot.moneyEur,
      wantedLevel: snapshot.wanted.level,
      evading: snapshot.wanted.evading,
      completed: [...snapshot.completedMissionIds],
    };
  });
}

async function beaconVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const qa = (window as unknown as { __lisboaQA?: MissionQa }).__lisboaQA;
    return qa?.scene.getObjectByName("Mission beacon")?.visible ?? false;
  });
}

async function setAutopilot(
  page: Page,
  path: readonly Vec2[] | null,
  speed = 15,
  reverse = false,
): Promise<void> {
  await page.evaluate(
    (input) => {
      (window as unknown as { __lisboaQA: MissionQa }).__lisboaQA.autopilot(
        input.path,
        input.speed,
        input.offset,
        input.reverse,
      );
    },
    { path, speed, offset: 0, reverse },
  );
}

async function blurActive(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

async function stopCar(page: Page): Promise<void> {
  await setAutopilot(page, null);
  await blurActive(page);
  const speed = (await readCar(page)).speed;
  if (Math.abs(speed) > 0.6) {
    const key = speed > 0 ? "KeyS" : "KeyW";
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(
        () => Math.abs((window as unknown as { __lisboaQA: MissionQa }).__lisboaQA.car.speed) < 0.5,
        undefined,
        { timeout: 12_000, polling: 40 },
      );
    } finally {
      await page.keyboard.up(key);
    }
  }
}

async function waitCarNear(page: Page, target: Vec2, within: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const car = await readCar(page);
    if (Math.hypot(car.x - target.x, car.z - target.z) < within) return;
    await page.waitForTimeout(120);
  }
  const car = await readCar(page);
  throw new Error(
    `car stopped at ${car.x.toFixed(1)},${car.z.toFixed(1)} short of ${target.x.toFixed(1)},${target.z.toFixed(1)}`,
  );
}

async function openMissionPanel(page: Page): Promise<void> {
  const details = page.locator("#mission-panel");
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await page.locator("#mission-panel summary").click();
  }
}

async function closeMissionPanel(page: Page): Promise<void> {
  const details = page.locator("#mission-panel");
  if (await details.evaluate((element) => (element as HTMLDetailsElement).open)) {
    await page.locator("#mission-panel summary").click();
  }
}

async function startMission(page: Page, missionId: string): Promise<void> {
  await openMissionPanel(page);
  await page.locator("#mission-list").selectOption(missionId);
  await page.locator("#mission-start").click();
  await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-id", missionId);
  await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "active");
}

test.describe("missions", () => {
  test.use({ viewport: { width: 960, height: 540 } });

  test("all five briefs start with HUD guidance and a beacon", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(150_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=arch&gfx=fast");
    await dismissOnboarding(page);
    await hideRenderer(page);

    const briefs = [
      ["taxi-cais-chiado", "Pick up the passenger at Cais do Sodré", "pickup-cais-sodre"],
      ["delivery-alfragide-baixa", "Collect the parcel in Alfragide", "collect-alfragide"],
      ["race-monsanto-loop", "Start at the Monsanto viewpoint", "race-start-monsanto"],
      ["chase-ponte-25-abril", "Escape the bridgehead", "escape-ponte"],
      ["photo-tour-belem", "Photograph Belém Tower", "photo-torre-belem"],
    ] as const;

    for (const [id, label, firstObjective] of briefs) {
      await startMission(page, id);
      await expect(page.locator("#objective")).toBeVisible();
      await expect(page.locator("#objective")).toContainText(label);
      expect(await beaconVisible(page), id).toBe(true);
      const snapshot = await readSnapshot(page);
      expect(snapshot.objectiveId, id).toBe(firstObjective);

      await openMissionPanel(page);
      await page.locator("#mission-abandon").click();
      await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "failed");
    }
    await closeMissionPanel(page);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("drives the Cais do Sodré taxi fare live, restores a save and shows the result card", async ({
    page,
  }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(390_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=arch&gfx=fast");
    await dismissOnboarding(page);
    await hideRenderer(page);
    await enterVehicle(page);
    await startMission(page, "taxi-cais-chiado");
    await expect(page.locator("#objective")).toContainText(
      "Pick up the passenger at Cais do Sodré",
    );
    expect(await beaconVisible(page)).toBe(true);

    const car = await readCar(page);
    const pickupPlan = planRouteData(TAXI_ACCESS, TAXI_PICKUP);
    const lead = densify({ x: car.x, z: car.z }, TAXI_ACCESS);
    const firstCenterPath = resample([...lead.slice(0, -1), ...pickupPlan.points], 4);
    const firstPath = laneOffsetPath(firstCenterPath, pickupPlan.edgeIds);
    await setAutopilot(page, firstPath, 16);
    await expect
      .poll(async () => (await readSnapshot(page)).objectiveIndex, {
        timeout: 170_000,
        intervals: [250],
      })
      .toBe(1);
    await stopCar(page);
    await expect(page.locator("#objective")).toContainText("Drop the passenger off in Chiado");

    const beforeSave = await readSnapshot(page);
    expect(beforeSave.remaining).not.toBeNull();
    await openMissionPanel(page);
    await page.locator("#mission-save").click();
    const raw = await page.evaluate(() => localStorage.getItem("lisboa-gameplay-v1"));
    expect(raw).not.toBeNull();
    const saved = JSON.parse(raw ?? "null") as {
      mission?: { status?: string; missionId?: string; objectiveIndex?: number };
      objectiveRemainingSeconds?: number | null;
    } | null;
    expect(saved?.mission).toEqual({
      status: "active",
      missionId: "taxi-cais-chiado",
      objectiveIndex: 1,
    });
    expect(saved?.objectiveRemainingSeconds).toBeGreaterThan(0);

    await page.locator("#mission-abandon").click();
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "failed");
    await page.locator("#mission-load").click();
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "active");
    await expect(page.locator("#objective")).toContainText("Drop the passenger off in Chiado");
    await expect(page.locator("#mission-status")).toContainText("Mission loaded");
    const restored = await readSnapshot(page);
    expect(restored.objectiveIndex).toBe(1);
    expect(restored.remaining).toBeGreaterThan(0);
    expect(restored.remaining!).toBeLessThanOrEqual((saved?.objectiveRemainingSeconds ?? 0) + 0.5);
    await closeMissionPanel(page);
    await blurActive(page);

    let stopped = await readCar(page);
    let dropoffPlan = planRouteData(stopped, TAXI_DROPOFF);
    let dropoffRoute = dropoffPlan.points;
    for (let attempt = 0; attempt < 4; attempt++) {
      dropoffRoute = trimLeadingBacktrack(stopped, dropoffRoute);
      const angle = initialAngle(stopped, dropoffRoute);
      const deadEnd = isDeadEndSpur(stopped, firstCenterPath);
      if (earlyReversal(stopped, dropoffRoute) || (Math.abs(angle) > 1.92 && deadEnd)) {
        const back = backOutPath(stopped, firstCenterPath);
        await setAutopilot(page, back, 5, true);
        await waitCarNear(page, back.at(-1)!, 4, 25_000);
        await stopCar(page);
        stopped = await readCar(page);
        dropoffPlan = planRouteData(stopped, TAXI_DROPOFF);
        dropoffRoute = dropoffPlan.points;
        continue;
      }
      if (Math.abs(angle) > 1.92) {
        const uPath = resample([{ x: stopped.x, z: stopped.z }, ...dropoffRoute], 4);
        await setAutopilot(page, uPath, 8);
        const deadline = Date.now() + 14_000;
        while (Date.now() < deadline) {
          stopped = await readCar(page);
          if (headingDotRoute(stopped, uPath) > 0.78) break;
          await page.waitForTimeout(100);
        }
        await stopCar(page);
        stopped = await readCar(page);
        dropoffPlan = planRouteData(stopped, TAXI_DROPOFF);
        dropoffRoute = dropoffPlan.points;
        continue;
      }
      break;
    }
    const secondPath = laneOffsetPath(resample(dropoffRoute, 4), dropoffPlan.edgeIds);
    await setAutopilot(page, secondPath, 16);
    await expect
      .poll(async () => (await readSnapshot(page)).status, {
        timeout: 160_000,
        intervals: [250],
      })
      .toBe("completed");
    await setAutopilot(page, null);
    await expect(page.locator("#mission-panel")).toHaveAttribute("data-mission-state", "completed");
    await expect(page.locator("#objective")).toContainText("Mission complete · €14");
    const final = await readSnapshot(page);
    expect(final.money).toBe(14);
    expect(final.completed).toContain("taxi-cais-chiado");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("bridge chase begins with wanted heat, stars and police units", async ({ page }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=arch&gfx=fast");
    await dismissOnboarding(page);
    await hideRenderer(page);
    await enterVehicle(page);
    await startMission(page, "chase-ponte-25-abril");
    await expect(page.locator("#objective")).toContainText("Escape the bridgehead");
    expect(await beaconVisible(page)).toBe(true);

    const wanted = page.locator("#wanted");
    await expect(wanted).toBeVisible();
    await expect(wanted).toContainText("★");
    await expect
      .poll(async () => Number(await page.locator("#game").getAttribute("data-wanted")), {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => Number(await page.locator("#game").getAttribute("data-police")), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);
    const start = await readSnapshot(page);
    expect(start.wantedLevel).toBeGreaterThanOrEqual(2);
    expect(start.evading).toBe(false);

    const car = await readCar(page);
    const bridgeRoute = plan(TAXI_ACCESS, CHASE_BRIDGEHEAD);
    const lead = densify({ x: car.x, z: car.z }, TAXI_ACCESS);
    const path = resample([...lead.slice(0, -1), ...bridgeRoute], 4);
    await setAutopilot(page, path, 15);
    await expect
      .poll(
        async () => {
          const now = await readCar(page);
          return Math.hypot(now.x - car.x, now.z - car.z);
        },
        { timeout: 25_000, intervals: [200] },
      )
      .toBeGreaterThan(15);
    const mid = await readSnapshot(page);
    expect(mid.wantedLevel).toBeGreaterThanOrEqual(1);
    expect(mid.status).toBe("active");
    await expect(wanted).toBeVisible();
    await setAutopilot(page, null);
    await blurActive(page);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
