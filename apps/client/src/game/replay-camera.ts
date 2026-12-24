import type { CameraPose } from "./buildup-shots.ts";
import {
  type Beat,
  chooseCamera,
  clearBearing,
  sightOf,
  sweeping,
} from "./camera-choice.ts";
import { fly, operate } from "./camera-operator.ts";
import { mountedPose, mounts } from "./car-cameras.ts";
import { carField } from "./frame-layout.ts";
import { holds, trackside } from "./reel-shots.ts";
import type { ReplayTape } from "./replay.ts";
import type { TvCamera, TvCoverage } from "./tv-cameras.ts";

const replayCameras = [
  { id: "tv", label: "TV Camera" },
  { id: "chase", label: "Chase" },
  { id: "tcam", label: "T-Cam" },
  { id: "onboard", label: "Cockpit" },
  { id: "nose", label: "Nose Cam" },
  { id: "wheel", label: "Wheel Cam" },
  { id: "rear", label: "Rear Wing Cam" },
  { id: "side", label: "Trackside Follow" },
  { id: "heli", label: "Helicopter" },
  { id: "blimp", label: "Blimp" },
] as const;

export type CameraId = (typeof replayCameras)[number]["id"];

const flights = {
  heli: { radius: 46, height: 40, room: 1.6 },
  blimp: { radius: 80, height: 165, room: 3.4 },
};
const lookahead = 3.5;
const shortLook = 1.2;
const leaving = 95;
const searchEvery = 0.3;

export class ReplayCamera {
  private camera = 0;
  target = 0;
  private trackside: TvCamera | null = null;
  private bearing: number | null = null;
  private searched = -Infinity;

  constructor(
    private readonly tape: ReplayTape,
    private readonly coverage: TvCoverage,
  ) {}

  get label(): string {
    return replayCameras[this.camera]?.label ?? "";
  }

  private get id(): CameraId {
    return replayCameras[this.camera]?.id ?? "tv";
  }

  cut(): void {
    this.trackside = null;
    this.bearing = null;
    this.searched = -Infinity;
  }

  next(): void {
    this.camera = (this.camera + 1) % replayCameras.length;
    this.cut();
  }

  use(id: CameraId): void {
    this.camera = Math.max(
      0,
      replayCameras.findIndex((c) => c.id === id),
    );
    this.cut();
  }

  follow(target: number): void {
    this.target = target;
    this.cut();
  }

  pose(time: number): CameraPose {
    const { id } = this;
    if (id === "tv") return this.tvPose(time);
    if (id === "heli" || id === "blimp") return this.flightPose(time, id);
    return mountedPose(this.tape, time, this.target, mounts[id]);
  }

  private beat(time: number, seconds: number): Beat {
    const to = Math.min(this.tape.end, time + seconds);
    return { from: time, to, cars: [this.target] };
  }

  private flightPose(time: number, id: "heli" | "blimp"): CameraPose {
    const flight = flights[id];
    this.bearing ??=
      clearBearing(
        this.tape,
        this.coverage,
        this.beat(time, lookahead),
        flight,
      ) ?? 0;
    const aerial = {
      ...flight,
      bearing: this.bearing,
      sweep: 0,
      begin: time,
    };
    return fly(this.tape, time, [this.target], aerial);
  }

  private lost(time: number, camera: TvCamera): boolean {
    const distance = this.tape.reading(time, this.target, carField.distance);
    if (this.coverage.leftToSee(camera, distance) < 0) return true;
    const cars = [this.target];
    const { toward, range } = sightOf(this.tape, time, camera.eye, cars);
    return toward < -0.4 && range > leaving;
  }

  private tvPose(time: number): CameraPose {
    if (!this.trackside || this.lost(time, this.trackside))
      this.trackside = this.nextCamera(time) ?? this.trackside;
    if (!this.trackside || this.lost(time, this.trackside))
      return mountedPose(this.tape, time, this.target, mounts.chase);
    const { eye } = this.trackside;
    return operate(this.tape, time, () => eye, [this.target]);
  }

  private nextCamera(time: number): TvCamera | null {
    if (Math.abs(time - this.searched) < searchEvery) return null;
    this.searched = time;
    for (const seconds of [lookahead, shortLook]) {
      const beat = this.beat(time, seconds);
      const pick = chooseCamera(this.tape, this.coverage, beat, sweeping, {
        against: (camera) => (camera === this.trackside ? 3 : 0),
        accept: (camera) => holds(this.tape, trackside(beat, camera)),
      });
      if (pick) return pick.camera;
    }
    return null;
  }
}
