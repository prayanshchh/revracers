import { readFileSync } from "node:fs";
import path from "node:path";
import { getBounds, type Document, type Primitive } from "@gltf-transform/core";
import { describe, expect, test } from "vitest";
import { readModel } from "../support/gltf.ts";
import { repoRoot } from "../support/repo.ts";

interface Team {
  id: string;
  name: string;
  number: string;
  colours: { primary: string; secondary: string };
  sponsors: string[];
}

const carsDirectory = path.join(repoRoot, "content/cars");
const teams = JSON.parse(
  readFileSync(path.join(carsDirectory, "teams.json"), "utf8"),
) as Team[];
const track = JSON.parse(
  readFileSync(
    path.join(repoRoot, "content/tracks/hill-country/track.json"),
    "utf8",
  ),
) as { grid: unknown[] };
const carsPerTeam = 2;
const corners = ["fl", "fr", "rl", "rr"];
const maxWheelbase = 3.4;
const maxWidth = 1.9;
const widthTolerance = 0.005;
const maxLodTriangles = 60_000;
const minLampTriangles = 500;

function modelFile(team: string, file: string): string {
  return path.join(carsDirectory, team, file);
}

function isPointer(file: string): boolean {
  return readFileSync(file)
    .subarray(0, 40)
    .toString("latin1")
    .startsWith("version https://git-lfs");
}

function node(document: Document, name: string) {
  const found = document
    .getRoot()
    .listNodes()
    .find((candidate) => candidate.getName() === name);
  if (!found) throw new Error(`car model has no node ${name}`);
  return found;
}

function checkLink(part: Primitive, corner: string) {
  const joint = part.getAttribute("TEXCOORD_1");
  const reach = part.getAttribute("TEXCOORD_2");
  if (!joint || !reach) throw new Error(`missing joint data at ${corner}`);
  expect(joint.getCount()).toBe(part.getAttribute("POSITION")?.getCount());
  expect(reach.getCount()).toBe(joint.getCount());
  const side = corner.endsWith("l") ? 1 : -1;
  const offset = joint.getElement(0, [0, 0])[0] ?? 0;
  expect(side * (offset - 0.5)).toBeLessThan(-0.14);
  if (part.getMaterial()?.getName() === "body") {
    expect(reach.getMin([])[1]).toBeCloseTo(0, 4);
    expect(reach.getMax([])[1]).toBeCloseTo(1, 4);
  }
}

describe("teams", () => {
  test("fill every painted grid slot with two cars per team", () => {
    expect(teams.length * carsPerTeam).toBe(track.grid.length);
  });

  test("have their own identity", () => {
    for (const field of [
      (team: Team) => team.id,
      (team: Team) => team.name,
      (team: Team) => team.number,
      (team: Team) => team.colours.primary,
    ])
      expect(new Set(teams.map(field)).size).toBe(teams.length);
    const sponsors = teams.flatMap((team) => team.sponsors);
    expect(new Set(sponsors).size).toBe(sponsors.length);
  });
});

