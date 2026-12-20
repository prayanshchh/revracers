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

function arch(
  kit: Kit,
  print: Builder,
  s: number,
  [l0, l1]: [number, number],
  sign: number,
) {
  const { clear, deck, post } = gantry;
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
  signal(kit, pit.wallEnd - 2, pit.pitWall + 1);
  return kit.out.part("pit gantries", "track oasis pit paint");
}
