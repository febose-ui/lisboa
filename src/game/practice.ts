import { Leash, radius } from "../gameplay/leash";
import { createLeashView } from "../gameplay/leash-view";
import { loadSculpts } from "../world/landmarks/lisbon/sculpts";
import type { GameRuntime } from "./runtime";

export function createPractice({
  scene,
  game,
  contacts,
  terrain,
  player,
  rig,
  walker,
  play,
  interiors,
  visit,
  flash,
  tr,
}: GameRuntime) {
  const leash = new Leash(
    (x, z) =>
      contacts?.deckSupport(x, z, player.state.position.y)?.height ?? terrain.getHeightAt(x, z),
    contacts?.ballSweep(radius),
  );
  let view: ReturnType<typeof createLeashView> | undefined;
  let playing = false;
  function stow() {
    if (!playing) return;
    playing = false;
    if (view) view.group.visible = false;
    game.dataset.ball = "off";
  }
  return {
    stow,
    get active() {
      return playing;
    },
    key(code: string, available: boolean) {
      if (
        !available ||
        !rig ||
        !walker ||
        play.vehicle.state.driverId ||
        play.ride ||
        play.ridingBica ||
        play.travelling ||
        interiors?.inside ||
        visit?.state.active ||
        walker.motion.action
      )
        return false;
      if (code === "KeyG") {
        if (playing) stow();
        else {
          if (!view) {
            view = createLeashView(leash);
            scene.add(view.group);
          }
          void loadSculpts("bola").then((parts) => {
            if (parts) view?.fit(parts);
          });
          leash.reset(player.state.position, player.state.heading);
          playing = true;
          flash(tr("Q kick · X recall · G put away", "Q chutar · X recolher · G guardar"));
        }
        return true;
      }
      if (!playing) return false;
      if (code === "KeyQ") leash.kick(player.state.heading);
      else if (code === "KeyX") leash.recall();
      else return false;
      return true;
    },
    step() {
      if (playing) leash.step(player.state.position, player.state.heading);
    },
    draw(available: boolean) {
      if (!playing) return;
      if (!available || walker?.motion.action) return stow();
      view?.draw(rig);
      if (game.dataset.ball !== leash.state) game.dataset.ball = leash.state;
    },
  };
}
