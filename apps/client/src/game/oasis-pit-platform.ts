import { Kit, lane, type Spot } from "./oasis-pit-kit.ts";
import { finish, kinds } from "./oasis-pit-plan.ts";
import { groundKinds, type PitGround } from "./oasis-pit-road.ts";
import { tube } from "./oasis-pit-shapes.ts";
import { spanRows } from "./street-layout.ts";
import { type Part, wrap } from "./training-layout.ts";

const { platform } = lane;
const lip = 0.05;
const nose = 0.03;
const inside = 0.35;
const base = 0.01;
const postSides = 7;
const bendSteps = 3;

function face(ground: PitGround, kit: Kit) {
  const { site, deck } = ground;
  const { from, to, height } = platform;
  const run = wrap(to - from, site.length);
  const rows = spanRows(site.list, site.length, from, run, 2);
  const bands: [number, number, number, number, "deckFace" | "deckLip"][] = [
    [0, base, 0, height - lip, "deckFace"],
    [0, height - lip, nose, height - lip, "deckLip"],
    [nose, height - lip, nose, height, "deckLip"],
  ];
  for (const [l0, h0, l1, h1, paint] of bands) {
    const uv = finish(paint, kinds.plain);
    const first = kit.out.count;
    for (const { s } of rows) {
      const station = kit.at(s);
      const normal =
        h1 > h0 ? [station.lx, 0, station.lz] : [0, l1 > l0 ? -1 : 1, 0];
      for (const [l, h] of [
        [l0, h0],
        [l1, h1],
      ] as const)
        kit.out.vertex(kit.point([s, deck(s) + l, h]), normal, uv);
    }
    kit.out.grid(rows.length, 2, first, ground.sign > 0);
  }
}

function hoop(kit: Kit, s: number, l: number) {
  const { high, long, radius, bend } = platform.rail;
  const floor = platform.height;
  const top = floor + high;
  const half = long / 2;
  const path: Spot[] = [[s - half, l, floor]];
  for (const way of [-1, 1])
    for (let k = 0; k <= bendSteps; k++) {
      const t = (way < 0 ? k : bendSteps - k) / bendSteps;
      const angle = (t * Math.PI) / 2;
      path.push([
        s + way * (half - bend * (1 - Math.cos(angle))),
        l,
        top - bend * (1 - Math.sin(angle)),
      ]);
    }
  path.push([s + half, l, floor]);
  tube(kit, path, radius, finish("tube"), postSides);
  for (const end of [s - half, s + half])
    kit.slab(
      [end - 0.07, end + 0.07],
      [l - 0.05, l + 0.05],
      [floor, floor + 0.012],
      "tube",
    );
}

function rails(ground: PitGround, kit: Kit) {
  const { site, deck } = ground;
  const { from, to, rail, gates, gateHalf } = platform;
  const pitch = rail.long + rail.gap;
  const count = Math.floor(wrap(to - from, site.length) / pitch);
  for (let k = 1; k + 1 < count; k++) {
    const s = wrap(from + (k + 0.5) * pitch, site.length);
    const clear = gates.every(
      (gate) => Math.abs(gate - s) > gateHalf + rail.long / 2,
    );
    if (clear) hoop(kit, s, deck(s) - rail.back);
  }
}

export function pitPlatform(ground: PitGround): Part {
  const { site, sign, deck, floor } = ground;
  const { from, to, height, gates, gateHalf } = platform;
  const inner = site.track.pitLane.pitWall + inside;
  const { concrete, hatch } = groundKinds;
  floor(from, to, (s) => [inner, deck(s) + nose], concrete, height);
  for (const gate of gates)
    floor(
      gate - gateHalf,
      gate + gateHalf,
      (s) => [inner, deck(s) - 0.05],
      hatch,
      height + 0.004,
    );
  const kit = new Kit(site.list, site.length, sign);
  face(ground, kit);
  rails(ground, kit);
  return kit.out.part("pit wall stands platform", "track oasis pit paint");
}
