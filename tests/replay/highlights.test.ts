import { describe, expect, test } from "vitest";
import { Duels } from "../../apps/client/src/game/duels.ts";
import {
  Highlights,
  type Moment,
  type MomentKind,
  type Pass,
  type StoryClip,
} from "../../apps/client/src/game/highlights.ts";
import { captionOf } from "../../apps/client/src/game/reel-captions.ts";
import {
  carField,
  carStride,
  frameIndex,
} from "../../apps/client/src/game/frame-layout.ts";
import { ReplayTape } from "../../apps/client/src/game/replay.ts";

const cars = 12;
const slowCar = 11;
const elsewhere = 10;

function pass(
  time: number,
  position: number,
  passer = 0,
  passed = position,
): Pass {
  return { time, passer, passed, position, lap: 2 };
}

function footage(from: number, to: number): ReplayTape {
  const tape = new ReplayTape(cars);
  for (const time of [from, to]) {
    const frame = new Float64Array(frameIndex.size);
    frame[frameIndex.time] = time;
    const field = new Float64Array(cars * carStride);
    for (let car = 0; car < cars; car++)
      field[car * carStride + carField.speed] = car === slowCar ? 6 : 70;
    field[elsewhere * carStride + 12] = 72;
    tape.record(frame, field);
  }
  return tape;
}

function moment(
  kind: MomentKind,
  time: number,
  detail = "",
  spread: [number, number] = [4, 4],
): Moment {
  const [before, after] = spread;
  return {
    kind,
    time,
    from: time - before,
    to: time + after,
    car: 0,
    rival: null,
    passes: [],
    detail,
    lap: 1,
  };
}

function recorder() {
  const cuts: [number, number][] = [];
  const highlights = new Highlights(0, (from, to) => {
    cuts.push([from, to]);
    return footage(from, to);
  });
  let total = 0;
  const run = (time: number, fresh: Pass[] = []) => {
    total += fresh.length;
    highlights.update(time, total, fresh);
  };
  return { highlights, cuts, run };
}

function ending(time: number, kind: MomentKind = "finish"): StoryClip {
  const tape = footage(time - 4, time + 1);
  return { ...moment(kind, time, kind === "finish" ? "P4" : "P1"), tape };
}

const told = (clips: StoryClip[]) =>
  clips.map((clip) =>
    clip.kind === "pass"
      ? clip.passes.map((p) => `P${String(p.position)}`).join(" ")
      : clip.detail || clip.kind,
  );

