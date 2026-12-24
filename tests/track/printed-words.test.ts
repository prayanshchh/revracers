import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { Vector3 } from "three";
import { describe, expect, test } from "vitest";
import {
  desertParts,
  type DesertVenue,
} from "../../apps/client/src/game/desert-layout.ts";
import { print } from "../../apps/client/src/game/monza-kit.ts";
import { monzaParts } from "../../apps/client/src/game/monza-layout.ts";
import { oasisParts } from "../../apps/client/src/game/oasis-layout.ts";
import type { OasisVenue } from "../../apps/client/src/game/oasis-site.ts";
import {
  streetParts,
  type StreetTrack,
} from "../../apps/client/src/game/street-layout.ts";
import type { Venue } from "../../apps/client/src/game/street-venue.ts";
import {
  boardRow,
  wrapAspect,
  wrapV,
} from "../../apps/client/src/game/trackside-plan.ts";
import type { Part } from "../../apps/client/src/game/training-layout.ts";
import layout from "../../content/tracks/pearl-oasis/textures/boards/boards.json";
import { lfsMissing } from "../support/lfs.ts";
import "../support/oasis-terrain.ts";
import { repoRoot } from "../support/repo.ts";

interface Circuit {
  id: string;
  words: number;
  rowTall?: number;
  panel?: number;
  parts: (track: StreetTrack) => Part[];
  wordless?: number[];
  small?: number[];
}

interface Edge {
  u: number;
  x: number;
  z: number;
}

interface Piece {
  row: number;
  from: Edge;
  to: Edge;
  path: Edge[];
  metres: number;
  tiles: number;
  tall: number;
}

const margin = 0.018;
const sharpTurn = Math.cos((28 * Math.PI) / 180);
const arm = 0.5;
const wrapRow = wrapV(1, 0) - wrapV(0, 0);
const wrapPanel = Math.abs(wrapV(0, 1) - wrapV(0, 0));
const letterChange = 0.05;

function content(id: string, name: string): unknown {
  const file = path.join(repoRoot, "content/tracks", id, name);
  return JSON.parse(readFileSync(file, "utf8"));
}

const circuits: Circuit[] = [
  {
    id: "neon-boulevard",
    words: 2,
    parts: (track) => {
      const { venue } = content("neon-boulevard", "city.json") as {
        venue: Venue;
      };
      return streetParts(track, null, [], venue).parts;
    },
  },
  {
    id: "dune-bay",
    words: 2,
    parts: (track) =>
      desertParts(track, null, content("dune-bay", "venue.json") as DesertVenue)
        .parts,
  },
  {
    id: "monza",
    words: 1,
    parts: (track) =>
      monzaParts(track, null, content("monza", "venue.json") as DesertVenue)
        .parts,
    wordless: [print.italia, print.rail],
  },
  {
    id: "pearl-oasis",
    words: 2,
    rowTall: layout.row / layout.height,
    panel: (layout.panel[1] ?? 0) / layout.height,
    small: ["device red", "watch green"].map((row) => layout.rows.indexOf(row)),
    wordless: [layout.rows.indexOf("painted blocks")],
    parts: (track) =>
      oasisParts(
        track,
        null,
        content("pearl-oasis", "venue.json") as OasisVenue,
      ).parts,
  },
];

function boardSize(
  { position, uvs: [uv = new Float32Array()] }: Part,
  corners: number[],
  panel: number,
): { wide: number; tall: number } {
  const [a, b, c] = corners.map((corner) => ({
    at: new Vector3().fromArray(position, corner * 3),
    u: uv[corner * 2] ?? 0,
    v: uv[corner * 2 + 1] ?? 0,
  }));
  if (!a || !b || !c) return { wide: 0, tall: 1 };
  const [u1, v1, u2, v2] = [b.u - a.u, b.v - a.v, c.u - a.u, c.v - a.v];
  const [e, f] = [b.at.clone().sub(a.at), c.at.clone().sub(a.at)];
  const turn = Math.abs(u1 * v2 - u2 * v1);
  const wide = e.clone().multiplyScalar(v2).addScaledVector(f, -v1).length();
  const tall = f.multiplyScalar(u1).addScaledVector(e, -u2).length();
  return { wide: wide / turn, tall: (tall * panel) / turn };
}

function piecesOf(part: Part, rowTall: number, panel: number): Piece[] {
  const {
    position,
    index,
    uvs: [uv],
  } = part;
  const pieces: Piece[] = [];
  for (let k = 0; uv && k < index.length; k += 3) {
    const corners = [...index.slice(k, k + 3)];
    const edges = corners
      .map((corner) => ({
        u: uv[corner * 2] ?? 0,
        x: position[corner * 3] ?? 0,
        z: position[corner * 3 + 2] ?? 0,
      }))
      .sort((a, b) => a.u - b.u);
    const [from, , to] = edges;
    const rise = Math.max(...corners.map((corner) => uv[corner * 2 + 1] ?? 0));
    const tiles = from && to ? to.u - from.u : 0;
    if (from && to && tiles > 1e-4) {
      const { wide, tall } = boardSize(part, corners, panel);
      pieces.push({
        row: Math.floor(rise / rowTall - 1e-3),
        from,
        to,
        path: [from, to],
        metres: wide * tiles,
        tiles,
        tall,
      });
    }
  }
  return pieces;
}

const meets = (a: Edge, b: Edge) =>
  Math.abs(a.u - b.u) < 1e-4 && Math.hypot(a.x - b.x, a.z - b.z) < 0.1;

