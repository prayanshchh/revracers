import { carField, carStride } from "./frame-layout.ts";
import type { Pass } from "./highlights.ts";

const attack = 7.5;
const level = 3;
const besideWithin = 7;
const shakenOff = 13;
const patience = 4;
const longEnough = 0.7;
const racing = 25;

interface Fight {
  since: number;
  last: number;
  closest: number;
  at: number;
}

export interface Defence {
  time: number;
  rival: number;
}

export class Duels {
  private readonly fights = new Map<number, Fight>();
  private readonly settled = new Set<number>();
  private last = -Infinity;

  update(time: number, cars: Float64Array, fresh: Pass[]): Defence[] {
    if (time < this.last) {
      this.fights.clear();
      this.settled.clear();
    }
    this.last = time;
    for (const { passer, passed } of fresh)
      if (passer === 0 || passed === 0) this.settle(passer || passed);
    const held: Defence[] = [];
    for (let rival = 1; rival < cars.length / carStride; rival++) {
      const defence = this.watch(time, cars, rival);
      if (defence) held.push(defence);
    }
    return held;
  }

  private settle(rival: number): void {
    this.fights.delete(rival);
    this.settled.add(rival);
  }

  private watch(
    time: number,
    cars: Float64Array,
    rival: number,
  ): Defence | null {
    const { behind, aside } = gapBehind(cars, rival);
    if ((cars[carField.speed] ?? 0) < racing) this.settle(rival);
    else if (Math.abs(behind) > shakenOff) this.settled.delete(rival);
    if (this.settled.has(rival)) return null;
    if (behind < attack && behind > -level && aside < besideWithin) {
      this.press(time, rival, behind);
      return null;
    }
    return this.shaken(time, rival, behind);
  }

  private shaken(time: number, rival: number, behind: number): Defence | null {
    const fight = this.fights.get(rival);
    if (!fight) return null;
    if (behind <= shakenOff && time - fight.last <= patience) return null;
    this.fights.delete(rival);
    const held = behind > 0 && fight.last - fight.since > longEnough;
    return held ? { time: fight.at, rival } : null;
  }

  private press(time: number, rival: number, behind: number): void {
    const known = this.fights.get(rival) ?? {
      since: time,
      last: time,
      closest: 99,
      at: time,
    };
    const closer = behind < known.closest;
    this.fights.set(rival, {
      since: known.since,
      last: time,
      closest: closer ? behind : known.closest,
      at: closer ? time : known.at,
    });
  }
}

function gapBehind(
  cars: Float64Array,
  rival: number,
): { behind: number; aside: number } {
  const at = rival * carStride;
  const dx = (cars[12] ?? 0) - (cars[at + 12] ?? 0);
  const dy = (cars[13] ?? 0) - (cars[at + 13] ?? 0);
  const fx = cars[0] ?? 1;
  const fy = cars[1] ?? 0;
  return { behind: dx * fx + dy * fy, aside: Math.abs(dx * fy - dy * fx) };
}
