export interface StreamingBudget {
  readonly viewDistance: number;
  readonly unloadDistance: number;
  readonly lod0Distance: number;
  readonly lod1Distance: number;
}

export const HARDWARE_HAZE = { start: 620, end: 900 } as const;
export const SOFTWARE_HAZE = { start: 460, end: 640 } as const;

export const HARDWARE_STREAMING: StreamingBudget = {
  viewDistance: HARDWARE_HAZE.end + 20,
  unloadDistance: 1180,
  lod0Distance: 340,
  lod1Distance: 640,
};

/** Software rasterizers keep a smaller ring of tiles and coarser near geometry. */
export const SOFTWARE_STREAMING: StreamingBudget = {
  viewDistance: 360,
  unloadDistance: 500,
  lod0Distance: 140,
  lod1Distance: 360,
};

export function streamingBudget(
  real: boolean,
  hardwareShadows: boolean,
): StreamingBudget | undefined {
  if (!real) return undefined;
  return hardwareShadows ? HARDWARE_STREAMING : SOFTWARE_STREAMING;
}
