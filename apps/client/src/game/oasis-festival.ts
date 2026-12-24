import { lampGains } from "./desert-lamps.ts";
import { piece } from "./oasis-pit-loggia.ts";
import { Block, kinds, type PaintName, type Point } from "./oasis-pit-plan.ts";
import type { OasisSite } from "./oasis-site.ts";
import { hash } from "./oasis-stands-kit.ts";
import type { Support } from "./oasis-surrounds-support.ts";
import { Builder } from "./training-layout.ts";

const colours: PaintName[] = [
  "capRed",
  "shutterWindow",
  "pitGreen",
  "boxLine",
  "coreRed",
  "pylonScreen",
  "plaque",
];
function livery(i: number) {
  return colours[Math.floor(hash(i * 3.7 + 1) * colours.length)] ?? "white";
}

function parked(i: number, reach: number) {
  return (hash(i * 5.9 + 4) - 0.5) * 2 * reach;
}

function lounge(b: Block, r: number, trim: PaintName, seed: number) {
  const use = hash(seed * 2.3 + 6);
  const closed = use > 0.86;
  piece(
    b,
    [0, 0, 1.45],
    [r * 1.74, r * 1.6, 2.95],
    closed ? "cream" : use > 0.6 ? "glass" : "glassLit",
    closed ? kinds.plain : kinds.glass,
  );
  piece(b, [0, 0, 2.96], [r * 1.8, r * 1.65, 0.21], trim);
  for (const s of [-1, 1]) {
    for (let j = -3; j <= 3; j++)
      piece(b, [j * r * 0.27, s * r * 0.8, 1.45], [0.16, 0.17, 2.9], "white");
    const blind = 0.55 + hash(seed + s * 1.9) * 0.7;
    const bay = Math.floor(hash(seed * 1.7 + s) * 6) - 3;
    if (!closed)
      piece(
        b,
        [(bay + 0.5) * r * 0.27, s * r * 0.806, 2.86 - blind / 2],
        [r * 0.23, 0.03, blind],
        "cream",
      );
    piece(b, [0, s * r * 0.8, 0.34], [r * 1.74, 0.19, 0.68], "shutter");
    piece(
      b,
      [0, s * r * 0.81, 2.79],
      [r * 1.67, 0.14, 0.1],
      use > 0.74 ? "steel" : "lamp",
    );
  }
}

function marquee(b: Block, r: number, trim: PaintName, seed: number) {
  const eave = 2.8 + r * 0.16;
  const peak = eave + r * 0.63;
  const corner = (i: number): Point => [
    i === 0 || i === 3 ? -r : r,
    i < 2 ? -r : r,
    eave,
  ];
  const edge = (i: number, t: number, layer: number): Point => {
    const [a, c] = corner(i),
      [x, z] = corner((i + 1) % 4);
    const scale = 1 - layer * 0.487;
    return [
      (a + (x - a) * t) * scale,
      (c + (z - c) * t) * scale,
      eave +
        r *
          (layer === 0
            ? -0.095 * Math.sin(Math.PI * t)
            : layer === 1
              ? 0.124
              : 0.63),
    ];
  };
  for (let i = 0; i < 4; i++) {
    const [u, w] = corner(i);
    b.beam([u, w, -0.43], [u, w, eave + 0.22], 0.17, "rail", kinds.metal);
    b.beam([u, w, eave], [u * 0.22, w * 0.22, eave * 0.95], 0.09, "steel");
    for (let n = 0; n < 4; n++) {
      const a = n / 4,
        c = (n + 1) / 4;
      for (const layer of [0, 1])
        b.quad(
          [
            edge(i, a, layer),
            edge(i, c, layer),
            edge(i, c, layer + 1),
            edge(i, a, layer + 1),
          ],
          hash(seed * 4.1 + i * 1.3) > 0.42 ? "white" : "cream",
        );
      const lower = (t: number): Point => {
        const [x, z, y] = edge(i, t, 0);
        return [x, z, y - 0.32];
      };
      b.quad([edge(i, a, 0), edge(i, c, 0), lower(c), lower(a)], trim);
    }
  }
  b.drum([0, 0], [peak - 0.08, peak + 0.55], [r * 0.047, 0.015], "steel");
  if (r > 5) lounge(b, r, trim, seed);
  else {
    piece(b, [0, 0, 0.56], [r * 1.57, r * 1.05, 1.19], trim);
    piece(b, [0, 0, 1.17], [r * 1.63, r * 1.12, 0.11], "white");
    piece(b, [0, 0, eave - 0.57], [r * 1.48, 0.3, 0.18], "lamp");
  }
}

