import { carField } from "./frame-layout.ts";
import type { ReplayTape } from "./replay.ts";

export interface Pass {
  time: number;
  passer: number;
  passed: number;
  position: number;
  lap: number;
}

export type MomentKind =
  | "start"
  | "pass"
  | "defence"
  | "slip"
  | "incident"
  | "pit"
  | "best"
  | "winner"
  | "finish";

export interface Moment {
  kind: MomentKind;
  time: number;
  from: number;
  to: number;
  car: number;
  rival: number | null;
  passes: Pass[];
  detail: string;
  lap: number;
}

export interface StoryClip extends Moment {
  tape: ReplayTape;
}

interface Kept extends Moment {
  tape: ReplayTape | null;
}

const before = 6;
const after = 4;
const sameMove = 3.5;
const openingSeconds = 14;
const podiumPlaces = 3;
export const slipPlaces = 3;
const slipPause = 8;
const slipCost = 0.55;
const hitLeads = 15;
const hitTrails = 2;
const sameHit = 3;
const streamSeconds = 3;
const manyPlaces = 5;
const sameTrouble = 8;
const sameAction = 5;
const longRecovery = 15;
const newTrouble = 2.5;
const plentyOwn = 2;
const furtherFight = { calm: 9.7, afterTrouble: 8.5 };
const keptClips = 14;
const keptBests = 2;
const reelSeconds = 48;
const crawl = 0.6;
const farOff = 30;
const onTheRoad = 25;
const worthShowing = 2;
const minorPass = 5;
const enoughAction = 2;
const screenSeconds: Record<MomentKind, number> = {
  start: 7.6,
  pass: 8,
  defence: 8,
  slip: 7,
  incident: 7,
  pit: 6,
  best: 6,
  winner: 5.4,
  finish: 4.6,
};
const mostOf: Partial<Record<MomentKind, number>> = {
  incident: 2,
  pass: 4,
  defence: 2,
};
const baseWeight: Record<MomentKind, number> = {
  start: 100,
  winner: 100,
  finish: 100,
  pass: 12,
  defence: 11.5,
  incident: 8.6,
  slip: 7,
  best: 5,
  pit: 3.5,
};
const leadChange = 9.6;
const podiumPass = 4.5;
const fieldPass = 2.8;
const fights: MomentKind[] = ["pass", "defence"];
const endings: MomentKind[] = ["winner", "finish"];
const slides: MomentKind[] = ["slip", "incident"];
const action: MomentKind[] = [...fights, ...slides];

function passClip(passes: Pass[], last: Pass): Moment {
  const [first = last] = passes;
  return {
    kind: "pass",
    time: last.time,
    from: first.time - before,
    to: last.time + after,
    car: last.passer,
    rival: last.passed,
    passes,
    detail: "",
    lap: last.lap,
  };
}

function gapAfter(first: Moment, next: Moment): number {
  if (slides.includes(next.kind)) return newTrouble;
  return fights.includes(first.kind) ? sameAction : sameTrouble;
}

function ledTo({ kind, time }: Moment, loss: number): boolean {
  const later = loss - time;
  return kind === "incident" && later > -sameTrouble && later < longRecovery;
}

function lasting({ kind, passes }: Moment): number {
  if (!slides.includes(kind)) return screenSeconds[kind];
  const streams = passes.length >= manyPlaces ? 2 : 1;
  const streamed = passes.length >= slipPlaces ? streams : 0;
  return screenSeconds[kind] + streamed * streamSeconds;
}

function repeats(a: Moment, b: Moment): boolean {
  if (endings.includes(b.kind)) return false;
  const [first, next] = a.time < b.time ? [a, b] : [b, a];
  if (next.time - first.time < gapAfter(first, next)) return true;
  return (
    a.rival !== null &&
    a.kind === b.kind &&
    a.car === b.car &&
    a.rival === b.rival
  );
}

function sharesLine({ kind, car, time }: Moment, closing: Moment[]): boolean {
  return (
    kind === "best" &&
    closing.some((c) => c.car === car && Math.abs(c.time - time) < sameMove)
  );
}

