import { el, prompt } from "./dom.ts";
import {
  assignInput,
  clearInput,
  type ControllerAction,
  type ControllerBindingStore,
  type ControllerInput,
  controllerBindings,
  controllerControls,
  controllerInputs,
  inputLabel,
  pauseInput,
  type TuningId,
  type TuningRow,
  tuningRows,
  unboundActions,
  wheelBindings,
  wheelRows,
} from "./controller-bindings.ts";
import { controller } from "./controller.ts";
import { type Control, controlGroups } from "./key-bindings.ts";
import {
  nextFocus,
  type PanelMoves,
  panelKey,
  type SettingsPanel,
} from "./settings-panel.ts";
import { type ForceState, wheelForce } from "./wheel-force.ts";
import { setupSteps } from "./wheel.ts";

const resetWindow = 4000;
const listenFor = 8000;

const setupFor = 60_000;

type Task = "setup" | "force";

type Item =
  | { kind: "task"; id: Task; label: string; info: string }
  | { kind: "action"; control: Control & { id: ControllerAction } }
  | { kind: "tuning"; row: TuningRow };

interface ItemView {
  item: Item;
  node: HTMLElement;
  value: HTMLElement;
}

interface TuningGroup {
  label: string;
  ids: readonly TuningId[];
}

interface Kind {
  store: ControllerBindingStore;
  name: string;
  rows: readonly TuningRow[];
  groups: readonly TuningGroup[];
}

const padGroups: readonly TuningGroup[] = [
  {
    label: "Calibration",
    ids: [
      "steerDeadzone",
      "steerLinearity",
      "steerSaturation",
      "throttleDeadzone",
      "throttleSaturation",
      "brakeDeadzone",
      "brakeSaturation",
    ],
  },
  { label: "Vibration", ids: ["vibration"] },
];

const wheelGroups: readonly TuningGroup[] = [
  {
    label: "Steering",
    ids: ["steerRotation", "wheelRange", "steerDeadzone", "steerLinearity"],
  },
  {
    label: "Pedals",
    ids: [
      "throttleDeadzone",
      "throttleSaturation",
      "brakeDeadzone",
      "brakeSaturation",
    ],
  },
  { label: "Force Feedback", ids: ["steerWeight", "vibration"] },
];

const kinds = {
  controller: {
    store: controllerBindings,
    name: "controller",
    rows: tuningRows,
    groups: padGroups,
  },
  wheel: {
    store: wheelBindings,
    name: "wheel",
    rows: wheelRows,
    groups: wheelGroups,
  },
} satisfies Record<string, Kind>;

const tasks: readonly Extract<Item, { kind: "task" }>[] = [
  {
    kind: "task",
    id: "setup",
    label: "Set Up Wheel",
    info: "Follow eight short steps to teach the game your wheel, pedals and main buttons. Do this if the steering, a pedal or a button does not respond as it should.",
  },
  {
    kind: "task",
    id: "force",
    label: "Force Feedback",
    info: "Lets the game pull and shake the wheel. Works in Chrome and Edge with the Logitech G29, G923 for PlayStation, G27, G25 and Driving Force GT. Click it with the mouse, then choose your wheel in the browser's list.",
  },
];

const forceText: Readonly<Record<ForceState, string>> = {
  on: "On",
  off: "Turn On",
  blocked: "Try Again",
  unsupported: "Not Available",
};

const steeringActions = new Set<ControllerAction>(["steerLeft", "steerRight"]);

function head(label: string): HTMLElement {
  const node = el("div", "ctl-head pad-head");
  node.append(el("span", "", label), el("small", "", "Button"));
  return node;
}

function itemLabel(item: Item): string {
  if (item.kind === "task") return item.label;
  return item.kind === "action" ? item.control.label : item.row.label;
}

function itemInfo(item: Item): string {
  if (item.kind === "task") return item.info;
  return item.kind === "action" ? item.control.info : item.row.info;
}

