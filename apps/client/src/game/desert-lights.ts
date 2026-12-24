import { type Object3D, Vector3 } from "three";
import { levels, type LookoutSpot } from "./desert-lookout-plan.ts";
import { desertMasts, type MastStyle, type Pole } from "./floodlights.ts";
import { standingPoles } from "./mast-sites.ts";
import type { StreetTrack } from "./street-layout.ts";
import type { Part } from "./training-layout.ts";

const footprints =
  /^(road$|pit lane$|paddock |stand |garage |overhead |scenery |marquee |service |lot cars|Dune Bay (decks|frontages|screens))/;
const roofSpacing = 8.7;
const roofGain = 0.3;
const longRoof = 250;
const inFront = 1.62;
const besideStrip = 0.14;
const aimBeyond = 2.5;
const canopyReach = 22;
const canopyLip = 0.6;
const canopyDrop = 0.35;

interface Strip {
  back: Vector3;
  front: Vector3;
}

function stripsOf(part: Part): Strip[][] {
  const at = (i: number) => new Vector3().fromArray(part.position, i * 3);
  const runs: Strip[][] = [];
  for (let i = 0; i + 1 < part.position.length / 3; i += 2) {
    const strip = { back: at(i), front: at(i + 1) };
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    const joined =
      last !== undefined &&
      last.front.distanceTo(strip.front) < 30 &&
      Math.abs(last.front.y - strip.front.y) < 1;
    if (run && joined) run.push(strip);
    else runs.push([strip]);
  }
  return runs.filter((run) => {
    const [first, last] = [run[0], run[run.length - 1]];
    return first && last && first.front.distanceTo(last.front) > longRoof;
  });
}

function roofPoles(track: StreetTrack, parts: Part[]): Pole[] {
  const road = track.centerline;
  const poles: Pole[] = [];
  const hang = (a: Strip, b: Strip, share: number) => {
    const front = a.front.clone().lerp(b.front, share);
    const out = front.clone().sub(a.back.clone().lerp(b.back, share)).setY(0);
    const head = front.addScaledVector(out.normalize(), inFront);
    head.y += besideStrip;
    const near = road.reduce((best, p) =>
      Math.hypot(p.x - head.x, p.z - head.z) <
      Math.hypot(best.x - head.x, best.z - head.z)
        ? p
        : best,
    );
    const aim = new Vector3(near.x, near.y, near.z);
    aim.addScaledVector(aim.clone().sub(head).setY(0).normalize(), aimBeyond);
    const power = head.distanceToSquared(aim);
    const fixed = { even: true, hung: true, gain: roofGain };
    poles.push({ base: head.clone(), head, aim, power, ...fixed });
  };
  for (const part of parts.filter(({ name }) => name === "stand lights"))
    for (const run of stripsOf(part)) {
      let walked = roofSpacing / 2;
      run.slice(1).forEach((b, i) => {
        const a = run[i];
        if (!a) return;
        const long = a.front.distanceTo(b.front);
        for (; walked < long; walked += roofSpacing) hang(a, b, walked / long);
        walked -= long;
      });
    }
  return poles;
}

function underCanopy(mast: Pole, { plinth }: LookoutSpot): Pole {
  const [x, z, radius] = plinth;
  const away = ({ x: px, z: pz }: Vector3) => Math.hypot(px - x, pz - z);
  if (away(mast.base) > radius + canopyReach) return mast;
  const share = (radius - canopyLip) / away(mast.aim);
  const head = new Vector3(
    x + (mast.aim.x - x) * share,
    levels.canopy - canopyDrop,
    z + (mast.aim.z - z) * share,
  );
  const power = head.distanceToSquared(mast.aim);
  return { ...mast, base: head.clone(), head, power, even: true, hung: true };
}

export function desertPoles(
  track: StreetTrack,
  parts: Part[],
  tower?: LookoutSpot,
): Pole[] {
  const standing = standingPoles(track, parts, {
    style: desertMasts,
    footprints,
    ground: /^(terrain|verge|lawns|lot surface)$/,
    clearance: 0.9,
    apart: 9,
  });
  const hung = roofPoles(track, parts);
  const reach = ({ base, aim }: Pole) =>
    Math.hypot(base.x - aim.x, base.z - aim.z);
  const seen = standing.filter((mast) =>
    hung.every(
      (lamp) =>
        lamp.aim.distanceTo(mast.aim) > roofSpacing ||
        reach(mast) < reach(lamp) + 5,
    ),
  );
  const placed = tower ? seen.map((mast) => underCanopy(mast, tower)) : seen;
  return [...placed, ...hung];
}

export function desertMastsOf(road: Object3D): MastStyle {
  return { ...desertMasts, place: () => road.userData["mastSites"] as Pole[] };
}
