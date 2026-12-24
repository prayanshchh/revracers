import * as THREE from "three/webgpu";
import {
  float,
  vec2,
  fract,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  step,
  texture,
  time,
  uv,
  vec3,
} from "three/tsl";
import { pitWallPlatform, pitWallStand } from "./hill-pit-stand.ts";
import { PitFeed } from "./pit-feed.ts";
import { pitAtlas } from "./pit-art.ts";
import { PitLayout, type PitTrack, teamBoxes } from "./pit-layout.ts";
import { boxPaint, pitApproach, runoffArt } from "./pit-marks.ts";
import { signals, workshop } from "./pit-workshop.ts";
import { surface } from "./road.ts";
import { cityGlow } from "./street-city.ts";
import { pitKitMaterial } from "./street-materials.ts";
import { meshOf } from "./training-ground.ts";
import { stations } from "./training-layout.ts";

function monitors(map: THREE.Texture, feed: PitFeed) {
  const made = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const video = texture(
    feed.map,
    vec2(uv(1).x, uv().y.mul(8).sub(1)).clamp(),
  ).rgb;
  const onboard = step(0.125, uv().y)
    .mul(step(uv().y, 0.25))
    .mul(step(uv().x, 0.25));
  const image = mix(texture(map, uv()).rgb, video, onboard);
  const screen = step(uv().y, 0.25).sub(onboard);
  const sweep = fract(time.mul(0.43).add(uv(1).y));
  const delta = uv(1).x.sub(sweep);
  const cursor = delta.abs().smoothstep(0.006, 0.012).oneMinus().mul(0.55);
  const trace = smoothstep(-0.21, 0, delta).mul(step(delta, 0)).mul(0.22);
  made.colorNode = image
    .mul(mix(float(1.3), float(2.1), screen))
    .add(vec3(0.12, 1, 0.83).mul(cursor.add(trace)).mul(screen));
  const station = uv(1).y;
  const active = step(1, station).mul(step(station.sub(feed.box).abs(), 5));
  const stop = vec3(1, 0.015, 0.008).mul(step(feed.signal, -0.5));
  const go = vec3(0.015, 1, 0.09).mul(step(0.5, feed.signal));
  const bulbs = stop.add(go).mul(active.mul(5)).add(0.055);
  made.colorNode = mix(made.colorNode, image.mul(bulbs), step(1, station));
  return made;
}

function groundPaint(map: THREE.Texture, anisotropy: number) {
  const source = new THREE.MeshStandardMaterial({
    name: "track pit strip",
    map,
    roughness: 0.74,
  });
  const made = surface(source, anisotropy);
  const chalk = mx_noise_float(positionWorld.xy.mul(21)).mul(0.18).add(0.88);
  const wear = mx_noise_float(positionWorld.xy.mul(1.9)).mul(0.09).add(0.95);
  made.colorNode =
    made.colorNode?.mul(chalk).mul(wear) ?? texture(map, uv()).rgb;
  made.alphaTest = 0.48;
  return made;
}

export function furnishPits(
  ground: THREE.Object3D,
  track: PitTrack,
  anisotropy: number,
) {
  if (track.id !== "neon-boulevard" && track.id !== "hill-country") return null;
  const g = new PitLayout(stations(track, null), track);
  for (const unit of teamBoxes(track)) {
    workshop(g, unit);
    boxPaint(g, unit);
    if (!g.vegas) pitWallStand(g, unit);
  }
  if (!g.vegas) pitWallPlatform(g);
  signals(g);
  pitApproach(g);
  if (g.vegas) runoffArt(g);
  const atlas = pitAtlas(anisotropy);
  const feed = new PitFeed();
  const kit = pitKitMaterial();
  const light = vec3(uv(1).x, uv(1).y, uv(2).x);
  kit.emissiveNode = light.mul(uv(2).y).mul(cityGlow.mul(0.93).add(0.07));
  const equipment = meshOf(g.steel.part("workshop equipment", "pit kit"), kit);
  equipment.castShadow = !g.vegas;
  ground.add(
    equipment,
    meshOf(g.signs.part("pit displays", "pit graphics"), monitors(atlas, feed)),
    meshOf(
      g.paint.part("circuit paint", "pit strip"),
      groundPaint(atlas, anisotropy),
    ),
  );
  ground.userData["lap"] = track.length;
  ground.userData["crew"] = g.crew;
  return feed;
}
