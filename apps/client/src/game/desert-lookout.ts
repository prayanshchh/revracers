import * as THREE from "three/webgpu";
import { Vector2 } from "three";
import { canopy, canopyRadius, flares } from "./desert-lookout-canopy.ts";
import {
  lookoutFinish,
  lookoutFlare,
  lookoutGarden,
  lookoutGlass,
  lookoutGuests,
  lookoutLace,
  lookoutScreen,
} from "./desert-lookout-finish.ts";
import { garden } from "./desert-lookout-garden.ts";
import {
  arc,
  at,
  circle,
  cream,
  dark,
  kinds,
  Kit,
  type Lookout,
  pairsOf,
  plain,
  polar,
  rail,
  type Rgb,
  spaced,
  type Spot,
  steel,
  stepped,
  white,
} from "./desert-lookout-kit.ts";
import { planting } from "./desert-lookout-planting.ts";
import {
  bankOf,
  bankRise,
  chance,
  levels,
  type LookoutSpot,
  pointsOf,
  shrunk,
} from "./desert-lookout-plan.ts";

const paving: Rgb = [0.44, 0.4, 0.345];
const roofing: Rgb = [0.4, 0.385, 0.35];
const maroon: Rgb = [0.12, 0.012, 0.04];
const yellow: Rgb = [1, 0.43, 0.03];
const bronze: Rgb = [0.13, 0.095, 0.06];
const plant: Rgb = [0.05, 0.09, 0.035];
const display: Rgb = [0.05, 0.08, 0.26];
const lantern = plain([0.8, 0.2, 0.03], 1.1);
const stone = { kind: kinds.slab, tint: white };
const up = new THREE.Vector3(0, 1, 0);
const parapetWide = 0.34;
const glassBack = 0.28;
const loungeBack = 3.1;
const columnBack = 0.75;
const columnEvery = 4.3;
const deckEnd: Spot[] = [
  [-168, -389.6],
  [-164.9, -388.9],
  [-161.7, -383.1],
  [-144.4, -393.2],
  [-147.4, -398.6],
];
const skirts = [
  { middle: -0.84, wide: 2.6 },
  { middle: 2.15, wide: 3 },
];
const skirtReach = 0.62;
const roomAlong = new Vector2(-0.874, 0.486);
const roomOut = new Vector2(-0.486, -0.874);
const roofRooms: [Spot, Spot][] = [
  [
    [0.5, 12],
    [-5.7, 17],
  ],
  [
    [-21.5, -9.8],
    [-4.8, 13.5],
  ],
];
const roofLink: [Spot, Spot] = [
  [-10, 0.7],
  [-3, 10],
];
const linkTop = levels.rooms - 0.9;
interface Portal {
  spot: Spot;
  base: number;
  tall: number;
  turn: number;
  wide: number;
}
const portals: Portal[] = [
  { spot: [-179.6, -440], base: levels.deck, tall: 2.75, turn: -2.5, wide: 1 },
  {
    spot: [-180.6, -404.3],
    base: levels.deck,
    tall: 2.75,
    turn: -2.75,
    wide: 1,
  },
  {
    spot: [-184.8, -431],
    base: levels.roof,
    tall: 2.4,
    turn: -2.5,
    wide: 0.52,
  },
  {
    spot: [-173, -416.4],
    base: levels.roof,
    tall: 2.3,
    turn: 2.634,
    wide: 0.5,
  },
];
const screenRun: [Spot, Spot] = [
  [-155.5, -371.8],
  [-150.9, -363.6],
];
const screenTall = 5.3;
const screenLow = 7.4;
const ember = { from: 10, count: 4, low: 0.06, high: 0.3 };
const rails: Spot = [1.02, 6.32];

function plinth(kit: Kit, { centre, radius }: Lookout) {
  const wall = { kind: kinds.plinth, tint: white };
  const floor = { kind: kinds.floor, tint: paving };
  const coping = circle(centre, radius + 0.07);
  kit.wall(circle(centre, radius), [-0.3, levels.deck], wall);
  kit.wall(coping, [levels.deck - 0.16, levels.deck], plain(cream));
  kit.flat(coping, levels.deck, 1, floor);
  const end = deckEnd.map((spot) => new Vector2(...spot));
  kit.wall(end, [-0.3, levels.deck - 0.01], wall, { loop: false });
  kit.flat(end, levels.deck - 0.01, 1, floor);
}