describe("race highlights", () => {
  test("two cars taken in one move are one moment, moves further apart are two", () => {
    const { highlights, cuts, run } = recorder();
    run(30, [pass(30, 6)]);
    run(32, [pass(32, 5)]);
    run(35);
    expect(cuts).toEqual([]);
    run(36.1);
    expect(cuts).toEqual([[24, 36]]);
    run(41, [pass(41, 4)]);
    run(60);
    expect(told(highlights.story([]))).toEqual(["P6 P5", "P4"]);
  });

  test("the player's own moves come before the fight at the front, and the rest of the field is left out", () => {
    const { highlights, run } = recorder();
    run(30, [pass(30, 2, 4)]);
    run(50, [pass(50, 7, 9)]);
    run(70, [pass(70, 1, 4)]);
    [90, 120, 150].forEach((time, k) => {
      run(time, [pass(time, 9 - k)]);
    });
    run(200);
    expect(told(highlights.story([]))).toEqual(["P1", "P9", "P8", "P7"]);
  });

  test("the player's passes and defences come first, then the lead, then trouble", () => {
    const { highlights, run } = recorder();
    run(0.1);
    highlights.moment(moment("start", 0));
    run(40, [pass(40, 3, 8, 9)]);
    run(60);
    highlights.moment(moment("incident", 60, "Contact with Ruiz"));
    run(80, [pass(80, 1, 4, 5)]);
    run(100);
    highlights.moment({ ...moment("defence", 100, "P6"), rival: 7 });
    run(120, [pass(120, 5)]);
    run(300);
    const story = highlights.story([ending(290, "winner"), ending(300)]);
    expect(told(story)).toEqual(["start", "P1", "P6", "P5", "P1", "P4"]);
  });

  test("the player's spin is told even in a race full of overtakes, in place of the least of them", () => {
    const { highlights, run } = recorder();
    run(0.1);
    highlights.moment(moment("start", 0));
    [60, 100, 140].forEach((time, k) => {
      run(time, [pass(time, 9 - k)]);
    });
    run(143);
    highlights.moment(moment("incident", 143, "Spun"));
    run(300);
    const story = highlights.story([ending(290, "winner"), ending(300)]);
    expect(told(story)).toEqual(["start", "P8", "P7", "Spun", "P1", "P4"]);
  });

  test("a pass far down the field is shown only when little else happened", () => {
    const { highlights, run } = recorder();
    run(30, [pass(30, 18, 7, 9)]);
    run(50, [pass(50, 7)]);
    run(70);
    expect(told(highlights.story([]))).toEqual(["P18", "P7"]);
    run(90, [pass(90, 6)]);
    run(110);
    expect(told(highlights.story([]))).toEqual(["P7", "P6"]);
  });

  test("the reel ends on the winner and then the player, even when the player fought on after the flag fell", () => {
    const { highlights, run } = recorder();
    run(295, [pass(295, 4)]);
    run(310);
    const story = highlights.story([ending(280, "winner"), ending(300)]);
    expect(story.map(({ kind }) => kind)).toEqual(["pass", "winner", "finish"]);
  });

  test("driving past a car that has nearly stopped is not worth showing", () => {
    const { highlights, run } = recorder();
    run(30, [pass(30, 6, 0, slowCar)]);
    run(60, [pass(60, 5)]);
    run(90);
    expect(told(highlights.story([]))).toEqual(["P5"]);
  });

  test("a place gained while the other car is far away is not told as an overtake", () => {
    const { highlights, run } = recorder();
    run(30, [pass(30, 6, 0, elsewhere)]);
    run(60, [pass(60, 5)]);
    run(90);
    expect(told(highlights.story([]))).toEqual(["P5"]);
  });

  test("a race where nothing happened still opens with the start and closes with the best lap and the flag", () => {
    const { highlights, run } = recorder();
    run(0.1);
    highlights.moment(moment("start", 0));
    run(95);
    highlights.moment(moment("best", 95, "1:35.0", [95, 1.5]));
    run(188);
    highlights.moment(moment("best", 188, "1:33.0", [93, 1.5]));
    run(290);
    expect(told(highlights.story([ending(290)]))).toEqual([
      "start",
      "1:33.0",
      "P4",
    ]);
  });

  test("a full race fits the reel: start and finish stay, the weakest moments go", () => {
    const { highlights, run } = recorder();
    run(0.1);
    highlights.moment(moment("start", 0));
    run(40);
    highlights.moment(moment("pit", 40, "pit"));
    [80, 120, 160, 200, 240].forEach((time, k) => {
      run(time, [pass(time, 9 - k)]);
    });
    run(300);
    const story = highlights.story([ending(300)]);
    expect(story[0]?.kind).toBe("start");
    expect(story.at(-1)?.kind).toBe("finish");
    expect(told(story.slice(1, -1))).toEqual(["P8", "P7", "P6", "P5"]);
  });

  test("losing a string of places at once is one moment, and the incident that caused it takes its place", () => {
    const { highlights, run } = recorder();
    const drop = (at: number, positions: number[]) => {
      positions.forEach((position, k) => {
        run(at + k, [{ ...pass(at + k, position, 6 + k, 0) }]);
      });
    };
    drop(40, [6, 7, 8, 9]);
    run(60);
    const [slip] = highlights.story([]);
    expect([slip?.kind, slip?.time, slip?.passes.length]).toEqual([
      "slip",
      40,
      4,
    ]);
    highlights.moment(moment("incident", 39, "Contact with Ruiz"));
    run(80);
    const contact = highlights.story([]);
    expect(told(contact)).toEqual(["Contact with Ruiz"]);
    expect(contact[0]?.passes).toHaveLength(4);
  });

  test("a hit that costs places for half a minute is one story from the hit to the last car by, above a third overtake", () => {
    const { highlights, cuts, run } = recorder();
    [100, 140, 325].forEach((time, k) => {
      run(time, [pass(time, 12 - k)]);
    });
    run(328);
    highlights.hit(328);
    [336, 338, 344, 351, 357].forEach((time, k) => {
      run(time, [pass(time, 10 + k, 5 + k, 0)]);
    });
    run(370);
    const story = highlights.story([ending(360, "winner"), ending(362)]);
    const slide = story.find(({ kind }) => kind === "slip");
    expect(slide?.time).toBe(328);
    expect(slide?.passes.map((p) => p.position)).toEqual([10, 11, 12, 13, 14]);
    expect(cuts).toContainEqual([322, 361]);
  });

  test("places lost long apart are not one slide", () => {
    const { highlights, run } = recorder();
    [40, 55, 70, 85].forEach((time, k) => {
      run(time, [pass(time, 6 + k, 5 + k, 0)]);
    });
    run(120);
    expect(highlights.story([]).map(({ kind }) => kind)).not.toContain("slip");
  });

  test("a moment at the very end is cut where the footage ends", () => {
    const { highlights, cuts, run } = recorder();
    run(58);
    highlights.moment(moment("best", 60, "1:31.0", [30, 1.5]));
    run(60.5);
    expect(told(highlights.story([]))).toEqual(["1:31.0"]);
    expect(cuts).toEqual([[30, 60.5]]);
  });
});

