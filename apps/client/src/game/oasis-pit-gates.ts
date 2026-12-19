import type { LaneEdges } from "./desert-pitlane.ts";
import { Kit, lane } from "./oasis-pit-kit.ts";
import { pitSign, type StreetTrack } from "./street-layout.ts";
import type { Part, Station } from "./training-layout.ts";

const { gantry } = lane;

function face(kit: Kit, s: number, [l0, l1]: [number, number], toward: number) {
  const { clear, deck, clock, screen } = gantry;
  const mid = (l0 + l1) / 2;
  const front = s + toward * 0.36;
  const plate = (
    l: [number, number],
    h: [number, number],
    paint: "clockFace" | "pylonScreen" | "signWhite" | "plaque",
  ) => {
    kit.slab([Math.min(s, front), Math.max(s, front) + 0.001], l, h, paint);
  };
  plate(
    [mid - clock / 2, mid + clock / 2],
    [clear + 0.2, clear + 0.2 + clock],
    "clockFace",
  );
  for (const side of [-1, 1])
    plate(
      [
        mid + side * (clock / 2 + 0.25) - (side > 0 ? 0 : screen),
        mid + side * (clock / 2 + 0.25) + (side > 0 ? screen : 0),
      ],
      [clear + 0.35, clear + deck - 0.35],
      "pylonScreen",
    );
  plate(
    [l0 + 0.3, l1 - 0.3],
    [clear + deck - 0.22, clear + deck - 0.12],
    "signWhite",
  );
  const hands = s + toward * 0.4;
  const centre = clear + 0.2 + clock / 2;
  kit.beam(
    [hands, mid, centre],
    [hands, mid, centre + clock * 0.38],
    0.07,
    "plaque",
  );
  kit.beam(
    [hands, mid, centre],
    [hands, mid + clock * 0.28, centre + 0.05],
    0.07,
    "plaque",
  );
}

function arch(kit: Kit, s: number, [l0, l1]: [number, number]) {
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
  face(kit, s - 0.3, [l0, l1], -1);
  face(kit, s + 0.3, [l0, l1], 1);
}

export function pitGates(
  list: Station[],
  track: StreetTrack,
  edges: LaneEdges,
): Part {
  const pit = track.pitLane;
  const kit = new Kit(list, track.length, pitSign(track));
  for (const s of [pit.wallEnd - gantry.exit, pit.wallStart + gantry.entry]) {
    const edge = edges(s);
    if (!edge) continue;
    arch(kit, s, [edge[0] + 0.2, edge[1] - 0.4]);
  }
  return kit.out.part("pit gantries", "track oasis pit paint");
}