function skirting(kit: Kit, { centre, radius }: Lookout) {
  for (const { middle, wide } of skirts) {
    const inner = arc(centre, radius, middle - skirtReach, middle + skirtReach);
    const outer = inner.map((p, k) => {
      const share = Math.sin((Math.PI * k) / (inner.length - 1));
      const out = p.clone().sub(centre);
      return out.setLength(radius + 0.02 + wide * share).add(centre);
    });
    for (const [a, b, k] of pairsOf(inner, false)) {
      const c = outer[k + 1] ?? b;
      const d = outer[k] ?? a;
      kit.quad(
        [at(a, 1.25), at(d, 0), at(c, 0), at(b, 1.25)],
        [a, d, c, b].map((p): Spot => [p.x, p.y]),
        { kind: kinds.floor, tint: cream },
      );
    }
  }
}

function floors(kit: Kit, { ring }: Lookout) {
  const inner = shrunk(ring, glassBack + 0.05);
  const cap = plain(cream);
  kit.wall(ring, [levels.ceiling, levels.sill], stone);
  kit.wall(ring, [levels.head, levels.parapet], stone);
  kit.lip(ring, inner, levels.sill, cap);
  kit.lip(ring, inner, levels.head, cap);
  kit.lip(ring, shrunk(ring, parapetWide), levels.parapet, cap);
  kit.wall(shrunk(ring, parapetWide), [levels.roof, levels.parapet], cap);
  kit.wall(
    shrunk(ring, -0.03).slice(ember.from, ember.from + ember.count),
    [levels.sill + ember.low, levels.sill + ember.high],
    plain(yellow, 2.2),
    { loop: false },
  );
  kit.flat(ring, levels.ceiling, -1, {
    kind: kinds.soffit,
    tint: [0.5, 0.47, 0.42],
  });
  kit.flat(shrunk(ring, 0.1), levels.roof, 1, {
    kind: kinds.floor,
    tint: roofing,
  });
}

function roomRing([a, b]: [Spot, Spot]): Vector2[] {
  const spot = (s: number, t: number) =>
    new Vector2(-161.7, -421.55)
      .addScaledVector(roomAlong, s)
      .addScaledVector(roomOut, t);
  return [
    spot(a[0], b[1]),
    spot(a[1], b[1]),
    spot(a[1], b[0]),
    spot(a[0], b[0]),
  ];
}

function glazing({ ring }: Lookout): THREE.BufferGeometry {
  const kit = new Kit();
  const run = (line: Vector2[], span: Spot, level: number) => {
    kit.wall(line, span, plain(white), { base: level, top: level + 0.999 });
  };
  run(shrunk(ring, glassBack), [levels.sill, levels.head], 1);
  run(shrunk(ring, loungeBack), [levels.deck, levels.ceiling], 3);
  run(roomRing(roofLink), [levels.roof, linkTop], 5);
  return kit.geometry();
}

function roof(kit: Kit) {
  const lid = { kind: kinds.floor, tint: roofing };
  for (const room of roofRooms) {
    const ring = roomRing(room);
    kit.wall(ring, [levels.roof, levels.rooms], {
      kind: kinds.slab,
      tint: [0.72, 0.69, 0.68],
    });
    kit.flat(ring, levels.rooms, 1, lid);
  }
  kit.flat(roomRing(roofLink), linkTop, 1, lid);
}

function column(kit: Kit, foot: Vector2) {
  for (const [a, b] of pairsOf(circle(foot, 0.23, 10), true)) {
    const out = (p: Vector2) => at(p.clone().sub(foot).normalize(), 0);
    kit.quad(
      [
        at(a, levels.deck),
        at(b, levels.deck),
        at(b, levels.ceiling),
        at(a, levels.ceiling),
      ],
      [a, b, b, a].map((p, k): Spot => [p.x, k < 2 ? 0 : 3.8]),
      plain(cream),
      [out(a), out(b), out(b), out(a)],
    );
  }
}