describe.each(teams)("$name car", ({ id }) => {
  const car = modelFile(id, "car.glb");
  const lod = modelFile(id, "lod.glb");

  test.skipIf(isPointer(car))("has every node the game animates", async () => {
    const document = await readModel(car);
    for (const corner of corners) {
      expect(node(document, `wheel-${corner}`).getMesh()).toBeNull();
      expect(node(document, `wheel-${corner}-spin`).getMesh()).not.toBeNull();
      expect(node(document, `wheel-${corner}-upright`).getParentNode()).toBe(
        node(document, `wheel-${corner}`),
      );
    }
    expect(node(document, "steering-wheel").getMesh()).not.toBeNull();
    expect(node(document, "driver-head").getMesh()).not.toBeNull();
    expect(node(document, "rear-flap").getParentNode()).toBe(
      node(document, "chassis"),
    );
  });

  test.skipIf(isPointer(car))(
    "keeps the mirror glass aligned to the live rear view",
    async () => {
      const document = await readModel(car);
      const shell = node(document, "chassis").getMesh();
      for (const [name, centre] of [
        ["mirror-l", 0.584],
        ["mirror-r", -0.584],
      ] as const) {
        const glass = shell
          ?.listPrimitives()
          .find((p) => p.getMaterial()?.getName() === name)
          ?.getAttribute("POSITION");
        if (!glass) throw new Error(`missing ${name} glass`);
        const [left, bottom] = glass.getMin([]);
        const [right, top] = glass.getMax([]);
        expect(left).toBeCloseTo(centre - 0.125, 3);
        expect(right).toBeCloseTo(centre + 0.125, 3);
        expect(bottom).toBeCloseTo(0.672, 3);
        expect(top).toBeCloseTo(0.732, 3);
      }
    },
  );

  test.skipIf(isPointer(car))(
    "anchors the suspension at the chassis and each wheel upright",
    async () => {
      const document = await readModel(car);
      for (const corner of corners) {
        const links = node(document, `links-${corner}`);
        expect(links.getParentNode()).toBe(node(document, "car"));
        const parts = links.getMesh()?.listPrimitives();
        if (!parts?.length) throw new Error(`missing links at ${corner}`);
        for (const part of parts) checkLink(part, corner);
      }
    },
  );

  test.skipIf(isPointer(car))(
    "keeps the materials the game shades by name",
    async () => {
      const document = await readModel(car);
      const names = document
        .getRoot()
        .listMaterials()
        .map((material) => material.getName());
      expect(names).toEqual(
        expect.arrayContaining([
          "body",
          "cockpit",
          "helmet",
          "tyre",
          "wheel-screen",
          "mirror-l",
          "mirror-r",
          "wheel-face",
          "glove",
          "void",
          "led-red",
        ]),
      );
    },
  );

  test.skipIf(isPointer(car))(
    "fits the 2026 wheelbase and width limits",
    async () => {
      const document = await readModel(car);
      const forward = (corner: string) =>
        node(document, `wheel-${corner}`).getTranslation()[2];
      expect(forward("fl")).toBeCloseTo(forward("fr"), 5);
      expect(forward("rl")).toBeCloseTo(forward("rr"), 5);
      expect(forward("fl") - forward("rl")).toBeCloseTo(maxWheelbase, 3);
      const scene = document.getRoot().getDefaultScene();
      if (!scene) throw new Error("car model has no default scene");
      const { min, max } = getBounds(scene);
      expect(max[0] - min[0]).toBeLessThanOrEqual(maxWidth + widthTolerance);
      expect(min[1]).toBeGreaterThan(-0.01);
      expect(min[1]).toBeLessThan(0.05);
    },
  );

  test.skipIf(isPointer(lod))("has a light grid model", async () => {
    const document = await readModel(lod);
    const triangles = document
      .getRoot()
      .listMeshes()
      .flatMap((mesh) => mesh.listPrimitives())
      .reduce(
        (sum, primitive) =>
          sum +
          (primitive.getIndices()?.getCount() ??
            primitive.getAttribute("POSITION")?.getCount() ??
            0) /
            3,
        0,
      );
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(maxLodTriangles);
  });

  test.skipIf(isPointer(lod))(
    "keeps the rear lamps and a movable rear flap on rival cars",
    async () => {
      const document = await readModel(lod);
      const lampTriangles = document
        .getRoot()
        .listMeshes()
        .flatMap((mesh) => mesh.listPrimitives())
        .filter((primitive) => primitive.getMaterial()?.getName() === "led-red")
        .reduce(
          (sum, primitive) =>
            sum + (primitive.getIndices()?.getCount() ?? 0) / 3,
          0,
        );
      expect(lampTriangles).toBeGreaterThan(minLampTriangles);
      expect(node(document, "rear-flap").getMesh()).not.toBeNull();
    },
  );
});
