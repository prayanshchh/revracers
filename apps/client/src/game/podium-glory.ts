import type { Celebrant } from "./celebrant.ts";
import {
  bounce,
  clap,
  type Cue,
  footwork,
  gaze,
  hop,
  journey,
  layers,
  lookAt,
  type Move,
  pump,
  sequence,
  type Spot,
  stand,
  together,
  wave,
} from "./celebration-moves.ts";
import { mix, mixV, smooth, span, type V3, wander } from "./crew-motion.ts";
import {
  baseHold,
  carriedBy,
  cupHold,
  gripTrophy,
  held,
  type Hold,
  pointed,
  type Prop,
  type PropKey,
  stemHold,
} from "./podium-props.ts";
import { facing, over, type PointOf } from "./podium-scripts.ts";

export interface Medallist {
  body: Celebrant;
  official: Celebrant;
  trophy: Prop;
  bottle: Prop;
}

export interface CeremonyTimes {
  hand: number;
  raise: number;
}

const handedOver = 1.0;
const late = [0, 0.35, 0.6];
const offered: V3 = [0.32, 0, 0.88];
const stands = 2.05;

interface Glory {
  keys: PropKey[];
  steps: (now: number) => Spot;
  poses: Cue[];
  looks: Cue[];
  hold: (now: number) => Hold;
  hands: (now: number) => number[];
  joy: (now: number) => number;
  shouts: [number, number][];
  shut?: [number, number];
}

const during = (now: number, from: number, to: number, fade = 0.18) =>
  span(now, from, from + fade) * (1 - span(now, to - fade, to));

const calling =
  (shouts: [number, number][], seed: number) =>
  (now: number): number =>
    Math.max(0, ...shouts.map(([from, to]) => during(now, from, to))) *
    (0.82 + 0.18 * wander(now, seed, 6));

const sliding =
  (from: Hold, to: Hold, at: number) =>
  (now: number): Hold => {
    const u = smooth((now - at) / 0.4);
    return {
      height: mix(from.height, to.height, u),
      half: mix(from.half, to.half, u),
    };
  };

function winnerGlory(
  body: Celebrant,
  trophy: Prop,
  taken: number,
  raise: number,
): Glory {
  const paired = 7;
  const chest = carriedBy(body, [0.34, 0, -0.5]);
  const lips = carriedBy(body, [0.33, 0.1, -0.36]);
  const coil = carriedBy(body, [0.36, 0, -0.56]);
  const tilt = pointed(body, [-0.3, -0.14, 1]);
  const aloft = (up: number, side: number) =>
    carriedBy(body, [0.12 + 0.05 * (1 - up), side, 0.5 + 0.12 * up]);
  const kiss = raise - 1.3;
  const parade = raise + 2.6;
  return {
    keys: [
      { at: taken, where: chest },
      { at: kiss - 0.35, where: chest },
      { at: kiss, where: lips, axis: tilt },
      { at: raise - 0.6, where: lips, axis: tilt },
      { at: raise - 0.1, where: coil },
      ...Array.from({ length: 16 }, (_, i) => ({
        at: raise + 0.4 + i * 0.36,
        where: aloft(i % 2 === 0 ? 1 : 0, i < paired ? 0 : -0.25),
        axis: pointed(body, [0.05, 0.08 * Math.sin(i * 1.9), 1]),
      })),
    ],
    steps: (now) => ({
      dx: 0,
      dy: -0.08 * span(now, raise, raise + 0.5),
      yaw:
        facing +
        0.3 * wander(now, 2.2, 0.9) * span(now, raise + 1.2, raise + 2),
    }),
    poses: [
      {
        from: taken - 0.4,
        to: kiss,
        move: stand({ lead: 0.08, wide: 0.3, low: 0.02, lean: 0.03 }),
      },
      {
        from: kiss - 0.35,
        to: raise - 0.5,
        move: stand({ lead: 0.14, wide: 0.3, low: 0.05, lean: 0.2 }),
      },
      {
        from: raise - 0.55,
        to: raise,
        move: stand({ lead: 0.14, wide: 0.4, low: 0.17, lean: 0.26 }),
        fade: 0.25,
      },
      {
        from: raise - 0.05,
        to: 30,
        move: together(
          stand({ lead: 0.1, wide: 0.42, low: 0, ahead: 0.05, lean: -0.2 }),
          hop(0.15, 1.1),
        ),
        fade: 0.25,
      },
      {
        from: parade,
        to: 30,
        move: together(
          stand((t) => ({
            lead: 0.12,
            wide: 0.4,
            low: 0.03,
            lean: -0.12,
            side: 0.08 * Math.sin(t * 4.4),
          })),
          hop(0.1, 1.2),
          pump(1),
        ),
      },
    ],
    looks: [
      { from: kiss - 1.2, to: kiss, move: lookAt(() => trophy.tip()) },
      {
        from: kiss - 0.3,
        to: raise - 0.4,
        move: lookAt(() => mixV(trophy.at, trophy.tip(), 0.55)),
      },
      {
        from: raise,
        to: raise + 1.15,
        move: lookAt(() => over(trophy.tip(), 0, -0.25, 0)),
      },
    ],
    hold: sliding(cupHold, stemHold, raise - 0.55),
    hands: (now) => (now < parade ? [1, -1] : [-1]),
    joy: (now) => 0.6 + 0.4 * span(now, raise - 1.6, raise - 1.2),
    shouts: [
      [raise + 0.05, raise + 1.5],
      [raise + 1.8, raise + 2.6],
      [raise + 3.1, raise + 4.6],
    ],
    shut: [kiss - 0.1, raise - 0.6],
  };
}

