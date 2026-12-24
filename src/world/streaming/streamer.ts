import {
  CHUNK_SIZE,
  chunkIdAt,
  type BoundsXZ,
  type ChunkId,
  type ChunkLoader,
  type ChunkManifest,
  type ChunkStreamer,
  type Vec2,
  type Vec3,
  type WorldChunk,
  type WorldLod,
} from "../../contracts";
import { heightNormal, sampleTile } from "./height";
import { isAbortError } from "./loader";
import { resolveManifestLod } from "./manifest";

type ManifestEntry = ChunkManifest["chunks"][number];

export interface ChunkStreamerOptions {
  readonly manifest: ChunkManifest;
  readonly loader: ChunkLoader;
  /** Optional frame slot for the mesh and collider listeners that run during attachment. */
  readonly beforeInstall?: (signal: AbortSignal) => Promise<void> | undefined;
  /** Tiles whose centre is inside this radius are requested. Default 480 m. */
  readonly viewDistance?: number;
  /** Loaded tiles are kept until their centre exceeds this radius. Default 700 m. */
  readonly unloadDistance?: number;
  /** Full-detail radius. Default 320 m. */
  readonly lod0Distance?: number;
  /** Medium-detail radius. Beyond it the streamer asks for LOD2 and falls back. Default 640 m. */
  readonly lod1Distance?: number;
  /** Keep a requested detail level within this many metres of its switching radius. */
  readonly lodHysteresis?: number;
  /** Maximum in-flight tile requests. Default 2. */
  readonly concurrency?: number;
}

export interface StreamerDiagnostics {
  readonly updates: number;
  readonly requests: number;
  readonly completed: number;
  readonly failed: number;
  readonly aborted: number;
  readonly inFlight: number;
  readonly peakInFlight: number;
  readonly queued: number;
  readonly loaded: number;
}

interface WantedChunk {
  readonly entry: ManifestEntry;
  readonly lod: WorldLod;
  readonly distance: number;
}

interface LoadJob {
  readonly id: ChunkId;
  readonly lod: WorldLod;
  readonly controller: AbortController;
  readonly promise: Promise<void>;
}

export interface StreamingChunkStreamer extends ChunkStreamer {
  readonly diagnostics: StreamerDiagnostics;
  setDistances(next: {
    viewDistance: number;
    unloadDistance: number;
    lod0Distance: number;
  }): Promise<void>;
  /** Resolves when the current queue has drained. */
  whenIdle(): Promise<void>;
  onRequest(listener: (entry: ManifestEntry, lod: WorldLod) => void): () => void;
  onError(listener: (error: unknown, entry: ManifestEntry) => void): () => void;
  /** Focus the streamer used for the latest `update`, exposed for the demo HUD. */
  readonly focus: Vec2 | undefined;
}

export function distanceToChunkCenter(focus: Vec2, bounds: BoundsXZ): number {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  return Math.hypot(focus.x - centerX, focus.z - centerZ);
}

/** Anticipate continuous travel by part of one tile. Teleports have no
 * meaningful approach vector and must start with the actual landing. */
export function predictedFocus(previous: Vec2 | undefined, current: Vec2): Vec2 {
  if (!previous) return current;
  const dx = current.x - previous.x,
    dz = current.z - previous.z;
  const moved = Math.hypot(dx, dz);
  if (moved < 1 || moved > CHUNK_SIZE / 2) return current;
  const gain = Math.min(1, (CHUNK_SIZE * 0.25) / moved);
  return { x: current.x + dx * gain, z: current.z + dz * gain };
}

function candidateChunkIds(x: number, z: number): ChunkId[] {
  const column = Math.floor(x / CHUNK_SIZE);
  const row = Math.floor(z / CHUNK_SIZE);
  const columns = new Set<number>([column]);
  const rows = new Set<number>([row]);
  const onMinX = Math.abs(x - column * CHUNK_SIZE) < 1e-6;
  const onMaxX = Math.abs(x - (column + 1) * CHUNK_SIZE) < 1e-6;
  const onMinZ = Math.abs(z - row * CHUNK_SIZE) < 1e-6;
  const onMaxZ = Math.abs(z - (row + 1) * CHUNK_SIZE) < 1e-6;
  if (onMinX) columns.add(column - 1);
  if (onMaxX) columns.add(column + 1);
  if (onMinZ) rows.add(row - 1);
  if (onMaxZ) rows.add(row + 1);
  const ids: ChunkId[] = [];
  for (const candidateColumn of columns) {
    for (const candidateRow of rows) {
      ids.push(`${candidateColumn},${candidateRow}`);
    }
  }
  return ids;
}

