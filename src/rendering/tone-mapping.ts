import * as THREE from "three";

export type ToneMappingMode = "aces" | "agx" | "neutral";

export function parseToneMappingMode(value: unknown): ToneMappingMode | undefined {
  return value === "aces" || value === "agx" || value === "neutral" ? value : undefined;
}

export function toneMappingConstant(mode: ToneMappingMode) {
  switch (mode) {
    case "agx":
      return THREE.AgXToneMapping;
    case "neutral":
      return THREE.NeutralToneMapping;
    case "aces":
      return THREE.ACESFilmicToneMapping;
  }
}

/** Evaluation override used by the fixed-view rig; ACES remains the default. */
export function requestedToneMapping(search: Pick<URLSearchParams, "get">) {
  return parseToneMappingMode(search.get("tone")) ?? "aces";
}