function secondGlory(body: Celebrant, trophy: Prop, taken: number): Glory {
  const chest = carriedBy(body, [0.34, 0, -0.42]);
  const aloft = (up: number) => carriedBy(body, [0.1, -0.27, 0.47 + 0.13 * up]);
  const up = taken + 0.55;
  return {
    keys: [
      { at: taken, where: chest },
      { at: up - 0.2, where: carriedBy(body, [0.32, -0.12, -0.46]) },
      ...Array.from({ length: 24 }, (_, i) => ({
        at: up + 0.3 + i * 0.31,
        where: aloft(i % 2 === 0 ? 1 : 0),
        axis: pointed(body, [0.06, i % 2 === 0 ? -0.1 : -0.02, 1]),
      })),
    ],
    steps: (now) => ({
      dx: -0.08 * span(now, up, up + 0.6),
      dy: 0,
      yaw:
        facing + span(now, up, up + 0.7) * (-0.32 + 0.25 * wander(now, 4, 0.8)),
    }),
    poses: [
      {
        from: up - 0.45,
        to: up,
        move: stand({ lead: 0.1, wide: 0.34, low: 0.1, lean: 0.16 }),
      },
      {
        from: up - 0.1,
        to: 30,
        move: together(
          stand((t) => ({
            lead: -0.14,
            wide: 0.3,
            low: 0.035,
            lean: -0.1,
            side: 0.1 + 0.05 * Math.sin(t * 4.6),
          })),
          pump(1),
        ),
      },
    ],
    looks: [
      { from: up - 1.1, to: up - 0.1, move: lookAt(() => trophy.tip()) },
      { from: up + 0.1, to: up + 0.7, move: lookAt(() => trophy.tip()) },
    ],
    hold: sliding(cupHold, stemHold, up - 0.45),
    hands: (now) => (now < up - 0.15 ? [1, -1] : [-1]),
    joy: (now) => 0.55 + 0.45 * span(now, up - 0.8, up - 0.3),
    shouts: [
      [up, up + 0.9],
      [up + 2.2, up + 3.2],
      [up + 4.4, up + 5.6],
    ],
  };
}

