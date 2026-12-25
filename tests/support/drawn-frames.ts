import type { Page } from "@playwright/test";

declare global {
  interface Window {
    gpuSubmits: number;
  }
}

export function countSubmits(): void {
  window.gpuSubmits = 0;
  const submit = Object.getOwnPropertyDescriptor(GPUQueue.prototype, "submit")
    ?.value as (this: GPUQueue, buffers: Iterable<GPUCommandBuffer>) => void;
  GPUQueue.prototype.submit = function (buffers) {
    window.gpuSubmits += 1;
    submit.call(this, buffers);
    return undefined;
  };
}

export function drawnFrames(page: Page, key = ""): Promise<boolean[]> {
  return page.evaluate(async (pressed) => {
    const frames: boolean[] = [];
    if (pressed)
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: pressed, bubbles: true }),
      );
    for (let k = 0; k < 20; k++) {
      const before = window.gpuSubmits;
      await new Promise((painted) => {
        requestAnimationFrame(() => {
          setTimeout(painted);
        });
      });
      frames.push(window.gpuSubmits > before);
    }
    return frames;
  }, key);
}