function transporter(b: Block, i: number, bus: boolean) {
  const trim = livery(i);
  piece(b, [0, 0, 0.51], [12.4, 2.02, 0.49], "pylon");
  piece(
    b,
    [-1.53, 0, 2.32],
    [11.9, 2.56, 3.13],
    bus ? "white" : trim,
    kinds.metal,
  );
  piece(
    b,
    [5.95, 0, 1.94],
    [2.89, 2.48, 2.73],
    bus ? trim : "white",
    kinds.metal,
  );
  piece(b, [5.97, 0, 2.54], [2.96, 2.52, 1.14], "glass", kinds.glass);
  piece(b, [5.84, 0, 3.45], [2.91, 2.49, 0.42], trim);
  piece(b, [7.43, 0, 1.33], [0.15, 2.04, 0.65], "plaque");
  piece(b, [-1.5, 0, 3.912], [11.98, 2.59, 0.095], "white");
  for (const u of [-5.1, -0.42, 2.3])
    piece(b, [u, 0, 4.09], [1.36, 1.15, 0.32], "shutter", kinds.metal);
  for (const s of [-1, 1]) {
    for (const u of [-5.85, -4.58, 3.53, 6.14]) {
      const circle = (k: number, f: number, r: number): Point => [
        u + r * Math.cos((k * Math.PI) / 5),
        s * f,
        0.51 + r * Math.sin((k * Math.PI) / 5),
      ];
      for (let k = 0; k < 10; k++) {
        b.quad(
          [
            circle(k, 1.32, 0.56),
            circle(k + 1, 1.32, 0.56),
            circle(k + 1, 0.71, 0.56),
            circle(k, 0.71, 0.56),
          ],
          "pylon",
        );
        b.quad(
          [
            circle(k, 1.32, 0.56),
            circle(k + 1, 1.32, 0.56),
            circle(k + 1, 1.32, 0.24),
            circle(k, 1.32, 0.24),
          ],
          "pylon",
        );
      }
      piece(b, [u, s * 1.29, 0.51], [0.48, 0.08, 0.48], "steel", kinds.metal);
    }
    piece(b, [7.45, s * 0.93, 0.93], [0.13, 0.47, 0.19], "lamp");
    piece(
      b,
      [-1.48, s * 1.296, 1.31],
      [11.87, 0.049, 0.36],
      bus ? trim : "white",
    );
    piece(
      b,
      [-1.48, s * 1.304, 2.81],
      [11.81, 0.065, 1.43],
      bus ? "glassLit" : "glass",
      kinds.glass,
    );
    for (let j = 0; j < 7; j++)
      piece(b, [j * 1.51 - 6.37, s * 1.34, 2.81], [0.097, 0.09, 1.5], trim);
    piece(b, [-7.5, s * 1.1, 1.12], [0.1, 0.22, 0.65], "capRed");
  }
}

function terrace(b: Block, trim: PaintName) {
  b.drum([0, 0], [0.01, 0.78], [0.46, 0.15], "shutter");
  b.drum([0, 0], [0.77, 0.83], [0.86, 0.86], "white");
  piece(b, [0, 0, 1.35], [0.065, 0.065, 2.9], "steel");
  for (let k = 0; k < 10; k++) {
    const point = (n: number, r: number, h: number): Point => [
      r * Math.sin((n * Math.PI) / 5),
      r * Math.cos((n * Math.PI) / 5),
      h,
    ];
    b.quad(
      [
        point(k, 1.93, 2.11),
        point(k + 1, 1.93, 2.11),
        point(k + 1, 0.032, 2.79),
        point(k, 0.032, 2.79),
      ],
      k % 2 ? trim : "white",
    );
    b.quad(
      [
        point(k, 0.868, 0.831),
        point(k + 1, 0.868, 0.831),
        point(k + 1, 0.02, 0.831),
        point(k, 0.02, 0.831),
      ],
      "cream",
    );
    if (k % 2 === 0) {
      piece(b, point(k, 1.09, 0.23), [0.47, 0.47, 0.51], trim);
      piece(b, point(k, 1.09, 0.52), [0.51, 0.51, 0.08], "white");
    }
  }
}

