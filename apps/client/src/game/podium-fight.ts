import type { Celebrant } from "./celebrant.ts";
import {
  footwork,
  gaze,
  layers,
  lookAt,
  type Move,
  pump,
  sequence,
  shield,
  type Spot,
  stand,
  together,
} from "./celebration-moves.ts";
import { mix, span, type V3, wander } from "./crew-motion.ts";
import type { Medallist } from "./podium-glory.ts";
import {
  aimed,
  carriedBy,
  gripBottle,
  pointed,
  type PropKey,
} from "./podium-props.ts";
import { facing, over } from "./podium-scripts.ts";

type Aim = (now: number) => V3;

interface Beat {
  voice: number;
  squint: number;
  bothHands: boolean;
  step: (toward: number) => Spot;
  pose: (toward: number) => Move;
  look: (body: Celebrant, toward: number, target: Aim) => Aim;
  bottle: (body: Celebrant, target: Aim) => Omit<PropKey, "at">;
}

const wave = (now: number, rate: number, size: number, late = 0) =>
  size * Math.sin(now * rate + late);

const shake: Beat = {
  voice: 0.35,
  squint: 0,
  bothHands: true,
  step: (toward) => ({ dx: 0, dy: 0, yaw: toward * 0.65 }),
  pose: () =>
    stand((t) => ({
      lead: 0.2,
      wide: 0.46,
      low: 0.21 + wave(t, 9.5, 0.04),
      lean: 0.34 + wave(t, 9.5, 0.06, 1),
      side: wave(t, 4.7, 0.1),
      twist: wave(t, 4.7, 0.14, 0.6),
    })),
  look: (_body, _toward, target) => target,
  bottle: (body) => ({
    where: carriedBy(body, [0.27, -0.04, -0.34]),
    axis: pointed(body, (now) => [0.3, wave(now, 4.7, 0.25), 1]),
    shake: 0.13,
  }),
};

const spray: Beat = {
  voice: 0.75,
  squint: 0.15,
  bothHands: true,
  step: (toward) => ({ dx: toward * 0.14, dy: -0.04, yaw: toward }),
  pose: () =>
    stand((t) => ({
      lead: 0.44,
      wide: 0.38,
      low: 0.2 + wave(t, 5.6, 0.05),
      ahead: -0.02 + wave(t, 5.6, 0.05, 0.8),
      lean: 0.32 - wave(t, 5.6, 0.12),
      side: wave(t, 3.7, 0.09),
      twist: wave(t, 3.7, 0.16),
    })),
  look: (_body, _toward, target) => target,
  bottle: (body, target) => {
    const where = carriedBy(body, (now) => [
      0.17,
      -0.13,
      -0.24 + wave(now, 5.6, 0.05),
    ]);
    return {
      where,
      axis: aimed(where, target, (now) => 0.24 + wave(now, 7.5, 0.16)),
      shake: 0.04,
      spray: true,
    };
  },
};

const duck: Beat = {
  voice: 0.45,
  squint: 1,
  bothHands: false,
  step: (toward) => ({ dx: -toward * 0.12, dy: 0.1, yaw: -toward * 0.35 }),
  pose: (toward) =>
    together(
      stand((t) => ({
        lead: toward * 0.24,
        wide: 0.42,
        low: 0.29 + wave(t, 8, 0.02),
        ahead: -0.04,
        lean: 0.52,
        side: -toward * 0.24,
        twist: -toward * 0.4,
      })),
      shield(1),
    ),
  look: (body, toward) => () => body.stage([0.9, -toward * 0.5, 0.75]),
  bottle: (body) => ({
    where: carriedBy(body, [0.24, -0.16, -0.34]),
    axis: pointed(body, [0.5, -0.5, 1]),
  }),
};

const shower: Beat = {
  voice: 1,
  squint: 0.3,
  bothHands: false,
  step: (toward) => ({ dx: 0, dy: -0.06, yaw: toward * 0.3 }),
  pose: () =>
    together(
      stand((t) => ({
        lead: 0.12,
        wide: 0.46,
        low: 0.08 + wave(t, 6.4, 0.05),
        ahead: 0.03,
        lean: -0.16 + wave(t, 6.4, 0.06),
        side: wave(t, 3.2, 0.12),
      })),
      pump(1),
    ),
  look: (body) => () => body.stage([3, 0, 2.6]),
  bottle: (body) => ({
    where: carriedBy(body, (now) => [0.14, -0.27, 0.36 + wave(now, 6.4, 0.09)]),
    axis: pointed(body, (now) => [0.25, 0.25 + wave(now, 3.2, 0.3), 1]),
    shake: 0.05,
    spray: true,
  }),
};

