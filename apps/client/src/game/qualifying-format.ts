import {
  qualifyingMinutes,
  sessionCount,
  survivorCuts,
} from "../../../api/src/race-standings.ts";

const minutes = String(qualifyingMinutes);

export function sessionNames(drivers: number): string[] {
  const count = sessionCount(drivers);
  return count === 1
    ? ["Qualifying"]
    : Array.from({ length: count }, (_, k) => `Q${String(k + 1)}`);
}

function joined(names: string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

function dropping(count: number, session: string): string {
  return count === 1
    ? `the slowest driver drops out in ${session}`
    : `the slowest ${String(count)} drop out in ${session}`;
}

function alive(drivers: number, session: number): number {
  return session === 0
    ? drivers
    : (survivorCuts(drivers)[session - 1] ?? drivers);
}

export function formatLine(drivers: number): string {
  const cuts = survivorCuts(drivers);
  if (cuts.length === 0)
    return `Qualifying: one ${minutes}-minute session. The fastest lap takes pole.`;
  const names = sessionNames(drivers);
  const outs = cuts.map((cut, k) =>
    dropping(alive(drivers, k) - cut, names[k] ?? ""),
  );
  const text = `${outs.join(", ")}, then the top ${String(cuts.at(-1) ?? 0)} fight for pole.`;
  return `Qualifying: ${joined(names)}, ${minutes} minutes each. ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function formatShort(drivers: number): string {
  const cuts = survivorCuts(drivers);
  if (cuts.length === 0) return `Qualifying: one ${minutes}-minute session`;
  const names = sessionNames(drivers);
  const parts = names.map((name, k) => {
    const cut = cuts[k];
    return cut === undefined
      ? `${name} (top ${String(alive(drivers, k))})`
      : `${name} (${String(alive(drivers, k) - cut)} out)`;
  });
  return `Qualifying: ${parts.join(", ")}, ${minutes} min each`;
}

export function sessionSubtitle(drivers: number, session: number): string {
  const cuts = survivorCuts(drivers);
  const cut = cuts[session];
  const left = alive(drivers, session);
  if (cut !== undefined)
    return `${minutes} minutes - bottom ${String(left - cut)} knocked out`;
  return cuts.length
    ? `${minutes} minutes - top ${String(left)} shootout for pole`
    : `${minutes} minutes - fastest lap takes pole`;
}

export function cutLine(drivers: number, session: number): number {
  return survivorCuts(drivers)[session] ?? Infinity;
}
