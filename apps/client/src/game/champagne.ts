import * as THREE from "three/webgpu";
import {
  attribute,
  cross,
  exp,
  mix,
  normalize,
  positionGeometry,
  step,
  uniform,
  vec3,
} from "three/tsl";
import type { StageLight } from "./podium-light.ts";
import { seeded } from "./random.ts";

export interface Nozzle {
  from: THREE.Vector3;
  direction: THREE.Vector3;
}

export interface Deck {
  front: number;
  half: number;
  top: number;
  ground: number;
}

interface Look {
  count: number;
  rate: number;
  spread: number;
  force: [number, number];
  drag: number;
  size: [number, number];
  streak: number;
  shade: THREE.Vector3;
}

const gravity = 9.81;
const life = 1.6;
const speed = 8.6;
const pulse = { rate: 17, depth: 0.13 };

const looks: Look[] = [
  {
    count: 9000,
    rate: 1700,
    spread: 0.024,
    force: [0.88, 1.03],
    drag: 0.2,
    size: [0.0028, 0.0085],
    streak: 1.1,
    shade: new THREE.Vector3(1, 0.985, 0.93),
  },
  {
    count: 12000,
    rate: 2300,
    spread: 0.085,
    force: [0.55, 1.1],
    drag: 0.6,
    size: [0.0014, 0.0045],
    streak: 0.8,
    shade: new THREE.Vector3(1, 0.97, 0.86),
  },
];

class Jet {
  readonly mesh: THREE.Mesh;
  private readonly birth: THREE.InstancedBufferAttribute;
  private readonly launch: THREE.InstancedBufferAttribute;
  private readonly clock = uniform(0);
  private readonly random = seeded(41);
  private readonly heading = new THREE.Vector3();
  private next = 0;
  private owed = 0;

  constructor(
    light: StageLight,
    private readonly look: Look,
    deck: Deck,
  ) {
    const blob = new THREE.IcosahedronGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(blob.index);
    geometry.setAttribute("position", blob.getAttribute("position"));
    geometry.setAttribute("normal", blob.getAttribute("normal"));
    const record = () => {
      const made = new THREE.InstancedBufferAttribute(
        new Float32Array(look.count * 4),
        4,
      );
      made.setUsage(THREE.DynamicDrawUsage);
      return made;
    };
    this.birth = record();
    this.launch = record();
    geometry.setAttribute("birth", this.birth);
    geometry.setAttribute("launch", this.launch);
    geometry.instanceCount = look.count;
    this.mesh = new THREE.Mesh(geometry, this.paint(light, deck));
    this.mesh.frustumCulled = false;
    this.clear();
  }

  private paint(light: StageLight, deck: Deck): THREE.Material {
    const { drag, streak, size, shade } = this.look;
    const birth = attribute<"vec4">("birth", "vec4");
    const launch = attribute<"vec4">("launch", "vec4");
    const age = this.clock.sub(birth.w);
    const slowed = exp(age.mul(-drag));
    const travel = slowed.oneMinus().div(drag);
    const velocity = launch.xyz
      .mul(slowed)
      .sub(vec3(0, 0, travel.mul(gravity)));
    const place = birth.xyz
      .add(launch.xyz.mul(travel))
      .sub(vec3(0, 0, age.sub(travel).mul(gravity / drag)));
    const onDeck = step(deck.front, place.y).mul(
      step(place.x.abs(), deck.half),
    );
    const floor = mix(deck.ground, deck.top, onDeck);
    const alive = step(0, age).mul(step(age, life)).mul(step(floor, place.z));
    const along = normalize(velocity);
    const side = normalize(cross(along, vec3(0.31, 0.17, 0.93)));
    const top = cross(side, along);
    const wide = mix(size[0], size[1], launch.w.pow(3)).mul(alive);
    const long = wide.mul(velocity.length().mul(streak).add(1));
    const { x, y, z } = positionGeometry;
    const shine = z.mul(0.12).add(launch.w.mul(0.14)).add(0.82);
    const material = light.screen(
      vec3(shade.x, shade.y, shade.z).mul(shine),
      1.02,
    );
    material.positionNode = place
      .add(side.mul(x.mul(wide)))
      .add(top.mul(y.mul(wide)))
      .add(along.mul(z.mul(long)));
    return material;
  }

  clear(): void {
    this.birth.array.fill(-life * 10);
    this.birth.needsUpdate = true;
  }

  private emit(nozzle: Nozzle, at: number, surge: number): void {
    const { spread, force, count } = this.look;
    const { random, heading } = this;
    const loose = () => (random() + random() - 1) * spread;
    heading
      .copy(nozzle.direction)
      .add(new THREE.Vector3(loose(), loose(), loose()))
      .normalize()
      .multiplyScalar(speed * surge * mixed(force, random()));
    const { x, y, z } = nozzle.from;
    this.birth.setXYZW(this.next, x, y, z, at);
    this.launch.setXYZW(this.next, heading.x, heading.y, heading.z, random());
    this.next = (this.next + 1) % count;
  }

  update(dt: number, nozzles: Nozzle[]): void {
    const from = this.clock.value;
    this.clock.value = from + dt;
    if (nozzles.length === 0) return;
    const surge =
      1 - pulse.depth + pulse.depth * Math.sin(this.clock.value * pulse.rate);
    this.owed += dt * this.look.rate * surge;
    const count = Math.floor(this.owed);
    this.owed -= count;
    for (let i = 0; i < count; i++)
      for (const nozzle of nozzles)
        this.emit(nozzle, from + (dt * (i + 1)) / count, surge);
    this.birth.needsUpdate = true;
    this.launch.needsUpdate = true;
  }
}

const mixed = ([low, high]: [number, number], share: number) =>
  low + (high - low) * share;

export class Champagne {
  readonly root = new THREE.Group();
  private readonly jets: Jet[];

  constructor(light: StageLight, deck: Deck) {
    this.jets = looks.map((look) => new Jet(light, look, deck));
    this.root.add(...this.jets.map((jet) => jet.mesh));
  }

  clear(): void {
    for (const jet of this.jets) jet.clear();
  }

  update(dt: number, nozzles: Nozzle[]): void {
    for (const jet of this.jets) jet.update(dt, nozzles);
  }
}
