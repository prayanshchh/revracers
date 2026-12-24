import { onPhone } from "../phone-gate.ts";
import { LoadShow } from "./load-show.ts";
import {
  footageShow,
  openingShow,
  restartedTrack,
  schoolFirst,
} from "./school-early.ts";

const status = document.querySelector<HTMLElement>(
  "[data-testid=drive-status]",
);

export const loadShow =
  !onPhone() && footageShow() && status ? new LoadShow(status) : null;
export const openingScore = openingShow();

const again = restartedTrack();
if (again) loadShow?.prepare(again);
if (!schoolFirst()) loadShow?.arm();
