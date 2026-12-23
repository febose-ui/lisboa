import type { ChunkLoader, ChunkManifest, WorldChunk } from "../../contracts";
import { decodeWorldChunk } from "./binary";
import { parseChunkManifest, resolveManifestAsset } from "./manifest";
import { softwareQuality } from "./quality";

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

function absoluteBase(url: string): string {
  try {
    return new URL(url).toString();
  } catch {
    const origin =
      typeof location !== "undefined" && location.origin ? location.origin : "http://localhost";
    return new URL(url.startsWith("/") ? url : `/${url}`, origin).toString();
  }
}

/**
 * Fetches and decodes LISBOA binary tiles. URLs in the manifest are resolved
 * relative to the manifest itself, so the manifest can be mounted anywhere.
 */
export function createFetchChunkLoader(
  manifestUrl: string,
  options: { readonly fetch?: FetchLike } = {},
): ChunkLoader {
  const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (!fetchImpl) throw new Error("No fetch implementation available for chunk loading");
  const base = absoluteBase(manifestUrl);

  return async (entry, lod, signal) => {
    const asset = resolveManifestAsset(entry, lod);
    if (!asset) throw new Error(`Chunk ${entry.id} has no asset for LOD ${lod}`);
    if (asset.format !== "binary") {
      throw new Error(`Chunk ${entry.id} uses unsupported asset format ${asset.format}`);
    }
    const url = new URL(asset.url, base).toString();
    const response = await fetchImpl(url, { signal });
    if (!response.ok) {
      throw new Error(
        `Chunk ${entry.id} request failed: ${response.status} ${response.statusText}`,
      );
    }
    const chunk = decodeWorldChunk(new Uint8Array(await response.arrayBuffer()));
    // Carried across the worker boundary so tile geometry can simplify too.
    if (softwareQuality()) (chunk as WorldChunk & { software?: boolean }).software = true;
    return chunk;
  };
}

export async function loadChunkManifest(
  url: string,
  options: { readonly fetch?: FetchLike } = {},
): Promise<ChunkManifest> {
  const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (!fetchImpl) throw new Error("No fetch implementation available for manifest loading");
  const response = await fetchImpl(absoluteBase(url));
  if (!response.ok) {
    throw new Error(`Manifest request failed: ${response.status} ${response.statusText}`);
  }
  return parseChunkManifest(await response.json());
}

/** In-memory loader for fixtures, demos and tests. */
export function createMemoryChunkLoader(assets: ReadonlyMap<string, Uint8Array>): ChunkLoader {
  return async (entry, lod, signal) => {
    if (signal.aborted) throw new DOMException("Chunk load aborted", "AbortError");
    const asset = resolveManifestAsset(entry, lod);
    if (!asset) throw new Error(`Chunk ${entry.id} has no asset for LOD ${lod}`);
    const bytes = assets.get(asset.url);
    if (!bytes) throw new Error(`Missing fixture asset ${asset.url}`);
    return decodeWorldChunk(bytes);
  };
}

export function chunkAssetBytes(
  manifest: ChunkManifest,
  assets: ReadonlyMap<string, Uint8Array>,
): number {
  let total = 0;
  const seen = new Set<string>();
  for (const entry of manifest.chunks) {
    for (const asset of entry.lods) {
      if (!asset || seen.has(asset.url)) continue;
      seen.add(asset.url);
      total += assets.get(asset.url)?.byteLength ?? 0;
    }
  }
  return total;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export type { WorldChunk };
