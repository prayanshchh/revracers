import { hungBanner, hungPart, loosePart, printedPart } from "./hung-print.ts";
import { structureSources } from "./finish-structure.ts";
import { plantVerges } from "./verge-grass.ts";
import * as THREE from "three/webgpu";
import dressing from "../../../../content/tracks/hill-country/dressing.json";
import structures from "../../../../content/tracks/hill-country/structures.json";
import screensUrl from "../../../../content/tracks/neon-boulevard/textures/screens.webp?url";
import wrapsUrl from "../../../../content/tracks/neon-boulevard/textures/wraps.webp?url";
import { crowdData, type CrowdSource } from "./crowd.ts";
import { roles } from "./crowd-acts.ts";
import { placedCrowd } from "./crowd-rows.ts";
import {
  benchAhead,
  emptyStand,
  type Ground,
  type StandLine,
  lineStandParts,
  lineStandSeats,
  standParts,
  lineStandPlans,
  type StandPlan,
  standPlans,
  standSeats,
} from "./grandstand.ts";
import {
  bankSpots,
  type Blocked,
  footprints,
  standDecks,
  standLine,
  standPieces,
  trackAim,
} from "./venue-crowd.ts";
import {
  amphitheatreSeats,
  awnings,
  buildingOutlines,
  stages,
  standFiles,
  standMeshes,
} from "./venue-stands.ts";
import { suiteSupports } from "./main-stand-frames.ts";
import {
  bakedCage,
  bakedSoil,
  fenceRuns,
  settledBlocks,
} from "./baked-cage.ts";
import { drifts } from "./barrier-drift.ts";
import type { WallSpot } from "./barrier-kit.ts";
import { galvanisedSteel } from "./fence-steel.ts";
import { roofPlant } from "./hill-roof.ts";
import { releaseOnceUploaded } from "./preload.ts";
import { geometryOf, meshOf } from "./training-ground.ts";
import { type Part, place, type Station } from "./training-layout.ts";
import { boardsFile, realBoards, standBoard } from "./trackside-boards.ts";
import { structureParts } from "./venue-gantry.ts";
import { armcoParts, billboardParts, hoardingParts } from "./venue-barriers.ts";
import { float } from "three/tsl";
import { type Sign, signMesh } from "./street-screens.ts";
import { boardNameAt } from "./trackside-plan.ts";
import {
  type Height,
  heightField,
  inSector,
  inZone,
  locate,
  markerParts,
  rebranded,
  rewrapped,
  strippedBaked,
  venueProps,
  without,
} from "./trackside-props.ts";

type Dress = (source: THREE.MeshStandardMaterial) => THREE.Material;
type Solid = THREE.Mesh;

export interface Frames {
  list: Station[];
  length: number;
}

interface People {
  plans: StandPlan[];
  seated: number[];
  standing: number[];
  fans: number[];
  blocked: Blocked;
}

export const venueFiles = [wrapsUrl, screensUrl, boardsFile, ...standFiles];

const boardMeshes = /^wall_(boards|tecpro)$/;
const bannerMeshes = /^(paddock_banner|pit_strip)$/;
const lampMeshes = /^start_lamps$/;
const distanceShape = { wide: 1.8, tall: 0.9, out: 4.2 };
const lampLift = 0.9;
const blockMesh = "wall_tecpro";
const blockTile = 3;
const boardTile = 8;
const fenceMeshes = /^(debris_fence|fence_steel)$/;
const sheetMesh = /^debris_fence$/;
const blockWall = /^wall_concrete$/;
const wallClimate = -0.35;
const railedDrop = 1.25;
const steelMesh = /^fence_steel$/;
const roofMesh = /^paddock_canopy$/;
const wallMeshes = /^wall_(boards|tecpro|concrete)$/;
const screenGlow = 0.35;
const screenTurn = 0.45;
const groundMeshes = /^(terrain|verges)$/;
const fallbackBoard = "revracers";
const wheelMeshes = /^prop_(hut|marquee)$/;
const crowdStride = 8;
const bakedSeats = 64;

