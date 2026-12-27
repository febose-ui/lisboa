import { driveDirection, meterPercent } from "./hud/instruments";
import { formatSpeed, translate as localize } from "./strings";
import type { RoadGraph, Vec2 } from "../contracts";
import { blipColour } from "./colour-vision";
import type { createPoliceResponse } from "../gameplay/police";
import type { GameLanguage } from "./game-settings";
import type { MapSettings, SpeedUnits } from "./types";
import { translate } from "./game-shell";

/** Something marked on the radar. Mission and waypoint blips stay on its rim when far. */
export interface RadarBlip {
  readonly x: number;
  readonly z: number;
  readonly kind: "car" | "police" | "mission" | "waypoint" | "garage" | "safehouse";
}

interface HudStatus {
  readonly language: GameLanguage;
  readonly health: number;
  readonly integrity: number;
  readonly moneyEur: number;
  readonly speedMps: number;
  readonly driving: boolean;
  readonly route: readonly Vec2[];
  readonly missionPosition?: Vec2;
  readonly blips?: readonly RadarBlip[];
  readonly notice?: string;
}

interface RadarOptions {
  /** Paints the map under the route and blips, in world units. */
  readonly tiles?: {
    draw(context: CanvasRenderingContext2D, centre: Vec2, radiusM: number): void;
  };
}

const BLIP_COLOURS: Readonly<Record<RadarBlip["kind"], string>> = {
  car: "#7fd8c8",
  police: "#5aa8ff",
  mission: "#ffd785",
  waypoint: "#f08a5d",
  garage: "#c7a0ff",
  safehouse: "#8fe07a",
};
/** Pair every colour with a unique, language-independent symbol. This also
 * distinguishes destinations pinned in the same direction on the rim. */
export const RADAR_SYMBOLS = {
  car: ["#ffe18a", "▰"],
  police: ["#65c5ff", "★"],
  mission: ["#ffdb3d", "!"],
  waypoint: ["#ffffff", "⚑"],
  garage: ["#deb9ff", "G"],
  safehouse: ["#89efdf", "⌂"],
} as const satisfies Record<RadarBlip["kind"], readonly [string, string]>;
/** Radar zoom in pixels per metre: close on foot, wider at speed. */
const WALK_SCALE = 1.4;
const DRIVE_SCALE = 0.75;

