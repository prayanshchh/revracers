import {
  type ControllerInput,
  controllerInputs,
  inputLabel,
} from "./controller-bindings.ts";
import {
  controller,
  type KeyMap,
  type MenuTarget,
  type Pad,
} from "./controller.ts";
import { keyBindings } from "./key-bindings.ts";
import { wheelForce } from "./wheel-force.ts";

const arrows: KeyMap = {
  Up: "ArrowUp",
  Down: "ArrowDown",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  "LS-Up": "ArrowUp",
  "LS-Down": "ArrowDown",
  "LS-Left": "ArrowLeft",
  "LS-Right": "ArrowRight",
};

export const screenKeys: KeyMap = {
  ...arrows,
  A: "Enter",
  B: "Escape",
  Menu: "Escape",
  X: "r",
  Y: "Backspace",
  LB: "q",
  RB: "e",
  View: "l",
};

const pausedKeys: KeyMap = {
  ...arrows,
  B: "Escape",
  Menu: "Escape",
  Y: "Enter",
  X: "r",
  LB: "q",
  RB: "e",
  View: "v",
  RSB: "o",
  LSB: "m",
};

const replayKeys: KeyMap = {
  ...arrows,
  A: " ",
  B: "Escape",
  Menu: "Escape",
  X: "f",
  Y: "o",
  LB: "[",
  RB: "]",
  LT: ",",
  RT: ".",
  View: "c",
  RSB: "s",
};

export function pausedLabel(key: string): string | null {
  const input = controllerInputs.find((i) => pausedKeys[i] === key);
  return input ? controller.label(input) : null;
}

const photoKeys: KeyMap = {
  ...arrows,
  A: "Enter",
  B: "Escape",
  Menu: "Escape",
  X: "r",
  Y: "g",
  RB: "Tab",
  View: "h",
  LT: "z",
  RT: "x",
  "RS-Left": "q",
  "RS-Right": "e",
};

const garageKeys: KeyMap = {
  Left: "ArrowLeft",
  Right: "ArrowRight",
  "LS-Left": "ArrowLeft",
  "LS-Right": "ArrowRight",
  A: "Enter",
  B: "Escape",
  Menu: "Escape",
  X: "s",
  Y: "f",
  View: "r",
};

interface MenuContext {
  root: string;
  glyphs: string;
  keys: (root: HTMLElement) => KeyMap;
}

const kbd = "kbd:not([data-key])";

const contexts: readonly MenuContext[] = [
  {
    root: "[data-host-restart=root]",
    glyphs: ".btn-glyph",
    keys: () => screenKeys,
  },
  { root: "[data-photo-root]", glyphs: kbd, keys: () => photoKeys },
  { root: "[data-replay-root]", glyphs: kbd, keys: () => replayKeys },
  {
    root: "[data-ready=root]",
    glyphs: kbd,
    keys: () => screenKeys,
  },
  { root: "[data-garage=root]", glyphs: ".btn-glyph", keys: () => garageKeys },
  {
    root: "[data-menu=root]",
    glyphs: ".btn-glyph",
    keys: (root) =>
      root.classList.contains("paused") && root.dataset["panel"] !== "1"
        ? pausedKeys
        : screenKeys,
  },
  { root: "[data-grid=root]", glyphs: ".btn-glyph", keys: () => screenKeys },
  { root: "[data-results=root]", glyphs: "", keys: () => screenKeys },
  { root: "[data-podium-root]", glyphs: kbd, keys: () => screenKeys },
  { root: "[data-reel-root]", glyphs: kbd, keys: () => screenKeys },
];

let scope: { root: ParentNode | null; glyphs: string } = {
  root: null,
  glyphs: ".btn-glyph",
};

function menuTarget(): MenuTarget {
  for (const context of contexts) {
    const root = document.querySelector<HTMLElement>(context.root);
    if (!root || root.hidden || !root.isConnected) continue;
    scope = { root, glyphs: context.glyphs };
    return { keys: context.keys(root), overlay: true };
  }
  scope = { root: null, glyphs: ".btn-glyph" };
  return { keys: screenKeys, overlay: false };
}

const glyphKeys: Readonly<Record<string, string>> = {
  "↵": "Enter",
  Enter: "Enter",
  Esc: "Escape",
  Space: " ",
  Tab: "Tab",
  "⌫": "Backspace",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  "↑": "ArrowUp",
  "↓": "ArrowDown",
};

