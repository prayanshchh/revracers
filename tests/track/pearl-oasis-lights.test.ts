import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import track from "../../content/tracks/pearl-oasis/track.json";
import {
  floodMap,
  layoutPoles,
  sampleFlood,
  type TrackPoint,
} from "../../apps/client/src/game/floodlights.ts";
import { oasisMasts } from "../../apps/client/src/game/oasis-lights.ts";

const points = track.centerline as TrackPoint[];
const upright = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const toWorld = (p: THREE.Vector3) => p.clone().applyMatrix4(upright);
const poles = layoutPoles(points, null, oasisMasts);

function fromTrack(x: number, z: number): number {
  let gap = Infinity;
  for (const p of points) gap = Math.min(gap, Math.hypot(p.x - x, p.z - z));
  return gap;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

describe("Pearl Oasis floodlights", () => {
  it("stands every mast clear of the road", () => {
    expect(poles.length).toBeGreaterThan(150);
    for (const pole of poles)
      expect(fromTrack(pole.base.x, pole.base.z)).toBeGreaterThan(12);
  });

  it("lights the whole lap evenly and leaves the desert beyond the walls dark", () => {
    const lamps = poles.map((pole) => ({
      ...pole,
      base: toWorld(pole.base),
      head: toWorld(pole.head),
      aim: toWorld(pole.aim),
    }));
    const road = points.map((p) => toWorld(new THREE.Vector3(p.x, p.y, p.z)));
    const map = floodMap(
      road,
      lamps,
      oasisMasts.brightest,
      oasisMasts.spill,
      oasisMasts.floor,
      {
        level: oasisMasts.wash ?? 0,
        near: oasisMasts.washNear ?? 0,
        far: oasisMasts.washFar ?? 1,
      },
    );
    const at = (x: number, z: number) => {
      const p = toWorld(new THREE.Vector3(x, 0, z));
      return sampleFlood(map, p.x, p.y);
    };
    const onRoad = points
      .filter((_, i) => i % 3 === 0)
      .map((p) => at(p.x, p.z));
    const desert: number[] = [];
    for (let x = -200; x < 900; x += 20)
      for (let z = -600; z < 850; z += 20) {
        const gap = fromTrack(x, z);
        if (gap > 90 && gap < 150) desert.push(at(x, z));
      }
    expect(median(onRoad)).toBeGreaterThan(0.95);
    expect(median(onRoad)).toBeLessThan(1.05);
    expect(Math.min(...onRoad)).toBeGreaterThan(0.75);
    expect(Math.max(...onRoad)).toBeLessThan(1.25);
    expect(median(desert)).toBeLessThan(0.02);
  });
});
