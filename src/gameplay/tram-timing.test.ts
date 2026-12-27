import { describe, expect, it } from "vitest";
import { tramService } from "../transit/lisbon";
import { LISBON_JOBS } from "./lisbon-jobs";
import { LISBON_STORY } from "./lisbon-story";

/** Seconds from boarding at one 28E stop until the tram has stopped at a later one. */
function rideSeconds(from: string, to: string, after: number) {
  const service = tramService();
  const start = service.stations.find((s) => s.id === from && s.distance > after)!;
  const car = service.cars[0]!;
  car.distance = start.distance - 30;
  for (let t = 0; car.station !== start; t++) {
    if (t > 2000) throw new Error(`The tram never reached ${from}`);
    service.step(0.1);
  }
  service.depart(car);
  for (let t = 0; t < 9000; t++) {
    if (car.station?.id === to && car.station !== start) return t / 10;
    service.step(0.1);
  }
  throw new Error(`The tram never reached ${to}`);
}

function timeout(mission: string, objective: string) {
  const story = [...LISBON_STORY, ...LISBON_JOBS].find(({ mission: { id } }) => id === mission)!;
  return story.mission.objectives.find(({ id }) => id === objective)!.timeLimitSeconds!;
}

describe("missions that ride the 28E", () => {
  it.each([
    ["yellow-line", "se", "calhariz", "se", 0],
    ["trial-28e", "portas-do-sol", "graca", "portas-do-sol", 9000],
    ["trial-28e", "se", "portas-do-sol", "se", 10000],
    ["blue-ticket", "balcony", "graca", "portas-do-sol", 9000],
  ])("%s leaves time for traffic on the way to %s", (mission, objective, from, to, after) => {
    const seconds = rideSeconds(from, to, after);
    // The margin these missions had before the trams called at every stop.
    expect(timeout(mission, objective)).toBeGreaterThan(seconds + 85);
  });
});
