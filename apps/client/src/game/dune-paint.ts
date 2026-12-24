import * as THREE from "three/webgpu";
import { float, fwidth, mix, smoothstep, step, vec3 } from "three/tsl";

type Node = THREE.Node<"float">;
type Node3 = THREE.Node<"vec3">;
type Masks = THREE.Node<"vec4">;
type Rgb = [number, number, number];

interface Scheme {
  near: Rgb;
  deep: Rgb;
  lattice: Rgb;
  border: Rgb;
  accent: Rgb;
}

const cream: Rgb = [0.74, 0.58, 0.31];
const orange: Rgb = [0.86, 0.385, 0.012];
const cobalt: Rgb = [0.07, 0.085, 0.36];
const aqua: Rgb = [0.48, 0.72, 0.62];
const amber: Rgb = [0.74, 0.35, 0.045];
const plum: Rgb = [0.26, 0.035, 0.15];

const schemes = {
  cream: {
    near: cream,
    deep: [0.54, 0.45, 0.2],
    lattice: cobalt,
    border: amber,
    accent: [0.195, 0.078, 0.18],
  },
  orange: {
    near: orange,
    deep: [0.68, 0.28, 0.003],
    lattice: plum,
    border: aqua,
    accent: orange,
  },
  blue: {
    near: [0.12, 0.14, 0.44],
    deep: [0.036, 0.115, 0.28],
    lattice: aqua,
    border: amber,
    accent: cobalt,
  },
  teal: {
    near: [0.5, 0.82, 0.74],
    deep: [0.2, 0.42, 0.36],
    lattice: cobalt,
    border: amber,
    accent: [0.03, 0.32, 0.1],
  },
  magenta: {
    near: [0.47, 0.125, 0.25],
    deep: [0.246, 0.042, 0.098],
    lattice: cream,
    border: amber,
    accent: [0.4, 0.095, 0.24],
  },
} satisfies Record<string, Scheme>;

export const pitField = schemes.magenta.near;

interface Reach {
  scheme: keyof typeof schemes;
  from: number;
  slant: number;
}

const leftReaches: Reach[] = [
  { scheme: "cream", from: -1000, slant: 0 },
  { scheme: "orange", from: 1283, slant: 1 },
  { scheme: "blue", from: 3272, slant: 0 },
  { scheme: "magenta", from: 4893, slant: 0 },
  { scheme: "cream", from: 5354.7, slant: 1.05 },
];
const rightReaches: Reach[] = [
  { scheme: "magenta", from: -1000, slant: 0 },
  { scheme: "cream", from: 620, slant: -4 },
  { scheme: "teal", from: 2224, slant: 0.58 },
  { scheme: "magenta", from: 4472, slant: 1 },
];

const repeat = 16;
const rows = 9.5;

interface Ribbon {
  side: 1 | -1;
  spans: [number, number][];
  middle: number;
  half: number;
  period: number;
}

const ribbons: Ribbon[] = [
  {
    side: 1,
    spans: [
      [-1, 703],
      [5380, 6000],
    ],
    middle: 10.5,
    half: 2.85,
    period: 5428.19 / 522,
  },
  { side: -1, spans: [[1094, 1226]], middle: 10.1, half: 2.5, period: 8.8 },
];

function woven(along: Node, across: Node) {
  const row = across.abs();
  const near = float(repeat / 2).sub(
    along
      .mod(repeat)
      .sub(repeat / 2)
      .abs(),
  );
  const small = along.add(1).mod(2).sub(1).abs();
  const ring = near.add(row);
  const between = float(repeat / 2)
    .sub(near)
    .add(row);
  const soft = fwidth(along).add(fwidth(across)).max(0.001);
  const cover = (reach: Node) => reach.div(soft).add(0.5).clamp(0, 1);
  const lattice = ring
    .oneMinus()
    .max(ring.sub(4).abs().oneMinus())
    .max(between.sub(2).abs().oneMinus())
    .max(near.sub(1).abs().add(row.sub(5).abs()).oneMinus())
    .max(small.add(row.sub(6).abs()).oneMinus());
  return {
    lattice: cover(lattice),
    border: cover(small.add(row.sub(8).abs()).oneMinus()),
  };
}

function ribbonShares(lateral: Node, s: Node) {
  const across = lateral.abs();
  const left = step(0, lateral);
  const pick = (of: (ribbon: Ribbon) => number) => {
    const at = (side: number) => {
      const ribbon = ribbons.find((each) => each.side === side);
      return float(ribbon ? of(ribbon) : 1);
    };
    return mix(at(-1), at(1), left);
  };
  const row = across
    .sub(pick((r) => r.middle))
    .div(pick((r) => r.half))
    .mul(rows);
  const inside = ribbons
    .flatMap((ribbon) =>
      ribbon.spans.map(([from, to]) =>
        step(from, s)
          .mul(step(s, to))
          .mul(ribbon.side > 0 ? left : left.oneMinus()),
      ),
    )
    .reduce<Node>((sum, each) => sum.add(each), float(0))
    .mul(step(row.abs(), rows));
  const art = woven(s.div(pick((r) => r.period)).mul(repeat), row);
  return { lattice: art.lattice.mul(inside), border: art.border.mul(inside) };
}

function schemeColour(lateral: Node, s: Node) {
  const across = lateral.abs();
  const starts = (reaches: Reach[]) =>
    reaches.slice(1).map(({ from, slant }) => {
      const beyond = s.sub(across.mul(slant)).sub(from);
      const soft = fwidth(beyond).clamp(0.02, 2);
      return smoothstep(soft.negate(), soft, beyond).toVar();
    });
  const leftStarts = starts(leftReaches);
  const rightStarts = starts(rightReaches);
  const left = step(0, lateral);
  return (tone: keyof Scheme): Node3 => {
    const chain = (reaches: Reach[], shares: Node[]) =>
      reaches.reduce<Node3>((colour, { scheme }, k) => {
        const share = shares[k - 1];
        const next = vec3(...schemes[scheme][tone]);
        return share ? mix(colour, next, share) : next;
      }, vec3(0));
    return mix(
      chain(rightReaches, rightStarts),
      chain(leftReaches, leftStarts),
      left,
    );
  };
}

export function dunePaint(
  a: Masks,
  b: Masks,
  lateral: Node,
  s: Node,
  crisp: (mask: Node) => Node,
): Node3 {
  const tone = schemeColour(lateral, s);
  const ribbon = ribbonShares(lateral, s);
  const ground = mix(tone("near"), tone("deep"), crisp(b.a));
  const accented = mix(ground, tone("accent"), crisp(a.a));
  const latticed = mix(
    accented,
    tone("lattice"),
    crisp(b.r).max(ribbon.lattice),
  );
  return mix(latticed, tone("border"), crisp(b.b).max(ribbon.border));
}
