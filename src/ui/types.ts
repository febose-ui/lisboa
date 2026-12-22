import type { BoundsXZ, GeoPoint, LocalizedText, Vec2 } from "../contracts";
import type { Locale } from "./strings";

export type MapThemeName = "light" | "dark";
export type MinimapOrientation = "north" | "heading";
export type SpeedUnits = "metric" | "imperial";

export interface MapDestination {
  readonly id: string;
  readonly label: LocalizedText;
  /** Game metres on the XZ plane. */
  readonly position: Vec2;
  readonly kind?: "gps" | "mission" | "service";
}

export interface MapLabel {
  readonly text: LocalizedText | string;
  readonly position: Vec2;
  readonly kind?: "place" | "district" | "poi";
}

export interface MapSettings {
  readonly locale: Locale;
  readonly minimap: MinimapOrientation;
  readonly oneWayArrows: boolean;
  readonly labels: boolean;
  readonly units: SpeedUnits;
  readonly theme: MapThemeName;
}

export interface PlayerPose {
  readonly position: Vec2;
  readonly heading: number;
  readonly speedMps: number;
  readonly mode: "on-foot" | "vehicle";
}

export interface PhoneMessage {
  readonly id: string;
  readonly from: LocalizedText;
  readonly body: LocalizedText;
  readonly time: string;
}

/** Data the overlay needs to describe a route; produced by `planRoute`. */
export interface RouteSummary {
  readonly pointCount: number;
  readonly distanceM: number;
  readonly durationS: number;
}

export interface MapDiagnostics {
  readonly ready: boolean;
  readonly roadCount: number;
  readonly route: { readonly points: number; readonly distanceM: number } | null;
}

/** One water area: the shore first, then islands, as flat [x, z, …] metres. */
export type MapWater = readonly (readonly number[])[];

export interface MapUiOptionsPoints {
  /** Only used by the demo and tests; the real UI receives the manifest graph. */
  readonly bounds?: BoundsXZ;
  readonly labels?: readonly MapLabel[];
  readonly water?: readonly MapWater[];
  readonly pois?: readonly GeoPoint[];
}
