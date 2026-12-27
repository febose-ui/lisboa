import { describe, expect, it } from "vitest";
import type { Mission, MissionObjective } from "../contracts";
import { createMissionBriefs } from "./fixtures";
import { LISBON_JOBS } from "./lisbon-jobs";
import { LISBON_STORY, missionRule, type MissionFrame, updateStoryObjective } from "./lisbon-story";
import { choiceKey, resolveStory, STORY_CHOICES } from "./low-tide";
import { createMissionSession } from "./mission-session";
import { createGameplaySystem } from "./runtime";

const STEP = 1 / 60;
const missions: readonly Mission[] = [
  ...LISBON_STORY.map(({ mission }) => mission),
  ...LISBON_JOBS.map(({ mission }) => mission),
  ...createMissionBriefs().map(({ mission }) => mission),
];

/** Every mission as it can be played: a chapter with a choice counts once per route. */
const routes = missions.flatMap((mission) =>
  STORY_CHOICES[mission.id]
    ? [0, 1].map((choice) => ({ mission, stats: { [choiceKey(mission.id)]: choice } }))
    : mission.id === "morning-edition"
      ? [0, 1, 2, 3].map((n) => ({
          mission,
          stats: {
            [choiceKey("ink-or-ash")]: n & 1,
            [choiceKey("behind-the-shutters")]: n >> 1,
          },
        }))
      : [{ mission, stats: {} }],
);

function play(stats: Readonly<Record<string, number>> = {}) {
  const system = createGameplaySystem({
    missions,
    resolveMission: resolveStory,
    wanted: { cooloffSeconds: 9 },
  });
  for (const [key, value] of Object.entries(stats)) system.setStat(key, value);
  return { system, session: createMissionSession(system) };
}
type Game = ReturnType<typeof play>;

/** What a player who follows the objective text would be doing at the marker. */
function arrive(missionId: string, objective: MissionObjective): MissionFrame {
  const { requirement, destination, heightToleranceM } = missionRule(missionId, objective.id);
  const vehicles = ["drive", "taxi", "tuktuk", "tram", "ferry"] as const;
  return {
    position: objective.position,
    heading: 0,
    mode: vehicles.find((mode) => mode === requirement) ?? "walk",
    destination,
    covering: requirement === "cover",
    sprinting: false,
    onDeck: heightToleranceM !== undefined,
  };
}
const away: MissionFrame = { position: { x: 9000, y: 0, z: 9000 }, heading: 0, mode: "walk" };

/** One frame of the game, in the order the city runs it. */
function tick({ system, session }: Game, frame: MissionFrame, seconds = STEP) {
  const step = system.step(seconds);
  session.enter(frame);
  updateStoryObjective(system, frame);
  session.enter(frame);
  return step;
}
/** Shakes off any search, then does what the current objective asks. */
function clearStage(game: Game) {
  const { system } = game;
  const id = system.snapshot.missionId!;
  const objective = system.currentObjective!;
  for (let i = 0; i < 60 * 60 && system.wanted.level > 0; i++) tick(game, away);
  expect(system.currentObjective?.id, "time to lose the police").toBe(objective.id);
  const frame = arrive(id, objective);
  tick(game, frame);
  if (objective.type === "photograph") {
    expect(system.currentObjective?.id).toBe(objective.id);
    system.takePhoto(objective.targetId);
    game.session.enter(frame);
  }
}
function start(game: Game, id: string) {
  expect(game.system.startById(id)).toBe(true);
  game.session.begin();
  tick(game, away);
}
function reach(game: Game, id: string, index: number) {
  start(game, id);
  while (game.system.snapshot.objectiveIndex < index) clearStage(game);
  tick(game, away);
}