function tuningText(row: TuningRow, value: number): string {
  if (row.id === "vibration" && value === 0) return "Off";
  if (row.id === "steerRotation" || row.id === "wheelRange")
    return `${String(value)}°`;
  return row.id === "steerLinearity" ? String(value) : `${String(value)}%`;
}

function meter(label: string, centred: boolean): HTMLElement {
  const node = el("div", `pad-meter${centred ? " centred" : ""}`);
  node.append(el("span", "", label), el("i"));
  return node;
}

export class ControllerPanel implements SettingsPanel, PanelMoves {
  readonly list: HTMLElement;
  readonly side: HTMLElement;
  private readonly views: ItemView[] = [];
  private focus = 0;
  private capturing = false;
  private captureTimer = 0;
  private resetArmedAt = -Infinity;
  private message = "";
  private monitor: HTMLElement | null = null;
  private pauseCap: HTMLElement | null = null;
  private frame = 0;
  private readonly store: ControllerBindingStore;
  readonly dispose: () => void;

  constructor(private readonly kind: keyof typeof kinds = "controller") {
    this.store = kinds[kind].store;
    this.list = el("div", "controls-list pad-list");
    this.list.dataset["controls"] = "pad-list";
    this.side = el("div", "controls-side");
    this.side.dataset["controls"] = "pad-side";
    this.build();
    const stopStore = this.store.subscribe(() => {
      this.paint();
    });
    const stopPad = controller.subscribe(() => {
      this.paint();
    });
    const stopForce = wheelForce.subscribe(() => {
      this.paint();
    });
    this.dispose = () => {
      stopStore();
      stopPad();
      stopForce();
      cancelAnimationFrame(this.frame);
    };
    this.paint();
  }

  private get wheel(): boolean {
    return this.kind === "wheel";
  }

  private get mine(): boolean {
    return controller.connected && (controller.wheel !== null) === this.wheel;
  }

  private name(input: ControllerInput): string {
    return this.mine ? controller.label(input) : inputLabel(input);
  }

  get listening(): boolean {
    return this.capturing;
  }

  key(event: KeyboardEvent): boolean {
    if (this.capturing) {
      if (event.key === "Escape") this.cancel();
      return true;
    }
    return panelKey(event, this);
  }

  reset(): void {
    const now = performance.now();
    if (now - this.resetArmedAt > resetWindow) {
      this.resetArmedAt = now;
      this.say(
        "Press Reset again to put every button and setting back to its default.",
      );
      return;
    }
    this.resetArmedAt = -Infinity;
    this.stopCapture();
    this.message = "Every button and setting is back to its default.";
    this.store.reset();
  }

  cancel(): void {
    if (!this.capturing) return;
    this.stopCapture();
    this.paint();
  }

  readonly shown = (): void => {
    this.paintSide();
  };

  private build(): void {
    const parts: HTMLElement[] = [];
    if (this.wheel) {
      const title = el("div", "ctl-head pad-head");
      title.append(el("span", "", "Wheel"));
      parts.push(title, ...tasks.map((task) => this.row(task)));
    }
    for (const group of controlGroups) {
      parts.push(head(group.label));
      for (const control of controllerControls.filter(
        (c) =>
          c.group === group.id && !(this.wheel && steeringActions.has(c.id)),
      ))
        parts.push(this.row({ kind: "action", control }));
      if (group.id === "driving") parts.push(this.pauseRow());
    }
    for (const group of kinds[this.kind].groups) {
      const title = el("div", "ctl-head pad-head");
      title.append(el("span", "", group.label));
      parts.push(title);
      for (const id of group.ids) {
        const row = kinds[this.kind].rows.find((r) => r.id === id);
        if (row) parts.push(this.row({ kind: "tuning", row }));
      }
    }
    this.list.replaceChildren(...parts);
  }

