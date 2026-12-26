import {
  BandPass,
  dbToGain,
  OnePole,
  Random,
  type StereoBuffer,
} from "./dsp.ts";

const blockSize = 128;
const windSeed = 40487;
const roadSeed = 77291;
const fullSpeed = 300 / 3.6;
const topSpeed = 100;
const inaudible = 1e-5;

const windGain = 0.33;
const windPower = 2.2;
const windCorner = 1700;
const cornerPower = 1.3;
const upperRatio = 3.5;
const lowerRatio = 0.2;
const damping = 1.5;
const gustBrightness = 0.09;
const gusts = [
  { seconds: 0.9, depth: 1.2 },
  { seconds: 0.16, depth: 1 },
];
const buffet = { seconds: 0.035, depth: 1 };
const gustLimit = 2.2;
const wakeShelter = 0.14;
const wakeTurbulence = 0.45;

const roadGain = 0.56;
const roadPower = 1.5;
const roadLow = 110;
const roadHigh = 330;
const roadCeiling = 650;

class Gust {
  private readonly drift: OnePole;
  private readonly scale: number;

  constructor(seconds: number, rate: number) {
    this.drift = new OnePole(0, seconds, rate);
    this.scale = Math.sqrt(6 * seconds * rate);
  }

  step(random: Random): number {
    const value = this.drift.step(random.next()) * this.scale;
    return Math.max(-gustLimit, Math.min(gustLimit, value));
  }
}

class Stream {
  private readonly random: Random;
  private readonly buffet: Gust;
  private readonly sampleRate: number;
  private gain = 0;
  private first = 0;
  private second = 0;
  private body = 0;
  private floor = 0;

  constructor(sampleRate: number, seed: number) {
    this.sampleRate = sampleRate;
    this.random = new Random(seed);
    this.buffet = new Gust(buffet.seconds, sampleRate / blockSize);
  }

  private smoothing(frequency: number): number {
    return 1 - Math.exp((-2 * Math.PI * frequency) / this.sampleRate);
  }

  render(
    out: Float32Array,
    level: number,
    corner: number,
    turbulence: number,
  ): void {
    const flutter = this.buffet.step(this.random) * buffet.depth * turbulence;
    const start = this.gain;
    this.gain = level * dbToGain(flutter);
    const step = (this.gain - start) / out.length;
    const g = Math.tan((Math.PI * corner * upperRatio) / this.sampleRate);
    const a1 = 1 / (1 + g * (g + damping));
    const a2 = g * a1;
    const a3 = g * a2;
    const bodyShare = this.smoothing(corner);
    const floorShare = this.smoothing(corner * lowerRatio);
    let { first, second, body, floor } = this;
    for (let i = 0; i < out.length; i++) {
      const rest = this.random.next() - second;
      const band = a1 * first + a2 * rest;
      const low = second + a2 * first + a3 * rest;
      first = 2 * band - first;
      second = 2 * low - second;
      body += (low - body) * bodyShare;
      floor += (body - floor) * floorShare;
      out[i] = (start + step * i) * (body - floor);
    }
    this.first = first;
    this.second = second;
    this.body = body;
    this.floor = floor;
  }
}

export class WindVoice {
  private readonly random = new Random(windSeed);
  private readonly gusts: Gust[];
  private readonly wake: OnePole;
  private readonly left: Stream;
  private readonly right: Stream;

  constructor(sampleRate: number) {
    const rate = sampleRate / blockSize;
    this.gusts = gusts.map(({ seconds }) => new Gust(seconds, rate));
    this.wake = new OnePole(0, 0.15, rate);
    this.left = new Stream(sampleRate, windSeed + 1);
    this.right = new Stream(sampleRate, windSeed + 2);
  }

  render(out: StereoBuffer, speed: number, wake: number, open: number): void {
    const shelter = this.wake.step(wake);
    const air = Math.min(topSpeed, speed) * (1 - wakeShelter * shelter);
    const share = Math.max(0, air) / fullSpeed;
    const loudness = Math.pow(share, windPower);
    if (loudness < inaudible) {
      out.left.fill(0);
      out.right.fill(0);
      return;
    }
    const turbulence = 1 + wakeTurbulence * shelter;
    const gust = this.gusts.reduce(
      (sum, voice, i) =>
        sum + voice.step(this.random) * (gusts[i]?.depth ?? 0) * turbulence,
      0,
    );
    const steady = windCorner * Math.pow(share, cornerPower);
    const corner = steady * (1 + gustBrightness * gust);
    const level =
      windGain *
      open *
      loudness *
      Math.sqrt(windCorner / steady) *
      dbToGain(gust);
    this.left.render(out.left, level, corner, turbulence);
    this.right.render(out.right, level, corner, turbulence);
  }
}

export class RoadVoice {
  private readonly random = new Random(roadSeed);
  private readonly contact: OnePole;
  private readonly low: BandPass;
  private readonly high: BandPass;
  private readonly ceiling: OnePole;
  private gain = 0;

  constructor(sampleRate: number) {
    this.contact = new OnePole(0, 0.03, sampleRate / blockSize);
    this.low = new BandPass(roadLow, 0.7, sampleRate);
    this.high = new BandPass(roadHigh, 0.7, sampleRate);
    this.ceiling = new OnePole(0, 1 / (2 * Math.PI * roadCeiling), sampleRate);
  }

  render(out: Float32Array, contact: number, speed: number): void {
    const share = Math.max(0, Math.min(topSpeed, speed)) / fullSpeed;
    const start = this.gain;
    this.gain =
      this.contact.step(contact) * roadGain * Math.pow(share, roadPower);
    if (Math.max(start, this.gain) < inaudible) return;
    const step = (this.gain - start) / out.length;
    for (let i = 0; i < out.length; i++) {
      const noise = this.ceiling.step(this.random.next());
      const value = this.low.tick(noise) + share * this.high.tick(noise);
      out[i] = (out[i] ?? 0) + (start + step * i) * value;
    }
  }
}
