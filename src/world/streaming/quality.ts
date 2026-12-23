/**
 * Software rasterizers (SwiftShader, llvmpipe) get lighter geometry and fewer
 * decorative pieces. Hardware GPUs keep the full scene.
 */
let software = false;

export function setSoftwareQuality(value: boolean): void {
  software = value;
}

export function softwareQuality(): boolean {
  return software;
}

/** True when a chunk was decoded while software quality was on. */
export function chunkSoftware(chunk: object): boolean {
  return (chunk as { readonly software?: boolean }).software === true || software;
}
