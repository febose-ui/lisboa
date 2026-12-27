/** Installed by Playwright inside the dev build. Keep raw RAF intervals in
 * the page and collect once per minute, without interrupting GPU submission. */
export function monitorCity(duration) {
  const qa = window.__lisboaQA;
  const game = document.querySelector("#game");
  const started = performance.now();
  const minutes = [];
  let previous,
    previousFrame,
    draws = 0,
    triangles = 0;
  let visible = [],
    covered = [];
  const fronts = ["clear", "haze", "rain", "storm", "fog", "clear"];
  let front = -1,
    dayHours = 0,
    lastHour = qa.hour;
  qa.resetProfile();
  function sample(now) {
    const elapsed = now - started;
    const hour = qa.hour;
    dayHours += (hour - lastHour + 24) % 24;
    lastHour = hour;
    const frame = game.dataset.frame;
    if (frame !== previousFrame) {
      const veiled = game.querySelector(".travel-veil:not(.arrived)");
      if (previous !== undefined && !window.soakProbe)
        (veiled ? covered : visible).push(+(now - previous).toFixed(3));
      previous = window.soakProbe ? undefined : now;
      previousFrame = frame;
      const work = qa.frameWork();
      draws = Math.max(draws, work.calls);
      triangles = Math.max(triangles, work.triangles);
    }
    const index = Math.min(fronts.length - 1, Math.floor((elapsed / duration) * fronts.length));
    if (index >= 0 && index !== front) {
      qa.setWeather(fronts[index]);
      front = index;
    }
    if (elapsed >= (minutes.length + 1) * 60000) {
      const { profile, memory, programs, programRegistry } = qa.rendererInfo();
      minutes.push({
        minute: minutes.length + 1,
        elapsed,
        dayHours,
        hour: qa.hour,
        front: fronts[front],
        visible,
        covered,
        draws: Math.max(draws, profile.peakDraws.draws),
        triangles,
        quality: game.dataset.graphics,
        cpu: qa.cpuSummary(),
        profile,
        ...memory,
        rendererPrograms: programs,
        latePrograms: programRegistry?.late.length,
        heapMiB: performance.memory?.usedJSHeapSize / 1048576,
      });
      visible = [];
      covered = [];
      draws = triangles = 0;
      qa.resetProfile();
    }
    if (elapsed < duration) requestAnimationFrame(sample);
  }
  window.soakMinutes = minutes;
  requestAnimationFrame(sample);
}