function beforeLine(clip: StoryClip): StoryClip {
  return { ...clip, to: clip.time };
}

function widened(moment: Kept, passes: Pass[]): Kept {
  const last = passes.at(-1)?.time ?? moment.time;
  const to = Math.max(moment.time, last) + after;
  return { ...moment, passes, to, tape: null };
}

function trimmed(moment: Kept, passes: Pass[]): Kept {
  return passes.length === moment.passes.length
    ? moment
    : widened(moment, passes);
}

export class Highlights {
  private kept: Kept[] = [];
  private losses: Pass[] = [];
  private hits: number[] = [];
  private seen = 0;
  private last = -Infinity;

  constructor(
    private readonly car: number,
    private readonly copy: (from: number, to: number) => ReplayTape,
  ) {}

  get from(): number {
    return this.seen;
  }

  update(time: number, total: number, fresh: Pass[]): void {
    if (time < this.last) this.rewind(time, total);
    this.last = time;
    for (const pass of fresh) {
      this.seen++;
      if (pass.passed === this.car) this.lose(pass);
      this.gain(pass);
    }
    this.cut(time);
  }

  hit(time: number): void {
    if (time - (this.hits.at(-1) ?? -Infinity) > sameHit) this.hits.push(time);
  }

  moment(moment: Moment): void {
    const slip = this.kept.find(
      (m) => m.kind === "slip" && ledTo(moment, m.time),
    );
    if (moment.kind !== "incident" || !slip) {
      this.kept.push({ ...moment, tape: null });
      return;
    }
    this.kept.splice(this.kept.indexOf(slip), 1);
    this.kept.push(widened({ ...moment, tape: null }, slip.passes));
  }

  private gain(pass: Pass): void {
    const open = this.kept.findIndex(
      (m) =>
        m.kind === "pass" &&
        m.car === pass.passer &&
        pass.time - m.time <= sameMove,
    );
    const earlier = this.kept[open]?.passes ?? [];
    if (open >= 0) this.kept.splice(open, 1);
    this.kept.push({ ...passClip([...earlier, pass], pass), tape: null });
  }

  private lose(pass: Pass): void {
    const last = this.losses.at(-1);
    if (last && pass.time - last.time > slipPause) this.losses = [];
    this.losses.push(pass);
    const first = this.losses[0] ?? pass;
    if (this.losses.length < slipPlaces) return;
    this.kept = this.kept.filter(
      (m) => m.kind !== "slip" || m.passes[0] !== first,
    );
    const cause = this.kept.findIndex((m) => ledTo(m, first.time));
    const told = this.kept[cause];
    if (told) {
      this.kept[cause] = widened(told, [...this.losses]);
      return;
    }
    const time = this.hitBefore(first.time) ?? first.time;
    const slip: Kept = {
      kind: "slip",
      time,
      from: time - before,
      to: time + after,
      car: this.car,
      rival: null,
      passes: [],
      detail: "",
      lap: pass.lap,
      tape: null,
    };
    this.kept.push(widened(slip, [...this.losses]));
  }

  private hitBefore(loss: number): number | undefined {
    return this.hits.findLast(
      (at) => at > loss - hitLeads && at < loss + hitTrails,
    );
  }

  private cut(time: number): void {
    for (const moment of this.kept)
      if (!moment.tape && time >= moment.to)
        moment.tape = this.copy(moment.from, Math.min(moment.to, this.last));
    this.forgetWeakest();
  }

  private forgetWeakest(): void {
    const bests = this.kept.filter((m) => m.kind === "best");
    const stale = bests.slice(0, -keptBests);
    if (stale.length > 0)
      this.kept = this.kept.filter((m) => !stale.includes(m));
    while (this.kept.length > keptClips) {
      const cut = this.kept.filter((m) => m.tape && m.kind !== "start");
      const weakest = cut.sort((a, b) => this.weigh(a) - this.weigh(b))[0];
      if (!weakest) return;
      this.kept.splice(this.kept.indexOf(weakest), 1);
    }
  }

