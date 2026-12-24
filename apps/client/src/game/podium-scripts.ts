import type { Celebrant } from "./celebrant.ts";
import {
  armsUp,
  bounce,
  cheer,
  clap,
  clapHigh,
  crouch,
  type Cue,
  dash,
  gaze,
  hop,
  journey,
  layers,
  type Move,
  narrow,
  pull,
  pump,
  rising,
  sequence,
  together,
  touch,
  wave,
} from "./celebration-moves.ts";
import { span, type V3, wander } from "./crew-motion.ts";
import { seeded } from "./random.ts";

export type PointOf = (body: Celebrant, bone: string) => V3;

export const facing = -Math.PI / 2;
export const over = (p: V3, dx: number, dy: number, dz: number): V3 => [
  p[0] + dx,
  p[1] + dy,
  p[2] + dz,
];

const wild = together(cheer, hop(0.2, 1.2));
const jumpy = together(armsUp, hop(0.16, 1.05));
const crowdPool: Move[] = [
  cheer,
  clap,
  clapHigh,
  armsUp,
  pull,
  wave(-1),
  wave(1),
  together(cheer, hop(0.12, 1.1)),
  together(clap, bounce),
  together(pump(-1), bounce),
];
const happyPool: Move[] = [
  wild,
  jumpy,
  cheer,
  clapHigh,
  together(cheer, hop(0.14, 1.3)),
];

const mixedPool: Move[] = [
  clap,
  wave(-1),
  wave(1),
  together(pump(1), bounce),
  together(pump(-1), bounce),
];

function fill(
  from: number,
  to: number,
  random: () => number,
  pool: Move[],
): Cue[] {
  const cues: Cue[] = [];
  let at = from + random() * 0.4;
  while (at < to - 0.8) {
    const length = 1.4 + random() * 1.8;
    const move = pool[Math.floor(random() * pool.length)] ?? cheer;
    cues.push({ from: at, to: Math.min(to, at + length), move });
    at += length - 0.3;
  }
  return cues;
}

export interface CarSpot {
  at: (forward: number, left: number, height: number) => V3;
  yaw: number;
}

const cockpit = { forward: 0.02, seat: 0.17 };
const perch = { forward: 0.72, height: 0.655 };
const landing = { forward: 0.85, left: 1.75 };
const greeting = { forward: 6.36, left: 1.05 };
const teamTimes = { jump: 0.35, land: 0.92, run: 1.05, meet: 2.4 };

const ahead =
  (body: Celebrant, spread: number): ((now: number) => V3) =>
  (now) =>
    body.stage([
      9,
      spread * wander(now, body.seed, 0.7),
      1.5 + 0.4 * wander(now, body.seed + 4, 0.5),
    ]);

export function climbOut(driver: Celebrant, car: CarSpot): void {
  driver.place(...car.at(cockpit.forward, 0, cockpit.seat), car.yaw);
  driver.routine = layers(
    narrow(0.1),
    rising(0, 1.35, 0.46),
    gaze(ahead(driver, 1.2)),
    sequence([
      { from: -1, to: 1.15, move: together(pump(1), pump(-1)), fade: 0.2 },
      { from: 1.0, to: 6, move: cheer, fade: 0.4 },
    ]),
  );
}

export function salute(driver: Celebrant, car: CarSpot): void {
  driver.place(...car.at(perch.forward, 0, perch.height), car.yaw);
  driver.routine = layers(
    narrow(0.115),
    gaze(ahead(driver, 3)),
    sequence([
      { from: -1, to: 1.7, move: armsUp, fade: 0.3 },
      { from: 1.5, to: 3.5, move: cheer },
      { from: 3.3, to: 5.2, move: pump(-1) },
      { from: 5.0, to: 12, move: armsUp },
    ]),
  );
}

export function meetTeam(
  driver: Celebrant,
  crew: Celebrant[],
  car: CarSpot,
  point: PointOf,
): void {
  const { jump, land, run, meet } = teamTimes;
  const start = car.at(perch.forward, 0, perch.height);
  const ground = car.at(landing.forward, landing.left, 0);
  const goal = car.at(greeting.forward, greeting.left, 0);
  const [, second, third, fourth] = crew;
  const shoulder = (member: Celebrant | undefined, side: string) => () =>
    member ? point(member, `clavicle_${side}`) : goal;
  driver.place(...start, car.yaw);
  driver.routine = layers(
    journey([
      { t: 0, at: start, yaw: car.yaw },
      { t: jump, at: start, yaw: car.yaw },
      { t: land, at: ground, yaw: car.yaw, leap: 0.34 },
    ]),
    dash({ from: run, to: meet, start: ground, end: goal, stride: 2.5 }),
    gaze(() => (third ? point(third, "Head") : goal)),
    sequence([
      { from: 0, to: jump, move: crouch, fade: 0.15 },
      { from: jump - 0.05, to: land, move: armsUp, fade: 0.12 },
      { from: land - 0.04, to: run + 0.1, move: crouch, fade: 0.08 },
      {
        from: meet - 0.2,
        to: 9,
        move: together(
          touch(1, "hug", shoulder(third, "r")),
          touch(-1, "hug", shoulder(third, "l")),
        ),
        fade: 0.3,
      },
    ]),
  );
  const onDriver = (bone: string, dx: number, dz: number) => () => {
    const at = point(driver, bone);
    return over(at, dx * Math.cos(car.yaw), 0, dz);
  };
  const close = new Map<Celebrant | undefined, Move>([
    [second, together(touch(-1, "pat", onDriver("Head", 0, 0.16)), pump(1))],
    [
      third,
      together(
        touch(1, "hug", onDriver("clavicle_r", 0.12, 0.02)),
        touch(-1, "hug", onDriver("clavicle_l", 0.12, 0.02)),
      ),
    ],
    [
      fourth,
      together(touch(1, "pat", onDriver("clavicle_l", 0, 0.1)), pump(-1)),
    ],
  ]);
  crew.forEach((member, j) => {
    const random = seeded(31 + j * 7);
    const held = close.get(member);
    exult(member);
    member.routine = layers(
      gaze(() => over(point(driver, "Head"), 0, 0, -0.1)),
      sequence(
        held
          ? [
              ...fill(-0.4, meet - 0.1, random, [cheer, clapHigh, armsUp]),
              { from: meet - 0.15, to: 9, move: held, fade: 0.3 },
            ]
          : fill(-0.4, 9, random, happyPool),
      ),
    );
  });
}

function exult(body: Celebrant): void {
  body.mood = (now) => 0.75 + 0.3 * wander(now, body.seed + 2, 0.5);
  body.voice = (now) => span(wander(now, body.seed + 5, 1.7), 0.1, 0.5);
}

export function cheerOn(body: Celebrant, focus: () => V3, peak: number): void {
  const random = seeded(Math.floor(body.seed * 9973));
  exult(body);
  body.routine = layers(
    gaze((now) =>
      over(
        focus(),
        0.3 * wander(now, body.seed, 0.3),
        0,
        -0.2 + 0.15 * wander(now, body.seed + 1, 0.4),
      ),
    ),
    sequence([
      ...fill(-0.6, peak, random, crowdPool),
      ...fill(peak + 0.1, 30, random, [...happyPool, ...mixedPool]),
    ]),
  );
}
