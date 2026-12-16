import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  renderGroup,
  texture,
  uniform,
  vec2,
} from "three/tsl";
import showUrl from "../../../../content/tracks/neon-boulevard/textures/night-show.mp4?url";

export function nightShow() {
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.src = showUrl;
  const map = new THREE.VideoTexture(video);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  const live = uniform(0).setGroup(renderGroup);
  const resume = () => {
    if (document.hidden) video.pause();
    else
      void video.play().catch(() => {
        live.value = 0;
      });
  };
  video.onplaying = () => {
    live.value = 1;
  };
  video.onerror = () => {
    live.value = 0;
  };
  document.addEventListener("visibilitychange", resume);
  map.addEventListener("dispose", () => {
    document.removeEventListener("visibilitychange", resume);
    video.pause();
    video.removeAttribute("src");
    video.load();
  });
  resume();
  return { map, live };
}

export type NightShow = ReturnType<typeof nightShow>;

export function commercial(
  show: NightShow,
  panel: THREE.Node<"vec2">,
  seed: THREE.Node<"float">,
) {
  const slot = floor(fract(seed.mul(41.3)).mul(8));
  const tile = vec2(slot.mod(2), floor(slot.div(2)));
  const dimensions = vec2(420, 270);
  const local = vec2(panel.x, float(1).sub(panel.y));
  const pixel = tile
    .mul(dimensions)
    .add(vec2(1082, 2))
    .add(local.mul(dimensions.sub(4)));
  return texture(show.map, pixel.div(vec2(1920, 1080))).rgb;
}

export function exosphere(
  show: NightShow,
  longitude: THREE.Node<"float">,
  altitude: THREE.Node<"float">,
) {
  const across = fract(longitude.mul(1.5).add(0.5));
  const down = float(0.43).sub(altitude.mul(0.66)).clamp();
  const pixel = vec2(across, down).mul(1076).add(2);
  return texture(show.map, pixel.div(vec2(1920, 1080))).rgb;
}
