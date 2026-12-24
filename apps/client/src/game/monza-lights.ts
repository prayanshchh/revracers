import type { Object3D } from "three";
import { desertMasts, type MastStyle, type Pole } from "./floodlights.ts";
import { monzaMast } from "./mast-families.ts";
import { standingPoles } from "./mast-sites.ts";
import type { StreetTrack } from "./street-layout.ts";
import type { Part } from "./training-layout.ts";

const style: MastStyle = { ...desertMasts, family: monzaMast };
const footprints =
  /^(road$|verge$|pit lane$|stand |garage |paddock |gantry banking|overhead |scenery roofs)/;

export function monzaPoles(track: StreetTrack, parts: Part[]): Pole[] {
  return standingPoles(track, parts, {
    style,
    footprints,
    ground: /^(terrain|verge|banked earth)$/,
    clearance: 0.9,
    apart: 6.2,
    reach: 48,
  });
}

export function monzaMasts(road: Object3D): MastStyle {
  return { ...style, place: () => road.userData["monzaPoles"] as Pole[] };
}
