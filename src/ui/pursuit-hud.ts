import type { RoadGraph, Vec2 } from "../contracts";
import type { createPoliceResponse } from "../gameplay/police";

export function createPursuitHud(game: HTMLElement, graph: RoadGraph) {
  const panel = document.createElement("aside");
  panel.className = "pursuit-hud";
  panel.hidden = true;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 176;
  canvas.setAttribute("aria-label", "Police search minimap");
  const indicator = document.createElement("output");
  indicator.className = "pursuit-stars";
  indicator.setAttribute("aria-live", "polite");
  panel.append(canvas, indicator);
  game.after(panel);
  const context = canvas.getContext("2d");
  let nextDraw = 0;
  return {
    update(
      delta: number,
      position: Vec2,
      heading: number,
      response: ReturnType<typeof createPoliceResponse>["state"],
    ) {
      panel.hidden = response.level === 0;
      if (!context || panel.hidden) return;
      const label = `${"★".repeat(response.level)}${"☆".repeat(5 - response.level)} · ${response.observed ? "Pursuit" : "Searching"}`;
      if (indicator.textContent !== label) {
        indicator.textContent = label;
        indicator.setAttribute("aria-label", `Wanted level ${response.level} of 5`);
      }
      nextDraw -= delta;
      if (nextDraw > 0) return;
      nextDraw = 0.18;
      const size = canvas.width;
      const scale = 0.57;
      context.fillStyle = "#0e2427";
      context.fillRect(0, 0, size, size);
      context.save();
      context.translate(size / 2, size / 2);
      context.rotate(heading);
      context.scale(scale, scale);
      context.translate(-position.x, -position.z);
      context.strokeStyle = "#81948f";
      context.lineWidth = 2.4;
      context.beginPath();
      for (const { points } of graph.edges.values()) {
        const first = points[0];
        if (!first || Math.hypot(first.x - position.x, first.z - position.z) > 240) continue;
        context.moveTo(first.x, first.z);
        for (const point of points.slice(1)) context.lineTo(point.x, point.z);
      }
      context.stroke();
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
      context.beginPath();
      context.moveTo(size / 2, size / 2 - 7);
      context.lineTo(size / 2 + 5, size / 2 + 6);
      context.lineTo(size / 2 - 5, size / 2 + 6);
      context.closePath();
      context.fill();
    },
  };
}
