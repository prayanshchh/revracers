import { beam, wallAt } from "./street-layout.ts";
import { lampGains, type LampSpot } from "./desert-lamps.ts";
import { at, type Frame, type Kit, lamp, solid } from "./service-kit.ts";
import { truck, van, wheels } from "./service-vehicles.ts";
import {
  Builder,
  type Part,
  place,
  type Station,
  stationAt,
  wrap,
} from "./training-layout.ts";

export interface ServiceCluster {
  at: number;
  side: number;
  back: number;
  kinds: string[];
}

const spacing = 3.2;
const lean = 0.12;

function pane(
  kit: Kit,
  frame: Frame,
  a: number,
  h: number,
  [wide, tall]: [number, number],
): void {
  const first = kit.glass.count;
  const [x = 0, , z = 0] = at(frame, a, h, 0);
  const own = [Math.abs(x * 0.137) % 1, Math.abs(z * 0.173) % 1];
  for (const [i, j] of [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const)
    kit.glass.vertex(
      at(frame, a + i * wide, h + j * tall, -1.225),
      frame.across.map((v) => -v),
      [own, [(i + 1) / 2, (j + 1) / 2]],
    );
  kit.glass.quad(first, first + 1, first + 2, first + 3);
}

function corners(
  builder: Builder,
  frame: Frame,
  [long, deep]: [number, number],
  h: number,
  tall: number,
): void {
  for (const a of [-long, long])
    for (const c of [-deep, deep])
      solid(builder, frame, a, h, c, [0.075, tall, 0.075]);
}

function cabin(kit: Kit, frame: Frame): number {
  solid(kit.white, frame, 0, 1.45, 0, [3, 1.3, 1.2]);
  solid(kit.white, frame, 0, 2.8, 0, [3.08, 0.06, 1.28]);
  solid(kit.dark, frame, 0, 0.08, 0, [2.9, 0.1, 1.1]);
  for (const a of [-1.8, 0.6, 2.1]) {
    pane(kit, frame, a, 1.75, [0.52, 0.42]);
    solid(kit.dark, frame, a, 1.3, -1.22, [0.58, 0.025, 0.05]);
    solid(kit.dark, frame, a, 1.75, -1.24, [0.018, 0.42, 0.02]);
  }
  pane(kit, frame, -0.6, 1.8, [0.2, 0.24]);
  solid(kit.dark, frame, -0.6, 0.2, -1.215, [0.5, 0.04, 0.03]);
  for (const a of [-1.08, -0.12])
    solid(kit.dark, frame, a, 1.25, -1.215, [0.018, 1.08, 0.022]);
  solid(kit.dark, frame, -0.27, 1.2, -1.27, [0.02, 0.09, 0.05]);
  corners(kit.white, frame, [3, 1.2], 1.46, 1.36);
  solid(kit.dark, frame, 3.31, 1.9, 0.3, [0.01, 0.22, 0.3]);
  solid(kit.dark, frame, 3.05, 1.1, 0.55, [0.03, 0.5, 0.03]);
  solid(kit.white, frame, 2.75, 1.5, -1.23, [0.035, 1.3, 0.035]);
  solid(kit.dark, frame, 1.6, 2.98, 0.4, [0.05, 0.12, 0.05]);
  solid(kit.white, frame, -1.9, 2.96, 0.3, [0.42, 0.1, 0.32]);
  for (const c of [-1.3, -1.8])
    solid(kit.dark, frame, 0.02, 0.8, c, [0.02, 0.62, 0.02]);
  solid(kit.dark, frame, 0.02, 1.4, -1.55, [0.02, 0.02, 0.27]);
  solid(kit.white, frame, -0.6, 0.18, -1.55, [0.6, 0.18, 0.35]);
  solid(kit.white, frame, 3.15, 1.9, 0.3, [0.15, 0.3, 0.42]);
  lamp(kit, frame, -0.6, 2.45, -1.26, [0.18, 0.05, 0.05]);
  kit.spots.push({
    head: at(frame, -0.6, 2.4, -1.4),
    aim: at(frame, -0.6, 0, -6),
    gain: lampGains.cabin,
    reach: 14,
  });
  return 6.4;
}

function generator(kit: Kit, frame: Frame): number {
  solid(kit.yellow, frame, 0, 0.85, 0, [1.4, 0.75, 0.6]);
  solid(kit.dark, frame, 0, 0.06, 0, [1.5, 0.08, 0.7]);
  solid(kit.dark, frame, 0.9, 1.25, -0.61, [0.4, 0.25, 0.02]);
  solid(kit.dark, frame, -1.0, 1.75, 0, [0.08, 0.2, 0.08]);
  for (let k = 0; k < 5; k++)
    solid(kit.dark, frame, -0.7, 0.66 + k * 0.13, -0.61, [0.42, 0.03, 0.02]);
  solid(kit.dark, frame, 0, 1.62, 0, [1.42, 0.03, 0.62]);
  for (const a of [-1.2, 1.2])
    solid(kit.dark, frame, a, 1.68, 0, [0.05, 0.05, 0.3]);
  solid(kit.dark, frame, 1.42, 0.5, 0, [0.03, 0.2, 0.24]);
  solid(kit.dark, frame, 2.6, 0.03, 0.12, [1.2, 0.03, 0.04]);
  solid(kit.dark, frame, 2.6, 0.03, 0.26, [1.2, 0.03, 0.04]);
  return 3.4;
}

function container(kit: Kit, frame: Frame): number {
  solid(kit.blue, frame, 0, 1.3, 0, [3.05, 1.3, 1.22]);
  for (let k = -5; k <= 5; k++)
    solid(kit.blue, frame, k * 0.55, 1.3, -1.23, [0.06, 1.22, 0.02]);
  corners(kit.blue, frame, [3, 1.17], 1.3, 1.31);
  solid(kit.blue, frame, 3.06, 1.3, 0, [0.02, 1.2, 1.1]);
  solid(kit.dark, frame, 3.085, 1.3, 0, [0.01, 1.2, 0.012]);
  for (const c of [-0.72, -0.28, 0.28, 0.72]) {
    solid(kit.dark, frame, 3.1, 1.3, c, [0.022, 1.18, 0.022]);
    solid(kit.dark, frame, 3.13, 1.05, c + 0.12, [0.014, 0.02, 0.15]);
  }
  for (const h of [0.35, 1, 1.65, 2.3])
    for (const c of [-1.08, 1.08])
      solid(kit.dark, frame, 3.09, h, c, [0.02, 0.07, 0.05]);
  return 6.6;
}

function tower(kit: Kit, frame: Frame): number {
  solid(kit.yellow, frame, 0, 0.75, 0, [1.4, 0.45, 0.75]);
  wheels(kit, frame, [0], 0.85);
  const foot = at(frame, 0.2, 1.2, 0);
  const head = at(frame, 0.2, 8.2, 0);
  beam(kit.dark, foot, head, 0.16);
  solid(kit.dark, frame, 0.2, 8.45, 0, [0.12, 0.35, 1.0]);
  for (const c of [-0.6, -0.2, 0.2, 0.6])
    lamp(kit, frame, 0.33, 8.45, c, [0.02, 0.28, 0.16]);
  kit.spots.push({
    head: at(frame, 0.4, 8.45, 0),
    aim: at(frame, 14, 0, 0),
    gain: lampGains.tower,
    reach: 48,
  });
  return 3.4;
}

const builders: Record<string, (kit: Kit, frame: Frame) => number> = {
  cabin,
  van,
  truck,
  generator,
  container,
  tower,
};

function frameAt(
  list: Station[],
  length: number,
  cluster: ServiceCluster,
  offset: number,
  index: number,
): Frame {
  const station = stationAt(list, length, wrap(cluster.at + offset, length));
  const lateral =
    wallAt(station, cluster.side) + cluster.back + (index % 2) * 1.6;
  const centre = place(station, cluster.side * lateral, 0);
  const twist = (index % 3 === 1 ? lean : -lean) * cluster.side;
  const lx = station.lx * Math.cos(twist) - station.lz * Math.sin(twist);
  const lz = station.lz * Math.cos(twist) + station.lx * Math.sin(twist);
  return {
    centre,
    along: [-lz, 0, lx],
    across: [lx * cluster.side, 0, lz * cluster.side],
  };
}

export function serviceParts(
  list: Station[],
  length: number,
  clusters: ServiceCluster[],
  spots: LampSpot[],
): Part[] {
  const kit: Kit = {
    spots,
    white: new Builder(1),
    paint: new Builder(2),
    shade: new Builder(1),
    glass: new Builder(2),
    dark: new Builder(1),
    yellow: new Builder(1),
    blue: new Builder(1),
    lamps: new Builder(1),
  };
  for (const cluster of clusters) {
    let offset = 0;
    cluster.kinds.forEach((kind, index) => {
      const make = builders[kind];
      if (!make) return;
      const frame = frameAt(list, length, cluster, offset, index);
      offset += make(kit, frame) + spacing;
    });
  }
  return [
    kit.white.part("service white", "track cabin steel"),
    kit.paint.part("service paint", "track vehicle white"),
    kit.shade.part("service shade", "track vehicle shade"),
    kit.glass.part("service glass", "track cabin glass"),
    kit.dark.part("service dark", "track prop dark"),
    kit.yellow.part("service yellow", "track prop crane"),
    kit.blue.part("service blue", "track cabin blue"),
    kit.lamps.part("service lamps", "track stand lights"),
  ];
}
