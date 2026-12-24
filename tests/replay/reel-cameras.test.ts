import { beforeAll, describe, expect, test } from "vitest";
import type { CameraPose } from "../../apps/client/src/game/buildup-shots.ts";
import {
  carField,
  carStride,
  frameIndex,
} from "../../apps/client/src/game/frame-layout.ts";
import type { Air } from "../../apps/client/src/game/clear-air.ts";
import type { StoryClip } from "../../apps/client/src/game/highlights.ts";
import { openRoad } from "../../apps/client/src/game/open-road.ts";
import { ReelDirector } from "../../apps/client/src/game/reel-director.ts";
import { type Shot, shotPose } from "../../apps/client/src/game/reel-shots.ts";
import { ReplayTape, type Spot } from "../../apps/client/src/game/replay.ts";
import {
  TvCoverage,
  type TvPlan,
} from "../../apps/client/src/game/tv-cameras.ts";
import { layoutOf } from "../support/pit-drive.ts";
import { readRepoFile } from "../support/repo.ts";
import { type SpeedDreams, startCircuit } from "../support/speed-dreams.ts";

interface Walled extends SpeedDreams {
  _free: (pointer: number) => void;
  _sdTrackLength: () => number;
  _sdTrackBarrier: (x: number, y: number, out: number) => void;
}

interface Wall {
  gap: number;
  height: number;
}

type Walls = [left: Wall, right: Wall];

interface Circuit {
  length: number;
  coverage: TvCoverage;
  point: (distance: number, lateral: number) => Spot;
  roadLevel: (x: number, y: number) => number;
  walls: (x: number, y: number) => Walls;
  flags: Spot[];
  behindPitWall: (eye: Spot) => boolean;
  director: (light?: Spot, air?: Air) => ReelDirector;
}

const circuits = [
  "hill-country",
  "neon-boulevard",
  "dune-bay",
  "pearl-oasis",
  "monza",
];
const speed = 62;
const passAt = 6;
const seconds = 11;
const eyeLevel = 0.6;
const dry: Air = { sight: 3000, wet: false };
const storm: Air = { sight: 190, wet: true };

async function open(id: string): Promise<Circuit> {
  const m = await startCircuit<Walled>(undefined, id);
  const length = m._sdTrackLength();
  const out = m._malloc(64);
  const plan = JSON.parse(
    readRepoFile(`content/tracks/${id}/cameras.json`),
  ) as TvPlan;
  const point = (distance: number, lateral: number): Spot => {
    m._sdTrackLocal2Global(
      ((distance % length) + length) % length,
      lateral,
      out,
    );
    const [x = 0, y = 0, z = 0] = new Float32Array(m.HEAPF64.buffer, out, 3);
    return [x, y, z];
  };
  const road = Array.from({ length: Math.floor(length / 8) }, (_, k) =>
    point(k * 8, 0),
  );
  const coverage = new TvCoverage(plan, length);
  const pit = layoutOf(id);
  const walls = (x: number, y: number): Walls => {
    m._sdTrackBarrier(x, y, out);
    const v = new Float64Array(m.HEAPF64.buffer, out, 8);
    return [
      { gap: v[0] ?? 0, height: v[3] ?? -1 },
      { gap: v[4] ?? 0, height: v[7] ?? -1 },
    ];
  };
  const side = pit.side ?? 1;
  const middle = point(0, 0);
  const [left, right] = walls(middle[0], middle[1]);
  const flags = [
    side * pit.pitWall - pit.shift,
    side > 0 ? -right.gap : left.gap,
  ].map((lateral): Spot => {
    const [x, y, z] = point(0, lateral);
    return [x, y, z + 2.4];
  });
  const barriers = (x: number, y: number) => {
    m._sdTrackBarrier(x, y, out);
    return new Float64Array(m.HEAPF64.buffer, out, 8);
  };
  const terrain = { trackLength: () => length, trackPoint: point, barriers };
  const span = (pit.wallEnd - pit.wallStart + length) % length;
  const laneSide = Array.from({ length: Math.floor(span / 4) }, (_, k) =>
    [-0.3, 3, 7, 11].map((out) =>
      point(pit.wallStart + 2 + k * 4, side * (pit.pitWall + out) - pit.shift),
    ),
  );
  const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return {
    length,
    coverage,
    point,
    behindPitWall: (eye) =>
      laneSide.some(
        ([wall, ...lane]) =>
          wall && lane.some((at) => far(at, eye) < Math.min(3, far(wall, eye))),
      ),
    roadLevel: (x, y) => {
      const far = road.map((at) => Math.hypot(at[0] - x, at[1] - y));
      return road[far.indexOf(Math.min(...far))]?.[2] ?? 0;
    },
    walls,
    flags,
    director: (light = [0.6, 0.6, 0.5], air = dry) =>
      new ReelDirector({
        coverage,
        room: openRoad(terrain, pit),
        pit,
        flags,
        light,
        air,
      }),
  };
}

