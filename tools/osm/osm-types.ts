/** Raw shape of an Overpass API JSON response (`out body geom`). */

export interface OverpassPoint {
  readonly lat: number;
  readonly lon: number;
}

export interface OverpassMember {
  readonly type: "node" | "way" | "relation";
  readonly ref: number;
  readonly role?: string;
  readonly geometry?: readonly OverpassPoint[];
  readonly lat?: number;
  readonly lon?: number;
}

export interface OverpassElement {
  readonly type: "node" | "way" | "relation";
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  readonly nodes?: readonly number[];
  readonly geometry?: readonly OverpassPoint[];
  readonly members?: readonly OverpassMember[];
  readonly tags?: Readonly<Record<string, string>>;
}

export interface OverpassResponse {
  readonly version: number;
  readonly generator: string;
  readonly osm3s?: {
    readonly timestamp_osm_base?: string;
    readonly copyright?: string;
  };
  readonly elements: readonly OverpassElement[];
  readonly remark?: string;
}

export function elementKey(element: Pick<OverpassElement, "type" | "id">): string {
  return `${element.type}/${element.id}`;
}

/** Parse and validate an Overpass JSON body, including mirror error pages. */
export function parseOverpassResponse(text: string, source: string): OverpassResponse {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) {
    throw new Error(`${source}: response is not JSON: ${trimmed.slice(0, 180)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`${source}: invalid JSON response (${(error as Error).message})`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`${source}: response is not a JSON object`);
  }
  const response = parsed as Partial<OverpassResponse>;
  if (!Array.isArray(response.elements)) {
    const remark = typeof response.remark === "string" ? `: ${response.remark}` : "";
    throw new Error(`${source}: response has no elements array${remark}`);
  }
  if (typeof response.remark === "string" && /runtime error|error/i.test(response.remark)) {
    throw new Error(`${source}: Overpass error: ${response.remark}`);
  }
  return response as OverpassResponse;
}
