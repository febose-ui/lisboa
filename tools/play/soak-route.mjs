import { stops } from "./travel-stops.mjs";

async function ride(page, ferry) {
  await page.evaluate(async (ferry) => {
    const qa = window.__lisboaQA;
    if (ferry) {
      await qa.teleport(-801, 326, 0);
      if (!(await qa.advanceTransit("ferry-cacilhas", "cais-do-sodre", "cacilhas")))
        throw Error("Ferry missing");
    } else {
      const { position, heading } = await qa.advanceTransit("tram-28e", "calhariz", "martim-moniz");
      await qa.teleport(
        position.x + Math.cos(heading) * 6.3,
        position.z - Math.sin(heading) * 6.3,
        heading,
      );
    }
  }, ferry);
  await page.waitForFunction(() => window.__lisboaQA.transit.offer);
  await page.keyboard.press("KeyF", { delay: 100 });
  await page.waitForFunction(
    (label) => window.__lisboaQA.transit.ride?.label.includes(label),
    ferry ? "Ferry" : "28",
  );
  const start = await page.evaluate(() => window.__lisboaQA.transit.ride);
  await page.waitForFunction(
    ({ start, ferry }) => {
      const ride = window.__lisboaQA.transit.ride;
      return ride && Math.hypot(ride.x - start.x, ride.z - start.z) > (ferry ? 1000 : 10);
    },
    { start, ferry },
    { timeout: 420000 },
  );
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.canAlight, null, {
    timeout: 420000,
  });
  await page.keyboard.press("KeyF", { delay: 100 });
  await page.waitForFunction(() => !window.__lisboaQA.transit.ride);
}

async function drive(page, points, offset) {
  await page.evaluate(({ points, offset }) => window.__lisboaQA.autopilot(points, 16, offset), {
    points,
    offset,
  });
  try {
    await page.waitForFunction(
      ({ last, count }) => {
        const qa = window.__lisboaQA;
        if (qa.car.integrity <= 0 || qa.autopilotIndex < 0) throw Error("Drive interrupted");
        return (
          qa.autopilotIndex >= count - 2 && Math.hypot(qa.car.x - last.x, qa.car.z - last.z) < 24
        );
      },
      { last: points.at(-1), count: points.length },
      { timeout: 780000, polling: 500 },
    );
  } finally {
    await page.evaluate(() => window.__lisboaQA.autopilot(null));
  }
}

/** Samples what the renderer and heap hold back on foot in Praça. Garbage is
 * collected first: uncollected memory depends on timing, not on the game. The
 * frame monitor skips that pause, because the probe causes it. */
export async function homeReturn(page, settleMs = 4000) {
  await page.waitForTimeout(settleMs);
  const session = await page.context().newCDPSession(page);
  await page.evaluate(() => (window.soakProbe = true));
  await session.send("HeapProfiler.collectGarbage");
  await session.detach();
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.soakProbe = false;
    const qa = window.__lisboaQA;
    const { memory, programs, profile } = qa.rendererInfo();
    return {
      ...memory,
      heapMiB: performance.memory.usedJSHeapSize / 1048576,
      programs,
      cars: qa.trafficVehicles.length,
      chunks: qa.streaming.loaded,
      hour: qa.hour,
      resources: profile.resources,
    };
  });
}

export async function cityLoop(page, route, report, expired) {
  const stage = async (name, run) => {
    if (expired()) return;
    console.log("Starting", name);
    try {
      await run();
      if (!expired()) report.completed.push(name);
    } catch (error) {
      if (!expired()) report.errors.push(name + " " + error.message);
    }
  };
  const transfer = async (x, z, heading = 0, drive = false) => {
    await page.evaluate((args) => window.__lisboaQA.teleport(...args), [x, z, heading, drive]);
    if ((await page.getAttribute("#game", "data-travel-reveal")) !== "stable")
      report.errors.push("Unstable travel to " + x + "," + z);
    report.teleports++;
  };
  // Only returns after a lap are comparable: the first arrival is still streaming in.
  const home = async () => {
    await transfer(-11, 34);
    const row = await homeReturn(page);
    if (report.arrival) report.returns.push(row);
    else report.arrival = row;
  };
  while (!expired()) {
    await home();
    await stage("alfama", async () => {
      await transfer(446, -403, 2.9);
      const start = await page.evaluate(() => window.__lisboaQA.player.position);
      await page.keyboard.down("KeyW");
      try {
        await page.waitForFunction(({ x, z }) => {
          const position = window.__lisboaQA.player.position;
          return Math.hypot(position.x - x, position.z - z) > 4;
        }, start);
        await page.waitForTimeout(15000);
      } finally {
        await page.keyboard.up("KeyW");
      }
    });
    await stage("tram", () => ride(page, false));
    await stage("ferry", () => ride(page, true));
    for (const [, x, z] of stops) {
      if (expired()) return;
      await transfer(x, z);
      await page.waitForTimeout(3500);
    }
    if (expired()) return;
    await home();
    const { entry, points, offset } = route;
    await stage("outbound", async () => {
      await transfer(entry.x, entry.z, entry.heading, true);
      await drive(page, points, offset);
    });
    const reverse = [...points].reverse();
    await stage("return", async () => {
      const [a, b] = reverse;
      await transfer(a.x, a.z, Math.atan2(a.x - b.x, a.z - b.z), true);
      await drive(page, reverse, offset);
    });
    if (expired()) return;
    await transfer(entry.x, entry.z, entry.heading, true);
    await page.keyboard.press("KeyE", { delay: 100 });
    await page.waitForFunction(() => document.querySelector("#game").dataset.mode !== "vehicle");
    await home();
  }
}
