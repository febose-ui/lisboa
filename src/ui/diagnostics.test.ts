import { describe, expect, it } from "vitest";
import type { RoutePlan } from "./route";
import { planRoute } from "./route";
import { createFixtureRoadGraph } from "./fixture";
import { createDiagnosticsPublisher, type QaHost } from "./diagnostics";

interface FakeElement {
  readonly attributes: Map<string, string>;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getAttribute(name: string): string | null;
}

function fakeElement(): FakeElement {
  const attributes = new Map<string, string>();
  return {
    attributes,
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
  };
}

describe("W15 diagnostics publisher", () => {
  const graph = createFixtureRoadGraph();
  const plan = planRoute(graph, { x: 0, z: 110 }, { x: 260, z: 0 });

  it("publishes the documented attributes and QA hook", () => {
    const element = fakeElement();
    const host: QaHost = {};
    const publisher = createDiagnosticsPublisher(host);

    publisher.publish({ element: element as unknown as HTMLElement, roadCount: 13, plan });

    expect(element.getAttribute("data-map")).toBe("ready");
    const route = JSON.parse(element.getAttribute("data-route") ?? "null") as {
      points: number;
      distanceM: number;
    };
    expect(route.points).toBe(plan.points.length);
    expect(route.distanceM).toBe(Math.round(plan.distanceM * 10) / 10);

    const map = host.__lisboaQA?.map as { ready: boolean; roadCount: number; route: unknown };
    expect(map.ready).toBe(true);
    expect(map.roadCount).toBe(13);
    expect(map.route).toEqual(route);
  });

  it("removes the route for failed plans but stays ready", () => {
    const element = fakeElement();
    const host: QaHost = {};
    const publisher = createDiagnosticsPublisher(host);
    const failed: RoutePlan = {
      ...plan,
      status: "unreachable",
      points: [],
      distanceM: 0,
    };

    publisher.publish({ element: element as unknown as HTMLElement, roadCount: 13, plan });
    publisher.publish({ element: element as unknown as HTMLElement, roadCount: 13, plan: failed });

    expect(element.getAttribute("data-map")).toBe("ready");
    expect(element.getAttribute("data-route")).toBeNull();
    expect((host.__lisboaQA?.map as { route: unknown }).route).toBeNull();
  });

  it("keeps live mission and car getters when opening and closing the map", () => {
    let x = 0;
    const host: QaHost = {
      __lisboaQA: {
        get car() {
          return x;
        },
      },
    };
    const publisher = createDiagnosticsPublisher(host);
    publisher.setCapture(() => "frame");
    publisher.publish({ element: null, roadCount: 1, plan });
    x = 42;
    expect(host.__lisboaQA?.car).toBe(42);
    publisher.dispose();
    x = 78;
    expect(host.__lisboaQA?.car).toBe(78);
  });

  it("preserves another worker's capture hook and map data", () => {
    const element = fakeElement();
    const previousCapture = () => "existing";
    const host: QaHost = {
      __lisboaQA: { world: "real", captureTopDown: previousCapture },
    };
    const publisher = createDiagnosticsPublisher(host);
    const capture = () => "w13";

    publisher.setCapture(capture);
    expect(host.__lisboaQA?.captureTopDown).toBe(capture);
    publisher.publish({ element: element as unknown as HTMLElement, roadCount: 13, plan });
    expect(host.__lisboaQA?.world).toBe("real");

    publisher.dispose();
    expect(host.__lisboaQA?.captureTopDown).toBe(previousCapture);
    expect(host.__lisboaQA?.map).toBeUndefined();
    expect(host.__lisboaQA?.world).toBe("real");
  });
});
