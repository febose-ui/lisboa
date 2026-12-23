import { decodeWorldChunk } from "./binary";
import type { ChunkDecodeReply, ChunkDecodeRequest } from "./worker-loader";

const pending = new Map<number, AbortController>();

self.addEventListener("message", (event: MessageEvent<ChunkDecodeRequest>) => {
  const request = event.data;
  if ("cancel" in request) {
    pending.get(request.cancel)?.abort();
    return;
  }
  const { id, url } = request;
  const controller = new AbortController();
  pending.set(id, controller);
  void (async () => {
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok)
        throw new Error(`Chunk request failed: ${response.status} ${response.statusText}`);
      const bytes = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      const reply: ChunkDecodeReply = { id, chunk: decodeWorldChunk(new Uint8Array(bytes)) };
      self.postMessage(reply);
    } catch (error) {
      if (controller.signal.aborted) return;
      const reply: ChunkDecodeReply = {
        id,
        error: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(reply);
    } finally {
      pending.delete(id);
    }
  })();
});
