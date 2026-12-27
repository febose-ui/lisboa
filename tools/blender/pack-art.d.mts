import type { Plugin } from "vite";
import type { ArtFile } from "../../src/art/mesh";

export function packArt(file: ArtFile): ArtFile;
export function packedArt(): Plugin;
