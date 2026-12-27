import type { WebGLRenderer } from "three";

type Program = NonNullable<WebGLRenderer["info"]["programs"]>[number] & { usedTimes: number };

/** Three deletes a program with its last material, so the last van or signal
 * to leave makes the next one compile and link again on arrival. Hold one
 * extra reference to each variant, up to a limit that leaves the program
 * budget room for materials still to come. */
export function createProgramRetention(renderer: WebGLRenderer, limit = 128) {
  const kept = new WeakSet<Program>();
  let count = 0;
  return {
    update() {
      const programs = (renderer.info.programs ?? []) as Program[];
      for (let i = 0; i < programs.length && count < limit; i++) {
        const program = programs[i]!;
        if (kept.has(program)) continue;
        kept.add(program);
        program.usedTimes++;
        count++;
      }
    },
    get count() {
      return count;
    },
  };
}
