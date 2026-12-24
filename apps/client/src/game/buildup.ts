import * as THREE from "three/webgpu";
import { Convoy } from "./buildup-convoy.ts";
import { factText } from "./buildup-facts.ts";
import { type BuildUpScenes, buildUpScenes } from "./buildup-scenes.ts";
import {
  type CameraPose,
  type Course,
  landingAt,
  leadTime,
  poseAt,
  type Shot,
} from "./buildup-shots.ts";
import {
  buildUpStages,
  type Stage,
  stageAt,
  type StagePosition,
} from "./buildup-timeline.ts";
import { el, prompt } from "./dom.ts";
import { frameIndex } from "./frame-layout.ts";
import type { Scene } from "./scene.ts";

const longestStep = 0.1;
const cutGap = 1;
const seatReach = 12;
const titleIn = 0.3;
const calloutIn = 0.12;
const calloutOut = 0.12;
const warmLooks = [0, 0.5, 0.98];
const dimmest = 0.68;
const sprayLead = 1.5;
const sprayStep = 1 / 20;
const cutJump = 0.2;
const filmSpray = 0.4;

export interface Weather {
  temperature: number;
  label: string;
  icon: "sun" | "moon" | "cloud" | "rain";
}

export interface BuildUpOptions {
  circuit: string;
  title: string;
  course: Course;
  renderer: THREE.WebGPURenderer;
  world: Scene;
  drawWorld: () => void;
  frame: Float64Array;
  field: Float64Array | null;
  weather: Weather;
  timeOfDay: string;
  seek: number;
}

const icons: Record<Weather["icon"], string> = {
  moon: '<path d="M38 6a26 26 0 1 0 20 42A21 21 0 0 1 38 6Z"/>',
  sun: '<circle cx="32" cy="32" r="14"/><g stroke-width="5" stroke-linecap="round"><path d="M32 4v8M32 52v8M4 32h8M52 32h8M12 12l6 6M46 46l6 6M12 52l6-6M46 18l6-6"/></g>',
  cloud:
    '<path d="M18 50a12 12 0 0 1-1-24 16 16 0 0 1 30 3 10.500 10.500 0 0 1-1 21Z"/>',
  rain: '<path d="M18 42a12 12 0 0 1-1-24 16 16 0 0 1 30 3 10.500 10.500 0 0 1-1 21Z"/><g stroke-width="4" stroke-linecap="round"><path d="M22 49l-3 8M34 49l-3 8M46 49l-3 8"/></g>',
};

function seatPose(frame: Float64Array): CameraPose {
  const at = frameIndex.camera;
  const world = new THREE.Matrix4().fromArray(frame, at).invert();
  const eye = new THREE.Vector3().setFromMatrixPosition(world);
  const target = new THREE.Vector3(0, 0, -seatReach).applyMatrix4(world);
  const level = new THREE.Matrix4().lookAt(
    eye,
    target,
    new THREE.Vector3(0, 0, 1),
  );
  const up = new THREE.Vector3()
    .setFromMatrixColumn(world, 1)
    .applyMatrix4(level.transpose());
  return {
    eye: eye.toArray(),
    target: target.toArray(),
    fov: frame[at + 16] ?? 60,
    roll: Math.atan2(-up.x, up.y),
  };
}

class BuildUpView {
  readonly root = el("div", "buildup");
  readonly opening = el("header", "bu-opening");
  readonly callout = el("section", "bu-callout");
  private readonly name = el("b");
  private readonly fact = el("span");

  constructor(host: HTMLElement, options: BuildUpOptions, skip: () => void) {
    const stage = el("div", "stage");
    const { temperature, label, icon } = options.weather;
    const chip = el("div", `bu-weather ${icon}`);
    chip.innerHTML = `<svg viewBox="0 0 64 64">${icons[icon]}</svg>`;
    chip.append(el("b", "", `${String(temperature)}°`), el("span", "", label));
    const title = el("h1");
    title.append(
      ...Array.from(options.title, (letter, k) => {
        const box = el("i", "", letter);
        box.style.setProperty("--k", String(k));
        return box;
      }),
    );
    title.ariaLabel = options.title;
    this.opening.append(title, chip);
    this.callout.append(this.name, this.fact);
    const skipper = prompt("↵", "Skip");
    skipper.classList.add("bu-skip");
    skipper.addEventListener("click", skip);
    stage.append(this.opening, this.callout, skipper);
    this.root.append(stage);
    host.append(this.root);
  }

  write(name: string, fact: string | null): void {
    this.name.textContent = fact === null ? "" : name;
    this.fact.textContent = fact ?? name;
  }
}

function setOn(node: HTMLElement, on: boolean): void {
  if (node.classList.contains("on") !== on) node.classList.toggle("on", on);
}

