import "../virtual-controller.css";
import {
  type ControllerInput,
  controllerInputs,
  isControllerInput,
  stickDirection,
} from "./controller-bindings.ts";
import { el } from "./dom.ts";

const buttonCount = 17;
const padIndex = 4;
const pressedFrom = 0.12;
const stickAxes = { LS: [0, 1], RS: [2, 3] } as const;

interface Effect {
  weak: number;
  strong: number;
  until: number;
}

export interface VirtualPad {
  set(input: ControllerInput, value: number): void;
  clear(): void;
  connect(on: boolean): void;
  readonly effects: number;
  readonly lastEffect: { weak: number; strong: number } | null;
  readonly polls: number;
}

declare global {
  interface Window {
    virtualPad?: VirtualPad;
  }
}

class VirtualGamepad {
  readonly buttons = Array.from({ length: buttonCount }, () => 0);
  readonly axes = [0, 0, 0, 0];
  connected = true;
  touched = false;
  polls = 0;
  effects = 0;
  effect: Effect | null = null;
  lastEffect: { weak: number; strong: number } | null = null;

  snapshot(): Gamepad | null {
    this.polls++;
    this.touched ||=
      this.buttons.some((value) => value > pressedFrom) ||
      this.axes.some((value) => Math.abs(value) > 0.5);
    if (!this.connected || !this.touched) return null;
    const now = performance.now();
    const actuator = {
      type: "dual-rumble",
      effects: ["dual-rumble"],
      playEffect: (
        _type: string,
        params: {
          duration?: number;
          weakMagnitude?: number;
          strongMagnitude?: number;
        },
      ) => {
        this.effects++;
        const weak = params.weakMagnitude ?? 0;
        const strong = params.strongMagnitude ?? 0;
        this.lastEffect = { weak, strong };
        this.effect = {
          weak,
          strong,
          until: performance.now() + (params.duration ?? 0),
        };
        return Promise.resolve("complete");
      },
      reset: () => {
        this.effect = null;
        return Promise.resolve("complete");
      },
    };
    return {
      id: "Virtual Controller (STANDARD GAMEPAD)",
      index: padIndex,
      mapping: "standard",
      connected: true,
      timestamp: now,
      axes: [...this.axes],
      buttons: this.buttons.map((value) => ({
        pressed: value > pressedFrom,
        touched: value > 0,
        value,
      })),
      vibrationActuator: actuator,
      hapticActuators: [],
    } as unknown as Gamepad;
  }

  set(input: ControllerInput, value: number): void {
    const v = Math.max(0, Math.min(1, value));
    const direction = stickDirection(input);
    if (direction) {
      const [axis, sign] = direction;
      this.axes[axis] =
        v === 0 && Math.sign(this.axes[axis] ?? 0) !== sign
          ? (this.axes[axis] ?? 0)
          : v * sign;
      return;
    }
    const index = controllerInputs.indexOf(input);
    if (index >= 0 && index < buttonCount) this.buttons[index] = v;
  }

  clear(): void {
    this.buttons.fill(0);
    this.axes.fill(0);
  }
}

function patchGamepads(pad: VirtualGamepad): void {
  const real = navigator.getGamepads.bind(navigator);
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: () => {
      const others = (() => {
        try {
          return real();
        } catch {
          return [];
        }
      })();
      return [...others.filter((g) => g?.index !== padIndex), pad.snapshot()];
    },
  });
}

function hold(
  node: HTMLElement,
  input: ControllerInput,
  pad: VirtualGamepad,
): void {
  let latched = false;
  node.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (event.shiftKey) {
      latched = !latched;
      node.classList.toggle("latched", latched);
      pad.set(input, latched ? 1 : 0);
      return;
    }
    latched = false;
    node.classList.remove("latched");
    node.setPointerCapture(event.pointerId);
    pad.set(input, 1);
  });
  const up = () => {
    if (latched) return;
    pad.set(input, 0);
  };
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", up);
}

function button(
  label: string,
  input: ControllerInput,
  pad: VirtualGamepad,
  className = "",
): HTMLElement {
  const node = el("div", `vp-btn ${className}`.trim(), label);
  node.dataset["vpInput"] = input;
  node.setAttribute("role", "button");
  hold(node, input, pad);
  return node;
}

function trigger(input: "LT" | "RT", pad: VirtualGamepad): HTMLElement {
  const node = el("div", "vp-trigger");
  node.dataset["vpInput"] = input;
  node.append(el("i"), el("span", "", input), el("b", "", "0%"));
  const set = (event: PointerEvent) => {
    const rect = node.getBoundingClientRect();
    const v = Math.max(
      0,
      Math.min(1, (rect.bottom - event.clientY) / rect.height),
    );
    const snapped = v < 0.06 ? 0 : v > 0.94 ? 1 : v;
    pad.set(input, snapped);
  };
  node.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    node.setPointerCapture(event.pointerId);
    set(event);
    const move = (e: PointerEvent) => {
      set(e);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener(
      "pointerup",
      () => {
        node.removeEventListener("pointermove", move);
      },
      { once: true },
    );
  });
  node.addEventListener("dblclick", () => {
    pad.set(input, 0);
  });
  return node;
}

