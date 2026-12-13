import type { Vec2 } from "../../contracts";
import { coast } from "./viewport";

/** One pointer owns the drag. Cancel pending inertia on a new gesture or zoom. */
export function mapGestures(
  canvas: HTMLCanvasElement,
  pan: (dx: number, dy: number) => void,
  choose: (x: number, y: number) => void,
) {
  let drag:
    | {
        id: number;
        x: number;
        y: number;
        startX: number;
        startY: number;
        time: number;
        moved: boolean;
      }
    | undefined;
  let velocity: Vec2 = { x: 0, z: 0 };
  let request = 0;
  function stop() {
    if (request) cancelAnimationFrame(request);
    request = 0;
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    stop();
    canvas.setPointerCapture?.(event.pointerId);
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      time: event.timeStamp,
      moved: false,
    };
    velocity = { x: 0, z: 0 };
    canvas.dataset.dragging = "true";
  }
  function move(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 3)
      return;
    drag.moved = true;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    const dt = Math.max(8, event.timeStamp - drag.time);
    const multiplier = Math.min(1000 / dt, 1800 / Math.max(1, Math.hypot(dx, dy)));
    velocity = { x: dx * multiplier, z: dy * multiplier };
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.time = event.timeStamp;
    pan(dx, dy);
  }
  function end(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const last = drag;
    drag = undefined;
    delete canvas.dataset.dragging;
    if (event.type !== "pointerup") return;
    if (!last.moved) {
      const rect = canvas.getBoundingClientRect();
      choose(event.clientX - rect.left, event.clientY - rect.top);
      return;
    }
    if (
      event.timeStamp - last.time > 80 ||
      document.documentElement.dataset.reducedMotion === "true" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let time = performance.now();
    function advance(now: number) {
      request = 0;
      if (now - time > 100) return;
      const next = coast(velocity, Math.max(0, now - time) / 1000);
      time = now;
      pan(next.offset.x, next.offset.z);
      velocity = next.velocity;
      if (Math.hypot(velocity.x, velocity.z) > 5) request = requestAnimationFrame(advance);
    }
    request = requestAnimationFrame(advance);
  }
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("lostpointercapture", end);
  return {
    stop,
    dispose() {
      stop();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", end);
      canvas.removeEventListener("pointercancel", end);
      canvas.removeEventListener("lostpointercapture", end);
    },
  };
}
