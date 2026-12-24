import * as THREE from "three/webgpu";
import type { Celebrant } from "./celebrant.ts";
import type { V3 } from "./crew-motion.ts";
import type { Act, Kit } from "./podium-act.ts";
import type { PodiumPlace } from "./podium-card.ts";
import { Champagne, type Nozzle } from "./champagne.ts";
import { Prop } from "./podium-props.ts";
import {
  type CeremonyTimes,
  handTrophy,
  type Medallist,
} from "./podium-glory.ts";
import { sprayChampagne } from "./podium-fight.ts";
import { cheerOn } from "./podium-scripts.ts";
import {
  fullCut,
  inside,
  type PodiumCut,
  podiumShots,
  raiseAfter,
  shortCut,
  sprayShots,
} from "./podium-shots.ts";
import { stageSize } from "./podium-site.ts";
import {
  backdropAt,
  bottleLength,
  buildBottle,
  buildFence,
  buildStage,
  buildTrophy,
  deckTop,
  type Stage,
  stepLine,
  steps,
  trophyLength,
} from "./podium-stage.ts";

const crowdSize = 22;
const crowdRow = { first: 0.75, gap: 0.78, across: 11 };
const crowdSpacing = 0.86;
const fenceGap = 1.35;
const officialSteps = [-0.72, -0.72, 0.72];
const officialAhead = -1.06;
const trophySizes = [1.18, 0.9, 0.9];
const winnerBurst = 0.5;
const stagePower = 1.6;
const teamOf = [0, 0, 1, 0, 2, 0, 1, 0, 0, 2];

interface Timing {
  cut: PodiumCut;
  hand: CeremonyTimes;
  pace: number;
}

const full: Timing = {
  cut: fullCut,
  hand: { hand: 0.35, raise: fullCut.wide + raiseAfter },
  pace: 1,
};
const brief: Timing = {
  cut: shortCut,
  hand: { hand: 0, raise: shortCut.wide + raiseAfter },
  pace: 0.8,
};

export class Show {
  readonly root = new THREE.Group();
  readonly acts: { podium: Act; spray: Act };
  private readonly stage: Stage;
  private readonly medallists: Medallist[];
  private readonly crowd: Celebrant[];
  private readonly spray: Champagne;
  private readonly timing: Timing;
  private readonly floor: number;
  private readonly front: number;
  private readonly people = new THREE.Group();
  private burst = false;

  constructor(
    private readonly kit: Kit,
    places: PodiumPlace[],
    long: boolean,
  ) {
    const { site, light } = kit;
    this.timing = long ? full : brief;
    this.front = site.stageFront;
    this.floor = Math.max(
      ...[-1, 0, 1].flatMap((x) =>
        [0, 1].map((y) => site.ground(x * 7, this.front + y * 4.6)),
      ),
    );
    this.stage = buildStage(light, kit.setting);
    this.stage.root.position.set(0, this.front, this.floor);
    this.spray = new Champagne(light, {
      front: this.front,
      half: stageSize.half - 1,
      top: this.floor + deckTop,
      ground: this.floor,
    });
    const faces = kit.wardrobe.driverFaces(
      places.map(({ first, last }) => `${first} ${last}`),
    );
    this.medallists = places.map((entry, k) =>
      this.medallist(entry, k, faces[k] ?? 0),
    );
    this.crowd = this.gather(places);
    const fence = buildFence(light, 6, "#17181f");
    fence.position.set(
      0,
      this.front - fenceGap,
      site.ground(0, this.front - fenceGap),
    );
    this.root.add(this.stage.root, this.people, this.spray.root, fence);
    this.empty();
    this.acts = this.script();
  }

  private medallist(entry: PodiumPlace, k: number, face: number): Medallist {
    const { light, wardrobe } = this.kit;
    const trophy = buildTrophy(light, k);
    const bottle = buildBottle(light);
    const rest: V3 = [0, this.front, 0];
    const medallist = {
      body: wardrobe.figure(entry.teamId, 0.7 + k * 3.1, face),
      official: wardrobe.official(k, 5.3 + k * 2.7),
      trophy: new Prop(trophy, rest, trophyLength * (trophySizes[k] ?? 1)),
      bottle: new Prop(bottle, rest, bottleLength),
    };
    this.people.add(
      medallist.body.root,
      medallist.official.root,
      trophy,
      bottle,
    );
    return medallist;
  }

  private gather(places: PodiumPlace[]): Celebrant[] {
    const { site, wardrobe } = this.kit;
    return Array.from({ length: crowdSize }, (_, i) => {
      const row = Math.floor(i / crowdRow.across);
      const column = (i % crowdRow.across) - (crowdRow.across - 1) / 2;
      const entry = places[teamOf[i % teamOf.length] ?? 0] ?? places[0];
      const seed = 11 + i * 1.37;
      const body = wardrobe.figure(entry?.teamId ?? "", seed, i * 2 + 1);
      const x =
        column * crowdSpacing +
        (row % 2) * crowdSpacing * 0.5 +
        Math.sin(i * 2.7) * 0.1;
      const y =
        this.front -
        fenceGap -
        crowdRow.first -
        row * crowdRow.gap +
        Math.cos(i * 1.9) * 0.08;
      body.place(x, y, site.ground(x, y), Math.atan2(this.front + 2 - y, -x));
      this.people.add(body.root);
      return body;
    });
  }

