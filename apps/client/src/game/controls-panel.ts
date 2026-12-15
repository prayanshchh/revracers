import { el, prompt } from "./dom.ts";
import {
  assign,
  type Control,
  type ControlAction,
  controlGroups,
  controlOf,
  controls,
  fixedControls,
  type KeyBindingStore,
  keyBindings,
  type Moved,
  type Slot,
  unassign,
  unbound,
} from "./key-bindings.ts";

const resetWindow = 4000;
const slotNames = ["Primary", "Secondary"] as const;

interface RowView {
  control: Control;
  node: HTMLElement;
  slots: [HTMLButtonElement, HTMLButtonElement];
}

function fixedRow(label: string, keys: string): HTMLElement {
  const row = el("div", "ctl-row fixed");
  const locked = el("span", "ctl-key locked");
  locked.append(el("kbd", "", keys));
  row.append(
    el("span", "ctl-label", label),
    locked,
    el("span", "ctl-key locked"),
  );
  return row;
}

function keycap(label: string): HTMLElement {
  return el("kbd", /^[←↑→↓]$/.test(label) ? "arrow" : "", label);
}

export class ControlsPanel {
  readonly list: HTMLElement;
  readonly side: HTMLElement;
  private readonly views: RowView[] = [];
  private focus = 0;
  private slot: Slot = 0;
  private capturing = false;
  private resetArmedAt = -Infinity;
  private message = "";
  readonly dispose: () => void;

  constructor(private readonly store: KeyBindingStore = keyBindings) {
    this.list = el("div", "controls-list");
    this.list.dataset["controls"] = "list";
    this.side = el("div", "controls-side");
    this.side.dataset["controls"] = "side";
    this.build();
    this.dispose = store.subscribe(() => {
      this.paint();
    });
    this.paint();
  }

  get listening(): boolean {
    return this.capturing;
  }

  key(event: KeyboardEvent): boolean {
    if (this.capturing) {
      this.captured(event);
      return true;
    }
    const actions: Record<string, () => void> = {
      ArrowUp: () => {
        this.move(-1);
      },
      ArrowDown: () => {
        this.move(1);
      },
      ArrowLeft: () => {
        this.pickSlot(0);
      },
      ArrowRight: () => {
        this.pickSlot(1);
      },
      Enter: () => {
        this.listen();
      },
      Backspace: () => {
        this.clear();
      },
      Delete: () => {
        this.clear();
      },
    };
    const action = actions[event.key];
    if (!action) return false;
    action();
    return true;
  }

  reset(): void {
    const now = performance.now();
    if (now - this.resetArmedAt > resetWindow) {
      this.resetArmedAt = now;
      this.say("Press Reset again to put every key back to its default.");
      return;
    }
    this.resetArmedAt = -Infinity;
    this.capturing = false;
    this.message = "Every key is back to its default.";
    this.store.reset();
  }

  cancel(): void {
    if (!this.capturing) return;
    this.capturing = false;
    this.paint();
  }

  private build(): void {
    const parts: HTMLElement[] = [];
    for (const group of controlGroups) {
      const head = el("div", "ctl-head");
      head.append(
        el("span", "", group.label),
        el("small", "", slotNames[0]),
        el("small", "", slotNames[1]),
      );
      parts.push(head);
      for (const control of controls.filter((c) => c.group === group.id))
        parts.push(this.row(control));
      if (group.id === "driving")
        parts.push(fixedRow(fixedControls[0].label, fixedControls[0].keys));
      if (group.id === "view")
        parts.push(fixedRow(fixedControls[1].label, fixedControls[1].keys));
    }
    this.list.replaceChildren(...parts);
  }

