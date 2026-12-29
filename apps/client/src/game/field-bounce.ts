import * as THREE from "three/webgpu";
import type { KerbRide } from "./kerb-ride.ts";
import { bounceMatrix, Rumble, type RumbleWheel } from "./rumble.ts";
import { rememberFields, type Restore } from "./session-state.ts";

const wheelCount = 4;
const kerb = 1;

export class FieldBounce {
  private readonly rumbles: Rumble[] = [];
  private readonly backs: THREE.Matrix4[] = [];
  private readonly shaken = new THREE.Matrix4();
  private readonly wheels: RumbleWheel[] = Array.from(
    { length: wheelCount },
    () => ({ surface: 0, ribbed: false }),
  );

  shake(
    index: number,
    ride: KerbRide,
    speed: number,
    seconds: number,
    now: number,
  ): THREE.Matrix4 {
    const rumble = (this.rumbles[index] ??= new Rumble());
    const back = (this.backs[index] ??= new THREE.Matrix4());
    this.wheels.forEach((wheel, i) => {
      wheel.surface = ride.onKerb(index, i) ? kerb : 0;
      wheel.ribbed = ride.ribbed(index, i);
      wheel.lift = ride.lifted(index, i);
    });
    const shake = rumble.update(this.wheels, speed, seconds, now);
    bounceMatrix(shake, 1, this.shaken);
    back.copy(this.shaken).invert();
    return this.shaken;
  }

  hop(index: number, wheel: number): number {
    return this.rumbles[index]?.hop(wheel) ?? 0;
  }

  planted(index: number, x: number, y: number, z: number): number {
    const back = this.backs[index]?.elements;
    if (!back) return 0;
    return back[2] * x + back[6] * y + (back[10] - 1) * z + back[14];
  }

  remember(): Restore {
    const { rumbles, backs } = this;
    return rememberFields(this, { rumbles, backs });
  }
}
