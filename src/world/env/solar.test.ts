import { describe, expect, it } from "vitest";
import {
  LISBON_LATITUDE,
  airMass,
  dayOfYearUTC,
  dayOfYearFromClock,
  solarDeclination,
  solarNoonHour,
  solarPosition,
  solarTimes,
  sunColor,
  sunDirectionFromAngles,
  sunLight,
} from "./solar";

describe("Lisbon solar position", () => {
  it("reaches the June solstice altitude at solar noon", () => {
    const noon = solarNoonHour(172);
    const solstice = solarPosition(noon, 172);
    const expected = 90 - LISBON_LATITUDE + 23.44;
    expect(solstice.altitude).toBeCloseTo(expected, 0);
    expect(solstice.azimuth).toBeCloseTo(180, 0);
    expect(solstice.declination).toBeCloseTo(23.44, 0);
    expect(
      Math.hypot(solstice.direction.x, solstice.direction.y, solstice.direction.z),
    ).toBeCloseTo(1, 9);
    expect(solstice.direction.y).toBeGreaterThan(0.95);
  });

  it("places the December noon low and to the south", () => {
    const noon = solarNoonHour(355);
    const winter = solarPosition(noon, 355);
    const expected = 90 - LISBON_LATITUDE - 23.44;
    expect(winter.altitude).toBeCloseTo(expected, 0);
    expect(winter.azimuth).toBeCloseTo(180, 0);
    expect(winter.direction.y).toBeGreaterThan(0);
    expect(winter.altitude).toBeLessThan(30);
  });

  it("moves azimuth west of south after solar noon", () => {
    const noon = solarPosition(13, 172);
    const later = solarPosition(17, 172);
    expect(noon.azimuth).toBeGreaterThan(180);
    expect(later.azimuth).toBeGreaterThan(noon.azimuth);
    expect(later.altitude).toBeLessThan(noon.altitude);
  });

  it("keeps the sun below the horizon at midnight and above at dawn", () => {
    expect(solarPosition(0, 172).altitude).toBeLessThan(-20);
    expect(solarPosition(12, 172).altitude).toBeGreaterThan(0);
    expect(solarPosition(6, 355).altitude).toBeLessThan(0);
    expect(solarPosition(12, 355).altitude).toBeGreaterThan(0);
  });

  it("matches published Lisbon sunrise and sunset within ten minutes", () => {
    const june = solarTimes(172);
    // Winter civil time (UTC+0): solar noon 12:38, sunrise 05:11, sunset 20:04.
    expect(june.solarNoon).toBeCloseTo(12.63, 1);
    expect(june.sunrise).toBeCloseTo(5.19, 1);
    expect(june.sunset).toBeCloseTo(20.07, 1);
    expect(june.dayLength).toBeCloseTo(14.88, 1);

    const december = solarTimes(355);
    expect(december.sunrise).toBeGreaterThan(7.7);
    expect(december.sunrise).toBeLessThan(8.0);
    expect(december.sunset).toBeGreaterThan(17.2);
    expect(december.sunset).toBeLessThan(17.5);
    expect(december.dayLength).toBeCloseTo(9.5, 0);
  });

  it("honours a summer-time offset", () => {
    const winter = solarNoonHour(172, { utcOffsetHours: 0 });
    const summer = solarNoonHour(172, { utcOffsetHours: 1 });
    expect(summer - winter).toBeCloseTo(1, 2);
  });

  it("converts angles to a right-handed east/up/south direction", () => {
    const east = sunDirectionFromAngles(0, 90);
    expect(east.x).toBeCloseTo(1, 9);
    expect(east.z).toBeCloseTo(0, 9);
    const north = sunDirectionFromAngles(0, 0);
    expect(north.x).toBeCloseTo(0, 9);
    expect(north.z).toBeCloseTo(-1, 9);
    const zenith = sunDirectionFromAngles(90, 123);
    expect(zenith.y).toBeCloseTo(1, 9);
  });
});

describe("sun light response", () => {
  it("fades out below the horizon and warms at low altitude", () => {
    const night = sunLight(-12);
    const dusk = sunLight(2);
    const noon = sunLight(70);
    expect(night.intensity).toBe(0);
    expect(dusk.intensity).toBeGreaterThan(0);
    expect(noon.intensity).toBeGreaterThan(dusk.intensity);
    expect(dusk.color.r).toBeGreaterThan(dusk.color.b);
    expect(noon.color.b).toBeGreaterThan(0.8);
    expect(sunColor(-20).r).toBeLessThan(1);
  });

  it("attenuates direct sun with cloud, fog and rain", () => {
    const clear = sunLight(45);
    const overcast = sunLight(45, { cloudCover: 1 });
    const foggy = sunLight(45, { fog: 1 });
    const rainy = sunLight(45, { precipitation: 1 });
    expect(overcast.intensity).toBeLessThan(clear.intensity * 0.35);
    expect(foggy.intensity).toBeLessThan(clear.intensity);
    expect(rainy.intensity).toBeLessThan(clear.intensity);
  });

  it("reports a plausible air mass", () => {
    expect(airMass(90)).toBeCloseTo(1, 2);
    expect(airMass(30)).toBeCloseTo(2, 0);
    expect(airMass(0)).toBeGreaterThan(30);
    expect(airMass(-3)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("calendar helpers", () => {
  it("numbers days from one", () => {
    expect(dayOfYearUTC(new Date(Date.UTC(2026, 0, 1)))).toBe(1);
    expect(dayOfYearUTC(new Date(Date.UTC(2026, 5, 21)))).toBe(172);
    expect(dayOfYearUTC(new Date(Date.UTC(2026, 11, 21)))).toBe(355);
  });

  it("wraps the clock day counter from the configured start", () => {
    expect(dayOfYearFromClock(0, 172)).toBe(172);
    expect(dayOfYearFromClock(1, 172)).toBe(173);
    expect(dayOfYearFromClock(0, 1)).toBe(1);
    expect(dayOfYearFromClock(365, 1)).toBe(1);
    expect(dayOfYearFromClock(-1, 1)).toBe(365);
  });

  it("keeps declination stable through a day", () => {
    const morning = solarDeclination(172, 6);
    const evening = solarDeclination(172, 21);
    expect(Math.abs(morning - evening)).toBeLessThan(0.1);
  });
});
