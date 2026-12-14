import type { BoundsXZ, GeoPoint, RoadClass, RoadEdge, RoadGraph, Vec2 } from "../contracts";
import type { RoutePlan } from "./route";
import type { Locale } from "./strings";
import type { MapLabel, MapThemeName } from "./types";

/**
 * Canvas 2D road-map painter for the W13 full map, minimap and the optional
 * W15 top-down capture. It renders nothing but vector lines, so it stays crisp
 * at every zoom and does not allocate textures.
 */

export interface MapTheme {
  readonly name: MapThemeName;
  readonly background: string;
  readonly grid: string;
  readonly casing: string;
  readonly fill: Readonly<Record<RoadClass, string>>;
  readonly route: string;
  readonly routeCasing: string;
  readonly routeStart: string;
  readonly routeEnd: string;
  readonly player: string;
  readonly playerInk: string;
  readonly text: string;
  readonly textMuted: string;
  readonly labelHalo: string;
}

export const MAP_THEMES: Readonly<Record<MapThemeName, MapTheme>> = {
  light: {
    name: "light",
    background: "#efe6d2",
    grid: "rgba(90, 78, 56, 0.12)",
    casing: "#b9a98c",
    fill: {
      motorway: "#e8a04a",
      trunk: "#efb565",
      primary: "#f7d98f",
      secondary: "#fbf0cf",
      tertiary: "#fffaf0",
      residential: "#fffdf7",
      unclassified: "#f9f3e4",
      service: "#f1e8d4",
      living_street: "#f6eeda",
      pedestrian: "#e6dcc5",
      path: "#d6c9ad",
    },
    route: "#b4472f",
    routeCasing: "#fff5e2",
    routeStart: "#2f7d5c",
    routeEnd: "#8f2f22",
    player: "#146c68",
    playerInk: "#fff8e8",
    text: "#2c3733",
    textMuted: "#6f7a70",
    labelHalo: "rgba(255, 250, 238, 0.9)",
  },
  dark: {
    name: "dark",
    background: "#101d1b",
    grid: "rgba(220, 232, 214, 0.08)",
    casing: "#08100f",
    fill: {
      motorway: "#b4762c",
      trunk: "#9d6b32",
      primary: "#7f6b45",
      secondary: "#55645c",
      tertiary: "#45534d",
      residential: "#3a4842",
      unclassified: "#34423c",
      service: "#2b3833",
      living_street: "#323f39",
      pedestrian: "#283530",
      path: "#22302b",
    },
    route: "#f08a5d",
    routeCasing: "#1b2a26",
    routeStart: "#7fd8b5",
    routeEnd: "#ff9a7a",
    player: "#7fd8c8",
    playerInk: "#0b1715",
    text: "#f0e4c8",
    textMuted: "#a8b7a9",
    labelHalo: "rgba(12, 22, 20, 0.9)",
  },
};

const CLASS_WIDTH_PX: Readonly<Record<RoadClass, number>> = {
  motorway: 7,
  trunk: 6,
  primary: 5,
  secondary: 4,
  tertiary: 3.2,
  residential: 2.6,
  unclassified: 2.4,
  living_street: 2.2,
  service: 1.8,
  pedestrian: 1.4,
  path: 1,
};

const DRAW_ORDER: readonly RoadClass[] = [
  "path",
  "pedestrian",
  "service",
  "living_street",
  "residential",
  "unclassified",
  "tertiary",
  "secondary",
  "primary",
  "trunk",
  "motorway",
];

export interface MapFrame {
  readonly mode: "full" | "minimap";
  readonly theme: MapTheme;
  readonly center: Vec2;
  /** Pixels per metre. `scaleX`/`scaleY` override it for non-square captures. */
  readonly scale: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  /** Screen rotation in radians; use `heading` for a heading-up minimap. */
  readonly rotation: number;
  readonly width: number;
  readonly height: number;
  readonly route: RoutePlan | null;
  readonly player: { readonly position: Vec2; readonly heading: number } | null;
  readonly settings: { readonly oneWayArrows: boolean; readonly labels: boolean };
  readonly locale?: Locale;
  readonly showGrid?: boolean;
  readonly capture?: boolean;
}

export interface MapPainterOptions {
  readonly labels?: readonly MapLabel[];
  readonly pois?: readonly GeoPoint[];
}

interface ProjectedPoint {
  readonly x: number;
  readonly y: number;
}

const CELL_SIZE = 250;

