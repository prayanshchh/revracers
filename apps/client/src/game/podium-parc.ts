import * as THREE from "three/webgpu";
import type { Celebrant } from "./celebrant.ts";
import type { V3 } from "./crew-motion.ts";
import type { Act, Kit } from "./podium-act.ts";
import type { PodiumPlace } from "./podium-card.ts";
import type { Helmet } from "./podium-cast.ts";
import { WinnerLetters } from "./podium-letters.ts";
import {
  type CarSpot,
  cheerOn,
  climbOut,
  meetTeam,
  salute,
} from "./podium-scripts.ts";
import { cardShot, climbShot, teamShots } from "./podium-shots.ts";
import { parcSpots, type Site } from "./podium-site.ts";
import { buildBoard, buildFence } from "./podium-stage.ts";

const boardAhead = 6.42;
const fenceAhead = 6.75;
const fenceHalf = 5.4;
const crewSpots: [number, number][] = [
  [7.95, 0.72],
  [7.2, 0.4],
  [7.2, 1.05],
  [7.2, 1.7],
  [7.25, 2.45],
  [7.22, -0.35],
  [7.95, 1.42],
  [7.9, 2.1],
  [7.95, 0],
  [7.3, -1.15],
  [7.3, 3.2],
];
const letters = { behind: -7.5, bottom: 5.1, widest: 12.5, room: 1.6 };
const lettersAfter = 0.45;
const lettersTime = 0.9;
const cannonsAt = 0.35;

export interface ParcTimes {
  climb: number;
  card: number;
}

export const winTimes: ParcTimes = { climb: 2.4, card: 6.2 };
export const podiumTimes: ParcTimes = { climb: 1.8, card: 4.4 };
export const otherTimes: ParcTimes = { climb: 1.6, card: 4 };

function carSpot(site: Site): CarSpot {
  const [x, y] = parcSpots(site)[0] ?? [0, 0];
  const ahead = site.forward;
  return {
    at: (forward, left, height) => {
      const px = x + forward * ahead;
      const py = y + left * ahead;
      return [px, py, site.ground(px, py) + height];
    },
    yaw: ahead > 0 ? 0 : Math.PI,
  };
}

export class Parc {
  readonly root = new THREE.Group();
  readonly acts: { climb: Act; card: Act; team: Act };
  private readonly car: CarSpot;
  private readonly driver: Celebrant;
  private readonly crew: Celebrant[];
  private readonly letters: WinnerLetters;
  private fired = false;

  constructor(
    private readonly kit: Kit,
    winner: PodiumPlace,
    helmet: Helmet | null,
    times: ParcTimes,
  ) {
    const { site, light, wardrobe } = kit;
    const car = carSpot(site);
    this.car = car;
    this.driver = wardrobe.figure(winner.teamId, 0.7, helmet);
    this.crew = crewSpots.map(([forward, left], j) => {
      const member = wardrobe.figure(winner.teamId, 41 + j * 2.3, j);
      member.place(...car.at(forward, left, 0), car.yaw + Math.PI);
      return member;
    });
    this.letters = this.sign(winner.colour);
    const fence = buildFence(light, fenceHalf, winner.colour);
    this.stand(fence, fenceAhead, 0);
    this.root.add(
      this.driver.root,
      ...this.crew.map((member) => member.root),
      fence,
      this.letters.root,
    );
    parcSpots(site).forEach(([, y], k) => {
      const board = buildBoard(
        light,
        k + 1,
        k === 0 ? kit.setting.theme.accent : "#14151c",
      );
      this.stand(board, boardAhead, y * site.forward);
      this.root.add(board);
    });
    this.acts = this.script(times);
  }

  private stand(object: THREE.Object3D, forward: number, left: number): void {
    object.position.set(...this.car.at(forward, left, 0));
    object.rotation.z = this.car.yaw - Math.PI / 2;
  }

  private sign(colour: string): WinnerLetters {
    const { site, light } = this.kit;
    const near = site.slices.filter(
      (slice) => slice.distance < site.distance - 5,
    );
    const free = Math.min(
      ...near.map((slice) => Math.min(slice.wall, slice.far)),
    );
    const width = Math.min(letters.widest, (free - letters.room) * 2);
    const sign = new WinnerLetters(light, "WINNER", width, colour);
    const at = this.car.at(letters.behind, 0, letters.bottom + width / 8);
    const ahead = site.forward;
    sign.root.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, ahead, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(ahead, 0, 0),
      ),
    );
    sign.root.position.set(...at);
    return sign;
  }

  private lamps(team: boolean): void {
    const { light, site } = this.kit;
    const { car } = this;
    const rig = team
      ? {
          key: car.at(1.8, 4.2, 4.6),
          fill: car.at(1.5, -3.2, 3.2),
          rim: car.at(11, 2.5, 5.4),
        }
      : {
          key: car.at(8, 5.5, 5.2),
          fill: car.at(8.5, -5, 3.4),
          rim: car.at(-6.4, -2.5, 5.6),
        };
    light.aim(rig, site.toWorld);
  }

  private readonly head = (): V3 => this.kit.point(this.driver, "Head");

  private script(times: ParcTimes): Parc["acts"] {
    const { car, driver, crew, kit } = this;
    const centre = car.at(0, 0, 1);
    const move = (now: number, dt: number) => {
      driver.update(now, dt);
      for (const member of crew) member.update(now, dt);
    };
    const cheering = () => {
      for (const member of crew) cheerOn(member, this.head, 0.6);
    };
    return {
      climb: {
        shots: [climbShot(car, times.climb)],
        screen: () => "none",
        centre,
        begin: () => {
          this.lamps(false);
          this.letters.show(0);
          climbOut(driver, car);
          cheering();
        },
        update: move,
      },
      card: {
        shots: [cardShot(car, times.card)],
        screen: () => "winner",
        centre,
        begin: () => {
          this.fired = false;
          salute(driver, car);
          cheering();
          kit.confetti.rain({
            centre: car.at(-2.6, 0, 0),
            area: [9.5, 10],
            height: 6.5,
            share: 0.45,
          });
        },
        update: (now, dt) => {
          this.letters.show((now - lettersAfter) / lettersTime);
          if (!this.fired && now > cannonsAt) this.fire();
          move(now, dt);
        },
      },
      team: {
        shots: teamShots(car, () => [driver.at.x, driver.at.y, driver.at.z]),
        screen: () => "none",
        centre: car.at(6, 1, 1),
        begin: () => {
          this.lamps(true);
          this.letters.show(0);
          meetTeam(driver, crew, car, kit.point);
        },
        update: move,
      },
    };
  }

  private fire(): void {
    this.fired = true;
    const { car, kit } = this;
    const up = car.at(0, 0, 1)[2] - car.at(0, 0, 0)[2];
    for (const side of [1, -1]) {
      const from = car.at(-4.4, side * 2.4, 0.4);
      const to = car.at(-1.4, side * 0.6, 0.4);
      kit.confetti.burst(
        from,
        [(to[0] - from[0]) * 1.2, (to[1] - from[1]) * 1.2, up * 11],
        190,
      );
    }
  }
}
