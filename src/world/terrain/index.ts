/**
 * W03 terrain runtime.
 *
 * - `height-grid` validates serialized `HeightGrid` data, fills missing samples
 *   and provides piecewise-linear heights and smooth normals.
 * - `terrain-sampler` exposes the contract `TerrainSampler` over loaded tiles.
 * - `mesh` builds seam-aligned LOD geometry for a `WorldChunk`.
 * - `splat` classifies asphalt, calçada, grass, forest floor and dirt.
 * - `material` is the matching five-way splat shader.
 * - `fixtures` contains small real Skadi elevation fixtures for tests and demos.
 */
export * from "./height-grid";
export * from "./terrain-sampler";
export * from "./mesh";
export * from "./splat";
export * from "./material";
export * from "./fixtures";
export * from "./roadworks";