function sources(
  map: THREE.Texture,
  real: THREE.Texture,
): Record<string, THREE.MeshStandardMaterial> {
  const plain = (
    name: string,
    tone: number,
    roughness: number,
    metalness = 0,
  ) =>
    new THREE.MeshStandardMaterial({
      name,
      color: new THREE.Color(tone, tone * 1.01, tone * 1.04),
      roughness,
      metalness,
    });
  return {
    ...structureSources(),
    boards: new THREE.MeshStandardMaterial({
      name: "track wall boards",
      map,
      roughness: 0.6,
    }),
    real: new THREE.MeshStandardMaterial({
      name: "track real boards",
      map: real,
      roughness: 0.62,
    }),
    aged: new THREE.MeshStandardMaterial({
      name: "track aged boards",
      map: real,
      roughness: 0.72,
    }),
    steel: plain("track gantry steel", 0.5, 0.45, 0.5),
    rail: plain("track guard rail", 0.29, 0.5, 0.32),
    post: plain("track rail fence steel", 0.27, 0.55, 0.2),
    deck: plain("track venue concrete", 0.55, 0.9),
    seats: plain("track stand deck", 0.3, 0.85),
    aisle: plain("track stand aisle", 0.58, 0.8),
    skirt: plain("track stand skirt", 0.05, 0.92),
    frame: plain("track stand frame", 0.42, 0.5, 0.4),
    roof: plain("track stand canopy", 0.8, 0.5, 0.2),
    soil: plain("track barrier soil", 0.4, 0.95),
    crane: new THREE.MeshStandardMaterial({
      name: "track prop crane",
      color: new THREE.Color(0.78, 0.55, 0.05),
      roughness: 0.45,
      metalness: 0.3,
    }),
    dark: plain("track prop dark", 0.03, 0.6),
    plant: plain("track venue plant", 1, 0.55),
  };
}

function cast(part: Part, material: THREE.Material): THREE.Mesh {
  const mesh = meshOf(part, material);
  mesh.castShadow = true;
  return mesh;
}

function moved(
  geometry: THREE.BufferGeometry,
  from: number[],
  to: number[],
  shape: { reach: number; scale: number; turn: number },
): void {
  const position = geometry.getAttribute("position");
  const [fx = 0, fy = 0, fz = 0] = from;
  const [tx = 0, ty = 0, tz = 0] = to;
  const cos = Math.cos(shape.turn) * shape.scale;
  const sin = Math.sin(shape.turn) * shape.scale;
  for (let i = 0; i < position.count; i++) {
    const dx = position.getX(i) - fx;
    const dz = position.getZ(i) - fz;
    if (Math.hypot(dx, dz) > shape.reach) continue;
    position.setXYZ(
      i,
      tx + dx * cos - dz * sin,
      ty + (position.getY(i) - fy) * shape.scale,
      tz + dx * sin + dz * cos,
    );
  }
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}

function meshesOf(scene: THREE.Object3D, names: RegExp): Solid[] {
  const found: Solid[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh && names.test(object.name))
      found.push(object as Solid);
  });
  return found;
}

function grounded(point: number[], ground: Height, fallback: number): number[] {
  const [x = 0, , z = 0] = point;
  return [x, ground(x, z) ?? fallback, z];
}

function movedWheel(
  scene: THREE.Object3D,
  frames: Frames,
  ground: Height,
): void {
  const { from, to, reach, scale, turn } = dressing.wheel;
  const [s = 0, lateral = 0] = from;
  const [tx = 0, tz = 0] = to;
  const station = frames.list.find((item) => item.s >= s);
  if (!station) return;
  const start = grounded(place(station, lateral, 0), ground, station.y);
  const end = grounded([tx, 0, tz], ground, station.y);
  for (const mesh of meshesOf(scene, wheelMeshes))
    moved(mesh.geometry, start, end, { reach, scale, turn });
}

function texture(url: string, anisotropy: number): THREE.Texture {
  const map = releaseOnceUploaded(new THREE.TextureLoader().load(url));
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisotropy;
  return map;
}

function turnOf(screen: object): number {
  return "turn" in screen && typeof screen.turn === "number"
    ? screen.turn
    : screenTurn;
}

function screenSigns(frames: Frames, ground: Height): Sign[] {
  return dressing.screens.map((screen) => {
    const station = locateAt(frames, screen.at) ?? frames.list[0];
    if (!station) throw new Error("track has no stations");
    const [x = 0, , z = 0] = place(station, screen.side * screen.lateral, 0);
    const inward = [-screen.side * station.lx, -screen.side * station.lz];
    const back = [station.lz, -station.lx];
    const turn = turnOf(screen);
    const nx = (inward[0] ?? 0) + (back[0] ?? 0) * turn;
    const nz = (inward[1] ?? 0) + (back[1] ?? 0) * turn;
    return {
      x,
      y: ground(x, z) ?? station.y,
      z,
      facing: Math.atan2(-nz, nx),
      width: screen.wide,
      height: screen.tall,
      lift: screen.lift,
      seed: screen.seed,
    };
  });
}

function locateAt(frames: Frames, s: number): Station | undefined {
  return frames.list.find((item) => item.s >= s);
}

function boardFor(frames: Frames, x: number, z: number): string {
  const found = locate(frames.list, x, z);
  return found
    ? standBoard(boardNameAt(dressing.boards, found.station.s, found.lateral))
    : fallbackBoard;
}

