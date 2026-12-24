import type { LaneEdges } from "./desert-pitlane.ts";
import { graphicFace, graphicUv } from "./oasis-pit-signs.ts";
import { Kit, lane } from "./oasis-pit-kit.ts";
import { pitSign, type StreetTrack } from "./street-layout.ts";
import type { Builder, Part, Station } from "./training-layout.ts";

const { gantry } = lane;

export function speedBoardArt(part: Part): Part {
  if (part.name !== "pit signs") return part;
  const source = part.uvs[0];
  if (!source) return part;
  const uv = new Float32Array(source.length);
  for (let i = 0; i < source.length; i += 2)
    uv.set(graphicUv("speed", source[i] ?? 0, source[i + 1] ?? 0), i);
  return { ...part, material: "track oasis pit print", uvs: [uv] };
}

function signal(kit: Kit, s: number, l: number) {
  const front = s - 0.154;
  const back = s - 0.113;
  const spread = 0.187;
  kit.slab([front, back], [l - spread, l + spread], [2.4, 3.18], "doorDark");
  for (const [h, paint] of [
    [2.67, "exitGreen"],
    [2.99, "exitRed"],
  ] as const) {
    kit.slab(
      [front - 0.09, front],
      [l - 0.154, l + 0.154],
      [h + 0.11, h + 0.15],
      "doorDark",
    );
    for (const j of [-1, 0, 1]) {
      const width = j === 0 ? 0.097 : 0.073;
      kit.slab(
        [front - 0.012, front],
        [l - width, l + width],
        [h + j * 0.066 - 0.033, h + j * 0.066 + 0.033],
        paint,
      );
    }
  }
}

function speedZone(kit: Kit, print: Builder, s: number, fast: number) {
  const mark = (u: number, w: number) => kit.point([s + u, fast + w, 0.033]);
  graphicFace(
    print,
    [mark(-7, -1.13), mark(-7, 1.13), mark(-3.07, 1.13), mark(-3.07, -1.13)],
    "speed",
    0.25,
  );
  for (const sign of [-1, 1]) {
    const w = fast + sign * 1.94;
    for (let k = 0; k < 8; k++)
      kit.slab(
        [s - 10 + k * 1.27, s - 9.35 + k * 1.27],
        [w - 0.103, w + 0.103],
        [0.012, 0.029],
        "boxLine",
      );
  }
}
function rig(kit: Kit, s: number, l0: number, l1: number) {
  const h = gantry.clear + gantry.deck;
  for (const z of [l0, l1]) {
    kit.slab(
      [s - 0.37, s + 0.37],
      [z - 0.41, z + 0.41],
      [0.23, 1.48],
      "shutter",
    );
    for (const y of [1.11, 1.34])
      kit.slab(
        [s - 0.38, s + 0.38],
        [z - 0.421, z + 0.421],
        [y, y + 0.127],
        "capRed",
      );
    kit.slab(
      [s - 0.343, s - 0.284],
      [z - 0.23, z + 0.23],
      [2.16, 4.17],
      "pylon",
    );
    for (let k = 0; k < 4; k++)
      kit.slab(
        [s - 0.399, s - 0.339],
        [z - 0.153, z + 0.153],
        [2.292 + k * 0.48, 2.607 + k * 0.48],
        "exitGreen",
      );
  }
  for (let k = 0; k <= 6; k++) {
    const w = l0 + 0.59 + ((l1 - l0 - 1.18) * k) / 6;
    kit.beam([s, w, h], [s - 0.74, w, h + 0.42], 0.079, "rail");
    kit.slab(
      [s - 0.85, s - 0.59],
      [w - 0.342, w + 0.342],
      [h + 0.32, h + 0.57],
      "plaque",
    );
    kit.slab(
      [s - 0.84, s - 0.61],
      [w - 0.288, w + 0.288],
      [h + 0.295, h + 0.329],
      "lamp",
    );
  }
  const middle = (l0 + l1) / 2;
  kit.slab(
    [s - 0.32, s + 0.32],
    [middle - 1.97, middle + 1.97],
    [gantry.clear - 0.55, gantry.clear + 0.06],
    "plaque",
  );
  for (let i = -4; i <= 4; i++) {
    const c = middle + i * 0.4;
    kit.slab(
      [s - 0.353, s - 0.312],
      [c - 0.164, c + 0.164],
      [gantry.clear - 0.437, gantry.clear - 0.123],
      "exitGreen",
    );
  }
}

function arch(
  kit: Kit,
  print: Builder,
  s: number,
  [l0, l1]: [number, number],
  sign: number,
) {
  const { clear, deck, post } = gantry;
  rig(kit, s, l0, l1);
  for (const l of [l0, l1]) {
    kit.slab(
      [s - post / 2, s + post / 2],
      [l - post / 2, l + post / 2],
      [0, clear + deck],
      "pitGreen",
    );
    kit.slab([s - post, s + post], [l - post, l + post], [0, 0.25], "steel");
  }
  kit.slab(
    [s - 0.3, s + 0.3],
    [l0 - post / 2, l1 + post / 2],
    [clear, clear + deck],
    "pitGreen",
  );
  kit.slab(
    [s - 0.32, s + 0.32],
    [l0 - post / 2, l1 + post / 2],
    [clear + deck, clear + deck + 0.12],
    "steel",
  );
  for (const direction of [-1, 1]) {
    const at = s + direction * 0.305;
    const a = direction * sign > 0 ? l0 : l1;
    const b = direction * sign > 0 ? l1 : l0;
    graphicFace(
      print,
      [
        kit.point([at, a, clear + 0.07]),
        kit.point([at, b, clear + 0.07]),
        kit.point([at, b, clear + deck - 0.06]),
        kit.point([at, a, clear + deck - 0.06]),
      ],
      "clock",
    );
  }
}

export function pitGates(
  list: Station[],
  track: StreetTrack,
  edges: LaneEdges,
  print: Builder,
): Part {
  const pit = track.pitLane;
  const sign = pitSign(track);
  const kit = new Kit(list, track.length, sign);
  for (const s of [pit.wallEnd - gantry.exit, pit.wallStart + gantry.entry]) {
    const edge = edges(s);
    if (!edge) continue;
    arch(kit, print, s, [edge[0] + 0.2, edge[1] - 0.4], sign);
  }
  speedZone(kit, print, pit.wallStart, pit.fastLane);
  signal(kit, pit.wallEnd - 2, pit.pitWall + 0.3);
  return kit.out.part("pit gantries", "track oasis pit paint");
}