describe("every mission, a stage at a time", () => {
  it("covers all 29 missions and the five extra routes the choices open", () => {
    expect(missions).toHaveLength(29);
    expect(routes).toHaveLength(34);
    expect(new Set(missions.map(({ id }) => id)).size).toBe(29);
  });

  for (const { mission, stats } of routes) {
    const label = `${mission.id}${Object.values(stats).length ? ` ${Object.values(stats).join("")}` : ""}`;
    const stages = resolveStory(mission, new Map(Object.entries(stats))).objectives;

    it(`${label} completes, pays once and can be replayed`, () => {
      const game = play(stats);
      const { system } = game;
      const pay = resolveStory(mission, system.stats).rewardEur;
      for (const round of [1, 2]) {
        start(game, mission.id);
        for (const objective of stages) {
          expect(system.currentObjective).toEqual(objective);
          clearStage(game);
        }
        expect(system.state, `round ${round}`).toEqual({
          status: "completed",
          missionId: mission.id,
        });
        expect(system.snapshot.moneyEur).toBe(pay);
      }
    });

    for (const [index, objective] of stages.entries()) {
      // Nobody can be put back aboard a tram or a ferry: a stage that begins there
      // is retried from the last one that began on the street.
      const ridden = (n: number) =>
        ["tram", "ferry"].includes(arrive(mission.id, stages[n - 1]!).mode);
      let back = index;
      while (back > 0 && ridden(back)) back--;
      it(`${label} / ${objective.id} fails, retries, saves and resumes`, () => {
        const causes: ((game: Game) => void)[] = [
          ({ system }) => void system.fail(),
          ({ system }) => void system.damage(100),
          ...(objective.timeLimitSeconds
            ? [(game: Game) => void tick(game, away, objective.timeLimitSeconds)]
            : []),
        ];
        for (const cause of causes) {
          const game = play(stats);
          const { system, session } = game;
          reach(game, mission.id, index);
          const staged = system.snapshot;
          expect(staged.objective).toEqual(objective);
          system.collect("found-on-the-way", 20);
          system.setStat("heat:baixa", 0.4);
          cause(game);
          expect(system.state).toEqual({ status: "failed", missionId: mission.id });
          expect(system.snapshot.failedMissionIds).toEqual([mission.id]);
          // A hospital stay or an arrest: health back, the bill paid.
          system.heal(100);
          system.addMoney(-5);
          const wallet = system.snapshot.moneyEur;

          expect(session.checkpoint).toBeDefined();
          expect(session.resume()).toBe(true);
          expect(system.snapshot).toMatchObject({
            objectiveIndex: back,
            objective: stages[back],
            moneyEur: wallet,
            collectibleIds: ["found-on-the-way"],
            health: 100,
          });
          expect(system.stat("heat:baixa")).toBe(0.4);
          const limit = stages[back]!.timeLimitSeconds;
          if (limit === undefined) expect(system.snapshot.objectiveRemainingSeconds).toBeNull();
          else expect(system.snapshot.objectiveRemainingSeconds).toBeGreaterThan(limit - 1);
          while (system.state.status === "active") clearStage(game);
          expect(system.state.status).toBe("completed");
          expect(system.snapshot.failedMissionIds).toEqual([]);
        }

        const before = play(stats);
        reach(before, mission.id, index);
        const text = before.system.serializeSave();
        const after = play();
        const loaded = after.system.load(text);
        expect(loaded).toEqual({ ok: true, errors: [], warnings: [] });
        after.session.loaded();
        expect(after.system.snapshot).toEqual(before.system.snapshot);
        tick(after, away);
        while (after.system.state.status === "active") clearStage(after);
        expect(after.system.state.status).toBe("completed");
      });
    }
  }
});

describe("mission sessions", () => {
  it("raises a stage's alert once, not again when a save made after the escape is loaded", () => {
    const game = play();
    reach(game, "baixa-getaway", 1);
    expect(game.system.wanted.level).toBe(3);
    for (let i = 0; i < 60 * 25; i++) tick(game, away);
    expect(game.system.wanted.level).toBe(0);
    const save = game.system.serializeSave();
    const resumed = play();
    resumed.system.load(save);
    resumed.session.loaded();
    tick(resumed, away);
    expect(resumed.system.wanted.level).toBe(0);
    // The next mission still brings its own.
    resumed.system.fail();
    start(resumed, "the-open-ledger");
    clearStage(resumed);
    expect(resumed.system.wanted.level).toBeGreaterThan(0);
  });

  it("keeps a checkpoint for a tour started at the wheel of the tuk-tuk", () => {
    const game = play();
    game.system.startById("fare-tuktuk-graca");
    game.session.begin();
    const { position } = game.system.currentObjective!;
    tick(game, { position, heading: 1, mode: "tuktuk" });
    expect(game.system.snapshot.objectiveIndex).toBe(1);
    game.system.fail();
    expect(game.session.checkpoint).toMatchObject({ position, mode: "drive" });
    expect(game.session.resume()).toBe(true);
    expect(game.system.snapshot.objectiveIndex).toBe(1);
  });

  it("offers no retry for another mission or before anything has started", () => {
    const game = play();
    expect(game.session.checkpoint).toBeUndefined();
    expect(game.session.resume()).toBe(false);
    start(game, "dispatch-at-dawn");
    game.system.fail();
    game.session.begin();
    expect(game.session.checkpoint).toBeUndefined();
  });

  it("makes the bridge chase a chase", () => {
    const game = play();
    start(game, "chase-ponte-25-abril");
    expect(game.system.wanted.level).toBe(2);
    const bridgehead = arrive("chase-ponte-25-abril", game.system.currentObjective!);
    tick(game, bridgehead);
    expect(game.system.snapshot.objectiveIndex).toBe(0);
    clearStage(game);
    expect(game.system.snapshot.objectiveIndex).toBe(1);
  });

  it("says why a mission failed", () => {
    const game = play();
    reach(game, "dispatch-at-dawn", 1);
    expect(tick(game, away, 220)).toEqual({
      kind: "mission-failed",
      missionId: "dispatch-at-dawn",
      reason: "timeout",
    });
  });
});