function edgeBounds(edge: RoadEdge): BoundsXZ {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  const points = edge.points.length > 0 ? edge.points : [];
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minZ = Math.min(minZ, point.z);
    maxX = Math.max(maxX, point.x);
    maxZ = Math.max(maxZ, point.z);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  return { minX, minZ, maxX, maxZ };
}

function mergeBounds(a: BoundsXZ | null, b: BoundsXZ): BoundsXZ {
  if (!a) return b;
  return {
    minX: Math.min(a.minX, b.minX),
    minZ: Math.min(a.minZ, b.minZ),
    maxX: Math.max(a.maxX, b.maxX),
    maxZ: Math.max(a.maxZ, b.maxZ),
  };
}

/** Bucket edges into 250 m cells so a zoomed minimap only visits nearby roads. */
class RoadIndex {
  readonly #cells = new Map<string, string[]>();
  readonly #edges = new Map<string, RoadEdge>();

  constructor(edges: Iterable<RoadEdge>) {
    for (const edge of edges) {
      this.#edges.set(edge.id, edge);
      const bounds = edgeBounds(edge);
      const minCellX = Math.floor(bounds.minX / CELL_SIZE);
      const maxCellX = Math.floor(bounds.maxX / CELL_SIZE);
      const minCellZ = Math.floor(bounds.minZ / CELL_SIZE);
      const maxCellZ = Math.floor(bounds.maxZ / CELL_SIZE);
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
          const key = `${cellX},${cellZ}`;
          const list = this.#cells.get(key);
          if (list) list.push(edge.id);
          else this.#cells.set(key, [edge.id]);
        }
      }
    }
  }

  query(bounds: BoundsXZ): RoadEdge[] {
    const minCellX = Math.floor(bounds.minX / CELL_SIZE);
    const maxCellX = Math.floor(bounds.maxX / CELL_SIZE);
    const minCellZ = Math.floor(bounds.minZ / CELL_SIZE);
    const maxCellZ = Math.floor(bounds.maxZ / CELL_SIZE);
    const seen = new Set<string>();
    const result: RoadEdge[] = [];
    for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
        const ids = this.#cells.get(`${cellX},${cellZ}`);
        if (!ids) continue;
        for (const id of ids) {
          if (seen.has(id)) continue;
          seen.add(id);
          const edge = this.#edges.get(id);
          if (edge) result.push(edge);
        }
      }
    }
    return result;
  }

  all(): RoadEdge[] {
    return [...this.#edges.values()];
  }
}

interface Projection {
  readonly toScreen: (point: Vec2) => ProjectedPoint;
  readonly toWorld: (x: number, y: number) => Vec2;
  readonly scale: number;
  readonly rotation: number;
}

function createProjection(frame: MapFrame): Projection {
  const scaleX = frame.scaleX ?? frame.scale;
  const scaleY = frame.scaleY ?? frame.scale;
  const cos = Math.cos(frame.rotation);
  const sin = Math.sin(frame.rotation);
  const halfWidth = frame.width / 2;
  const halfHeight = frame.height / 2;
  const center = frame.center;
  return {
    scale: frame.scale,
    rotation: frame.rotation,
    toScreen(point) {
      const dx = point.x - center.x;
      const dz = point.z - center.z;
      return {
        x: halfWidth + (cos * dx - sin * dz) * scaleX,
        y: halfHeight + (sin * dx + cos * dz) * scaleY,
      };
    },
    toWorld(x, y) {
      const sx = (x - halfWidth) / scaleX;
      const sy = (y - halfHeight) / scaleY;
      return {
        x: center.x + cos * sx + sin * sy,
        z: center.z - sin * sx + cos * sy,
      };
    },
  };
}

