export interface LampSpot {
  head: number[];
  aim: number[];
  gain: number;
  reach: number;
  cone?: [number, number];
  plot?: number[][];
}

export const lampGains = {
  road: 4.5,
  lot: 1.8,
  park: 6.2,
  grove: 4.2,
  plaza: 8,
  wall: 2.2,
  shade: 2.4,
  tower: 6,
  cabin: 0.7,
  pit: 1.1,
};
