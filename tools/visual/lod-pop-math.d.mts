export interface TileTrace {
  columns: number;
  rows: number;
  frames: number[][];
}
export interface PopEvent {
  frame: number;
  tile: number;
  column: number;
  row: number;
  relative: number;
}
export interface Region {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}
export function regionTiles(columns: number, rows: number, region?: Region): number[];
export function popEvents(
  trace: TileTrace,
  options?: { threshold?: number; floor?: number; region?: Region | "all" },
): PopEvent[];
export interface GatedPopEvent extends PopEvent {
  kind: string;
}
export function gatedPopEvents(
  trace: TileTrace & { tile: number; lod?: (string | number)[][] },
  options?: { threshold?: number; floor?: number },
): GatedPopEvent[];
export function lodSwitchCounts(trace: { lod?: (string | number)[][] }): Record<string, number>;
