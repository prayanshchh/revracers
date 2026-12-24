import type { CircuitData } from "./circuit-map.ts";
import { circuitOf } from "./circuits.ts";
import { headed } from "./map-heading.ts";

const lines = import.meta.glob<CircuitData["track"]>(
  "../../../../content/tracks/*/circuit-map.json",
  { eager: true, query: "?outline", import: "track" },
);

const size = 1000;
const pad = 40;
const svgNs = "http://www.w3.org/2000/svg";

function lineOf(track: string): CircuitData["track"] {
  const line = lines[`../../../../content/tracks/${track}/circuit-map.json`];
  if (!line) throw new Error(`no circuit map for ${track}`);
  return line;
}

export function lapDistance(track: string): string {
  return `${(lineOf(track).length / 1000).toFixed(3)} km`;
}

export function outlineSvg(track: string, className: string): SVGSVGElement {
  const raw = lineOf(track).points;
  const plan: [number, number][] = [];
  for (let i = 0; i + 2 < raw.length; i += 3)
    plan.push([raw[i] ?? 0, raw[i + 2] ?? 0]);
  const points = headed(plan, circuitOf(track).mapHeading, false);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX;
  const height = Math.max(...ys) - minY;
  const scale = (size - pad * 2) / Math.max(width, height, 1);
  const d = `M${points
    .map(
      ([x, y]) =>
        `${(pad + (x - minX) * scale).toFixed(1)} ${(pad + (y - minY) * scale).toFixed(1)}`,
    )
    .join("L")}Z`;
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute(
    "viewBox",
    `0 0 ${(width * scale + pad * 2).toFixed(0)} ${(height * scale + pad * 2).toFixed(0)}`,
  );
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<path class="casing" d="${d}"/><path class="line" pathLength="1" d="${d}"/><path class="car" pathLength="1" d="${d}"/>`;
  return svg;
}
