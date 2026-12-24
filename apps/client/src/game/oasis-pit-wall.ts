import { pitCabin } from "./oasis-pit-cabin.ts";
import { Kit, teamStops } from "./oasis-pit-kit.ts";
import { pitWallTeam } from "./oasis-pit-people.ts";
import type { PitSide } from "./street-pit.ts";
import { Builder, type Part, type Station } from "./training-layout.ts";

export function pitWallStands(
  list: Station[],
  length: number,
  side: PitSide,
): Part[] {
  const kit = new Kit(list, length, side.sign ?? 1);
  const names = new Builder(3);
  const people = { seated: new Builder(3), upright: new Builder(3) };
  for (const { bay, centre } of teamStops(side)) {
    pitCabin(kit, names, centre, side.wall, bay);
    pitWallTeam(kit, people, centre, side.wall, bay);
  }
  const material = "track oasis pit paint";
  return [
    kit.out.part("pit wall stands", material),
    names.part("pit wall stand names", "track garage interior"),
    people.seated.part("pit wall crew seated", material),
    people.upright.part("pit wall stands crew", material),
  ];
}
