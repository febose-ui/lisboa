import { describe, expect, it } from "vitest";
import {
  ARREST_SECONDS,
  HOSPITALS,
  POLICE_STATIONS,
  crashInjury,
  createArrestMeter,
  healthRegeneration,
  nearestFacility,
  outcomeCharge,
  type ArrestFrame,
} from "./consequences";
import { geoToLocal } from "../world/geo";

const stopped = {
  level: 2,
  nearestPoliceM: 4,
  policeSpeedMps: 0.5,
  playerSpeedMps: 0.2,
  driving: true,
};

function hold(
  meter: ReturnType<typeof createArrestMeter>,
  seconds: number,
  frame: ArrestFrame = stopped,
) {
  let result = meter.update(0, frame);
  for (let t = 0; t < seconds; t += 1 / 60) {
    result = meter.update(1 / 60, frame);
    if (result.arrested) return { result, at: t };
  }
  return { result, at: seconds };
}

describe("arrest meter", () => {
  it("detains a stopped player held by a stopped unit after the hold time", () => {
    const meter = createArrestMeter();
    const { result, at } = hold(meter, 5);
    expect(result.arrested).toBe(true);
    expect(at).toBeGreaterThan(ARREST_SECONDS - 0.1);
    expect(at).toBeLessThan(ARREST_SECONDS + 0.1);
    expect(meter.progress).toBe(0);
  });

  it("never detains without a wanted level, a close unit or while moving", () => {
    for (const change of [
      { level: 0 },
      { nearestPoliceM: 12 },
      { playerSpeedMps: 4 },
      { policeSpeedMps: 9 },
      { playerSpeedMps: 3 },
      { driving: false, nearestPoliceM: 7 },
    ]) {
      const meter = createArrestMeter();
      expect(hold(meter, 6, { ...stopped, ...change }).result.arrested).toBe(false);
      expect(meter.progress).toBe(0);
    }
  });

  it("drains progress when the player breaks away", () => {
    const meter = createArrestMeter();
    hold(meter, 1.5);
    const partial = meter.progress;
    expect(partial).toBeGreaterThan(0.4);
    hold(meter, 1, { ...stopped, playerSpeedMps: 6 });
    expect(meter.progress).toBeLessThan(partial - 0.5);
  });

  it("uses a close officer on foot even when the patrol car is still up the street", () => {
    const meter = createArrestMeter();
    const { result } = hold(meter, 4, {
      ...stopped,
      driving: false,
      nearestPoliceM: 24,
      nearestOfficerM: 1.7,
      officerSpeedMps: 0.4,
    });
    expect(result.arrested).toBe(true);
  });

  it("does not treat an officer several metres away or a merely nearby car as custody", () => {
    for (const frame of [
      { ...stopped, nearestPoliceM: 20, nearestOfficerM: 4.8, officerSpeedMps: 0 },
      { ...stopped, nearestPoliceM: 8, nearestOfficerM: Infinity, officerSpeedMps: 0 },
    ]) {
      const meter = createArrestMeter();
      expect(hold(meter, 5, frame).result.arrested).toBe(false);
    }
  });
});

describe("consequence places and charges", () => {
  it("sends a Baixa arrest to the Baixa Pombalina esquadra and a Belém one to Belém", () => {
    expect(nearestFacility("detained", geoToLocal(38.7105, -9.1376)).name).toMatch(/Baixa/);
    expect(nearestFacility("detained", geoToLocal(38.6965, -9.2058)).name).toMatch(/Belém/);
    expect(nearestFacility("hospital", geoToLocal(38.7139, -9.1394)).name).toMatch(/São José/);
  });

  it("keeps every place inside the streamed map", () => {
    for (const { position } of [...POLICE_STATIONS, ...HOSPITALS]) {
      expect(position.x).toBeGreaterThan(-9900);
      expect(position.x).toBeLessThan(1470);
      expect(position.z).toBeGreaterThan(-8070);
      expect(position.z).toBeLessThan(3090);
    }
  });

  it("charges at least a minimum and never more than the wallet", () => {
    expect(outcomeCharge("detained", 1000)).toBe(100);
    expect(outcomeCharge("detained", 120)).toBe(50);
    expect(outcomeCharge("detained", 20)).toBe(20);
    expect(outcomeCharge("hospital", 2000)).toBe(300);
    expect(outcomeCharge("hospital", 0)).toBe(0);
    expect(outcomeCharge("hospital", Number.NaN)).toBe(0);
  });
});

describe("health", () => {
  it("regenerates only after a quiet period and caps at full health", () => {
    expect(healthRegeneration(1, { health: 50, sinceDamageS: 3 })).toBe(0);
    expect(healthRegeneration(1, { health: 50, sinceDamageS: 12 })).toBe(4);
    expect(healthRegeneration(1, { health: 98, sinceDamageS: 12 })).toBe(2);
    expect(healthRegeneration(1, { health: 0, sinceDamageS: 30 })).toBe(0);
  });

  it("hurts the driver in proportion to hard impacts only", () => {
    expect(crashInjury(0.05)).toBe(0);
    expect(crashInjury(0.5)).toBe(35);
    expect(crashInjury(3)).toBe(70);
  });
});
