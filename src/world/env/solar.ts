import { LUX_PER_UNIT } from "../../rendering/sky-irradiance";
import { ORIGIN } from "../../contracts";
import type { Vec3 } from "../../contracts";

/**
 * Solar position for the shared game clock.
 *
 * The maths is the NOAA solar-position approximation, evaluated in local civil
 * time. Lisbon sits at the contract origin latitude with civil time at UTC+0 in
 * winter and UTC+1 under summer time; callers pass the offset that matches the
 * clock they feed in, so `boundary`/`sunrise` values stay predictable.
 *
 * Everything here is pure and deterministic: no clock, no random source.
 */

export const LISBON_LATITUDE = ORIGIN.latitude;
export const LISBON_LONGITUDE = ORIGIN.longitude;
/** Lisbon winter civil time. Daylight saving is a caller choice. */
export const LISBON_UTC_OFFSET_HOURS = 0;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * Conventional sunrise/sunset altitude: the solar-disc centre sits 0.833 degrees
 * below the horizon, accounting for refraction and the disc radius.
 */
export const SUN_HORIZON_ALTITUDE = -0.833;

export interface SolarOptions {
  readonly latitude?: number;
  /** Longitude in degrees, east positive. */
  readonly longitude?: number;
  /** Civil timezone offset in hours, east positive. */
  readonly utcOffsetHours?: number;
}

export interface SolarPosition {
  /** Degrees above the horizon, negative below. */
  readonly altitude: number;
  /** Degrees clockwise from true north. */
  readonly azimuth: number;
  /** Unit vector pointing from the ground towards the sun. +X east, +Y up, +Z south. */
  readonly direction: Vec3;
  /** Degrees. */
  readonly declination: number;
  /** Degrees. Negative before solar noon. */
  readonly hourAngle: number;
  /** Local civil hour of solar noon. */
  readonly solarNoon: number;
}

export interface SolarTimes {
  /** Local civil decimal hours. NaN when the sun never crosses the horizon. */
  readonly sunrise: number;
  readonly sunset: number;
  readonly solarNoon: number;
  /** Hours of daylight. */
  readonly dayLength: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function wrapHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

/** Fractional year, 0 at 1 January 00:00 UTC and 2π at the year boundary. */
export function fractionalYear(dayOfYear: number, localHour = 0, utcOffsetHours = 0): number {
  const civilHour = localHour - utcOffsetHours;
  return (2 * Math.PI * (dayOfYear - 1 + (civilHour - 12) / 24)) / 365;
}

/** Equation of time in minutes. */
export function equationOfTime(dayOfYear: number, localHour = 0, utcOffsetHours = 0): number {
  const gamma = fractionalYear(dayOfYear, localHour, utcOffsetHours);
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma))
  );
}

/** Solar declination in degrees. */
export function solarDeclination(dayOfYear: number, localHour = 0, utcOffsetHours = 0): number {
  const gamma = fractionalYear(dayOfYear, localHour, utcOffsetHours);
  return (
    DEG *
    (0.006918 -
      0.399912 * Math.cos(gamma) +
      0.070257 * Math.sin(gamma) -
      0.006758 * Math.cos(2 * gamma) +
      0.000907 * Math.sin(2 * gamma) -
      0.002697 * Math.cos(3 * gamma) +
      0.00148 * Math.sin(3 * gamma))
  );
}

/** Local civil hour of solar noon in hours. */
export function solarNoonHour(dayOfYear: number, options: SolarOptions = {}): number {
  const longitude = options.longitude ?? LISBON_LONGITUDE;
  const utcOffset = options.utcOffsetHours ?? LISBON_UTC_OFFSET_HOURS;
  const equation = equationOfTime(dayOfYear, 12, utcOffset);
  return wrapHour(12 + (utcOffset * 60 - equation - 4 * longitude) / 60);
}

