import type { Vec3 } from "./coordinates";

export interface Component {
  readonly kind: string;
}

export interface Entity {
  readonly id: string;
  readonly components: ReadonlyMap<string, Component>;
}

export interface Transform extends Component {
  readonly kind: "transform";
  readonly position: Vec3;
  /** Radians, positive about +Y. */
  readonly heading: number;
}

export interface EntityStore {
  add(entity: Entity): void;
  get(id: string): Entity | undefined;
  remove(id: string): boolean;
  values(): Iterable<Entity>;
}

export type WeatherKind = "clear" | "cloudy" | "rain" | "fog";

export interface WeatherState {
  readonly kind: WeatherKind;
  /** Normalized values from 0 to 1. */
  readonly cloudCover: number;
  readonly precipitation: number;
  readonly fog: number;
}

export interface ClockState {
  readonly day: number;
  /** Local civil time as decimal hours in [0, 24). */
  readonly timeOfDay: number;
  readonly weather: WeatherState;
  /** Total elapsed simulation seconds. */
  readonly elapsedSeconds: number;
}

export interface GameClock {
  readonly state: ClockState;
  tick(deltaSeconds: number): ClockState;
  setTimeOfDay(hour: number): void;
  /** Deterministic QA captures can pin the monotonic animation clock. */
  setElapsedSeconds(seconds: number): void;
  setWeather(weather: WeatherState): void;
}
