import type { V3 } from "./crew-motion.ts";
import type { Screen } from "./podium-card.ts";
import type { Wardrobe } from "./podium-cast.ts";
import type { Confetti } from "./podium-effects.ts";
import type { StageLight } from "./podium-light.ts";
import type { Setting } from "./podium-scenery.ts";
import type { PointOf } from "./podium-scripts.ts";
import type { Shot } from "./podium-shots.ts";
import type { Site } from "./podium-site.ts";

export interface Kit {
  site: Site;
  light: StageLight;
  wardrobe: Wardrobe;
  confetti: Confetti;
  setting: Setting;
  point: PointOf;
}

export interface Act {
  shots: Shot[];
  screen: (shot: number) => Screen;
  centre: V3;
  begin: () => void;
  update: (now: number, dt: number) => void;
}

export const actLength = (act: Act) =>
  act.shots.reduce((sum, shot) => sum + shot.length, 0);
