import type { WorldChunk } from "../contracts";
import {
  buildTileGeometry,
  loadTileSettings,
  packTile,
  tileBuffers,
  type TileBuildSettings,
} from "./tile-build";

export type TileRequest =
  | { readonly real: boolean; readonly manifestUrl: string }
  | {
      readonly job: number;
      readonly chunk: WorldChunk;
      readonly around: readonly WorldChunk[];
    };

let settings: Promise<TileBuildSettings> | undefined;

async function answer(request: TileRequest) {
  if ("manifestUrl" in request) {
    const { real, manifestUrl } = request;
    settings = loadTileSettings(real, new URL(manifestUrl));
    return;
  }
  const { job, chunk, around } = request;
  try {
    if (!settings) throw new Error("The tile worker has no settings yet");
    const tile = packTile(buildTileGeometry(chunk, around, await settings));
    self.postMessage({ job, tile }, { transfer: tileBuffers(tile) });
  } catch (error) {
    self.postMessage({ job, error: String(error) });
  }
}

self.addEventListener("message", (event: MessageEvent<TileRequest>) => void answer(event.data));
