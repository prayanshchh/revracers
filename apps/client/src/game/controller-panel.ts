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
  tuningRows,
  unboundActions,
} from "./controller-bindings.ts";
import { controller } from "./controller.ts";
import { type Control, controlGroups } from "./key-bindings.ts";
import {
  nextFocus,
  type PanelMoves,
  panelKey,
  type SettingsPanel,
} from "./settings-panel.ts";

const resetWindow = 4000;
const listenFor = 8000;

type TuningRow = (typeof tuningRows)[number];

type Item =
  | { kind: "action"; control: Control & { id: ControllerAction } }
  | { kind: "tuning"; row: TuningRow };

interface ItemView {
  item: Item;
  node: HTMLElement;
  value: HTMLElement;
}

const tuningGroups = [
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
] as const;

function head(label: string): HTMLElement {
  const node = el("div", "ctl-head pad-head");
  node.append(el("span", "", label), el("small", "", "Button"));
  return node;
}

function itemLabel(item: Item): string {
  return item.kind === "action" ? item.control.label : item.row.label;
}

function itemInfo(item: Item): string {
  return item.kind === "action" ? item.control.info : item.row.info;
}

function tuningText(row: TuningRow, value: number): string {
  if (row.id === "vibration" && value === 0) return "Off";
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
  private frame = 0;
  readonly dispose: () => void;

  constructor(
    private readonly store: ControllerBindingStore = controllerBindings,
  ) {
    this.list = el("div", "controls-list pad-list");
    this.list.dataset["controls"] = "pad-list";
    this.side = el("div", "controls-side");
    this.side.dataset["controls"] = "pad-side";
    this.build();
    const stopStore = store.subscribe(() => {
      this.paint();
    });
    const stopPad = controller.subscribe(() => {
      this.paintSide();
    });
    this.dispose = () => {
      stopStore();
      stopPad();
      cancelAnimationFrame(this.frame);
    };
    this.paint();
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
    for (const group of controlGroups) {
      parts.push(head(group.label));
      for (const control of controllerControls.filter(
        (c) => c.group === group.id,
      ))
        parts.push(this.row({ kind: "action", control }));
      if (group.id === "driving") parts.push(this.pauseRow());
    }
    for (const group of tuningGroups) {
      const title = el("div", "ctl-head pad-head");
      title.append(el("span", "", group.label));
      parts.push(title);
      for (const id of group.ids) {
        const row = tuningRows.find((r) => r.id === id);
        if (row) parts.push(this.row({ kind: "tuning", row }));
      }
    }
    this.list.replaceChildren(...parts);
  }

  private pauseRow(): HTMLElement {
    const row = el("div", "ctl-row pad-row fixed");
    const locked = el("span", "ctl-key locked");
    locked.append(el("kbd", "", inputLabel(pauseInput)));
    row.append(el("span", "ctl-label", "Pause"), locked);
    return row;
  }

  private row(item: Item): HTMLElement {
    const index = this.views.length;
    const node = el("div", `ctl-row pad-row ${item.kind}`);
    const value =
      item.kind === "action" ? el("button", "ctl-key") : el("div", "pad-tune");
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
    if (item?.kind !== "action") return;
    this.capturing = true;
    this.message = "";
    window.clearTimeout(this.captureTimer);
    this.captureTimer = window.setTimeout(() => {
      this.stopCapture();
      this.say("No controller button was pressed.");
    }, listenFor);
    controller.listen((input) => {
      this.captured(item.control, input);
    });
    this.paint();
  }

  private stopCapture(): void {
    this.capturing = false;
    window.clearTimeout(this.captureTimer);
    controller.stopListening();
  }

  private captured(
    control: Control & { id: ControllerAction },
    input: ControllerInput | null,
  ): void {
    this.capturing = false;
    window.clearTimeout(this.captureTimer);
    if (input === null) {
      this.paint();
      return;
    }
    const result = assignInput(this.store.current, control.id, input);
    if (!result.ok) {
      this.say(result.reason);
      return;
    }
    const name = inputLabel(input);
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
    this.views.forEach((view, index) => {
      const focused = index === this.focus;
      view.node.classList.toggle("focus", focused);
      if (view.item.kind === "tuning") {
        const row = view.item.row;
        const value = this.store.tuning[row.id];
        view.node.style.setProperty(
          "--fill",
          `${String(((value - row.min) / (row.max - row.min)) * 100)}%`,
        );
        view.node.classList.toggle("changed", value !== row.base);
        const out = view.value.querySelector("output");
        if (out) out.textContent = tuningText(row, value);
        return;
      }
      const input = bindings[view.item.control.id];
      const listening = focused && this.capturing;
      view.node.classList.toggle("missing", missing.has(view.item.control.id));
      view.value.classList.toggle("active", focused);
      view.value.classList.toggle("listening", listening);
      view.value.classList.toggle("empty", input === null && !listening);
      view.value.replaceChildren(
        listening
          ? el("span", "ctl-wait", "Press a button")
          : input === null
            ? el("span", "ctl-none", "—")
            : el("kbd", "pad-cap", inputLabel(input)),
      );
      if (input !== null && !listening)
        view.value.firstElementChild?.setAttribute("data-pad-cap", input);
    });
    this.paintSide();
  }

  private paintSide(): void {
    const item = this.focused;
    const parts: HTMLElement[] = [
      el(
        "small",
        "ctl-side-group",
        item?.kind === "tuning" ? "Calibration" : "Controller",
      ),
      el("h4", "", item ? itemLabel(item) : ""),
      el(
        "p",
        "",
        this.capturing
          ? `Press the controller button you want. ${inputLabel(pauseInput)} or Esc cancels.`
          : item
            ? itemInfo(item)
            : "",
      ),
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

  private readonly watch = (): void => {
    const box = this.monitor;
    if (!box?.isConnected) return;
    const slot = controller.slot;
    const state = box.querySelector<HTMLElement>(".pad-state");
    if (state)
      state.textContent =
        slot === null
          ? "No controller found. Connect one and press any button."
          : controller.standard
            ? `Controller ${String(slot)} connected.`
            : `Controller ${String(slot)} connected. Its buttons may not match the layout shown here, so set each one yourself.`;
    const meters = box.querySelectorAll<HTMLElement>(".pad-meter i");
    const values = controller.preview();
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
        (input) => controller.value(input) >= 0.5,
      );
      held.textContent =
        down.length === 0
          ? ""
          : `Pressed: ${down.map((input) => inputLabel(input)).join(" ")}`;
    }
    this.frame = requestAnimationFrame(this.watch);
  };
}
