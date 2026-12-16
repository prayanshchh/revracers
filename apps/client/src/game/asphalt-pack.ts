import * as THREE from "three/webgpu";
import {
  dot,
  float,
  normalMap,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

export interface AsphaltMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture;
}

const slopeReach = 0.55;
const grainReach = 0.13;

class AsphaltPack {
  readonly target = new THREE.RenderTarget(4, 4, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });
  private readonly sources: THREE.Texture[];
  private readonly versions: number[] = [];

  constructor(
    private readonly maps: AsphaltMaps,
    private readonly keepSources: boolean,
  ) {
    const { map, normalMap: bumps, roughnessMap } = maps;
    this.target.texture.name = "asphalt";
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.target.texture.anisotropy = map.anisotropy;
    this.sources = [map, bumps, roughnessMap].filter((source) => !!source);
  }

  get stale(): boolean {
    return this.sources.some(
      (source, i) => source.version > 0 && source.version !== this.versions[i],
    );
  }

  get ready(): boolean {
    return this.sources.every((source) => source.version > 0);
  }

  get drawn(): boolean {
    return this.versions.length > 0;
  }

  draw(renderer: THREE.WebGPURenderer): void {
    const sizes = this.sources.map((source) => {
      const { width, height } = source.image as {
        width: number;
        height: number;
      };
      return [width, height] as const;
    });
    this.target.setSize(
      Math.max(...sizes.map(([width]) => width)),
      Math.max(...sizes.map(([, height]) => height)),
    );
    const material = new THREE.NodeMaterial();
    material.fragmentNode = packed(this.maps);
    const quad = new THREE.QuadMesh(material);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    quad.render(renderer);
    renderer.setRenderTarget(previous);
    material.dispose();
    this.sources.forEach((source, i) => {
      this.versions[i] = source.version;
    });
    if (this.keepSources) return;
    this.maps.normalMap?.dispose();
    this.maps.roughnessMap.dispose();
  }
}

const packs: AsphaltPack[] = [];
const known = new WeakMap<THREE.Texture, AsphaltPack>();

function packed(maps: AsphaltMaps): THREE.Node<"vec4"> {
  const texel = (map: THREE.Texture) => texture(map, uv()).level(float(0));
  const bump = maps.normalMap
    ? texel(maps.normalMap).rgb.mul(2).sub(1)
    : vec3(0, 0, 1);
  const slope = bump.xy.div(bump.z.max(1e-3));
  return vec4(
    slope.div(2 * slopeReach).add(0.5),
    dot(texel(maps.map).rgb, vec3(1 / 3)).div(grainReach),
    texel(maps.roughnessMap).g,
  );
}

export function packedAsphalt(
  maps: AsphaltMaps,
  keepSources: boolean,
): THREE.Texture {
  const pack = known.get(maps.map) ?? new AsphaltPack(maps, keepSources);
  if (!known.has(maps.map)) {
    known.set(maps.map, pack);
    packs.push(pack);
  }
  return pack.target.texture;
}

export function packAsphalt(renderer: THREE.WebGPURenderer): void {
  for (const pack of packs) if (pack.ready && pack.stale) pack.draw(renderer);
}

export function refreshAsphalt(renderer: THREE.WebGPURenderer): void {
  for (const pack of packs)
    if (pack.drawn && pack.ready && pack.stale) pack.draw(renderer);
}

export function grainOf(sample: THREE.Node<"vec4">): THREE.Node<"float"> {
  return sample.b.mul(grainReach);
}

export function bumpOf(
  sample: THREE.Node<"vec4">,
  strength: number,
): THREE.Node<"vec3"> {
  const slope = sample.rg.sub(0.5).mul(slopeReach).add(0.5);
  return normalMap(
    vec3(slope, 1),
    vec2(strength),
  ) as unknown as THREE.Node<"vec3">;
}
