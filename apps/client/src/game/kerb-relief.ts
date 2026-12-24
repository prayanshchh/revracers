import * as THREE from "three/webgpu";

import {
  kerbBeside,
  type KerbRun,
  kerbRuns,
  type KerbSpan,
  kerbSpot,
} from "./kerb-ends.ts";
import type { KerbTrack } from "./kerb-path.ts";
import {
  fieldKerbs,
  flatKerb,
  kerbGeometry,
  kerbHeight,
  kerbKindOf,
  kerbStrip,
} from "./kerb-shape.ts";
import {
  bentRows,
  besideEdge,
  edgeAt,
  kerbRows,
  place,
  roadEdge,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";

const lineWidth = 0.25;
const lineLift = 0.004;
const mouthDash = 3;
const markLift = 0.006;
const markReach = 10;
const markSearch = 8;

export interface BankedTrack extends KerbTrack {
  id?: string;
  surfaces: KerbSpan[];
  pitLane: {
    entry: number;
    wallStart: number;
    entryRoad?: { lineGap: [number, number] };
  };
}

function pitMouth({ length, pitLane }: BankedTrack): (s: number) => boolean {
  const within = (s: number, from: number, to: number) =>
    wrap(s - from, length) <= wrap(to - from, length);
  if (pitLane.entryRoad) {
    const [from, to] = pitLane.entryRoad.lineGap;
    return (s) => within(s, from, to);
  }
  return (s) =>
    within(s, pitLane.entry, pitLane.wallStart) &&
    s % (2 * mouthDash) >= mouthDash;
}

export function reliefKerbs(
  list: Station[],
  track: BankedTrack,
): THREE.BufferGeometry[] {
  return kerbRuns(track).map((run) => {
    const rows = kerbRows(list, track.length, run, true);
    return kerbGeometry(
      kerbStrip(
        rows,
        kerbKindOf(rows, fieldKerbs, run.ribbed),
        fieldKerbs.skirt,
      ),
    );
  });
}

function insideLine(
  list: Station[],
  length: number,
  station: Station,
  sign: number,
  inset: number,
) {
  const { s, lateral, square } = besideEdge(
    list,
    length,
    station.s,
    sign,
    -inset,
  );
  const at =
    square === 1
      ? new THREE.Vector3(...place(station, lateral))
      : edgeAt(list, length, s, () => lateral);
  return { at, lateral };
}

export function edgeLineGeometry(
  list: Station[],
  track: BankedTrack,
): THREE.BufferGeometry {
  const { length } = track;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const open = pitMouth(track);
  const last = list[0] ? [{ ...list[0], s: length }] : [];
  for (const sign of [1, -1]) {
    const first = position.length / 3;
    const rows = bentRows([...list, ...last], list, length, sign);
    rows.forEach((station, k) => {
      for (const inset of [lineWidth, 0]) {
        const { at, lateral } = insideLine(list, length, station, sign, inset);
        const lift = (station.camber ?? 0) * lateral + lineLift;
        position.push(at.x, station.y + lift, at.z);
        uv.push(lateral, 1 - station.s);
      }
      if (k === rows.length - 1 || (sign > 0 && open(station.s))) return;
      const v = first + 2 * k;
      if (sign > 0) index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      else index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      position.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

function kerbTop(runs: KerbRun[], length: number, s: number, out: number) {
  for (const run of runs) {
    const along = wrap(s - run.from, length);
    if (along > wrap(run.to - run.from, length)) continue;
    const { done, away, lean } = kerbBeside(run, along);
    const { share, rise } = kerbSpot(run, done);
    const across = ((out - away) * Math.cos(lean)) / (run.width * share);
    if (across >= 0 && across <= 1)
      return kerbHeight(across, s, rise, flatKerb);
  }
  return 0;
}

function follow(list: Station[], from: number, x: number, z: number): number {
  const gap = (i: number) => {
    const at = list[wrap(i, list.length)];
    return at ? (at.x - x) ** 2 + (at.z - z) ** 2 : Infinity;
  };
  let best = from;
  if (gap(best) > markReach ** 2)
    for (let i = 0; i < list.length; i += markSearch)
      if (gap(i) < gap(best)) best = i;
  for (const way of [1, -1]) while (gap(best + way) < gap(best)) best += way;
  return wrap(best, list.length);
}

export function drapeMarks(
  marks: THREE.BufferGeometry,
  list: Station[],
  track: BankedTrack,
): void {
  const position = marks.getAttribute("position");
  const runs = kerbRuns(track);
  const left = runs.filter((run) => run.side === "left");
  const right = runs.filter((run) => run.side === "right");
  let near = 0;
  for (let v = 0; v < position.count; v++) {
    const x = position.getX(v);
    const z = position.getZ(v);
    near = follow(list, near, x, z);
    const station = list[near];
    if (!station) continue;
    const lateral = (x - station.x) * station.lx + (z - station.z) * station.lz;
    const out = Math.abs(lateral) - roadEdge(station, lateral);
    if (out <= 0) continue;
    const ahead = (z - station.z) * station.lx - (x - station.x) * station.lz;
    const s = station.s + ahead;
    const ground = stationAt(list, track.length, s);
    const { square } = besideEdge(list, track.length, s, Math.sign(lateral), 0);
    const top = kerbTop(
      lateral > 0 ? left : right,
      track.length,
      s,
      out * square,
    );
    position.setY(
      v,
      ground.y + (ground.camber ?? 0) * lateral + top + markLift,
    );
  }
  position.needsUpdate = true;
}
