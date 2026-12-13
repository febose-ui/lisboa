export interface HotspotRow {
  name: string;
  selfMs: number;
  totalMs: number;
}
export function hotspots(profile: unknown): { totalMs: number; rows: HotspotRow[] };