/**
 * Asynchronous, distance-prioritised chunk streamer.
 *
 * Startup cost stays low because only tiles inside `viewDistance` are requested,
 * requests are sorted by distance and at most `concurrency` are in flight.
 * Loaded tiles survive until `unloadDistance`, giving hysteresis at the edge.
 */
export function createChunkStreamer(options: ChunkStreamerOptions): StreamingChunkStreamer {
  const manifest = options.manifest;
  const loader = options.loader;
  let viewDistance = Math.max(0, options.viewDistance ?? 480);
  let unloadDistance = Math.max(viewDistance, options.unloadDistance ?? 700);
  let lod0Distance = Math.max(0, options.lod0Distance ?? 320);
  let lod1Distance = Math.max(lod0Distance, options.lod1Distance ?? 640);
  const lodHysteresis = Math.max(0, options.lodHysteresis ?? 0);
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 2));

  const entriesById = new Map<ChunkId, ManifestEntry>();
  for (const entry of manifest.chunks) {
    if (entriesById.has(entry.id)) throw new Error(`Duplicate manifest chunk ${entry.id}`);
    entriesById.set(entry.id, entry);
  }

  const loaded = new Map<ChunkId, WorldChunk>();
  const jobs = new Map<ChunkId, LoadJob>();
  const queue: ChunkId[] = [];
  const loadListeners = new Set<(chunk: WorldChunk) => void>();
  const unloadListeners = new Set<(chunk: WorldChunk) => void>();
  const requestListeners = new Set<(entry: ManifestEntry, lod: WorldLod) => void>();
  const errorListeners = new Set<(error: unknown, entry: ManifestEntry) => void>();

  let wanted = new Map<ChunkId, WantedChunk>();
  let focus: Vec2 | undefined;
  let disposed = false;
  let activeRequests = 0;
  let peakConcurrent = 0;
  let drainPromise: Promise<void> | undefined;
  const counters = { updates: 0, requests: 0, completed: 0, failed: 0, aborted: 0 };

  function emitLoad(chunk: WorldChunk) {
    for (const listener of [...loadListeners]) listener(chunk);
  }

  function emitUnload(chunk: WorldChunk) {
    for (const listener of [...unloadListeners]) listener(chunk);
  }

  function abortJob(id: ChunkId) {
    const job = jobs.get(id);
    if (!job) return;
    jobs.delete(id);
    job.controller.abort();
    counters.aborted += 1;
  }

  function unloadChunk(id: ChunkId) {
    const chunk = loaded.get(id);
    if (!chunk) return;
    loaded.delete(id);
    emitUnload(chunk);
  }

  function reconcile(nextFocus: Vec2) {
    const ahead = predictedFocus(focus, nextFocus);
    focus = nextFocus;
    const nextWanted = new Map<ChunkId, WantedChunk>();
    for (const entry of manifest.chunks) {
      const distance = distanceToChunkCenter(nextFocus, entry.bounds);
      if (distance > viewDistance) continue;
      const previous = wanted.get(entry.id)?.lod;
      const nearLimit =
        lod0Distance +
        (previous === 0 ? lodHysteresis : previous === undefined ? 0 : -lodHysteresis);
      const midLimit =
        lod1Distance +
        (previous === undefined ? 0 : previous <= 1 ? lodHysteresis : -lodHysteresis);
      const desired: WorldLod = distance <= nearLimit ? 0 : distance <= midLimit ? 1 : 2;
      nextWanted.set(entry.id, {
        entry,
        lod: resolveManifestLod(entry, desired),
        // Preserve the near ring and all LOD decisions. Only the order
        // of more distant requests can change with direction of travel.
        distance:
          distance <= CHUNK_SIZE
            ? distance
            : Math.max(CHUNK_SIZE, distanceToChunkCenter(ahead, entry.bounds)),
      });
    }
    wanted = nextWanted;

    for (const id of [...loaded.keys()]) {
      const entry = entriesById.get(id);
      if (!entry) {
        unloadChunk(id);
        continue;
      }
      if (distanceToChunkCenter(nextFocus, entry.bounds) > unloadDistance) unloadChunk(id);
    }

    for (const id of [...jobs.keys()]) {
      const entry = entriesById.get(id);
      const want = wanted.get(id);
      const retained =
        entry !== undefined && distanceToChunkCenter(nextFocus, entry.bounds) <= unloadDistance;
      const job = jobs.get(id);
      if (!retained || !want || !job || want.lod !== job.lod) abortJob(id);
    }

    // Rebuild pending priorities as the focus moves. In-flight work stays
    // owned by jobs, but stale queued requests must not block a new landing.
    queue.length = 0;
    const priorities = [...wanted.values()].sort((a, b) => a.distance - b.distance);
    for (const want of priorities) {
      if (loaded.get(want.entry.id)?.lod === want.lod) continue;
      if (jobs.has(want.entry.id)) continue;
      queue.push(want.entry.id);
    }
  }

  function startJob(id: ChunkId): Promise<void> | undefined {
    const want = wanted.get(id);
    if (!want) return undefined;
    if (loaded.get(id)?.lod === want.lod) return undefined;
    const existing = jobs.get(id);
    if (existing) return existing.lod === want.lod ? existing.promise : undefined;

    const controller = new AbortController();
    const entry = want.entry;
    const lod = want.lod;
    counters.requests += 1;
    activeRequests += 1;
    peakConcurrent = Math.max(peakConcurrent, activeRequests);
    for (const listener of [...requestListeners]) listener(entry, lod);

    const promise = (async () => {
      try {
        const chunk = await Promise.resolve().then(() => loader(entry, lod, controller.signal));
        if (disposed || controller.signal.aborted) return;
        const slot = options.beforeInstall?.(controller.signal);
        if (slot) await slot;
        if (disposed || controller.signal.aborted) return;
        const current = wanted.get(id);
        if (!current || current.lod !== lod) return;
        if (chunk.id !== id || chunk.lod !== lod) {
          throw new Error(
            `Loader returned chunk ${chunk.id} LOD ${chunk.lod} for ${id} LOD ${lod}`,
          );
        }
        const previous = loaded.get(id);
        loaded.set(id, chunk);
        if (previous) emitUnload(previous);
        counters.completed += 1;
        emitLoad(chunk);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          if (!controller.signal.aborted) counters.aborted += 1;
          return;
        }
        counters.failed += 1;
        for (const listener of [...errorListeners]) listener(error, entry);
      } finally {
        if (jobs.get(id)?.controller === controller) jobs.delete(id);
        activeRequests -= 1;
      }
    })();
    const job: LoadJob = { id, lod, controller, promise };
    jobs.set(id, job);
    return promise;
  }

  function drain(): Promise<void> {
    if (drainPromise) return drainPromise;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    drainPromise = pending;
    const run = async () => {
      try {
        while (!disposed) {
          const batch: Promise<void>[] = [];
          while (batch.length < concurrency && queue.length > 0) {
            const id = queue.shift();
            if (id === undefined) break;
            const promise = startJob(id);
            if (promise) batch.push(promise);
          }
          if (batch.length === 0) break;
          await Promise.all(batch);
        }
      } finally {
        // Reopen in the same turn as the last empty batch: a later microtask
        // would strand tiles that were queued in between.
        drainPromise = undefined;
        finish();
      }
    };
    void run();
    return pending;
  }

  function chunkAt(x: number, z: number): WorldChunk | undefined {
    for (const id of candidateChunkIds(x, z)) {
      const chunk = loaded.get(id);
      if (chunk) return chunk;
    }
    return undefined;
  }

  function terrainHeight(x: number, z: number): number | undefined {
    const chunk = chunkAt(x, z);
    if (!chunk) return undefined;
    const height = sampleTile(chunk.terrain.heightmap, x, z);
    return height === null ? undefined : height;
  }

  const streamer: StreamingChunkStreamer = {
    loaded,
    get focus() {
      return focus;
    },
    get diagnostics() {
      return {
        ...counters,
        inFlight: activeRequests,
        peakInFlight: peakConcurrent,
        queued: queue.length,
        loaded: loaded.size,
      };
    },
    async setDistances(next) {
      if (disposed) return;
      viewDistance = Math.max(0, next.viewDistance);
      unloadDistance = Math.max(viewDistance, next.unloadDistance);
      lod0Distance = Math.max(0, next.lod0Distance);
      lod1Distance = Math.max(lod0Distance, options.lod1Distance ?? 640);
      if (focus) await streamer.update(focus);
    },
    async update(nextFocus) {
      if (disposed) return;
      counters.updates += 1;
      reconcile(nextFocus);
      await drain();
    },
    whenIdle() {
      return drain();
    },
    getHeightAt: terrainHeight,
    raycastGround(origin, direction, maxDistance) {
      const length = Math.hypot(direction.x, direction.y, direction.z);
      if (
        length === 0 ||
        !Number.isFinite(length) ||
        !Number.isFinite(maxDistance) ||
        maxDistance <= 0
      )
        return undefined;
      const unit = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
      const at = (distance: number) => ({
        x: origin.x + unit.x * distance,
        y: origin.y + unit.y * distance,
        z: origin.z + unit.z * distance,
      });
      const heightAtOrigin = terrainHeight(origin.x, origin.z);
      const originChunk = chunkAt(origin.x, origin.z);
      if (originChunk && heightAtOrigin !== undefined && origin.y <= heightAtOrigin) {
        return {
          position: { x: origin.x, y: heightAtOrigin, z: origin.z },
          normal: heightNormal(originChunk.terrain.heightmap, origin.x, origin.z),
          distance: 0,
          chunkId: originChunk.id,
        };
      }

      let previousDistance = 0;
      let previousDifference = heightAtOrigin === undefined ? undefined : origin.y - heightAtOrigin;
      for (
        let distance = Math.min(1, maxDistance);
        previousDistance < maxDistance;
        distance = Math.min(distance + 1, maxDistance)
      ) {
        const point = at(distance);
        const height = terrainHeight(point.x, point.z);
        if (height === undefined) {
          previousDifference = undefined;
          previousDistance = distance;
          continue;
        }
        const difference = point.y - height;
        if (previousDifference !== undefined && previousDifference > 0 && difference <= 0) {
          let low = previousDistance;
          let high = distance;
          for (let iteration = 0; iteration < 20; iteration += 1) {
            const middle = (low + high) / 2;
            const probe = at(middle);
            const probeHeight = terrainHeight(probe.x, probe.z);
            if (probeHeight === undefined) break;
            if (probe.y > probeHeight) low = middle;
            else high = middle;
          }
          const hitPoint = at(high);
          const hitHeight = terrainHeight(hitPoint.x, hitPoint.z) ?? hitPoint.y;
          const chunk = chunkAt(hitPoint.x, hitPoint.z);
          return {
            position: { x: hitPoint.x, y: hitHeight, z: hitPoint.z },
            normal: chunk
              ? (heightNormal(chunk.terrain.heightmap, hitPoint.x, hitPoint.z) as Vec3)
              : { x: 0, y: 1, z: 0 },
            distance: high,
            chunkId: chunk?.id ?? chunkIdAt(hitPoint),
          };
        }
        previousDistance = distance;
        previousDifference = difference;
      }
      return undefined;
    },
    onLoad(listener) {
      loadListeners.add(listener);
      return () => loadListeners.delete(listener);
    },
    onUnload(listener) {
      unloadListeners.add(listener);
      return () => unloadListeners.delete(listener);
    },
    onRequest(listener) {
      requestListeners.add(listener);
      return () => requestListeners.delete(listener);
    },
    onError(listener) {
      errorListeners.add(listener);
      return () => errorListeners.delete(listener);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of [...jobs.keys()]) abortJob(id);
      queue.length = 0;
      for (const chunk of [...loaded.values()]) emitUnload(chunk);
      loaded.clear();
      wanted.clear();
      loadListeners.clear();
      unloadListeners.clear();
      requestListeners.clear();
      errorListeners.clear();
    },
  };

  return streamer;
}
