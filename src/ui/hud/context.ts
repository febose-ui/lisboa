import { districtAt } from "../../world/districts";
import type { GameRuntime } from "../../game/runtime";
import type { Vec3 } from "../../contracts";
import "./player.css";

export function createHudContext(
  { game, real, streamed, landmarks, play }: GameRuntime,
  position: () => Vec3,
) {
  const location = game.querySelector<HTMLElement>(".location");
  const label = location?.querySelector("span");
  let next = 0;
  let linger = 0;
  let firstWalk = 8;
  let firstDrive = 8;
  return {
    district(dt: number) {
      if (!real || !streamed || !label || !location) return;
      next -= dt;
      if (!play.qaFrozen) linger -= dt;
      if (next <= 0) {
        next = 0.5;
        const actor = position();
        const district = districtAt(actor);
        const where = play.ride?.label ?? landmarks?.nearest(actor, 120) ?? district.name;
        const text =
          where === "Almada"
            ? "Almada"
            : `${where}, ${district.id === "almada" || where === "Cristo Rei" ? "Almada" : "Lisboa"}`;
        if (label.textContent !== text || game.dataset.district !== district.id) {
          label.textContent = text;
          game.dataset.district = district.id;
          linger = 5;
        }
      }
      const faded = linger <= 0;
      if (location.hidden !== faded) location.hidden = faded;
    },
    showHints(dt: number, driving: boolean, urgent: boolean) {
      if (!real || urgent) return true;
      if (!play.qaFrozen) {
        if (driving) firstDrive -= dt;
        else firstWalk -= dt;
      }
      return (driving ? firstDrive : firstWalk) > 0;
    },
  };
}
