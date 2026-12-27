import type { ChunkLoader, WorldChunk } from "../../contracts";
import { createFetchChunkLoader } from "./loader";
import { resolveManifestAsset } from "./manifest";

export type ChunkDecodeRequest =
  { readonly id: number; readonly url: string } | { readonly cancel: number };
export type ChunkDecodeReply =
  | { readonly id: number; readonly chunk: WorldChunk }
  | { readonly id: number; readonly error: string };

interface PendingChunk {
  reply(message: ChunkDecodeReply): void;
  retry(): void;
  cancel(): void;
}

/** Fetch and decode the live binary tiles outside the render thread. */
export function createWorkerChunkLoader(manifestUrl: string) {
  const fetchChunk = createFetchChunkLoader(manifestUrl);
  const pending = new Map<number, PendingChunk>();
  let nextId = 0;
  let worker: Worker | undefined;
  try {
    worker = new Worker(new URL("./chunk-decode.worker.ts", import.meta.url), {
      type: "module",
      name: "Lisbon tiles",
    });
  } catch {
    // The same loader runs in pages without workers.
  }
  const stop = () => {
    worker?.terminate();
    worker = undefined;
  };
  const useFallback = () => {
    stop();
    for (const job of pending.values()) job.retry();
  };
  worker?.addEventListener("error", (event) => {
    event.preventDefault();
    useFallback();
  });
  worker?.addEventListener("messageerror", useFallback);
  worker?.addEventListener("message", ({ data }: MessageEvent<ChunkDecodeReply>) => {
    pending.get(data.id)?.reply(data);
  });

  const load: ChunkLoader = (entry, lod, signal) => {
    if (signal.aborted) return Promise.reject(new DOMException("Chunk load aborted", "AbortError"));
    const asset = resolveManifestAsset(entry, lod);
    if (!worker || asset?.format !== "binary") return fetchChunk(entry, lod, signal);
    const activeWorker = worker;
    const id = nextId++;
    return new Promise<WorldChunk>((resolve, reject) => {
      const clear = () => {
        signal.removeEventListener("abort", cancel);
        pending.delete(id);
      };
      const cancel = () => {
        clear();
        if (worker === activeWorker)
          worker.postMessage({ cancel: id } satisfies ChunkDecodeRequest);
        reject(new DOMException("Chunk load aborted", "AbortError"));
      };
      pending.set(id, {
        reply(data) {
          clear();
          if ("error" in data) reject(new Error(data.error));
          else resolve(data.chunk);
        },
        retry() {
          clear();
          fetchChunk(entry, lod, signal).then(resolve, reject);
        },
        cancel,
      });
      signal.addEventListener("abort", cancel, { once: true });
      try {
        activeWorker.postMessage({
          id,
          url: new URL(asset.url, manifestUrl).href,
        } satisfies ChunkDecodeRequest);
      } catch {
        useFallback();
      }
    });
  };
  return {
    load,
    get active() {
      return worker !== undefined;
    },
    dispose() {
      stop();
      for (const job of pending.values()) job.cancel();
    },
  };
}
