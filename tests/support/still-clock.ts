import type { Page } from "@playwright/test";

interface StillClock {
  freezeNextRace: () => void;
  run: (frames: number) => Promise<void>;
}

interface Debugged {
  engine: {
    update: (now: number) => Float64Array;
    autopilot: (on: boolean) => void;
  };
  renderer: {
    _nodes: { nodeFrame: { time: number; lastTime: number | undefined } };
  };
}

declare global {
  interface Window {
    stillClock: StillClock;
    f1Debug?: Debugged;
  }
}

function installStillClock(atOnce: boolean): void {
  const realNow = performance.now.bind(performance);
  const nextFrame = window.requestAnimationFrame.bind(window);
  const frameMs = 1000 / 60;
  let armed = atOnce;
  let wanted = false;
  let still = false;
  let now = 0;
  let left = 0;
  const streams = new Map<string, number>();
  let engineTime = 0;
  let done: (() => void) | null = null;
  let id = 0;
  let waiting = new Map<number, FrameRequestCallback>();

  const firstOf = (caller: string) => {
    let hash = 2166136261;
    for (const letter of caller)
      hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    return hash >>> 0;
  };

  performance.now = () => (still ? now : realNow());
  window.requestAnimationFrame = (callback) => {
    waiting.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = (handle) => {
    waiting.delete(handle);
  };
  Math.random = () => {
    const caller = (new Error().stack ?? "").split("\n")[2] ?? "";
    let value = streams.get(caller) ?? firstOf(caller);
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    streams.set(caller, value);
    return value / 4294967296;
  };

  let debug: Debugged | undefined;
  Object.defineProperty(window, "f1Debug", {
    get: () => debug,
    set: (next: Debugged) => {
      debug = next;
      const update = next.engine.update.bind(next.engine);
      let started = false;
      next.engine.update = (at) => {
        if (!still) return update(armed ? 256 : at);
        if (!started) engineTime = Math.ceil(at / 64) * 64;
        started = true;
        engineTime += frameMs / 1000;
        return update(engineTime);
      };
    },
  });

  const freeze = () => {
    still = true;
    armed = false;
    now = 500_000;
    streams.clear();
    const frame = debug?.renderer._nodes.nodeFrame;
    if (frame) Object.assign(frame, { time: 100, lastTime: now });
  };
  const tick = () => {
    nextFrame(tick);
    if (armed && document.body.dataset["driveStatus"] === "running") freeze();
    if (still && left === 0) {
      done?.();
      done = null;
      return;
    }
    if (still) {
      left--;
      now += frameMs;
    }
    const callbacks = waiting;
    waiting = new Map();
    for (const callback of callbacks.values()) callback(performance.now());
  };
  nextFrame(tick);
  new MutationObserver(() => {
    if (document.body.dataset["driveStatus"] !== "loading") return;
    streams.clear();
    armed ||= wanted;
  }).observe(document, {
    subtree: true,
    attributeFilter: ["data-drive-status"],
  });

  window.stillClock = {
    freezeNextRace: () => {
      wanted = true;
    },
    run: (frames) =>
      new Promise((resolve) => {
        left = frames;
        done = resolve;
      }),
  };
}

export async function stillClock(page: Page, armed: boolean): Promise<void> {
  await page.addInitScript(installStillClock, armed);
}
