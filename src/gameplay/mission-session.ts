import { missionRule, type MissionFrame } from "./lisbon-story";
import type { GameplaySystem } from "./runtime";

/** Stage changes of the running mission: its alert, and the checkpoint a retry returns to. */
export function createMissionSession(system: GameplaySystem) {
  let stage = "";
  let checkpoint: { missionId: string; frame: MissionFrame; save: string } | undefined;
  /** A loaded or retried stage has already raised its alert. */
  let resumed = false;

  function restart() {
    stage = "";
    resumed = false;
    checkpoint = undefined;
  }

  return {
    /** Before a mission started from its first stage. */
    begin: restart,
    /** After a save was loaded into the system. */
    loaded() {
      restart();
      resumed = system.state.status === "active";
    },
    /** True when the frame opened or closed a stage, which is when to autosave. */
    enter(frame: MissionFrame) {
      const { missionId, objective, wanted } = system.snapshot;
      const next = missionId && objective ? `${missionId}/${objective.id}` : "";
      if (next === stage) return false;
      stage = next;
      if (missionId && objective) {
        const { alert } = missionRule(missionId, objective.id);
        if (!resumed && alert && wanted.heat < alert) system.reportCrime(alert - wanted.heat);
        const driving = frame.mode === "drive" || frame.mode === "taxi" || frame.mode === "tuktuk";
        if (driving || frame.mode === "walk")
          checkpoint = {
            missionId,
            frame: driving ? { ...frame, mode: "drive" } : frame,
            save: system.serializeSave(),
          };
      }
      resumed = false;
      return true;
    },
    /** Where a retry of the mission that just failed puts the player. */
    get checkpoint() {
      const { status } = system.state;
      return status === "failed" && checkpoint?.missionId === system.snapshot.missionId
        ? checkpoint.frame
        : undefined;
    },
    /** Reopens the checkpoint's stage once the player is back in place. */
    resume() {
      if (!checkpoint || !system.retry(checkpoint.save)) return false;
      stage = "";
      resumed = true;
      return true;
    },
  };
}