type Place = [distance: number, lateral: number, speed: number];

function filmed(
  circuit: Circuit,
  length: number,
  drive: (time: number) => Place[],
): ReplayTape {
  const tape = new ReplayTape(drive(0).length);
  for (let k = 0; k <= length * 30; k++) {
    const time = k / 30;
    const places = drive(time);
    const field = new Float64Array(places.length * carStride);
    places.forEach(([distance, lateral, pace], car) => {
      const a = circuit.point(distance - 1, lateral);
      const b = circuit.point(distance + 1, lateral);
      const size = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const [fx, fy, fz] = b.map((v, i) => (v - (a[i] ?? 0)) / size);
      const [x, y, z] = circuit.point(distance, lateral);
      const pose = [fx, fy, fz, 0, -(fy ?? 0), fx, 0, 0, 0, 0, 1, 0];
      field.set(
        [...pose.map((v) => v ?? 0), x, y, z + 0.3, 1],
        car * carStride,
      );
      field[car * carStride + carField.speed] = pace;
      field[car * carStride + carField.toMiddle] = lateral;
      field[car * carStride + carField.distance] =
        ((distance % circuit.length) + circuit.length) % circuit.length;
    });
    const frame = new Float64Array(frameIndex.size);
    frame[frameIndex.time] = time;
    tape.record(frame, field);
  }
  return tape;
}

function battle(circuit: Circuit, start: number): ReplayTape {
  return filmed(circuit, seconds, (time) =>
    [0, 4.5 * (passAt - time)].map((gap, car) => [
      start + speed * time + gap,
      car === 0 ? 1.7 : -1.7,
      speed,
    ]),
  );
}

function clip(
  kind: StoryClip["kind"],
  time: number,
  tape: ReplayTape,
  passes: StoryClip["passes"] = [],
  detail = "",
): StoryClip {
  return {
    kind,
    time,
    from: 0,
    to: tape.end,
    car: 0,
    rival: kind === "pass" ? 1 : null,
    passes,
    detail,
    lap: 2,
    tape,
  };
}

function overtake(tape: ReplayTape): StoryClip {
  const move = { time: passAt, passer: 0, passed: 1, position: 4, lap: 2 };
  return clip("pass", passAt, tape, [move]);
}

function inPicture({ eye, target, fov }: CameraPose, at: Spot) {
  const sub = (a: Spot, b: Spot): Spot => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
  ];
  const dot = (a: Spot, b: Spot) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Spot, b: Spot): Spot => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: Spot): Spot => {
    const size = Math.hypot(...a);
    return [a[0] / size, a[1] / size, a[2] / size];
  };
  const forward = unit(sub(target, eye));
  const right = unit(cross(forward, [0, 0, 1]));
  const up = cross(right, forward);
  const line = sub(at, eye);
  const deep = dot(line, forward);
  const tall = Math.tan((fov * Math.PI) / 360);
  return {
    x: dot(line, right) / deep / tall / (16 / 9),
    y: dot(line, up) / deep / tall,
    ahead: deep > 0,
    share: 5.5 / (2 * Math.hypot(...line) * tall * (16 / 9)),
  };
}