const drink: Beat = {
  voice: 0.3,
  squint: 0.8,
  bothHands: true,
  step: (toward) => ({ dx: 0, dy: 0, yaw: toward * 0.4 }),
  pose: () =>
    stand((t) => ({
      lead: 0.16,
      wide: 0.36,
      low: 0.06 + wave(t, 4, 0.02),
      ahead: 0.05,
      lean: -0.24,
    })),
  look: (body) => () => body.stage([2, 0, 3.4]),
  bottle: (body) => ({
    where: carriedBy(body, [0.47, -0.08, 0.5]),
    axis: pointed(body, [-0.8, 0.14, -0.6]),
  }),
};

const crowd = -1;
const fights: [from: number, beat: Beat, at: number][][] = [
  [
    [-1, shake, crowd],
    [0.3, spray, 2],
    [1.1, duck, 1],
    [1.75, spray, 1],
    [2.75, shake, 2],
    [3.0, spray, 2],
    [3.95, shower, crowd],
  ],
  [
    [-1, shake, 0],
    [0.5, spray, 0],
    [1.9, duck, 0],
    [2.6, shake, 0],
    [2.9, spray, 0],
    [4.1, drink, 0],
  ],
  [
    [-1, shake, 0],
    [0.7, spray, 0],
    [1.95, shake, 0],
    [2.25, spray, 0],
    [3.15, duck, 0],
    [3.85, spray, 0],
  ],
];
const beatFade = 0.24;
const theEnd = 30;

interface Round {
  from: number;
  to: number;
  beat: Beat;
  toward: number;
  target: Aim;
}

export function sprayChampagne(
  place: number,
  { body, trophy, bottle }: Medallist,
  heads: (place: number) => V3,
  audience: V3,
  pace: number,
  trophyAt: V3,
): void {
  const home: V3 = [body.at.x, body.at.y, body.at.z];
  const script = fights[place] ?? [];
  const rounds = script.map(([from, beat, at], i): Round => {
    const everyone = at === crowd;
    return {
      from: from * pace,
      to: (script[i + 1]?.[0] ?? theEnd) * pace,
      beat,
      toward: everyone ? 0 : Math.sign(heads(at)[0] - home[0]),
      target: (now) =>
        everyone
          ? over(audience, wave(now, 2.6, 2.4), 0, 0)
          : over(heads(at), 0, 0, -0.08),
    };
  });
  const indexAt = (now: number) =>
    Math.max(
      0,
      rounds.findLastIndex(({ from }) => from <= now),
    );
  const level = (now: number, value: (beat: Beat) => number) => {
    const index = indexAt(now);
    const is = rounds[index];
    if (!is) return 0;
    const was = rounds[index - 1] ?? is;
    const k = span(now, is.from, is.from + beatFade);
    return mix(value(was.beat), value(is.beat), k);
  };
  trophy.play(trophyAt, []);
  bottle.play(
    body.stage([0.32, -0.04, 1.12]),
    rounds.flatMap(({ from, to, beat, target }) => {
      const pose = beat.bottle(body, target);
      return [
        { at: from < 0 ? from : from + beatFade, ...pose },
        { at: to - 0.02, ...pose, spray: false },
      ];
    }),
  );
  body.mood = () => 1;
  body.voice = (now) =>
    level(now, (beat) => beat.voice) *
    (0.75 + 0.25 * wander(now, body.seed, 5));
  body.squint = (now) => level(now, (beat) => beat.squint);
  body.routine = layers(
    footwork(home, (now) => {
      const { beat, toward } = rounds[indexAt(now)] ?? {
        beat: shake,
        toward: 0,
      };
      const { dx, dy, yaw } = beat.step(toward);
      return { dx, dy, yaw: facing + yaw };
    }),
    gaze(() => audience),
    sequence(
      rounds.map(({ from, to, beat, toward, target }) => {
        const pose = beat.pose(toward);
        const look = lookAt(beat.look(body, toward, target));
        return {
          from,
          to: to + 0.01,
          fade: beatFade,
          move: (draft, t, k, who) => {
            pose(draft, t, k, who);
            look(draft, t + from, k, who);
          },
        };
      }),
    ),
    (draft, now) => {
      const neck = level(now, ({ bothHands }) => Number(bothHands));
      gripBottle(bottle, neck)(draft, now, 1, body);
    },
  );
}