describe("what the captions say", () => {
  const names = ["You", "Hartmann", "Lindgren", "Durand"];
  const say = (kind: MomentKind, clip: Partial<Moment>) => {
    const { headline, name } = captionOf(
      { ...moment(kind, 30, "P4"), ...clip, tape: footage(26, 34) },
      names,
    );
    return `${headline} ${name}`;
  };

  test("speaks to the player and names everyone else", () => {
    expect(say("pass", { passes: [pass(30, 4, 0, 1)] })).toBe(
      "P5 → P4 You pass Hartmann",
    );
    expect(say("pass", { car: 2, passes: [pass(30, 4, 2, 0)] })).toBe(
      "P5 → P4 Lindgren passes you",
    );
    expect(say("defence", { rival: 3 })).toBe("P4 You hold off Durand");
  });

  test("counts places from before the move to after it", () => {
    const lost = [4, 5, 6].map((place, k) => pass(30 + k, place, k + 1, 0));
    expect(say("slip", { passes: lost })).toBe("P4 → P7 You");
    const won = [6, 5, 4].map((place, k) => pass(30 + k, place, 0, k + 1));
    expect(say("pass", { passes: won })).toBe("P7 → P4 You pass 3 cars");
  });
});

describe("highlights after a flashback", () => {
  test("overtakes that have not happened yet are forgotten", () => {
    const { highlights, run } = recorder();
    run(30, [pass(30, 6)]);
    run(50, [pass(50, 5)]);
    run(70);
    highlights.update(45, 1, []);
    expect(highlights.from).toBe(1);
    expect(told(highlights.story([]))).toEqual(["P6"]);
  });

  test("a move undone half way keeps only the car already passed", () => {
    const { highlights, cuts, run } = recorder();
    run(30, [pass(30, 6)]);
    run(32, [pass(32, 5)]);
    run(40);
    highlights.update(31, 1, []);
    run(50);
    expect(cuts.at(-1)).toEqual([24, 34]);
    expect(told(highlights.story([]))).toEqual(["P6"]);
  });

  test("clips whose footage ran past the rewind point are cut again, incidents after it are dropped", () => {
    const { highlights, cuts, run } = recorder();
    run(30, [pass(30, 6)]);
    highlights.moment(moment("incident", 31, "Contact with Ruiz"));
    run(36);
    highlights.moment(moment("incident", 36, "Contact with Vella"));
    run(41);
    expect(cuts).toHaveLength(3);
    highlights.update(32, 1, []);
    run(33);
    expect(cuts).toHaveLength(3);
    run(41);
    expect(cuts.slice(3)).toEqual([
      [24, 34],
      [27, 35],
    ]);
    expect(told(highlights.story([]))).toEqual(["P6"]);
  });
});

describe("a slide after a flashback", () => {
  const slide = (rewindTo: number) => {
    const { highlights, run } = recorder();
    run(38);
    highlights.hit(38);
    [44, 46, 48, 50].forEach((time, k) => {
      run(time, [pass(time, 6 + k, 5 + k, 0)]);
    });
    highlights.update(rewindTo, Math.max(0, (rewindTo - 42) / 2), []);
    return { highlights, run };
  };

  test("keeps only the places still lost", () => {
    const { highlights, run } = slide(48);
    run(70);
    const [slip] = highlights.story([]);
    expect([slip?.time, slip?.passes.length]).toEqual([38, 3]);
  });

  test("forgets a hit that no longer happened", () => {
    const { highlights, run } = slide(36);
    [44, 46, 48].forEach((time, k) => {
      run(time, [pass(time, 6 + k, 5 + k, 0)]);
    });
    run(70);
    expect(highlights.story([])[0]?.time).toBe(44);
  });
});

describe("holding a car off", () => {
  function chase(
    gaps: number[],
    fresh: Record<number, Pass[]> = {},
    pace: (second: number) => number = () => 60,
  ) {
    const duels = new Duels();
    return gaps.flatMap((gap, second) => {
      const field = new Float64Array(2 * carStride);
      field[0] = 1;
      field[carField.speed] = pace(second);
      field[12] = second * 60;
      field[carStride + 12] = second * 60 - gap;
      return duels.update(second, field, fresh[second] ?? []);
    });
  }

  test("an attack that comes close and drops back is one defence, told at its closest", () => {
    expect(chase([30, 12, 7, 5, 2, 6, 15, 30])).toEqual([
      { time: 4, rival: 1 },
    ]);
  });

  test("a car that gets by, or one the player has just passed, was not held off", () => {
    expect(chase([12, 6, 4, -2, -9, -20], { 3: [pass(3, 5, 1, 0)] })).toEqual(
      [],
    );
    expect(chase([-9, -2, 3, 5, 7, 16, 30], { 2: [pass(2, 5, 0, 1)] })).toEqual(
      [],
    );
  });

  test("a car catching the player after a spin was not held off", () => {
    const spun = (second: number) => (second < 3 ? 60 : 8);
    expect(chase([12, 7, 5, 4, 3, 5, 9, 14, 30], {}, spun)).toEqual([]);
  });

  test("a flashback starts the watch again", () => {
    const duels = new Duels();
    const at = (time: number, gap: number) => {
      const field = new Float64Array(2 * carStride);
      field[0] = 1;
      field[carField.speed] = 60;
      field[carStride + 12] = -gap;
      return duels.update(time, field, []);
    };
    at(10, 5);
    at(12, 4);
    at(8, 30);
    expect(at(9, 30)).toEqual([]);
  });
});
