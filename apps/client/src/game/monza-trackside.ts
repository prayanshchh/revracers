import type { Height } from "./monza-cutting.ts";
import { craneSolid } from "./crane-kit.ts";
import { hungWall, loosePart } from "./hung-print.ts";
import type { DesertVenue } from "./desert-layout.ts";
import { drifts } from "./barrier-drift.ts";
import {
  barrierBody,
  barrierFaces,
  cageParts,
  wallRuns,
} from "./street-layout.ts";
import {
  boardNameAt,
  boardRow,
  wrapV,
  type BoardSpan,
} from "./trackside-plan.ts";
import { fencedRuns } from "./monza-pit-lane.ts";
import { barrierLines } from "./open-corner.ts";
import { armcoParts, type Armco } from "./venue-barriers.ts";
import { gantryParts } from "./trackside-gantry.ts";
import { markerParts, craneParts, postParts } from "./trackside-props.ts";
import { type Part, wrap, gantryFrame, lamps } from "./training-layout.ts";
import {
  type MonzaKit,
  print,
  sign,
  charcoal,
  steel,
  white,
} from "./monza-kit.ts";

const railProud = 0.115;
const parkClimate = { rust: 0.8, damp: 0.85, drift: drifts.leaves };

function walls({ track, list }: MonzaKit, boards: BoardSpan[]) {
  const runs = barrierLines(wallRuns(track), list, track);
  const metal: Armco[] = [];
  boards.forEach((board, i) => {
    for (const side of [1, -1]) {
      const name = side > 0 ? board.left : board.right;
      if (name === "armco")
        metal.push({
          side,
          from: board.from,
          to: boards[i + 1]?.from ?? track.length,
        });
    }
  });
  const armco = armcoParts(
    list,
    track.length,
    metal,
    () => null,
    parkClimate.rust,
    railProud,
  );
  const faces = runs.map((run) => {
    const part = barrierFaces(
      list,
      track,
      [run],
      boards,
      "monza signs",
      (name) => (name === "italia" || name === "armco" ? 0 : 1),
    );
    const [uv, metres] = part.uvs;
    if (!uv || !metres) return part;
    for (let k = 0; k < metres.length; k += 4) {
      const s = metres[k] ?? 0;
      const isEnd = (metres[k + 4] ?? s) <= s;
      const at = wrap(s + (isEnd ? -0.001 : 0.001), track.length);
      const name = boardNameAt(boards, at, run.sign);
      const row =
        name === "italia"
          ? print.italia
          : name === "armco"
            ? print.rail
            : boardRow(name);
      uv[k + 1] = wrapV(row, 0);
      uv[k + 3] = wrapV(row, 1);
    }
    return part;
  });
  return [
    ...faces.flatMap((face) => hungWall(face, list)),
    ...barrierBody(list, track, runs, parkClimate, boards),
    ...cageParts(
      list,
      track,
      fencedRuns(runs, track),
      parkClimate.rust,
      boards,
    ),
    armco.rails.part("armco rails", "monza rails"),
    armco.posts.part("armco posts", "track fence steel"),
  ];
}

function startLights(kit: MonzaKit) {
  const { list, track } = kit;
  const { station, clear, beam } = gantryFrame(list, track);
  const f = kit.frame(track.startLine);
  const left = -station.wallLeft - 0.76;
  const right = track.pitLane.pitWall + 0.28;
  const width = right - left;
  const middle = (right + left) / 2;
  for (const side of [left, right]) {
    f.bar(0, clear * 0.5, side, 0.55, clear + 0.2, 0.52, steel);
    f.beam(
      [0, clear - 2.1, side],
      [0, clear, side - Math.sign(side) * 2.8],
      0.24,
      steel,
    );
    f.bar(0, clear + 0.92, side, 1.12, 2.46, 0.65, white);
  }
  f.bar(0, clear, middle, beam, beam, width, charcoal);
  f.bar(-beam / 2, clear - 0.68, 0, 0.22, 1.52, 2.79, charcoal);
  f.bar(0, clear + 1.32, middle, 1.05, 1.93, width, charcoal);
  sign(
    kit,
    f.at(-0.55, clear + 0.36, left),
    f.at(-0.55, clear + 0.36, right),
    1.93,
    print.monza,
  );
  sign(
    kit,
    f.at(0.56, clear + 0.4, right),
    f.at(0.56, clear + 0.4, left),
    1.84,
    print.tifosi,
    0,
    2,
  );
  for (const h of [0.33, 2.31]) {
    f.bar(0.54, clear + h, middle, 0.17, 0.13, width, white);
  }
  for (let i = 0; i < 14; i++) {
    const z = left + (i * width) / 14;
    f.beam(
      [0.34, clear - 0.24, z],
      [0.34, clear + 0.27, z + width / 14],
      0.084,
      steel,
    );
    f.bar(0.34, clear, z, 0.11, 0.63, 0.11, white);
  }
  for (let i = 0; i <= 14; i++)
    f.bar(0, clear + 2.77, left + (i * width) / 14, 0.067, 1, 0.067, steel);
  f.bar(0, clear + 3.2, middle, 0.09, 0.1, width, steel);
  return lamps(list, track);
}

