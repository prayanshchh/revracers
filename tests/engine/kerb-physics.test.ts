import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  roadEdge,
  type Station,
  stationAt,
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import { repoRoot } from "../support/repo.ts";
import {
  type SpeedDreams,
  startCircuit,
  wasm,
} from "../support/speed-dreams.ts";

interface Span {
  kind: string;
  side: string;
  from: number;
  to: number;
  width?: number;
}

type Track = TrainingTrack & { width: number; surfaces: Span[] };

interface Frame {
  pit: { wallStart: number; wallEnd: number; ramp: number } | null;
}

const circuits = [
  "hill-country",
  "pearl-oasis",
  "monza",
  "dune-bay",
  "neon-boulevard",
  "training-ground",
];
const ramp = 16;
const kerbHeight = 0.02;
const step = 0.25;
const lapSlack = 0.1;

function read(file: string): unknown {
  return JSON.parse(readFileSync(path.join(repoRoot, file), "utf8"));
}

type Height = (distance: number, lateral: number) => number;

function heights(m: SpeedDreams): Height {
  const pointer = m._malloc(12);
  return (distance, lateral) => {
    m._sdTrackLocal2Global(distance, lateral, pointer);
    return new Float32Array(m.HEAPF32.buffer, pointer, 3)[2] ?? 0;
  };
}

function nearPit(frame: Frame, length: number, distance: number): boolean {
  const pit = frame.pit;
  if (!pit) return false;
  const lap = (value: number) => ((value % length) + length) % length;
  const reach = pit.ramp + 20;
  return (
    lap(distance - pit.wallStart + reach) <=
    lap(pit.wallEnd - pit.wallStart) + 2 * reach
  );
}

function rises(
  heightAt: Height,
  distance: number,
  sign: number,
  half: number,
  reach: number,
): number[] {
  const z = (l: number) => heightAt(distance, sign * l);
  const inner = z(half - 0.5);
  const slope = (inner - z(half - 1)) / 0.5;
  const out: number[] = [];
  for (let l = half; l <= half + reach + 1e-6; l += step)
    out.push(z(l) - inner - slope * (l - half + 0.5));
  return out;
}

interface Probe {
  name: string;
  painted: number;
  early: number;
  start: number;
  level: number;
  extra: number;
  top: number;
  flat: number;
}

function sizeOf(span: Span, length: number): number {
  return span.from <= span.to
    ? span.to - span.from
    : length - span.from + span.to;
}

function probe(
  heightAt: Height,
  track: Track,
  list: Station[],
  span: Span,
): Probe {
  const size = sizeOf(span, track.length);
  const middle = (span.from + size / 2) % track.length;
  const half = track.width / 2;
  const sign = span.side === "left" ? 1 : -1;
  const paintedAt = (d: number) =>
    roadEdge(stationAt(list, track.length, d), sign);
  const painted = paintedAt(middle);
  const edge = (d: number) =>
    Math.min(half, ...[-1, 0, 1].map((k) => paintedAt(d + k * lapSlack)));
  const extra = Math.max(painted - half, 0);
  const before = Math.max(0, Math.floor((extra - 0.3) / step));
  const halfWay = Math.round((span.width ?? 1.5) / 2 / step);
  const reach = extra + half - edge(middle) + (span.width ?? 1.5);
  let top = 0;
  let flat = 0;
  let early = 0;
  let start = 0;
  for (let d = middle - 0.6; d <= middle + 0.6; d += 0.1) {
    const lift = rises(heightAt, d, sign, edge(d), reach);
    early = Math.max(early, lift[0] ?? 0);
    start = Math.max(start, lift[halfWay] ?? 0);
    top = Math.max(top, ...lift.slice(before));
    flat = Math.max(flat, ...lift.slice(0, before).map(Math.abs));
  }
  return {
    name: `${span.side} ${span.from.toFixed(0)}-${span.to.toFixed(0)} (+${extra.toFixed(2)} m)`,
    level: Math.min(size / 2 / ramp, 1),
    painted,
    early,
    start,
    extra,
    top,
    flat,
  };
}

function kerbProbes(heightAt: Height, id: string): Probe[] {
  const track = read(`content/tracks/${id}/track.json`) as Track;
  const frame = read(`content/tracks/${id}/sd-frame.json`) as Frame;
  const list = stations(track, null);
  return track.surfaces
    .filter(
      (span) =>
        span.kind === "kerb" &&
        sizeOf(span, track.length) / 2 / ramp >= 0.4 &&
        !nearPit(frame, track.length, span.from) &&
        !nearPit(frame, track.length, span.to),
    )
    .map((span) => probe(heightAt, track, list, span));
}

const mm = (probe: Probe, value: number) =>
  `${probe.name}: ${(value * 1000).toFixed(1)} mm`;

describe.runIf(existsSync(wasm))(
  "every painted kerb has its physics kerb",
  () => {
    test.each(circuits)(
      "%s kerbs rise where they are painted, and widened asphalt before them stays flat",
      async (id) => {
        const probes = kerbProbes(
          heights(await startCircuit(undefined, id)),
          id,
        );
        const widened = probes.filter((p) => p.extra >= 0.6);
        expect(
          probes
            .filter((p) => p.top < 0.6 * kerbHeight * p.level)
            .map((p) => mm(p, p.top)),
        ).toEqual([]);
        expect(
          widened.filter((p) => p.flat > 0.003).map((p) => mm(p, p.flat)),
        ).toEqual([]);
        if (id === "hill-country" || id === "pearl-oasis")
          expect(widened.length).toBeGreaterThan(3);
      },
      120000,
    );

    test("Austin's kerbs rise from the painted edge where the paint lies inside the physics road", async () => {
      const probes = kerbProbes(heights(await startCircuit()), "hill-country");
      const inside = probes.filter((p) => p.painted < 6.7);
      expect(inside.length).toBeGreaterThan(5);
      expect(
        inside.filter((p) => p.early > 0.001).map((p) => mm(p, p.early)),
      ).toEqual([]);
      expect(
        inside
          .filter((p) => p.start < 0.25 * kerbHeight * p.level)
          .map((p) => mm(p, p.start)),
      ).toEqual([]);
    }, 120000);
  },
);
