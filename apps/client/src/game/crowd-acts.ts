export const props = {
  none: 0,
  film: 1,
  filmOne: 2,
  sitFilm: 3,
  sitText: 4,
  drink: 5,
  sitDrink: 6,
  wave: 7,
  scarf: 8,
} as const;

export interface Act {
  clip: string;
  frames: number[];
  cycles: number;
  prop: number;
  pose?: string;
}

const act = (clip: string, frames: number[], cycles = 1, prop = 0): Act => ({
  clip,
  frames,
  cycles,
  prop,
});

const evenly = (count: number): number[] =>
  Array.from({ length: count }, (_, i) => i / count);

export const acts: Act[] = [
  act("sitRest", [0]),
  act("sitLean", [0]),
  act("sitLook", [0.2, 0.7]),
  act("sitChin", [0.5]),
  act("sitText", [0], 1, props.sitText),
  act("sitTalk", [0.5]),
  act("sitAway", [0.5]),
  act("sitDrink", [0.3], 1, props.sitDrink),
  act("sitClap", [0.04, 0.08], 13),
  act("sitFilm", [0], 1, props.sitFilm),
  act("sitCheer", [0, 0.16], 3),
  act("rise", [0.35, 0.65]),
  act("idle", [0]),
  act("hips", [0.5]),
  act("look", [0.5]),
  act("folded", [0]),
  act("rail", [0]),
  act("clap", [0.04, 0.08], 13),
  act("clapHigh", [0, 0.09], 6),
  act("armsUp", [0, 0.08, 0.79], 2),
  act("cheer", [0, 0.5], 4),
  act("jump", [0.06, 0.19], 4),
  act("pump", [0.13, 0.2], 6),
  act("fist", [0, 0.17], 3),
  act("wave", [0.12, 0.37], 2, props.wave),
  act("point", [0.5]),
  act("film", [0], 1, props.film),
  act("filmOne", [0], 1, props.filmOne),
  act("drink", [0.4], 1, props.drink),
  act("talk", [0.3]),
  act("shout", [0.25]),
  act("pole", evenly(3)),
  act("hold", [0]),
  act("spread", [0]),
  { ...act("scarf", [0], 1, props.scarf), pose: "spread" },
  act("walk", evenly(4)),
  act("grass", [0]),
  act("grassClap", [0.04, 0.08], 13),
];

export const spriteFrames = acts.reduce(
  (sum, { frames }) => sum + frames.length,
  0,
);

export const states = [
  "seatCalm",
  "seatHot",
  "standCalm",
  "standHot",
  "grassCalm",
  "grassHot",
  "railCalm",
  "railHot",
  "guestCalm",
  "guestHot",
  "stewardCalm",
  "stewardHot",
  "poleCalm",
  "poleHot",
  "spreadCalm",
  "spreadHot",
  "walkCalm",
  "walkHot",
  "holdCalm",
  "holdHot",
  "bearerCalm",
  "bearerHot",
] as const;

export const roles = {
  seat: 0,
  stand: 1,
  grass: 2,
  rail: 3,
  guest: 4,
  steward: 5,
  pole: 6,
  spread: 7,
  walk: 8,
  hold: 9,
  bearer: 10,
} as const;
export type Role = keyof typeof roles;

type Mixture = Record<string, number>;

const hot: Mixture = {
  clap: 2,
  clapHigh: 1,
  armsUp: 2,
  cheer: 1.5,
  jump: 0.8,
  pump: 1.2,
  fist: 1.5,
  wave: 1.4,
  point: 0.7,
  film: 2,
  filmOne: 1.3,
  shout: 0.6,
  scarf: 1.2,
};
const calm: Mixture = {
  idle: 3,
  hips: 2,
  look: 3,
  folded: 3,
  drink: 1,
  talk: 1.6,
  film: 1,
  filmOne: 1,
  clap: 1,
  point: 0.8,
  wave: 0.6,
  scarf: 0.8,
  armsUp: 0.6,
};

const mixtures: Record<(typeof states)[number], Mixture> = {
  seatCalm: {
    sitRest: 4,
    sitLean: 3,
    sitLook: 3,
    sitChin: 1.2,
    sitText: 1.5,
    sitTalk: 1.3,
    sitAway: 1.1,
    sitDrink: 0.9,
  },
  seatHot: { sitClap: 5, sitFilm: 5, sitCheer: 4, sitLook: 2 },
  standCalm: calm,
  standHot: hot,
  grassCalm: { grass: 1 },
  grassHot: { grassClap: 1 },
  railCalm: { rail: 9, idle: 2, talk: 2, folded: 1.5, look: 1.5 },
  railHot: { ...hot, rail: 3, jump: 0.3, pump: 0.6 },
  guestCalm: { idle: 3, hips: 2, talk: 4, drink: 3.5, look: 2, rail: 1.5 },
  guestHot: { clap: 4, film: 4, filmOne: 3, point: 1.5, armsUp: 1, rail: 2 },
  stewardCalm: { hips: 3, folded: 5, look: 3, idle: 5 },
  stewardHot: { hips: 3, folded: 5, look: 3, idle: 5 },
  poleCalm: { pole: 1 },
  poleHot: { pole: 1 },
  spreadCalm: { spread: 1 },
  spreadHot: { spread: 1 },
  walkCalm: { walk: 1 },
  walkHot: { walk: 1 },
  holdCalm: { hold: 1 },
  holdHot: { hold: 1 },
  bearerCalm: { spread: 1 },
  bearerHot: { spread: 1 },
};

export const choices = 24;

export function dealt(state: (typeof states)[number]): string[] {
  const entries = Object.entries(mixtures[state]);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let left = 0;
  const bounds = entries.map(([clip, weight]) => {
    left += weight / total;
    return { clip, end: left };
  });
  return Array.from(
    { length: choices },
    (_, i) =>
      bounds.find(({ end }) => (i + 0.5) / choices <= end)?.clip ??
      entries[0]?.[0] ??
      "idle",
  );
}
