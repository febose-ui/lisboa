import type { RoadEdge } from "../../contracts";
import type { Path } from "./polyline";

/** The binary pack collapses highway=steps into path. Only infer stairs on
 * named, sloping flights. Preserve flat landings and elevated walkways. */
export function stairCount(edge: RoadEdge, path: Path): number {
  if (
    edge.class !== "path" ||
    edge.bridge ||
    edge.tunnel ||
    edge.layer !== 0 ||
    !/^Escad(?:inhas|as|aria)\b/iu.test(edge.name ?? "")
  )
    return 0;
  const rise = Math.abs(path.at(path.length).y - path.at(0).y);
  if (rise < 0.24 || rise < 0.07 * path.length) return 0;
  return Math.min(Math.floor(path.length / 0.28), Math.round(rise / 0.155));
}
