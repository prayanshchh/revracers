export const tyreField = {
  leak: 0,
  shred: 1,
  flat: 2,
  scrub: 3,
  grain: 4,
  stride: 5,
} as const;

export const frameIndex = {
  time: 0,
  posMat: 1,
  wheels: 17,
  speed: 45,
  rpm: 46,
  rpmRedLine: 47,
  gear: 48,
  laps: 49,
  curLapTime: 50,
  lastLapTime: 51,
  bestLapTime: 52,
  distFromStart: 53,
  toMiddle: 54,
  steer: 55,
  accel: 56,
  brake: 57,
  raceState: 58,
  dammage: 59,
  camera: 60,
  brakeTemp: 84,
  rearFlap: 88,
  energySignal: 89,
  tyreLoads: 90,
  size: 110,
} as const;

export const tyreLoad = {
  load: 0,
  lateral: 1,
  longitudinal: 2,
  rise: 3,
  ground: 4,
  stride: 5,
} as const;

export const carStride = 71;
export const carField = {
  speed: 40,
  steer: 41,
  brake: 42,
  rpm: 43,
  gear: 44,
  compound: 45,
  visible: 46,
  toMiddle: 47,
  distance: 48,
  rearFlap: 49,
  energySignal: 50,
  tyreLoads: 51,
} as const;

export const carWheel = { from: 16, stride: 6, yaw: 5 } as const;

export const dustField = {
  surface: 0,
  side: 1,
  edge: 2,
  slip: 3,
  load: 4,
  skid: 5,
  stride: 6,
} as const;
export const dustStride = 4 * dustField.stride;
export const gravelFields = 2;
export const gravelStride = 4 * gravelFields;

export const pitStateSize = 7;
export const aiPit = {
  phase: 0,
  duration: 1,
  elapsed: 2,
  box: 3,
  noService: 4,
  autoRelease: 5,
  compound: 6,
} as const;
export const aiPitPhase = {
  none: 0,
  approach: 1,
  lane: 2,
  boxing: 3,
  stopped: 4,
  release: 5,
  exit: 6,
} as const;