function bearing(tape: ReplayTape, shot: Shot, time: number, car = 0): number {
  const at = Math.max(shot.from, Math.min(shot.to, time));
  const { eye } = shotPose(tape, shot, at);
  const [x, y] = tape.spot(at, car);
  const [bx, by] = tape.spot(at - 0.2, car);
  const [ax, ay] = tape.spot(at + 0.2, car);
  return Math.atan2(eye[1] - y, eye[0] - x) - Math.atan2(ay - by, ax - bx);
}

function wheelsOf(tape: ReplayTape, time: number, car: number): Spot[] {
  const { at, forward, left } = tape.body(time, car);
  return [-1.8, 1.8].flatMap((along) =>
    [-0.95, 0.95].map((aside): Spot => [
      at[0] + forward[0] * along + left[0] * aside,
      at[1] + forward[1] * along + left[1] * aside,
      at[2] - 0.3,
    ]),
  );
}

function standsBefore(eye: Spot, seen: Spot, other: Spot): boolean {
  const line = seen.map((v, i) => v - (eye[i] ?? 0));
  const toOther = other.map((v, i) => v - (eye[i] ?? 0));
  const along = line.reduce((sum, v, i) => sum + v * (toOther[i] ?? 0), 0);
  const share = along / Math.hypot(...line) ** 2;
  if (share <= 0 || share >= 1) return false;
  return Math.hypot(...toOther.map((v, i) => v - (line[i] ?? 0) * share)) < 0.6;
}

function degreesApart(a: number, b: number): number {
  return (
    Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * (180 / Math.PI)
  );
}

function carShare(tape: ReplayTape, shot: Shot, time: number, car = 0): number {
  const seen = inPicture(shotPose(tape, shot, time), tape.spot(time, car));
  const turn = bearing(tape, shot, time, car);
  const wide =
    seen.share *
    (Math.abs(Math.sin(turn)) + (2 / 5.5) * Math.abs(Math.cos(turn)));
  const inside = Math.abs(seen.x) + 0.7 * wide < 1.03 && Math.abs(seen.y) < 0.9;
  return seen.ahead && inside ? wide : 0;
}

function timesOf({ from, to }: Shot): number[] {
  const count = Math.max(2, Math.round((to - from) * 30));
  return Array.from(
    { length: count },
    (_, k) => from + (k * (to - from)) / count,
  );
}

function weakFinish(tape: ReplayTape, shot: Shot, least: number): string[] {
  return timesOf(shot).flatMap((time) => {
    const share = carShare(tape, shot, time);
    const other = carShare(tape, shot, time, 1);
    return [
      ...(share < least ? [`${shot.view.kind} ${share.toFixed(2)}`] : []),
      ...(other > share * 1.05 ? [`${shot.view.kind} shows another car`] : []),
    ];
  });
}

function flagAtLine(
  tape: ReplayTape,
  shots: Shot[],
  line: number,
  flag: Spot | undefined,
): boolean {
  const over = shots.find(({ from, to }) => from < line && to > line);
  if (!over || !flag) return false;
  const { ahead, x, y } = inPicture(shotPose(tape, over, line), flag);
  return ahead && Math.abs(x) < 1 && Math.abs(y) < 1;
}

function blockedBy(circuit: Circuit, eye: Spot, car: Spot): number | null {
  const range = Math.hypot(car[0] - eye[0], car[1] - eye[1]);
  let before: Walls | null = null;
  for (let along = 0; along <= range; along += 1.5) {
    const t = along / range;
    const [x, y, z] = car.map((v, k) => v + ((eye[k] ?? 0) - v) * t);
    const now = circuit.walls(x ?? 0, y ?? 0);
    const sight = (z ?? 0) - circuit.roadLevel(x ?? 0, y ?? 0) + 0.4;
    if (before && [0, 1].some((side) => behind(before, now, side, sight)))
      return along;
    before = now;
  }
  return null;
}

