import "./game/opening.ts";
import { gpuDevice } from "./game/gpu-device.ts";
import { fetchDesktopEarly } from "./game/school-early.ts";
import { onPhone } from "./phone-gate.ts";

if (onPhone()) void import("./phone-home.ts");
else {
  void gpuDevice();
  void import("./drive.ts");
  fetchDesktopEarly();
}
