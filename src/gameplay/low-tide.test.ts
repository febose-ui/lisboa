import { describe, expect, it } from "vitest";
import { choiceKey, LOW_TIDE, resolveStory, storyLocks } from "./low-tide";
import { LISBON_STORY, updateStoryObjective } from "./lisbon-story";
import { createGameplaySystem } from "./runtime";

const story = LISBON_STORY.map(({ mission }) => mission);
const game = () => createGameplaySystem({ missions: story, resolveMission: resolveStory });

describe("Low Tide routes", () => {
  it("offers a new first chapter to returning players and gates each sequel independently", () => {
    const locks = storyLocks(story);
    expect(story.filter((m) => !locks.has(m.id)).map((m) => m.id)).toEqual([
      "dispatch-at-dawn",
      "a-new-coat",
      "carbon-copy",
    ]);
    for (let i = 1; i < LOW_TIDE.length; i++)
      expect(locks.get(LOW_TIDE[i]!.mission.id)?.id).toBe(LOW_TIDE[i - 1]!.mission.id);
  });
  for (const sealed of [0, 1])
    for (const sold of [0, 1]) {
      it(`persists the selected handoffs and their finale for sealed=${sealed}, sold=${sold}`, () => {
        const session = game();
        session.setStat(choiceKey("ink-or-ash"), sealed);
        session.setStat(choiceKey("behind-the-shutters"), sold);
        expect(session.startById("morning-edition")).toBe(true);
        const witness = session.currentObjective!;
        expect(session.updatePosition(witness.position).kind).toBe("objective-complete");
        const save = session.serializeSave();
        const restored = game();
        restored.setStat(choiceKey("ink-or-ash"), 1 - sealed);
        restored.setStat(choiceKey("behind-the-shutters"), 1 - sold);
        expect(restored.load(save).ok).toBe(true);
        expect(restored.stat(choiceKey("ink-or-ash"))).toBe(sealed);
        expect(restored.stat(choiceKey("behind-the-shutters"))).toBe(sold);
        expect(restored.currentObjective!.position.x < -2000).toBe(!!sold);
        restored.updatePosition(restored.currentObjective!.position);
        expect(restored.currentObjective!.position.x < -5000).toBe(!!sealed);
        const final = restored.updatePosition(restored.currentObjective!.position);
        expect(final).toMatchObject({
          kind: "mission-complete",
          rewardGranted: true,
          rewardEur: sold ? 250 : 345,
        });
        restored.startById("morning-edition");
        for (const objective of restored.activeMission!.objectives)
          restored.updatePosition(objective.position);
        expect(restored.snapshot.moneyEur).toBe(sold ? 250 : 345);
      });
    }
  it("requires a real crossing to identify the moving launch", () => {
    const session = game();
    session.startById("parallel-wake");
    session.updatePosition(session.currentObjective!.position);
    session.updatePosition(session.currentObjective!.position);
    const target = session.currentObjective!;
    const wrong = {
      position: target.position,
      heading: Math.PI,
      mode: "walk" as const,
      destination: "cacilhas",
    };
    updateStoryObjective(session, wrong);
    expect(session.takePhoto(target.targetId).kind).toBe("none");
    updateStoryObjective(session, { ...wrong, mode: "ferry", destination: "barreiro" });
    expect(session.takePhoto(target.targetId).kind).toBe("none");
    updateStoryObjective(session, { ...wrong, mode: "ferry" });
    expect(session.takePhoto(target.targetId).kind).toBe("objective-complete");
  });
  it("selecting a different route in a new game does not mutate the mission registry", () => {
    const session = game();
    session.setStat(choiceKey("behind-the-shutters"), 1);
    expect(session.startById("behind-the-shutters")).toBe(true);
    expect(session.activeMission?.rewardEur).toBe(215);
    session.reset();
    expect(session.startById("behind-the-shutters")).toBe(true);
    expect(session.activeMission?.rewardEur).toBe(155);
  });
});
