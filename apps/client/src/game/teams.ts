import teamData from "../../../../content/cars/teams.json";

export { carFile, liteCarFiles } from "./car-files.ts";

interface TeamDriver {
  first: string;
  last: string;
  code: string;
  nationality: string;
  number: number;
}

export interface TeamRatings {
  performance: number;
  aero: number;
  power: number;
  reliability: number;
}

export interface Team {
  id: string;
  name: string;
  fullName: string;
  brand: string;
  principal: string;
  chassis: string;
  base: string;
  powerUnit: string;
  ratings: TeamRatings;
  drivers: TeamDriver[];
  sponsors: string[];
}

export const teams: Team[] = teamData;

export function teamOf(id: string): Team {
  const team = teams.find((candidate) => candidate.id === id) ?? teams[0];
  if (!team) throw new Error("no teams defined");
  return team;
}

interface SeatedDriver {
  team: Team;
  seat: number;
  first: string;
  last: string;
  code: string;
  number: number;
  nationality: string;
  player: boolean;
}

export interface PlayerSeat {
  team: string;
  first: string;
  last: string;
  number: number;
  nationality: string;
}

const carsPerTeam = 2;

export function gridTeamOrder(player: string): string[] {
  return [
    player,
    ...teams.map((team) => team.id).filter((id) => id !== player),
  ].flatMap((id) => Array.from({ length: carsPerTeam }, () => id));
}

export interface FieldSeat {
  car: string;
  seat: number;
  player: boolean;
}

export function seatDriver(
  player: PlayerSeat,
  entrant: FieldSeat,
): SeatedDriver {
  const { seat } = entrant;
  const team = teamOf(entrant.car);
  if (entrant.player)
    return {
      ...player,
      code: player.last.slice(0, 3).toUpperCase(),
      team,
      seat,
      player: true,
    };
  const driver = team.drivers[seat];
  if (!driver) throw new Error(`team ${team.id} is short of drivers`);
  return { ...driver, team, seat, player: false };
}
