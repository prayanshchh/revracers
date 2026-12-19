import { desertMasts, type MastStyle } from "./floodlights.ts";
import type { OasisSite } from "./oasis-site.ts";
import type { Part } from "./training-layout.ts";

export const oasisMasts: MastStyle = desertMasts;

export const oasisLightParts: (site: OasisSite) => Part[] = () => [];
