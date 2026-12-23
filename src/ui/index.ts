/**
 * W13 map, GPS and UI runtime.
 *
 * Cross-worker rule: this package imports only `src/contracts` and its own
 * modules. The world graph and manifest attribution are injected by the lead's
 * entry point through `mountMapUi({ roadGraph, sources, ... })`.
 */
export * from "./diagnostics";
export * from "./fixture";
export * from "./graph";
export * from "./i18n";
export * from "./loading";
export * from "./map-painter";
export * from "./menu";
export * from "./onboarding";
export * from "./preferences";
export * from "./route";
export * from "./strings";
export * from "./styles";
export * from "./types";
export * from "./ui";
