const linkPath = /^\/race\/([^/]*)\/?$/;
const code = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

export type RaceLink = { code: string } | { invalid: true };

export function raceLink(pathname: string): RaceLink | null {
  if (!pathname.startsWith("/race/")) return null;
  const upper = (linkPath.exec(pathname)?.[1] ?? "").toUpperCase();
  return code.test(upper) ? { code: upper } : { invalid: true };
}

export function onRaceLink(): boolean {
  return raceLink(location.pathname) !== null;
}

export function raceAddress(room: string): string {
  return `${location.origin}/race/${room}`;
}
