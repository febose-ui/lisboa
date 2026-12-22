import { parseRoadGraphData } from "../world/roads/graph";
import { packRoadGraph, packedBuffers, type PackedRoadGraph } from "./graph-pack";

export type GraphReply =
  | { readonly packed: PackedRoadGraph; readonly error?: undefined }
  | { readonly error: string; readonly packed?: undefined };

/** Fetches the compressed graph, or the plain one where that is missing. */
export async function fetchRoadGraph(url: string): Promise<PackedRoadGraph> {
  let text: string | undefined;
  if (typeof DecompressionStream !== "undefined") {
    const response = await fetch(`${url}.gz`);
    if (
      response.ok &&
      response.body &&
      !response.headers.get("content-type")?.includes("text/html")
    ) {
      // Some static servers, including Vite, label the asset as gzip so the
      // browser has already decoded it. Other hosts serve it as opaque bytes.
      text = response.headers.get("content-encoding")
        ? await response.text()
        : await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text();
    }
  }
  if (text === undefined) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Road map missing");
    text = await response.text();
  }
  return packRoadGraph(parseRoadGraphData(text));
}

// Runs in the worker only; the same module serves browsers without workers.
if (typeof window === "undefined" && typeof self !== "undefined" && "postMessage" in self) {
  const scope = self as unknown as {
    onmessage: ((event: MessageEvent<string>) => void) | null;
    postMessage(reply: GraphReply, transfer?: Transferable[]): void;
  };
  scope.onmessage = ({ data: url }) => {
    fetchRoadGraph(url).then(
      (packed) => scope.postMessage({ packed }, packedBuffers(packed)),
      (error: unknown) => scope.postMessage({ error: String(error) }),
    );
  };
}
