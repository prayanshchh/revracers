import { hungWall, loosePart } from "./hung-print.ts";
import { drifts, footDrift } from "./barrier-drift.ts";
import {
  barrierBody,
  barrierFaces,
  cageParts,
  runPath,
  type Run,
  type StreetTrack,
  wallRuns,
} from "./street-layout.ts";
import {
  box,
  Builder,
  type Part,
  place,
  type Station,
  stationAt,
  up,
  wrap,
} from "./training-layout.ts";
import {
  type BoardSpan,
  boardNameAt,
  boardRow,
  wrapV,
} from "./trackside-plan.ts";
import { armcoParts } from "./venue-barriers.ts";

interface FenceSpan {
  side: string;
  from: number;
  to: number;
}

interface ApexBoard {
  side: string;
  at: number;
  out: number;
  board: string;
}

export interface DesertBarriers {
  boards: BoardSpan[];
  fences: FenceSpan[];
  apexBoards: ApexBoard[];
}

const bareRail = "bare";
const desertClimate = { rust: 0.16, damp: -0.75, drift: drifts.sand };
const shortest = 1;
const apexBoard = { wide: 2.3, tall: 1, thick: 0.28, turn: 0.4, sink: 0.02 };
const printBand = { low: 0.23, high: 0.77 };
const plainFoot = 0.17;
const plainHead = 0.9;

const signOf = (side: string) => (side === "left" ? 1 : -1);

function overlaps(
  run: Run,
  length: number,
  spans: { from: number; to: number }[],
): Run[] {
  const start = run.closed ? 0 : run.from;
  const end = start + (run.closed ? length : wrap(run.to - run.from, length));
  return spans.flatMap((span) => {
    const reach = wrap(span.to - span.from, length) || length;
    return [-length, 0, length].flatMap((shift) => {
      const from = Math.max(start, span.from + shift);
      const to = Math.min(end, span.from + shift + reach);
      return to - from > shortest
        ? [{ ...run, from: wrap(from, length), to, closed: false }]
        : [];
    });
  });
}

function wallSpans(boards: BoardSpan[], length: number, sign: number) {
  const spans: { from: number; to: number; bare: boolean }[] = [];
  boards.forEach((board, i) => {
    const to = boards[i + 1]?.from ?? length;
    const bare = boardNameAt(boards, board.from, sign) === bareRail;
    const last = spans[spans.length - 1];
    if (last?.bare === bare) last.to = to;
    else spans.push({ from: board.from, to, bare });
  });
  return spans;
}

function apexPart(list: Station[], length: number, boards: ApexBoard[]): Part {
  const builder = new Builder(1);
  const { wide, tall, thick, turn, sink } = apexBoard;
  for (const { side, at, out, board } of boards) {
    const sign = signOf(side);
    const station = stationAt(list, length, at);
    const base = place(station, sign * (station.half + out), -sink);
    const ahead = [-station.lz, 0, station.lx];
    const inward = [-sign * station.lx, 0, -sign * station.lz];
    const face = ahead.map(
      (v, k) => -v * Math.cos(turn) + (inward[k] ?? 0) * Math.sin(turn),
    );
    const right = [face[2] ?? 0, 0, -(face[0] ?? 0)];
    const spot = (across: number, rise: number, proud: number) =>
      base.map(
        (v, k) =>
          v +
          (right[k] ?? 0) * across +
          (up[k] ?? 0) * rise +
          (face[k] ?? 0) * proud,
      );
    const row = boardRow(board);
    box(
      builder,
      spot(0, tall / 2, -thick / 2),
      [wide / 2, tall / 2, thick / 2],
      [right, up, face],
      [[0, wrapV(row, plainHead)]],
    );
    const bands: [number, number, number, number][] = [
      [0, printBand.low, plainFoot, plainFoot],
      [printBand.low, printBand.high, plainFoot, plainHead],
      [printBand.high, 1, plainHead, plainHead],
    ];
    for (const [low, high, from, to] of bands) {
      const start = builder.count;
      const corners: [number, number, number, number][] = [
        [-0.5, low, 0, from],
        [0.5, low, 0.5, from],
        [0.5, high, 0.5, to],
        [-0.5, high, 0, to],
      ];
      for (const [across, rise, u, v] of corners)
        builder.vertex(spot(across * wide, rise * tall, 0.004), face, [
          [u, wrapV(row, v)],
        ]);
      builder.quad(start, start + 1, start + 2, start + 3);
    }
  }
  return builder.part("apex boards", "track wall wraps");
}

export function desertBarriers(
  list: Station[],
  track: StreetTrack,
  { boards, fences, apexBoards }: DesertBarriers,
): Part[] {
  const runs = wallRuns(track);
  const { length } = track;
  const walls = (bare: boolean) =>
    runs.flatMap((run) =>
      run.backed
        ? bare
          ? []
          : [run]
        : overlaps(
            run,
            length,
            wallSpans(boards, length, run.sign).filter(
              (span) => span.bare === bare,
            ),
          ),
    );
  const printed = walls(false);
  const open = walls(true);
  const fenced = runs.flatMap((run) =>
    overlaps(
      run,
      length,
      fences.filter(({ side }) => signOf(side) === run.sign),
    ),
  );
  const rails = armcoParts(
    list,
    length,
    open.map(({ from, to, sign }) => ({ from, to, side: sign })),
    () => null,
    desertClimate.rust,
  );
  const soil = new Builder(3);
  for (const run of open)
    footDrift(
      soil,
      runPath(list, length, run, 0, 0, boards),
      desertClimate.drift,
    );
  return [
    ...hungWall(barrierFaces(list, track, printed, boards), list),
    ...barrierBody(list, track, printed, desertClimate, boards),
    ...cageParts(list, track, fenced, desertClimate.rust, boards),
    rails.rails.part("armco rails", "track dune guard rail"),
    rails.posts.part("armco posts", "track fence steel"),
    soil.part("rail soil", "track barrier soil"),
    loosePart(apexPart(list, length, apexBoards)),
  ];
}