function lounge(kit: Kit, { ring }: Lookout) {
  for (const foot of spaced(shrunk(ring, columnBack), columnEvery, true))
    column(kit, foot);
  const bays = spaced(shrunk(ring, loungeBack - 0.07), 4, true);
  for (const [a, b, k] of pairsOf(bays, true))
    if (chance(k * 3.7) < 0.3 && a.distanceTo(b) > 2)
      kit.wall(
        [a, a.clone().lerp(b, 0.82)],
        [levels.deck, levels.ceiling],
        stone,
        { loop: false },
      );
}

function railing(kit: Kit, line: Vector2[], base: number, closed = true) {
  const feet = spaced(line, 1.52, closed).map((p) => at(p, base));
  rail(kit, feet, closed);
}

function doorways(kit: Kit) {
  for (const { spot, base, tall, turn, wide } of portals) {
    const foot = new Vector2(...spot);
    const across = polar(new Vector2(), 1, turn + Math.PI / 2);
    const out = polar(new Vector2(), 1, turn);
    const point = (s: number, h: number, t = 0) =>
      at(
        foot
          .clone()
          .addScaledVector(across, s * wide)
          .addScaledVector(out, t),
        base + h,
      );
    const arch = (half: number, top: number, glow: number) => {
      const line = [
        point(-half, 0),
        point(-half, top - 0.42),
        point(-half + 0.13, top - 0.13),
        point(-half + 0.42, top),
        point(half - 0.42, top),
        point(half - 0.13, top - 0.13),
        point(half, top - 0.42),
        point(half, 0),
      ];
      for (const [a, b] of pairsOf(line, false))
        kit.beam(a, b, [0.11, 0.11], plain(yellow, glow));
    };
    arch(1.12, tall, 1.9);
    arch(0.86, tall - 0.26, 1.2);
    kit.block(
      point(0, 0, -0.3),
      [0.08, 0.98 * wide],
      turn,
      tall - 0.25,
      plain(dark),
    );
    kit.block(
      point(0, 1.1, -0.2),
      [0.02, 0.62 * wide],
      turn,
      0.95,
      plain(display, 0.9),
    );
  }
}

function furniture(kit: Kit, { centre }: Lookout) {
  for (let k = 0; k < 46; k++) {
    const angle = 1.7 + (k / 46) * 4.4 + (chance(k * 9.1) - 0.5) * 0.05;
    const spot = polar(centre, 27.6 + chance(k * 3.3) * 2, angle);
    const turn = angle + (chance(k * 1.9) - 0.5) * 0.5;
    const pick = chance(k * 6.1);
    const foot = at(spot, levels.deck);
    const lamp = polar(spot, 1.3, turn + Math.PI / 2);
    if (chance(k * 7.9) < 0.34)
      kit.block(at(lamp, levels.deck), [0.1, 0.1], turn, 0.46, lantern);
    if (pick < 0.5) {
      const back = at(polar(spot, 0.36, turn + Math.PI), levels.deck + 0.42);
      kit.block(foot, [0.42, 0.95], turn, 0.42, plain(cream));
      kit.block(back, [0.09, 0.95], turn, 0.38, plain(cream));
    } else if (pick < 0.8) {
      kit.block(foot, [0.4, 0.4], turn, 0.74, plain(bronze));
    } else {
      const leaf = 0.55 + chance(k) * 0.5;
      kit.block(foot, [0.3, 0.7], turn, 0.5, plain(bronze));
      kit.block(
        at(spot, levels.deck + 0.5),
        [0.34, 0.74],
        turn + 0.12,
        leaf,
        plain(plant),
      );
    }
  }
}

function screenLine(out: number): [Vector2, Vector2] {
  const [from, to] = screenRun.map((spot) => new Vector2(...spot));
  const a = from ?? new Vector2();
  const b = to ?? a;
  const way = b.clone().sub(a).normalize();
  const side = new Vector2(-way.y, way.x).multiplyScalar(out);
  return [a.clone().add(side), b.clone().add(side)];
}

