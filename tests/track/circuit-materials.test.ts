import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three/webgpu";
import { describe, expect, test } from "vitest";
import { repoRoot } from "../support/repo.ts";
import {
  pavementHeight,
  type Ground,
} from "../../apps/client/src/game/street-roads.ts";
import { fitStartGrid } from "../../apps/client/src/game/start-grid.ts";
import {
  lamps,
  stations,
  type TrainingTrack,
} from "../../apps/client/src/game/training-layout.ts";
import { plantVerges } from "../../apps/client/src/game/verge-grass.ts";

function grid(id: string) {
  const track = JSON.parse(
    readFileSync(
      path.join(repoRoot, "content/tracks", id, "track.json"),
      "utf8",
    ),
  ) as TrainingTrack;
  const part = lamps(stations(track, null), track);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(part.position, 3),
  );
  geometry.setAttribute("normal", new THREE.BufferAttribute(part.normal, 3));
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(part.uvs[0] ?? new Float32Array(), 2),
  );
  const mesh = new THREE.Mesh(geometry);
  mesh.name = "start_lamps";
  return mesh;
}

describe("circuit dressing", () => {
  test.each(["neon-boulevard", "hill-country", "dune-bay", "pearl-oasis"])(
    "%s keeps the ten lower signals in five ordered pairs",
    (id) => {
      const mesh = grid(id);
      const p = mesh.geometry.getAttribute("position");
      const codes = mesh.geometry.getAttribute("uv");
      if (id === "hill-country") {
        for (let i = 0; i < p.count; i++) codes.setY(i, 1 - codes.getY(i));
      }
      fitStartGrid(mesh);
      fitStartGrid(mesh);
      expect(mesh.children.map((m) => m.name)).toEqual(["signal_housings"]);
      const lens = mesh.geometry.getAttribute("uv1");
      const lit: number[] = [];
      for (let i = 0; i < 80; i += 4) {
        const centre = (p.getY(i) + p.getY(i + 2)) / 2;
        const on = 1 - codes.getY(i) >= 2;
        expect(on).toBe(centre < (mesh.geometry.boundingSphere?.center.y ?? 0));
        if (on) lit.push(codes.getX(i));
        const corners = new Set(
          Array.from({ length: 4 }, (_, k) =>
            [lens.getX(i + k), lens.getY(i + k)].join(","),
          ),
        );
        expect(corners.size).toBe(4);
      }
      expect(lit).toEqual([0.5, 0.5, 1.5, 1.5, 2.5, 2.5, 3.5, 3.5, 4.5, 4.5]);
    },
  );
  test("standing spectators follow both triangles of the street surface", () => {
    const ground: Ground = {
      x: 5,
      z: 10,
      step: 4,
      columns: 2,
      rows: 2,
      heights: [0, 4, 8, 0],
    };
    expect(pavementHeight(ground, 8, 9, 90)).toBe(2);
    expect(pavementHeight(ground, 6, 7, 90)).toBe(4);
    expect(pavementHeight(ground, 7, 8, 90)).toBe(0);
    expect(pavementHeight(ground, 0, 0, 90)).toBe(90);
  });
  test("a verge over a pit exit gets no vegetation", () => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 15, 3, 0, 0, 1, 20], 3),
    );
    geom.setAttribute(
      "uv1",
      new THREE.Float32BufferAttribute([0.59, 0.02, 0.6, 0.02, 0.62, 0.023], 2),
    );
    geom.setIndex([0, 1, 2]);
    const verge = new THREE.Mesh(geom);
    verge.name = "verges";
    plantVerges(verge);
    expect(verge.children).toHaveLength(0);
  });
});