function thirdGlory(
  body: Celebrant,
  trophy: Prop,
  taken: number,
  team: (now: number) => V3,
): Glory {
  const hug = carriedBy(body, [0.25, 0.03, -0.36]);
  const show = taken + 1.05;
  const lift = show + 2.6;
  const out = (now: number): V3 => [
    0.4,
    0.14 * Math.sin((now - show) * 2.4),
    -0.16 + 0.05 * Math.sin((now - show) * 7),
  ];
  const aloft = (up: number) => carriedBy(body, [0.14, 0.24, 0.45 + 0.13 * up]);
  return {
    keys: [
      { at: taken, where: carriedBy(body, [0.34, 0, -0.42]) },
      { at: taken + 0.3, where: hug, axis: pointed(body, [-0.16, 0.2, 1]) },
      { at: show - 0.2, where: hug, axis: pointed(body, [-0.16, 0.2, 1]) },
      {
        at: show + 0.25,
        where: carriedBy(body, out),
        axis: pointed(body, [0.34, 0, 1]),
      },
      {
        at: lift - 0.2,
        where: carriedBy(body, out),
        axis: pointed(body, [0.34, 0, 1]),
      },
      ...Array.from({ length: 14 }, (_, i) => ({
        at: lift + 0.25 + i * 0.34,
        where: aloft(i % 2 === 0 ? 1 : 0),
      })),
    ],
    steps: (now) => ({
      dx: 0,
      dy: -0.14 * span(now, show - 0.2, show + 0.3),
      yaw:
        facing -
        0.42 * span(now, show - 0.2, show + 0.4) +
        0.6 * span(now, lift - 0.1, lift + 0.6),
    }),
    poses: [
      {
        from: taken + 0.1,
        to: show,
        move: stand((t) => ({
          lead: 0.06,
          wide: 0.28,
          low: 0.03,
          lean: -0.12,
          side: 0.12 * Math.sin(t * 5),
          twist: 0.16 * Math.sin(t * 5),
        })),
      },
      {
        from: show - 0.25,
        to: lift,
        move: stand((t) => ({
          lead: -0.3,
          wide: 0.32,
          low: 0.13 + 0.04 * Math.sin(t * 7),
          ahead: -0.02,
          lean: 0.26,
        })),
      },
      {
        from: lift - 0.2,
        to: 30,
        move: together(
          stand({ lead: 0.1, wide: 0.34, low: 0.03, lean: -0.08, side: -0.08 }),
          bounce,
          pump(-1),
        ),
      },
    ],
    looks: [
      { from: taken - 0.4, to: taken + 0.35, move: lookAt(() => trophy.tip()) },
      { from: show - 0.1, to: lift, move: lookAt(team) },
    ],
    hold: sliding(cupHold, stemHold, lift - 0.4),
    hands: (now) => (now < lift - 0.15 ? [1, -1] : [1]),
    joy: () => 1,
    shouts: [
      [show + 0.1, show + 1.2],
      [show + 1.7, show + 2.5],
      [lift + 0.1, lift + 1.4],
    ],
  };
}

export function handTrophy(
  place: number,
  medallist: Medallist,
  times: CeremonyTimes,
  away: V3,
  point: PointOf,
  team: (now: number) => V3,
): void {
  const { body, official, trophy } = medallist;
  const hand = times.hand + (late[place] ?? 0);
  const taken = hand + 1.25;
  const glory =
    place === 0
      ? winnerGlory(body, trophy, taken, times.raise)
      : place === 1
        ? secondGlory(body, trophy, taken)
        : thirdGlory(body, trophy, taken, team);
  const given = held(official, offered);
  const meet = () =>
    mixV(official.stage([0.52, 0, 1.08]), body.stage([0.5, 0, 0.8]), 0.5);
  trophy.play(official.stage(offered), [
    { at: -1, where: given },
    { at: hand, where: given },
    { at: hand + 0.55, where: meet },
    { at: hand + 0.75, where: meet },
    ...glory.keys,
  ]);
  const crowd = (now: number): V3 => [
    body.at.x + 3.2 * wander(now, body.seed, 0.8),
    body.at.y - 9,
    body.at.z + stands + 0.7 * wander(now, body.seed + 3, 0.6),
  ];
  const greet: Move[] = [wave(-1), wave(1), clap];
  const { shut } = glory;
  body.mood = (now) => mix(0.5, glory.joy(now), span(now, hand, taken));
  body.voice = calling(glory.shouts, body.seed);
  body.squint = (now) => (shut ? during(now, ...shut) : 0);
  body.routine = layers(
    footwork([body.at.x, body.at.y, body.at.z], glory.steps),
    gaze(crowd),
    sequence([
      { from: -1, to: hand + 0.2, move: greet[place] ?? clap },
      ...glory.poses,
    ]),
    (draft, now) => {
      gripTrophy(trophy, glory.hold, glory.hands(now))(
        draft,
        now,
        span(now, hand + 0.12, hand + 0.62),
        body,
      );
    },
    sequence([
      {
        from: hand - 0.35,
        to: taken - 0.45,
        move: lookAt(() => over(point(official, "Head"), 0, 0, 0.42)),
      },
      { from: taken - 0.5, to: taken + 0.1, move: lookAt(() => trophy.tip()) },
      ...glory.looks,
    ]),
  );
  const near: V3 = [official.at.x, official.at.y, official.at.z];
  official.routine = layers(
    journey([
      { t: 0, at: near, yaw: official.at.yaw },
      { t: hand + handedOver, at: near, yaw: official.at.yaw },
      { t: hand + handedOver + 0.9, at: away, yaw: official.at.yaw },
    ]),
    gaze(() => point(body, "Head")),
    sequence([
      {
        from: -1,
        to: hand + handedOver - 0.15,
        move: gripTrophy(trophy, () => baseHold),
        fade: 0.3,
      },
      { from: hand + handedOver, to: 30, move: clap },
    ]),
  );
}
