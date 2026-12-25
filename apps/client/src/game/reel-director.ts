import {
  type Beat,
  type Choice,
  closing,
  crossing,
  homing,
  passing,
  sweeping,
  type Taste,
} from "./camera-choice.ts";
import { speedAt } from "./camera-operator.ts";
import { mounts } from "./car-cameras.ts";
import { carField } from "./frame-layout.ts";
import { type MomentKind, type StoryClip, slipPlaces } from "./highlights.ts";
import { type Shot, showsCars, sideSeen, trackside } from "./reel-shots.ts";
import {
  type Ask,
  type Ground,
  mounted,
  type PathName,
  ReelViews,
} from "./reel-views.ts";
import type { ReplayTape, Spot } from "./replay.ts";
import { ahead } from "./tv-cameras.ts";

const shortestCut = 1.2;
const shortestShown = 0.8;
const mayJump = 1;
const slow = 0.36;
const slowest = 0.28;
const parked = 12;
const rolling = 1.5;
const longestStop = 3.6;
const besideStands = 2.5;
const splitEvery = 0.4;
const trim = 0.1;
const readable = 0.12;
const worthwhile = 1;
const apart = 1.5;
const plainlyLarger = 1.4;
const anotherSide = 0.5;
const closeFinish = 30;
const streamLead = 0.9;
const streamTail = 0.6;
const longestStream = 4.4;
const afterTheHit = 1.6;

type Angle = "ahead" | "afar" | "behind";
type Timing = (from: number, to: number) => Beat;

export class ReelDirector {
  private readonly views: ReelViews;
  private angles: Angle[] = ["ahead", "afar", "behind"];
  private rode = false;
  private replayedFrom: number | null = null;
  private style = "";
  private told = -Infinity;
  private shown: Pick<Beat, "from" | "to">[] = [];
  flagShown = 0;

  constructor(private readonly ground: Ground) {
    this.views = new ReelViews(ground);
  }

  private cover(tape: ReplayTape, ask: Ask, taste: Taste): Shot[] {
    const { views } = this;
    const whole = views.trackside(tape, ask, taste);
    if (whole) return [whole];
    const parts = views.attempt(() => this.inTwo(tape, ask, taste));
    if (parts.length > 0) return parts;
    for (let from = ask.from + splitEvery; from < ask.to - shortestCut;) {
      const late = views.trackside(tape, { ...ask, from }, taste);
      if (late) return [late];
      from += splitEvery;
    }
    return found(this.close(tape, ask));
  }

  private inTwo(tape: ReplayTape, ask: Ask, taste: Taste): Shot[] {
    const { views } = this;
    const last = ask.from + shortestCut;
    for (let to = ask.to - splitEvery; to >= last; to -= splitEvery) {
      const part = views.trackside(tape, { ...ask, to }, taste);
      if (!part) continue;
      if (ask.to - to < mayJump) return [part];
      const unlike = [...(ask.unlike ?? []), part];
      const rest = this.cover(tape, { ...ask, from: to, unlike }, taste);
      return rest.length > 0 ? [part, ...rest] : [];
    }
    return [];
  }

  private close(tape: ReplayTape, ask: Ask): Shot | null {
    const { views } = this;
    const least = ask.from + shortestCut - trim;
    for (let { to } = ask; to >= least; to -= 2 * trim) {
      const part = { ...ask, to };
      const near = views.wet ? views.beside(tape, part) : null;
      const shot = near ?? views.hover(tape, part) ?? views.onCar(tape, part);
      if (shot) return shot;
    }
    return null;
  }

  private inside(tape: ReplayTape, beat: Beat): Shot | null {
    const whole = mounted(beat, beat.cars, mounts.tcam);
    let to = beat.from;
    while (to < beat.to && showsCars(tape, whole, to)) to += 0.05;
    const shot = { ...whole, to: to - 0.05 };
    if (shot.to - beat.from < shortestCut) return null;
    return this.views.clear(tape, shot) ? shot : null;
  }

  private repeat(tape: ReplayTape, beat: Beat, live: Shot[]): Shot[] {
    const again = this.angle(tape, { ...beat, rate: slow, unlike: live });
    return found(again);
  }