  private row(control: Control): HTMLElement {
    const index = this.views.length;
    const node = el("div", "ctl-row");
    node.dataset["control"] = control.id;
    const slot = (which: Slot) => {
      const button = el("button", "ctl-key");
      button.type = "button";
      button.tabIndex = -1;
      button.dataset["slot"] = String(which);
      button.setAttribute(
        "aria-label",
        `${control.label}, ${slotNames[which]} key`,
      );
      button.addEventListener("click", () => {
        button.blur();
        this.focusOn(index, which);
        this.listen();
      });
      button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        this.focusOn(index, which);
        this.clear();
      });
      return button;
    };
    const slots: [HTMLButtonElement, HTMLButtonElement] = [slot(0), slot(1)];
    node.append(el("span", "ctl-label", control.label), ...slots);
    node.addEventListener("pointerenter", () => {
      if (this.capturing || index === this.focus) return;
      this.focus = index;
      this.paint();
    });
    this.views.push({ control, node, slots });
    return node;
  }

  private focusOn(index: number, slot: Slot): void {
    this.focus = index;
    this.slot = slot;
    this.paint();
  }

  private move(delta: number): void {
    const count = this.views.length;
    this.focus = (this.focus + delta + count) % count;
    this.paint();
    this.views[this.focus]?.node.scrollIntoView({ block: "nearest" });
  }

  private pickSlot(slot: Slot): void {
    this.slot = slot;
    this.paint();
  }

  private get focused(): Control {
    return this.views[this.focus]?.control ?? controlOf("accelerate");
  }

  private listen(): void {
    this.capturing = true;
    this.message = "";
    this.paint();
  }

  private captured(event: KeyboardEvent): void {
    if (event.repeat || event.code === "") return;
    if (event.key === "Escape") {
      this.capturing = false;
      this.paint();
      return;
    }
    const control = this.focused;
    const result = assign(
      this.store.current,
      control.id,
      this.slot,
      event.code,
    );
    if (!result.ok) {
      this.say(result.reason);
      return;
    }
    this.capturing = false;
    this.message = this.movedText(event.code, result.moved);
    this.store.replace(result.bindings);
  }

  private clear(): void {
    const control = this.focused;
    if (this.store.current[control.id][this.slot] === null) return;
    this.message = `${control.label} ${slotNames[this.slot].toLowerCase()} key cleared.`;
    this.store.replace(unassign(this.store.current, control.id, this.slot));
  }

  private movedText(code: string, moved: Moved[]): string {
    const name = this.store.keyName(code);
    if (moved.length === 0) return `${this.focused.label} set to ${name}.`;
    const from = moved.map((m) => controlOf(m.action).label).join(" and ");
    return `${name} moved here from ${from}.`;
  }

  private say(text: string): void {
    this.message = text;
    this.paint();
  }

  private paint(): void {
    const bindings = this.store.current;
    const missing = new Set(unbound(bindings).map((c) => c.id));
    this.views.forEach((view, index) => {
      const focused = index === this.focus;
      view.node.classList.toggle("focus", focused);
      view.node.classList.toggle("missing", missing.has(view.control.id));
      view.slots.forEach((button, which) => {
        const code = bindings[view.control.id][which as Slot];
        const listening = focused && this.capturing && which === this.slot;
        button.classList.toggle("active", focused && which === this.slot);
        button.classList.toggle("listening", listening);
        button.classList.toggle("empty", code === null && !listening);
        button.replaceChildren(
          listening
            ? el("span", "ctl-wait", "Press a key")
            : code === null
              ? el("span", "ctl-none", "—")
              : keycap(this.store.keyName(code)),
        );
      });
    });
    this.paintSide(missing);
  }

  private paintSide(missing: Set<string>): void {
    const control = this.focused;
    const group = controlGroups.find((g) => g.id === control.group);
    const parts: HTMLElement[] = [
      el("small", "ctl-side-group", group?.label ?? ""),
      el("h4", "", control.label),
      el(
        "p",
        "",
        this.capturing
          ? `Press the key you want for ${slotNames[this.slot]}. Esc cancels.`
          : control.info,
      ),
    ];
    const status = el("p", "ctl-status", this.message);
    status.dataset["controls"] = "status";
    status.hidden = this.message === "";
    parts.push(status);
    if (missing.size > 0) {
      const names = controls
        .filter((c) => missing.has(c.id))
        .map((c) => c.label)
        .join(", ");
      parts.push(el("p", "ctl-warning", `No key for ${names}.`));
    }
    const help = el("div", "ctl-help");
    help.append(
      prompt("↵", "Change"),
      prompt("←→", "Primary / Secondary"),
      prompt("⌫", "Clear"),
    );
    parts.push(help);
    this.side.replaceChildren(...parts);
  }
}

function paintKeyHints(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>("[data-key]").forEach((node) => {
    const actions = (node.dataset["key"] ?? "")
      .split(" ")
      .filter((id): id is ControlAction => controls.some((c) => c.id === id));
    const labels = actions.flatMap(
      (action) => keyBindings.labels(action)[0] ?? [],
    );
    node.hidden = labels.length === 0;
    node.textContent = labels.join(" ");
  });
}

export function watchKeyHints(root: ParentNode): void {
  paintKeyHints(root);
  keyBindings.subscribe(() => {
    paintKeyHints(root);
  });
  void keyBindings.readLayout();
}

export class ControlsScreen {
  private readonly root: HTMLElement;
  private readonly panel = new ControlsPanel();
  private close: () => void = () => undefined;
  private readonly onKey = (event: KeyboardEvent): void => {
    if (this.panel.key(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.close();
    } else if (event.key.toLowerCase() === "r" && !event.repeat) {
      event.preventDefault();
      this.panel.reset();
    }
  };

  constructor() {
    const found = document.querySelector<HTMLElement>("[data-records=root]");
    if (!found)
      throw new Error("drive page markup is missing the records page");
    this.root = found;
  }

  run(): Promise<void> {
    const stage = el("div", "stage");
    stage.dataset["controls"] = "screen";
    const head = el("header", "front-heading");
    head.append(
      el("span", "front-tag", "Settings"),
      el("h1", "", "Controls"),
      el("p", "", "Keyboard. Every change is saved straight away."),
    );
    const body = el("div", "controls-body");
    body.append(this.panel.list, this.panel.side);
    const foot = el("footer", "front-foot");
    const reset = prompt("R", "Reset to Default");
    reset.addEventListener("click", () => {
      this.panel.reset();
    });
    const back = prompt("Esc", "Back");
    back.addEventListener("click", () => {
      this.panel.cancel();
      this.close();
    });
    foot.append(reset, back);
    stage.append(head, body, foot);
    this.root.replaceChildren(stage);
    this.root.hidden = false;
    window.addEventListener("keydown", this.onKey, true);
    return new Promise((resolve) => {
      this.close = () => {
        this.root.hidden = true;
        window.removeEventListener("keydown", this.onKey, true);
        this.panel.dispose();
        resolve();
      };
    });
  }
}