function stick(name: "LS" | "RS", pad: VirtualGamepad): HTMLElement {
  const [ax, ay] = stickAxes[name];
  const node = el("div", "vp-stick");
  node.dataset["vpStick"] = name;
  node.append(el("i"), el("span", "", name));
  const set = (event: PointerEvent) => {
    const rect = node.getBoundingClientRect();
    const r = rect.width / 2;
    let x = (event.clientX - rect.left - r) / r;
    let y = (event.clientY - rect.top - r) / r;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    pad.axes[ax] = x;
    pad.axes[ay] = y;
  };
  node.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    node.setPointerCapture(event.pointerId);
    set(event);
    const move = (e: PointerEvent) => {
      set(e);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener(
      "pointerup",
      (e) => {
        node.removeEventListener("pointermove", move);
        if (e.shiftKey) return;
        pad.axes[ax] = 0;
        pad.axes[ay] = 0;
      },
      { once: true },
    );
  });
  return node;
}

function setVar(node: HTMLElement, name: string, value: number): void {
  const text = String(value);
  if (node.style.getPropertyValue(name) !== text)
    node.style.setProperty(name, text);
}

function paintButton(pad: VirtualGamepad, node: HTMLElement): void {
  const input = node.dataset["vpInput"];
  if (!isControllerInput(input)) return;
  const value = pad.buttons[controllerInputs.indexOf(input)] ?? 0;
  node.classList.toggle("on", value > 0);
  const shown = node.querySelector("b");
  if (!shown) return;
  setVar(node, "--v", value);
  const text = `${String(Math.round(value * 100))}%`;
  if (shown.textContent !== text) shown.textContent = text;
}

function paintInputs(pad: VirtualGamepad, root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>("[data-vp-input]").forEach((node) => {
    paintButton(pad, node);
  });
  root.querySelectorAll<HTMLElement>("[data-vp-stick]").forEach((node) => {
    const [ax, ay] = stickAxes[node.dataset["vpStick"] === "RS" ? "RS" : "LS"];
    setVar(node, "--x", pad.axes[ax] ?? 0);
    setVar(node, "--y", pad.axes[ay] ?? 0);
  });
}

function rumbleView(pad: VirtualGamepad, root: HTMLElement): HTMLElement {
  const node = el("div", "vp-rumble");
  const weak = el("i");
  const strong = el("i");
  node.append(el("span", "", "Rumble"), weak, strong);
  const tick = () => {
    const effect = pad.effect;
    const live = effect && performance.now() < effect.until ? effect : null;
    setVar(weak, "--v", live?.weak ?? 0);
    setVar(strong, "--v", live?.strong ?? 0);
    paintInputs(pad, root);
    requestAnimationFrame(tick);
  };
  tick();
  return node;
}

function layout(pad: VirtualGamepad, root: HTMLElement): void {
  const head = el("header", "vp-head");
  const title = el("b", "", "Virtual controller");
  const plug = el("div", "vp-small", "Unplug");
  plug.setAttribute("role", "button");
  plug.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    pad.connected = !pad.connected;
    plug.textContent = pad.connected ? "Unplug" : "Plug in";
    root.classList.toggle("unplugged", !pad.connected);
  });
  const fold = el("div", "vp-small", "Hide");
  fold.setAttribute("role", "button");
  fold.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    root.classList.toggle("folded");
    fold.textContent = root.classList.contains("folded") ? "Show" : "Hide";
  });
  head.append(title, plug, fold);
  const body = el("div", "vp-body");
  const dpad = el("div", "vp-dpad");
  dpad.append(
    button("↑", "Up", pad, "up"),
    button("←", "Left", pad, "left"),
    button("→", "Right", pad, "right"),
    button("↓", "Down", pad, "down"),
  );
  const faces = el("div", "vp-faces");
  faces.append(
    button("Y", "Y", pad, "y"),
    button("X", "X", pad, "x"),
    button("B", "B", pad, "b"),
    button("A", "A", pad, "a"),
  );
  const middle = el("div", "vp-middle");
  middle.append(
    button("View", "View", pad, "wide"),
    button("Menu", "Menu", pad, "wide"),
  );
  const leftStick = el("div", "vp-stick-box left");
  leftStick.append(stick("LS", pad), button("LSB", "LSB", pad, "wide"));
  const rightStick = el("div", "vp-stick-box right");
  rightStick.append(stick("RS", pad), button("RSB", "RSB", pad, "wide"));
  body.append(
    trigger("LT", pad),
    button("LB", "LB", pad, "bumper lb"),
    leftStick,
    dpad,
    middle,
    rightStick,
    faces,
    button("RB", "RB", pad, "bumper rb"),
    trigger("RT", pad),
  );
  const tip = el(
    "p",
    "vp-tip",
    "Drag a trigger to set it, it stays there. Drag a stick to steer, it springs back. Shift-click a button or let go of a stick with Shift held to keep it on.",
  );
  root.append(head, body, rumbleView(pad, root), tip);
}

export function mountVirtualController(): VirtualPad {
  const existing = window.virtualPad;
  if (existing) return existing;
  const pad = new VirtualGamepad();
  patchGamepads(pad);
  const root = el("section", "virtual-pad");
  root.dataset["virtualPad"] = "";
  layout(pad, root);
  document.body.append(root);
  const api: VirtualPad = {
    set: (input, value) => {
      if (isControllerInput(input)) pad.set(input, value);
    },
    clear: () => {
      pad.clear();
    },
    connect: (on) => {
      pad.connected = on;
    },
    get effects() {
      return pad.effects;
    },
    get lastEffect() {
      return pad.lastEffect;
    },
    get polls() {
      return pad.polls;
    },
  };
  window.virtualPad = api;
  return api;
}
