export interface CircuitData {
  roads: number[][];
  lanes: number[][];
  aisles: number[][];
  parking: number[][];
  water: number[][];
  buildings: { height: number; footprint: number[] }[];
  track: { length: number; points: number[] };
  turns: { number: number; distance: number; side: string }[];
  sectors: number[];
  straights: [number, number][];
  speedTrap: number;
}