function behind(
  before: Walls | null,
  now: Walls,
  side: number,
  sight: number,
): boolean {
  const was = before?.[side];
  const wall = now[side];
  if (!was || !wall || was.gap <= 0 || wall.gap > 0) return false;
  return wall.height >= 0 && sight < wall.height;
}

describe.each(circuits)("television cameras at %s", (id) => {
  let circuit: Circuit;
  beforeAll(async () => {
    circuit = await open(id);
  });

  test("the cameras see nearly all of the lap", () => {
    const { coverage, length } = circuit;
    const seen = (d: number) =>
      coverage.plan.cameras.some((c) => coverage.leftToSee(c, d % length) >= 0);
    let bare = 0;
    for (let d = 0; d < length; d += 20) if (!seen(d)) bare += 20;
    expect(bare / length).toBeLessThan(0.05);
  });

  test("no wall stands between a camera and the road it covers", () => {
    const hidden: string[] = [];
    const { coverage, length } = circuit;
    coverage.plan.cameras.forEach(({ eye, sees }, index) => {
      for (const [from, to] of sees) {
        const span = (((to - from) % length) + length) % length;
        for (let d = 0; d <= span; d += 40) {
          const [x, y, z] = circuit.point(from + d, 0);
          const wall = blockedBy(circuit, eye, [x, y, z + eyeLevel]);
          if (wall !== null)
            hidden.push(`${String(index)} at ${String(from + d)}`);
        }
      }
    });
    expect(hidden).toEqual([]);
  });

  test("an overtake anywhere on the lap is cut from several angles that keep both cars in a steady picture", () => {
    const wrong: string[] = [];
    let fromTrackside = 0;
    let replays = 0;
    let cuts = 0;
    let alike = 0;
    for (let start = 0; start < circuit.length; start += circuit.length / 14) {
      const tape = battle(circuit, start);
      const shots = circuit.director().edit(overtake(tape));
      const place = `${String(Math.round(start))} m`;
      if (shots.some((s) => s.view.kind === "trackside")) fromTrackside++;
      if (new Set(shots.map((s) => JSON.stringify(s.view))).size < 2)
        wrong.push(
          `${place}: only ${shots.map((s) => `${s.view.kind} ${(s.from - passAt).toFixed(1)}..${(s.to - passAt).toFixed(1)}`).join(", ")}`,
        );
      const again = shots.find((s) => s.rate < 0.5);
      if (again) {
        replays++;
        const middle = (again.from + again.to) / 2;
        const view = bearing(tape, again, middle);
        for (const live of shots.filter((s) => s.rate === 1))
          if (degreesApart(view, bearing(tape, live, middle)) < 30)
            wrong.push(
              `${place}: the replay repeats the ${live.view.kind} view`,
            );
      }
      const live = shots.filter((s) => s.rate === 1);
      if (!live.some(({ from, to }) => from < passAt && to > passAt))
        wrong.push(`${place}: the pass itself is only seen in slow motion`);
      live.slice(1).forEach((next, k) => {
        const last = live[k];
        if (!last) return;
        cuts++;
        const turn = degreesApart(
          bearing(tape, last, last.to),
          bearing(tape, next, next.from),
        );
        if (turn < 20) alike++;
      });
      for (const shot of shots.filter((s) => s.view.kind !== "mounted")) {
        const poses = timesOf(shot).map((time) => shotPose(tape, shot, time));
        timesOf(shot).forEach((time, k) => {
          const pose = poses[k];
          if (!pose) return;
          for (const car of [0, 1]) {
            const seen = inPicture(pose, tape.spot(time, car));
            if (carShare(tape, shot, time, car) === 0)
              wrong.push(
                `${place}: ${shot.view.kind} loses car ${String(car)}`,
              );
            if (seen.share < 0.033 || seen.share > 0.9)
              wrong.push(
                `${place}: ${shot.view.kind} size ${seen.share.toFixed(2)}`,
              );
          }
        });
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(fromTrackside).toBeGreaterThan(9);
    expect(replays).toBeGreaterThan(8);
    expect([cuts, alike]).toEqual([cuts, 0]);
  });

  test("overtakes in a row get slow replays from different sides, with every wheel in the picture", () => {
    const director = circuit.director();
    const wrong: string[] = [];
    const sides: number[] = [];
    for (let k = 0; k < 5; k++) {
      const tape = battle(circuit, (k * circuit.length) / 5);
      const again = director.edit(overtake(tape)).find((s) => s.rate < 0.5);
      if (!again) continue;
      sides.push(bearing(tape, again, (again.from + again.to) / 2));
      if (again.view.kind === "mounted") continue;
      for (const time of timesOf(again))
        for (const car of again.cars)
          for (const wheel of wheelsOf(tape, time, car)) {
            const { x, y } = inPicture(shotPose(tape, again, time), wheel);
            if (Math.abs(x) > 1.05 || Math.abs(y) > 1.05)
              wrong.push(`replay ${String(k)} cuts car ${String(car)}`);
          }
    }
    sides.slice(1).forEach((side, k) => {
      if (degreesApart(side, sides[k] ?? 0) < 20)
        wrong.push(`replay ${String(k + 1)} looks like the one before`);
    });
    expect([...new Set(wrong)]).toEqual([]);
    expect(sides.length).toBeGreaterThan(2);
  });

  test("no third car drives in front of the two cars of an overtake", () => {
    const wrong: string[] = [];
    for (let k = 0; k < 5; k++) {
      const start = (k * circuit.length) / 5;
      const tape = filmed(circuit, seconds, (time) =>
        [0, 4.5 * (passAt - time), -9, 13].map((gap, car) => [
          start + speed * time + gap,
          [1.7, -1.7, 1.2, 1.2][car] ?? 0,
          speed,
        ]),
      );
      for (const shot of circuit.director().edit(overtake(tape))) {
        const times = timesOf(shot);
        for (const car of shot.cars) {
          const hidden = times.filter((time) =>
            [2, 3].some((other) =>
              standsBefore(
                shotPose(tape, shot, time).eye,
                tape.spot(time, car),
                tape.spot(time, other),
              ),
            ),
          );
          if (hidden.length > times.length / 10)
            wrong.push(`${String(k)}: ${shot.view.kind} hides ${String(car)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  test("the best lap never shows a moment the reel has already shown", () => {
    const lap = 40;
    const tape = filmed(circuit, lap, (time) =>
      [0, 4.5 * (20 - time)].map((gap, car) => [
        300 + speed * time + gap,
        car === 0 ? 1.7 : -1.7,
        speed,
      ]),
    );
    const director = circuit.director();
    const move = { time: 20, passer: 0, passed: 1, position: 4, lap: 2 };
    const told = director.edit(clip("pass", 20, tape, [move]));
    const best = director.edit({ ...clip("best", lap - 1, tape), to: lap - 1 });
    const twice = best.filter((shot) =>
      told.some(({ from, to }) => shot.from < to && shot.to > from),
    );
    expect(told.length).toBeGreaterThan(0);
    expect(twice).toEqual([]);
  });

  test("no free camera stands in the pit lane behind the pit wall", () => {
    const { length, coverage } = circuit;
    const { cameras } = coverage.plan;
    const hidden: string[] = [];
    for (let start = -700; start < 300; start += 50) {
      const tape = battle(circuit, start + length);
      const line = clip("winner", passAt, tape, [], "P1");
      const director = circuit.director();
      for (const shot of [
        ...director.edit(overtake(tape)),
        ...director.edit(line),
      ]) {
        const { view } = shot;
        if (view.kind === "trackside" && cameras.includes(view.camera))
          continue;
        for (const time of timesOf(shot))
          if (circuit.behindPitWall(shotPose(tape, shot, time).eye))
            hidden.push(`${String(start)} m: ${view.kind}`);
      }
    }
    expect([...new Set(hidden)]).toEqual([]);
  });

  test.each([
    ["by day", undefined],
    ["under floodlights", [0.3, 0.27, 0.915] as Spot],
  ])(
    "the finish is close enough to know the car in every frame %s",
    (_, light) => {
      const line = 6;
      const wrong: string[] = [];
      for (const lateral of [-4, 0, 4]) {
        const tape = filmed(circuit, line + 1.4, (time) => [
          [speed * (time - line), lateral, speed],
          [speed * (time - line) - 14, -lateral, speed],
        ]);
        for (const kind of ["winner", "finish"] as const) {
          const detail = kind === "winner" ? "P1" : "P9";
          const director = circuit.director(light);
          const shots = director.edit(clip(kind, line, tape, [], detail));
          const place = `${kind} at ${String(lateral)}`;
          if (!shots.some(({ from, to }) => from < line && to > line))
            wrong.push(`${place}: the line is not crossed`);
          const faults = shots.flatMap((shot) =>
            weakFinish(tape, shot, shot === shots.at(-1) ? 0.14 : 0.1),
          );
          const flag = circuit.flags[director.flagShown];
          if (kind === "winner" && !flagAtLine(tape, shots, line, flag))
            faults.push("no flag in the picture");
          wrong.push(...faults.map((fault) => `${place}: ${fault}`));
        }
      }
      expect([...new Set(wrong)]).toEqual([]);
    },
  );

  test("in heavy rain every view is close and never looks up a car's own spray", () => {
    const wrong: string[] = [];
    let shown = 0;
    for (let start = 0; start < circuit.length; start += circuit.length / 14) {
      const tape = battle(circuit, start);
      const director = circuit.director(undefined, storm);
      const shots = director.edit(overtake(tape));
      if (shots.length > 0) shown++;
      for (const shot of shots)
        for (const time of timesOf(shot))
          for (const car of shot.cars) {
            const { eye } = shotPose(tape, shot, time);
            const at = tape.spot(time, car);
            const far = Math.hypot(eye[0] - at[0], eye[1] - at[1]);
            const behind =
              degreesApart(bearing(tape, shot, time, car), 0) > 150;
            if (far > 80 || (behind && far > 9))
              wrong.push(
                `${String(Math.round(start))} m: ${shot.view.kind} ${far.toFixed(0)} m`,
              );
          }
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(shown).toBeGreaterThan(11);
  });

  test("a long slide down the order shows the hit and then the cars going by", () => {
    const hit = 6;
    const pace = 34;
    const passing = [13, 14.2, 16, 19.5, 22, 24];
    const tape = filmed(circuit, 28, (time) => {
      const own = pace * time + (speed - pace) * Math.min(time, hit);
      const others = passing.map((at): Place => {
        const met = pace * at + (speed - pace) * hit;
        return [300 + met + speed * (time - at), -3, speed];
      });
      return [[300 + own, 2, time < hit ? speed : pace], ...others];
    });
    const passes = passing.map((time, k) => ({
      time,
      passer: k + 1,
      passed: 0,
      position: 10 + k,
      lap: 2,
    }));
    const shots = circuit.director().edit(clip("slip", hit, tape, passes));
    expect(shots.some(({ from, to }) => from < hit && to > hit)).toBe(true);
    const later = shots.filter(({ from }) => from > hit + 1);
    const seen = passing.filter((at) =>
      later.some(({ from, to }) => at > from && at < to),
    );
    expect(later).toHaveLength(2);
    expect(seen.length).toBeGreaterThan(2);
  });
});