function standLines(frames: Frames): StandLine[] {
  const cleared = (x: number, z: number) =>
    inZone(dressing.clear, frames.list, frames.length, x, z);
  const board = (x: number, z: number) => boardFor(frames, x, z);
  return structures.stands.flatMap(
    (stand) => standLine(stand, cleared, board) ?? [],
  );
}

type Cast = (part: Part, source: string) => THREE.Mesh;

function props(
  frames: Frames,
  height: Height,
  mesh: Cast,
): { meshes: THREE.Mesh[]; parts: Part[]; marshals: number[] } {
  const { parts, marshals } = venueProps(
    frames.list,
    frames.length,
    dressing,
    height,
  );
  return {
    meshes: parts.map(({ part, look }) => mesh(part, look)),
    parts: parts.map(({ part }) => part),
    marshals,
  };
}

function renewedCage(
  scene: THREE.Object3D,
  dropAt: (x: number, z: number) => number,
): WallSpot[][] {
  const [sheet] = meshesOf(scene, sheetMesh);
  const [steel] = meshesOf(scene, steelMesh);
  if (!sheet || !steel) return [];
  const runs = fenceRuns(sheet.geometry, dropAt);
  const cage = bakedCage(runs);
  for (const [mesh, part] of [
    [sheet, cage.mesh],
    [steel, cage.steel],
  ] as const) {
    mesh.geometry.dispose();
    mesh.geometry = geometryOf(part);
  }
  return runs;
}

