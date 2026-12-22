import { describe, expect, it } from "vitest";
import { createTileTurns } from "./tile-turns";

const live = () => new AbortController().signal;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("tile turns", () => {
  it("lets every tile straight in while loading", async () => {
    const turns = createTileTurns();
    await Promise.all([turns.wait(live()), turns.wait(live())]);
  });

  it("lets one tile in per frame while playing, in order", async () => {
    const turns = createTileTurns();
    turns.open = false;
    const entered: number[] = [];
    for (const tile of [1, 2, 3]) void turns.wait(live()).then(() => entered.push(tile));
    await settled();
    expect(entered).toEqual([]);
    turns.next();
    await settled();
    expect(entered).toEqual([1]);
    turns.next();
    await settled();
    expect(entered).toEqual([1, 2]);
  });

  it("does not spend a frame on a tile that was cancelled", async () => {
    const turns = createTileTurns();
    turns.open = false;
    const cancelled = new AbortController();
    const entered: string[] = [];
    void turns.wait(cancelled.signal).then(() => entered.push("cancelled"));
    void turns.wait(live()).then(() => entered.push("wanted"));
    cancelled.abort();
    turns.next();
    await settled();
    expect(entered).toEqual(["cancelled", "wanted"]);
  });

  it("releases everything that waits when fast travel opens the gate", async () => {
    const turns = createTileTurns();
    turns.open = false;
    const waiting = Promise.all([turns.wait(live()), turns.wait(live())]);
    turns.open = true;
    await waiting;
  });
});
