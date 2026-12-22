/**
 * Lets finished tiles into the world one per frame while the game is running.
 * Loading and fast travel open the gate, because nobody is watching a frame.
 */
export function createTileTurns() {
  const waiting: { readonly signal: AbortSignal; readonly enter: () => void }[] = [];
  let open = true;
  return {
    get open() {
      return open;
    },
    set open(next: boolean) {
      open = next;
      if (open) for (const { enter } of waiting.splice(0)) enter();
    },
    /** Resolves when a tile may join. A cancelled tile never costs a turn. */
    wait(signal: AbortSignal): Promise<void> {
      if (open || signal.aborted) return Promise.resolve();
      return new Promise((enter) => waiting.push({ signal, enter }));
    },
    /** Call once a frame. */
    next() {
      for (let turn = waiting.shift(); turn; turn = waiting.shift()) {
        turn.enter();
        if (!turn.signal.aborted) return;
      }
    },
  };
}