function extended(
  strip: Piece,
  { from, to, path, metres, tiles, tall }: Piece,
): boolean {
  if (meets(from, strip.to)) {
    strip.to = to;
    strip.path.push(...path);
  } else if (meets(to, strip.from)) {
    strip.from = from;
    strip.path.unshift(...path);
  } else return false;
  strip.metres += metres;
  strip.tiles += tiles;
  strip.tall = Math.min(strip.tall, tall);
  return true;
}

function joined(pieces: Piece[]): Piece[] {
  const strips: Piece[] = [];
  pieces.forEach((piece, k) => {
    const last = pieces[k - 1] ?? piece;
    const again =
      k > 0 && meets(piece.from, last.from) && meets(piece.to, last.to);
    const strip = strips.at(-1);
    if (again || (strip?.row === piece.row && extended(strip, piece))) return;
    strips.push({ ...piece, path: [...piece.path] });
  });
  return strips;
}

const place = ({ row, from, to }: Pick<Piece, "row" | "from" | "to">) => ({
  row,
  from,
  to,
});

function corners({ path }: Piece): Edge[] {
  return path.filter((spot, k) => {
    const far = ({ u, x, z }: Edge) =>
      u * spot.u >= 0 && Math.hypot(x - spot.x, z - spot.z) > arm;
    const back = path.slice(Math.max(0, k - 12), k).findLast(far);
    const on = path.slice(k, k + 12).find(far);
    if (!back || !on) return false;
    const [ax, az, bx, bz] = [
      spot.x - back.x,
      spot.z - back.z,
      on.x - spot.x,
      on.z - spot.z,
    ];
    const size = Math.hypot(ax, az) * Math.hypot(bx, bz);
    return (ax * bx + az * bz) / size < sharpTurn;
  });
}

describe.each(circuits)("$id prints", (circuit) => {
  const { id, words, rowTall = wrapRow, panel = wrapPanel } = circuit;
  const { wordless = [], small = [] } = circuit;
  const wordsOn = (row: number) => words * (small.includes(row) ? 2 : 1);
  const between = (row: number, { u }: Edge) => {
    const count = u * wordsOn(row);
    return u < 0 || Math.abs(count - Math.round(count)) < margin * words;
  };
  const track = content(id, "track.json") as StreetTrack;
  const parts = circuit.parts(track);
  const printed = parts.filter(({ name }) =>
    /^(wall wraps|stand banner|oasis boards)$/.test(name),
  );
  const strips = printed
    .flatMap((part) => joined(joined(piecesOf(part, rowTall, panel))))
    .filter(({ row }) => !wordless.includes(row));

  test("no word is cut where a wall, a banner or a design ends", () => {
    expect(strips.length).toBeGreaterThan(20);
    expect(
      strips
        .filter(({ row, from, to }) => !between(row, from) || !between(row, to))
        .map(place),
    ).toEqual([]);
  });

  test("no word runs round a sharp corner of a wall", () => {
    const broken = strips.flatMap((strip) =>
      corners(strip).filter((spot) => !between(strip.row, spot)),
    );
    expect(broken).toEqual([]);
  });

  test("letters keep the width they were drawn with", () => {
    const pulled = strips
      .filter(({ to }) => to.u > 0)
      .map(({ metres, tiles, tall, ...strip }) => ({
        ...place(strip),
        width: metres / tiles / tall / wrapAspect,
      }))
      .filter(({ width }) => Math.abs(width - 1) > letterChange);
    expect(pulled).toEqual([]);
  });

  test("a wall stays plain only where a whole word has no room, or behind stacked tyres", () => {
    const tyres = parts.find(({ name }) => name === "oasis tyre walls");
    const spots = tyres?.position ?? [];
    const behindTyres = ({ from, path }: Piece) => {
      const { x, z } = path.find(({ u }) => u > from.u / 2) ?? from;
      for (let k = 0; k < spots.length; k += 3)
        if (Math.hypot((spots[k] ?? 0) - x, (spots[k + 2] ?? 0) - z) < 2)
          return true;
      return false;
    };
    const plain = ({ from, to }: Piece) => Math.min(to.u, 0) - from.u;
    const empty = strips.filter(
      (strip) => plain(strip) * wordsOn(strip.row) > 1,
    );
    expect(empty.filter((strip) => !behindTyres(strip)).map(place)).toEqual([]);
  });
});

const wraps = "content/tracks/neon-boulevard/textures/wraps.webp";

test.skipIf(lfsMissing(wraps))(
  "the wall artwork keeps its lettering clear of both ends of a word",
  async () => {
    const { data, info } = await sharp(path.join(repoRoot, wraps))
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const designs = ["neon-boulevard/dressing", "dune-bay/venue"].flatMap(
      (name) => {
        const { boards } = content(".", `${name}.json`) as {
          boards: { left: string; right: string }[];
        };
        return boards.flatMap(({ left, right }) => [left, right]);
      },
    );
    const { width, height } = info;
    const clear = Math.floor(margin * width);
    const contrast = (row: number, from: number) => {
      let most = 0;
      for (let rise = 0.15; rise < 0.85; rise += 0.02) {
        const line = Math.round(wrapV(row, rise) * height) * width + from;
        const run = data.subarray(line, line + clear);
        most = Math.max(most, Math.max(...run) - Math.min(...run));
      }
      return most;
    };
    const crowded = [...new Set(designs)].filter((name) =>
      [8, width / 2 - clear - 8, width / 2 + 8, width - clear - 8].some(
        (from) => contrast(boardRow(name), from) > 40,
      ),
    );
    expect(crowded).toEqual([]);
  },
);