function bridgeTitle(board: string, s: number) {
  const corners = [
    [550, 1150, print.rettifilo],
    [1720, 2290, print.roggia],
    [2340, 3030, print.lesmo],
    [3650, 4300, print.ascari],
    [4630, 5410, print.parabolica],
  ] as const;
  return (
    corners.find(([start, end]) => s > start && s < end)?.[2] ??
    (board === "revracers"
      ? print.race
      : board === "revracers 26"
        ? print.red
        : print.monza)
  );
}

function bridges(kit: MonzaKit, venue: DesertVenue): Part[] {
  const { list, track } = kit;
  const built = gantryParts(list, track.length, venue.gantries);
  const faces = venue.gantries.flatMap((spec) => {
    const part = gantryParts(list, track.length, [spec]).faces.part(
      "banner wraps",
      "monza aged signs",
    );
    const uv = part.uvs[0];
    if (!uv) return [];
    const row = bridgeTitle(spec.board, spec.at);
    const middle = wrapV(boardRow(spec.board), 0.5);
    for (let j = 0; j < uv.length; j += 2) {
      uv[j] = (uv[j] ?? 0) * 2;
      uv[j + 1] = wrapV(row, (uv[j + 1] ?? 0) < middle ? 1 : 0);
    }
    return [part];
  });
  return [
    startLights(kit),
    built.steel.part("overhead steel", "track gantry steel"),
    ...faces,
    built.deck.part("overhead deck", "track stand concrete"),
  ];
}

function nearestCranePad(
  kit: MonzaKit,
  venue: DesertVenue,
  x: number,
  z: number,
) {
  let best = Infinity,
    base = 0;
  for (const { at } of venue.cranes) {
    const st = kit.at(at);
    const r = (st.x - x) ** 2 + (st.z - z) ** 2;
    if (r < best) {
      best = r;
      base = st.y;
    }
  }
  return base;
}
export function trackside(kit: MonzaKit, venue: DesertVenue, ground: Height) {
  const { list, track } = kit;
  const { length } = track;
  const grade = () => null;
  const markers = markerParts(
    list,
    length,
    venue.markers,
    grade,
    boardRow("distance"),
  );
  const posts = postParts(list, length, venue.posts, grade);
  const cranes = craneParts(
    list,
    length,
    venue.cranes.filter(
      (spec, i) => spec.at - (venue.cranes[i - 1]?.at ?? 0) > 185,
    ),
    ground,
  );
  const { body, dark, pale, glass } = cranes;
  for (const mesh of [body, dark, pale, glass]) {
    for (let k = 1; k < mesh.position.length; k += 3) {
      const h = mesh.position[k] ?? 0;
      const x = mesh.position[k - 1] ?? 0,
        z = mesh.position[k + 1] ?? 0;
      const base = nearestCranePad(kit, venue, x, z);
      mesh.position[k] = h - Math.max(0, h - base - 5) * 0.36;
    }
  }
  return [
    ...walls(kit, venue.boards),
    ...bridges(kit, venue),
    loosePart(markers.faces.part("marker boards", "track wall wraps")),
    markers.posts.part("marker posts", "track pole steel"),
    posts.dark.part("marshal posts", "track prop dark"),
    posts.plate.part("marshal plates", "track stand canopy"),
    posts.housing.part("signal housings", "track prop dark"),
    posts.face.part("signal panels", "track service glass"),
    ...craneSolid(cranes),
  ];
}