  private angle(tape: ReplayTape, again: Ask): Shot | null {
    const { views } = this;
    const across = { ...again, cars: [...again.cars].reverse() };
    const lit = views.underLamps && !views.nearIsLit(tape, again);
    const [first, second] = lit ? [across, again] : [again, across];
    const inner = { from: again.from + trim, to: again.to - trim };
    const beside = (asks: Ask[], name?: PathName) =>
      asks.map((ask) => () => views.beside(tape, ask, name));
    const films: Record<Angle, (() => Shot | null)[]> = {
      ahead: beside([first, second]),
      afar: [() => views.trackside(tape, { ...again, ...inner }, passing)],
      behind: views.wet ? [] : beside([again, across], "behind"),
    };
    const all = [
      ...this.angles.flatMap((name) => films[name]),
      ...beside([first, second], "inFront"),
      () => views.onCar(tape, again),
    ];
    const fresh = (film: () => Shot | null) => () => {
      const shot = film();
      return shot && this.fromAnotherSide(tape, shot) ? shot : null;
    };
    for (const film of [...all.map(fresh), ...all]) {
      const [shot] = views.attempt(() => found(film()));
      if (shot) return shot;
    }
    return null;
  }

  private fromAnotherSide(tape: ReplayTape, shot: Shot): boolean {
    if (this.replayedFrom === null) return true;
    const turn = Math.abs(sideSeen(tape, shot) - this.replayedFrom);
    return Math.min(turn, 2 * Math.PI - turn) > anotherSide;
  }

  private battle(tape: ReplayTape, time: number, cars: number[]): Shot[] {
    const beat = (from: number, to: number) => ({
      from: time + from,
      to: time + to,
      cars,
    });
    const { views } = this;
    const still = (ask: Ask) =>
      views.trackside(tape, ask, passing) ?? views.hover(tape, ask);
    const cuts = [
      () => this.fromTheCockpit(tape, beat),
      () => this.twoAngles(tape, beat),
      () => held(beat, still),
      () => held(beat, (ask) => views.onCar(tape, ask)),
    ].map((cut) => views.remembered(cut));
    const replayed = (cut: () => Shot[]) => {
      const live = cut();
      if (live.length === 0) return [];
      const again = this.repeat(tape, beat(-0.75, 0.35), live);
      return again.length > 0 ? [...live, ...again] : [];
    };
    const fresh = (story: Shot[]) => {
      const again = story.at(-1);
      const seen = again && !this.fromAnotherSide(tape, again);
      return seen || styleOf(story) === this.style ? [] : story;
    };
    const told = cuts.map((cut) => views.remembered(() => replayed(cut)));
    const stories = [...told.map((tell) => () => fresh(tell())), ...told];
    for (const tell of stories) {
      const story = views.attempt(tell);
      if (story.length === 0) continue;
      this.style = styleOf(story);
      return story;
    }
    for (const cut of cuts) {
      const live = views.attempt(cut);
      if (live.length > 0) return live;
    }
    return this.cover(tape, beat(-1, 1), passing);
  }

  private fromTheCockpit(tape: ReplayTape, beat: Timing): Shot[] {
    if (this.rode || this.views.wet) return [];
    const within = this.inside(tape, beat(-2.3, 0.4));
    if (!within) return [];
    const unlike = [within];
    const before = { ...beat(-4.9, -2.3), unlike };
    const approach = this.cover(tape, before, closing);
    if (approach.at(-1)?.view.kind !== "trackside") return [];
    const after = { ...beat(-1, 1), from: within.to, unlike };
    const pass = this.cover(tape, after, passing);
    return pass.length > 0 ? [...approach, within, ...pass] : [];
  }

  private twoAngles(tape: ReplayTape, beat: Timing): Shot[] {
    const approach = this.cover(tape, beat(-3.8, -1), closing);
    if (approach.length === 0) return [];
    const past = { ...beat(-1, 1), unlike: approach.slice(-1) };
    const pass = this.cover(tape, past, passing);
    return pass.length > 0 ? [...approach, ...pass] : [];
  }

