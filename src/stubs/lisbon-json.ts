/**
 * Fetches a generated JSON asset, preferring its gzipped sibling. The world
 * build writes `.json.gz` next to the plain file; hosts that do not compress
 * static responses still transfer the smaller file.
 */
export async function fetchJsonAsset<T>(url: URL, signal?: AbortSignal): Promise<T | undefined> {
  const compressed = await fetch(new URL(`${url.href}.gz`), { signal }).catch(() => undefined);
  if (compressed?.ok) {
    const type = compressed.headers.get("content-type") ?? "";
    if (!type.includes("text/html")) {
      try {
        return await readJson<T>(compressed);
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
  }
  const response = await fetch(url, { signal }).catch(() => undefined);
  if (!response?.ok || !response.headers.get("content-type")?.includes("application/json")) {
    return undefined;
  }
  return (await response.json()) as T;
}

/** Fetches a gzipped binary asset, returning its decompressed bytes. */
export async function fetchGzipAsset(
  url: URL,
  signal?: AbortSignal,
): Promise<Uint8Array | undefined> {
  const response = await fetch(new URL(`${url.href}.gz`), { signal }).catch(() => undefined);
  if (!response?.ok) return undefined;
  if (response.headers.get("content-type")?.includes("text/html")) return undefined;
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    if (typeof DecompressionStream === "undefined") return undefined;
    const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return (await response.json()) as T;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") throw new Error("gzip is unavailable");
    const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(stream).text()) as T;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