/** Unit vector from the ground towards the sun. */
export function sunDirectionFromAngles(altitudeDeg: number, azimuthDeg: number): Vec3 {
  const altitude = altitudeDeg * RAD;
  const azimuth = azimuthDeg * RAD;
  const horizontal = Math.cos(altitude);
  return {
    x: horizontal * Math.sin(azimuth),
    y: Math.sin(altitude),
    z: -horizontal * Math.cos(azimuth),
  };
}

/** Solar position for a local civil hour and a 1-based day of year. */
export function solarPosition(
  localHour: number,
  dayOfYear: number,
  options: SolarOptions = {},
): SolarPosition {
  const latitude = options.latitude ?? LISBON_LATITUDE;
  const longitude = options.longitude ?? LISBON_LONGITUDE;
  const utcOffset = options.utcOffsetHours ?? LISBON_UTC_OFFSET_HOURS;
  const hour = wrapHour(localHour);

  const declination = solarDeclination(dayOfYear, hour, utcOffset);
  const equation = equationOfTime(dayOfYear, hour, utcOffset);
  const trueSolarMinutes = hour * 60 + equation + 4 * longitude - utcOffset * 60;
  const hourAngle = trueSolarMinutes / 4 - 180;

  const lat = latitude * RAD;
  const dec = declination * RAD;
  const ha = hourAngle * RAD;

  const sinAltitude = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const altitude = Math.asin(clamp(sinAltitude, -1, 1));
  const cosAltitude = Math.cos(altitude);

  let azimuth: number;
  if (cosAltitude < 1e-6) {
    azimuth = 0;
  } else {
    const cosAzimuth = clamp(
      (Math.sin(dec) - Math.sin(lat) * sinAltitude) / (Math.cos(lat) * cosAltitude),
      -1,
      1,
    );
    const fromSouth = Math.acos(cosAzimuth) * DEG;
    azimuth = hourAngle > 0 ? 360 - fromSouth : fromSouth;
  }

  return {
    altitude: altitude * DEG,
    azimuth,
    direction: sunDirectionFromAngles(altitude * DEG, azimuth),
    declination,
    hourAngle,
    solarNoon: solarNoonHour(dayOfYear, options),
  };
}

/** Sunrise, sunset and solar noon in local civil hours. */
export function solarTimes(dayOfYear: number, options: SolarOptions = {}): SolarTimes {
  const latitude = (options.latitude ?? LISBON_LATITUDE) * RAD;
  const declination = solarDeclination(dayOfYear) * RAD;
  const noon = solarNoonHour(dayOfYear, options);
  const cosHourAngle =
    (Math.sin(SUN_HORIZON_ALTITUDE * RAD) - Math.sin(latitude) * Math.sin(declination)) /
    (Math.cos(latitude) * Math.cos(declination));

  if (!Number.isFinite(cosHourAngle) || cosHourAngle > 1 || cosHourAngle < -1) {
    return {
      sunrise: Number.NaN,
      sunset: Number.NaN,
      solarNoon: noon,
      dayLength: cosHourAngle > 1 ? 0 : cosHourAngle < -1 ? 24 : Number.NaN,
    };
  }

  const halfDay = (Math.acos(cosHourAngle) * DEG) / 15;
  return {
    sunrise: wrapHour(noon - halfDay),
    sunset: wrapHour(noon + halfDay),
    solarNoon: noon,
    dayLength: halfDay * 2,
  };
}

/** 1-based day of year in UTC. */
export function dayOfYearUTC(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const elapsed = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start;
  return Math.floor(elapsed / 86_400_000) + 1;
}

/** Day of year mapped from the clock's day counter, 1-based and wrapped. */
export function dayOfYearFromClock(day: number, startDayOfYear = 172): number {
  const offset = Math.floor(day);
  const wrapped = (((startDayOfYear - 1 + offset) % 365) + 365) % 365;
  return wrapped + 1;
}