  private trouble(clip: StoryClip): Shot[] {
    const { tape, time, car, passes, kind } = clip;
    const long = passes.length >= slipPlaces;
    const struck = kind === "incident" || passes[0]?.time !== time;
    if (long && !struck) return this.streams(clip, time);
    const cars = [car];
    const from = Math.min(Math.max(time - 2.4, this.told), time - 1);
    const wide = { from, to: time + 1.4, cars, room: 1.3 };
    const slowly = { from: time - 0.4, to: time + 0.7, cars };
    const live = this.cover(tape, wide, sweeping);
    return [
      ...live,
      ...this.repeat(tape, slowly, live),
      ...(long ? this.streams(clip, time + afterTheHit) : []),
    ];
  }

  private streams({ tape, car, passes }: StoryClip, after: number): Shot[] {
    const times = passes.map(({ time }) => time).filter((at) => at >= after);
    const first = busiest(times);
    if (!first) return [];
    const others = times.filter(
      (at) => at - streamLead > first.to || at + streamTail < first.from,
    );
    const second = busiest(others);
    const worthy = second && second.count > 1 ? [second] : [];
    const { views } = this;
    const shots: Shot[] = [];
    for (const { from, to } of [first, ...worthy].sort(
      (a, b) => a.from - b.from,
    )) {
      const span = { from, to: Math.min(to, tape.end), cars: [car] };
      const film = (ask: Ask) =>
        views.beside(tape, ask, "overtaken") ??
        views.hover(tape, ask) ??
        views.onCar(tape, ask);
      const shot = film({ ...span, unlike: shots }) ?? film(span);
      if (shot) shots.push(shot);
    }
    return shots;
  }

  private wide(
    tape: ReplayTape,
    [beat, ahead]: [Ask, Ask],
    rooms: [number, number],
  ): Shot[] {
    const { views } = this;
    for (const room of rooms) {
      const shot = views.trackside(tape, { ...beat, room }, closing);
      if (shot) return [shot];
    }
    return found(
      views.hover(tape, { ...ahead, room: rooms[0] }) ??
        views.onCar(tape, beat),
    );
  }

  private start({ tape, time, car }: StoryClip): Shot[] {
    const order = running(tape, time, this.ground.coverage.length);
    const middle = order[Math.floor(order.length / 2)] ?? car;
    const leader = order[0] ?? car;
    const corner = brakingAt(tape, time + 2, leader);
    const arrive = brakingAt(tape, time + 2, car);
    const into = running(tape, corner, this.ground.coverage.length);
    const [first = leader, , , chaser = first] = into;
    const grid = { from: time - 0.8, to: time + 2.2, cars: [middle] };
    const lead = {
      from: corner - 2,
      to: corner + 0.8,
      cars: this.views.wet ? [first] : [first, chaser],
    };
    const from = Math.max(lead.to, arrive - 0.8);
    const above = this.views.aerial(tape, grid);
    const front = { ...grid, cars: [leader] };
    const pack = { ...lead, packed: true };
    const turnIn = this.wide(tape, [lead, pack], [1.7, 1.3]);
    const own = {
      from,
      to: from + 1.8,
      cars: [car],
      room: 1.4,
      least: readable,
    };
    return [
      ...(above ? [above] : this.wide(tape, [grid, front], [2.4, 1.8])),
      ...turnIn,
      ...(car === first
        ? []
        : this.cover(tape, { ...own, unlike: turnIn }, passing)),
    ];
  }

  private best({ tape, time, from, to, car }: StoryClip): Shot[] {
    const cars = [car];
    const crosses = to > time;
    const count = crosses ? 2 : 3;
    const each = (time - 4 - from) / count;
    const parts = Array.from({ length: count }, (_, k) => {
      const begin = from + 1 + k * each;
      return this.finest(tape, begin, begin + each - 2, cars);
    }).filter((shot) => shot !== null);
    if (!crosses) return parts;
    const end = Math.min(time + 0.8, tape.end);
    const home = { from: time - 1.2, to: end, cars };
    const sole = { ...home, least: readable };
    const alone = this.views.trackside(tape, sole, sweeping);
    return [...parts, ...(alone ? [alone] : this.cover(tape, home, sweeping))];
  }

