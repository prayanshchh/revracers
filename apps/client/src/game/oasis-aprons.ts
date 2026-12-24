import surface from "../../../../content/tracks/pearl-oasis/surface.json";
import type { OasisSite } from "./oasis-site.ts";
import { pitSign } from "./street-layout.ts";
import { Builder, type Part, type Station, up } from "./training-layout.ts";

export interface Pad {
  words: { text: string; at: number; length: number }[];
  shape: string;
  side: number;
  turn: number;
  from: number;
  to: number;
  depth: number;
  letters: number[];
  box: number[];
}

export interface Band {
  text: string;
  from: number;
  to: number;
  block: number;
  width: number;
}

export const pads: Pad[] = surface.pads;
export const band: Band = surface.band;
const lift = 0.035;
const rows = 80;
const columns = 30;
const margin = 0.15;
const bandColumns = 4;
const reachAround = 2;

type Point = [number, number];

function kerbWidth(site: OasisSite, s: number, side: number): number {
  const name = side > 0 ? "left" : "right";
  let width = 0;
  for (const kerb of site.track.surfaces) {
    if (kerb.kind !== "kerb" || kerb.side !== name) continue;
    const length = site.length;
    const along = (((s - kerb.from + reachAround) % length) + length) % length;
    const span =
      ((((kerb.to - kerb.from) % length) + length) % length) + 2 * reachAround;
    if (along <= span) width = Math.max(width, kerb.width);
  }
  return width;
}

function offset(station: Station, lateral: number): Point {
  return [station.x + station.lx * lateral, station.z + station.lz * lateral];
}

function smoothAt(site: OasisSite, s: number): Station {
  const step = site.length / site.list.length;
  const a = site.at(s);
  const b = site.at(s + step);
  const t = s / step - Math.floor(s / step);
  const mix = (p: number, q: number) => p + (q - p) * t;
  return {
    ...a,
    half: mix(a.half, b.half),
    lx: mix(a.lx, b.lx),
    lz: mix(a.lz, b.lz),
  };
}

function edge(site: OasisSite, s: number, side: number) {
  const station = smoothAt(site, s);
  const reach = station.half + kerbWidth(site, s, side) + margin;
  return { station, reach, point: offset(station, side * reach) };
}

export function letterFrame(site: OasisSite, pad: Pad) {
  const [s = 0, lateral = 0] = pad.letters;
  const station = site.at(s);
  const tops: Point = [pad.turn * station.lx, pad.turn * station.lz];
  const read: Point = [-tops[1], tops[0]];
  return { centre: offset(station, lateral), tops, read };
}

export function padOutline(site: OasisSite, pad: Pad): [Point, Point][] {
  const out: [Point, Point][] = [];
  const first = edge(site, pad.from, pad.side).point;
  const last = edge(site, pad.to, pad.side).point;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const s = pad.from + (pad.to - pad.from) * t;
    const near = edge(site, s, pad.side);
    if (pad.shape === "chord") {
      out.push([
        near.point,
        [
          first[0] + (last[0] - first[0]) * t,
          first[1] + (last[1] - first[1]) * t,
        ],
      ]);
      continue;
    }
    const bulge = pad.depth * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
    out.push([
      near.point,
      offset(near.station, pad.side * (near.reach + bulge)),
    ]);
  }
  return out;
}

export function padUv(
  frame: ReturnType<typeof letterFrame>,
  pad: Pad,
  point: Point,
): Point {
  const [length = 1, height = 1] = pad.box;
  const dx = point[0] - frame.centre[0];
  const dz = point[1] - frame.centre[1];
  return [
    (dx * frame.read[0] + dz * frame.read[1]) / length + 0.5,
    (dx * frame.tops[0] + dz * frame.tops[1]) / height + 0.5,
  ];
}

export function apronLettering(site: OasisSite): Part[] {
  const mesh = new Builder(1);
  pads.forEach((pad, row) => {
    const frame = letterFrame(site, pad);
    const first = mesh.count;
    for (const [near, far] of padOutline(site, pad))
      for (let c = 0; c <= columns; c++) {
        const t = c / columns;
        const point: Point = [
          near[0] + (far[0] - near[0]) * t,
          near[1] + (far[1] - near[1]) * t,
        ];
        const [u, v] = padUv(frame, pad, point);
        mesh.vertex(
          [point[0], site.ground(point[0], point[1]) + lift, point[1]],
          up,
          [[u, (pads.length - row - 1 + v) / pads.length]],
        );
      }
    mesh.grid(rows + 1, columns + 1, first, pad.side < 0);
  });
  return [mesh.part("runoff pads", "track oasis pad paint"), pitExitBand(site)];
}

function pitExitBand(site: OasisSite): Part {
  const mesh = new Builder(1);
  const sign = pitSign(site.track);
  const first = mesh.count;
  let count = 0;
  for (let s = band.from; s <= band.to + 1e-6; s += 1) {
    const station = site.at(s);
    const lane = site.edges(s);
    const near = station.half;
    const far = Math.max(
      near,
      Math.min(lane ? lane[0] : near, near + band.width),
    );
    for (let c = 0; c <= bandColumns; c++) {
      const across = near + ((far - near) * c) / bandColumns;
      const [x, z] = offset(station, sign * across);
      mesh.vertex([x, station.y + lift, z], up, [
        [(band.from - s) / (2 * band.block), (across - near) / band.width],
      ]);
    }
    count++;
  }
  mesh.grid(count, bandColumns + 1, first, sign < 0);
  return mesh.part("pit exit band", "track oasis band paint");
}
