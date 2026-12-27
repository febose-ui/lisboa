import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";
import { repairCost } from "../gameplay/garages";
import { needsRepair } from "./vehicle-gunfire";
import {
  entryRefusal,
  interiorActions,
  type InteriorActionId,
  type InteriorPlace,
  orderCoffee,
  sleep as sleepUntil,
} from "../gameplay/interiors";

export function createInteriorActions(
  runtime: GameRuntime,
  shopAction?: (id: InteriorActionId) => void,
) {
  const {
    play,
    interiors,
    police,
    flash,
    tr,
    player,
    rig,
    playerMesh,
    groundHeight,
    chase,
    missions,
    clock,
    garageService,
  } = runtime;
  /** Repaint garages (R7 C10): out of sight, a paid repaint clears the heat. */
  function repaintGarage(
    delta: number,
    position: Vec3,
    driving: boolean,
    speedMps: number,
    observed: boolean,
  ) {
    if (!garageService || !missions) return;
    const event = garageService.update(
      delta,
      {
        position,
        driving,
        speedMps,
        observed,
        wantedLevel: police?.state.level ?? 0,
        moneyEur: missions.snapshot.moneyEur,
        damaged: Boolean(play.motor && needsRepair(play.motor, play.motorVisual)),
      },
      play.motorVisual?.paintColour?.(),
    );
    // The crew drives the car inside while they work (R7 C12).
    const inGarage = interiors?.inside?.place.kind === "garage";
    if (interiors && !interiors.busy) {
      if (event.kind === "working" && !inGarage && play.motorVisual) {
        const bay = interiors.places.find(({ id }) => id === event.garage.id);
        if (bay) interiors.enter(bay, [play.motorVisual.group]);
      } else if (inGarage && event.kind !== "working") interiors.leave();
    }
    if (event.kind === "none") return;
    const name = event.garage.name;
    if (event.kind === "hint") {
      const wanted = (police?.state.level ?? 0) > 0;
      const cost = wanted ? event.garage.costEur : repairCost(event.garage);
      flash(
        event.reason === "watched"
          ? tr(`${name}: not while the police can see you`, `${name}: não com a polícia a ver`)
          : event.reason === "money"
            ? wanted
              ? tr(`${name}: a repaint costs €${cost}`, `${name}: a pintura custa ${cost} €`)
              : tr(`${name}: repairs cost €${cost}`, `${name}: a reparação custa ${cost} €`)
            : event.reason === "slow"
              ? tr(`${name}: stop in the doorway`, `${name}: pare à porta`)
              : tr(
                  `${name} · repairs, and repaints for cars the police are after`,
                  `${name} · repara carros e pinta os que a polícia procura`,
                ),
      );
    } else if (event.kind === "working") {
      const percent = Math.round(event.progress * 100);
      flash(
        police?.state.level
          ? tr(`${name}: repainting… ${percent}%`, `${name}: a pintar… ${percent}%`)
          : tr(`${name}: repairing… ${percent}%`, `${name}: a reparar… ${percent}%`),
      );
    } else if (event.kind === "repaired") {
      missions.charge(event.costEur);
      play.motor?.repair();
      missions.autosave();
      flash(tr(`Repaired · −€${event.costEur}`, `Reparado · −${event.costEur} €`));
    } else {
      play.motor?.repair();
      missions.charge(event.costEur);
      missions.clearWanted();
      play.motorVisual?.setPaint?.(event.colour);
      missions.setStat("garage:repaints", (missions.stat("garage:repaints") ?? 0) + 1);
      missions.autosave();
      flash(
        tr(
          `Repainted · −€${event.costEur} · the police lost the description`,
          `Pintado · −${event.costEur} € · a polícia perdeu a descrição`,
        ),
      );
    }
  }
  /** Tries the door at `place`: the rules may keep it shut (R7 C12). */
  function enterPlace(place: InteriorPlace) {
    if (!interiors) return;
    const refusal = entryRefusal(place.kind, {
      driving: play.vehicle.state.driverId === "player",
      observed: play.observedNow,
      wantedLevel: police?.state.level ?? 0,
    });
    if (refusal) {
      flash(
        refusal === "watched"
          ? tr("Not with the police watching", "Não com a polícia a ver")
          : refusal === "wanted"
            ? tr(
                `${place.name} will not serve you while you are wanted`,
                `${place.name} não o serve enquanto for procurado`,
              )
            : tr("Leave the car first", "Saia do carro primeiro"),
      );
      return;
    }
    // Stand still at the door, so the figure inside is at rest.
    player.teleport(player.state.position, player.state.heading);
    interiors.enter(place, rig ? [rig.group] : [playerMesh]);
  }
  function leavePlace() {
    const place = interiors?.inside?.place;
    if (!interiors || !place) return;
    interiors.leave(() => {
      const x = place.door.x - Math.sin(place.heading) * 0.8;
      const z = place.door.z - Math.cos(place.heading) * 0.8;
      player.teleport(
        { x, y: groundHeight({ x, y: player.state.position.y, z }), z },
        place.heading,
      );
      if (chase) chase.yaw = place.heading;
    });
  }
  function interiorAction(id: InteriorActionId) {
    if (!interiors || !missions) return;
    if (id === "sleep") {
      interiors.blink(() => {
        const rest = sleepUntil(clock.state.timeOfDay);
        clock.setTimeOfDay(rest.wakeHour);
        missions.revive();
        if (rest.clearHeat) missions.clearWanted();
        const saved = missions.saveGame();
        const time = `${String(rest.wakeHour).padStart(2, "0")}:00`;
        flash(
          saved
            ? tr(`Slept until ${time} · game saved`, `Dormiu até às ${time} · jogo guardado`)
            : tr(`Slept until ${time}`, `Dormiu até às ${time}`),
        );
      });
    } else if (id === "coffee") {
      const order = orderCoffee(missions.snapshot.moneyEur, missions.health);
      if (order.ok) {
        missions.charge(order.costEur);
        missions.heal(order.heal);
        flash(tr(`A bica · +${order.heal} health`, `Uma bica · +${order.heal} de saúde`));
      } else
        flash(
          order.reason === "money"
            ? tr("Not enough for a coffee", "Não chega para um café")
            : tr("You are fine for now", "Está bem por agora"),
        );
    } else if (id === "jobs") {
      const title = missions.startNextJob();
      flash(
        title
          ? tr(`Job taken · ${title}`, `Trabalho aceite · ${title}`)
          : missions.snapshot.mission.status === "active"
            ? tr("Finish the current job first", "Termine primeiro o trabalho atual")
            : tr("No jobs left on the board", "Não há mais trabalhos no quadro"),
      );
    } else shopAction?.(id);
  }
  /** F at a door goes in; inside, F leaves and 1 or 2 picks an action. True when the key was used. */
  function interiorKey(code: string) {
    const visit = runtime.visit;
    if (visit?.state.active) {
      if (code === "KeyF") visit.interact(player.state.position, player.state.heading);
      return code !== "KeyR" && code !== "KeyZ";
    }
    if (!interiors) return false;
    const inside = interiors.inside;
    if (interiors.busy) return Boolean(inside) || code === "KeyF";
    if (inside) {
      if (inside.place.kind !== "garage") {
        if (code === "KeyF") leavePlace();
        const action = interiorActions(inside.place.kind).find(({ key }) => key === code);
        if (action) interiorAction(action.id);
      }
      // Indoors only the radio and the pause menu work.
      return code !== "KeyR";
    }
    if (code !== "KeyF" || play.vehicle.state.driverId || play.ride || play.ridingBica)
      return false;
    if (!play.travelling && visit?.interact(player.state.position, player.state.heading))
      return true;
    const place = interiors.nearby(player.state.position);
    if (!place) return false;
    enterPlace(place);
    return true;
  }

  return { interiorKey, repaintGarage };
}
