import { existsSync, readFileSync } from "node:fs";
import { Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import type { ChunkId, GeoLine, Vec3, WorldChunk } from "../../contracts";
import { chunkIdAt } from "../../contracts";
import { createBica } from "../../stubs/lisbon-bica";
import { openGround } from "../../stubs/lisbon-people-paths";
import { decodeWorldChunk } from "../../world/streaming/binary";
import { createLisbonTransit } from "./index";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));
vi.stubGlobal("window", { addEventListener: () => {} });

const pack = "public/lisbon";
const available = existsSync(`${pack}/manifest.json`);
const loaded = new Map<ChunkId, WorldChunk>();
function chunkAt(p: { x: number; z: number }) {
  const id = chunkIdAt(p);
  if (!loaded.has(id)) {
    const path = `${pack}/chunks/${id.replace(",", "_")}.l0.bin`;
    if (existsSync(path)) loaded.set(id, decodeWorldChunk(readFileSync(path)));
  }
  return loaded.get(id);
}
const terrain = { getHeightAt: () => 0, raycastGround: () => undefined };
const clear = openGround(loaded);
/** Metres of open ground around a passenger, up to a shoulder's width. */
function standing(p: Vec3) {
  for (const reach of [0, 0.35])
    for (let i = 0; i < 8; i++) {
      const at = {
        x: p.x + Math.cos((i * Math.PI) / 4) * reach,
        z: p.z + Math.sin((i * Math.PI) / 4) * reach,
      };
      chunkAt(at);
      if (!clear(at)) return false;
    }
  return true;
}

describe.skipIf(!available)("every stop in the mapped city", () => {
  it("boards and sets passengers down outside every wall, at each stop of each line", () => {
    const transit = createLisbonTransit(new Scene(), terrain);
    const walled: string[] = [];
    let stops = 0;
    for (const { key, service, landing } of transit.lines) {
      for (const [index, station] of service.stations.entries()) {
        if (landing && !landing.has(station.id)) continue;
        const reached = transit.advanceToStop(key, station.id)!;
        const { position } = reached;
        const from = reached.landing ?? position;
        const ride = transit.boardable(from)?.board();
        expect(ride, `${key} ${station.id}`).toBeDefined();
        const exit = ride!.alight((p) => {
          chunkAt(p);
          return clear(p);
        });
        expect(exit, `${key} ${station.id}`).toBeDefined();
        stops += 1;
        if (!standing(exit!.position)) walled.push(`${key} ${index} ${station.name}`);
        const { x, z } = exit!.position;
        if (!landing) expect(Math.hypot(x - position.x, z - position.z)).toBeLessThan(6);
      }
    }
    expect(stops).toBeGreaterThan(75);
    expect(walled).toEqual([]);
  });

  it("sets Bica passengers down on open pavement at both ends", () => {
    const line = JSON.parse(readFileSync(`${pack}/bica.json`, "utf8")) as GeoLine;
    const bica = createBica(new Scene(), { ...terrain, deckCount: () => 0 }, line, false);
    const calls = new Set<string>();
    for (let step = 0; step < 9000 && calls.size < 2; step++) {
      bica.step(1 / 20, { x: line.points[0]!.x, y: 0, z: line.points[0]!.z });
      const { doorOpen, currentStopId } = bica.state;
      if (!doorOpen || !currentStopId || calls.has(currentStopId) || !bica.board()) continue;
      expect(standing(bica.alight()!.position), currentStopId).toBe(true);
      calls.add(currentStopId);
    }
    expect(calls.size).toBe(2);
  });
});