  private weigh(moment: Kept): number {
    const base = baseWeight[moment.kind];
    if (slides.includes(moment.kind))
      return base + moment.passes.length * slipCost;
    if (moment.kind !== "pass") return base;
    const place = Math.min(...moment.passes.map((p) => p.position));
    return this.passWeight(moment, place) - this.dullness(moment);
  }

  private passWeight({ car }: Kept, place: number): number {
    if (car === this.car) return baseWeight.pass - place / 20;
    if (place === 1) return leadChange;
    return place <= podiumPlaces ? podiumPass : fieldPass - place / 50;
  }

  private dullness({ tape, passes, time }: Kept): number {
    const last = passes.at(-1);
    if (!tape || !last || tape.empty) return 0;
    const pace = (car: number) =>
      Math.abs(tape.reading(time, car, carField.speed));
    const crawling = pace(last.passed) < pace(last.passer) * crawl ? 99 : 0;
    const apart = (at: number) => {
      const a = tape.spot(at, last.passer);
      const b = tape.spot(at, last.passed);
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    const elsewhere = apart(time) > onTheRoad ? 99 : 0;
    return crawling + elsewhere + (apart(time - 2) > farOff ? 1.5 : 0);
  }

  story(closing: StoryClip[]): StoryClip[] {
    this.cut(Infinity);
    const started = this.kept.some((m) => m.kind === "start");
    const ranked = this.kept
      .filter(
        (m): m is StoryClip =>
          m.tape !== null &&
          !m.tape.empty &&
          !(started && m.kind !== "start" && m.time < openingSeconds) &&
          this.weigh(m) >= worthShowing,
      )
      .sort((a, b) => this.weigh(b) - this.weigh(a) || b.time - a.time);
    const later = new Set(
      ranked.filter((clip) => this.fought(clip)).slice(plentyOwn),
    );
    const troubled = ranked.some(({ kind }) => kind === "incident");
    const further = furtherFight[troubled ? "afterTrouble" : "calm"];
    const rank = (clip: StoryClip) =>
      later.has(clip) ? further : this.weigh(clip);
    const chosen = [...closing];
    for (const clip of [...ranked].sort((a, b) => rank(b) - rank(a)))
      if (this.belongs(clip, chosen)) chosen.push(clip);
    const told = chosen
      .slice(closing.length)
      .map((clip) => (sharesLine(clip, closing) ? beforeLine(clip) : clip));
    return [...told.sort((a, b) => a.time - b.time), ...closing];
  }

  private fought({ kind, car }: Moment): boolean {
    return fights.includes(kind) && car === this.car;
  }

  private minor(clip: Kept): boolean {
    return this.weigh(clip) < minorPass;
  }

  private belongs(clip: StoryClip, chosen: StoryClip[]): boolean {
    const length = [...chosen, clip].reduce(
      (sum, each) => sum + lasting(each),
      0,
    );
    if (length > reelSeconds) return false;
    const same = chosen.filter((c) => c.kind === clip.kind);
    if (same.length >= (mostOf[clip.kind] ?? 1)) return false;
    if (chosen.some((c) => repeats(clip, c))) return false;
    const seen = chosen.filter((c) => action.includes(c.kind)).length;
    const filler = clip.kind === "pass" && this.minor(clip);
    return !filler || seen < enoughAction;
  }

  private rewind(time: number, total: number): void {
    this.seen = Math.min(this.seen, total);
    this.losses = this.losses.filter((p) => p.time <= time);
    this.hits = this.hits.filter((at) => at <= time);
    this.kept = this.kept.flatMap((moment): Kept[] => {
      const passes = moment.passes.filter((p) => p.time <= time);
      const last = passes.at(-1);
      if (moment.kind === "pass")
        return last
          ? [
              this.reopened(
                { ...passClip(passes, last), tape: moment.tape },
                time,
              ),
            ]
          : [];
      const gone =
        moment.time > time ||
        (moment.kind === "slip" && passes.length < slipPlaces);
      return gone ? [] : [this.reopened(trimmed(moment, passes), time)];
    });
  }

  private reopened(moment: Kept, time: number): Kept {
    return { ...moment, tape: moment.to > time ? null : moment.tape };
  }
}
