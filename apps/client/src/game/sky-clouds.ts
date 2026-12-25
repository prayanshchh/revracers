import * as THREE from "three/webgpu";
import {
  dFdx,
  dFdy,
  exp,
  exp2,
  float,
  Fn,
  If,
  log2,
  max,
  mix,
  pow,
  renderGroup,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { rememberFields, type Restore } from "./session-state.ts";
import { CloudLife, type CloudPace, type Living } from "./cloud-life.ts";
import { cloudShadowPlace, placeCloudShadows } from "./scenery-look.ts";

const cloudFiles = import.meta.glob<string>(
  "../../../../content/scenery/sky/*.webp",
  { query: "?url", import: "default", eager: true },
);

type Rgb = readonly [number, number, number];
type CloudKind = "scattered" | "cumulus" | "rows";

interface CloudHabit extends CloudPace {
  shares: Rgb;
  comings: number;
  fraying: number;
  body: number;
  bodyAt: number;
  gap: number;
  shadow: number;
}

interface CloudLook {
  kind: CloudKind;
  middle: readonly [number, number];
  begin: number;
  mirrored: boolean;
  depth: number;
  veil: number;
  veilTurn: number;
  sight: number;
  dust: number;
  dustTurn: number;
  storm: number;
  below: Rgb;
  beside: Rgb;
  city: number;
  fall: number;
  fury: number;
  air: number;
  town: number;
  sunset: number;
  lowDepth: number;
}

const plain: CloudLook = {
  kind: "scattered",
  middle: [592, 834],
  begin: 540,
  mirrored: false,
  depth: 0.84,
  veil: 0.12,
  veilTurn: 0.31,
  sight: 60,
  dust: 0.18,
  dustTurn: 0.9,
  storm: 2.4,
  below: [0.03, 0.028, 0.026],
  beside: [0.026, 0.027, 0.03],
  city: 2.2,
  fall: 0.4,
  fury: 1,
  air: 0,
  town: 0.15,
  sunset: 1,
  lowDepth: 0.84,
};

const looks: Partial<Record<string, CloudLook>> = {
  "hill-country": plain,
  monza: {
    ...plain,
    middle: [1178, 590],
    begin: 12660,
    kind: "cumulus",
    veil: 0.22,
    veilTurn: 0.62,
    sight: 34,
    dust: 0.25,
    dustTurn: 2.1,
    storm: 0.7,
    fury: 0.55,
  },
  "pearl-oasis": {
    ...plain,
    middle: [641, 478],
    begin: 6200,
    kind: "rows",
    depth: 0.5,
    veil: 0.1,
    veilTurn: 0.14,
    sight: 30,
    dust: 0.3,
    dustTurn: 3.6,
    storm: 4.1,
    below: [0.2, 0.165, 0.2],
    beside: [0.17, 0.15, 0.21],
    city: 4.4,
    fury: 0.8,
    sunset: 0,
    lowDepth: 0.94,
  },
  "dune-bay": {
    ...plain,
    middle: [744, 548],
    begin: 6480,
    kind: "rows",
    depth: 0.5,
    mirrored: true,
    veil: 0.07,
    veilTurn: 0.47,
    sight: 30,
    dust: 0.32,
    dustTurn: 1.4,
    storm: 5.2,
    below: [0.28, 0.25, 0.22],
    beside: [0.22, 0.215, 0.22],
    city: 1.1,
    fury: 0.8,
    air: 0.75,
    sunset: 0,
    lowDepth: 0.5,
  },
  "neon-boulevard": {
    ...plain,
    middle: [963, 867],
    begin: 6480,
    kind: "rows",
    depth: 0.5,
    veil: 0.08,
    veilTurn: 0.75,
    sight: 40,
    dust: 0.2,
    dustTurn: 5.0,
    storm: 3.2,
    below: [0.36, 0.2, 0.1],
    beside: [0.24, 0.12, 0.27],
    city: 0.4,
    fall: 0.2,
    fury: 0.8,
    air: 0.035,
    town: 0.6,
    sunset: 0.3,
    lowDepth: 0.5,
  },
};

const domeRows = 0.7;
const puffColumns = 6144;
const layerColumns = 4096;
const brightest = 1.15;
const deckSpread = 0.623;
const deckBillow = 0.7;
const deckStir = 0.17;
const deckRate = 2;
const puffy: CloudHabit = {
  drift: 1.4e-4,
  second: 1.05e-4,
  veil: 3e-5,
  lean: 0.05,
  shares: [0.22, 0.45, 0.6],
  comings: 0.65,
  fraying: 0.35,
  body: 0.6,
  bodyAt: 0.4,
  gap: 0.3,
  shadow: 0.6,
};
const habits: Record<CloudKind, CloudHabit> = {
  scattered: puffy,
  cumulus: {
    ...puffy,
    drift: 1.25e-4,
    second: 0.95e-4,
    shares: [0.22, 0.44, 0.6],
  },
  rows: {
    ...puffy,
    drift: 1e-4,
    second: 0.8e-4,
    lean: 0.03,
    shares: [0.2, 0.36, 0.58],
    comings: 0.6,
    fraying: 0.3,
    body: 0.55,
    bodyAt: 0.3,
    gap: 0.25,
    shadow: 0.42,
  },
};
const cloudRise = 3500;
const wideBend = 0.12;
const fineBend = 0.03;
const leastBend = 0.05;
const mostBend = 0.6;
const bodyLevel = 5;
const billow = 0.12;
const thinLight = 0.9;
const thinShare = 0.55;
const shadowLevel = 3;
const shadowStep = 0.25;
const solidDeck = 0.9995;
const nightShade = 0.68;
const fewFrom = 0.05;
const fewTo = 0.35;
const fewUntil = 0.31;
const scarceFrom = 0.44;
const manyFrom = 0.46;
const manyTo = 0.62;
const secondTurn = 0.37;
const cloudHeight = 1.6;
const relief = 1.5;
const glowPower = 10;
const glowLift = 0.45;
const lowSunShade = -0.4;
const shadeTint = [0.84, 0.92, 1.06] as const;
const deckContrast = 0.75;
const wispHeight = 0.22;
const wispShare = 0.45;
const stormBright = 1.45;
const stormDark = 0.52;
const stormTint = [0.93, 0.98, 1.1] as const;
const rainHaze = 0.92;
const rainHazeHeight = 0.03;
const stormGap = 0.25;
const shelfRise = 2.2;
const shelfTorn = 0.7;
const shelfFrom = -0.05;
const shelfTo = 0.65;
const curtainHeight = 0.13;
const curtainLevel = 0.62;
const curtainSwing = 0.9;
const shelfSway = 0.45;
const nightContrast = 1.3;
const domeLevel = 0.16;
const airHeight = 0.6;
const lowSunFrom = 0.42;
const lowSunTo = 0.2;
const lowSight = 0.6;
const lowTint = [1.02, 1, 0.88] as const;
const lowEdge = 0.4;
const sunsetTint = [1.75, 1.34, 0.86] as const;
const sunsetPower = 5;
const sunsetOnClouds = 0.6;
const sunsetHeight = 0.4;

function fileOf(name: string): string {
  const entry = Object.entries(cloudFiles).find(([key]) =>
    key.endsWith(`/${name}-sky.webp`),
  );
  if (!entry) throw new Error(`missing cloud picture ${name}`);
  return entry[1];
}

function lookOf(circuit: string): CloudLook {
  return looks[circuit] ?? plain;
}

export function cloudFilesFor(circuit: string): [string, string] {
  return [fileOf(lookOf(circuit).kind), fileOf("layers")];
}

export interface CloudLight {
  lit: Rgb;
}

interface CloudState {
  time: THREE.Node<"float">;
  broken: THREE.Node<"float">;
  overcast: THREE.Node<"float">;
  rain: THREE.Node<"float">;
}

interface Seat extends Living {
  turn: THREE.Node<"float">;
  row: THREE.Node<"float">;
  near: THREE.Node<"float">;
}

interface Puff {
  cover: THREE.Node<"float">;
  shade: THREE.Node<"float">;
}

interface Stage {
  comes: THREE.Node<"float">;
  frays: THREE.Node<"float">;
  swells: THREE.Node<"float">;
}

export interface Aim extends Seat {
  level: THREE.Node<"float">;
  up: THREE.Node<"float">;
  flat: THREE.Node<"vec2">;
  toSun: THREE.Node<"float">;
}

export class SkyClouds {
  private readonly look: CloudLook;
  private readonly sunTurn = uniform(0).setGroup(renderGroup);
  private readonly sunFlat = uniform(new THREE.Vector2(1, 0)).setGroup(
    renderGroup,
  );
  private readonly sunAt = uniform(new THREE.Vector3(1, 0, 0)).setGroup(
    renderGroup,
  );
  private readonly low = uniform(0).setGroup(renderGroup);
  private readonly eye = uniform(new THREE.Vector2()).setGroup(renderGroup);
  private readonly share = uniform(0).setGroup(renderGroup);
  private readonly habit: CloudHabit;
  private readonly life: CloudLife;
  private faced = false;
  private cast = "";

  constructor(
    circuit: string,
    private readonly puffs: THREE.Texture,
    private readonly layers: THREE.Texture,
    private readonly state: CloudState,
  ) {
    this.look = lookOf(circuit);
    this.habit = habits[this.look.kind];
    this.life = new CloudLife(this.habit);
    placeCloudShadows(...this.look.middle);
  }

  face(sun: THREE.Vector3, eyeX: number, eyeY: number): void {
    const [x, y] = this.look.middle;
    this.eye.value.set(eyeX - x, eyeY - y).divideScalar(cloudRise);
    this.sunAt.value.copy(sun);
    if (this.faced) return;
    this.faced = true;
    const azimuth = Math.atan2(sun.y, sun.x);
    this.sunTurn.value = azimuth / (2 * Math.PI);
    this.sunFlat.value.set(Math.cos(azimuth), Math.sin(azimuth));
    this.low.value =
      1 - THREE.MathUtils.smoothstep(sun.z, lowSunTo, lowSunFrom);
  }

  remember(): Restore {
    const { faced, cast } = this;
    return rememberFields(this, { faced, cast });
  }

  show(time: number, broken: number): boolean {
    const { smoothstep: step, lerp } = THREE.MathUtils;
    const [few, scarce, many] = this.habit.shares;
    this.share.value = lerp(
      lerp(few, scarce, step(broken, fewUntil, scarceFrom)),
      many,
      step(broken, manyFrom, manyTo),
    );
    this.life.show(time + this.look.begin);
    if (broken === 0 || !this.faced) return false;
    const next = `${String(Math.floor(time / shadowStep))} ${String(broken)}`;
    const due = next !== this.cast;
    this.cast = next;
    return due;
  }

  private seat(plane: THREE.Node<"vec2">): Seat {
    const { life, state } = this;
    const rise = plane.dot(plane).add(1).inverseSqrt().toVar();
    const place = plane.mul(rise.div(rise.add(1))).toVar();
    const wide = vec4(0).toVar();
    const fine = vec4(0).toVar();
    If(state.broken.add(state.overcast).greaterThan(0), () => {
      const living = life.read(place);
      wide.assign(living.wide);
      fine.assign(living.fine);
      const bend = wide.xy.mul(wideBend).add(fine.xy.mul(fineBend));
      const give = rise
        .add(leastBend)
        .min(mostBend)
        .mul(place.dot(place).add(1).mul(0.5));
      place.addAssign(life.carried(bend).mul(give));
    });
    const out = place.dot(place).toVar();
    const near = out.oneMinus().div(out.add(1)).clamp(1e-4, 1).toVar();
    return {
      wide,
      fine,
      near,
      turn: this.sunTurn.sub(place.y.atan(place.x).div(2 * Math.PI)).toVar(),
      row: pow(near, domeRows).oneMinus().toVar(),
    };
  }

  aim(direction: THREE.Node<"vec3">): Aim {
    const up = direction.z.max(0.0001).toVar();
    const pixel = max(dFdx(direction).length(), dFdy(direction).length());
    const wide = pixel.mul(puffColumns / (2 * Math.PI)).toVar();
    const seat = this.seat(direction.xy.div(up).add(this.eye));
    const across = seat.near.mul(seat.near).oneMinus().max(0.0064).sqrt();
    return {
      ...seat,
      level: log2(
        wide.mul(seat.near.div(up).clamp(0.5, 2)).div(across),
      ).toVar(),
      up,
      flat: direction.xy.normalize().toVar(),
      toSun: direction.dot(this.sunAt).max(0).toVar(),
    };
  }

  private along({ flat }: Aim, turn: number): THREE.Node<"float"> {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const { sunFlat } = this;
    const facing = flat.dot(sunFlat);
    const side = flat.x.mul(sunFlat.y).sub(flat.y.mul(sunFlat.x));
    return facing.mul(c).add(side.mul(s));
  }

  uneven(aim: Aim): THREE.Node<"float"> {
    const { dust, dustTurn } = this.look;
    const lobe = this.along(aim, dustTurn);
    const second = this.along(aim, dustTurn * 2.7);
    return float(1)
      .add(lobe.mul(dust))
      .add(
        second
          .mul(second)
          .sub(0.5)
          .mul(dust * 0.8),
      );
  }

  private layer(aim: Aim, turn: THREE.Node<"float">): THREE.Node<"vec2"> {
    const at = vec2(aim.turn.add(turn), aim.row);
    const level = aim.level.add(Math.log2(layerColumns / puffColumns)).max(0);
    return texture(this.layers, at).level(level).rg;
  }

  private deck(aim: Aim): THREE.Node<"float"> {
    const turn = this.life.turns.x
      .mul(deckRate)
      .add(this.look.storm / (2 * Math.PI));
    return this.layer(aim, turn)
      .y.sub(0.5)
      .mul(2 * deckSpread)
      .mul(aim.fine.w.mul(deckBillow).add(1))
      .add(aim.fine.z.add(aim.wide.z).mul(deckStir));
  }

  veiled(
    clear: THREE.Node<"vec3">,
    aim: Aim,
    light: CloudLight,
  ): THREE.Node<"vec3"> {
    const { veil, veilTurn } = this.look;
    const thin = this.layer(aim, this.life.turns.z.add(veilTurn)).x;
    const { broken } = this.state;
    const low = exp(aim.up.div(wispHeight).negate());
    const amount = thin
      .mul(veil)
      .mul(mix(low.mul(wispShare), float(1), broken));
    const warm = clear.mul(this.sunset(aim, 1));
    return mix(warm, vec3(...light.lit).mul(0.86), amount.min(0.9));
  }

  private sunset(aim: Aim, share: number): THREE.Node<"vec3"> {
    const near = pow(aim.toSun, sunsetPower)
      .mul(exp(aim.up.div(sunsetHeight).negate()))
      .mul(this.low);
    return mix(
      vec3(1),
      vec3(...sunsetTint),
      near.mul(share * this.look.sunset),
    );
  }

  private group(
    seat: Seat,
    level: THREE.Node<"float">,
    { comes, frays, swells }: Stage,
    turn: THREE.Node<"float">,
    mirrored: boolean,
  ): Puff {
    const { habit } = this;
    const along = seat.turn.add(turn).add(seat.near.mul(this.life.turns.w));
    const at = vec2((mirrored ? along.negate() : along).add(0.5), seat.row);
    const place = at.toVar();
    const size = log2(seat.near.max(0.02).div(habit.bodyAt)).add(bodyLevel);
    const body = texture(this.puffs, place).level(size.clamp(3, 6)).r;
    const alive = smoothstep(
      0,
      habit.gap,
      comes
        .mul(habit.comings)
        .add(frays.mul(habit.fraying))
        .add(body.sub(0.5).mul(habit.body))
        .add(this.share.sub(0.5)),
    ).toVar();
    const cover = float(0).toVar();
    const shade = float(thinLight).toVar();
    If(alive.greaterThan(0), () => {
      const puff = texture(this.puffs, place).level(level.max(0)).rg.toVar();
      const thin = alive.oneMinus().toVar();
      cover.assign(pow(puff.x.max(1e-4), exp2(thin)).mul(alive));
      shade.assign(
        mix(
          puff.y.mul(swells.mul(billow).add(1)),
          float(thinLight),
          thin.mul(thinShare),
        ),
      );
    });
    return { cover, shade };
  }

  private front(seat: Seat, level: THREE.Node<"float">): Puff {
    const { wide, fine } = seat;
    return this.group(
      seat,
      level,
      { comes: wide.z, frays: fine.z, swells: fine.w },
      this.life.turns.x,
      this.look.mirrored,
    );
  }

  private back(seat: Seat, level: THREE.Node<"float">): Puff {
    const { wide, fine } = seat;
    return this.group(
      seat,
      level,
      { comes: wide.w, frays: fine.w, swells: fine.z },
      this.life.turns.y.add(secondTurn),
      !this.look.mirrored,
    );
  }

  private body(puff: Puff): THREE.Node<"vec3"> {
    const rim = mix(
      float(1 - lowEdge),
      float(1),
      smoothstep(0.1, 0.9, puff.cover),
    );
    const shade = puff.shade.mul(mix(float(1), rim, this.low));
    const depth = mix(
      float(this.look.depth),
      float(this.look.lowDepth),
      this.low,
    );
    const level = pow(shade.mul(brightest), relief)
      .mul(depth)
      .add(depth.oneMinus())
      .toVar();
    return mix(vec3(...shadeTint), vec3(1), smoothstep(0.35, 0.95, level)).mul(
      level,
    );
  }

  private sunlit(aim: Aim, light: CloudLight): THREE.Node<"vec3"> {
    const shining = pow(aim.toSun, glowPower)
      .mul(mix(float(glowLift), float(lowSunShade), this.low))
      .add(1);
    return vec3(...light.lit)
      .mul(shining)
      .mul(mix(vec3(1), vec3(...lowTint), this.low))
      .mul(this.sunset(aim, sunsetOnClouds));
  }

  private reach(up: THREE.Node<"float">): THREE.Node<"float"> {
    const far = float(cloudHeight).div(up.max(0.02));
    const sight = mix(float(1), float(lowSight), this.low).mul(this.look.sight);
    return exp(far.div(sight).negate()).mul(
      smoothstep(fewFrom, fewTo, this.state.broken),
    );
  }

  shadow(): THREE.Node<"float"> {
    return Fn(() => {
      const { sunAt, look } = this;
      const plane = cloudShadowPlace()
        .sub(vec2(...look.middle))
        .div(cloudRise)
        .add(sunAt.xy.div(sunAt.z.max(0.02)));
      const seat = this.seat(plane);
      const level = float(shadowLevel);
      const open = this.front(seat, level)
        .cover.oneMinus()
        .mul(this.back(seat, level).cover.oneMinus());
      return open.oneMinus().mul(this.reach(sunAt.z)).mul(this.habit.shadow);
    })();
  }

  puffed(
    behind: THREE.Node<"vec3">,
    aim: Aim,
    light: CloudLight,
  ): THREE.Node<"vec3"> {
    const reach = this.reach(aim.up).toVar();
    const colour = this.sunlit(aim, light).toVar();
    const result = behind.toVar();
    for (const puff of [this.back(aim, aim.level), this.front(aim, aim.level)])
      If(puff.cover.greaterThan(0), () => {
        result.assign(
          mix(result, this.body(puff).mul(colour), puff.cover.mul(reach)),
        );
      });
    return result;
  }

  get hidden(): THREE.Node<"bool"> {
    return this.state.overcast.greaterThan(solidDeck);
  }

  covered(grey: THREE.Node<"vec3">, aim: Aim): THREE.Node<"vec3"> {
    const { rain } = this.state;
    const deck = this.deck(aim).toVar();
    const folds = exp(deck.mul(deckContrast));
    const glow = this.along(aim, 0).mul(0.08).add(1);
    const side = this.along(aim, this.look.storm)
      .add(aim.up.mul(shelfRise))
      .add(aim.wide.w.mul(shelfSway))
      .add(deck.mul(shelfTorn));
    const dark = smoothstep(shelfFrom, shelfTo, side).toVar();
    const gap = exp(aim.up.div(0.12).negate()).mul(stormGap).add(1);
    const storm = mix(
      vec3(gap.mul(stormBright)),
      vec3(...stormTint).mul(stormDark),
      dark,
    );
    const streak = texture(
      this.layers,
      vec2(
        aim.turn
          .add(this.life.turns.x.mul(deckRate))
          .mul(3)
          .add(aim.up.mul(0.35)),
        0.55,
      ),
    ).level(float(1.5)).g;
    const curtain = exp(aim.up.div(curtainHeight).negate())
      .mul(dark)
      .mul(rain)
      .mul(streak.mul(1.1).add(0.25))
      .mul(aim.wide.z.mul(curtainSwing).add(1))
      .clamp(0, 0.92);
    const above = grey
      .mul(folds)
      .mul(glow)
      .mul(mix(vec3(1), storm, rain.mul(this.look.fury)));
    const murk = exp(aim.up.div(rainHazeHeight).negate()).mul(rain).mul(0.85);
    return mix(
      mix(above, grey.mul(curtainLevel), curtain),
      grey.mul(rainHaze),
      murk,
    );
  }

  private below(aim: Aim, dome: number): THREE.Node<"vec3"> {
    const { below, beside, city, fall } = this.look;
    const patches = this.along(aim, city * 3 + 1);
    const hue = smoothstep(-0.7, 0.7, patches.add(this.along(aim, city + 2)));
    const lift = this.along(aim, city).mul(0.4).add(1);
    return mix(vec3(...below), vec3(...beside), hue)
      .mul(domeLevel / dome)
      .mul(exp(aim.up.div(fall).negate()).mul(0.85).add(0.2))
      .mul(lift);
  }

  private lampAir(aim: Aim, dome: number): THREE.Node<"vec3"> {
    const { beside, air, city } = this.look;
    return vec3(...beside)
      .mul((air * domeLevel) / dome)
      .mul(exp(aim.up.div(airHeight).negate()))
      .mul(this.along(aim, city).mul(0.5).add(1));
  }

  private overTown(aim: Aim): THREE.Node<"float"> {
    const { town, city } = this.look;
    return smoothstep(-0.3, 0.9, this.along(aim, city)).mul(town).add(1);
  }

  atNight(sky: THREE.Node<"vec3">, aim: Aim, dome: number): THREE.Node<"vec3"> {
    const { broken, overcast } = this.state;
    return Fn(() => {
      const result = sky.add(this.lampAir(aim, dome)).toVar();
      const below = this.below(aim, dome).toVar();
      If(broken.greaterThan(0), () => {
        const reach = smoothstep(fewFrom, fewTo, broken).mul(
          smoothstep(0.04, 0.24, aim.up),
        );
        for (const { cover, shade } of [
          this.back(aim, aim.level),
          this.front(aim, aim.level),
        ])
          result.assign(
            mix(
              result,
              below.mul(float(1.15).sub(shade.min(nightShade).mul(0.7))),
              cover.mul(reach).mul(0.8),
            ),
          );
      });
      If(overcast.greaterThan(0), () => {
        const folds = exp(this.deck(aim).mul(nightContrast));
        result.assign(
          mix(
            result,
            below.mul(folds).mul(this.overTown(aim)).add(sky.mul(0.4)),
            overcast.mul(0.9),
          ),
        );
      });
      return result;
    })();
  }

  cityGlow(aim: Aim): THREE.Node<"float"> {
    const { city } = this.look;
    const lobe = this.along(aim, city);
    const second = this.along(aim, city * 1.9 + 1);
    return lobe.mul(0.42).add(second.mul(second).sub(0.5).mul(0.5)).add(1);
  }
}
