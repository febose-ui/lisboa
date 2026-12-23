import type { ChunkId, WorldChunk } from "../contracts";
import {
  buildTileGeometry,
  loadTileSettings,
  unpackTile,
  type PackedTile,
  type TileBuildSettings,
  type TileGeometry,
} from "./tile-build";
import type { TileRequest } from "./tile-worker";

/** The tile itself is excluded; diagonal tiles touch at a corner and count. */
export function tilesAround(
  loaded: ReadonlyMap<ChunkId, WorldChunk>,
  { id, bounds }: WorldChunk,
): WorldChunk[] {
  return [...loaded.values()].filter(
    (tile) =>
      tile.id !== id &&
      tile.bounds.minX <= bounds.maxX &&
      tile.bounds.maxX >= bounds.minX &&
      tile.bounds.minZ <= bounds.maxZ &&
      tile.bounds.maxZ >= bounds.minZ,
  );
}

function workerChunk(tile: WorldChunk): WorldChunk {
  return {
    ...tile,
    terrain: { ...tile.terrain, mesh: null },
    navData: { nodes: [], links: [] },
    water: [],
  };
}

/** Only the ground of a neighbour matters, so leave the rest on this thread. */
function groundOnly(tile: WorldChunk): WorldChunk {
  return { ...workerChunk(tile), roads: [], buildings: [], props: [], landuse: [] };
}

/**
 * Builds tile geometry in a worker, so an arriving tile does not hold up a
 * frame. Without workers, or if the worker dies, tiles are built here instead.
 */
export function createTileBuilder(
  real: boolean,
  manifestUrl: URL,
  startWorker = () =>
    new Worker(new URL("./tile-worker.ts", import.meta.url), { type: "module", name: "tiles" }),
) {
  type Job = { settle: (tile: TileGeometry) => void; retry: () => void };
  const jobs = new Map<number, Job>();
  let nextJob = 0;
  let local: Promise<TileBuildSettings> | undefined;

  const buildHere = async (chunk: WorldChunk, around: readonly WorldChunk[]) => {
    local ??= loadTileSettings(real, manifestUrl);
    return buildTileGeometry(chunk, around, await local);
  };

  let worker: Worker | undefined;
  function abandonWorker(reason: unknown) {
    if (!worker) return;
    console.warn("Building tiles on the main thread", reason);
    worker.terminate();
    worker = undefined;
    const waiting = [...jobs.values()];
    jobs.clear();
    for (const { retry } of waiting) retry();
  }
  try {
    worker = startWorker();
    worker.addEventListener("error", (event) => abandonWorker(event.message));
    worker.addEventListener("messageerror", () => abandonWorker("unreadable reply"));
    worker.addEventListener(
      "message",
      ({ data }: MessageEvent<{ job: number; tile?: PackedTile; error?: string }>) => {
        const job = jobs.get(data.job);
        if (!job) return;
        jobs.delete(data.job);
        if (data.tile) job.settle(unpackTile(data.tile));
        else job.retry();
      },
    );
    worker.postMessage({ real, manifestUrl: manifestUrl.href } satisfies TileRequest);
  } catch (error) {
    abandonWorker(error);
  }

  return {
    build(chunk: WorldChunk, loaded: ReadonlyMap<ChunkId, WorldChunk>): Promise<TileGeometry> {
      const around = tilesAround(loaded, chunk);
      if (!worker) return buildHere(chunk, around);
      const target = worker;
      return new Promise((resolve, reject) => {
        const job = nextJob++;
        jobs.set(job, {
          settle: resolve,
          retry: () => buildHere(chunk, around).then(resolve, reject),
        });
        target.postMessage({
          job,
          chunk: workerChunk(chunk),
          around: chunk.buildings.length ? around.map(groundOnly) : [],
        } satisfies TileRequest);
      });
    },
    dispose() {
      worker?.terminate();
      worker = undefined;
    },
  };
}