  empty(): void {
    this.people.visible = false;
  }

  private stand(k: number): V3 {
    const step = steps[k] ?? { x: 0, height: 0 };
    return [step.x, this.front + stepLine, this.floor + deckTop + step.height];
  }

  private readonly head = (k: number): V3 => {
    const medallist = this.medallists[k] ?? this.medallists[0];
    return medallist ? this.kit.point(medallist.body, "Head") : this.stand(0);
  };

  private lamps(): void {
    const { front, floor } = this;
    this.kit.light.aim(
      {
        key: [-6.5, front - 7, floor + 7.5],
        fill: [7, front - 6.5, floor + 5.5],
        rim: [0.8, front + 3.6, floor + 7.4],
      },
      this.kit.site.toWorld,
      stagePower,
      backdropAt(front, floor),
    );
  }

  private script(): Show["acts"] {
    const { cut, hand, pace } = this.timing;
    const far = Math.min(...this.kit.site.slices.map((slice) => slice.far));
    const framed = (shots: Act["shots"]) =>
      shots.map(({ length, view }) => ({
        length,
        view: (t: number) => {
          const { eye, target, fov } = view(t);
          const { floor } = this;
          return inside(
            {
              eye: [eye[0], eye[1], eye[2] + floor],
              target: [target[0], target[1], target[2] + floor],
              fov,
            },
            far,
          );
        },
      }));
    const centre: V3 = [0, this.front + stepLine, this.floor + deckTop + 1.2];
    return {
      podium: {
        shots: framed(podiumShots(this.front, cut)),
        screen: (shot) => (shot === 0 ? "three" : "none"),
        centre,
        begin: () => {
          this.presentation(hand);
        },
        update: (now, dt) => {
          const raised = now - hand.raise - winnerBurst;
          if (!this.burst && raised > 0) this.fire();
          this.stage.show(
            raised > 0
              ? Math.exp(-raised * 0.9) * Math.sin(raised * 9) ** 2
              : 0,
          );
          if (now > cut.wide)
            for (const { official } of this.medallists)
              official.root.visible = false;
          this.move(now, dt);
        },
      },
      spray: {
        shots: framed(sprayShots(this.front, cut)),
        screen: () => "none",
        centre,
        begin: () => {
          this.celebration(pace);
        },
        update: (now, dt) => {
          this.move(now, dt);
        },
      },
    };
  }

  private presentation(hand: CeremonyTimes): void {
    this.lamps();
    this.people.visible = true;
    this.burst = false;
    this.spray.clear();
    this.medallists.forEach((medallist, k) => {
      const { body, official, bottle } = medallist;
      const [x, y, z] = this.stand(k);
      const dx = officialSteps[k] ?? 0;
      const dy = officialAhead;
      const deck = this.floor + deckTop;
      body.place(x, y, z, -Math.PI / 2);
      official.place(x + dx, y + dy, deck, Math.atan2(-dy, -dx));
      official.root.visible = true;
      bottle.object.visible = false;
      handTrophy(
        k,
        medallist,
        hand,
        [x + dx * 1.55, y + dy + 0.1, deck],
        this.kit.point,
        () => [-1.2, this.front - 2.4, this.floor + 2.5],
      );
    });
    for (const body of this.crowd)
      cheerOn(body, () => this.head(0), hand.raise + 0.3);
  }

  private celebration(pace: number): void {
    if (!this.burst) this.fire();
    this.medallists.forEach((medallist, k) => {
      const { body, official, bottle } = medallist;
      const [x, y, z] = this.stand(k);
      official.root.visible = false;
      bottle.object.visible = true;
      body.place(x, y, z, -Math.PI / 2);
      const side = k === 1 ? -1 : 1;
      sprayChampagne(
        k,
        medallist,
        this.head,
        [0, this.front - 3.2, this.floor + 1.9],
        pace,
        [x + side * 0.68, y - 0.42, z],
      );
    });
    this.kit.confetti.rain({
      centre: [0, this.front - 1, this.floor],
      area: [16, 9],
      height: 8.5,
      share: 0.5,
    });
    for (const body of this.crowd) cheerOn(body, () => this.head(0), 0);
  }

  private fire(): void {
    this.burst = true;
    for (const side of [1, -1])
      this.kit.confetti.burst(
        [side * 6.6, this.front + 0.6, this.floor + deckTop + 0.3],
        [side * -5.4, -2.2, 12.5],
        380,
      );
  }

  private move(now: number, dt: number): void {
    const nozzles: Nozzle[] = [];
    for (const { body, official, trophy, bottle } of this.medallists) {
      trophy.update(now, dt);
      if (bottle.object.visible) bottle.update(now, dt);
      body.update(now, dt);
      if (official.root.visible) official.update(now, dt);
      if (bottle.object.visible && bottle.spraying(now))
        nozzles.push({
          from: new THREE.Vector3(...bottle.tip()),
          direction: new THREE.Vector3(...bottle.axis),
        });
    }
    for (const body of this.crowd) body.update(now, dt);
    this.spray.update(dt, nozzles);
  }
}