function visibleWorldBounds(frame: MapFrame): BoundsXZ {
  if (frame.rotation === 0) {
    const halfX = frame.width / 2 / (frame.scaleX ?? frame.scale);
    const halfZ = frame.height / 2 / (frame.scaleY ?? frame.scale);
    return {
      minX: frame.center.x - halfX,
      minZ: frame.center.z - halfZ,
      maxX: frame.center.x + halfX,
      maxZ: frame.center.z + halfZ,
    };
  }
  const projection = createProjection(frame);
  const corners = [
    projection.toWorld(0, 0),
    projection.toWorld(frame.width, 0),
    projection.toWorld(0, frame.height),
    projection.toWorld(frame.width, frame.height),
  ];
  // The screen rectangle maps to a rotated world rectangle. Inflate the
  // corner bounds by the rotated half-extents instead of under-culling.
  const scaleX = frame.scaleX ?? frame.scale;
  const scaleY = frame.scaleY ?? frame.scale;
  const cos = Math.abs(Math.cos(frame.rotation));
  const sin = Math.abs(Math.sin(frame.rotation));
  const halfX = (cos * (frame.width / 2) + sin * (frame.height / 2)) / scaleX;
  const halfZ = (sin * (frame.width / 2) + cos * (frame.height / 2)) / scaleY;
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const corner of corners) {
    minX = Math.min(minX, corner.x);
    minZ = Math.min(minZ, corner.z);
    maxX = Math.max(maxX, corner.x);
    maxZ = Math.max(maxZ, corner.z);
  }
  return {
    minX: Math.min(minX, frame.center.x - halfX),
    minZ: Math.min(minZ, frame.center.z - halfZ),
    maxX: Math.max(maxX, frame.center.x + halfX),
    maxZ: Math.max(maxZ, frame.center.z + halfZ),
  };
}

function pathForEdge(edge: RoadEdge, projection: Projection): Path2D | null {
  if (edge.points.length === 0) return null;
  const path = new Path2D();
  const first = projection.toScreen(edge.points[0] ?? { x: 0, z: 0 });
  path.moveTo(first.x, first.y);
  for (let index = 1; index < edge.points.length; index += 1) {
    const point = edge.points[index];
    if (!point) continue;
    const projected = projection.toScreen(point);
    path.lineTo(projected.x, projected.y);
  }
  return path;
}

function drawOneWayArrows(
  context: CanvasRenderingContext2D,
  edge: RoadEdge,
  projection: Projection,
): void {
  const points = edge.points.map((point) => projection.toScreen(point));
  if (points.length < 2) return;
  const reverse = edge.oneway === "reverse";
  let carried = 0;
  let arrows = 0;
  const spacing = 58;
  for (let index = 1; index < points.length && arrows < 8; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    if (!start || !end) continue;
    const segment = Math.hypot(end.x - start.x, end.y - start.y);
    if (segment < 1e-3) continue;
    let position = carried === 0 ? spacing / 2 : spacing - carried;
    while (position < segment && arrows < 8) {
      const t = position / segment;
      const x = start.x + (end.x - start.x) * t;
      const y = start.y + (end.y - start.y) * t;
      const direction = reverse ? -1 : 1;
      const angle = Math.atan2((end.y - start.y) * direction, (end.x - start.x) * direction);
      context.save();
      context.translate(x, y);
      context.rotate(angle);
      context.beginPath();
      context.moveTo(-3.2, -2.6);
      context.lineTo(2.2, 0);
      context.lineTo(-3.2, 2.6);
      context.stroke();
      context.restore();
      arrows += 1;
      position += spacing;
    }
    carried = (carried + segment) % spacing;
  }
}

function labelText(label: MapLabel): { readonly "pt-PT": string; readonly en: string } {
  return typeof label.text === "string" ? { "pt-PT": label.text, en: label.text } : label.text;
}

export class MapPainter {
  readonly bounds: BoundsXZ;
  readonly #index: RoadIndex;
  readonly #labels: readonly MapLabel[];
  readonly #pois: readonly GeoPoint[];