/**
 * Kasten–Young relative air mass. 1 at the zenith, ~38 at the horizon.
 * Values below the horizon return Infinity.
 */
export function airMass(altitudeDeg: number): number {
  if (altitudeDeg <= -0.5) return Number.POSITIVE_INFINITY;
  const zenith = Math.max(0, 90 - altitudeDeg);
  return 1 / (Math.cos(zenith * RAD) + 0.50572 * Math.pow(96.07995 - zenith, -1.6364));
}

export interface SunLight {
  /** Relative direct-sun irradiance, 0 at night and ~1 at a clear zenith. */
  readonly intensity: number;
  /** Linear RGB, already normalised for shader use. */
  readonly color: { readonly r: number; readonly g: number; readonly b: number };
  /** 0 below the horizon, 1 in full daylight. */
  readonly daylight: number;
}

interface SunStop {
  readonly altitude: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Original authored stops, roughly blackbody-corrected for Lisbon haze. */
const SUN_STOPS: readonly SunStop[] = [
  { altitude: -6, r: 0.55, g: 0.16, b: 0.05 },
  { altitude: 0, r: 1.0, g: 0.38, b: 0.13 },
  { altitude: 4, r: 1.0, g: 0.56, b: 0.26 },
  { altitude: 10, r: 1.0, g: 0.73, b: 0.45 },
  { altitude: 25, r: 1.0, g: 0.87, b: 0.69 },
  { altitude: 55, r: 1.0, g: 0.96, b: 0.9 },
];

/** Linear RGB of direct sunlight at a given altitude. */
export function sunColor(altitudeDeg: number): { r: number; g: number; b: number } {
  const first = SUN_STOPS[0] as SunStop;
  const last = SUN_STOPS[SUN_STOPS.length - 1] as SunStop;
  if (altitudeDeg <= first.altitude) return { r: first.r, g: first.g, b: first.b };
  if (altitudeDeg >= last.altitude) return { r: last.r, g: last.g, b: last.b };
  for (let index = 0; index + 1 < SUN_STOPS.length; index++) {
    const a = SUN_STOPS[index] as SunStop;
    const b = SUN_STOPS[index + 1] as SunStop;
    if (altitudeDeg > b.altitude) continue;
    const t = (altitudeDeg - a.altitude) / (b.altitude - a.altitude);
    const eased = t * t * (3 - 2 * t);
    return {
      r: a.r + (b.r - a.r) * eased,
      g: a.g + (b.g - a.g) * eased,
      b: a.b + (b.b - a.b) * eased,
    };
  }
  return { r: last.r, g: last.g, b: last.b };
}

/**
 * Direct sun for the renderer. `cloudCover`, `fog` and `precipitation` are
 * normalised weather channels from `ClockState`.
 */
export function sunLight(
  altitudeDeg: number,
  weather: {
    readonly cloudCover?: number;
    readonly fog?: number;
    readonly precipitation?: number;
  } = {},
): SunLight {
  const cloud = clamp(weather.cloudCover ?? 0, 0, 1);
  const fog = clamp(weather.fog ?? 0, 0, 1);
  const rain = clamp(weather.precipitation ?? 0, 0, 1);
  const sine = Math.sin(altitudeDeg * RAD);
  // Below the horizon the disc contributes no direct light. The 1.5 degree
  // shoulder keeps civil twilight from switching off instantly.
  const daylight = smoothstep(-1.5, 6, altitudeDeg);
  const transmission = (1 - 0.94 * cloud ** 1.6) * (1 - 0.4 * fog) * (1 - 0.35 * rain);
  const altitudeGain = Math.pow(clamp(sine, 0, 1), 0.42);
  return {
    intensity: (103500 / LUX_PER_UNIT) * daylight * altitudeGain * transmission,
    color: sunColor(altitudeDeg),
    daylight: smoothstep(-8, 2, altitudeDeg),
  };
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
