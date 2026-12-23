import { describe, expect, it } from "vitest";
import type { ChunkId } from "../../contracts";
import { encodeRoadworks, parseRoadworks } from "./roadworks";

describe("roadworks encoding", () => {
  it("round-trips graded heights and deck profiles", async () => {
    const size = 5;
    const changes = new Int16Array(size * size);
    for (let index = 0; index < changes.length; index += 1) {
      changes[index] = index % 3 === 0 ? (index % 7) * 12 - 30 : 0;
    }
    const encoded = encodeRoadworks([
      {
        id: "0,0" as ChunkId,
        changes,
        decks: [{ road: 2, from: 1.25, to: 2.5 }],
      },
    ]);
    const parsed = await parseRoadworks(encoded);
    const tile = parsed.tile("0,0" as ChunkId);
    expect(tile?.changes).toEqual(changes);
    expect(tile?.decks).toEqual([{ road: 2, from: 1.25, to: 2.5 }]);
    expect(parsed.tile("1,0" as ChunkId)).toBeUndefined();
  });
});
