import { afterEach, expect, it, vi } from "vitest";
import { mapGestures } from "./interaction";

afterEach(() => vi.unstubAllGlobals());

function harness() {
  vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  const canvas = Object.assign(new EventTarget(), {
    dataset: {} as Record<string, string>,
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
  });
  const pan = vi.fn();
  const choose = vi.fn();
  const zoom = vi.fn();
  mapGestures(canvas as unknown as HTMLCanvasElement, pan, choose, zoom);
  const send = (type: string, pointerId: number, clientX: number, clientY: number) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        button: 0,
        pointerType: "touch",
        pointerId,
        clientX,
        clientY,
      }),
    );
  return { pan, choose, zoom, send };
}

it("zooms around the middle of two fingers without choosing a street", () => {
  const { send, zoom, choose, pan } = harness();
  send("pointerdown", 1, 100, 120);
  send("pointerdown", 2, 200, 120);
  send("pointermove", 2, 300, 120);
  expect(zoom).toHaveBeenCalledWith(2, 190, 100);
  expect(pan).toHaveBeenCalledWith(50, 0);
  send("pointerup", 1, 100, 120);
  send("pointermove", 2, 310, 120);
  expect(pan).toHaveBeenLastCalledWith(10, 0);
  send("pointerup", 2, 310, 120);
  expect(choose).not.toHaveBeenCalled();
});

it("still treats a single tap as choosing a street", () => {
  const { send, zoom, choose } = harness();
  send("pointerdown", 1, 100, 120);
  send("pointerup", 1, 100, 120);
  expect(choose).toHaveBeenCalledWith(90, 100);
  expect(zoom).not.toHaveBeenCalled();
});
