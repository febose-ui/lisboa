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
    for (const { key, service, landing, vehicles } of transit.lines) {
      const { car } = vehicles[0]!;
      const first = service.stations[0]!;
      const start = transit.advanceToStop(key, first.id)!;
      expect(transit.boardable(start.landing ?? start.position)?.board(), key).toBeDefined();
      for (const station of [...service.stations.slice(1), first]) {
        const call = `${key} ${station.name} at ${station.distance}`;
        for (let step = 0; step < 6000 && car.station !== station; step++) service.step(0.1);
        expect(car.station, call).toBe(station);
        const reached = transit.placeRiddenStop()!;
        const ride = transit.ride()!;
        if (landing && !landing.has(station.id)) {
          expect(ride.alight(), call).toBeUndefined();
          continue;
        }
        const exit = ride.alight((p) => {
          chunkAt(p);
          return clear(p);
        });
        expect(exit, call).toBeDefined();
        stops += 1;
        if (!standing(exit!.position)) walled.push(call);
        const { x, z } = exit!.position;
        if (!landing) expect(Math.hypot(x - car.x, z - car.z), call).toBeLessThan(6);
        if (station !== first)
          expect(transit.boardable(reached.landing ?? exit!.position)?.board(), call).toBeDefined();
      }
    }
    expect(stops).toBe(77);
    expect(walled).toEqual([]);
    transit.dispose();
  });

  it("sets Bica passengers down on open pavement at both ends", () => {
    const line = JSON.parse(readFileSync(`${pack}/bica.json`, "utf8")) as GeoLine;
    const bica = createBica(new Scene(), { ...terrain, deckCount: () => 0 }, line, false);
    for (const destination of ["bica-portal", "calhariz"]) {
      expect(bica.board()).toBe(true);
      for (let step = 0; step < 4500; step++) {
        bica.step(1 / 20, bica.state.position);
        if (bica.state.doorOpen && bica.state.currentStopId === destination) break;
      }
      expect(bica.state.currentStopId).toBe(destination);
      expect(standing(bica.alight()!.position), destination).toBe(true);
    }
  });
});
