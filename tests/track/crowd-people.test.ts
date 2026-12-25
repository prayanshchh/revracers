import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import {
  acts,
  dealt,
  roles,
  states,
} from "../../apps/client/src/game/crowd-acts.ts";
import { poseBook, readFans } from "../../apps/client/src/game/crowd-asset.ts";
import { castOf, type Climate } from "../../apps/client/src/game/crowd-cast.ts";
import {
  actRow,
  castModels,
  fanStride,
  propStride,
} from "../../apps/client/src/game/crowd-models.ts";
import { CrowdMood, LapFinder } from "../../apps/client/src/game/crowd-mood.ts";
import { populated } from "../../apps/client/src/game/crowd-placing.ts";
import { lapBins } from "../../apps/client/src/game/crowd-pose.ts";
import { placedCrowd } from "../../apps/client/src/game/crowd-rows.ts";
import { schemeOf } from "../../apps/client/src/game/crowd-schemes.ts";
import {
  bakeSheets,
  cellFloor,
  cellMetres,
  snaps,
  spriteViews,
  trimBoxes,
} from "../../apps/client/src/game/crowd-sprites.ts";
import {
  standLife,
  StandMap,
  within,
} from "../../apps/client/src/game/crowd-stands.ts";
import {
  benchAhead,
  standPlans,
  standSeats,
  type StandSpec,
} from "../../apps/client/src/game/grandstand.ts";
import {
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import { repoRoot } from "../support/repo.ts";

interface Bent {
  track: TrainingTrack;
  stand: StandSpec;
}

function bentStand(): Bent {
  const read = (name: string) =>
    JSON.parse(
      readFileSync(
        path.join(repoRoot, `content/tracks/dune-bay/${name}.json`),
        "utf8",
      ),
    ) as unknown;
  const { stands } = read("venue") as { stands: StandSpec[] };
  const bent = stands.find(({ from, to }) => from < 1540 && to > 1545);
  if (!bent) throw new Error("the stand at the wall's jump is gone");
  return { track: read("track") as TrainingTrack, stand: bent };
}

const file = readFileSync(
  path.join(repoRoot, "content/scenery/crowd/fans.bin"),
);
const lfsPointer = file.subarray(0, 7).toString("latin1") === "version";
const track = JSON.parse(
  readFileSync(
    path.join(repoRoot, "content/tracks/neon-boulevard/track.json"),
    "utf8",
  ),
) as TrainingTrack;
const stand: StandSpec = { from: 40, to: 170, side: -1, rows: 22 };
const list = stations(track, null);
const laps = new LapFinder(list, track.length);
const highestHands = 2.03;
const clothDip = 0.14;
const chestDepth = 0.3;
const handHeight = 1.12;
const highestCloth = 2.98;
const climates: Climate[] = ["fair", "desert", "ranch", "cold", "wet"];

function seated(spec = stand) {
  const plans = standPlans(list, track.length, [spec]);
  const scheme = schemeOf("neon-boulevard", "none", true);
  const life = standLife(plans, scheme.sheets, [
    list[0]?.x ?? 0,
    list[0]?.z ?? 0,
  ]);
  const rows = placedCrowd({ seats: standSeats(list, track.length, [spec]) });
  const crowd = populated(rows, laps, scheme, {
    seatAhead: benchAhead,
    giants: life.giants,
    stands: new StandMap(plans),
  });
  const people = Array.from(
    { length: crowd.people.length / fanStride },
    (_, i) => {
      const [x = 0, y = 0, z = 0, scale = 1, heading = 0, lap = 0] =
        crowd.people.subarray(i * fanStride, i * fanStride + 6);
      const shirt = crowd.people[i * fanStride + 8] ?? 0;
      const role = crowd.people[i * fanStride + 14] ?? 0;
      return { x, y, z, scale, heading, lap, shirt, role };
    },
  );
  return { rows, life, crowd, people, plans };
}

describe.skipIf(lfsPointer)("the crowd's figures", () => {
  const read = () =>
    readFans(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

  test("every action a spectator can be dealt has its animation", () => {
    const clips = new Set(read().clips.map(({ name }) => name));
    const known = new Map(acts.map((act) => [act.clip, act.pose ?? act.clip]));
    const missing = states
      .flatMap((state) => dealt(state))
      .filter((clip) => !clips.has(known.get(clip) ?? ""));
    expect(missing).toEqual([]);
  });

  test("no figure is torn apart by any pose of any animation", () => {
    const asset = read();
    const book = poseBook(asset);
    for (const body of asset.bodies) {
      const [from = 0, count = 0] = body.levels[2] ?? [];
      const corners = asset.index.subarray(from, from + count);
      const moved = (matrix: THREE.Matrix4 | undefined, at: number) =>
        new THREE.Vector3()
          .fromArray(asset.place, at * 4)
          .multiplyScalar(asset.reach / 32767)
          .applyMatrix4(matrix ?? new THREE.Matrix4());
      const posed = (matrices: THREE.Matrix4[], at: number) =>
        moved(matrices[asset.bones[at * 4] ?? 0], at).lerp(
          moved(matrices[asset.bones[at * 4 + 1] ?? 0], at),
          (asset.place[at * 4 + 3] ?? 0) / 32767,
        );
      for (const [clip, { count: frames }] of asset.clips.entries()) {
        const row = (book.first[clip] ?? 0) + Math.floor(frames / 2);
        const matrices = book.bones(body.skeleton, row);
        for (let i = 0; i < corners.length; i += 3) {
          const a = posed(matrices, body.vertex + (corners[i] ?? 0));
          const b = posed(matrices, body.vertex + (corners[i + 1] ?? 0));
          expect(a.y).toBeGreaterThan(-0.35);
          expect(a.distanceTo(b)).toBeLessThan(0.9);
        }
      }
    }
  });

  test("each climate's cast stays within the numbers its vertices are stored in", () => {
    const asset = read();
    const book = poseBook(asset);
    for (const climate of climates) {
      const models = castModels(asset, book, castOf(climate));
      const vertices = models.attributes["fanPlace"]?.count ?? 0;
      expect(models.draws.every((levels) => levels.length === 3)).toBe(true);
      expect(
        (models.index.array as Uint32Array).every((at) => at < vertices),
      ).toBe(true);
    }
  });

  test("every corner of a figure and its clothes knows which way it faces", () => {
    const asset = read();
    const book = poseBook(asset);
    for (const climate of climates) {
      const { attributes } = castModels(asset, book, castOf(climate));
      const facing = attributes["fanFacing"]?.array as Int8Array;
      let blind = 0;
      for (let i = 0; i < facing.length; i += 4)
        if (!facing[i] && !facing[i + 1] && !facing[i + 2]) blind += 1;
      expect(blind).toBe(0);
    }
  });

  test("the far figures are drawn once each and leave no drawing surface behind", () => {
    const asset = read();
    const book = poseBook(asset);
    const cast = castOf("desert");
    const alive = new Set<THREE.RenderTarget>();
    const drawn: number[] = [];
    let bound: THREE.RenderTarget | null = null;
    let most = 0;
    const renderer = {
      autoClear: true,
      getRenderTarget: () => null,
      getClearColor: () => undefined,
      getClearAlpha: () => 1,
      setClearColor: () => undefined,
      initRenderTarget: () => undefined,
      copyTextureToTexture: () => undefined,
      setRenderTarget: (next: THREE.RenderTarget | null) => {
        bound = next;
        if (!next) return;
        alive.add(next);
        next.addEventListener("dispose", () => alive.delete(next));
      },
      render: (scene: THREE.Scene) => {
        if (renderer.autoClear) drawn.push(0);
        drawn[drawn.length - 1] = (drawn.at(-1) ?? 0) + scene.children.length;
        most = Math.max(most, scene.children.length);
      },
    };
    const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const signals = { poses: blank, table: blank, mood: blank };
    bakeSheets(
      renderer as unknown as THREE.WebGPURenderer,
      asset,
      book,
      cast,
      castModels(asset, book, cast),
      {
        signals: { ...signals, rows: book.rows, width: 256 },
        rise: actRow(book, asset, "rise"),
        reach: asset.reach,
        cloths: { body: blank, mask: blank },
        prints: blank,
      },
    );
    expect(drawn).toEqual([cast.length, cast.length]);
    expect(most).toBeLessThan(cast.length);
    expect(bound).toBeNull();
    expect(renderer.autoClear).toBe(true);
    expect(alive.size).toBe(0);
  });

  test("a far figure's cut-out never trims away part of the figure drawn in it", () => {
    const asset = read();
    const book = poseBook(asset);
    const cast = castOf("wet");
    const models = castModels(asset, book, cast);
    const shots = snaps(asset, book);
    const boxes = trimBoxes(asset, book, cast, models, shots).image
      .data as Float32Array;
    const place = models.attributes["fanPlace"]?.array as Int16Array;
    const bones = models.attributes["fanBones"]?.array as Uint8Array;
    const index = models.index.array as Uint32Array;
    const [one, two] = [new THREE.Vector3(), new THREE.Vector3()];
    let worst = 0;
    cast.forEach((member, who) => {
      const draw = models.draws[who]?.[0] ?? { first: 0, count: 0 };
      const corners = [
        ...new Set(index.subarray(draw.first, draw.first + draw.count)),
      ];
      const skeleton = asset.bodies[member.body]?.skeleton ?? 0;
      shots.forEach(({ row, prop }, k) => {
        const matrices = book.bones(skeleton, Math.round(row));
        for (const corner of corners) {
          const [first = 0, second = 0, kind = 0] = bones.subarray(
            corner * 4,
            corner * 4 + 3,
          );
          const held = Math.floor(kind / propStride);
          if (held > 0 && held !== prop) continue;
          for (const [point, bone] of [
            [one, first],
            [two, second],
          ] as const)
            point
              .fromArray(place, corner * 4)
              .multiplyScalar(asset.reach / 32767)
              .applyMatrix4(
                matrices[bone % (matrices.length + 1)] ?? new THREE.Matrix4(),
              );
          one.lerp(two, (place[corner * 4 + 3] ?? 0) / 32767);
          spriteViews.forEach((angle, view) => {
            const at =
              ((who * shots.length + k) * spriteViews.length + view) * 4;
            const [left = 0, right = 0, top = 0, bottom = 0] = boxes.subarray(
              at,
              at + 4,
            );
            const [x, y] = [
              (one.x * Math.cos(angle) + one.z * Math.sin(angle)) /
                cellMetres[0] +
                0.5,
              1 - (one.y + cellFloor) / cellMetres[1],
            ].map((v) => Math.min(1, Math.max(0, v))) as [number, number];
            worst = Math.max(worst, left - x, x - right, top - y, y - bottom);
          });
        }
      });
    });
    expect(worst).toBeLessThanOrEqual(0);
  });
});

describe("people in a grandstand", () => {
  const { rows, life, crowd, people } = seated();

  test("look at the track, each on a seat of their own", () => {
    const cells = new Map<string, typeof people>();
    for (const person of people) {
      const at = laps.find(person.x, person.z);
      const [dx, dz] = [(at?.x ?? 0) - person.x, (at?.z ?? 0) - person.z];
      const ahead =
        (Math.sin(person.heading) * dx + Math.cos(person.heading) * dz) /
        Math.hypot(dx, dz);
      expect(ahead).toBeGreaterThan(0.7);
      const key = `${String(Math.floor(person.x))}|${String(Math.floor(person.z))}`;
      const near = cells.get(key) ?? [];
      for (const other of near)
        expect(
          Math.hypot(
            person.x - other.x,
            person.y - other.y,
            person.z - other.z,
          ),
        ).toBeGreaterThan(0.3);
      cells.set(key, [...near, person]);
    }
  });

  test("leave gaps and sit with their own team", () => {
    const share = people.length / (rows.length / 8);
    expect(share).toBeGreaterThan(0.6);
    expect(share).toBeLessThan(0.93);
    const same = (step: number) =>
      people.filter((person, i) => person.shirt === people[i + step]?.shirt)
        .length / people.length;
    expect(same(1)).toBeGreaterThan(2 * same(Math.floor(people.length / 2)));
  });

  test("hold up every giant flag above them with both hands", () => {
    expect(life.giants.length).toBeGreaterThan(0);
    for (const giant of life.giants) {
      const under = people.filter(({ x, z }) => within(giant, x, z) > 0.05);
      expect(under.length).toBeGreaterThan(30);
      expect(under.every(({ role }) => role === roles.bearer)).toBe(true);
      const [a = [], b = [], c = []] = giant.corners;
      const [left, across, up] = [a, b, c].map((corner) =>
        new THREE.Vector3().fromArray(corner),
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const cloth = new THREE.Plane().setFromCoplanarPoints(left, across, up);
      const { normal } = cloth;
      for (const { x, y, z, scale } of under) {
        const height =
          -(normal.x * x + normal.z * z + cloth.constant) / normal.y;
        expect(height - y - highestHands * scale).toBeGreaterThan(clothDip);
      }
    }
  });

  test("keep their flags clear of the roof over the stand", () => {
    const open = seated().crowd.flags.length;
    const { crowd, plans } = seated({ ...stand, roof: true });
    const [plan] = plans;
    const roof = plan?.roof;
    if (!roof) throw new Error("the stand has no roof");
    const steel = Array.from({ length: plan.span + 1 }, (_, a) =>
      Array.from({ length: Math.ceil(roof.to - roof.from) }, (__, k) => {
        const lateral = roof.from + k;
        return plan.at(a, lateral, roof.foot(a, lateral));
      }),
    ).flat();
    const flown = crowd.flags.filter(({ kind }) => kind !== "spread");
    const poking = flown.filter(({ x, y, z, size }) => {
      const near = steel.filter(
        ([sx = 0, , sz = 0]) => Math.hypot(sx - x, sz - z) < 1.2,
      );
      const tip = y + handHeight + highestCloth * size;
      return near.some(([, foot = 0]) => tip > foot);
    });
    expect(poking).toEqual([]);
    expect(crowd.flags.length).toBeGreaterThan(open * 0.8);
  });

  test("fill a stand that turns sharply, nobody inside a neighbour", () => {
    const { track: desert, stand: bent } = bentStand();
    const route = stations(desert, null);
    const [plan] = standPlans(route, desert.length, [bent]);
    const seats = standSeats(route, desert.length, [bent]);
    const people = Array.from({ length: seats.length / 3 }, (_, i) =>
      seats.slice(i * 3, i * 3 + 3),
    );
    const apart = (
      [ax = 0, , az = 0]: number[],
      [bx = 0, , bz = 0]: number[],
    ) => Math.hypot(ax - bx, az - bz);
    const front = Array.from(
      { length: 1000 },
      (_, i) => plan?.at(((plan.span - 1) * i) / 1000, plan.front, 0) ?? [],
    );
    const bare = front.filter((spot) =>
      people.every((person) => apart(spot, person) > 12),
    );
    const cramped = people.filter((person, i) =>
      people
        .slice(i + 1)
        .some(
          (other) =>
            Math.abs((other[1] ?? 0) - (person[1] ?? 0)) < 1 &&
            apart(person, other) < chestDepth,
        ),
    );
    expect(bare).toEqual([]);
    expect(cramped).toEqual([]);
  });

  test("are the same on every load", () => {
    expect(seated().crowd.people).toEqual(crowd.people);
  });
});

describe("the crowd's mood", () => {
  const at = (s: number) => {
    const station = list[Math.round((s / track.length) * list.length)];
    return new THREE.Vector3(station?.x, station?.y, station?.z);
  };
  const rise = (mood: CrowdMood, s: number) =>
    (mood.map.image.data as Float32Array)[
      Math.floor((s / track.length) * lapBins) * 4
    ] ?? 0;

  test("stands up as the cars come by and sits down again behind them", () => {
    const mood = new CrowdMood(laps);
    const seen: number[] = [];
    for (let k = 0; k < 900; k++) {
      const s = 300 + k * 1.2;
      mood.update([at(s)], k / 60);
      if (k % 60 === 0) seen.push(rise(mood, 800));
    }
    const most = seen.indexOf(Math.max(...seen));
    expect(Math.max(...seen)).toBeGreaterThan(0.5);
    expect(300 + most * 72).toBeGreaterThan(700);
    expect(300 + most * 72).toBeLessThan(900);
    expect(seen[0]).toBeLessThan(0.05);
    expect(seen.at(-1)).toBeLessThan(0.05);
  });
});
