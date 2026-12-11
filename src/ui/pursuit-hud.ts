import type { RoadGraph, Vec2 } from "../contracts";
import type { createPoliceResponse } from "../gameplay/police";
import type { GameLanguage } from "./game-settings";
import { translate } from "./game-shell";

interface HudStatus {
  readonly language: GameLanguage;
  readonly health: number;
  readonly moneyEur: number;
  readonly speedMps: number;
  readonly driving: boolean;
  readonly route: readonly Vec2[];
  readonly missionPosition?: Vec2;
  readonly notice?: string;
}

export function createPursuitHud(game: HTMLElement, graph: RoadGraph) {
  const panel = document.createElement("aside");
  panel.className = "drive-hud";
  panel.innerHTML = `
    <div class="drive-radar">
      <canvas width="250" height="250" aria-label="Minimap"></canvas>
      <output class="pursuit-hud pursuit-stars" aria-live="polite" hidden></output>
      <div class="drive-vitals">
        <meter min="0" max="100" value="100" aria-label="Health"></meter>
        <output class="drive-bank" aria-label="Money"></output>
      </div>
    </div>
    <div class="drive-speed" hidden>
      <output aria-label="Speed"></output><span>km/h</span>
    </div>
    <output class="drive-notice" aria-live="polite" hidden></output>`;
  game.after(panel);
  const canvas = panel.querySelector("canvas")!;
  const indicator = panel.querySelector<HTMLOutputElement>(".pursuit-stars")!;
  const health = panel.querySelector("meter")!;
  const bank = panel.querySelector<HTMLOutputElement>(".drive-bank")!;
  const speed = panel.querySelector<HTMLElement>(".drive-speed")!;
  const speedValue = speed.querySelector("output")!;
  const notice = panel.querySelector<HTMLOutputElement>(".drive-notice")!;
  const context = canvas.getContext("2d");
  let nextDraw = 0;
  let language: GameLanguage | undefined;
  let currency: Intl.NumberFormat | undefined;
  return {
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
        currency = new Intl.NumberFormat(language, {
          style: "currency",
          currency: "EUR",
          maximumFractionDigits: 0,
        });
        canvas.setAttribute("aria-label", translate(language, "Minimap", "Minimapa"));
        health.setAttribute("aria-label", translate(language, "Health", "Saúde"));
        bank.setAttribute("aria-label", translate(language, "Money", "Dinheiro"));
        speedValue.setAttribute("aria-label", translate(language, "Speed", "Velocidade"));
      }
      health.value = status.health;
      const funds = currency?.format(status.moneyEur) ?? "";
      if (bank.textContent !== funds) bank.textContent = funds;
      speed.hidden = !status.driving;
      const currentSpeed = String(Math.round(Math.abs(status.speedMps) * 3.6));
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
      nextDraw = 0.13;
      const size = canvas.width;
      const scale = 0.81;
      context.fillStyle = "#10282b";
      context.fillRect(0, 0, size, size);
      context.save();
      context.translate(size / 2, size / 2);
      context.rotate(heading);
      context.scale(scale, scale);
      context.translate(-position.x, -position.z);
      context.strokeStyle = "#829a91";
      context.lineWidth = 2.4;
      context.beginPath();
      for (const { points } of graph.edges.values()) {
        const first = points[0];
        if (!first || Math.hypot(first.x - position.x, first.z - position.z) > 250) continue;
        context.moveTo(first.x, first.z);
        for (let i = 1; i < points.length; i++) {
          const point = points[i]!;
          context.lineTo(point.x, point.z);
        }
      }
      context.stroke();
      if (status.route.length > 1) {
        context.beginPath();
        context.lineJoin = "round";
        context.lineCap = "round";
        context.strokeStyle = "#ffd785";
        context.lineWidth = 5;
        for (const [index, point] of status.route.entries()) {
          if (index === 0) context.moveTo(point.x, point.z);
          else context.lineTo(point.x, point.z);
        }
        context.stroke();
      }
      if (status.missionPosition) {
        context.fillStyle = "#ffd785";
        context.beginPath();
        context.arc(status.missionPosition.x, status.missionPosition.z, 7, 0, 2 * Math.PI);
        context.fill();
      }
      if (response.search) {
        const { center, radius } = response.search;
        context.fillStyle = "#398cff35";
        context.strokeStyle = "#78c1ff";
        context.lineWidth = 3;
        context.setLineDash([6, 6]);
        context.beginPath();
        context.arc(center.x, center.z, radius, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
      }
      context.restore();
      context.fillStyle = "#fff4d8";
      context.font = "bold 15px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      const r = size / 2 - 13;
      context.fillText("N", size / 2 + Math.sin(heading) * r, size / 2 - Math.cos(heading) * r);
      context.beginPath();
      context.moveTo(size / 2, size / 2 - 12);
      context.lineTo(size / 2 + 8, size / 2 + 9);
      context.lineTo(size / 2 - 8, size / 2 + 9);
      context.closePath();
      context.fill();
    },
  };
}
