import * as THREE from "three/webgpu";
import { renderGroup, uniform } from "three/tsl";
import type { PitPhase } from "./pitstop.ts";
import { frameIndex } from "./frame-layout.ts";
import { rememberFields, type Restore } from "./session-state.ts";

export class PitFeed {
  private readonly canvas = new OffscreenCanvas(256, 128);
  private readonly context = this.canvas.getContext("2d");
  readonly map = new THREE.CanvasTexture(this.canvas);
  private stamp = -1;
  readonly box = uniform(-1000).setGroup(renderGroup);
  readonly signal = uniform(0).setGroup(renderGroup);
  setStop(s: number, phase: PitPhase) {
    this.box.value = s;
    this.signal.value =
      phase === "release"
        ? 1
        : phase === "boxing" || phase === "service"
          ? -1
          : 0;
  }
  constructor() {
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.flipY = false;
    this.map.generateMipmaps = false;
    this.map.minFilter = THREE.LinearFilter;
  }
  update(frame: Float64Array) {
    const stamp = Math.floor((frame[frameIndex.time] ?? 0) * 10);
    const c = this.context;
    if (!c || this.stamp === stamp) return;
    this.stamp = stamp;
    const speed = Math.round(Math.abs(frame[frameIndex.speed] ?? 0) * 3.6);
    const gear = frame[frameIndex.gear] ?? 0;
    c.fillStyle = "#0c1620";
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = "#1a3654";
    c.fillRect(0, 0, 256, 23);
    c.fillStyle = "#8af5e0";
    c.font = "bold 14px monospace";
    c.fillText("ONBOARD  /  KM/H", 9, 17);
    c.fillText("GEAR", 199, 17);
    c.font = "bold 58px monospace";
    c.fillStyle = "#edf5fa";
    c.fillText(String(speed).padStart(3, "0"), 15, 77);
    c.fillStyle = "#ffc447";
    c.fillText(gear < 0 ? "R" : String(gear || "N"), 198, 77);
    const bar = (label: string, y: number, index: number, fill: string) => {
      c.fillStyle = "#dce6ef";
      c.font = "bold 12px monospace";
      c.fillText(label, 9, y + 10);
      c.fillStyle = "#32445d";
      c.fillRect(59, y, 186, 11);
      c.fillStyle = fill;
      c.fillRect(59, y, 186 * Math.min(1, Math.max(0, frame[index] ?? 0)), 11);
    };
    bar("THR", 88, frameIndex.accel, "#14df85");
    bar("BRAKE", 106, frameIndex.brake, "#f44354");
    this.map.needsUpdate = true;
  }

  remember(): Restore {
    const { stamp, box, signal } = this;
    const restore = rememberFields(this, { stamp, box, signal });
    return () => {
      restore();
      this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.map.needsUpdate = true;
    };
  }
}
