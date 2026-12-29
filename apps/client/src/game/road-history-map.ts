import * as THREE from "three/webgpu";
import { texture, uv, vec2 } from "three/tsl";
import {
  guardRows,
  layerRows,
  type RoadRoute,
  type RoadSheet,
  roadSheet,
  usableRows,
} from "./road-history.ts";
import type { RoadOrder } from "./road-history-worker.ts";
import { type RoadPlan, roadPlans } from "./road-plans.ts";
import { smearedSlopes } from "./nearby-blur.ts";
import type { LinePath, Station, TrainingTrack } from "./training-layout.ts";

type Value = THREE.Node<"float">;

export interface DrivenLine extends LinePath {
  profile?: { speed: number[] };
}

export interface RoadHistory {
  map: THREE.DataArrayTexture;
  plan: RoadPlan;
  step: number;
  reach: number;
  layers: number;
  mirrored: boolean;
}

function drawn(order: RoadOrder): Promise<RoadSheet> {
  const worker = new Worker(
    new URL("./road-history-worker.ts", import.meta.url),
    { type: "module" },
  );
  return new Promise<RoadSheet>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<RoadSheet>) => {
      resolve(event.data);
    };
    worker.onerror = () => {
      reject(new Error("the road surface could not be drawn"));
    };
    worker.postMessage(order);
  })
    .catch(() => roadSheet(order.route, order.look, order.size))
    .finally(() => {
      worker.terminate();
    });
}

function uploadOnce(sheet: RoadSheet, anisotropy: number) {
  const { data, columns, layers } = sheet;
  const map = new THREE.DataArrayTexture(data, columns, layerRows, layers);
  map.format = THREE.RGBAFormat;
  map.colorSpace = THREE.NoColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;
  map.onUpdate = () => {
    map.image = {
      data: new Uint8Array(0),
      width: columns,
      height: layerRows,
      depth: layers,
    };
  };
  return map;
}

export async function roadHistory(
  track: TrainingTrack & { id?: string },
  list: Station[],
  line: DrivenLine | null,
  anisotropy: number,
  mirrored = false,
): Promise<RoadHistory | null> {
  const plan = roadPlans[track.id ?? ""];
  if (!plan) return null;
  const widest = Math.max(...list.map((station) => station.half));
  const route: RoadRoute = {
    length: track.length,
    list: list.map(({ s, x, z, half, line: offset }) => ({
      s,
      x,
      z,
      half,
      line: offset,
    })),
    speed: line?.profile?.speed ?? null,
    grid: track.grid,
  };
  const sheet = await drawn({
    route,
    look: plan,
    size: {
      columns: plan.columns,
      step: plan.step,
      reach: plan.reach ?? widest + track.runoff,
    },
  });
  return {
    map: uploadOnce(sheet, anisotropy),
    plan,
    step: sheet.step,
    reach: sheet.reach,
    layers: sheet.layers,
    mirrored,
  };
}

export function roadPlace({ mirrored }: RoadHistory, tile: number) {
  const along = uv().y;
  return {
    lateral: uv().x.mul(tile),
    s: (mirrored ? along.oneMinus() : along).mul(tile),
  };
}

export function historyAt(
  { map, step, reach, layers }: RoadHistory,
  { lateral, s }: { lateral: Value; s: Value },
): THREE.Node<"vec4"> {
  const row = s.div(step).toVar();
  const layer = row
    .div(usableRows)
    .floor()
    .clamp(0, layers - 1)
    .toVar();
  const across = lateral.div(2 * reach).add(0.5);
  const spread = vec2(across, row.div(layerRows)).toVar();
  const at = vec2(
    across,
    row.sub(layer.mul(usableRows)).add(guardRows).div(layerRows),
  );
  const slopes = smearedSlopes(spread);
  return texture(map, at).depth(layer.toInt()).grad(slopes[0], slopes[1]);
}
