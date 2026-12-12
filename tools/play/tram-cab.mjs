import assert from "node:assert/strict";
export default async function checkCab({ page, ready, qa, errors, log }) {
  await ready();
  const berth = await qa(() =>
    window.__lisboaQA.advanceTransit("tram-28e", "calhariz", "martim-moniz"),
  );
  assert.ok(berth);
  await qa(
    ({ position, heading }) =>
      window.__lisboaQA.teleport(
        position.x + Math.cos(heading) * 6.3,
        position.z - Math.sin(heading) * 6.3,
        heading,
      ),
    berth,
  );
  const press = (key) => page.keyboard.press(key, { delay: 100 });
  await press("KeyF");
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.label.includes("28"));
  await press("KeyG");
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.driving);
  const start = await qa(() => window.__lisboaQA.transit.ride);
  await page.keyboard.down("KeyW");
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.speed > 1);
  await page.keyboard.up("KeyW");
  await press("KeyH");
  await page.keyboard.down("KeyS");
  await page.waitForFunction(() => window.__lisboaQA.transit.ride?.speed === 0);
  await page.keyboard.up("KeyS");
  const stop = await qa(() => window.__lisboaQA.transit.ride);
  assert.ok(Math.hypot(stop.x - start.x, stop.z - start.z) > 0.3);
  await press("KeyG");
  await page.waitForFunction(
    () =>
      window.__lisboaQA.transit.ride?.driving === false &&
      window.__lisboaQA.transit.ride?.speed > 0.3,
  );
  log({ start, stop, resumed: await qa(() => window.__lisboaQA.transit.ride) });
  assert.deepEqual(
    errors.filter((e) => /^(error|pageerror):/.test(e)),
    [],
  );
}