function tokens(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .flatMap((token) =>
      /^[←→↑↓]+$/.test(token)
        ? (token.match(/[←→↑↓]/g) ?? [])
        : token === ""
          ? []
          : [token],
    );
}

function keyOf(token: string): string {
  return glyphKeys[token] ?? (token.length === 1 ? token.toLowerCase() : "");
}

function buttonFor(keys: KeyMap, key: string): ControllerInput | null {
  return (
    controllerInputs.find((input) => key !== "" && keys[input] === key) ?? null
  );
}

export function padGlyph(
  text: string,
  keys: KeyMap,
  names: (input: ControllerInput) => string = inputLabel,
): { label: string; input: ControllerInput } | null {
  const parts = tokens(text);
  if (parts.length === 0) return null;
  const inputs = parts.map((token) => buttonFor(keys, keyOf(token)));
  if (inputs.some((input) => input === null)) return null;
  const found = inputs as ControllerInput[];
  const pad = found.every((input) =>
    ["Up", "Down", "Left", "Right"].includes(input),
  );
  const label = pad
    ? `D-pad ${parts.join("")}`
    : found.map((input) => names(input)).join(" ");
  return { label, input: found[0] as ControllerInput };
}

function original(node: HTMLElement): string {
  const shown = node.dataset["padShown"];
  return shown !== undefined && node.textContent === shown
    ? (node.dataset["kbdGlyph"] ?? node.textContent)
    : node.textContent;
}

function restore(node: HTMLElement): void {
  const text = original(node);
  if (node.textContent !== text) node.textContent = text;
  delete node.dataset["kbdGlyph"];
  delete node.dataset["padShown"];
  delete node.dataset["padInput"];
}

function paint(keys: KeyMap | null): void {
  const wanted = new Map<
    HTMLElement,
    { text: string; label: string; input: ControllerInput }
  >();
  if (keys && scope.glyphs !== "")
    (scope.root ?? document)
      .querySelectorAll<HTMLElement>(scope.glyphs)
      .forEach((node) => {
        const text = original(node);
        const glyph = padGlyph(text, keys, controller.label);
        if (glyph) wanted.set(node, { text, ...glyph });
      });
  document.querySelectorAll<HTMLElement>("[data-pad-input]").forEach((node) => {
    if (!wanted.has(node)) restore(node);
  });
  for (const [node, glyph] of wanted) {
    node.dataset["kbdGlyph"] = glyph.text;
    node.dataset["padShown"] = glyph.label;
    node.dataset["padInput"] = glyph.input;
    if (node.textContent !== glyph.label) node.textContent = glyph.label;
  }
}

const keyCodes: Readonly<Record<string, string>> = {
  " ": "Space",
  "[": "BracketLeft",
  "]": "BracketRight",
  ",": "Comma",
  ".": "Period",
};

function codeOf(key: string): string {
  if (/^[a-z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  return keyCodes[key] ?? key;
}

function emit(type: "keydown" | "keyup", key: string, repeat: boolean): void {
  document.body.dispatchEvent(
    new KeyboardEvent(type, {
      key,
      code: codeOf(key),
      repeat,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function gamepads(): readonly (Pad | null)[] {
  try {
    return navigator.getGamepads();
  } catch {
    return [];
  }
}

function keyboardWanted(event: KeyboardEvent): boolean {
  const target = event.target;
  return (
    controller.setupStep !== null ||
    keyBindings.has("phone", event.code) ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable) ||
    document.querySelector("[data-slot].listening") !== null
  );
}

let started = false;

export function startController(): void {
  if (started || typeof navigator.getGamepads !== "function") return;
  started = true;
  controller.use({ gamepads, emit, menu: menuTarget, paint });
  void wheelForce.resume();
  window.addEventListener("gamepadconnected", () => {
    void wheelForce.resume();
  });
  const letGo = () => {
    wheelForce.stop();
  };
  window.addEventListener("pagehide", letGo);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) letGo();
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        event.isTrusted &&
        controller.device === "controller" &&
        controller.wheel?.exclusive !== false &&
        !keyboardWanted(event)
      )
        event.stopImmediatePropagation();
    },
    true,
  );
  controller.subscribe(() => {
    document.body.dataset["input"] = controller.device;
  });
  const loop = () => {
    const now = performance.now() / 1000;
    if (now - controller.lastTick() > 0.05) controller.tick(now, false);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