function furnishRoof(
  scene: THREE.Object3D,
  { list, length }: Frames,
  material: THREE.Material,
): void {
  const geometry = roofPlant(meshesOf(scene, roofMesh)[0], list, length);
  if (!geometry) return;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "roof_plant";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

export function dressVenue(
  scene: THREE.Object3D,
  frames: Frames,
  look: { dress: Dress; anisotropy: number },
): void {
  const { list, length } = frames;
  const made = sources(
    texture(wrapsUrl, look.anisotropy),
    texture(boardsFile, look.anisotropy),
  );
  const dressed = new Map<string, THREE.Material>();
  const material = (key: string) => {
    const known = dressed.get(key);
    if (known) return known;
    const fresh = look.dress(made[key] as THREE.MeshStandardMaterial);
    dressed.set(key, fresh);
    return fresh;
  };
  const mesh = (part: Part, source: string) => cast(part, material(source));
  const height = heightField(meshesOf(scene, groundMeshes));
  const ground: Ground = (station, lateral) => {
    const [x = 0, , z = 0] = place(station, lateral, 0);
    return height(x, z) ?? station.y;
  };
  plantVerges(scene);
  const lines = standLines(frames);
  for (const object of meshesOf(scene, boardMeshes)) {
    rebranded(
      object.geometry,
      list,
      dressing.boards,
      object.name === blockMesh ? blockTile / boardTile : 1,
      realBoards,
    );
    object.geometry = geometryOf(
      hungPart(printedPart(object.geometry), { list, sheet: 0.25 }),
    );
    object.material = material("real");
  }
  for (const object of meshesOf(scene, lampMeshes))
    object.geometry.translate(0, lampLift, 0);
  for (const object of meshesOf(scene, bannerMeshes)) {
    rewrapped(object.geometry);
    object.material = material("boards");
  }
  const open = (x: number, z: number) =>
    inSector(dressing.fenceless, list, length, x, z);
  for (const object of meshesOf(scene, fenceMeshes))
    without(object.geometry, open);
  for (const object of meshesOf(scene, steelMesh))
    for (const each of [object.material].flat()) galvanisedSteel(each);
  const railed = (x: number, z: number) =>
    inSector(dressing.armco, list, length, x, z);
  const barriers = renewedCage(scene, (x, z) =>
    railed(x, z) ? railedDrop : 0,
  );
  for (const object of meshesOf(scene, blockWall))
    settledBlocks(object.geometry, wallClimate);
  const soil = mesh(bakedSoil(barriers, drifts.limestone, railed), "soil");
  soil.castShadow = false;
  for (const object of meshesOf(scene, wallMeshes))
    without(object.geometry, railed);
  const armco = armcoParts(list, length, dressing.armco, height);
  const signs = billboardParts(
    list,
    length,
    dressing.billboards,
    height,
    realBoards,
  );
  const hoardings = hoardingParts(
    list,
    length,
    dressing.hoardings,
    height,
    realBoards,
  );
  const markers = markerParts(
    list,
    length,
    dressing.markers,
    height,
    realBoards.row("distance"),
    realBoards,
    distanceShape,
  );
  movedWheel(scene, frames, height);
  strippedBaked(scene, height);
  const built = structureParts(list, length, dressing.gantries, height);
  const placed = props(frames, height, mesh);
  const stands = emptyStand();
  standParts(list, length, dressing.stands, stands, ground);
  lineStandParts(lines, stands, ground);
  suiteSupports(
    stands,
    list,
    length,
    ground,
    dressing.stands.find((spec) => (spec.lift ?? 0) > 5),
  );
  const pieces = standPieces(stands).flatMap((piece) =>
    piece.part.name === "stand banner"
      ? hungBanner(piece.part).map((part, k) => ({
          part,
          look: k ? "deck" : piece.look,
        }))
      : [piece],
  );
  const screens = signMesh(
    screenSigns(frames, height),
    texture(screensUrl, look.anisotropy),
    float(screenGlow),
  );
  screens.name = "venue_screens";
  scene.add(
    mesh(built.steel.part("banner steel", "track gantry steel"), "steel"),
    mesh(built.faces.part("banner faces", "track aged boards"), "aged"),
    mesh(
      built.concrete.part("banner concrete", "track venue concrete"),
      "deck",
    ),
    mesh(built.dark.part("banner dark", "track prop dark"), "dark"),
    mesh(
      loosePart(markers.faces.part("marker boards", "track real boards")),
      "real",
    ),
    mesh(armco.rails.part("armco rails", "track guard rail"), "rail"),
    mesh(armco.posts.part("armco posts", "track rail fence steel"), "post"),
    mesh(
      hungPart(hoardings.faces.part("hoarding faces", "track real boards"), {
        list,
        sheet: 0.25,
      }),
      "real",
    ),
    mesh(hoardings.frame.part("hoarding frame", "track prop dark"), "dark"),
    mesh(
      loosePart(signs.faces.part("billboard faces", "track real boards")),
      "real",
    ),
    mesh(signs.frame.part("billboard frame", "track prop dark"), "dark"),
    mesh(markers.posts.part("marker posts", "track stand frame"), "frame"),
    ...placed.meshes,
    soil,
    screens,
    ...standMeshes(pieces, mesh, look),
  );
  furnishRoof(scene, frames, material("plant"));
  const blocked = footprints(
    [...pieces.map(({ part }) => part), ...placed.parts],
    height,
    buildingOutlines,
    standDecks(pieces),
  );
  const people: People = {
    plans: [
      ...standPlans(list, length, dressing.stands, ground),
      ...lineStandPlans(lines),
    ],
    seated: [
      ...standSeats(list, length, dressing.stands, ground),
      ...lineStandSeats(lines),
    ],
    standing: placed.marshals,
    fans: bankSpots(list, length, dressing.banks, height, blocked),
    blocked,
  };
  scene.userData["people"] = people;
  scene.userData["frames"] = frames;
}

function keptCrowd(known: Float32Array, frames: Frames): number[] {
  const kept: number[] = [];
  for (let i = 0; i < known.length; i += crowdStride) {
    const row = known.subarray(i, i + crowdStride);
    const x = Number(row[0]);
    const z = -Number(row[1]);
    if (Number(row[4]) < bakedSeats) continue;
    if (inZone(dressing.clear, frames.list, frames.length, x, z)) continue;
    kept.push(...row.subarray(0, 3), roles.guest, 0, 0, 0, 0);
  }
  return kept;
}

export async function venuePeople(
  road: Promise<THREE.Object3D>,
  framesLoad: Promise<Frames>,
): Promise<CrowdSource> {
  const [scene, buffer, frames] = await Promise.all([
    road,
    fetch(crowdData).then((response) => response.arrayBuffer()),
    framesLoad,
  ]);
  const people = scene.userData["people"] as People;
  const kept = keptCrowd(new Float32Array(buffer), frames);
  const added = placedCrowd({
    stewards: people.standing,
    seats: [...people.seated, ...amphitheatreSeats],
    banks: people.fans,
  });
  const rows = new Float32Array(kept.length + added.length);
  rows.set(kept);
  rows.set(added, kept.length);
  return {
    rows,
    ...frames,
    aim: trackAim(frames.list, stages),
    blocked: people.blocked,
    awnings,
    plans: people.plans,
    seatAhead: benchAhead,
  };
}

export async function clearedTrees(
  url: string,
  framesLoad: Promise<Frames>,
  stride: number,
): Promise<Float32Array> {
  const [frames, buffer] = await Promise.all([
    framesLoad,
    fetch(url).then((response) => response.arrayBuffer()),
  ]);
  const known = new Float32Array(buffer);
  const plots = dressing.clear.filter((zone) => zone.trees);
  const kept: number[] = [];
  for (let i = 0; i < known.length; i += stride) {
    const x = known[i] ?? 0;
    const z = -(known[i + 1] ?? 0);
    if (inZone(plots, frames.list, frames.length, x, z)) continue;
    for (let k = 0; k < stride; k++) kept.push(known[i + k] ?? 0);
  }
  return new Float32Array(kept);
}
