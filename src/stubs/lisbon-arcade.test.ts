import { BoxGeometry, BufferGeometry, BufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import { assignPaneRooms } from "./lisbon-arcade";

const roomsOf = (geometry: BufferGeometry) => {
  const rooms = assignPaneRooms(geometry).getAttribute("arcadeRoom");
  return Array.from({ length: rooms.count }, (_, index) => rooms.getX(index));
};

describe("sculpted arcade lighting", () => {
  it("keeps each tall pane or fanlight in one room", () => {
    const front = new BoxGeometry(1, 2.62, 0.02).translate(0, 8.83, -0.3);
    expect(new Set(roomsOf(front))).toEqual(new Set([2]));
    const fanlight = new BoxGeometry(1.86, 0.98, 0.03).translate(0, 3.42, -2.8);
    expect(new Set(roomsOf(fanlight))).toEqual(new Set([10]));
  });

  it("gives a pane straddling a storey threshold one room instead of two", () => {
    const source = new BufferGeometry();
    const vertices = new Float32Array([
      -0.5, 7.52, -0.3, 0.5, 7.52, -0.3, 0.5, 10.14, -0.3, -0.5, 7.52, -0.3, 0.5, 10.14, -0.3, -0.5,
      10.14, -0.3,
    ]);
    source.setAttribute("position", new BufferAttribute(vertices, 3));
    expect(roomsOf(source)).toEqual([2, 2, 2, 2, 2, 2]);
  });
});