class Director {
  private readonly stages: Stage[] = buildUpStages();
  private readonly end = this.stages.at(-1)?.end ?? 0;
  private readonly convoy: Convoy;
  private readonly seat: CameraPose;
  private readonly start: number;
  private readonly view: BuildUpView;
  private readonly scenes: BuildUpScenes;
  private clock: number;
  private lastNow = 0;
  private shown = -1;
  private brightest = 0;
  private filmedAt = Number.NEGATIVE_INFINITY;
  private resolve: () => void = () => undefined;
  private readonly onKey = (event: KeyboardEvent): void => {
    if (!["Enter", " ", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    this.skip();
  };

  constructor(
    private readonly options: BuildUpOptions,
    host: HTMLElement,
  ) {
    const { circuit, course, frame, field, timeOfDay } = options;
    this.clock = options.seek;
    this.convoy = new Convoy(course, frame, field);
    this.scenes = buildUpScenes(circuit, course, timeOfDay);
    this.seat = seatPose(frame);
    this.start = frame[frameIndex.time] ?? 0;
    this.view = new BuildUpView(host, options, () => {
      this.skip();
    });
  }

  async prepare(): Promise<void> {
    const { backend } = this.options.renderer as unknown as {
      backend: { device?: GPUDevice };
    };
    this.options.world.sprayShare = filmSpray;
    for (const stage of [...this.stages].reverse())
      for (const progress of [...warmLooks].reverse()) {
        this.film({ stage, progress, time: 0 });
        await backend.device?.queue.onSubmittedWorkDone();
      }
    this.shown = -1;
  }

  private skip(): void {
    this.clock = this.end;
  }

  private film(at: StagePosition): void {
    const { stage, progress } = at;
    const { landing, corners, opening } = this.scenes;
    const seconds = stage.end - stage.start;
    const left = this.stages.length - 1 - stage.index;
    const now =
      this.start -
      (this.end - stage.start - seconds * progress) -
      left * cutGap;
    if (stage.kind === "landing") {
      const from = this.options.frame[frameIndex.distFromStart] ?? 0;
      this.draw(
        landingAt(landing, progress, this.options.course, from, this.seat),
        this.options.frame,
        this.options.field,
        now,
        1 - progress,
      );
      return;
    }
    const shot =
      stage.kind === "opening" ? opening : corners[stage.index - 1]?.shot;
    if (shot) this.filmShot(shot, progress, seconds, now);
  }

  private filmShot(
    shot: Shot,
    progress: number,
    seconds: number,
    now: number,
  ): void {
    const { course, frame, field } = this.options;
    if (!shot.cars) {
      this.draw(poseAt(shot, progress, course), frame, field, now);
      return;
    }
    const { at, follow } = shot.cars;
    const time = leadTime(shot, progress, seconds, field === null);
    const lead = this.convoy.lead(at, time);
    const from = this.convoy.behind(lead, field ? (follow ?? 0) : 0);
    const pose = poseAt(shot, progress, course, from);
    if (Math.abs(now - this.filmedAt) > cutJump)
      this.raiseSpray(pose, at, time, now);
    this.filmedAt = now;
    const moved = this.convoy.place(lead);
    this.convoy.hideBehind(pose);
    this.draw(pose, moved.frame, moved.cars, now);
  }

  private raiseSpray(
    pose: CameraPose,
    at: number,
    time: number,
    now: number,
  ): void {
    const { world } = this.options;
    if (world.atmosphere.reflections === 0) return;
    world.clearGround(pose.eye);
    for (let back = sprayLead; back > 0; back -= sprayStep) {
      const { frame, cars } = this.convoy.place(
        this.convoy.lead(at, time - back),
      );
      frame[frameIndex.time] = now - back;
      world.leadIn(frame, cars);
    }
  }

  private draw(
    pose: CameraPose,
    frame: Float64Array,
    cars: Float64Array | null,
    now: number,
    lift = 1,
  ): void {
    const { world, drawWorld, timeOfDay } = this.options;
    const { atmosphere } = world;
    const moving = Float64Array.from(frame);
    moving[frameIndex.time] = now;
    world.setCinematic(pose);
    world.update(moving);
    if (cars) world.updateField(cars);
    this.brightest = Math.max(this.brightest, atmosphere.exposure);
    const light = 1 + ((this.scenes.light?.[timeOfDay] ?? 1) - 1) * lift;
    atmosphere.exposure =
      Math.max(atmosphere.exposure, this.brightest * dimmest * lift) * light;
    drawWorld();
  }

  private write(at: StagePosition): void {
    const { stage, time } = at;
    const { opening, callout } = this.view;
    const left = stage.end - stage.start - time;
    const corner =
      stage.kind === "corner" ? this.scenes.corners[stage.index - 1] : null;
    if (corner && this.shown !== stage.index)
      this.view.write(
        corner.name,
        corner.fact ? factText(corner.fact, this.options.course) : null,
      );
    this.shown = stage.index;
    setOn(opening, stage.kind === "opening" && time > titleIn);
    setOn(callout, corner !== null && time > calloutIn && left > calloutOut);
  }

  showAt(clock: number): boolean {
    const at = stageAt(this.stages, clock);
    if (!at) return false;
    this.film(at);
    this.write(at);
    return true;
  }

  private tick(now: number): void {
    this.clock += Math.min(longestStep, (now - this.lastNow) / 1000);
    this.lastNow = now;
    if (this.showAt(this.clock)) return;
    this.land();
    this.resolve();
  }

  private land(): void {
    const stage = this.stages.at(-1);
    if (stage) this.film({ stage, progress: 1, time: stage.end - stage.start });
  }

  play(): Promise<void> {
    window.addEventListener("keydown", this.onKey, true);
    this.lastNow = performance.now();
    return new Promise((resolve) => {
      this.resolve = resolve;
      void this.options.renderer.setAnimationLoop(() => {
        this.tick(performance.now());
      });
    });
  }

  finish(): void {
    window.removeEventListener("keydown", this.onKey, true);
    void this.options.renderer.setAnimationLoop(null);
    this.options.world.setCinematic(null);
    this.options.world.sprayShare = 1;
    this.view.root.remove();
  }
}

export async function playBuildUp(
  options: BuildUpOptions,
  host: HTMLElement,
  ready: () => void,
): Promise<void> {
  const director = new Director(options, host);
  try {
    await director.prepare();
    ready();
    await director.play();
  } finally {
    director.finish();
  }
}
