import type { GameClock } from "../contracts";

/** The selector describes the current part of the day. Choosing a preset moves the
 * clock there, but updating the label must never round a live or URL-supplied time. */
export function timePreset(hour: number) {
  const local = ((hour % 24) + 24) % 24;
  if (local < 6 || local >= 22) return "23";
  if (local < 12) return "8";
  return local < 19 ? "15" : "20.5";
}

export function configureTimeMode(
  real: boolean,
  search: URLSearchParams,
  clock: GameClock,
  select = document.querySelector<HTMLSelectElement>("#time-mode"),
) {
  const hour = search.get("hour")?.trim();
  if (real && hour && Number.isFinite(Number(hour))) clock.setTimeOfDay(Number(hour));
  function sync() {
    if (!real || !select) return;
    const value = timePreset(clock.state.timeOfDay);
    if (select.value !== value) select.value = value;
  }
  if (real && select) {
    select.hidden = false;
    select.addEventListener("change", () => clock.setTimeOfDay(Number(select.value)));
    sync();
  }
  return sync;
}
