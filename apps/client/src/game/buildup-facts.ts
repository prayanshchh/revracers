import { type Course, lapped, sampled } from "./buildup-shots.ts";

export type Fact =
  | { brake: number }
  | { apex: number }
  | { top: [from: number, to: number] }
  | { climb: [from: number, to: number] }
  | { flat: [from: number, to: number] };

const approach = 700;
const past = 60;
const step = 4;
const kph = 3.6;

function speeds(course: Course, from: number, to: number): number[] {
  const list: number[] = [];
  for (let d = from; d <= to; d += step)
    list.push(sampled(course.speed, d / course.length) * kph);
  return list;
}

function slowest(course: Course, distance: number): number {
  return Math.round(
    Math.min(...speeds(course, distance - past, distance + past)),
  );
}

export function factText(fact: Fact, course: Course): string {
  if ("brake" in fact) {
    const top = Math.max(...speeds(course, fact.brake - approach, fact.brake));
    return `${String(Math.round(top))} → ${String(slowest(course, fact.brake))} km/h`;
  }
  if ("apex" in fact) return `${String(slowest(course, fact.apex))} km/h`;
  if ("top" in fact)
    return `${String(Math.round(Math.max(...speeds(course, ...fact.top))))} km/h`;
  if ("flat" in fact) {
    const run = lapped(fact.flat[1] - fact.flat[0], course.length) / 1000;
    return `${run.toFixed(1)} km flat out`;
  }
  const [from, to] = fact.climb;
  const rise = course.point(to, 0)[2] - course.point(from, 0)[2];
  const metres = String(Math.round(Math.abs(rise)));
  return `${metres} m ${rise > 0 ? "climb" : "drop"}`;
}