  private finest(
    tape: ReplayTape,
    from: number,
    to: number,
    cars: number[],
  ): Shot | null {
    let best: Choice | null = null;
    let beat: Beat = { from, to: from + 2, cars };
    for (let at = from; at < to; at += 1.5) {
      if (this.shown.some((span) => meets(span, at, at + 2))) continue;
      const span = { from: at, to: at + 2 };
      const here = { ...span, cars, least: readable, alone: plainlyLarger };
      const pick = this.views.pick(tape, here, passing);
      if (!pick || pick.score <= (best?.score ?? -Infinity)) continue;
      best = pick;
      beat = here;
    }
    return best && this.views.filmed(beat, best.camera);
  }

  private flag(clip: StoryClip): Shot[] {
    const { tape, time, car, detail } = clip;
    if (speedAt(tape, time, car) < parked) return this.halted(clip);
    const since = car === 0 ? this.told : -Infinity;
    const won = detail === "P1";
    const change = time - (won ? 0.5 : 1.4);
    const from = Math.max(time - 3, since);
    const home = this.approach(clip, from, change);
    if (!won) return [...home, ...this.into(clip)];
    const ahead = { from: Math.max(from, time - 2.3), to: change, cars: [car] };
    const led =
      home.length > 0 ? home : found(this.views.beside(tape, ahead, "escort"));
    return [...led, ...this.overTheLine(clip)];
  }

  private approach(
    { tape, time, car, rival }: StoryClip,
    from: number,
    to: number,
  ): Shot[] {
    const near = rival !== null && gapOf(tape, time, car, rival) < closeFinish;
    const groups = near ? [[car, rival], [car]] : [[car]];
    for (const cars of groups)
      for (let at = from; at <= to - shortestCut; at += splitEvery) {
        const ask = { from: at, to, cars, least: readable };
        const pick = this.views.pick(tape, ask, near ? closing : homing);
        if (pick && pick.score > worthwhile)
          return [this.views.filmed(ask, pick.camera)];
      }
    return [];
  }

  private overTheLine({ tape, time, car }: StoryClip): Shot[] {
    const { views } = this;
    const beat = {
      from: time - 0.5,
      to: Math.min(time + 0.5, tape.end),
      cars: [car],
      rate: slowest,
      least: readable,
    };
    const flags = this.ground.flags.map((at) => ({
      ...beat,
      landmark: { at, time },
    }));
    const beside = flags.map((ask) => views.beside(tape, ask));
    const near = beside.some((shot) => shot !== null)
      ? beside
      : flags.map((ask) => views.hover(tape, ask));
    const side = near.findIndex((shot) => shot !== null);
    this.flagShown = Math.max(0, side);
    const [wall] = flags;
    return found(
      near[side] ??
        (wall ? views.trackside(tape, wall, crossing) : null) ??
        views.beside(tape, beat) ??
        views.onCar(tape, beat),
    );
  }

  private into({ tape, time, car }: StoryClip): Shot[] {
    const { views } = this;
    const home = {
      from: time - 1.4,
      to: Math.min(time + 1.2, tape.end),
      cars: [car],
    };
    for (let { from } = home; from <= time; from += splitEvery) {
      const shot = views.beside(tape, { ...home, from }, "escort");
      if (shot) return [shot];
    }
    return found(views.hover(tape, home) ?? views.onCar(tape, home));
  }

  private halted({ tape, time, car }: StoryClip): Shot[] {
    const still = { from: time - 2, to: time + 1.4, cars: [car] };
    const side = this.views.beside(tape, still);
    return [side ?? mounted(still, [car], mounts.chase)];
  }

  private boxside(
    tape: ReplayTape,
    beat: Beat,
    stopped: number,
    [forward, aside, rise]: Spot,
  ): Shot {
    const { pit } = this.ground;
    const { at, forward: nose, left } = tape.body(stopped, beat.cars[0] ?? 0);
    const lane = pit.boxLateral - pit.pitWall - besideStands;
    const open = this.views.trackSide * Math.min(aside, lane);
    const eye: Spot = [
      at[0] + nose[0] * forward + left[0] * open,
      at[1] + nose[1] * forward + left[1] * open,
      at[2] + rise,
    ];
    return trackside(beat, { eye, sees: [] });
  }

