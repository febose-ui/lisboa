import type { EventBus, Mission, MissionState, MissionSystem } from "../contracts";

export function createMissionSystem(events: EventBus): MissionSystem {
  let state: MissionState = { status: "inactive" };
  let active: Mission | undefined;

  function change(next: MissionState) {
    state = next;
    events.emit("mission:change", state);
  }

  return {
    get state() {
      return state;
    },
    start(mission) {
      if (active || mission.objectives.length === 0) return false;
      active = mission;
      change({ status: "active", missionId: mission.id, objectiveIndex: 0 });
      return true;
    },
    completeObjective(id) {
      if (
        !active ||
        state.status !== "active" ||
        active.objectives[state.objectiveIndex]?.id !== id
      ) {
        return false;
      }
      const objectiveIndex = state.objectiveIndex + 1;
      if (objectiveIndex === active.objectives.length) {
        active = undefined;
        change({ status: "completed", missionId: state.missionId });
      } else {
        change({ ...state, objectiveIndex });
      }
      return true;
    },
    fail() {
      if (!active) return false;
      const missionId = active.id;
      active = undefined;
      change({ status: "failed", missionId });
      return true;
    },
  };
}
