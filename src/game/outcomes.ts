import { actionPrompt } from "../ui/play-labels";
import type { GameRuntime } from "./runtime";
import { vehicleHitSpeed } from "./vehicle-hit";
import {
  crashInjury,
  createArrestMeter,
  nearestFacility,
  outcomeCharge,
  type Outcome,
} from "../gameplay/consequences";
import { groundLanding } from "./ground-landing";
import { parked } from "./runtime";
export function createOutcomes(runtime: GameRuntime) {
  const {
    play,
    events,
    missions,
    tr,
    flash,
    game,
    player,
    officers,
    streamer,
    chase,
    crowd,
    walker,
    motorPool,
  } = runtime;
  events.on("vehicle:impact", ({ vehicleId, severity }) => {
    if (play.motor?.id !== vehicleId || play.motor.state.driverId !== "player") return;
    missions?.injure(crashInjury(severity));
    if (play.motor.state.integrity === 0) flash(actionPrompt("wreck", tr));
  });

  const arrest = createArrestMeter();
  let outcomePending = false;
  const outcomeCard = document.createElement("section");
  outcomeCard.className = "outcome-card";
  outcomeCard.setAttribute("role", "status");
  outcomeCard.hidden = true;
  outcomeCard.innerHTML = "<h2></h2><p></p>";
  game.append(outcomeCard);
  let outcomeTimer: ReturnType<typeof setTimeout> | undefined;
  function showOutcome(kind: Outcome, place: string, charge: number) {
    outcomeCard.dataset.kind = kind;
    outcomeCard.querySelector("h2")!.textContent =
      kind === "detained" ? tr("Detained", "Detido") : tr("Hospitalised", "Hospitalizado");
    const where =
      kind === "detained"
        ? tr(`Released from ${place}`, `Libertado da ${place}`)
        : tr(`Discharged from ${place}`, `Alta do ${place}`);
    const cost =
      kind === "detained"
        ? tr(`Fine €${charge}`, `Multa €${charge}`)
        : tr(`Bill €${charge}`, `Conta €${charge}`);
    outcomeCard.querySelector("p")!.textContent = `${where} · ${cost}`;
    outcomeCard.hidden = false;
    game.dataset.outcome = kind;
    clearTimeout(outcomeTimer);
    outcomeTimer = setTimeout(() => {
      outcomeCard.hidden = true;
      delete game.dataset.outcome;
    }, 5200);
  }
  /** Custody or a hospital stay: clear the pursuit, charge, and restart on foot outside. */
  async function resolveOutcome(kind: Outcome) {
    if (outcomePending || play.travelling || !missions) return;
    outcomePending = true;
    const here =
      play.vehicle.state.driverId === "player"
        ? play.vehicle.state.position
        : player.state.position;
    const facility = nearestFacility(kind, here);
    const charge = outcomeCharge(kind, missions.snapshot.moneyEur);
    missions.failActive();
    missions.clearWanted();
    arrest.reset();
    officers?.clear();
    if (kind === "hospital") missions.revive();
    missions.charge(charge);
    play.autopilot = undefined;
    if (play.vehicle.state.driverId === "player") {
      play.vehicle.exit("player");
      play.motor?.setInputs(parked);
    }
    showOutcome(kind, facility.name, charge);
    play.travelling = true;
    try {
      await streamer.update(facility.position);
    } catch {
      flash(tr("Could not load the street", "Não foi possível carregar a rua"));
    } finally {
      play.travelling = false;
    }
    const safe = groundLanding(runtime, facility.position, 0, false);
    if (!safe) {
      outcomePending = false;
      flash(tr("No clear landing near the facility", "Sem espaço livre junto às instalações"));
      return;
    }
    play.lastStreamFocus = safe.position;
    player.teleport(safe.position, safe.heading);
    if (chase) {
      chase.yaw = safe.heading;
      chase.snap(player.state);
    }
    outcomePending = false;
  }
  events.on("player:punch", ({ position, heading }) => {
    const struck = officers?.strike(position, heading) ?? crowd?.strike(position, heading);
    if (struck) events.emit("pedestrian:struck", struck);
  });
  function checkPlayerHit() {
    if (!walker || walker.motion.action === "knockdown") return;
    const { position } = player.state;
    for (const candidate of motorPool?.values() ?? []) {
      const state = candidate.state;
      const speedMps = vehicleHitSpeed(
        position,
        state,
        candidate.spec.halfExtents,
        candidate.spec.rideHeight,
      );
      if (!speedMps || !walker.knockDown(state.velocity)) continue;
      events.emit("player:vehicle-hit", { vehicleId: state.id, position, speedMps });
      break;
    }
  }

  return {
    arrest,
    resolveOutcome,
    checkPlayerHit,
    get pending() {
      return outcomePending;
    },
  };
}
