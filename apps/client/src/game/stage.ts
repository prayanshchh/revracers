import { rearMirrorBox } from "./rear-mirror.ts";

export function fitStage(): void {
  const { innerWidth: width, innerHeight: height } = window;
  const root = document.documentElement.style;
  root.setProperty("--s", String(Math.min(width / 1920, height / 1080)));
  root.setProperty(
    "--mirror-foot",
    `${String(rearMirrorBox(width, height).bottom)}px`,
  );
}
