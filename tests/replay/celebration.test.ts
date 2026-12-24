import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import type { Celebrant } from "../../apps/client/src/game/celebrant.ts";
import {
  type Move,
  sequence,
} from "../../apps/client/src/game/celebration-moves.ts";
import {
  buildOf,
  standing,
  type V3,
} from "../../apps/client/src/game/crew-motion.ts";
import { podiumSettled } from "../../apps/client/src/game/field-timing.ts";
import { Prop } from "../../apps/client/src/game/podium-props.ts";
import { winnerResult } from "../../apps/client/src/game/podium-result.ts";

const frame = 1 / 60;
const body = {} as Celebrant;
const gap = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function run(seconds: number, step: (now: number) => void): void {
  for (let now = 0; now <= seconds; now += frame) step(now);
}

describe("podium celebration", () => {
  test("one hold hands over to the next without the hands letting go in between", () => {
    const weight = { first: 0, second: 0 };
    const hold =
      (which: keyof typeof weight): Move =>
      (_draft, _t, k) => {
        weight[which] = k;
      };
    const routine = sequence([
      { from: 0, to: 2, move: hold("first"), fade: 0.4 },
      { from: 1.9, to: 4, move: hold("second"), fade: 0.5 },
    ]);
    let loosest = 1;
    run(4, (now) => {
      weight.first = 0;
      weight.second = 0;
      routine(standing(buildOf(1), now, 1), now, body);
      const held = 1 - (1 - weight.first) * (1 - weight.second);
      if (now > 0.45 && now < 3.5) loosest = Math.min(loosest, held);
    });
    expect(loosest).toBeGreaterThan(0.99);
  });

  test("a trophy is handed over without jumping, and starts again from the official's hands", () => {
    const rest: V3 = [1, 2, 3];
    const taken: V3 = [1.3, 2, 1.4];
    const prop = new Prop(new THREE.Group(), rest, 0.5);
    const keys = [
      { at: -1, where: rest },
      { at: 1, where: rest },
      { at: 2, where: taken },
    ];
    for (let showing = 0; showing < 2; showing++) {
      prop.play(rest, keys);
      let before: V3 = rest;
      let jump = 0;
      const at = new Map<number, V3>();
      run(4, (now) => {
        prop.update(now, frame);
        jump = Math.max(jump, gap(prop.at, before));
        before = prop.at;
        at.set(Math.round(now * 10), prop.at);
      });
      expect(gap(at.get(8) ?? [0, 0, 0], rest)).toBeLessThan(0.001);
      expect(gap(at.get(39) ?? [0, 0, 0], taken)).toBeLessThan(0.01);
      expect(jump).toBeLessThan(0.08);
    }
  });

  test("champagne only sprays once the bottle has been shaken", () => {
    const prop = new Prop(new THREE.Group(), [0, 0, 1], 0.44);
    const chest: V3 = [0.3, 0, 1.15];
    prop.play(chest, [
      { at: -1, where: chest, shake: 0.075 },
      { at: 1.4, where: chest, shake: 0.075 },
      { at: 1.8, where: [0.36, 0, 1.25], spray: true },
    ]);
    expect([0.1, 0.9, 1.6].some((now) => prop.spraying(now))).toBe(false);
    expect(prop.spraying(1.9)).toBe(true);
  });

  test("the winner's card counts places gained from the grid and gives a lapped second place in laps", () => {
    const car = (index: number, position: number, finishTime: number) => ({
      index,
      position,
      finishTime,
      lapsDown: 0,
    });
    const winner = car(4, 1, 611.5);
    const second = car(0, 2, 613.75);
    const slots = [0, 1, 2, 3, 6];
    const fastest = { car: 4, time: 92.1 };
    expect(winnerResult([winner, second], slots, fastest)).toEqual({
      time: 611.5,
      margin: "2.250 s",
      gained: 6,
      fastest: 92.1,
    });
    const lapped = { ...second, finishTime: 0, lapsDown: 1 };
    expect(winnerResult([winner, lapped], slots, null)?.margin).toBe("1 lap");
    const fromPole = winnerResult([{ ...second, position: 1 }], slots, fastest);
    expect(fromPole).toMatchObject({ margin: null, gained: 0, fastest: null });
  });

  test("the podium waits until the top three have taken the flag, not just the player", () => {
    const row = (
      index: number,
      position: number,
      finished: boolean,
      retired = false,
    ) => ({ index, position, finished, retired, disqualified: false });
    const retiredEarly = [
      row(0, 9, false, true),
      row(1, 1, false),
      row(2, 2, false),
      row(3, 3, false),
    ];
    expect(podiumSettled(retiredEarly, false)).toBe(false);
    const thirdStillRacing = [
      row(0, 1, true),
      row(1, 2, true),
      row(2, 3, false),
    ];
    expect(podiumSettled(thirdStillRacing, false)).toBe(false);
    const thirdRetired = [
      row(0, 1, true),
      row(1, 2, true),
      row(2, 3, false, true),
      row(3, 4, true),
    ];
    expect(podiumSettled(thirdRetired, false)).toBe(true);
    expect(podiumSettled(thirdStillRacing, true)).toBe(true);
  });
});