export function createPursuitHud(game: HTMLElement, graph: RoadGraph, radar: RadarOptions = {}) {
  const panel = document.createElement("aside");
  panel.className = "drive-hud";
  panel.innerHTML = `
    <div class="drive-radar">
      <canvas width="340" height="340" aria-label="Minimap"></canvas>
      <small class="drive-attribution">© OpenStreetMap</small>
      <output class="pursuit-hud pursuit-stars" aria-live="polite" hidden></output>
      <div class="drive-vitals">
        <svg aria-hidden="true" viewBox="0 0 100 100">
          <path d="M 4 65 A 48 48 0 0 0 96 65" pathLength="100"/>
          <path class="health-arc" d="M 4 65 A 48 48 0 0 0 96 65" pathLength="100"/>
        </svg>
        <meter min="0" max="100" value="100" aria-label="Health"></meter>
        <output class="drive-bank" aria-label="Money"></output>
      </div>
    </div>
    <div class="drive-speed" hidden>
      <output aria-label="Speed"></output><span>km/h</span>
      <span class="drive-direction"></span>
      <meter min="0" max="100" value="100"></meter>
    </div>
    <output class="drive-notice" aria-live="polite" hidden></output>`;
  game.after(panel);
  const canvas = panel.querySelector("canvas")!;
  const indicator = panel.querySelector<HTMLOutputElement>(".pursuit-stars")!;
  const health = panel.querySelector("meter")!;
  const bank = panel.querySelector<HTMLOutputElement>(".drive-bank")!;
  const speed = panel.querySelector<HTMLElement>(".drive-speed")!;
  const condition = speed.querySelector("meter")!;
  const direction = speed.querySelector<HTMLElement>(".drive-direction")!;
  let cashUntil = 0;
  let previousFunds: number | undefined;
  const speedValue = speed.querySelector("output")!;
  const speedUnit = speed.querySelector("span")!;
  let units: SpeedUnits = "metric";
  let northUp = false;
  const notice = panel.querySelector<HTMLOutputElement>(".drive-notice")!;
  const context = canvas.getContext("2d");
  let nextDraw = 0;
  let scale = WALK_SCALE;
  let language: GameLanguage | undefined;
  let currency: Intl.NumberFormat | undefined;
  return {
    setSettings(settings: Pick<MapSettings, "minimap" | "units">) {
      units = settings.units;
      speedUnit.textContent = units === "imperial" ? "mph" : "km/h";
      northUp = settings.minimap === "north";
      canvas.dataset.orientation = settings.minimap;
      nextDraw = 0;
    },
    setVisible(visible: boolean) {
      panel.hidden = !visible;
    },
    update(
      delta: number,
      position: Vec2,
      heading: number,
      response: ReturnType<typeof createPoliceResponse>["state"],
      status: HudStatus,
    ) {
      if (panel.hidden) return;
      if (language !== status.language) {
        language = status.language;
        previousFunds = undefined;
        currency = new Intl.NumberFormat(language, {
          style: "currency",
          currency: "EUR",
          maximumFractionDigits: 0,
        });
        canvas.setAttribute("aria-label", translate(language, "Minimap", "Minimapa"));
        health.setAttribute("aria-label", translate(language, "Health", "Saúde"));
        bank.setAttribute("aria-label", translate(language, "Money", "Dinheiro"));
        condition.setAttribute("aria-label", localize(language, "vehicleCondition"));
        direction.setAttribute("aria-label", localize(language, "driveDirection"));
        speedValue.setAttribute("aria-label", translate(language, "Speed", "Velocidade"));
      }
      const percent = meterPercent(status.health / 100);
      const danger = percent <= 30 || response.level > 0 || Boolean(game.dataset.outcome);
      game.toggleAttribute("data-danger", danger);
      if (danger && game.dataset.cleanView) delete game.dataset.cleanView;
      if (health.value !== percent) {
        health.value = percent;
        panel.style.setProperty("--health-remaining", String(percent));
      }
      if (previousFunds !== status.moneyEur) {
        if (previousFunds !== undefined) cashUntil = 4;
        previousFunds = status.moneyEur;
        bank.textContent = currency?.format(status.moneyEur) ?? "";
      }
      cashUntil = Math.max(0, cashUntil - delta);
      bank.hidden = cashUntil === 0;
      speed.hidden = !status.driving;
      if (status.driving) {
        const gear = driveDirection(status.speedMps);
        if (direction.textContent !== gear) direction.textContent = gear;
        const remaining = meterPercent(status.integrity);
        if (condition.value !== remaining) condition.value = remaining;
      }
      const currentSpeed = formatSpeed(Math.abs(status.speedMps), language, units);
      if (speedValue.textContent !== currentSpeed) speedValue.textContent = currentSpeed;
      notice.hidden = !status.notice;
      if (notice.textContent !== (status.notice ?? "")) notice.textContent = status.notice ?? "";
      indicator.hidden = response.level === 0;
      if (response.level) {
        const mode = response.observed
          ? translate(status.language, "Pursuit", "Perseguição")
          : translate(status.language, "Searching", "Em busca");
        const label = `${"★".repeat(response.level)}${"☆".repeat(5 - response.level)} · ${mode}`;
        if (indicator.textContent !== label) {
          indicator.textContent = label;
          indicator.setAttribute(
            "aria-label",
            translate(
              status.language,
              `Wanted level ${response.level} of 5`,
              `Alerta ${response.level} de 5`,
            ),
          );
        }
      }

      if (!context) return;
      nextDraw -= delta;
      if (nextDraw > 0) return;
      nextDraw = 1 / 30;
      const size = canvas.width;
      const half = size / 2;
      // Zoom out with speed so the next junction is on the radar in time.
      const target =
        WALK_SCALE +
        (DRIVE_SCALE - WALK_SCALE) * Math.min(1, Math.max(0, (Math.abs(status.speedMps) - 3) / 22));
      scale += (target - scale) * Math.min(1, delta * 2.5);
      const radiusM = half / scale;
      context.fillStyle = "#10282b";
      context.fillRect(0, 0, size, size);
      context.save();
      context.translate(half, half);
      const rotation = northUp ? 0 : heading;
      context.rotate(rotation);
      context.scale(scale, scale);
      context.translate(-position.x, -position.z);
      if (radar.tiles) {
        radar.tiles.draw(context, position, radiusM * 1.42);
      } else {
        context.strokeStyle = "#829a91";
        context.lineWidth = 2.4 / scale;
        context.beginPath();
        for (const { points } of graph.edges.values()) {
          if (!points.some((q) => Math.hypot(q.x - position.x, q.z - position.z) < radiusM * 1.5))
            continue;
          context.moveTo(points[0]!.x, points[0]!.z);
          for (let i = 1; i < points.length; i++) context.lineTo(points[i]!.x, points[i]!.z);
        }
        context.stroke();
      }
      if (status.route.length > 1) {
        context.beginPath();
        context.lineJoin = "round";
        context.lineCap = "round";
        context.strokeStyle = "#1b2a26";
        context.lineWidth = 9 / scale;
        for (const [index, point] of status.route.entries()) {
          if (index === 0) context.moveTo(point.x, point.z);
          else context.lineTo(point.x, point.z);
        }
        context.stroke();
        context.strokeStyle = "#ffd785";
        context.lineWidth = 5 / scale;
        context.stroke();
      } else if (status.missionPosition) {
        context.beginPath();
        context.setLineDash([6 / scale, 7 / scale]);
        context.strokeStyle = blipColour("mission", BLIP_COLOURS.mission);
        context.lineWidth = 3 / scale;
        context.moveTo(position.x, position.z);
        context.lineTo(status.missionPosition.x, status.missionPosition.z);
        context.stroke();
        context.setLineDash([]);
      }
      if (response.search) {
        const { center, radius } = response.search;
        context.fillStyle = "#398cff35";
        context.strokeStyle = "#78c1ff";
        context.lineWidth = 3 / scale;
        context.setLineDash([6 / scale, 6 / scale]);
        context.beginPath();
        context.arc(center.x, center.z, radius, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
        context.setLineDash([]);
      }
      context.restore();

      // Blips are drawn in screen space so they keep their size at any zoom.
      const blips: RadarBlip[] = [...(status.blips ?? [])];
      if (status.missionPosition && !blips.some((blip) => blip.kind === "mission"))
        blips.push({ ...status.missionPosition, kind: "mission" });
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      // Marker sizes were tuned on a 250 px canvas.
      const u = size / 250;
      const contrast = document.documentElement.dataset.accessibleMarkers === "true";
      const rim = half - (contrast ? 20 : 14) * u;
      for (const blip of blips) {
        const dx = (blip.x - position.x) * scale;
        const dz = (blip.z - position.z) * scale;
        let x = dx * cos - dz * sin;
        let y = dx * sin + dz * cos;
        const out = Math.hypot(x, y);
        const pinned =
          blip.kind === "mission" ||
          blip.kind === "waypoint" ||
          blip.kind === "garage" ||
          blip.kind === "safehouse";
        if (out > rim) {
          if (!pinned) continue;
          x = (x / out) * rim;
          y = (y / out) * rim;
        }
        if (contrast) {
          const [symbolColour, glyph] = RADAR_SYMBOLS[blip.kind];
          const color = blipColour(blip.kind, symbolColour);
          const cx = x + half,
            cy = y + half;
          context.beginPath();
          context.arc(cx, cy, 11 * u, 0, Math.PI * 2);
          context.fillStyle = color;
          context.fill();
          context.strokeStyle = "#091313";
          context.lineWidth = 3;
          context.stroke();
          context.fillStyle = "#091313";
          context.font = "bold " + Math.round(17 * u) + "px system-ui";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(glyph, cx, cy);
          continue;
        }
        context.fillStyle = blipColour(blip.kind, BLIP_COLOURS[blip.kind]);
        context.strokeStyle = "#0b1715";
        context.lineWidth = 2.5;
        context.beginPath();
        if (out > rim) {
          // A wedge on the rim pointing at the off-radar target.
          const angle = Math.atan2(y, x);
          context.moveTo(half + x + Math.cos(angle) * 9 * u, half + y + Math.sin(angle) * 9 * u);
          context.lineTo(
            half + x + Math.cos(angle + 2.3) * 8 * u,
            half + y + Math.sin(angle + 2.3) * 8 * u,
          );
          context.lineTo(
            half + x + Math.cos(angle - 2.3) * 8 * u,
            half + y + Math.sin(angle - 2.3) * 8 * u,
          );
          context.closePath();
        } else if (blip.kind === "car") {
          context.roundRect(half + x - 7 * u, half + y - 5 * u, 14 * u, 10 * u, 3 * u);
        } else if (blip.kind === "garage") {
          context.rect(half + x - 6 * u, half + y - 6 * u, 12 * u, 12 * u);
        } else if (blip.kind === "safehouse") {
          // A small house: square body under a pitched roof.
          context.moveTo(half + x, half + y - 9 * u);
          context.lineTo(half + x + 7 * u, half + y - 2 * u);
          context.lineTo(half + x + 7 * u, half + y + 6 * u);
          context.lineTo(half + x - 7 * u, half + y + 6 * u);
          context.lineTo(half + x - 7 * u, half + y - 2 * u);
          context.closePath();
        } else if (blip.kind === "police") {
          context.arc(half + x, half + y, 6 * u, 0, 2 * Math.PI);
        } else {
          context.arc(half + x, half + y, 8.5 * u, 0, 2 * Math.PI);
        }
        context.fill();
        context.stroke();
      }

      context.fillStyle = "#fff4d8";
      context.font = "bold 19px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      const r = half - 13 * u;
      context.fillText("N", half + sin * r, half - cos * r);
      context.save();
      context.translate(half, half);
      context.rotate(rotation - heading);
      context.strokeStyle = "#0b1715";
      context.lineWidth = 2.5;
      context.beginPath();
      context.moveTo(0, -12 * u);
      context.lineTo(8 * u, 9 * u);
      context.lineTo(0, 4 * u);
      context.lineTo(-8 * u, 9 * u);
      context.closePath();
      context.stroke();
      context.fill();
      context.restore();
    },
  };
}
