/**
 * W08 player runtime.
 *
 * - `controller` is the contract `PlayerController` with fixed-step locomotion,
 *   slope response, jumping, ledge mantles and coyote time.
 * - `physics` is the injected collision seam plus the default terrain solver.
 * - `camera` is a collision-aware third-person orbit/chase camera.
 * - `input` maps keyboard, mouse and gamepad to `PlayerInput` and is pause-safe.
 * - `animation` is a pure locomotion state machine; `rig` renders it.
 * - `fixtures` supplies a deterministic Baixa–Alfama terrain and route.
 */
export * from "./animation";
export * from "./camera";
export * from "./capsule";
export * from "./characters";
export * from "./controller";
export * from "./fixtures";
export * from "./input";
export * from "./physics";
export * from "./rig";
export * from "./roster";
export { registerPlayerModel } from "./model";
