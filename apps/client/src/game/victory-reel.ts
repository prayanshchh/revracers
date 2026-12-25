import { sessionSignal } from "./session-life.ts";
import type { CameraPose } from "./buildup-shots.ts";
import { carStride, frameIndex } from "./frame-layout.ts";
import { putText } from "./hud-dom.ts";
import { type Shot, shotPose } from "./reel-shots.ts";
import type { ReplayTape } from "./replay.ts";

export interface ReelScene {
  tape: ReplayTape;
  shots: Shot[];
  headline: string;
  name: string;
  lap: string;
  flag: boolean;
}

export interface ReelTitle {
  label: string;
  place: string;
}

const wipeCovers = 0.22;
const wipeSeconds = 0.5;
const captionFrom = 0.35;
const captionFor = 5;
const titleFor = 3;
const longestFrame = 0.1;
const fadesIn = 0.5;
const fadesOut = 0.35;
const liftsAfter = 300;
const liftsFor = 600;

interface Cut {
  scene: ReelScene;
  shot: Shot;
  begins: number;
  wipes: boolean;
}

export class VictoryReel {
  private cuts: Cut[] = [];
  private index = 0;
  private clock = 0;
  private length = 0;
  private lastWall = 0;
  private playing = false;
  private done: () => void = () => undefined;
  readonly frame = new Float64Array(frameIndex.size);
  readonly cars: Float64Array;
  private readonly parts: Record<string, HTMLElement> = {};
  private readonly veil = document.createElement("div");

  constructor(
    private readonly root: HTMLElement,
    carCount: number,
  ) {
    this.cars = new Float64Array(carCount * carStride);
    root.innerHTML = `
      <div class="reel-title" data-reel="title"><b data-reel="label"></b><span data-reel="place"></span></div>
      <div class="reel-again" data-reel="again">Replay</div>
      <div class="reel-caption" data-reel="caption"><b data-reel="headline"></b><span data-reel="name"></span><small data-reel="lap"></small></div>
      <div class="reel-wipe" data-reel="wipe"><i></i><i></i><i><b>REVRACERS</b></i></div>
      <button type="button" class="reel-skip" data-reel="skip"><kbd>↵</kbd>Skip</button>`;
    root.querySelectorAll<HTMLElement>("[data-reel]").forEach((node) => {
      this.parts[node.dataset["reel"] ?? ""] = node;
    });
    this.part("skip").addEventListener("click", () => {
      this.finish();
    });
    root.hidden = true;
    this.veil.className = "reel-veil";
    root.after(this.veil);
    sessionSignal().addEventListener("abort", () => {
      this.veil.remove();
    });
  }

  get active(): boolean {
    return this.playing;
  }

  private part(id: string): HTMLElement {
    const node = this.parts[id];
    if (!node) throw new Error(`highlights reel is missing ${id}`);
    return node;
  }

  play(
    scenes: ReelScene[],
    title: ReelTitle,
    wallNow: number,
    done: () => void,
  ): boolean {
    this.cuts = [];
    this.length = 0;
    const told = scenes.filter(({ shots }) => shots.length > 0);
    const flag = told.findIndex((scene) => scene.flag);
    told.forEach((scene, order) => {
      const turns = order === 1 || order === flag;
      scene.shots.forEach((shot, k) => {
        const wipes = turns && k === 0;
        this.cuts.push({ scene, shot, begins: this.length, wipes });
        this.length += (shot.to - shot.from) / shot.rate;
      });
    });
    if (this.cuts.length === 0) return false;
    this.done = done;
    this.playing = true;
    this.lastWall = wallNow;
    this.clock = 0;
    putText(this.part("label"), title.label);
    putText(this.part("place"), title.place);
    this.root.hidden = false;
    this.dim(1);
    this.cue(0);
    return true;
  }

  key(event: KeyboardEvent, down: boolean): void {
    event.preventDefault();
    if (down && !event.repeat && ["Enter", " ", "Escape"].includes(event.key))
      this.finish();
  }

  get flagged(): boolean {
    return this.cuts[this.index]?.scene.flag ?? false;
  }

  get pace(): number {
    return this.cuts[this.index]?.shot.rate ?? 1;
  }

  get tape(): ReplayTape {
    const cut = this.cuts[this.index];
    if (!cut) throw new Error("the reel has no footage");
    return cut.scene.tape;
  }

  private cue(index: number): void {
    this.index = index;
    const cut = this.cuts[index];
    if (!cut) return;
    putText(this.part("headline"), cut.scene.headline);
    putText(this.part("name"), cut.scene.name);
    putText(this.part("lap"), cut.scene.lap);
    this.part("again").classList.toggle("on", this.shownBefore(index));
  }

  private shownBefore(index: number): boolean {
    const cut = this.cuts[index];
    if (!cut || cut.shot.rate === 1) return false;
    const middle = (cut.shot.from + cut.shot.to) / 2;
    return this.cuts
      .slice(0, index)
      .some(
        ({ scene, shot }) =>
          scene === cut.scene && shot.from <= middle && shot.to >= middle,
      );
  }

  private during(from: number, seconds: number): boolean {
    return this.clock > from && this.clock < from + seconds;
  }

  private overlay(): void {
    const scene = this.cuts[this.index]?.scene;
    const begins = this.cuts.find((cut) => cut.scene === scene)?.begins ?? 0;
    const told = this.during(begins + captionFrom, captionFor);
    const show = (id: string, on: boolean) =>
      this.part(id).classList.toggle("on", on);
    show("caption", told && scene?.headline !== "");
    show("title", this.clock < titleFor);
    const wipe = this.cuts.find(
      (cut) => cut.wipes && this.during(cut.begins - wipeCovers, wipeSeconds),
    );
    show("wipe", wipe !== undefined);
    if (wipe) this.part("wipe").classList.toggle("flag", wipe.scene.flag);
  }

  update(wallNow: number): CameraPose | null {
    if (!this.playing) return null;
    const dt = Math.max(0, Math.min(longestFrame, wallNow - this.lastWall));
    this.lastWall = wallNow;
    this.clock += dt;
    if (this.clock >= this.length) {
      this.finish();
      return null;
    }
    this.dim(
      Math.max(
        1 - this.clock / fadesIn,
        1 - (this.length - this.clock) / fadesOut,
      ),
    );
    const next = this.cuts[this.index + 1];
    if (next && this.clock >= next.begins) this.cue(this.index + 1);
    this.overlay();
    return this.pose();
  }

  private dim(dark: number): void {
    this.veil.style.opacity = String(Math.max(0, dark));
  }

  private lift(): void {
    this.dim(0);
    this.veil.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: liftsAfter,
      duration: liftsFor,
      fill: "backwards",
    });
  }

  private pose(): CameraPose | null {
    const cut = this.cuts[this.index];
    if (!cut) return null;
    const { scene, shot, begins } = cut;
    const time = shot.from + (this.clock - begins) * shot.rate;
    if (!scene.tape.sample(time, this.frame, this.cars)) return null;
    return shotPose(scene.tape, shot, time);
  }

  private finish(): void {
    if (!this.playing) return;
    this.playing = false;
    this.root.hidden = true;
    this.cuts = [];
    this.lift();
    this.done();
  }
}