  private stop({ tape, time, car }: StoryClip): Shot[] {
    const cars = [car];
    const go = leavesBox(tape, time + 0.6, car);
    const work = { from: time - 1.4, to: go + 0.1, cars, room: 0.8 };
    const away = { from: go + 0.1, to: go + 2.2, cars, room: 0.8 };
    return [
      this.boxside(tape, work, time + 0.4, [6.4, 4.6, 1.5]),
      this.boxside(tape, away, time + 0.4, [17, 4.2, 0.6]),
    ];
  }

  edit(clip: StoryClip): Shot[] {
    this.views.begin();
    const { tape, time, car, rival } = clip;
    const pair = rival === null ? [car] : [car, rival];
    const cuts: Record<MomentKind, () => Shot[]> = {
      start: () => this.start(clip),
      pass: () => this.battle(tape, time, pair),
      defence: () => this.battle(tape, time, pair.reverse()),
      slip: () => this.trouble(clip),
      incident: () => this.trouble(clip),
      pit: () => this.stop(clip),
      best: () => this.best(clip),
      winner: () => this.flag(clip),
      finish: () => this.flag(clip),
    };
    const shots = cuts[clip.kind]()
      .map((shot) => ({
        ...shot,
        from: Math.max(shot.from, tape.start),
        to: Math.min(shot.to, tape.end),
      }))
      .filter(({ from, to, rate }) => (to - from) / rate > shortestShown);
    const again = shots.find(({ rate }) => rate < 1);
    if (again) {
      const seen = angleOf(again);
      this.replayedFrom = sideSeen(tape, again);
      this.angles = [...this.angles.filter((name) => name !== seen), seen];
    }
    this.rode ||= shots.some(
      ({ view }) => view.kind === "mounted" && view.mount === mounts.tcam,
    );
    for (const { from, to, rate } of shots)
      if (car === 0 && rate === 1) {
        this.told = Math.max(this.told, to);
        this.shown.push({ from, to });
      }
    return shots;
  }
}

function meets(
  span: Pick<Beat, "from" | "to">,
  from: number,
  to: number,
): boolean {
  return from < span.to + apart && to > span.from - apart;
}

function held(beat: Timing, film: (ask: Ask) => Shot | null): Shot[] {
  for (let to = 1; to > 0.1; to -= 2 * trim) {
    const shot = film(beat(-3, to));
    if (shot) return [shot];
  }
  return [];
}

function styleOf(story: Shot[]): string {
  return story
    .map(({ view }) =>
      view.kind === "mounted" ? String(view.mount.back) : view.kind,
    )
    .join();
}

function angleOf({ view }: Shot): Angle {
  if (view.kind === "trackside") return "afar";
  return view.kind === "beside" && view.beside.from < 0 ? "behind" : "ahead";
}

function found(shot: Shot | null): Shot[] {
  return shot ? [shot] : [];
}

interface Stream {
  from: number;
  to: number;
  count: number;
}

function busiest(times: number[]): Stream | null {
  let best: Stream | null = null;
  for (const first of times) {
    const from = first - streamLead;
    const seen = times.filter(
      (at) => at >= first && at + streamTail <= from + longestStream,
    );
    if (seen.length <= (best?.count ?? 0)) continue;
    const to = (seen.at(-1) ?? first) + streamTail;
    best = { from, to, count: seen.length };
  }
  return best;
}

function gapOf(
  tape: ReplayTape,
  time: number,
  car: number,
  other: number,
): number {
  const [a, b] = [tape.spot(time, car), tape.spot(time, other)];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function running(tape: ReplayTape, time: number, length: number): number[] {
  const at = (car: number) => tape.reading(time, car, carField.distance);
  const lead = Array.from({ length: tape.carCount }, (_, car) =>
    ahead(at(0), at(car), length),
  );
  return [...lead.keys()].sort((a, b) => (lead[b] ?? 0) - (lead[a] ?? 0));
}

function leavesBox(tape: ReplayTape, from: number, car: number): number {
  let time = from;
  while (time < from + longestStop && speedAt(tape, time, car) < rolling)
    time += 0.05;
  return time;
}

function brakingAt(tape: ReplayTape, from: number, car: number): number {
  let fastest = 0;
  for (let time = from; time < tape.end; time += 0.1) {
    const speed = speedAt(tape, time, car);
    fastest = Math.max(fastest, speed);
    if (fastest > 40 && speed < fastest * 0.62) return time;
  }
  return Math.min(tape.end, from + 6);
}
