/**
 * W07 water, sky and weather runtime.
 *
 * - `solar` computes the Lisbon-latitude sun from local civil time.
 * - `sky` renders the atmospheric dome, sun disc, stars and clouds.
 * - `water` builds welded Tagus geometry from `WorldChunk.water`.
 * - `water-material` is the ripple/depth/reflection shader.
 * - `shore-field` measures distance to land across tile seams.
 * - `weather` resolves `ClockState.weather`, rain and river mist.
 * - `environment` owns the scene wiring and updates from an injected clock.
 * - `fixtures` is an original synthetic river for tests and the demo.
 */
export * from "./solar";
export * from "./sky";
export * from "./water";
export * from "./water-material";
export * from "./shore-field";
export * from "./weather";
export * from "./environment";
export * from "./software-material";
export * from "./software-occlusion";
export * from "./fixtures";
