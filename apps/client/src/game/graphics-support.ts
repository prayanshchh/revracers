import { gpuDevice } from "./gpu-device.ts";

const wantedExtensions = ["EXT_clip_control", "EXT_color_buffer_float"];

let webgl: boolean | null = null;

function openWebgl(): boolean {
  const context = document.createElement("canvas").getContext("webgl2", {
    failIfMajorPerformanceCaveat: true,
    powerPreference: "high-performance",
  });
  if (!context) return false;
  const complete = wantedExtensions.every(
    (name) => context.getExtension(name) !== null,
  );
  context.getExtension("WEBGL_lose_context")?.loseContext();
  return complete;
}

function webglWorks(): boolean {
  webgl ??= openWebgl();
  return webgl;
}

export function openCanvas(
  canvas: HTMLCanvasElement,
): WebGL2RenderingContext | null {
  return canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
}

export function mayDraw(): boolean {
  return "gpu" in navigator || webglWorks();
}

export async function canDraw(): Promise<boolean> {
  return (await gpuDevice()) !== null || webglWorks();
}