function screenFrame(kit: Kit) {
  const [a, b] = screenLine(0);
  const way = b.clone().sub(a);
  kit.block(
    at(a.clone().lerp(b, 0.5), screenLow - 0.3),
    [way.length() / 2 + 0.3, 0.22],
    Math.atan2(way.y, way.x),
    screenTall + 0.6,
    plain(maroon, 0.05),
  );
  const [c, d] = screenLine(-0.6);
  const top = screenLow + screenTall;
  for (const share of [0.12, 0.5, 0.88]) {
    const p = c.clone().lerp(d, share);
    kit.beam(at(p, 0), at(p, top), [0.26, 0.26], plain(steel));
  }
  for (const y of [screenLow - 0.4, top])
    kit.beam(at(c, y), at(d, y), [0.16, 0.16], plain(steel));
}

function screenFace(): THREE.BufferGeometry {
  const kit = new Kit();
  const [a, b] = screenLine(0.26);
  const top = screenLow + screenTall;
  kit.quad(
    [at(a, screenLow), at(b, screenLow), at(b, top), at(a, top)],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    plain(white),
  );
  return kit.geometry();
}

function guests({ centre, radius, ring }: Lookout): THREE.BufferGeometry {
  const kit = new Kit();
  const file = (line: Vector2[], low: number, row: number, share: number) => {
    kit.wall(
      line,
      [low, low + 2],
      { kind: row, tint: white, glow: share },
      { base: 0, top: 2, from: row * 37.3 },
    );
  };
  file(shrunk(ring, 0.75), levels.roof, 1, 0.95);
  file(shrunk(ring, 1.7), levels.roof, 2, 0.8);
  file(shrunk(ring, 3.4), levels.roof, 3, 0.55);
  file(circle(centre, radius - 1.1, 72), levels.deck, 4, 0.42);
  file(circle(centre, radius - 2.7, 64), levels.deck, 5, 0.4);
  return kit.geometry();
}

function lace({ centre }: Lookout): THREE.BufferGeometry {
  const kit = new Kit();
  const y = levels.canopy + 0.55;
  const spot = (p: Vector2): Spot => [
    (p.x - centre.x) / canopyRadius / 2 + 0.5,
    (p.y - centre.y) / canopyRadius / 2 + 0.5,
  ];
  for (const [a, b] of pairsOf(circle(centre, canopyRadius - 0.5, 72), true)) {
    const corners = [centre, a, b, centre];
    kit.quad(
      corners.map((p) => at(p, y)),
      corners.map(spot),
      plain(white),
      corners.map(() => up),
    );
  }
  return kit.geometry();
}

function retaining(kit: Kit, plan: LookoutSpot) {
  const { foot } = bankOf(plan);
  stepped(
    kit,
    foot,
    foot.map((_, i) => bankRise(i / (foot.length - 1), 0) + 0.12),
  );
}

export function lookoutMesh(plan: LookoutSpot): THREE.Object3D {
  const [x, z, radius] = plan.plinth;
  const spot = { centre: new Vector2(x, z), radius, ring: pointsOf(plan.ring) };
  const kit = new Kit();
  plinth(kit, spot);
  skirting(kit, spot);
  floors(kit, spot);
  roof(kit);
  lounge(kit, spot);
  railing(kit, arc(spot.centre, radius - 0.2, ...rails), levels.deck, false);
  railing(kit, shrunk(spot.ring, 0.17), levels.parapet);
  canopy(kit, spot);
  doorways(kit);
  furniture(kit, spot);
  screenFrame(kit);
  retaining(kit, plan);
  garden(kit, spot);
  const paved = new THREE.Mesh(kit.geometry(), lookoutFinish());
  const planted = new THREE.Mesh(planting(plan), lookoutGarden());
  paved.receiveShadow = true;
  planted.receiveShadow = true;
  const group = new THREE.Group();
  group.name = "landmark_lookout";
  group.add(
    paved,
    new THREE.Mesh(glazing(spot), lookoutGlass()),
    new THREE.Mesh(guests(spot), lookoutGuests()),
    new THREE.Mesh(screenFace(), lookoutScreen()),
    planted,
    new THREE.Mesh(lace(spot), lookoutLace(canopyRadius)),
    new THREE.Mesh(flares(spot), lookoutFlare()),
  );
  return group;
}