  private pauseRow(): HTMLElement {
    const row = el("div", "ctl-row pad-row fixed");
    const locked = el("span", "ctl-key locked");
    this.pauseCap = el("kbd", "", inputLabel(pauseInput));
    locked.append(this.pauseCap);
    row.append(el("span", "ctl-label", "Pause"), locked);
    return row;
  }

  private row(item: Item): HTMLElement {
    const index = this.views.length;
    const node = el("div", `ctl-row pad-row ${item.kind}`);
    const value =
      item.kind === "tuning" ? el("div", "pad-tune") : el("button", "ctl-key");
    if (item.kind === "action") {
      node.dataset["padAction"] = item.control.id;
      const button = value as HTMLButtonElement;
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute("aria-label", `${item.control.label}, button`);
      button.addEventListener("click", () => {
        button.blur();
        this.focusOn(index);
        this.listen();
      });
      button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        this.focusOn(index);
        this.clear();
      });
    } else if (item.kind === "task") {
      node.dataset["wheelTask"] = item.id;
      const button = value as HTMLButtonElement;
      button.type = "button";
      button.tabIndex = -1;
      button.addEventListener("click", () => {
        button.blur();
        this.focusOn(index);
        this.listen();
      });
    } else {
      node.dataset["padTuning"] = item.row.id;
      this.dragBar(value, item.row, index);
    }
    node.append(el("span", "ctl-label", itemLabel(item)), value);
    node.addEventListener("pointerenter", () => {
      if (this.capturing || index === this.focus) return;
      this.focus = index;
      this.paint();
    });
    this.views.push({ item, node, value });
    return node;
  }

  private dragBar(bar: HTMLElement, row: TuningRow, index: number): void {
    bar.append(el("i", "fill"), el("output"));
    const set = (event: PointerEvent) => {
      const rect = bar.getBoundingClientRect();
      const t = Math.max(
        0,
        Math.min(1, (event.clientX - rect.left) / rect.width),
      );
      this.store.tune(row.id, row.min + t * (row.max - row.min));
    };
    bar.addEventListener("pointerdown", (event) => {
      this.focusOn(index);
      bar.setPointerCapture(event.pointerId);
      set(event);
      const move = (e: PointerEvent) => {
        set(e);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener(
        "pointerup",
        () => {
          bar.removeEventListener("pointermove", move);
        },
        { once: true },
      );
    });
  }

  private focusOn(index: number): void {
    this.focus = index;
    this.paint();
  }

  move(delta: number): void {
    this.focus = nextFocus(this.views, this.focus, delta);
    this.paint();
  }

  private get focused(): Item | null {
    return this.views[this.focus]?.item ?? null;
  }

  sideways(delta: number): void {
    const item = this.focused;
    if (item?.kind !== "tuning") return;
    const id: TuningId = item.row.id;
    this.store.tune(id, this.store.tuning[id] + delta * item.row.step);
  }

  listen(): void {
    const item = this.focused;
    if (item?.kind === "task") {
      if (item.id === "setup") this.setUp();
      else this.askForce();
      return;
    }
    if (item?.kind !== "action") return;
    if (controller.connected && !this.mine) {
      this.say(`Connect a ${kinds[this.kind].name} to change its buttons.`);
      return;
    }
    this.stopCapture();
    this.capturing = true;
    this.message = "";
    this.captureTimer = window.setTimeout(() => {
      this.stopCapture();
      this.say(`No ${kinds[this.kind].name} button was pressed.`);
    }, listenFor);
    controller.listen((input) => {
      this.captured(item.control, input);
    });
    this.paint();
  }

  private setUp(): void {
    this.stopCapture();
    const started = controller.startSetup(() => {
      this.stopCapture();
      this.say("Your wheel is set up and saved.");
    });
    if (!started) {
      this.say("Plug the wheel in and press any button on it first.");
      return;
    }
    this.capturing = true;
    this.message = "";
    this.captureTimer = window.setTimeout(() => {
      this.stopCapture();
      this.say("Setup stopped. Nothing was changed.");
    }, setupFor);
    this.paint();
  }

  private askForce(): void {
    const state = wheelForce.state;
    if (state === "on") this.say("Force feedback is on.");
    else if (state === "unsupported")
      this.say("This browser cannot drive the wheel's motor.");
    else
      void wheelForce.ask().then(() => {
        this.say(
          wheelForce.state === "on"
            ? "Force feedback is on."
            : wheelForce.state === "blocked"
              ? "The wheel did not open. Click this row with the mouse and close other apps that use the wheel."
              : "No wheel was chosen.",
        );
      });
  }

  private stopCapture(): void {
    controller.stopSetup();
    this.capturing = false;
    window.clearTimeout(this.captureTimer);
    controller.stopListening();
  }

  private captured(
    control: Control & { id: ControllerAction },
    input: ControllerInput | null,
  ): void {
    this.stopCapture();
    if (input === null) {
      this.paint();
      return;
    }
    const result = assignInput(this.store.current, control.id, input);
    if (!result.ok) {
      this.say(result.reason);
      return;
    }
    const name = this.name(input);
    this.message =
      result.moved.length === 0
        ? `${control.label} set to ${name}.`
        : `${name} moved here from ${result.moved
            .map(
              (id) => controllerControls.find((c) => c.id === id)?.label ?? id,
            )
            .join(" and ")}.`;
    this.store.replace(result.bindings);
  }

  clear(): void {
    const item = this.focused;
    if (item?.kind !== "action") return;
    if (this.store.current[item.control.id] === null) return;
    this.message = `${item.control.label} button cleared.`;
    this.store.replace(clearInput(this.store.current, item.control.id));
  }

  private say(text: string): void {
    this.message = text;
    this.paint();
  }

  private paint(): void {
    const bindings = this.store.current;
    const missing = new Set(unboundActions(bindings).map((c) => c.id));
    if (this.pauseCap) this.pauseCap.textContent = this.name(pauseInput);
    this.views.forEach((view, index) => {
      const focused = index === this.focus;
      const { item } = view;
      view.node.classList.toggle("focus", focused);
      if (item.kind === "tuning") this.paintTuning(view, item.row);
      else if (item.kind === "task") this.paintTask(view, item.id, focused);
      else {
        view.node.classList.toggle("missing", missing.has(item.control.id));
        this.paintButton(view, bindings[item.control.id], focused);
      }
    });
    this.paintSide();
  }

  private paintTuning(view: ItemView, row: TuningRow): void {
    const value = this.store.tuning[row.id];
    view.node.style.setProperty(
      "--fill",
      `${String(((value - row.min) / (row.max - row.min)) * 100)}%`,
    );
    view.node.classList.toggle("changed", value !== row.base);
    const out = view.value.querySelector("output");
    if (out) out.textContent = tuningText(row, value);
  }

  private paintTask(view: ItemView, task: Task, focused: boolean): void {
    view.value.classList.toggle("active", focused);
    view.value.classList.toggle(
      "listening",
      task === "setup" && this.capturing,
    );
    view.value.replaceChildren(el("kbd", "pad-cap", this.taskText(task)));
  }

  private paintButton(
    view: ItemView,
    input: ControllerInput | null,
    focused: boolean,
  ): void {
    const listening = focused && this.capturing;
    view.value.classList.toggle("active", focused);
    view.value.classList.toggle("listening", listening);
    view.value.classList.toggle("empty", input === null && !listening);
    if (listening)
      view.value.replaceChildren(el("span", "ctl-wait", "Press a button"));
    else if (input === null)
      view.value.replaceChildren(el("span", "ctl-none", "—"));
    else {
      const cap = el("kbd", "pad-cap", this.name(input));
      if (!this.wheel) cap.dataset["padCap"] = input;
      view.value.replaceChildren(cap);
    }
  }

  private taskText(task: Task): string {
    if (task === "force") return forceText[wheelForce.state];
    const step = controller.setupStep;
    return step
      ? `Step ${String(step.at + 1)} of ${String(setupSteps.length)}`
      : "Start";
  }

  private explain(item: Item | null): string {
    if (this.capturing && item?.kind === "task")
      return `${controller.setupStep?.text ?? ""} Esc cancels.`;
    if (this.capturing)
      return `Press the ${kinds[this.kind].name} button you want. ${this.name(pauseInput)} or Esc cancels.`;
    return item ? itemInfo(item) : "";
  }

  private paintSide(): void {
    const item = this.focused;
    const parts: HTMLElement[] = [
      el(
        "small",
        "ctl-side-group",
        item?.kind === "tuning"
          ? "Calibration"
          : this.wheel
            ? "Wheel"
            : "Controller",
      ),
      el("h4", "", item ? itemLabel(item) : ""),
      el("p", "", this.explain(item)),
    ];
    const status = el("p", "ctl-status", this.message);
    status.dataset["controls"] = "pad-status";
    status.hidden = this.message === "";
    parts.push(status);
    const missing = unboundActions(this.store.current);
    if (missing.length > 0)
      parts.push(
        el(
          "p",
          "ctl-warning",
          `No button for ${missing.map((c) => c.label).join(", ")}.`,
        ),
      );
    parts.push(this.liveView());
    const help = el("div", "ctl-help");
    help.append(
      prompt("↵", "Change"),
      prompt("⌫", "Clear"),
      prompt("←→", "Adjust"),
    );
    parts.push(help);
    this.side.replaceChildren(...parts);
  }

  private liveView(): HTMLElement {
    const box = el("div", "pad-monitor");
    box.dataset["controls"] = "pad-monitor";
    const state = el("p", "pad-state");
    state.dataset["controls"] = "pad-state";
    const held = el("p", "pad-held");
    held.dataset["controls"] = "pad-held";
    box.append(
      state,
      meter("Steering", true),
      meter("Throttle", false),
      meter("Brake", false),
      held,
    );
    this.monitor = box;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.watch);
    return box;
  }

  private stateText(): string {
    const slot = controller.slot;
    if (slot === null || !this.mine)
      return `No ${kinds[this.kind].name} found. Connect one and press any button.`;
    if (this.wheel)
      return controller.wheel?.ready
        ? "Wheel connected."
        : controller.wheel?.drives
          ? "Wheel connected. The buttons of this model have not been checked, so run Set Up Wheel once."
          : "Wheel connected, but it cannot drive yet. Run Set Up Wheel once.";
    return controller.standard
      ? `Controller ${String(slot)} connected.`
      : `Controller ${String(slot)} connected. Its buttons may not match the layout shown here, so set each one yourself.`;
  }

  private readonly watch = (): void => {
    const box = this.monitor;
    if (!box?.isConnected) return;
    const state = box.querySelector<HTMLElement>(".pad-state");
    if (state) state.textContent = this.stateText();
    const meters = box.querySelectorAll<HTMLElement>(".pad-meter i");
    const mine = this.mine;
    const values = mine
      ? controller.preview()
      : { steer: 0, throttle: 0, brake: 0 };
    const spans: [number, number][] = [
      [
        0.5 + Math.min(0, -values.steer) / 2,
        0.5 + Math.max(0, -values.steer) / 2,
      ],
      [0, values.throttle],
      [0, values.brake],
    ];
    spans.forEach(([a, b], i) => {
      meters[i]?.style.setProperty("--a", String(a));
      meters[i]?.style.setProperty("--b", String(b));
    });
    const held = box.querySelector<HTMLElement>(".pad-held");
    if (held) {
      const down = controllerInputs.filter(
        (input) =>
          mine &&
          !(this.wheel && input.startsWith("LS-")) &&
          controller.value(input) >= 0.5,
      );
      held.textContent =
        down.length === 0
          ? ""
          : `Pressed: ${down.map((input) => this.name(input)).join(" ")}`;
    }
    this.frame = requestAnimationFrame(this.watch);
  };
}
