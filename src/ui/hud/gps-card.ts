import type { LocalizedText } from "../../contracts";
import type { SpeedUnits } from "../types";
import type { RoutePlan, RouteStatus } from "../route";
import {
  formatClock,
  formatDistance,
  formatDuration,
  type Locale,
  type StringVars,
  type UiStringKey,
} from "../strings";

export const ROUTE_FAILURE_KEYS: Readonly<Record<Exclude<RouteStatus, "ok">, UiStringKey>> = {
  "no-start-position": "gpsNoPosition",
  "start-off-network": "gpsFailedStart",
  "goal-off-network": "gpsFailedGoal",
  unreachable: "gpsFailedUnreachable",
};

export interface GpsCardText {
  readonly status: "idle" | "active" | "failed";
  readonly title: string;
  readonly detail: string;
}

/** Text of the HUD GPS card for the current route, in the player's language. */
export function gpsCardText(state: {
  readonly route: RoutePlan | null;
  readonly label: LocalizedText | null;
  readonly hasPlayer: boolean;
  readonly clockHours: number;
  readonly locale: Locale;
  readonly units?: SpeedUnits;
  t(key: UiStringKey, vars?: StringVars): string;
}): GpsCardText {
  const { route, label, locale, t } = state;
  if (!route)
    return {
      status: "idle",
      title: state.hasPlayer ? t("gpsIdle") : t("gpsNoPosition"),
      detail: state.hasPlayer ? t("hudHintMuted") : "",
    };
  if (route.status !== "ok")
    return { status: "failed", title: t("gpsFailed"), detail: t(ROUTE_FAILURE_KEYS[route.status]) };
  if (route.distanceM < 1)
    return { status: "active", title: t("gpsArrived"), detail: label ? label[locale] : "" };
  const distance = formatDistance(route.distanceM, locale, state.units);
  const duration = formatDuration(route.durationS, locale);
  const arrival = formatClock(state.clockHours + route.durationS / 3600);
  return {
    status: "active",
    title: label
      ? t("gpsDestination", { destination: label[locale] })
      : t("gpsSummary", { distance, duration }),
    detail: [
      label ? t("gpsSummary", { distance, duration }) : "",
      t("gpsArrival", { time: arrival }),
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
