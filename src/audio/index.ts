/**
 * LISBOA audio (W14).
 *
 * All music and ambience is original and generated at runtime; the module never
 * loads an audio file. Wire it in once:
 *
 * ```ts
 * const audio = createAudioSystem({ events, clock });
 * // inside the render loop, after the simulation step:
 * audio.update(deltaSeconds);
 * // teardown:
 * await audio.dispose();
 * ```
 *
 * The first pointer/key gesture unlocks the AudioContext automatically, or call
 * `audio.unlock()` from an existing gesture handler. Vehicle state, clock ticks,
 * weather and pause come from the shared event bus.
 */
export * from "./system";
export * from "./lifecycle";
export * from "./engine-model";
export * from "./ambience-plan";
export * from "./radio-program";
export * from "./radio";
export * from "./random";
export { AUDIO_CUES, type AudioCueName, type RideHumKind } from "./cues";
export type { FootSurface, MovingSound, StreetAudioFrame } from "./street-audio";
