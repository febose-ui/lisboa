import { existsSync, readFileSync } from "node:fs";
import { Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import type { ChunkId, ChunkStreamer, GameClock, WorldChunk } from "../contracts";
import { createLisbonTransit, streetBodies } from "../transit/lisbon";
import { decodeWorldChunk } from "../world/streaming/binary";
import { createLisbonCrowd } from "./lisbon-people";

vi.mock("./lisbon-plaza", () => ({ loadPracaPaving: async () => undefined }));
vi.mock("../assets/city-models", () => ({ loadCityModel: async () => undefined }));
vi.mock("./lisbon-buskers", () => ({
  createBuskers: () => ({ update() {}, obstacles: () => [], nearest: () => undefined, spots: [] }),
}));
vi.mock("./lisbon-belem-life", () => ({
  createBelemLife: () => ({ update() {}, agents: () => [], obstacles: [] }),
}));

const chunks = "public/lisbon/chunks";
const terrain = { getHeightAt: () => 0, raycastGround: () => undefined };

/** Streets the 28E shares with the crowd, on the real tiles. */
describe.skipIf(!existsSync(chunks))("the crowd and the trams in the mapped city", () => {
  it.each([
    ["Rua da Conceição", -330, -190],
    ["Alfama", 330, -430],
    ["Graça", 620, -1150],
  ])("keeps people walking, apart and out of trams and walls: %s", { timeout: 60_000 }, (...at) => {
    vi.stubGlobal("location", { href: "http://localhost/" });
    const [, x, z] = at;
    const focus = { x, y: 0, z };
    const loaded = new Map<ChunkId, WorldChunk>();
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const [column, row] = [Math.floor(x / 250) + i, Math.floor(z / 250) + j];
        const path = `${chunks}/${column}_${row}.l0.bin`;
        if (existsSync(path)) loaded.set(`${column},${row}`, decodeWorldChunk(readFileSync(path)));
      }
    const streamer = { loaded, onUnload: () => () => {} } as unknown as ChunkStreamer;
    const clock = {
      state: { timeOfDay: 15, elapsedSeconds: 0, weather: { precipitation: 0, fog: 0 } },
    } as unknown as GameClock;
    const crowd = createLisbonCrowd(new Scene(), streamer, terrain, clock);
    const transit = createLisbonTransit(new Scene(), terrain);
    let samples = 0;
    let idle = 0;
    let walled = 0;
    let aboard = 0;
    let touching = 0;
    let served = 0;
    for (let step = 0; step < 20 * 200; step++) {
      transit.update(0.05, focus, [], 0, streetBodies(undefined, [], [], crowd.people()).soft);
      const rail = [...transit.streetVehicles(false), ...transit.funicularVehicles(false)];
      crowd.update(
        0.05,
        focus,
        [],
        undefined,
        transit.streetVehicles(false),
        transit.tramPlatforms,
        rail.map((car) => ({
          ...car,
          onRails: true,
          speed: Math.hypot(car.velocity.x, car.velocity.z),
        })),
      );
      if (step % 10) continue;
      const people = [...crowd.agents()]
        .map(({ state }) => state)
        .filter(({ activity }) => activity !== "ride");
      const near = rail.filter(({ position: p }) => Math.hypot(p.x - x, p.z - z) < 300);
      served += near.length;
      for (const [i, { position: p, activity }] of people.entries()) {
        samples++;
        if (activity === "idle") idle++;
        if (!crowd.clear(p)) walled++;
        for (const { heading, position, halfLength, halfWidth } of near) {
          const dx = p.x - position.x;
          const dz = p.z - position.z;
          const along = Math.abs(dx * Math.sin(heading) + dz * Math.cos(heading));
          const across = Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading));
          if (along < halfLength && across < halfWidth) aboard++;
        }
        for (const { position: q } of people.slice(0, i))
          if (Math.hypot(p.x - q.x, p.z - q.z) < 0.35) touching++;
      }
    }
    expect(served).toBeGreaterThan(100);
    expect(samples).toBeGreaterThan(20_000);
    expect(aboard).toBe(0);
    expect(walled / samples).toBeLessThan(0.001);
    expect(touching / samples).toBeLessThan(0.0005);
    expect(idle / samples).toBeLessThan(0.25);
    transit.dispose();
  });
});
