import type { StreetTrack } from "./street-layout.ts";
import { boardRow, wrapV } from "./trackside-plan.ts";
import {
  Builder,
  place,
  type Station,
  stationAt,
  up,
} from "./training-layout.ts";

const sponsors = [
  "oasis prix",
  "voltara",
  "kestrel",
  "aurenne",
  "verdale",
  "maison",
  "nimbara",
  "oasis tag",
  "torqua",
  "albaren",
  "northwind",
  "marlowe",
  "kestrel",
  "oasis prix",
  "voltara",
];
const setback = 4.5;
const margin = 1.2;
const endClearance = 2;

interface Panel {
  start: number;
  end: number;
  inner: number;
  depth: number;
}

function panelAt(
  spans: Map<number, [number, number]>,
  apex: number,
  after: number,
): Panel | null {
  let best: Panel | null = null;
  for (
    let start = Math.max(apex - 108, after);
    start <= apex + 64;
    start += 3
  ) {
    let inner = 0;
    let outer = Infinity;
    for (let s = start - endClearance; s <= start + 52 + endClearance; s++) {
      const span = spans.get(s);
      if (!span) break;
      inner = Math.max(inner, span[0] + setback);
      outer = Math.min(outer, span[1] - margin);
      const end = s - endClearance;
      const depth = Math.min(outer - inner, (end - start) / 4);
      if (outer - inner < 5) break;
      if (depth >= 5 && depth > (best?.depth ?? 0))
        best = { start, end, inner, depth };
    }
  }
  return best;
}

function paintPanel(
  mesh: Builder,
  list: Station[],
  length: number,
  panel: Panel,
  side: number,
  row: number,
) {
  const { start, end, inner, depth } = panel;
  const first = mesh.count;
  for (let s = start; s <= end; s++) {
    const station = stationAt(list, length, s);
    const u = (side > 0 ? s - start : end - s) / (end - start);
    for (const v of [0, 1])
      mesh.vertex(place(station, side * (inner + v * depth), 0.003), up, [
        [0.5 * u, wrapV(row, v)],
      ]);
  }
  mesh.grid(end - start + 1, 2, first, side < 0);
}

function sealedSpans(sealed: [number, number, number][], side: number) {
  const spans = new Map<number, [number, number]>();
  for (const [s, low, high] of sealed)
    if (side * low > 0) spans.set(s, side > 0 ? [low, high] : [-high, -low]);
  return spans;
}

export function apronSponsors(
  list: Station[],
  track: StreetTrack & { sealed?: [number, number, number][] },
) {
  const mesh = new Builder(1);
  for (const side of [-1, 1]) {
    const spans = sealedSpans(track.sealed ?? [], side);
    let after = 0;
    for (const turn of track.turns ?? []) {
      if (side !== (turn.side === "right" ? 1 : -1)) continue;
      const panel = panelAt(spans, Math.round(turn.distance), after);
      if (!panel) continue;
      const row = boardRow(sponsors[turn.number - 1] ?? "revracers");
      paintPanel(mesh, list, track.length, panel, side, row);
      after = panel.end + 32;
    }
  }
  return mesh.part("runoff sponsors", "track words road paint");
}