export function hospitality(site: OasisSite, support?: Support) {
  const mesh = new Builder(3);
  const block = (x: number, z: number, angle = 0.041) =>
    new Block(
      mesh,
      [x, site.ground(x, z), z],
      [Math.sin(angle), -Math.cos(angle)],
      [Math.cos(angle), Math.sin(angle)],
    );
  const pole = (x: number, z: number) => {
    const b = block(x, z);
    piece(b, [0, 0, 4.26], [0.16, 0.16, 9.1], "steel");
    piece(b, [0, 0, 8.89], [0.81, 0.81, 0.28], "lamp");
    site.spots.push({
      head: b.at(0, 0, 8.75),
      aim: b.at(0.05, 0, 0),
      gain: lampGains.lot,
      reach: 25,
    });
  };
  const galleries = () => {
    for (let i = 0; i < 23; i++) {
      const z = i * 10.61 - 119;
      marquee(
        block(102.6 - z * 0.041, z),
        5.23,
        hash(i * 1.9 + 3) > 0.64 ? "capRed" : "shutterWindow",
        i,
      );
      if (i % 4 === 0) pole(96.94 - z * 0.041, z + 5);
    }
    for (let i = 0; i < 15; i++) {
      const z = i * 19.3 - 97 + parked(i, 1.1);
      transporter(
        block(
          95 - z * 0.041 + parked(i + 40, 0.14),
          z,
          0.041 + parked(i, 0.01),
        ),
        i,
        i % 3 === 1,
      );
    }
    for (let i = 0; i < 6; i++) {
      marquee(block(117, 143 + i * 9), 4.21, livery(i), i + 30);
      for (let j = 0; j < 2; j++)
        terrace(block(101 + j * 5.7, 143 + i * 8.9), livery(i + j));
    }
  };
  const transport = () => {
    for (let i = 0; i < 5; i++) {
      marquee(block(42 + i * 8.1, 216, 0), 3.97, livery(i + 2), i + 40);
      transporter(
        block(46.7 + i * 7.4, 284 + parked(i + 50, 0.7), parked(i + 60, 0.02)),
        i + 2,
        true,
      );
      transporter(
        block(99 + i * 6.4, 238 + parked(i + 70, 0.7), parked(i + 80, 0.02)),
        i + 6,
        false,
      );
      for (let j = 0; j < 3; j++)
        terrace(block(41 + i * 8, 226 + j * 6, 0), livery(i + j * 2));
    }
    for (let i = 0; i < 4; i++)
      marquee(block(46 + i * 8, 310, 0), 3.93, livery(i), i + 50);
    for (let i = 0; i < 3; i++)
      transporter(block(28 + i * 19, 352, Math.PI / 2), i, false);
    for (let i = 0; i < 8; i++)
      transporter(
        block(18 + 6.35 * i, 473 + parked(i + 90, 0.8), parked(i + 100, 0.02)),
        i,
        true,
      );
  };
  function cabins() {
    for (const [x, z, length, width, , kind] of support?.boxes ?? []) {
      if (kind !== "cabin") continue;
      const b = block(x, z, 0);
      for (const side of [-1, 1]) {
        piece(
          b,
          [0, side * (width * 0.5 + 0.09), 1.57],
          [length * 0.75, 0.085, 0.97],
          "glassLit",
          kinds.glass,
        );
        piece(
          b,
          [0, side * width * 0.5, 2.22],
          [length + 0.13, 0.14, 0.23],
          livery(Math.floor(x)),
        );
        for (let j = -2; j <= 2; j++)
          piece(
            b,
            [j * length * 0.139, side * (width * 0.5 + 0.09), 1.56],
            [0.106, 0.11, 1.14],
            "steel",
          );
      }
    }
  }
  cabins();
  galleries();
  transport();
  for (const [x, z] of [
    [38, 243],
    [78, 224],
    [92, 212],
    [112, 152],
    [44, 298],
    [66, 335],
    [73, 384],
    [12, 458],
    [60, 450],
  ] as const)
    pole(x, z);
  for (const [x, z, r] of support?.helipads ?? []) {
    for (let i = 0; i < 32; i++) {
      const t = (i * Math.PI) / 16;
      const b = block(
        x + Math.cos(t) * (r + 0.61),
        z + Math.sin(t) * (r + 0.61),
        t,
      );
      piece(b, [0, 0, 0.053], [1.91, 0.42, 0.08], i % 2 ? "white" : "boxLine");
      if (i % 4 === 0)
        piece(b, [0, 0.49, 0.136], [0.33, 0.33, 0.28], "exitGreen");
    }
  }
  const fencing = () => {
    for (const z of [245, 299, 360, 463]) {
      for (const x of z === 245 ? [45, 68] : [18, 42, 66]) {
        const b = block(x, z, 0);
        for (let i = -3; i <= 3; i++)
          piece(b, [0, 3 * i, 0.68], [0.083, 0.083, 1.65], "rail");
        for (const h of [0.33, 1.35])
          piece(b, [0, 0, h], [0.11, 18, 0.11], "rail");
        if (x !== 42)
          piece(
            b,
            [0, 0, 0.86],
            [0.08, 18, 0.75],
            z === 360 ? "pylonScreen" : "capRed",
          );
      }
    }
  };
  fencing();
  return mesh.part("oasis hospitality", "track oasis pit paint");
}