  constructor(graph: RoadGraph, options: MapPainterOptions = {}) {
    this.#index = new RoadIndex(graph.edges.values());
    this.#labels = options.labels ?? [];
    this.#pois = options.pois ?? [];
    let bounds: BoundsXZ | null = null;
    for (const edge of this.#index.all()) bounds = mergeBounds(bounds, edgeBounds(edge));
    for (const node of graph.nodes.values()) {
      bounds = mergeBounds(bounds, {
        minX: node.position.x,
        minZ: node.position.z,
        maxX: node.position.x,
        maxZ: node.position.z,
      });
    }
    this.bounds = bounds ?? { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
  }

  draw(canvas: HTMLCanvasElement, frame: MapFrame): void {
    const dpr = typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio || 1);
    const pixelWidth = Math.max(1, Math.round(frame.width * dpr));
    const pixelHeight = Math.max(1, Math.round(frame.height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render(context, frame);
  }

  /** Render a HUD-free, north-up PNG for the W15 OSM comparison. */
  capture(
    size: number,
    bounds: BoundsXZ,
    theme: MapTheme,
    options: {
      readonly route?: RoutePlan | null;
      readonly labels?: boolean;
      readonly locale?: "pt-PT" | "en";
    } = {},
  ): string | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
    const spanZ = Math.max(1e-6, bounds.maxZ - bounds.minZ);
    this.render(context, {
      mode: "full",
      theme,
      center: { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 },
      scale: size / Math.max(spanX, spanZ),
      scaleX: size / spanX,
      scaleY: size / spanZ,
      rotation: 0,
      width: size,
      height: size,
      route: options.route ?? null,
      player: null,
      settings: { oneWayArrows: false, labels: options.labels ?? true },
      locale: options.locale,
      capture: true,
    });
    return canvas.toDataURL("image/png");
  }

  private render(context: CanvasRenderingContext2D, frame: MapFrame): void {
    const { width, height, theme } = frame;
    context.clearRect(0, 0, width, height);
    context.fillStyle = theme.background;
    context.fillRect(0, 0, width, height);

    const projection = createProjection(frame);
    const visible = this.#index.query(visibleWorldBounds(frame));
    if (frame.showGrid && !frame.capture) this.drawGrid(context, frame, projection);
    this.drawRoads(context, visible, projection, frame);
    if (frame.route)
      this.drawRoute(context, frame.route, projection, theme, frame.capture === true);
    if (frame.settings.labels) this.drawLabels(context, frame, projection);
    if (frame.player) this.drawPlayer(context, frame, projection);
    if (frame.mode === "minimap") this.drawNorth(context, frame);
  }

  private drawGrid(
    context: CanvasRenderingContext2D,
    frame: MapFrame,
    projection: Projection,
  ): void {
    const bounds = visibleWorldBounds(frame);
    context.strokeStyle = frame.theme.grid;
    context.lineWidth = 1;
    context.beginPath();
    const step = 250;
    const minX = Math.ceil(bounds.minX / step) * step;
    const minZ = Math.ceil(bounds.minZ / step) * step;
    for (let x = minX; x <= bounds.maxX; x += step) {
      const top = projection.toScreen({ x, z: bounds.minZ });
      const bottom = projection.toScreen({ x, z: bounds.maxZ });
      context.moveTo(top.x, top.y);
      context.lineTo(bottom.x, bottom.y);
    }
    for (let z = minZ; z <= bounds.maxZ; z += step) {
      const left = projection.toScreen({ x: bounds.minX, z });
      const right = projection.toScreen({ x: bounds.maxX, z });
      context.moveTo(left.x, left.y);
      context.lineTo(right.x, right.y);
    }
    context.stroke();
  }

  private drawRoads(
    context: CanvasRenderingContext2D,
    edges: readonly RoadEdge[],
    projection: Projection,
    frame: MapFrame,
  ): void {
    const byClass = new Map<RoadClass, Path2D[]>();
    for (const edge of edges) {
      const path = pathForEdge(edge, projection);
      if (!path) continue;
      const list = byClass.get(edge.class);
      if (list) list.push(path);
      else byClass.set(edge.class, [path]);
    }

    const widthFor = (roadClass: RoadClass): number => {
      const base = CLASS_WIDTH_PX[roadClass] ?? 2;
      if (frame.mode === "minimap") return Math.max(1, base * 0.8);
      return base;
    };

    context.lineCap = "round";
    context.lineJoin = "round";

    // Casing first so every junction looks connected.
    context.strokeStyle = frame.theme.casing;
    for (const roadClass of DRAW_ORDER) {
      const paths = byClass.get(roadClass);
      if (!paths) continue;
      context.lineWidth = widthFor(roadClass) + (frame.mode === "minimap" ? 1.6 : 2.2);
      for (const path of paths) context.stroke(path);
    }

    for (const roadClass of DRAW_ORDER) {
      const paths = byClass.get(roadClass);
      if (!paths) continue;
      context.strokeStyle = frame.theme.fill[roadClass];
      context.lineWidth = widthFor(roadClass);
      for (const path of paths) context.stroke(path);
    }

    if (frame.settings.oneWayArrows && frame.mode === "full" && !frame.capture) {
      context.strokeStyle = frame.theme.textMuted;
      context.lineWidth = 1.2;
      for (const edge of edges) {
        if (edge.oneway !== "both") drawOneWayArrows(context, edge, projection);
      }
    }
  }

  private drawRoute(
    context: CanvasRenderingContext2D,
    route: RoutePlan,
    projection: Projection,
    theme: MapTheme,
    capture: boolean,
  ): void {
    if (route.points.length === 0) return;
    const projected = route.points.map((point) => projection.toScreen(point));
    const trace = () => {
      context.beginPath();
      const first = projected[0];
      if (!first) return;
      context.moveTo(first.x, first.y);
      for (let index = 1; index < projected.length; index += 1) {
        const point = projected[index];
        if (point) context.lineTo(point.x, point.y);
      }
    };

    context.lineCap = "round";
    context.lineJoin = "round";
    trace();
    context.strokeStyle = theme.routeCasing;
    context.lineWidth = 7;
    context.stroke();
    trace();
    context.strokeStyle = theme.route;
    context.lineWidth = 4;
    context.stroke();

    const start = projected[0];
    const end = projected[projected.length - 1];
    if (start) {
      context.beginPath();
      context.arc(start.x, start.y, 4.5, 0, Math.PI * 2);
      context.fillStyle = theme.routeStart;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = theme.routeCasing;
      context.stroke();
    }
    if (end && !capture) {
      context.beginPath();
      context.arc(end.x, end.y, 5.5, 0, Math.PI * 2);
      context.fillStyle = theme.routeEnd;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = theme.routeCasing;
      context.stroke();
    }
  }

  private drawLabels(
    context: CanvasRenderingContext2D,
    frame: MapFrame,
    projection: Projection,
  ): void {
    if (frame.mode === "minimap") return;
    context.font = "14px ui-sans-serif, system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";

    let drawn = 0;
    const occupied: { x: number; y: number; halfWidth: number }[] = [];
    for (const label of this.#labels) {
      if (drawn >= 24) break;
      const screen = projection.toScreen(label.position);
      if (
        screen.x < -40 ||
        screen.y < -20 ||
        screen.x > frame.width + 40 ||
        screen.y > frame.height + 20
      ) {
        continue;
      }
      const text = labelText(label)[frame.locale === "en" ? "en" : "pt-PT"];
      const halfWidth = context.measureText(text).width / 2 + 5;
      if (
        occupied.some(
          (other) =>
            Math.abs(other.y - screen.y) < 15 &&
            Math.abs(other.x - screen.x) < other.halfWidth + halfWidth,
        )
      )
        continue;
      occupied.push({ ...screen, halfWidth });
      context.lineWidth = 3;
      context.strokeStyle = frame.theme.labelHalo;
      context.strokeText(text, screen.x, screen.y);
      context.fillStyle = label.kind === "district" ? frame.theme.textMuted : frame.theme.text;
      context.fillText(text, screen.x, screen.y);
      drawn += 1;
    }

    context.fillStyle = frame.theme.textMuted;
    for (const poi of this.#pois) {
      const screen = projection.toScreen(poi.position);
      if (screen.x < 0 || screen.y < 0 || screen.x > frame.width || screen.y > frame.height) {
        continue;
      }
      context.beginPath();
      context.arc(screen.x, screen.y, 2.4, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(screen.x, screen.y, 4.6, 0, Math.PI * 2);
      context.lineWidth = 1;
      context.strokeStyle = frame.theme.textMuted;
      context.stroke();
    }
  }

  private drawPlayer(
    context: CanvasRenderingContext2D,
    frame: MapFrame,
    projection: Projection,
  ): void {
    const player = frame.player;
    if (!player) return;
    const screen = projection.toScreen(player.position);
    const angle = frame.rotation - player.heading;

    context.save();
    context.translate(screen.x, screen.y);
    context.rotate(angle);

    // Heading cone.
    context.beginPath();
    context.moveTo(0, -2);
    context.arc(0, 0, 18, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    context.closePath();
    context.globalAlpha = 0.18;
    context.fillStyle = frame.theme.player;
    context.fill();
    context.globalAlpha = 1;

    context.beginPath();
    context.moveTo(0, -8);
    context.lineTo(5.4, 6);
    context.lineTo(0, 3.2);
    context.lineTo(-5.4, 6);
    context.closePath();
    context.fillStyle = frame.theme.player;
    context.fill();
    context.lineWidth = 1.8;
    context.strokeStyle = frame.theme.playerInk;
    context.stroke();
    context.restore();
  }

  private drawNorth(context: CanvasRenderingContext2D, frame: MapFrame): void {
    const radius = Math.min(frame.width, frame.height) / 2 - 15;
    const x = frame.width / 2 + Math.sin(frame.rotation) * radius;
    const y = frame.height / 2 - Math.cos(frame.rotation) * radius;
    context.beginPath();
    context.arc(x, y, 10, 0, Math.PI * 2);
    context.fillStyle = frame.theme.labelHalo;
    context.fill();
    context.fillStyle = frame.theme.text;
    context.font = "700 13px ui-sans-serif, system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("N", x, y + 0.5);
  }
}
